import dotenv from "dotenv";
import path from "path";
import crypto from "crypto";

dotenv.config({ path: path.resolve("backend", ".env") });

export const ALLOWED_VIDEO_MIME_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
]);

export const MAX_VIDEO_SIZE_BYTES = 1024 * 1024 * 1024;

export const ALLOWED_SUBMISSION_FILE_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/avif",
  "image/bmp",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-zip",
]);

export const ALLOWED_SUBMISSION_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
]);

const SUBMISSION_MIME_ALIASES = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/jfif": "image/jpeg",
  "image/pjp": "image/jpeg",
  "image/x-png": "image/png",
  "image/heic-sequence": "image/heic",
  "image/heif-sequence": "image/heif",
  "image/x-ms-bmp": "image/bmp",
  "application/x-pdf": "application/pdf",
  "audio/mp3": "audio/mpeg",
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/wave": "audio/wav",
};

const SUBMISSION_FILE_EXTENSION_TO_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".jpe": "image/jpeg",
  ".jfif": "image/jpeg",
  ".pjp": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".zip": "application/zip",
};

const SUBMISSION_AUDIO_EXTENSION_TO_MIME = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
};

/**
 * Normalize client/R2 MIME type (lowercase, strip parameters, map aliases, and
 * fall back to filename extension when the browser sends an empty or generic
 * `application/octet-stream` type).
 */
export const normalizeSubmissionMimeType = (mimeType, filename = "", assetKind = "file") => {
  const rawBase = String(mimeType || "").split(";")[0].trim().toLowerCase();
  const mapped = SUBMISSION_MIME_ALIASES[rawBase] || rawBase;
  const ext = path.extname(String(filename || "").trim()).toLowerCase();
  const extMap = assetKind === "audio" ? SUBMISSION_AUDIO_EXTENSION_TO_MIME : SUBMISSION_FILE_EXTENSION_TO_MIME;

  if (!mapped || mapped === "application/octet-stream" || mapped === "binary/octet-stream") {
    return extMap[ext] || mapped || "application/octet-stream";
  }

  return mapped;
};

export const MAX_SUBMISSION_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_SUBMISSION_AUDIO_SIZE_BYTES = 50 * 1024 * 1024;

export const ALLOWED_LEARNING_FILE_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "text/csv",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-zip",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
]);

export const MAX_LEARNING_FILE_SIZE_BYTES = 400 * 1024 * 1024;

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

export const ALLOWED_IMAGE_FOLDERS = new Set([
  "avatars",
  "courses",
  "posts",
  "banners",
  "general",
]);

const getR2Config = () => {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucketName = process.env.R2_BUCKET_NAME || process.env.R2_PRIVATE_BUCKET;
  const endpoint = process.env.R2_S3_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !endpoint) {
    const error = new Error("Cloudflare R2 chưa được cấu hình đầy đủ");
    error.code = "R2_NOT_CONFIGURED";
    throw error;
  }

  return { accessKeyId, secretAccessKey, bucketName, endpoint: endpoint.replace(/\/$/, "") };
};

const getTtl = (envName, fallback, max) => {
  const parsed = Number.parseInt(process.env[envName] || "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, 60), max);
};

const encodePathSegment = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (character) => (
  `%${character.charCodeAt(0).toString(16).toUpperCase()}`
));

const encodeQuery = (value) => encodePathSegment(String(value));

export const buildCanonicalQuery = (params) => Object.entries(params)
  .map(([key, value]) => [encodeQuery(key), encodeQuery(value)])
  .sort(([firstKey, firstValue], [secondKey, secondValue]) => {
    if (firstKey < secondKey) return -1;
    if (firstKey > secondKey) return 1;
    if (firstValue < secondValue) return -1;
    if (firstValue > secondValue) return 1;
    return 0;
  })
  .map(([key, value]) => `${key}=${value}`)
  .join("&");

const hmac = (key, value, encoding) => crypto.createHmac("sha256", key).update(value).digest(encoding);

const createPresignedUrl = ({ method, key, expiresInSeconds, extraParams = {} }) => {
  const { accessKeyId, secretAccessKey, bucketName, endpoint } = getR2Config();
  const endpointUrl = new URL(endpoint);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const encodedKey = key.split("/").map(encodePathSegment).join("/");
  const basePath = endpointUrl.pathname.replace(/\/$/, "");
  const canonicalUri = `${basePath}/${encodePathSegment(bucketName)}/${encodedKey}`;
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const queryParams = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": expiresInSeconds,
    "X-Amz-SignedHeaders": "host",
    ...extraParams,
  };
  const canonicalQuery = buildCanonicalQuery(queryParams);
  const canonicalHeaders = `host:${endpointUrl.host}\n`;
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    crypto.createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");
  const signingKey = hmac(
    hmac(
      hmac(
        hmac(`AWS4${secretAccessKey}`, dateStamp),
        "auto",
      ),
      "s3",
    ),
    "aws4_request",
  );
  const signature = hmac(signingKey, stringToSign, "hex");
  const finalQuery = `${canonicalQuery}&X-Amz-Signature=${signature}`;

  return `${endpointUrl.origin}${canonicalUri}?${finalQuery}`;
};

const validateR2Key = (r2Key) => (
  typeof r2Key === "string"
  && r2Key.length <= 500
  && r2Key.startsWith("videos/")
  && !r2Key.includes("..")
  && !/[\\\s]/.test(r2Key)
);

const validateSubmissionR2Key = (r2Key) => (
  typeof r2Key === "string"
  && r2Key.length <= 500
  && r2Key.startsWith("submissions/")
  && !r2Key.includes("..")
  && !/[\\\s]/.test(r2Key)
);

const validateLearningFileKey = (r2Key) => (
  typeof r2Key === "string"
  && r2Key.length <= 500
  && r2Key.startsWith("learning-files/")
  && !r2Key.includes("..")
  && !/[\\\s]/.test(r2Key)
);

export const validateImageR2Key = (r2Key) => (
  typeof r2Key === "string"
  && r2Key.length <= 500
  && r2Key.startsWith("images/")
  && !r2Key.includes("..")
  && !/[\\\s]/.test(r2Key)
);

export const getR2PublicUrl = (fileKey) => {
  const publicDomain = (process.env.R2_PUBLIC_DOMAIN || "").trim();
  if (publicDomain) {
    return `${publicDomain.replace(/\/$/, "")}/${fileKey}`;
  }
  return `/api/images/${fileKey}`;
};

/** Generate a real AWS SigV4 presigned PUT URL for a private R2 bucket. */
export const generateUploadPresignedUrl = async ({ filename, mimeType, sizeBytes }) => {
  getR2Config();
  if (typeof filename !== "string" || !filename.trim()) throw new Error("filename không hợp lệ");
  if (!ALLOWED_VIDEO_MIME_TYPES.has(mimeType)) throw new Error("Định dạng video không được hỗ trợ");
  if (!Number.isSafeInteger(Number(sizeBytes)) || Number(sizeBytes) <= 0 || Number(sizeBytes) > MAX_VIDEO_SIZE_BYTES) {
    throw new Error("Kích thước video không hợp lệ hoặc vượt quá 1GB");
  }

  const safeFilename = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180);
  const fileKey = `videos/${Date.now()}_${crypto.randomBytes(8).toString("hex")}_${safeFilename}`;
  const expiresInSeconds = getTtl("R2_UPLOAD_URL_TTL_SECONDS", 900, 3600);

  return {
    uploadUrl: createPresignedUrl({ method: "PUT", key: fileKey, expiresInSeconds }),
    fileKey,
    mimeType,
    expiresInSeconds,
    headers: { "Content-Type": mimeType },
  };
};

/** Generate a short-lived AWS SigV4 presigned GET URL for a private R2 object. */
export const generatePlaybackSignedUrl = async ({ r2Key }) => {
  getR2Config();
  if (!validateR2Key(r2Key)) throw new Error("r2Key không hợp lệ");
  const expiresInSeconds = getTtl("R2_PLAYBACK_URL_TTL_SECONDS", 600, 900);
  const playbackUrl = createPresignedUrl({ method: "GET", key: r2Key, expiresInSeconds });
  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;

  return { playbackUrl, expiresAt, expiresInSeconds };
};

/** Generate a signed HEAD request URL so admin confirm can verify the R2 object exists. */
export const generateVideoHeadSignedUrl = async ({ r2Key }) => {
  getR2Config();
  if (!validateR2Key(r2Key)) throw new Error("r2Key không hợp lệ");
  const expiresInSeconds = getTtl("R2_UPLOAD_URL_TTL_SECONDS", 900, 3600);
  return {
    headUrl: createPresignedUrl({ method: "HEAD", key: r2Key, expiresInSeconds }),
    expiresInSeconds,
  };
};

/** Generate a server-owned presigned PUT URL for a learner submission. */
export const generateSubmissionUploadPresignedUrl = async ({ userId, filename, mimeType, sizeBytes, assetKind }) => {
  getR2Config();
  const maxSize = assetKind === "audio" ? MAX_SUBMISSION_AUDIO_SIZE_BYTES : MAX_SUBMISSION_FILE_SIZE_BYTES;
  const allowedTypes = assetKind === "audio"
    ? ALLOWED_SUBMISSION_AUDIO_MIME_TYPES
    : ALLOWED_SUBMISSION_FILE_MIME_TYPES;
  const normalizedMimeType = normalizeSubmissionMimeType(mimeType, filename, assetKind);
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) <= 0) throw new Error("userId không hợp lệ");
  if (assetKind !== "file" && assetKind !== "audio") throw new Error("Loại tệp không hợp lệ");
  if (typeof filename !== "string" || !filename.trim()) throw new Error("filename không hợp lệ");
  if (!allowedTypes.has(normalizedMimeType)) throw new Error("Định dạng tệp không được hỗ trợ");
  if (!Number.isSafeInteger(Number(sizeBytes)) || Number(sizeBytes) <= 0 || Number(sizeBytes) > maxSize) {
    throw new Error("Kích thước tệp không hợp lệ hoặc vượt giới hạn");
  }

  const safeFilename = path.basename(filename)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 180);
  const fileKey = `submissions/${Number(userId)}/${assetKind}/${Date.now()}_${crypto.randomBytes(8).toString("hex")}_${safeFilename}`;
  const expiresInSeconds = getTtl("R2_SUBMISSION_UPLOAD_URL_TTL_SECONDS", 900, 3600);

  return {
    uploadUrl: createPresignedUrl({ method: "PUT", key: fileKey, expiresInSeconds }),
    fileKey,
    mimeType: normalizedMimeType,
    sizeBytes: Number(sizeBytes),
    expiresInSeconds,
    headers: { "Content-Type": normalizedMimeType },
  };
};

/** Generate a short-lived signed GET URL for a validated learner submission asset. */
export const generateSubmissionPlaybackSignedUrl = async ({ r2Key }) => {
  getR2Config();
  if (!validateSubmissionR2Key(r2Key)) throw new Error("r2Key bài nộp không hợp lệ");
  const expiresInSeconds = getTtl("R2_SUBMISSION_PLAYBACK_URL_TTL_SECONDS", 600, 900);
  const playbackUrl = createPresignedUrl({ method: "GET", key: r2Key, expiresInSeconds });
  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return { playbackUrl, expiresAt, expiresInSeconds };
};

/** Generate a signed HEAD request URL so the API can verify the uploaded object. */
export const generateSubmissionHeadSignedUrl = async ({ r2Key }) => {
  getR2Config();
  if (!validateSubmissionR2Key(r2Key)) throw new Error("r2Key bài nộp không hợp lệ");
  const expiresInSeconds = getTtl("R2_SUBMISSION_UPLOAD_URL_TTL_SECONDS", 900, 3600);
  return {
    headUrl: createPresignedUrl({ method: "HEAD", key: r2Key, expiresInSeconds }),
    expiresInSeconds,
  };
};

/** Generate a server-owned presigned PUT URL for teacher learning material. */
export const generateLearningFileUploadPresignedUrl = async ({ userId, filename, mimeType, sizeBytes }) => {
  getR2Config();
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) <= 0) throw new Error("userId không hợp lệ");
  if (typeof filename !== "string" || !filename.trim()) throw new Error("filename không hợp lệ");
  if (!ALLOWED_LEARNING_FILE_MIME_TYPES.has(mimeType)) throw new Error("Định dạng tài liệu không được hỗ trợ");
  if (!Number.isSafeInteger(Number(sizeBytes)) || Number(sizeBytes) <= 0 || Number(sizeBytes) > MAX_LEARNING_FILE_SIZE_BYTES) {
    throw new Error("Kích thước tài liệu không hợp lệ hoặc vượt quá 400MB");
  }
  const safeFilename = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180);
  const fileKey = `learning-files/${Number(userId)}/${Date.now()}_${crypto.randomBytes(8).toString("hex")}_${safeFilename}`;
  const expiresInSeconds = getTtl("R2_FILE_UPLOAD_URL_TTL_SECONDS", 900, 3600);
  return {
    uploadUrl: createPresignedUrl({ method: "PUT", key: fileKey, expiresInSeconds }),
    fileKey,
    mimeType,
    sizeBytes: Number(sizeBytes),
    expiresInSeconds,
    headers: { "Content-Type": mimeType },
  };
};

const encodeRfc5987Value = (value) => encodeURIComponent(value)
  .replace(/['()*!]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

const toAsciiDispositionFallback = (value) => {
  const ascii = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/[;"\\]/g, "_")
    .trim();
  return ascii || "document";
};

/**
 * Builds a Content-Disposition header value supporting RFC 5987 UTF-8 filenames
 * alongside an ASCII fallback for Unicode or special characters.
 */
export const buildContentDispositionHeader = (disposition = "attachment", filename = "document") => {
  const safeDisposition = disposition === "inline" ? "inline" : "attachment";
  const cleaned = path.basename(String(filename || "document").trim() || "document")
    .replace(/[\r\n\u0000-\u001f\u007f"]/g, "")
    .trim() || "document";
  const isPureSafeAscii = /^[\x20-\x7e]+$/.test(cleaned) && !/[;\\]/.test(cleaned);
  if (isPureSafeAscii) {
    return `${safeDisposition}; filename="${cleaned}"`;
  }
  const asciiFallback = toAsciiDispositionFallback(cleaned);
  return `${safeDisposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeRfc5987Value(cleaned)}`;
};

export const generateLearningFilePlaybackSignedUrl = async ({
  r2Key,
  filename,
  disposition = "attachment",
  mimeType,
  ttlSeconds = null,
  maxTtlSeconds = null,
}) => {
  getR2Config();
  if (!validateLearningFileKey(r2Key)) throw new Error("storageKey tài liệu không hợp lệ");
  if (disposition !== "attachment" && disposition !== "inline") {
    throw new Error("Chế độ hiển thị tài liệu không hợp lệ");
  }
  let expiresInSeconds = getTtl("R2_FILE_PLAYBACK_URL_TTL_SECONDS", 600, 900);
  if (ttlSeconds !== undefined && ttlSeconds !== null) {
    const parsedTtl = Number(ttlSeconds);
    if (!Number.isFinite(parsedTtl) || parsedTtl <= 0) {
      throw new Error("ttlSeconds không hợp lệ");
    }
    expiresInSeconds = Math.max(1, Math.min(expiresInSeconds, Math.floor(parsedTtl)));
  }
  if (maxTtlSeconds !== undefined && maxTtlSeconds !== null) {
    const parsedMax = Number(maxTtlSeconds);
    if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
      throw new Error("maxTtlSeconds không hợp lệ");
    }
    expiresInSeconds = Math.max(1, Math.min(expiresInSeconds, Math.floor(parsedMax)));
  }
  const extraParams = {};
  if (typeof filename === "string" && filename.trim()) {
    extraParams["response-content-disposition"] = buildContentDispositionHeader(disposition, filename);
  }
  if (disposition === "inline" && typeof mimeType === "string" && mimeType.trim()) {
    extraParams["response-content-type"] = mimeType.trim();
  }
  const downloadUrl = createPresignedUrl({ method: "GET", key: r2Key, expiresInSeconds, extraParams });
  return { downloadUrl, expiresAt: Math.floor(Date.now() / 1000) + expiresInSeconds, expiresInSeconds };
};

/** Generate a presigned PUT URL for Cloudflare R2 image upload. */
export const generateImageUploadPresignedUrl = async ({ userId, filename, mimeType, sizeBytes, folder = "general" }) => {
  getR2Config();
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) <= 0) throw new Error("userId không hợp lệ");
  if (typeof filename !== "string" || !filename.trim()) throw new Error("filename không hợp lệ");
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) throw new Error("Định dạng ảnh không được hỗ trợ (chỉ nhận JPG, PNG, WEBP, GIF, SVG)");
  if (!Number.isSafeInteger(Number(sizeBytes)) || Number(sizeBytes) <= 0 || Number(sizeBytes) > MAX_IMAGE_SIZE_BYTES) {
    throw new Error("Kích thước ảnh không hợp lệ hoặc vượt quá 10MB");
  }
  const cleanFolder = ALLOWED_IMAGE_FOLDERS.has(folder) ? folder : "general";
  const safeFilename = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 150);
  const fileKey = `images/${cleanFolder}/${Date.now()}_${crypto.randomBytes(8).toString("hex")}_${safeFilename}`;
  const expiresInSeconds = getTtl("R2_IMAGE_UPLOAD_URL_TTL_SECONDS", 900, 3600);
  const uploadUrl = createPresignedUrl({ method: "PUT", key: fileKey, expiresInSeconds });
  const publicUrl = getR2PublicUrl(fileKey);

  return {
    uploadUrl,
    fileKey,
    publicUrl,
    mimeType,
    sizeBytes: Number(sizeBytes),
    expiresInSeconds,
    headers: { "Content-Type": mimeType },
  };
};

export const generateImagePlaybackSignedUrl = async ({ r2Key, expiresInSeconds = 86400 }) => {
  getR2Config();
  if (!validateImageR2Key(r2Key) && !isSafeR2StorageKey(r2Key)) throw new Error("storageKey ảnh không hợp lệ");
  const ttl = Math.min(Math.max(expiresInSeconds, 300), 7 * 86400);
  const downloadUrl = createPresignedUrl({ method: "GET", key: r2Key, expiresInSeconds: ttl });
  return { downloadUrl, expiresAt: Math.floor(Date.now() / 1000) + ttl, expiresInSeconds: ttl };
};

export const generateImageHeadSignedUrl = async ({ r2Key }) => {
  getR2Config();
  if (!validateImageR2Key(r2Key) && !isSafeR2StorageKey(r2Key)) throw new Error("storageKey ảnh không hợp lệ");
  const expiresInSeconds = getTtl("R2_FILE_UPLOAD_URL_TTL_SECONDS", 900, 3600);
  return { headUrl: createPresignedUrl({ method: "HEAD", key: r2Key, expiresInSeconds }), expiresInSeconds };
};

export const generateLearningFileHeadSignedUrl = async ({ r2Key }) => {
  getR2Config();
  if (!validateLearningFileKey(r2Key)) throw new Error("storageKey tài liệu không hợp lệ");
  const expiresInSeconds = getTtl("R2_FILE_UPLOAD_URL_TTL_SECONDS", 900, 3600);
  return { headUrl: createPresignedUrl({ method: "HEAD", key: r2Key, expiresInSeconds }), expiresInSeconds };
};

export const isSafeR2StorageKey = (key) => (
  typeof key === "string"
  && key.length > 0
  && key.length <= 500
  && !key.includes("..")
  && !/[\\\s]/.test(key)
  && /^[a-zA-Z0-9_\-./]+$/.test(key)
);

export const generateLearningFileDeleteSignedUrl = async ({ r2Key }) => {
  getR2Config();
  if (!validateLearningFileKey(r2Key) && !isSafeR2StorageKey(r2Key)) {
    throw new Error("storageKey tài liệu không hợp lệ");
  }
  const expiresInSeconds = getTtl("R2_FILE_DELETE_URL_TTL_SECONDS", 300, 900);
  return { deleteUrl: createPresignedUrl({ method: "DELETE", key: r2Key, expiresInSeconds }), expiresInSeconds };
};

export const deleteLearningFileObject = async ({ r2Key }) => {
  getR2Config();
  if (!validateLearningFileKey(r2Key) && !isSafeR2StorageKey(r2Key)) {
    throw new Error("storageKey tài liệu không hợp lệ");
  }
  const { deleteUrl } = await generateLearningFileDeleteSignedUrl({ r2Key });
  const response = await fetch(deleteUrl, { method: "DELETE" });
  if (!response.ok && response.status !== 404) {
    const errorText = await response.text().catch(() => "");
    const error = new Error(`Không thể xóa object khỏi Cloudflare R2 (status ${response.status}): ${errorText}`);
    error.status = response.status;
    throw error;
  }
  return { success: true, status: response.status };
};

export const deleteR2Object = async ({ r2Key }) => deleteLearningFileObject({ r2Key });

export const isR2Configured = () => {
  try {
    getR2Config();
    return true;
  } catch {
    return false;
  }
};

export const uploadPrivateR2Buffer = async ({ r2Key, buffer, mimeType = "image/jpeg" }) => {
  getR2Config();
  if (!isSafeR2StorageKey(r2Key)) {
    throw new Error("storageKey R2 không hợp lệ");
  }
  const uploadUrl = createPresignedUrl({ method: "PUT", key: r2Key, expiresInSeconds: 300 });
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": mimeType },
    body: buffer,
  });
  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    const error = new Error(`Không thể tải tệp riêng tư lên Cloudflare R2 (status ${response.status}): ${errorText}`);
    error.status = response.status;
    throw error;
  }
  return { r2Key, mimeType, sizeBytes: buffer.length };
};

export const downloadPrivateR2Buffer = async ({ r2Key }) => {
  getR2Config();
  if (!isSafeR2StorageKey(r2Key)) {
    throw new Error("storageKey R2 không hợp lệ");
  }
  const downloadUrl = createPresignedUrl({ method: "GET", key: r2Key, expiresInSeconds: 300 });
  const response = await fetch(downloadUrl, { method: "GET" });
  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    const error = new Error(`Không thể đọc tệp riêng tư từ Cloudflare R2 (status ${response.status}): ${errorText}`);
    error.status = response.status;
    throw error;
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
};


