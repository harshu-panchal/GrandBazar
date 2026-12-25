import { jest } from "@jest/globals";
import mongoose from "mongoose";

const mockCartFindOne = jest.fn();
const mockCartFindById = jest.fn();
const mockProductFind = jest.fn();
const mockGetAdvanceBookingMap = jest.fn();
const mockAssertCartPreorderRules = jest.fn();

class MockCart {
  constructor({ customerId, items = [] }) {
    this._id = "cart-1";
    this.customerId = customerId;
    this.items = items;
    this.save = jest.fn().mockResolvedValue(this);
  }
}
MockCart.findOne = mockCartFindOne;
MockCart.findById = mockCartFindById;

jest.unstable_mockModule("../app/models/cart.js", () => ({
  default: MockCart,
}));

jest.unstable_mockModule("../app/models/product.js", () => ({
  default: {
    find: mockProductFind,
  },
}));

jest.unstable_mockModule("../app/models/store.js", () => ({
  default: { findById: jest.fn() },
}));

jest.unstable_mockModule("../app/services/preOrderCampaignService.js", () => ({
  assertProductBookableForCart: jest.fn(),
  assertCartPreorderRules: mockAssertCartPreorderRules,
  getAdvanceBookingMapForProductIds: mockGetAdvanceBookingMap,
}));

const { syncCart } = await import("../app/controller/cartController.js");

function makeRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe("cartController syncCart", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetAdvanceBookingMap.mockResolvedValue(new Map());
    mockAssertCartPreorderRules.mockResolvedValue({ hasPreorder: false, campaignId: null });
  });

  test("returns 400 when items is not an array", async () => {
    const req = { user: { id: "cust-1" }, body: { items: "bad" } };
    const res = makeRes();

    await syncCart(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  test("saves valid items to DB with single-store and stock clamping", async () => {
    const prod1 = new mongoose.Types.ObjectId().toString();
    const prod2 = new mongoose.Types.ObjectId().toString();
    const otherStoreProd = new mongoose.Types.ObjectId().toString();

    const cartDoc = new MockCart({ customerId: "cust-1", items: [] });
    mockCartFindOne.mockResolvedValue(cartDoc);

    mockProductFind.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            _id: prod1,
            sellerId: "store-1",
            price: 100,
            salePrice: 90,
            stock: 5,
            minOrderQuantity: 1,
            maxOrderQuantity: 3,
            variants: [],
          },
          {
            _id: prod2,
            sellerId: "store-1",
            price: 50,
            stock: 10,
            variants: [{ sku: "V1", name: "500g", stock: 2 }],
          },
          {
            _id: otherStoreProd,
            sellerId: "store-2",
            price: 200,
            stock: 10,
            variants: [],
          },
        ]),
      }),
    });

    mockCartFindById.mockReturnValue({
      populate: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: "cart-1", items: [] }),
      }),
    });

    const req = {
      user: { id: "cust-1" },
      body: {
        items: [
          { productId: prod1, quantity: 2 },
          { productId: prod1, quantity: 4 }, // merged -> 6, clamped to maxOrderQuantity 3
          { productId: prod2, variantSku: "V1", quantity: 5 }, // clamped to variant stock 2
          { productId: otherStoreProd, quantity: 1 }, // dropped by single-store rule
        ],
      },
    };
    const res = makeRes();

    await syncCart(req, res);

    expect(cartDoc.save).toHaveBeenCalledTimes(1);
    expect(cartDoc.items).toEqual([
      expect.objectContaining({ productId: prod1, variantSku: "", quantity: 3, sellerId: "store-1" }),
      expect.objectContaining({ productId: prod2, variantSku: "V1", quantity: 2, sellerId: "store-1" }),
    ]);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test("clears cart in DB when syncing an empty array", async () => {
    const cartDoc = new MockCart({
      customerId: "cust-1",
      items: [{ productId: new mongoose.Types.ObjectId().toString(), quantity: 1 }],
    });
    mockCartFindOne.mockResolvedValue(cartDoc);
    mockCartFindById.mockReturnValue({
      populate: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: "cart-1", items: [] }),
      }),
    });

    const req = { user: { id: "cust-1" }, body: { items: [] } };
    const res = makeRes();

    await syncCart(req, res);

    expect(cartDoc.items).toEqual([]);
    expect(cartDoc.save).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
