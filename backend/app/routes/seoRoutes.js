import express from "express";
import { cachePublicResponse } from "../middleware/responseCache.js";
import {
  getPublicProductSeo,
  getPublicStoreSeo,
  getPublicCategorySeo,
  getPublicOfferSeo,
  getDiscoverCityData,
  getDiscoverPincodeData,
} from "../controller/publicSeoController.js";

const router = express.Router();

router.get("/products/:slugAndId", cachePublicResponse(), getPublicProductSeo);
router.get("/stores/:slugAndId", cachePublicResponse(), getPublicStoreSeo);
router.get("/categories/:slugAndId", cachePublicResponse(), getPublicCategorySeo);
router.get("/offers/:slugAndId", getPublicOfferSeo);
router.get("/discover/:citySlug", cachePublicResponse(), getDiscoverCityData);
router.get("/discover/:citySlug/:pincode", cachePublicResponse(), getDiscoverPincodeData);

export default router;
