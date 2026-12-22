import ExcelJS from "exceljs";
import Category from "../models/category.js";
import { invalidate } from "./cacheService.js";

function makeSlug(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function escapeRegExp(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readCellText(cell) {
  if (!cell) return "";
  const val = cell.value;
  if (val === null || val === undefined) return "";
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val).trim();
  }
  if (typeof val === "object") {
    if (Array.isArray(val.richText)) {
      return val.richText.map((part) => part?.text || "").join("").trim();
    }
    if (val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if (val.text !== undefined && val.text !== null) {
      return String(val.text).trim();
    }
  }
  return String(val).trim();
}

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function findColumnIndex(headers, aliases) {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx !== -1) return idx + 1; // ExcelJS columns are 1-indexed
  }
  return -1;
}

/**
 * Parses an Excel buffer matching zinto-product-categories.xlsx into
 * deduplicated header -> main -> subcategory maps.
 */
export async function parseCategoryWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet =
    workbook.worksheets.find(
      (ws) => String(ws.name || "").trim().toLowerCase() === "categories",
    ) || workbook.worksheets[0];

  if (!worksheet) {
    const err = new Error("The uploaded Excel file contains no worksheets");
    err.statusCode = 400;
    throw err;
  }

  const headerRow = worksheet.getRow(1);
  const headers = [];
  for (let col = 1; col <= headerRow.cellCount; col++) {
    headers.push(normalizeHeader(readCellText(headerRow.getCell(col))));
  }

  const colHeaderId = findColumnIndex(headers, ["header id", "headerid"]);
  const colHeaderName = findColumnIndex(headers, ["header category", "headercategory", "header"]);
  const colMainId = findColumnIndex(headers, ["main id", "mainid", "category id"]);
  const colMainName = findColumnIndex(headers, ["main category", "maincategory", "category"]);
  const colSubId = findColumnIndex(headers, ["subcategory id", "subcategoryid", "sub category id"]);
  const colSubName = findColumnIndex(headers, ["subcategory", "sub category"]);

  if (colHeaderId === -1 || colHeaderName === -1) {
    const err = new Error(
      "Missing required columns: 'Header ID' and 'Header Category' must be present in row 1",
    );
    err.statusCode = 400;
    throw err;
  }

  const headerMap = new Map(); // code -> { code, name }
  const mainMap = new Map(); // code -> { code, name, parentCode }
  const subMap = new Map(); // code -> { code, name, parentCode }
  const seenLevels = new Map(); // code -> type
  const errors = [];

  for (let r = 2; r <= worksheet.rowCount; r++) {
    const row = worksheet.getRow(r);
    const headerId = readCellText(row.getCell(colHeaderId)).toUpperCase();
    const headerName = readCellText(row.getCell(colHeaderName));
    const mainId = colMainId !== -1 ? readCellText(row.getCell(colMainId)).toUpperCase() : "";
    const mainName = colMainName !== -1 ? readCellText(row.getCell(colMainName)) : "";
    const subId = colSubId !== -1 ? readCellText(row.getCell(colSubId)).toUpperCase() : "";
    const subName = colSubName !== -1 ? readCellText(row.getCell(colSubName)) : "";

    if (!headerId && !headerName && !mainId && !mainName && !subId && !subName) {
      continue;
    }

    if (!headerId || !headerName) {
      errors.push(`Row ${r}: Both Header ID and Header Category are required`);
      continue;
    }

    const headerPrevLevel = seenLevels.get(headerId);
    if (headerPrevLevel && headerPrevLevel !== "header") {
      errors.push(`Row ${r}: ID "${headerId}" is already used at ${headerPrevLevel} level`);
      continue;
    }
    const existingHeader = headerMap.get(headerId);
    if (existingHeader && existingHeader.name !== headerName) {
      errors.push(`Row ${r}: Conflicting Header Category name for ID "${headerId}"`);
      continue;
    }
    seenLevels.set(headerId, "header");
    headerMap.set(headerId, { code: headerId, name: headerName });

    if (mainId || mainName) {
      if (!mainId || !mainName) {
        errors.push(`Row ${r}: Both Main ID and Main Category are required`);
        continue;
      }
      const mainPrevLevel = seenLevels.get(mainId);
      if (mainPrevLevel && mainPrevLevel !== "category") {
        errors.push(`Row ${r}: ID "${mainId}" is already used at ${mainPrevLevel} level`);
        continue;
      }
      const existingMain = mainMap.get(mainId);
      if (existingMain && (existingMain.name !== mainName || existingMain.parentCode !== headerId)) {
        errors.push(`Row ${r}: Conflicting Main Category or Header parent for ID "${mainId}"`);
        continue;
      }
      seenLevels.set(mainId, "category");
      mainMap.set(mainId, { code: mainId, name: mainName, parentCode: headerId });
    }

    if (subId || subName) {
      if (!subId || !subName) {
        errors.push(`Row ${r}: Both Subcategory ID and Subcategory are required`);
        continue;
      }
      if (!mainId) {
        errors.push(`Row ${r}: Subcategory "${subName}" (${subId}) is missing a Main ID`);
        continue;
      }
      const subPrevLevel = seenLevels.get(subId);
      if (subPrevLevel && subPrevLevel !== "subcategory") {
        errors.push(`Row ${r}: ID "${subId}" is already used at ${subPrevLevel} level`);
        continue;
      }
      const existingSub = subMap.get(subId);
      if (existingSub && (existingSub.name !== subName || existingSub.parentCode !== mainId)) {
        errors.push(`Row ${r}: Conflicting Subcategory or Main parent for ID "${subId}"`);
        continue;
      }
      seenLevels.set(subId, "subcategory");
      subMap.set(subId, { code: subId, name: subName, parentCode: mainId });
    }
  }

  return {
    headers: Array.from(headerMap.values()),
    mains: Array.from(mainMap.values()),
    subcategories: Array.from(subMap.values()),
    errors,
  };
}

async function resolveUniqueSlug(name, code, existingSlugs) {
  const base = makeSlug(name) || makeSlug(code) || "category";
  if (!existingSlugs.has(base)) {
    existingSlugs.add(base);
    return base;
  }
  const withCode = makeSlug(`${base}-${code}`) || `${base}-${code.toLowerCase()}`;
  if (!existingSlugs.has(withCode)) {
    existingSlugs.add(withCode);
    return withCode;
  }
  let counter = 2;
  while (existingSlugs.has(`${withCode}-${counter}`)) {
    counter++;
  }
  const finalSlug = `${withCode}-${counter}`;
  existingSlugs.add(finalSlug);
  return finalSlug;
}

async function upsertRawCategory({ code, name, type, parentId, existingSlugs, summary, errors }) {
  let doc = await Category.findOne({ code });

  if (doc && doc.type !== type) {
    errors.push(`ID "${code}" already exists in DB as type "${doc.type}" (expected "${type}")`);
    return null;
  }

  if (!doc) {
    const baseSlug = makeSlug(name);
    doc = await Category.findOne({
      type,
      parentId: parentId || null,
      $or: [
        ...(baseSlug ? [{ slug: baseSlug }] : []),
        { name: new RegExp(`^${escapeRegExp(name)}$`, "i") },
      ],
    });
  }

  if (doc) {
    let changed = false;
    if (doc.code !== code) {
      doc.code = code;
      changed = true;
    }
    if (doc.name !== name) {
      doc.name = name;
      changed = true;
    }
    if (String(doc.parentId || "") !== String(parentId || "")) {
      doc.parentId = parentId || null;
      changed = true;
    }
    if (changed) {
      await doc.save();
      summary.updated[type]++;
    } else {
      summary.skipped[type]++;
    }
    return doc;
  }

  const slug = await resolveUniqueSlug(name, code, existingSlugs);
  const created = await Category.create({
    code,
    name,
    slug,
    type,
    parentId: parentId || null,
    status: "active",
  });
  summary.created[type]++;
  return created;
}

export async function buildSampleCategoryWorkbookBuffer() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Categories");
  sheet.addRow([
    "Product ID",
    "Header ID",
    "Header Category",
    "Main ID",
    "Main Category",
    "Subcategory ID",
    "Subcategory",
    "Product Name",
    "Compliance Note",
  ]);
  sheet.getRow(1).font = { bold: true };
  sheet.addRow([
    "P00001",
    "H01",
    "Grocery & Staples",
    "M001",
    "Rice & Rice Products",
    "S0001",
    "Raw Rice",
    "Sona Masoori",
    "FSSAI",
  ]);
  sheet.addRow([
    "P00002",
    "H01",
    "Grocery & Staples",
    "M001",
    "Rice & Rice Products",
    "S0002",
    "Parboiled Rice",
    "Boiled Rice",
    "FSSAI",
  ]);
  sheet.addRow([
    "P00003",
    "H02",
    "Fruits, Vegetables & Fresh",
    "M010",
    "Fresh Vegetables",
    "S0031",
    "Leafy Greens",
    "Spinach",
    "FSSAI registration",
  ]);
  sheet.columns.forEach((col) => {
    col.width = 22;
  });
  return workbook.xlsx.writeBuffer();
}

export async function bulkUploadCategoriesFromBuffer(buffer) {
  const parsed = await parseCategoryWorkbook(buffer);

  if (
    parsed.headers.length === 0 &&
    parsed.mains.length === 0 &&
    parsed.subcategories.length === 0
  ) {
    const err = new Error(
      parsed.errors[0] || "No valid category rows found in the uploaded Excel file",
    );
    err.statusCode = 400;
    throw err;
  }

  const allSlugDocs = await Category.find({}).select("slug").lean();
  const existingSlugs = new Set(allSlugDocs.map((d) => String(d.slug || "").toLowerCase()));

  const summary = {
    created: { header: 0, category: 0, subcategory: 0 },
    updated: { header: 0, category: 0, subcategory: 0 },
    skipped: { header: 0, category: 0, subcategory: 0 },
    errors: [...parsed.errors],
  };

  const headerIdToDoc = new Map();
  for (const h of parsed.headers) {
    const doc = await upsertRawCategory({
      code: h.code,
      name: h.name,
      type: "header",
      parentId: null,
      existingSlugs,
      summary,
      errors: summary.errors,
    });
    if (doc) headerIdToDoc.set(h.code, doc);
  }

  const mainIdToDoc = new Map();
  for (const m of parsed.mains) {
    const parentDoc = headerIdToDoc.get(m.parentCode);
    if (!parentDoc) {
      summary.errors.push(`Main Category "${m.name}" (${m.code}) skipped: parent Header "${m.parentCode}" not created`);
      continue;
    }
    const doc = await upsertRawCategory({
      code: m.code,
      name: m.name,
      type: "category",
      parentId: parentDoc._id,
      existingSlugs,
      summary,
      errors: summary.errors,
    });
    if (doc) mainIdToDoc.set(m.code, doc);
  }

  for (const s of parsed.subcategories) {
    const parentDoc = mainIdToDoc.get(s.parentCode);
    if (!parentDoc) {
      summary.errors.push(`Subcategory "${s.name}" (${s.code}) skipped: parent Main Category "${s.parentCode}" not created`);
      continue;
    }
    await upsertRawCategory({
      code: s.code,
      name: s.name,
      type: "subcategory",
      parentId: parentDoc._id,
      existingSlugs,
      summary,
      errors: summary.errors,
    });
  }

  await invalidate("cache:catalog:categories:*").catch((err) => {
    console.warn("[Category] Cache invalidation failed:", err.message);
  });

  return {
    ...summary,
    totals: {
      headers: parsed.headers.length,
      categories: parsed.mains.length,
      subcategories: parsed.subcategories.length,
    },
  };
}
