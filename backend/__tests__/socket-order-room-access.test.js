import { jest } from "@jest/globals";
import mongoose from "mongoose";

const mockExists = jest.fn();
jest.unstable_mockModule("../app/models/order.js", () => ({ default: { exists: mockExists } }));

const ownedStores = [new mongoose.Types.ObjectId()];
mongoose.models.Store = { find: jest.fn(() => ({ distinct: jest.fn().mockResolvedValue(ownedStores) })) };

const { canJoinOrderRoom } = await import("../app/socket/socketManager.js");

const uid = new mongoose.Types.ObjectId().toString();
const lastQuery = () => mockExists.mock.calls.at(-1)[0];

describe("canJoinOrderRoom", () => {
  beforeEach(() => mockExists.mockReset());

  it("lets admins and staff into any order room without a lookup", async () => {
    expect(await canJoinOrderRoom({ id: uid, role: "admin" }, "ORD-1")).toBe(true);
    expect(await canJoinOrderRoom({ id: uid, role: "accountant", scope: "admin" }, "ORD-1")).toBe(true);
    expect(mockExists).not.toHaveBeenCalled();
  });

  it("only lets a customer into their own order", async () => {
    mockExists.mockResolvedValueOnce(null);
    expect(await canJoinOrderRoom({ id: uid, role: "customer" }, "ORD-OTHER")).toBe(false);
    expect(lastQuery().$and[1]).toEqual({ customer: uid });

    mockExists.mockResolvedValueOnce({ _id: "x" });
    expect(await canJoinOrderRoom({ id: uid, role: "customer" }, "ORD-MINE")).toBe(true);
  });

  it("checks a seller against every store the account owns", async () => {
    mockExists.mockResolvedValueOnce({ _id: "x" });
    expect(await canJoinOrderRoom({ id: uid, role: "seller" }, "ORD-1")).toBe(true);
    expect(lastQuery().$and[1].seller.$in).toEqual(expect.arrayContaining([uid, String(ownedStores[0])]));
  });

  it("checks a rider against primary, return and split assignments", async () => {
    mockExists.mockResolvedValueOnce(null);
    expect(await canJoinOrderRoom({ id: uid, role: "delivery" }, "ORD-1")).toBe(false);
    expect(lastQuery().$and[1].$or).toHaveLength(3);
  });

  it("denies unknown roles and anonymous sockets", async () => {
    expect(await canJoinOrderRoom({ id: uid, role: "guest" }, "ORD-1")).toBe(false);
    expect(await canJoinOrderRoom(null, "ORD-1")).toBe(false);
    expect(mockExists).not.toHaveBeenCalled();
  });
});
