const IMAGE_EXTENSION_REGEX = /\.(?:jpe?g|jpe|jfif|pjp|png|webp|gif|heic|heif|avif|bmp)$/i;
const CONVERTIBLE_FORMAT_MIMES = new Set([
  "image/heic",
  "image/heif",
  "image/avif",
  "image/bmp",
]);
const MAX_OPTIMIZE_EDGE_PX = 2400;
const FALLBACK_OPTIMIZE_EDGE_PX = 1800;
const AUTO_OPTIMIZE_THRESHOLD_BYTES = 3.5 * 1024 * 1024;
const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024;

export const SUBMISSION_FILE_ACCEPT =
  "image/*,.jpg,.jpeg,.jfif,.png,.webp,.gif,.heic,.heif,.avif,.bmp,.pdf,.doc,.docx,.txt,.zip";

export const SUBMISSION_IMAGE_PDF_ACCEPT =
  "image/*,.jpg,.jpeg,.jfif,.png,.webp,.gif,.heic,.heif,.avif,.bmp,.pdf,application/pdf";

export const SUBMISSION_IMAGE_ONLY_ACCEPT =
  "image/*,.jpg,.jpeg,.jfif,.png,.webp,.gif,.heic,.heif,.avif,.bmp";

const MIME_ALIASES = {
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

const FILE_EXTENSION_TO_MIME = {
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

const AUDIO_EXTENSION_TO_MIME = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
};

function getFileExtension(name) {
  const clean = String(name || "").trim();
  const lastDot = clean.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === clean.length - 1) return "";
  return clean.slice(lastDot).toLowerCase();
}

export function sanitizeSubmissionFilename(rawName, fallbackExt = ".jpg") {
  const stripped = String(rawName || "")
    .replace(/^.*[\\/]/, "")
    .replace(/[\u0000-\u001f<>:"|?*]/g, "_")
    .trim();
  if (!stripped) return `file_${Date.now()}${fallbackExt}`;
  if (stripped.length <= 200) return stripped;
  const ext = getFileExtension(stripped);
  const base = stripped.slice(0, Math.max(1, 200 - ext.length));
  return `${base}${ext}`;
}

export function isSubmissionImageFile(file) {
  const type = String(file?.type || "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("image/")) return true;
  return IMAGE_EXTENSION_REGEX.test(String(file?.name || ""));
}

export function isSubmissionPdfFile(file) {
  const type = String(file?.type || "").split(";")[0].trim().toLowerCase();
  if (type === "application/pdf" || type === "application/x-pdf") return true;
  return getFileExtension(file?.name) === ".pdf";
}

export function resolveSubmissionMimeType(file, assetKind = "file") {
  const rawBase = String(file?.type || "").split(";")[0].trim().toLowerCase();
  const mapped = MIME_ALIASES[rawBase] || rawBase;
  const ext = getFileExtension(file?.name);
  const extMap = assetKind === "audio" ? AUDIO_EXTENSION_TO_MIME : FILE_EXTENSION_TO_MIME;

  if (
    assetKind === "file"
    && ext === ".zip"
    && ["application/zip", "application/x-zip-compressed", "application/x-zip"].includes(mapped)
  ) {
    return mapped;
  }

  if (!mapped || mapped === "application/octet-stream" || mapped === "binary/octet-stream") {
    return extMap[ext] || "application/octet-stream";
  }

  return mapped;
}

function replaceExtension(filename, newExt) {
  const ext = getFileExtension(filename);
  const base = ext ? filename.slice(0, -ext.length) : filename;
  return `${base || `photo_${Date.now()}`}${newExt}`;
}

async function decodeImageSource(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    } catch {
      // Fall back to HTMLImageElement below
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Trình duyệt không giải mã được định dạng ảnh này."));
    };
    img.src = objectUrl;
  });
}

async function transcodeImageToJpeg(file, filename, { maxEdge = MAX_OPTIMIZE_EDGE_PX, quality = 0.88 } = {}) {
  const decoded = await decodeImageSource(file);
  try {
    const { source, width, height } = decoded;
    if (!width || !height) throw new Error("Ảnh không có kích thước hợp lệ.");

    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Không khởi tạo được canvas xử lý ảnh.");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error("Không chuyển đổi được ảnh sang JPG."))),
        "image/jpeg",
        quality,
      );
    });

    const nextFilename = sanitizeSubmissionFilename(replaceExtension(filename, ".jpg"), ".jpg");
    const nextFile = new File([blob], nextFilename, {
      type: "image/jpeg",
      lastModified: file.lastModified || Date.now(),
    });
    return { file: nextFile, filename: nextFilename, mimeType: "image/jpeg" };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Normalizes MIME type & filename and, when appropriate (HEIC/HEIF/AVIF/BMP/JFIF
 * or huge mobile camera photos > 3.5MB), converts the image to crisp JPEG so both
 * upload and teacher preview work reliably across iPhone, Android, macOS, and Windows.
 */
export async function prepareSubmissionFileForUpload(
  rawFile,
  { assetKind = "file", maxBytes = DEFAULT_MAX_FILE_BYTES } = {},
) {
  if (!rawFile) throw new Error("Không tìm thấy tệp để tải lên.");

  const isPdf = assetKind === "file" && isSubmissionPdfFile(rawFile);
  const isImage = assetKind === "file" && !isPdf && isSubmissionImageFile(rawFile);
  const initialMime = resolveSubmissionMimeType(rawFile, assetKind);
  const fallbackExt = assetKind === "audio" ? ".webm" : isPdf ? ".pdf" : ".jpg";
  let filename = sanitizeSubmissionFilename(rawFile.name, fallbackExt);
  let file = rawFile;
  let mimeType = initialMime;

  if (file.size <= 0) {
    throw new Error(`Tệp "${filename}" bị rỗng (0 byte). Vui lòng chọn lại.`);
  }

  if (isImage && mimeType !== "image/gif") {
    const ext = getFileExtension(filename);
    const shouldConvertFormat = CONVERTIBLE_FORMAT_MIMES.has(mimeType) || ext === ".jfif" || ext === ".pjp";
    const shouldShrinkSize = file.size > AUTO_OPTIMIZE_THRESHOLD_BYTES;

    if (shouldConvertFormat || shouldShrinkSize) {
      try {
        const converted = await transcodeImageToJpeg(file, filename, {
          maxEdge: MAX_OPTIMIZE_EDGE_PX,
          quality: 0.88,
        });
        // Keep converted JPEG if format needed conversion or if it actually saved space
        if (shouldConvertFormat || converted.file.size < file.size) {
          file = converted.file;
          filename = converted.filename;
          mimeType = converted.mimeType;
        }
      } catch {
        // Browser cannot decode (e.g., HEIC on Windows Chrome): fall through and
        // upload original bytes with normalized MIME (server accepts HEIC/HEIF/AVIF/BMP).
      }
    }

    if (file.size > maxBytes) {
      try {
        const smaller = await transcodeImageToJpeg(file, filename, {
          maxEdge: FALLBACK_OPTIMIZE_EDGE_PX,
          quality: 0.76,
        });
        if (smaller.file.size < file.size) {
          file = smaller.file;
          filename = smaller.filename;
          mimeType = smaller.mimeType;
        }
      } catch {
        // Ignore and let size check below report a clear message
      }
    }
  }

  if (file.size > maxBytes) {
    throw new Error(`Tệp "${filename}" vượt quá giới hạn ${Math.round(maxBytes / (1024 * 1024))}MB.`);
  }

  return {
    file,
    filename,
    mimeType,
    sizeBytes: file.size,
    isImage,
    isPdf,
  };
}

export async function uploadSubmissionFileToR2(
  rawFile,
  {
    assetKind = "file",
    maxBytes = DEFAULT_MAX_FILE_BYTES,
    requestUploadUrl,
    confirmAsset,
  },
) {
  const prepared = await prepareSubmissionFileForUpload(rawFile, { assetKind, maxBytes });
  const uploadResponse = await requestUploadUrl({
    filename: prepared.filename,
    mimeType: prepared.mimeType,
    sizeBytes: prepared.sizeBytes,
    assetKind,
  });
  const uploadData = uploadResponse?.data || uploadResponse;
  if (!uploadData?.uploadUrl || !uploadData?.assetId) {
    throw new Error(`Không thể khởi tạo tải lên cho "${prepared.filename}".`);
  }

  const effectiveMimeType = uploadData.mimeType || prepared.mimeType;
  let putResponse;
  try {
    putResponse = await fetch(uploadData.uploadUrl, {
      method: "PUT",
      headers: uploadData.headers || { "Content-Type": effectiveMimeType },
      body: prepared.file,
    });
  } catch {
    throw new Error(`Lỗi kết nối khi tải "${prepared.filename}" lên kho lưu trữ. Vui lòng kiểm tra mạng và thử lại.`);
  }

  if (!putResponse.ok) {
    throw new Error(`Kho lưu trữ từ chối tệp "${prepared.filename}" (HTTP ${putResponse.status}). Vui lòng thử lại.`);
  }

  const confirmResponse = await confirmAsset({
    assetId: uploadData.assetId,
    mimeType: effectiveMimeType,
    sizeBytes: prepared.sizeBytes,
  });
  const confirmed = confirmResponse?.data || confirmResponse;
  const assetId = confirmed?.id || uploadData.assetId;
  const finalSize = Number(confirmed?.size_bytes) || prepared.sizeBytes;
  const finalMime = confirmed?.mime_type || effectiveMimeType;

  return {
    assetId,
    filename: prepared.filename,
    mimeType: finalMime,
    sizeBytes: finalSize,
    isImage: prepared.isImage,
    isPdf: prepared.isPdf,
    url: `/api/assignments/submission-assets/${assetId}/access`,
    previewUrl: prepared.isImage && typeof URL !== "undefined" ? URL.createObjectURL(prepared.file) : null,
  };
}
