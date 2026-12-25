import { jest } from "@jest/globals";
import mongoose from "mongoose";

const mockOrderFindOne = jest.fn();
const mockOrderFindOneAndUpdate = jest.fn();
const mockDeliveryFindById = jest.fn();
const mockDeliveryAssignmentFindOne = jest.fn();

jest.unstable_mockModule("../app/models/order.js", () => ({
  default: {
    findOne: mockOrderFindOne,
    findOneAndUpdate: mockOrderFindOneAndUpdate,
  },
}));

jest.unstable_mockModule("../app/models/delivery.js", () => ({
  default: { findById: mockDeliveryFindById },
}));

jest.unstable_mockModule("../app/models/deliveryAssignment.js", () => ({
  default: { findOne: mockDeliveryAssignmentFindOne },
}));

jest.unstable_mockModule("../app/queues/orderQueues.js", () => ({
  sellerTimeoutQueue: null,
  deliveryTimeoutQueue: null,
  orderActivationQueue: null,
  extraPaymentTimeoutQueue: null,
  JOB_NAMES: {},
}));

jest.unstable_mockModule("../app/config/redis.js", () => ({
  getRedisClient: () => null,
}));

jest.unstable_mockModule("../app/modules/notifications/notification.emitter.js", () => ({
  emitNotificationEvent: jest.fn(),
}));

jest.unstable_mockModule("../app/services/orderTimelineService.js", () => ({
  logOrderEvent: jest.fn(),
}));

jest.unstable_mockModule("../app/utils/orderLookup.js", () => ({
  requireCanonicalOrderId: async (id) => id,
  orderMatchQueryFromRouteParam: (id) => ({ orderId: id }),
}));

jest.unstable_mockModule("../app/services/orderSocketEmitter.js", () => ({
  emitOrderStatusUpdate: jest.fn(),
  emitToSeller: jest.fn(),
  emitToDelivery: jest.fn(),
  emitToCustomer: jest.fn(),
  emitDeliveryBroadcastForSeller: jest.fn(),
  retractDeliveryBroadcastForOrder: jest.fn(),
}));

const {
  RIDER_ASSIGNABLE_STATUSES,
  adminAssignRiderAtomic,
} = await import("../app/services/orderWorkflowService.js");
const { WORKFLOW_STATUS } = await import("../app/constants/orderWorkflow.js");

const RIDER_ID = new mongoose.Types.ObjectId().toString();
const ADMIN_ID = new mongoose.Types.ObjectId().toString();

beforeEach(() => {
  jest.clearAllMocks();
  mockDeliveryFindById.mockReturnValue({
    select: () => ({
      lean: async () => ({
        _id: RIDER_ID,
        name: "Rider One",
        phone: "9999999999",
        vehicleType: "bike",
        vehicleNumber: "MP09AB1234",
        isOnline: true,
        isVerified: true,
        location: { coordinates: [75.85, 22.71] },
      }),
    }),
  });
  mockDeliveryAssignmentFindOne.mockReturnValue({
    sort: async () => null,
  });
});

describe("RIDER_ASSIGNABLE_STATUSES", () => {
  test("includes confirmed and post-confirm non-terminal statuses and excludes pre-confirm/terminal", () => {
    expect(RIDER_ASSIGNABLE_STATUSES).toEqual(
      expect.arrayContaining([
        WORKFLOW_STATUS.SELLER_ACCEPTED,
        WORKFLOW_STATUS.SCHEDULED_HOLD,
        WORKFLOW_STATUS.AWAITING_EXTRA_PAYMENT,
        WORKFLOW_STATUS.DELIVERY_SEARCH,
        WORKFLOW_STATUS.EXTERNAL_LOGISTICS_PENDING,
        WORKFLOW_STATUS.DELIVERY_ASSIGNED,
        WORKFLOW_STATUS.PICKUP_READY,
        WORKFLOW_STATUS.HANDED_OVER_TO_LOGISTICS,
        WORKFLOW_STATUS.CUSTOMER_PICKUP_READY,
        WORKFLOW_STATUS.OUT_FOR_DELIVERY,
      ]),
    );
    expect(RIDER_ASSIGNABLE_STATUSES).not.toContain(WORKFLOW_STATUS.CREATED);
    expect(RIDER_ASSIGNABLE_STATUSES).not.toContain(WORKFLOW_STATUS.SELLER_PENDING);
    expect(RIDER_ASSIGNABLE_STATUSES).not.toContain(WORKFLOW_STATUS.PREORDER_HOLD);
    expect(RIDER_ASSIGNABLE_STATUSES).not.toContain(WORKFLOW_STATUS.DELIVERED);
    expect(RIDER_ASSIGNABLE_STATUSES).not.toContain(WORKFLOW_STATUS.CANCELLED);
    expect(RIDER_ASSIGNABLE_STATUSES).not.toContain(WORKFLOW_STATUS.DISPUTED);
  });
});

describe("adminAssignRiderAtomic", () => {
  test("assigns rider on PICKUP_READY without regressing workflowStatus", async () => {
    mockOrderFindOne.mockReturnValue({
      select: () => ({
        lean: async () => ({
          orderId: "ORD-1",
          workflowVersion: 2,
          workflowStatus: WORKFLOW_STATUS.PICKUP_READY,
          status: "packed",
          deliveryBoy: null,
        }),
      }),
    });
    mockOrderFindOneAndUpdate.mockReturnValue({
      populate: async () => ({
        orderId: "ORD-1",
        workflowStatus: WORKFLOW_STATUS.PICKUP_READY,
        status: "packed",
        customer: "cust-1",
        seller: { _id: "seller-1" },
      }),
    });

    const res = await adminAssignRiderAtomic(ADMIN_ID, "ORD-1", RIDER_ID);
    expect(res.order.workflowStatus).toBe(WORKFLOW_STATUS.PICKUP_READY);

    const [, updateDoc] = mockOrderFindOneAndUpdate.mock.calls[0];
    expect(updateDoc.$set.workflowStatus).toBeUndefined();
    expect(updateDoc.$set.status).toBeUndefined();
    expect(updateDoc.$set.deliveryRiderStep).toBe(1);
    expect(String(updateDoc.$set.deliveryBoy)).toBe(RIDER_ID);
  });

  test("transitions SELLER_ACCEPTED to DELIVERY_ASSIGNED", async () => {
    mockOrderFindOne.mockReturnValue({
      select: () => ({
        lean: async () => ({
          orderId: "ORD-2",
          workflowVersion: 2,
          workflowStatus: WORKFLOW_STATUS.SELLER_ACCEPTED,
          status: "confirmed",
          deliveryBoy: null,
        }),
      }),
    });
    mockOrderFindOneAndUpdate.mockReturnValue({
      populate: async () => ({
        orderId: "ORD-2",
        workflowStatus: WORKFLOW_STATUS.DELIVERY_ASSIGNED,
        status: "confirmed",
        customer: "cust-1",
        seller: { _id: "seller-1" },
      }),
    });

    await adminAssignRiderAtomic(ADMIN_ID, "ORD-2", RIDER_ID);
    const [, updateDoc] = mockOrderFindOneAndUpdate.mock.calls[0];
    expect(updateDoc.$set.workflowStatus).toBe(WORKFLOW_STATUS.DELIVERY_ASSIGNED);
    expect(updateDoc.$set.status).toBe("confirmed");
  });

  test("rejects SELLER_PENDING with 409", async () => {
    mockOrderFindOne.mockReturnValue({
      select: () => ({
        lean: async () => ({
          orderId: "ORD-3",
          workflowVersion: 2,
          workflowStatus: WORKFLOW_STATUS.SELLER_PENDING,
          status: "pending",
          deliveryBoy: null,
        }),
      }),
    });

    await expect(adminAssignRiderAtomic(ADMIN_ID, "ORD-3", RIDER_ID)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(mockOrderFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
