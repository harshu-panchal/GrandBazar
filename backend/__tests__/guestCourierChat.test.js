import { jest } from "@jest/globals";
import mongoose from "mongoose";

const mockFindById = jest.fn();
const mockUpdateMany = jest.fn();
const mockChatFind = jest.fn();
const mockChatCreate = jest.fn();
const mockChatCount = jest.fn();

jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    findById: mockFindById,
    findOne: jest.fn(),
    updateOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
  },
}));

jest.unstable_mockModule("../app/models/orderChat.js", () => ({
  default: {
    updateMany: mockUpdateMany,
    find: mockChatFind,
    create: mockChatCreate,
    countDocuments: mockChatCount,
  },
}));

const { registerOrderSocketGetter } = await import("../app/services/orderSocketEmitter.js");
const { checkDeliveryWindowChatActive } = await import("../app/controller/orderChatController.js");
const { getGuestChatMessages, sendGuestChatMessage } = await import(
  "../app/services/guestCourierWorkflowService.js"
);

describe("guest courier chat", () => {
  const orderMongoId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const assignmentId = new mongoose.Types.ObjectId();
  const mockEmit = jest.fn();
  const mockTo = jest.fn(() => ({ emit: mockEmit }));

  const assignment = {
    _id: assignmentId,
    taskType: "forward_delivery",
    courier: { name: "Harsh Vardhan", phone: "+919876543210" },
  };

  const activeOrder = {
    _id: orderMongoId,
    orderId: "ORD-TEST-CHAT-1",
    shortOrderId: "KQ35QYM8",
    status: "confirmed",
    workflowStatus: "DELIVERY_ASSIGNED",
    guestCourierAssignment: assignmentId,
    customer: customerId,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    registerOrderSocketGetter(() => ({ to: mockTo }));
  });

  test("checkDeliveryWindowChatActive enables active forward & return guest deliveries and blocks closed orders", () => {
    expect(checkDeliveryWindowChatActive(activeOrder)).toBe(true);
    expect(
      checkDeliveryWindowChatActive({
        status: "delivered",
        returnStatus: "return_pickup_assigned",
        returnGuestCourierAssignment: assignmentId,
      }),
    ).toBe(true);
    expect(checkDeliveryWindowChatActive({ status: "delivered", workflowStatus: "DELIVERED" })).toBe(false);
    expect(checkDeliveryWindowChatActive({ status: "cancelled", workflowStatus: "CANCELLED" })).toBe(false);
  });

  test("getGuestChatMessages marks customer messages read and returns history", async () => {
    mockFindById.mockReturnValue({
      populate: () => ({
        lean: async () => ({
          ...activeOrder,
          customer: { _id: customerId, name: "Customer", phone: "9999999999", avatar: "" },
        }),
      }),
    });
    mockUpdateMany.mockResolvedValue({ modifiedCount: 1 });
    mockChatFind.mockReturnValue({
      sort: () => ({
        lean: async () => [
          { _id: "m1", senderId: customerId, senderRole: "customer", message: "Please call when you reach" },
        ],
      }),
    });

    const result = await getGuestChatMessages(assignment, activeOrder);
    expect(result.canChat).toBe(true);
    expect(result.assignmentId).toBe(String(assignmentId));
    expect(result.messages).toHaveLength(1);
    expect(mockUpdateMany).toHaveBeenCalledWith(
      { orderId: activeOrder.orderId, senderId: { $ne: assignmentId }, isRead: false },
      expect.objectContaining({ $set: expect.objectContaining({ isRead: true }) }),
    );
  });

  test("sendGuestChatMessage validates input, saves OrderChat, and emits socket message to customer", async () => {
    await expect(sendGuestChatMessage(assignment, activeOrder, { message: "   " })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      sendGuestChatMessage(assignment, { ...activeOrder, status: "delivered" }, { message: "Hello" }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const created = {
      _id: new mongoose.Types.ObjectId(),
      orderId: activeOrder.orderId,
      senderId: assignmentId,
      senderRole: "delivery",
      senderName: "Harsh Vardhan",
      message: "On my way!",
    };
    mockChatCreate.mockResolvedValue({ toObject: () => created });

    const res = await sendGuestChatMessage(assignment, activeOrder, { message: "On my way!" });
    expect(res).toEqual(created);
    expect(mockChatCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: activeOrder.orderId,
        senderId: assignmentId,
        senderRole: "delivery",
        message: "On my way!",
      }),
    );
    expect(mockTo).toHaveBeenCalledWith(`order:${activeOrder.orderId}`);
    expect(mockTo).toHaveBeenCalledWith(`customer:${String(customerId)}`);
    expect(mockEmit).toHaveBeenCalledWith(
      "order:chat:message",
      expect.objectContaining({ orderId: activeOrder.orderId, message: created }),
    );
  });
});
