import ExcelJS from "exceljs";
import mongoose from "mongoose";
import CatalogProduct from "../models/catalogProduct.js";
import Category from "../models/category.js";
import { slugify } from "../utils/slugify.js";
import { nextEntityCodes } from "../utils/codeGenerator.js";
import {
  normalizeProductFormPayload,
  validateProductFormPayload,
} from "./productFormService.js";

const PRODUCT_DISCLAIMER_MAX_LENGTH = 1000;

function readCellText(cell) {
  if (!cell) return "";
  const val = cell.value;
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val).trim();
  }
  if (typeof val === "object") {
    if (Array.isArray(val.richText)) {
      return val.richText.map((part) => part?.text || "").join("").trim();
    }
    if (val.hyperlink) return String(val.text || val.hyperlink).trim();
    if (val.result !== undefined && val.result !== null) return String(val.result).trim();
    if (val.text !== undefined && val.text !== null) return String(val.text).trim();
  }
  return String(val).trim();
}

function normalizeHeader(value) {
  return String(value || "")
    .replace(/\*/g, "")
    .replace(/\([^)]*\)/g, "")
    .trim()
    .toLowerCase()
    .replace(/[_/&-]+/g, " ")
    .replace(/\s+/g, " ");
}

function parseBoolean(value, defaultValue = false) {
  if (value === "" || value === null || value === undefined) return defaultValue;
  if (typeof value === "boolean") return value;
  const s = String(value).trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(s)) return true;
  if (["false", "0", "no", "n"].includes(s)) return false;
  return defaultValue;
}

function splitList(value) {
  return String(value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCategoryResolver(categories = []) {
  const byId = new Map();
  const byCode = new Map();
  const byTypeAndName = new Map();

  for (const cat of categories) {
    const id = String(cat._id);
    byId.set(id, cat);
    if (cat.code) {
      byCode.set(String(cat.code).trim().toUpperCase(), cat);
    }
    const parentKey = cat.parentId ? String(cat.parentId) : "";
    const nameKey = `${cat.type}::${parentKey}::${String(cat.name || "").trim().toLowerCase()}`;
    byTypeAndName.set(nameKey, cat);
  }

  return function resolveCategory(rawValue, expectedType, expectedParentId = null) {
    const raw = String(rawValue || "").trim();
    if (!raw) return null;

    let match = null;
    if (mongoose.Types.ObjectId.isValid(raw) && byId.has(raw)) {
      match = byId.get(raw);
    } else if (byCode.has(raw.toUpperCase())) {
      match = byCode.get(raw.toUpperCase());
    } else {
      const parentKey = expectedParentId ? String(expectedParentId) : "";
      const scopedKey = `${expectedType}::${parentKey}::${raw.toLowerCase()}`;
      match = byTypeAndName.get(scopedKey) || null;
      if (!match && expectedType === "header") {
        match = byTypeAndName.get(`header::::${raw.toLowerCase()}`) || null;
      }
    }

    if (!match || match.type !== expectedType) return null;
    if (expectedParentId && String(match.parentId || "") !== String(expectedParentId)) {
      return null;
    }
    return match;
  };
}

export async function buildSampleCatalogWorkbookBuffer() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Catalog Products");

  sheet.addRow([
    "Name *",
    "Description *",
    "Header Category (ID or Name) *",
    "Main Category (ID or Name) *",
    "Subcategory (ID or Name) *",
    "Food Type *",
    "Unit *",
    "Net Quantity *",
    "HSN Code *",
    "GST Status *",
    "Main Image URL *",
    "Preparation Time (Mins) *",
    "Return Policy *",
    "Country of Origin *",
    "Inherit Store FSSAI",
    "FSSAI License Number",
    "Ingredients",
    "Expiry Date (YYYY-MM-DD)",
    "Brand",
    "Weight Label",
    "Barcode",
    "GST Slab Override (%)",
    "Tags (comma-separated)",
    "Search Synonyms (comma-separated)",
    "Gallery Image URLs (comma-separated)",
    "Product Disclaimer",
    "Apply Commission",
    "Admin Commission (%)",
    "Status",
    "Manufacturer / Packer",
    "Storage Instructions",
    "Allergens (comma-separated)",
    "Perishable",
    "Fragile",
    "Keep Cold",
  ]);
  sheet.getRow(1).font = { bold: true };

  sheet.addRow([
    "Sona Masoori Raw Rice",
    "Premium aged Sona Masoori raw rice ideal for daily cooking.",
    "H01",
    "M001",
    "S0001",
    "veg",
    "kg",
    1,
    "1006",
    "exempt",
    "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=600",
    5,
    "returnable",
    "India",
    "true",
    "",
    "100% Sona Masoori Rice",
    "2027-12-31",
    "Zinto Fresh",
    "1 kg",
    "8901234567890",
    0,
    "rice,staples,grocery",
    "chawal,raw rice,sona masoori",
    "",
    "Store in a cool, dry place.",
    "false",
    0,
    "active",
    "Zinto Foods Pvt Ltd",
    "Keep in an airtight container",
    "",
    "false",
    "false",
    "false",
  ]);

  sheet.addRow([
    "Stainless Steel Kitchen Knife",
    "Sharp stainless steel chef knife with ergonomic grip handle.",
    "H11",
    "M055",
    "S0150",
    "non_food",
    "piece",
    1,
    "8211",
    "taxable",
    "https://images.unsplash.com/photo-1593618998160-e34014e67546?w=600",
    10,
    "non_returnable",
    "India",
    "true",
    "",
    "",
    "",
    "KitchenPro",
    "1 piece",
    "",
    18,
    "kitchen,knife,utensil",
    "chef knife,cutter",
    "",
    "Keep away from children.",
    "true",
    10,
    "active",
    "KitchenPro India",
    "Wipe dry after washing",
    "",
    "false",
    "true",
    "false",
  ]);

  sheet.columns.forEach((col) => {
    col.width = 26;
  });

  const refSheet = workbook.addWorksheet("Reference Values");
  refSheet.addRow(["Field", "Allowed Values / Notes"]);
  refSheet.getRow(1).font = { bold: true };
  refSheet.addRow(["Header / Main / Subcategory", "Accepts Category ID (e.g. H01, M001, S0001), exact Category Name, or MongoDB ObjectId"]);
  refSheet.addRow(["Food Type *", "veg | non_veg | egg | non_food"]);
  refSheet.addRow(["Unit *", "kg | g | l | ml | piece | pack | packet | other"]);
  refSheet.addRow(["GST Status *", "taxable | exempt | nil_rated | non_gst"]);
  refSheet.addRow(["Return Policy *", "inherit | non_returnable | replace_only | returnable"]);
  refSheet.addRow(["Food Products Rule", "When Food Type is veg, non_veg, or egg: Ingredients, Expiry Date, and either Inherit Store FSSAI=true or FSSAI License Number are required"]);
  refSheet.addRow(["Status", "active | inactive (defaults to active)"]);
  refSheet.columns.forEach((col) => {
    col.width = 48;
  });

  return workbook.xlsx.writeBuffer();
}

const COLUMN_ALIASES = {
  name: ["name", "product name", "product title", "title"],
  description: ["description", "product description"],
  headerRef: ["header category", "header id", "header", "main group"],
  categoryRef: ["main category", "main id", "category", "category id"],
  subcategoryRef: ["subcategory", "subcategory id", "sub category", "sub category id"],
  foodType: ["food type", "foodtype"],
  unit: ["unit"],
  netQuantity: ["net quantity", "netquantity", "quantity"],
  hsnCode: ["hsn code", "hsncode", "hsn"],
  gstStatus: ["gst status", "gststatus"],
  mainImage: ["main image url", "main image", "mainimage", "image url", "image"],
  preparationTimeMinutes: ["preparation time", "preparation time minutes", "prep time"],
  returnPolicy: ["return policy", "returnpolicy"],
  countryOfOrigin: ["country of origin", "countryoforigin", "origin"],
  inheritStoreFssai: ["inherit store fssai", "inheritstorefssai"],
  fssaiLicenseNumber: ["fssai license number", "fssai licence number", "fssai"],
  ingredients: ["ingredients"],
  expiryDate: ["expiry date", "expirydate", "best before"],
  brand: ["brand"],
  weight: ["weight label", "weight"],
  barcode: ["barcode"],
  gstSlabOverride: ["gst slab override", "gst slab", "gst"],
  tags: ["tags"],
  searchSynonyms: ["search synonyms", "alternative names", "synonyms"],
  galleryImages: ["gallery image urls", "gallery images"],
  productDisclaimer: ["product disclaimer", "disclaimer"],
  applyCommission: ["apply commission"],
  adminCommission: ["admin commission", "commission"],
  status: ["status"],
  manufacturerPacker: ["manufacturer packer", "manufacturer", "packer"],
  storageInstructions: ["storage instructions", "storage"],
  allergens: ["allergens"],
  perishable: ["perishable"],
  fragile: ["fragile"],
  keepCold: ["keep cold", "keepcold"],
};

function mapHeaderColumns(headerRow) {
  const normalizedHeaders = [];
  for (let c = 1; c <= headerRow.cellCount; c++) {
    normalizedHeaders.push(normalizeHeader(readCellText(headerRow.getCell(c))));
  }
  const colMap = {};
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    for (const alias of aliases) {
      const idx = normalizedHeaders.indexOf(alias);
      if (idx !== -1) {
        colMap[key] = idx + 1;
        break;
      }
    }
  }
  return colMap;
}

export async function bulkUploadCatalogProductsFromBuffer(buffer, createdBy) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet =
    workbook.worksheets.find(
      (ws) => String(ws.name || "").trim().toLowerCase() === "catalog products",
    ) || workbook.worksheets[0];

  if (!worksheet) {
    const err = new Error("The uploaded Excel file contains no worksheets");
    err.statusCode = 400;
    throw err;
  }

  const colMap = mapHeaderColumns(worksheet.getRow(1));
  if (!colMap.name || !colMap.headerRef || !colMap.categoryRef || !colMap.subcategoryRef) {
    const err = new Error(
      "Missing required columns. Please download and use the Sample Excel template.",
    );
    err.statusCode = 400;
    throw err;
  }

  const [allCategories, existingSlugDocs] = await Promise.all([
    Category.find({}).select("_id code name type parentId").lean(),
    CatalogProduct.find({}).select("slug").lean(),
  ]);
  const resolveCategory = buildCategoryResolver(allCategories);
  const usedSlugs = new Set(existingSlugDocs.map((d) => String(d.slug || "").toLowerCase()));

  const get = (row, key) => (colMap[key] ? readCellText(row.getCell(colMap[key])) : "");

  const docsToInsert = [];
  const errors = [];

  for (let r = 2; r <= worksheet.rowCount; r++) {
    const row = worksheet.getRow(r);
    const name = get(row, "name");
    const description = get(row, "description");
    const headerRaw = get(row, "headerRef");
    const categoryRaw = get(row, "categoryRef");
    const subcategoryRaw = get(row, "subcategoryRef");

    if (!name && !description && !headerRaw && !categoryRaw && !subcategoryRaw) {
      continue;
    }

    const headerDoc = resolveCategory(headerRaw, "header", null);
    const categoryDoc = headerDoc ? resolveCategory(categoryRaw, "category", headerDoc._id) : null;
    const subcategoryDoc = categoryDoc
      ? resolveCategory(subcategoryRaw, "subcategory", categoryDoc._id)
      : null;

    const unit = get(row, "unit").toLowerCase();
    const netQtyRaw = get(row, "netQuantity");
    const netQuantity = netQtyRaw === "" ? null : Number(netQtyRaw);
    const weight = get(row, "weight") || (netQuantity && unit ? `${netQuantity} ${unit}` : "");

    const gstSlabRaw = get(row, "gstSlabOverride");
    const prepRaw = get(row, "preparationTimeMinutes");
    const applyCommission = parseBoolean(get(row, "applyCommission"), false);
    const rawCommission = Number(get(row, "adminCommission") || 0);
    const adminCommission = applyCommission && Number.isFinite(rawCommission) ? Math.max(rawCommission, 0) : 0;

    const rawPayload = {
      name,
      description,
      brand: get(row, "brand"),
      weight,
      unit,
      netQuantity,
      barcode: get(row, "barcode"),
      hsnCode: get(row, "hsnCode"),
      foodType: get(row, "foodType").toLowerCase(),
      gstStatus: get(row, "gstStatus").toLowerCase(),
      gstSlabOverride: gstSlabRaw === "" ? null : Number(gstSlabRaw),
      isTaxInclusive: false,
      mainImage: get(row, "mainImage"),
      galleryImages: splitList(get(row, "galleryImages")),
      headerId: headerDoc ? String(headerDoc._id) : "",
      categoryId: categoryDoc ? String(categoryDoc._id) : "",
      subcategoryId: subcategoryDoc ? String(subcategoryDoc._id) : "",
      preparationTimeMinutes: prepRaw === "" ? null : Number(prepRaw),
      returnPolicy: (get(row, "returnPolicy") || "inherit").toLowerCase(),
      productDisclaimer: get(row, "productDisclaimer"),
      tags: splitList(get(row, "tags")),
      searchSynonyms: splitList(get(row, "searchSynonyms")),
      alternativeNames: splitList(get(row, "searchSynonyms")),
      status: (get(row, "status") || "active").toLowerCase() === "inactive" ? "inactive" : "active",
      legal: {
        countryOfOrigin: get(row, "countryOfOrigin"),
        inheritStoreFssai: parseBoolean(get(row, "inheritStoreFssai"), true),
        fssaiLicenseNumber: get(row, "fssaiLicenseNumber"),
        ingredients: get(row, "ingredients"),
        expiryDate: get(row, "expiryDate") || null,
        manufacturerPacker: get(row, "manufacturerPacker"),
        storageInstructions: get(row, "storageInstructions"),
        allergens: splitList(get(row, "allergens")),
      },
      handlingFlags: {
        perishable: parseBoolean(get(row, "perishable"), false),
        fragile: parseBoolean(get(row, "fragile"), false),
        keepCold: parseBoolean(get(row, "keepCold"), false),
      },
    };

    const normalized = normalizeProductFormPayload(rawPayload);
    const fieldErrors = validateProductFormPayload(normalized, { draft: false, catalog: true });

    if (headerRaw && !headerDoc) fieldErrors.headerId = `Header Category "${headerRaw}" not found`;
    if (headerDoc && categoryRaw && !categoryDoc) {
      fieldErrors.categoryId = `Main Category "${categoryRaw}" not found under "${headerDoc.name}"`;
    }
    if (categoryDoc && subcategoryRaw && !subcategoryDoc) {
      fieldErrors.subcategoryId = `Subcategory "${subcategoryRaw}" not found under "${categoryDoc.name}"`;
    }
    if (String(normalized.productDisclaimer || "").length > PRODUCT_DISCLAIMER_MAX_LENGTH) {
      fieldErrors.productDisclaimer = `Product disclaimer must be ${PRODUCT_DISCLAIMER_MAX_LENGTH} characters or fewer`;
    }

    if (Object.keys(fieldErrors).length > 0) {
      errors.push(`Row ${r} (${name || "Unnamed"}): ${Object.values(fieldErrors).join("; ")}`);
      continue;
    }

    const baseSlug = slugify(normalized.name) || "product";
    let slug = baseSlug;
    let counter = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${counter++}`;
    }
    usedSlugs.add(slug);

    docsToInsert.push({
      ...normalized,
      slug,
      alternativeNames: normalized.searchSynonyms || rawPayload.alternativeNames || [],
      applyCommission,
      adminCommission,
      adminCommissionType: "percentage",
      adminCommissionValue: adminCommission,
      adminCommissionFixedRule: "per_qty",
      createdBy,
    });
  }

  if (docsToInsert.length === 0) {
    const err = new Error(errors[0] || "No valid catalog product rows found in the Excel file");
    err.statusCode = 400;
    err.errors = errors;
    throw err;
  }

  const codes = await nextEntityCodes("catalogProduct", docsToInsert.length);
  docsToInsert.forEach((doc, i) => {
    doc.code = codes[i];
  });

  const inserted = await CatalogProduct.insertMany(docsToInsert);
  return {
    createdCount: inserted.length,
    errorCount: errors.length,
    errors,
  };
}
