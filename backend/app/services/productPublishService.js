import Product from "../models/product.js";
import { enqueueProductIndex } from "./searchSyncService.js";
import { invalidate, buildKey } from "./cacheService.js";
import { assertCanPublishProduct, assertCanCreateFreeTierProduct } from "./subscriptionService.js";
export async function publishProductPricing({
  productId,
  storeId,
  price,
  salePrice = 0,
  stock = 0,
}) {
  const product = await Product.findOne({ _id: productId, sellerId: storeId });
  if (!product) {
    throw new Error("Product not found");
  }

  if (product.isPublished === true) {
    throw new Error("Product is already published");
  }

  const parsedPrice = Number(price);
  const parsedStock = Number(stock);
  const parsedSalePrice = Number(salePrice) || 0;

  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    throw new Error("Price must be greater than 0");
  }

  if (!Number.isFinite(parsedStock) || parsedStock < 0) {
    throw new Error("Stock must be 0 or greater");
  }
  if (parsedSalePrice > parsedPrice) {
    throw new Error("Sale price cannot exceed MRP");
  }

  await assertCanPublishProduct(storeId, 1);
  // No-op unless admin has switched Setting.freeTierEnforcementMode to
  // "hard" — in the default "soft" mode this never blocks, only the
  // checkout-time commission surcharge applies.
  await assertCanCreateFreeTierProduct(storeId);

  product.price = parsedPrice;
  product.salePrice = parsedSalePrice;
  product.stock = parsedStock;
  // An imported product carries a single auto-created default variant that
  // mirrors the product-level figures. Pricing is set here, not per variant, so
  // the default variant has to follow — otherwise it stays at 0 and any order
  // placed against it (the customer sheet sends a variantSku whenever variants
  // exist) would recompute the product's stock down to 0. Multi-variant
  // products are priced per variant elsewhere and are left alone.
  if (Array.isArray(product.variants) && product.variants.length === 1) {
    product.variants[0].price = parsedPrice;
    product.variants[0].salePrice = parsedSalePrice;
    product.variants[0].stock = parsedStock;
  }
  product.status = "active";
  product.isPublished = true;
  product.isCurrentlyAvailable = true;
  product.isHidden = false;
  if (!product.approvalStatus || product.approvalStatus === "pending") {
    product.approvalStatus = "approved";
  }

  // Bug #250: Calculate commission-inclusive customerPrice & customerSalePrice
  try {
    const { computeCustomerPriceFieldsForWrite } = await import("./finance/customerPriceService.js");
    const customerPriceFields = await computeCustomerPriceFieldsForWrite(product.toObject());
    Object.assign(product, customerPriceFields);
  } catch (err) {
    console.error("Failed to compute customer price in publishProductPricing:", err);
  }

  await product.save();

  await enqueueProductIndex(product._id.toString());
  await invalidate(`cache:catalog:product:${product._id.toString()}`);

  try {
    await invalidate(buildKey("catalog", "productList", "*"));
    await invalidate("cache:offersections:public:*");
  } catch {
    // non-fatal cache invalidation
  }

  return product;
}

export async function bulkPublishProductPricing({ storeId, items = [] }) {
  if (!Array.isArray(items) || !items.length) {
    throw new Error("At least one product pricing item is required");
  }

  const published = [];
  const errors = [];

  for (const item of items) {
    try {
      const product = await publishProductPricing({
        productId: item.productId,
        storeId,
        price: item.price,
        salePrice: item.salePrice,
        stock: item.stock,
      });
      published.push(product._id);
    } catch (error) {
      errors.push({
        productId: item.productId,
        error: error.message,
      });
    }
  }

  return {
    published,
    errors,
    publishedCount: published.length,
  };
}

export async function getUnpublishedProductsForStore(storeId) {
  return Product.find({
    sellerId: storeId,
    isPublished: false,
  })
    .sort({ createdAt: -1 })
    .lean();
}

async function invalidateProductCaches(product) {
  await enqueueProductIndex(product._id.toString());
  await invalidate(`cache:catalog:product:${product._id.toString()}`);
  try {
    await invalidate(buildKey("catalog", "productList", "*"));
    await invalidate("cache:offersections:public:*");
  } catch {
    // non-fatal cache invalidation
  }
}

export async function toggleProductStatus({ productId, storeId }) {
  const product = await Product.findOne({ _id: productId, sellerId: storeId });
  if (!product) {
    throw new Error("Product not found");
  }
  if (product.isPublished === false) {
    throw new Error("Complete pricing for this product before toggling availability");
  }

  const goingActive = product.status !== "active";
  product.status = goingActive ? "active" : "inactive";

  // Bug #259/#260 — bidirectional sync between availability and hidden state
  if (goingActive) {
    // Turning availability ON → remove hidden flag so product appears in listings
    product.isHidden = false;
    product.isCurrentlyAvailable = true;
  } else {
    // Turning availability OFF → also hide the product from customer listings
    product.isHidden = true;
    product.isCurrentlyAvailable = false;
  }

  await product.save();
  await invalidateProductCaches(product);

  return product;
}

export async function pauseProduct({ productId, storeId, hours }) {
  const product = await Product.findOne({ _id: productId, sellerId: storeId });
  if (!product) {
    throw new Error("Product not found");
  }

  const parsedHours = Number(hours);
  if (!Number.isFinite(parsedHours) || parsedHours <= 0) {
    throw new Error("hours must be a positive number");
  }

  product.availability = product.availability || {};
  product.availability.pausedUntil = new Date(Date.now() + parsedHours * 60 * 60 * 1000);
  product.isCurrentlyAvailable = false;
  product.isHidden = true;
  await product.save();
  await invalidateProductCaches(product);

  return product;
}

export async function unpauseProduct({ productId, storeId }) {
  const product = await Product.findOne({ _id: productId, sellerId: storeId });
  if (!product) {
    throw new Error("Product not found");
  }

  product.availability = product.availability || {};
  product.availability.pausedUntil = null;
  const { currentMinutesInZone, parseTimeToMinutes, isMinutesWithinWindow } = await import(
    "../utils/scheduleDateUtils.js"
  );
  const { dailyStartTime, dailyEndTime } = product.availability;
  const withinDailyWindow =
    dailyStartTime && dailyEndTime
      ? isMinutesWithinWindow(
          currentMinutesInZone(),
          parseTimeToMinutes(dailyStartTime),
          parseTimeToMinutes(dailyEndTime),
        )
      : false;
  product.isCurrentlyAvailable = !withinDailyWindow;
  product.isHidden = withinDailyWindow;
  await product.save();
  await invalidateProductCaches(product);

  return product;
}
