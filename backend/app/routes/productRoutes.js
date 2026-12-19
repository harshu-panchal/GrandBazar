import express from "express";
import {
    getProducts,
    getSellerProducts,
    createProduct,
    updateProduct,
    deleteProduct,
    getProductById,
    getModerationProducts,
    approveProduct,
    bulkUpdateProductsAdmin,
    rejectProduct,
    publishSellerProduct,
    bulkPublishSellerProducts,
    getUnpublishedSellerProducts,
    toggleSellerProductStatus,
    pauseSellerProduct,
    unpauseSellerProduct,
    getTrendingSearchesController,
    getTrendingProductsController,
    getSimilarProductsController,
    getOtherSellersForProductController,
    checkProductStockController,
    getProductAddonMappingsController,
    getSuggestedAddonsController,
    estimateCustomerPrice,
} from "../controller/productController.js";
import { adjustStock, adjustVariantStock, getStockHistory } from "../controller/stockController.js";
import {
    verifyToken,
    allowRoles,
    optionalVerifyToken,
    requireApprovedSeller,
    resolveActiveStore,
    checkSubSellerPermission,
    requireBusinessModelChosen,
    requireSellerOperational,
} from "../middleware/authMiddleware.js";
import multer from "multer";
import { cachePublicResponse } from "../middleware/responseCache.js";

const storage = multer.memoryStorage();
const upload = multer({ storage });

const router = express.Router();

// Public routes with optional auth (to detect admin/seller vs customer)
router.get("/", cachePublicResponse(), optionalVerifyToken, getProducts);
router.get("/search/trending", getTrendingSearchesController);
router.get("/trending", cachePublicResponse(), optionalVerifyToken, getTrendingProductsController);

const sellerChain = [verifyToken, allowRoles("seller"), resolveActiveStore, requireApprovedSeller, requireBusinessModelChosen, requireSellerOperational];

// Seller protected routes
router.get("/seller/me", ...sellerChain, checkSubSellerPermission("products", "read"), getSellerProducts);
router.post("/seller/estimate-customer-price", ...sellerChain, checkSubSellerPermission("products", "read"), estimateCustomerPrice);
router.get("/seller/unpublished", ...sellerChain, checkSubSellerPermission("products", "read"), getUnpublishedSellerProducts);
router.patch("/seller/publish-bulk", ...sellerChain, checkSubSellerPermission("products", "write"), bulkPublishSellerProducts);
router.patch("/seller/:id/publish", ...sellerChain, checkSubSellerPermission("products", "write"), publishSellerProduct);
router.patch("/seller/:id/toggle-status", ...sellerChain, checkSubSellerPermission("products", "write"), toggleSellerProductStatus);
router.patch("/seller/:id/pause", ...sellerChain, checkSubSellerPermission("products", "write"), pauseSellerProduct);
router.patch("/seller/:id/unpause", ...sellerChain, checkSubSellerPermission("products", "write"), unpauseSellerProduct);
router.get("/stock-history", ...sellerChain, checkSubSellerPermission("inventory", "read"), getStockHistory);
router.post("/adjust-stock", ...sellerChain, checkSubSellerPermission("inventory", "write"), adjustStock);
router.post("/adjust-variant-stock", ...sellerChain, checkSubSellerPermission("inventory", "write"), adjustVariantStock);
router.get("/moderation", verifyToken, allowRoles("admin"), getModerationProducts);
router.get("/:id/addon-mappings", verifyToken, allowRoles("admin"), getProductAddonMappingsController);
router.get("/:id/suggested-addons", verifyToken, allowRoles("admin", "seller"), getSuggestedAddonsController);
router.patch("/admin/bulk-update", verifyToken, allowRoles("admin"), bulkUpdateProductsAdmin);
router.patch("/moderation/:id/approve", verifyToken, allowRoles("admin"), approveProduct);
router.patch("/moderation/:id/reject", verifyToken, allowRoles("admin"), rejectProduct);
router.get("/:id/similar", cachePublicResponse(), optionalVerifyToken, getSimilarProductsController);
router.get("/:id/other-sellers", cachePublicResponse(), optionalVerifyToken, getOtherSellersForProductController);
router.post("/check-stock", optionalVerifyToken, checkProductStockController);
// Short TTL: product detail shows stock/availability. Anonymous only (buyers are logged-in and
// bypass the cache), and the base product doc is already cached ~300s internally, so this adds no
// new staleness — it just keeps the per-request location/availability work off the DB pool.
router.get("/:id", cachePublicResponse({ ttlSeconds: 90 }), optionalVerifyToken, getProductById);

router.post(
    "/",
    verifyToken,
    allowRoles("seller", "admin"),
    resolveActiveStore,
    requireApprovedSeller,
    requireBusinessModelChosen,
    checkSubSellerPermission("products", "write"),
    upload.any(),
    createProduct
);

router.put(
    "/:id",
    verifyToken,
    allowRoles("seller", "admin"),
    resolveActiveStore,
    requireApprovedSeller,
    requireBusinessModelChosen,
    checkSubSellerPermission("products", "write"),
    upload.any(),
    updateProduct
);

router.delete(
    "/:id",
    verifyToken,
    allowRoles("seller", "admin"),
    resolveActiveStore,
    requireApprovedSeller,
    requireBusinessModelChosen,
    checkSubSellerPermission("products", "write"),
    deleteProduct
);

export default router;
