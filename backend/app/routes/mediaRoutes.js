import express from "express";
import multer from "multer";
import path from "path";
import { verifyToken } from "../middleware/authMiddleware.js";
import handleResponse from "../utils/helper.js";
import { uploadMedia } from "../services/mediaService.js";
import { resolvePrivateFileFromToken } from "../utils/localStorage.js";
import logger from "../services/logger.js";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: parseInt(process.env.MEDIA_MAX_FILE_SIZE || "26214400", 10) },
});

function isImageMimeType(mimeType = "") {
  return String(mimeType || "").trim().toLowerCase().startsWith("image/");
}

function resolveUploadedByModel(user) {
  if (String(user?.scope || "").toLowerCase() === "admin") return "Admin";
  switch (String(user?.role || "").toLowerCase()) {
    case "customer":
    case "user":
      return "Customer";
    case "seller":
      return "Seller";
    case "admin":
    case "accountant":
      return "Admin";
    case "delivery":
      return "Delivery";
    default:
      return null;
  }
}

router.post("/upload", verifyToken, upload.single("file"), async (req, res) => {
  try {
    const uploadedByModel = resolveUploadedByModel(req.user);
    if (!uploadedByModel) {
      return handleResponse(res, 400, "Invalid user role for media upload");
    }
    if (!req.file) {
      return handleResponse(res, 400, "file is required");
    }

    const mimeType = req.file.mimetype;
    const imageUpload = isImageMimeType(mimeType);
    const folder = imageUpload ? "media/images" : "media/files";
    const url = await uploadMedia(req.file.buffer, folder, {
      mimeType,
      resourceType: imageUpload ? "image" : "raw",
    });

    return handleResponse(res, 200, "Media uploaded successfully", {
      url,
      secureUrl: url,
    });
  } catch (error) {
    logger.error("Failed to upload media", {
      message: error.message,
      userId: req.user?.id,
    });
    return handleResponse(res, error.statusCode || 500, error.message);
  }
});

// Streams a private file (invoice PDFs, KYC documents) given a signed,
// time-limited token from getSignedLocalUrl. No login check here: the token
// itself is the credential, since WhatsApp/Meta's servers must also be able
// to fetch an invoice link without an Authorization header.
router.get("/private/:token", (req, res) => {
  const resolved = resolvePrivateFileFromToken(req.params.token);
  if (!resolved) {
    return handleResponse(res, 410, "Link expired or invalid");
  }
  res.setHeader(
    "Content-Disposition",
    `${resolved.attachment ? "attachment" : "inline"}; filename="${path.basename(resolved.filePath)}"`,
  );
  res.sendFile(resolved.filePath, (err) => {
    if (err && !res.headersSent) {
      logger.error("Failed to stream private media", { message: err.message });
      handleResponse(res, 404, "File not found");
    }
  });
});

export default router;
