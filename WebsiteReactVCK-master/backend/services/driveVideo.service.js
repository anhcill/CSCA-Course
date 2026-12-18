import { JWT } from "google-auth-library";
import { query } from "../db/connect.js";
import {
  ALLOWED_BUNNY_VIDEO_MIME_TYPES, MAX_BUNNY_VIDEO_SIZE_BYTES,
  BunnyStreamError, createBunnyUploadIntent, getBunnyConfig, deleteBunnyVideo,
} from "./bunnyStream.service.js";

const problem = (message, status = 422) =>
  new BunnyStreamError("DRIVE_IMPORT_ERROR", message, { status });

export function parseDriveLink(link) {
  const invalid = problem("Hãy dán liên kết của một video Google Drive, không dùng link thư mục.");
  let url;
  try { url = new URL(link); } catch { throw invalid; }
  if (url.origin !== "https://drive.google.com") throw invalid;
  const id = url.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/|$)/)?.[1]
    || (["/open", "/uc"].includes(url.pathname) && url.searchParams.get("id"));
  const key = url.searchParams.get("resourcekey");
  if (!id || !/^[\w-]{10,200}$/.test(id) || (key && !/^[\w-]{1,200}$/.test(key))) throw invalid;
  return { id, key };
}

async function driveHeaders({ id, key }) {
  const email = process.env.GOOGLE_DRIVE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.GOOGLE_DRIVE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!email || !privateKey) throw problem("Máy chủ chưa cấu hình tài khoản dịch vụ Google Drive.", 503);
  const auth = new JWT({ email, key: privateKey, scopes: ["https://www.googleapis.com/auth/drive.readonly"] });
  const token = await auth.getAccessToken().catch(() => null);
  if (!token?.token) throw problem("Không thể đăng nhập tài khoản dịch vụ Google Drive.", 503);
  return {
    Authorization: "Bearer " + token.token,
    ...(key && { "X-Goog-Drive-Resource-Keys": id + "/" + key }),
  };
}

export function validateDriveVideo(file) {
  if (file.trashed || file.capabilities?.canDownload !== true)
    throw problem("Tệp đã bị xóa hoặc tài khoản dịch vụ không có quyền tải xuống.");
  if (!file.mimeType?.startsWith("video/") || !ALLOWED_BUNNY_VIDEO_MIME_TYPES.has(file.mimeType))
    throw problem("Chỉ hỗ trợ tệp video MP4, MOV, WebM hoặc MKV.");
  const size = Number(file.size);
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_BUNNY_VIDEO_SIZE_BYTES)
    throw problem("Video phải có dữ liệu và không vượt quá 10 GB.");
  return size;
}

export async function transferDriveVideo({ url, headers, intent, size, report, fetchImpl = fetch }) {
  const signal = AbortSignal.timeout(2 * 60 * 60 * 1000);
  const source = await fetchImpl(url + "&alt=media", { headers, signal });
  if (!source.ok || !source.body || source.headers.get("content-type")?.includes("text/html")) {
    await source.body?.cancel();
    throw problem("Không tải được video từ Drive. Kiểm tra quyền tải xuống và hạn mức Drive.");
  }
  let bytes = 0;
  let last = Date.now();
  async function* chunks() {
    for await (const chunk of source.body) {
      bytes += chunk.length;
      if (bytes > size) throw problem("Kích thước video đã thay đổi.");
      if (Date.now() - last >= 4000) {
        await report(Math.min(99, Math.floor(bytes * 100 / size)));
        last = Date.now();
      }
      yield chunk;
    }
    if (bytes !== size) throw problem("Video tải từ Drive chưa đủ dữ liệu.");
  }
  const target = "https://video.bunnycdn.com/library/" + encodeURIComponent(intent.libraryId)
    + "/videos/" + encodeURIComponent(intent.providerVideoId);
  const response = await fetchImpl(target, {
    method: "PUT", signal, duplex: "half", redirect: "error", body: chunks(),
    headers: { AccessKey: getBunnyConfig().apiKey, "Content-Type": "application/octet-stream",
      "Content-Length": String(size) },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success === false || bytes !== size)
    throw problem("Bunny Stream không nhận được video. Vui lòng thử lại.", 502);
}

async function saveProgress(assetId, percent, error = null) {
  await query(
    "UPDATE video_assets SET provider_metadata = COALESCE(provider_metadata, '{}'::jsonb) || $2::jsonb, updated_at = NOW() WHERE id = $1",
    [assetId, JSON.stringify({ driveImport: { percent, error, at: Date.now() } })],
  );
}

async function runTransfer(options) {
  const { intent } = options;
  const report = (percent) => saveProgress(intent.assetId, percent);
  try {
    await transferDriveVideo({ ...options, report });
  } catch (err) {
    const message = err instanceof BunnyStreamError ? err.message : "Chuyển video bị gián đoạn. Vui lòng thử lại.";
    await saveProgress(intent.assetId, 0, message);
    await query("UPDATE video_assets SET playback_status='failed', status='failed', processing_error=$2 WHERE id=$1",
      [intent.assetId, message]);
    await deleteBunnyVideo({ videoAsset: { provider: "bunny_stream",
      provider_library_id: intent.libraryId, provider_video_id: intent.providerVideoId } });
    return;
  }
  await report(100);
}

export async function startDriveImport({ link, title, userId }) {
  const file = parseDriveLink(link);
  const headers = await driveHeaders(file);
  const url = "https://www.googleapis.com/drive/v3/files/" + file.id + "?supportsAllDrives=true";
  const response = await fetch(url + "&fields=mimeType,size,trashed,capabilities(canDownload)", {
    headers, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw problem("Không đọc được tệp. Kiểm tra link và chia sẻ quyền xem cho "
    + process.env.GOOGLE_DRIVE_CLIENT_EMAIL + ". Nếu đã chia sẻ, kiểm tra Google Drive API.");
  const metadata = await response.json();
  const size = validateDriveVideo(metadata);
  if (!getBunnyConfig().liveHttpEnabled) throw problem("Máy chủ chưa bật kết nối Bunny Stream.", 503);
  const intent = await createBunnyUploadIntent({ title, userId, fileSizeBytes: size, mimeType: metadata.mimeType });
  await saveProgress(intent.assetId, 0);
  runTransfer({ url, headers, intent, size }).catch(() =>
    console.error("Drive import status or cleanup failed for asset", intent.assetId));
  return { assetId: intent.assetId };
}
