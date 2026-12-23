import CatalogBundle from "../models/catalogBundle.js";
import CatalogProduct from "../models/catalogProduct.js";
import Category from "../models/category.js";
import Product from "../models/product.js";
import Store from "../models/store.js";
import StoreBundleImport from "../models/storeBundleImport.js";
import { resolveCategoryName } from "./entityNameCache.js";
import { isStoreApplicationApproved } from "./storeService.js";
import { getStoreCategoryList } from "./storeService.js";
import { createProductFromCatalog } from "./catalogClaimService.js";
import { invalidate, buildKey } from "./cacheService.js";
import { assertCanAddProduct } from "./subscriptionService.js";

export async function resolveStoreHeaderIds(store) {
  const headerNames = getStoreCategoryList(store);
  if (!headerNames.length) return [];

  const headers = await Category.find({
    type: "header",
    status: "active",
    name: { $in: headerNames },
  }).lean();

  return headers;
}

export async function formatBundleRecord(bundle, options = {}) {
  const rawHeaderIds = Array.isArray(bundle.headerIds) && bundle.headerIds.length
    ? bundle.headerIds
    : bundle.headerId
      ? [bundle.headerId]
      : [];
  const headerIds = [...new Set(rawHeaderIds.map(String))];
  const subcategoryIds = [...new Set((bundle.subcategoryIds || []).map(String))];

  const [resolvedHeaderNames, resolvedSubcategoryNames] = await Promise.all([
    Promise.all(headerIds.map((id) => resolveCategoryName(id))),
    Promise.all(subcategoryIds.map((id) => resolveCategoryName(id))),
  ]);

  const headerNames = resolvedHeaderNames.filter(Boolean);
  const subcategoryNames = resolvedSubcategoryNames.filter(Boolean);
  const subcategories = subcategoryIds.map((id, idx) => ({
    id,
    _id: id,
    name: resolvedSubcategoryNames[idx] || "Unknown",
  }));

  const productIds = (bundle.catalogProductIds || []).map((id) => String(id));
  let imported = false;
  if (options.storeId) {
    const importRecord = await StoreBundleImport.findOne({
      storeId: options.storeId,
      bundleId: bundle._id,
    }).lean();
    imported = Boolean(importRecord);
  }

  return {
    id: String(bundle._id),
    _id: bundle._id,
    code: bundle.code || "",
    name: bundle.name,
    description: bundle.description || "",
    headerId: bundle.headerId || headerIds[0] || null,
    headerIds,
    headerName: headerNames.length ? headerNames.join(", ") : "Unknown",
    headerNames,
    subcategoryIds,
    subcategoryNames,
    subcategories,
    catalogProductIds: productIds,
    productCount: productIds.length,
    isActive: bundle.isActive !== false,
    imported,
    createdAt: bundle.createdAt,
    updatedAt: bundle.updatedAt,
  };
}

export async function listCatalogBundles({ headerId, subcategoryId, isActive, search } = {}) {
  const query = {};
  const andClauses = [];

  if (headerId && headerId !== "all") {
    andClauses.push({ $or: [{ headerIds: headerId }, { headerId }] });
  }
  if (subcategoryId && subcategoryId !== "all") {
    andClauses.push({ subcategoryIds: subcategoryId });
  }
  if (isActive !== undefined && isActive !== "all") {
    query.isActive = isActive === true || isActive === "true";
  }
  if (search && String(search).trim()) {
    const term = String(search).trim();
    andClauses.push({
      $or: [
        { code: { $regex: term, $options: "i" } },
        { name: { $regex: term, $options: "i" } },
      ],
    });
  }

  if (andClauses.length === 1) {
    Object.assign(query, andClauses[0]);
  } else if (andClauses.length > 1) {
    query.$and = andClauses;
  }

  const bundles = await CatalogBundle.find(query).sort({ updatedAt: -1 }).lean();
  return Promise.all(bundles.map((bundle) => formatBundleRecord(bundle)));
}

export async function getCatalogBundleById(bundleId) {
  const bundle = await CatalogBundle.findById(bundleId).lean();
  if (!bundle) return null;

  const formatted = await formatBundleRecord(bundle);
  const products = await CatalogProduct.find({
    _id: { $in: bundle.catalogProductIds || [] },
  }).lean();

  return { ...formatted, products };
}

export async function validateBundlePayload({ headerId, subcategoryIds, catalogProductIds }) {
  const subIds = [...new Set((Array.isArray(subcategoryIds) ? subcategoryIds : []).map(String).filter(Boolean))];
  const ids = [...new Set((Array.isArray(catalogProductIds) ? catalogProductIds : []).map(String).filter(Boolean))];

  if (!subIds.length && !headerId) {
    throw new Error("At least one sub-category is required");
  }

  if (!ids.length) {
    throw new Error("At least one catalog product is required");
  }

  const products = await CatalogProduct.find({ _id: { $in: ids } }).lean();
  if (products.length !== ids.length) {
    throw new Error("One or more catalog products were not found");
  }

  if (subIds.length) {
    const subcategories = await Category.find({
      _id: { $in: subIds },
      type: "subcategory",
    }).lean();
    if (subcategories.length !== subIds.length) {
      throw new Error("One or more selected sub-categories are invalid");
    }

    const subSet = new Set(subIds);
    const invalidSub = products.find((product) => !subSet.has(String(product.subcategoryId)));
    if (invalidSub) {
      throw new Error("All catalog products must belong to the selected sub-categories");
    }

    const parentCatIds = [...new Set(subcategories.map((s) => s.parentId).filter(Boolean).map(String))];
    const parentCats = parentCatIds.length
      ? await Category.find({ _id: { $in: parentCatIds } }).lean()
      : [];
    const headerIds = [...new Set([
      ...parentCats.map((c) => c.parentId).filter(Boolean).map(String),
      ...products.map((p) => p.headerId).filter(Boolean).map(String),
    ])];

    return {
      headerId: headerIds[0] || null,
      headerIds,
      subcategoryIds: subIds,
      products,
    };
  }

  // Legacy single-header fallback
  const header = await Category.findOne({ _id: headerId, type: "header" });
  if (!header) {
    throw new Error("Invalid header category");
  }

  const invalidHeader = products.find(
    (product) => String(product.headerId) !== String(headerId),
  );
  if (invalidHeader) {
    throw new Error("All catalog products must belong to the selected header category");
  }

  const derivedSubIds = [...new Set(products.map((p) => p.subcategoryId).filter(Boolean).map(String))];
  return {
    headerId: header._id,
    headerIds: [String(header._id)],
    subcategoryIds: derivedSubIds,
    products,
  };
}

export async function createCatalogBundle({ payload, adminId }) {
  const { headerId, headerIds, subcategoryIds, products } = await validateBundlePayload(payload);
  const bundle = await CatalogBundle.create({
    name: payload.name.trim(),
    description: payload.description?.trim() || "",
    headerId,
    headerIds,
    subcategoryIds,
    catalogProductIds: products.map((product) => product._id),
    isActive: payload.isActive !== false,
    createdBy: adminId,
  });

  return formatBundleRecord(bundle.toObject());
}

export async function updateCatalogBundle(bundleId, payload) {
  const bundle = await CatalogBundle.findById(bundleId);
  if (!bundle) {
    throw new Error("Catalog bundle not found");
  }

  const subcategoryIds = payload.subcategoryIds !== undefined
    ? payload.subcategoryIds
    : (bundle.subcategoryIds || []);
  const headerId = payload.headerId !== undefined ? payload.headerId : bundle.headerId;
  const catalogProductIds = payload.catalogProductIds !== undefined
    ? payload.catalogProductIds
    : bundle.catalogProductIds;

  const validated = await validateBundlePayload({
    headerId,
    subcategoryIds,
    catalogProductIds,
  });

  if (payload.name !== undefined) bundle.name = String(payload.name).trim();
  if (payload.description !== undefined) bundle.description = String(payload.description).trim();
  bundle.headerId = validated.headerId;
  bundle.headerIds = validated.headerIds;
  bundle.subcategoryIds = validated.subcategoryIds;
  if (payload.catalogProductIds !== undefined) {
    bundle.catalogProductIds = validated.products.map((p) => p._id);
  }
  if (payload.isActive !== undefined) bundle.isActive = payload.isActive !== false;

  await bundle.save();
  return formatBundleRecord(bundle.toObject());
}

export async function deleteCatalogBundle(bundleId) {
  const bundle = await CatalogBundle.findByIdAndDelete(bundleId);
  if (!bundle) {
    throw new Error("Catalog bundle not found");
  }

  // Imported products are independent seller products and must remain. Only
  // remove tracking records that reference the catalog bundle that no longer
  // exists.
  await StoreBundleImport.deleteMany({ bundleId: bundle._id });

  return {
    id: String(bundle._id),
    name: bundle.name,
    deleted: true,
  };
}

export async function getAvailableBundlesForStore(storeId) {
  const store = await Store.findById(storeId).select("-logoUrl -banners").lean();
  if (!store) {
    throw new Error("Store not found");
  }

  const headers = await resolveStoreHeaderIds(store);
  if (!headers.length) {
    return { storeId: String(storeId), bundles: [], importedBundles: [] };
  }

  const headerIds = headers.map((header) => header._id);
  const bundles = await CatalogBundle.find({
    isActive: true,
    $or: [
      { headerIds: { $in: headerIds } },
      { headerId: { $in: headerIds } },
    ],
  }).lean();

  const importRecords = await StoreBundleImport.find({ storeId }).lean();
  const importedBundleIds = new Set(importRecords.map((record) => String(record.bundleId)));

  const formatted = await Promise.all(
    bundles.map((bundle) => formatBundleRecord(bundle, { storeId })),
  );

  return {
    storeId: String(storeId),
    isStoreApproved: isStoreApplicationApproved(store),
    bundles: formatted.filter((bundle) => !importedBundleIds.has(String(bundle.id))),
    importedBundles: formatted.filter((bundle) => importedBundleIds.has(String(bundle.id))),
  };
}

export async function getBundleImportStatus(storeId) {
  const records = await StoreBundleImport.find({ storeId })
    .sort({ createdAt: -1 })
    .lean();

  return records.map((record) => ({
    bundleId: String(record.bundleId),
    importedCount: record.importedCount,
    skippedCount: record.skippedCount,
    importedAt: record.createdAt,
  }));
}

function bundleMatchesAllowedHeaders(bundle, allowedHeaderIds) {
  const bundleHeaderIds = (
    Array.isArray(bundle.headerIds) && bundle.headerIds.length
      ? bundle.headerIds
      : bundle.headerId
        ? [bundle.headerId]
        : []
  ).map(String);
  return bundleHeaderIds.some((hid) => allowedHeaderIds.has(hid));
}

export async function importBundlesForStore({
  storeId,
  bundleIds,
  accountId,
}) {
  const store = await Store.findById(storeId).select("-logoUrl -banners").lean();
  if (!store) {
    throw new Error("Store not found");
  }

  if (!isStoreApplicationApproved(store)) {
    throw new Error("Store must be approved before importing catalog bundles");
  }

  if (!Array.isArray(bundleIds) || !bundleIds.length) {
    throw new Error("At least one bundleId is required");
  }

  const headers = await resolveStoreHeaderIds(store);
  const allowedHeaderIds = new Set(headers.map((header) => String(header._id)));

  const bundles = await CatalogBundle.find({
    _id: { $in: bundleIds },
    isActive: true,
  }).lean();

  if (!bundles.length) {
    throw new Error("No valid active bundles found");
  }

  // Check the entire selection before creating anything. Bundle products are
  // drafts initially, but they still occupy this shop's subscription capacity.
  for (const bundle of bundles) {
    if (!bundleMatchesAllowedHeaders(bundle, allowedHeaderIds)) {
      throw new Error(`Bundle "${bundle.name}" does not match this store's header categories`);
    }
    const existingImport = await StoreBundleImport.findOne({
      storeId,
      bundleId: bundle._id,
    }).lean();
    if (existingImport) {
      throw new Error(`Bundle "${bundle.name}" has already been imported for this store`);
    }
  }

  const requestedCatalogIds = [...new Set(
    bundles.flatMap((bundle) => (bundle.catalogProductIds || []).map(String)),
  )];
  const alreadyClaimedCount = await Product.countDocuments({
    sellerId: storeId,
    catalogProductId: { $in: requestedCatalogIds },
  });
  await assertCanAddProduct(
    storeId,
    Math.max(0, requestedCatalogIds.length - alreadyClaimedCount),
  );

  const results = [];
  const productIds = [];
  let totalImported = 0;
  let totalSkipped = 0;

  for (const bundle of bundles) {
    if (!bundleMatchesAllowedHeaders(bundle, allowedHeaderIds)) {
      throw new Error(`Bundle "${bundle.name}" does not match this store's header categories`);
    }

    const existingImport = await StoreBundleImport.findOne({
      storeId,
      bundleId: bundle._id,
    }).lean();
    if (existingImport) {
      throw new Error(`Bundle "${bundle.name}" has already been imported for this store`);
    }

    const catalogProducts = await CatalogProduct.find({
      _id: { $in: bundle.catalogProductIds || [] },
      status: "active",
    }).lean();

    let importedCount = 0;
    let skippedCount = 0;
    const bundleProductIds = [];

    for (const catalogProduct of catalogProducts) {
      const alreadyClaimed = await Product.findOne({
        catalogProductId: catalogProduct._id,
        sellerId: storeId,
      }).lean();

      if (alreadyClaimed) {
        skippedCount += 1;
        continue;
      }

      const newProduct = await createProductFromCatalog({
        catalogProduct,
        sellerId: storeId,
        chosenName: catalogProduct.name,
        price: 0,
        salePrice: 0,
        stock: 0,
        importSource: "bundle_import",
        isPublished: false,
        status: "inactive",
      });

      importedCount += 1;
      bundleProductIds.push(String(newProduct._id));
      productIds.push(String(newProduct._id));
    }

    await StoreBundleImport.create({
      storeId,
      bundleId: bundle._id,
      importedBy: accountId,
      importedCount,
      skippedCount,
    });

    totalImported += importedCount;
    totalSkipped += skippedCount;
    results.push({
      bundleId: String(bundle._id),
      bundleName: bundle.name,
      importedCount,
      skippedCount,
      productIds: bundleProductIds,
    });
  }

  try {
    await invalidate(buildKey("catalog", "productList", "*"));
    await invalidate("cache:offersections:public:*");
  } catch {
    // non-fatal cache invalidation
  }

  return {
    imported: totalImported,
    skipped: totalSkipped,
    productIds,
    bundles: results,
  };
}
