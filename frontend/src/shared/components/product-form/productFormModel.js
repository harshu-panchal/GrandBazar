const idOf = (value) => value?._id || value?.id || value || "";

export const PRODUCT_FORM_TABS = [
  ["general", "General info"],
  ["search", "Search & names"],
  ["price", "Price & tax"],
  ["stock", "Stock & unit"],
  ["legal", "Food & legal"],
  ["delivery", "Delivery & policy"],
  ["variants", "Item variants"],
  ["addons", "Add-ons"],
  ["groups", "Groups"],
  ["photos", "Photos"],
];

export function createProductFormState(source = {}) {
  const variants = Array.isArray(source.variants) && source.variants.length
    ? source.variants
    : [{ name: "Standard", price: source.price || "", salePrice: source.salePrice || "", stock: source.stock ?? 0, sku: source.sku || "", barcode: "", unit: source.unit || "", netQuantity: source.netQuantity || "" }];
  return {
    sellerId: idOf(source.sellerId),
    name: source.name || "", slug: source.slug || "", sku: source.sku || "",
    description: source.description || "", brand: source.brand || "", barcode: source.barcode || "",
    productDisclaimer: source.productDisclaimer || "", status: source.status || "active",
    headerId: idOf(source.headerId), categoryId: idOf(source.categoryId), subcategoryId: idOf(source.subcategoryId),
    foodType: source.foodType || "", tags: Array.isArray(source.tags) ? source.tags.join(", ") : (source.tags || ""),
    searchSynonyms: (source.searchSynonyms || source.alternativeNames || []).join?.(", ") || "",
    localizedNames: Array.isArray(source.localizedNames) ? source.localizedNames : [],
    hsnCode: source.hsnCode || "", gstStatus: source.gstStatus || "taxable",
    gstSlabOverride: source.gstSlabOverride ?? "", isTaxInclusive: false,
    unit: source.unit || "", netQuantity: source.netQuantity || "", lowStockAlert: source.lowStockAlert ?? 5,
    minOrderQuantity: source.minOrderQuantity ?? 1, maxOrderQuantity: source.maxOrderQuantity ?? "",
    variableWeight: Boolean(source.variableWeight), isPreorderEligible: Boolean(source.isPreorderEligible),
    preorderExpectedDate: source.preorderExpectedDate?.slice?.(0, 10) || "",
    packagingCharge: source.packagingCharge ?? "", variants,
    legal: {
      inheritStoreFssai: source.legal?.inheritStoreFssai !== false,
      fssaiLicenseNumber: source.legal?.fssaiLicenseNumber || "", fssaiLicenseExpiry: source.legal?.fssaiLicenseExpiry?.slice?.(0, 10) || "",
      manufactureDate: source.legal?.manufactureDate?.slice?.(0, 10) || "", batchNumber: source.legal?.batchNumber || "",
      countryOfOrigin: source.legal?.countryOfOrigin || "India", manufacturerPacker: source.legal?.manufacturerPacker || "",
      storageInstructions: source.legal?.storageInstructions || "", ingredients: source.legal?.ingredients || "",
      allergens: source.legal?.allergens || [], ageRestricted: Boolean(source.legal?.ageRestricted), prescriptionOnly: Boolean(source.legal?.prescriptionOnly),
      expiryDate: source.legal?.expiryDate?.slice?.(0, 10) || source.expiryDate?.slice?.(0, 10) || "",
    },
    preparationTimeMinutes: source.preparationTimeMinutes ?? "", dimensions: source.dimensions || {},
    returnPolicy: source.returnPolicy || "inherit", handlingFlags: source.handlingFlags || {},
    deliveryOptions: source.deliveryOptions || { mode: "inherit", customerPickup: false, sellerDelivery: false, platformLogistics: true },
    addons: (source.addons || []).map(idOf), relatedProducts: (source.relatedProducts || []).map(idOf),
    mainImage: source.mainImage || "", galleryImages: source.galleryImages || [], mainImageFile: null, galleryFiles: [],
    applyCommission: Boolean(source.applyCommission), adminCommissionType: source.adminCommissionType || "percentage",
    adminCommissionValue: source.adminCommissionValue ?? source.adminCommission ?? "", adminCommissionFixedRule: source.adminCommissionFixedRule || "per_qty",
    commissionOverrideReason: source.commissionOverrideReason || "", commissionEffectiveFrom: source.commissionEffectiveFrom?.slice?.(0, 10) || "",
    marketingFlag: source.marketingFlag || "none", isFeatured: Boolean(source.isFeatured),
    syncToSellers: false,
  };
}

export function getProductFormErrorsByTab(state, { draft = false, catalog = false, admin = false, edit = false } = {}) {
  const byTab = {};
  const skipOptional = catalog || edit;
  const add = (tab, msg) => {
    if (!byTab[tab]) byTab[tab] = [];
    byTab[tab].push(msg);
  };

  if (admin && !catalog && !state.sellerId) add("general", "Seller / store is required");
  if (!String(state.name || "").trim()) add("general", "Product title is required");
  if (draft) return byTab;

  if (!String(state.description || "").trim()) add("general", "Description is required");
  if (!state.foodType) add("general", "Food type is required");

  if (!skipOptional) {
    if (!String(state.hsnCode || "").trim()) add("price", "HSN code is required");
    if (!state.gstStatus) add("price", "GST status is required");
  }

  if (!state.unit) add("stock", "Unit is required");
  if (!(Number(state.netQuantity) > 0)) add("stock", "Net quantity must be greater than zero");
  if (state.maxOrderQuantity && Number(state.maxOrderQuantity) < Number(state.minOrderQuantity || 1)) {
    add("stock", "Maximum quantity cannot be below minimum quantity");
  }

  if (!skipOptional) {
    const food = ["veg", "non_veg", "egg"].includes(state.foodType);
    if (food && !state.legal?.inheritStoreFssai && !String(state.legal?.fssaiLicenseNumber || "").trim()) {
      add("legal", "FSSAI licence is required");
    }
    if (food && !String(state.legal?.ingredients || "").trim()) add("legal", "Ingredients are required");
    if (food && !state.legal?.expiryDate) add("legal", "Expiry or best-before date is required");
    if (!String(state.legal?.countryOfOrigin || "").trim()) add("legal", "Country of origin is required");

    if (state.preparationTimeMinutes === "" || state.preparationTimeMinutes === null || !(Number(state.preparationTimeMinutes) >= 0)) {
      add("delivery", "Preparation time is required");
    }
  }
  if (!state.returnPolicy) add("delivery", "Return policy is required");

  if (!catalog && !state.variants?.some((variant) => Number(variant.price) > 0)) {
    add("variants", "At least one priced variant is required");
  }

  if (!state.headerId) add("groups", "Main group is required");
  if (!state.categoryId) add("groups", "Category is required");
  if (!state.subcategoryId) add("groups", "Sub-category is required");

  if (!skipOptional && !(state.mainImage || state.mainImageFile)) add("photos", "Main image is required");
  if ((state.galleryImages?.length || 0) + (state.galleryFiles?.length || 0) > 6) {
    add("photos", "Only six gallery images are allowed");
  }

  return byTab;
}

export function validateProductForm(state, options = {}) {
  const byTab = getProductFormErrorsByTab(state, options);
  const firstTab = PRODUCT_FORM_TABS.find(([id]) => byTab[id]?.length)?.[0];
  return firstTab ? byTab[firstTab][0] : "";
}

export function productPayload(state, { catalog = false, intent = "publish" } = {}) {
  const variants = state.variants.map((variant) => {
    const normalized = { ...variant };
    delete normalized.id;
    return normalized;
  });
  const first = variants.find((variant) => Number(variant.price) > 0) || variants[0] || {};
  return {
    ...state,
    formVersion: "v2", saveIntent: intent,
    price: Number(first.price || 0), salePrice: Number(first.salePrice || 0), stock: Number(first.stock || 0),
    tags: String(state.tags || "").split(",").map((v) => v.trim()).filter(Boolean),
    searchSynonyms: String(state.searchSynonyms || "").split(",").map((v) => v.trim()).filter(Boolean),
    alternativeNames: String(state.searchSynonyms || "").split(",").map((v) => v.trim()).filter(Boolean),
    variants, isTaxInclusive: false,
    expiryDate: state.legal.expiryDate || null,
    status: intent === "draft" ? "inactive" : "active",
    ...(catalog ? { legal: { ...state.legal, expiryDate: state.legal.expiryDate || null } } : {}),
  };
}

export function toProductFormData(state, options = {}) {
  const payload = productPayload(state, options);
  const data = new FormData();
  const jsonFields = new Set(["tags", "searchSynonyms", "alternativeNames", "localizedNames", "variants", "addons", "relatedProducts", "legal", "dimensions", "handlingFlags", "deliveryOptions", "galleryImages"]);
  Object.entries(payload).forEach(([key, value]) => {
    if (["mainImageFile", "galleryFiles"].includes(key) || value === undefined || value === null) return;
    if (key === "mainImage" && state.mainImageFile) return;
    data.append(key, jsonFields.has(key) ? JSON.stringify(value) : String(value));
  });
  if (state.mainImageFile) data.append("mainImage", state.mainImageFile);
  state.galleryFiles.forEach((file) => data.append("galleryImages", file));
  data.set("retainedGalleryImages", JSON.stringify(state.galleryImages));
  return data;
}
