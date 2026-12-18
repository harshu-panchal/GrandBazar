/**
 * Socket.IO — order rooms, role rooms, JWT auth.
 */
import { verifySocketToken } from "./socketAuth.js";
import mongoose from "mongoose";
import { createAdapter } from "@socket.io/redis-adapter";
import { Emitter } from "@socket.io/redis-emitter";
import Ticket from "../models/ticket.js";
import { getRedisClient } from "../config/redis.js";
import logger from "../services/logger.js";

let _io = null;

const deliverySockets = new Map();

export const initSocket = (io) => {
  _io = io;

  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.query?.token ||
      null;
    if (!token) {
      socket.user = null;
      return next();
    }
    const user = verifySocketToken(token);
    if (!user) {
      return next(new Error("Unauthorized"));
    }
    socket.user = user;
    next();
  });

  io.on("connection", (socket) => {
    const { id: userId, role } = socket.user || {};
    if (!userId) {
      return;
    }

    if (role === "delivery") {
      const dId = userId.toString();
      deliverySockets.set(dId, socket.id);
      socket.join("delivery:online");
      socket.join(`delivery:${dId}`);
    }
    if (role === "seller") {
      const sid = String(userId);
      socket.join(`seller:${sid}`);
      const activeStoreId = socket.user?.activeStoreId;
      const accountId = socket.user?.accountId;
      if (activeStoreId && String(activeStoreId) !== sid) {
        socket.join(`seller:${String(activeStoreId)}`);
      }
      if (accountId && String(accountId) !== sid) {
        socket.join(`seller:${String(accountId)}`);
      }

      // Automatically join all store rooms owned by this account
      const ownerId = accountId || sid;
      if (ownerId && mongoose.Types.ObjectId.isValid(ownerId)) {
        const Store = mongoose.models.Store || mongoose.model("Store");
        Store.find({ ownerId }).select("_id").lean().then((stores) => {
          if (Array.isArray(stores)) {
            stores.forEach((st) => {
              socket.join(`seller:${st._id.toString()}`);
            });
          }
        }).catch(() => {});
      }
    }
    if (role === "customer" || role === "user") {
      socket.join(`customer:${userId}`);
    }
    if (role === "admin") {
      socket.join("admin:orders");
      socket.join("admin:support");
    }

    socket.on("join_order", (orderId) => {
      if (!orderId || typeof orderId !== "string") return;
      socket.join(`order:${orderId}`);
    });

    socket.on("leave_order", (orderId) => {
      if (!orderId) return;
      socket.leave(`order:${orderId}`);
    });

    socket.on("join_ticket", async (ticketId) => {
      const raw = typeof ticketId === "string" ? ticketId.trim() : "";
      if (!raw || !mongoose.Types.ObjectId.isValid(raw)) return;

      if (socket.user?.role === "admin") {
        socket.join(`ticket:${raw}`);
        return;
      }

      try {
        const ticket = await Ticket.findById(raw).select("userId").lean();
        if (!ticket?.userId) return;
        if (ticket.userId.toString() !== userId.toString()) return;
        socket.join(`ticket:${raw}`);
      } catch {
        /* ignore */
      }
    });

    socket.on("leave_ticket", (ticketId) => {
      if (!ticketId) return;
      socket.leave(`ticket:${String(ticketId).trim()}`);
    });

    socket.on("register_delivery", (deliveryId) => {
      if (deliveryId && socket.user?.role === "delivery") {
        deliverySockets.set(deliveryId.toString(), socket.id);
      }
    });

    socket.on("disconnect", () => {
      for (const [id, sid] of deliverySockets.entries()) {
        if (sid === socket.id) {
          deliverySockets.delete(id);
          break;
        }
      }
    });
  });
};

export const getIO = () => {
  if (!_io) throw new Error("Socket.IO not initialized");
  return _io;
};

export const notifyDeliveryPartners = (orderData) => {
  if (!_io) return;
  _io.to("delivery:online").emit("new_order_packed", orderData);
};

function withErrorLog(client, label) {
  client.on("error", (err) => logger.error(`[socket.io redis] ${label} error`, { message: err.message }));
  return client;
}

// Routes every io.to(room).emit through Redis so all API instances (and
// worker/scheduler emitters) reach clients connected to any instance.
export const attachRedisAdapter = (io) => {
  const base = getRedisClient();
  if (!base) return false;
  io.adapter(createAdapter(withErrorLog(base.duplicate(), "pub"), withErrorLog(base.duplicate(), "sub")));
  return true;
};

// For processes without a Socket.IO server (worker, scheduler): publishes the
// same to(room).emit(...) calls to Redis for the API's adapter to deliver.
export const createRedisEmitter = () => {
  const base = getRedisClient();
  return base ? new Emitter(base) : null;
};
