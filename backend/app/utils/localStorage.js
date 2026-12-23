import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";
import logger from "../services/logger.js";

// shortcut: single-VPS layout (uploads/ and uploads_private/ under process.cwd()).
// Upgrade to a shared volume path or object storage if this ever runs on more than one host.
const PUBLIC_ROOT = path.resolve(process.cwd(), "uploads");
const PRIVATE_ROOT = path.resolve(process.cwd(), "uploads_private");

function getMaxUploadBytes() {
  const raw = parseInt(process.env.MEDIA_MAX_FILE_SIZE || "10485760", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 10485760;
}

function getPublicBaseUrl() {
  const raw =
    process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 7000}`;
  return raw.replace(/\/+$/, "");
}

function getSigningSecret() {
  const secret = process.env.MEDIA_SIGNING_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("MEDIA_SIGNING_SECRET or JWT_SECRET must be set to sign private media links");
  }
  return secret;
}

function sanitizeFolder(folder = "misc") {
  const cleaned = String(folder || "misc")
    .split("/")
    .map((seg) => seg.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ""))
    .filter(Boolean);
  return cleaned.length ? cleaned.join("/") : "misc";
}

const MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "application/pdf": "pdf",
};

function extensionFromMime(mimeType = "") {
  const ext = MIME_EXTENSIONS[String(mimeType || "").trim().toLowerCase()];
  if (!ext) {
    const err = new Error("Unsupported file type. Only JPEG, PNG, WebP, GIF, SVG, and PDF files are allowed.");
    err.statusCode = 400;
    throw err;
  }
  return ext;
}

function isImageMime(mimeType = "") {
  return String(mimeType || "").trim().toLowerCase().startsWith("image/");
}

function buildStoredFilename(extension) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  return `${day}-${suffix}.${extension}`;
}

// Caps dimensions and re-encodes at a fixed quality so stored images stay small;
// falls back to the original buffer for formats sharp can't safely re-encode (svg, gif).
async function optimizeImageBuffer(buffer, mimeType) {
  const normalized = String(mimeType || "").trim().toLowerCase();
  if (normalized === "image/svg+xml" || normalized === "image/gif") return buffer;
  try {
    const image = sharp(buffer, { failOn: "none" }).rotate();
    const metadata = await image.metadata();
    const pipeline =
      metadata.width && metadata.width > 2000
        ? image.resize({ width: 2000, withoutEnlargement: true })
        : image;
    if (normalized === "image/png") return await pipeline.png({ quality: 82, compressionLevel: 9 }).toBuffer();
    if (normalized === "image/webp") return await pipeline.webp({ quality: 82 }).toBuffer();
    return await pipeline.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  } catch (err) {
    logger.warn("Image optimization skipped, storing original buffer", { message: err.message });
    return buffer;
  }
}

function assertWithinLimit(fileBuffer) {
  if (!Buffer.isBuffer(fileBuffer)) {
    const err = new Error("fileBuffer must be a Buffer");
    err.statusCode = 400;
    throw err;
  }
  const maxBytes = getMaxUploadBytes();
  if (fileBuffer.length > maxBytes) {
    const err = new Error(`File exceeds max allowed size of ${maxBytes} bytes`);
    err.statusCode = 400;
    throw err;
  }
}

/**
 * Saves a buffer under uploads/<folder>/ (served publicly via express.static)
 * and returns its absolute URL. Drop-in replacement for the old Cloudinary
 * upload helper — same (buffer, folder, { mimeType, resourceType }) signature.
 */
export async function uploadMedia(fileBuffer, folder = "misc", options = {}) {
  assertWithinLimit(fileBuffer);

  const mimeType = String(options.mimeType || "").trim().toLowerCase();
  const resourceType = String(options.resourceType || "").trim().toLowerCase();
  const shouldOptimizeImage =
    options.optimize !== false && (resourceType === "image" || isImageMime(mimeType));

  const outBuffer = shouldOptimizeImage
    ? await optimizeImageBuffer(fileBuffer, mimeType)
    : fileBuffer;

  const safeFolder = sanitizeFolder(folder);
  const dir = path.join(PUBLIC_ROOT, safeFolder);
  await fs.mkdir(dir, { recursive: true });
  const filename = buildStoredFilename(extensionFromMime(mimeType));
  await fs.writeFile(path.join(dir, filename), outBuffer);

  return `${getPublicBaseUrl()}/uploads/${safeFolder}/${filename}`;
}

/**
 * Saves a buffer under uploads_private/<folder>/ — never served by the public
 * static route. Returns { publicId, url: null }; fetch it via getSignedLocalUrl.
 */
export async function uploadPrivateMedia(fileBuffer, folder = "documents", { format = "pdf" } = {}) {
  assertWithinLimit(fileBuffer);

  const safeFolder = sanitizeFolder(folder);
  const dir = path.join(PRIVATE_ROOT, safeFolder);
  await fs.mkdir(dir, { recursive: true });
  const filename = buildStoredFilename(format || "bin");
  await fs.writeFile(path.join(dir, filename), fileBuffer);

  return { publicId: `${safeFolder}/${filename}`, url: null };
}

/**
 * Builds a time-limited, tamper-proof URL for a private file (served by the
 * /api/media/private/:token route). Mirrors Cloudinary's getSignedRawUrl.
 */
export function getSignedLocalUrl(publicId, { attachment = true, expiresInSec = 3600 } = {}) {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSec;
  const payload = `${publicId}|${expiresAt}|${attachment ? "1" : "0"}`;
  const signature = crypto.createHmac("sha256", getSigningSecret()).update(payload).digest("hex");
  const token = Buffer.from(`${payload}|${signature}`).toString("base64url");
  return `${getPublicBaseUrl()}/api/media/private/${token}`;
}

/**
 * Verifies a token from getSignedLocalUrl and resolves it to a real file path,
 * rejecting expired/tampered tokens and any path-traversal attempt.
 */
export function resolvePrivateFileFromToken(token) {
  let decoded;
  try {
    decoded = Buffer.from(String(token), "base64url").toString("utf8");
  } catch {
    return null;
  }
  const parts = decoded.split("|");
  if (parts.length !== 4) return null;
  const [publicId, expiresAtRaw, attachmentFlag, signature] = parts;

  const payload = `${publicId}|${expiresAtRaw}|${attachmentFlag}`;
  const expected = crypto.createHmac("sha256", getSigningSecret()).update(payload).digest("hex");
  const signatureBuffer = Buffer.from(signature, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return null;
  }

  const expiresAt = Number(expiresAtRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) return null;

  const resolved = path.join(PRIVATE_ROOT, publicId);
  if (resolved !== PRIVATE_ROOT && !resolved.startsWith(PRIVATE_ROOT + path.sep)) return null;

  return { filePath: resolved, attachment: attachmentFlag === "1", publicId };
}

export const PUBLIC_UPLOAD_ROOT = PUBLIC_ROOT;
export const PRIVATE_UPLOAD_ROOT = PRIVATE_ROOT;
