import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
} from "lucide-react";
import { formatFileSizeLabel } from "./workspaceUtils";

const getExtensionBadgeStyle = (ext) => {
  const normalized = String(ext || "").toLowerCase();
  if (normalized === "pdf") {
    return "bg-red-50 text-red-600 border-red-200/80 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30";
  }
  if (["ppt", "pptx"].includes(normalized)) {
    return "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30";
  }
  if (["doc", "docx"].includes(normalized)) {
    return "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30";
  }
  return "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
};

export default function FilesTabPanel({
  files = [],
  allowFileDownload = false,
  onPreviewFile,
  onOpenFileUrl,
}) {
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <FolderOpen className="h-5 w-5 text-blue-700 dark:text-blue-400" />
            <span>Tài liệu, PDF, Word &amp; Slide đính kèm</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {allowFileDownload
              ? "Xem trực tiếp trên trình duyệt hoặc tải về máy để ôn luyện."
              : "Tài liệu được mở trực tiếp trên trình duyệt để bạn học thuận tiện."}
          </p>
        </div>
        <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {files.length} tài liệu
        </span>
      </div>

      {files.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-10 text-center dark:border-slate-800 dark:bg-slate-800/30">
          <FileText className="mx-auto mb-2 h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Chưa có tài liệu đính kèm cho bài học này.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {files.map((file) => {
            const ext = (file.fileName || "").split(".").pop() || "FILE";
            const sizeLabel = formatFileSizeLabel(file.sizeBytes);

            return (
              <div
                key={file.id}
                onClick={() => onPreviewFile?.(file)}
                className="group flex cursor-pointer flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 transition hover:border-blue-300 hover:bg-blue-50/30 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-blue-500/40 dark:hover:bg-slate-800/70 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-[11px] font-bold uppercase ${getExtensionBadgeStyle(ext)}`}
                  >
                    {ext.slice(0, 4)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900 transition group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-300">
                      {file.fileName}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {sizeLabel}
                    </p>
                  </div>
                </div>

                <div
                  className="flex flex-wrap items-center gap-2 sm:shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onPreviewFile?.(file)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 sm:flex-initial sm:py-1.5"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Xem tài liệu</span>
                  </button>

                  {file.viewUrl && (
                    <button
                      type="button"
                      onClick={() => onOpenFileUrl?.(file.viewUrl, file.fileName)}
                      className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:text-blue-300 sm:inline-flex"
                      title="Mở tài liệu trong tab mới"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span className="hidden md:inline">Tab mới</span>
                    </button>
                  )}

                  {file.downloadUrl ? (
                    <button
                      type="button"
                      onClick={() => onOpenFileUrl?.(file.downloadUrl, file.fileName)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:text-blue-300 sm:py-1.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Tải về</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      <Eye className="h-3.5 w-3.5 shrink-0" />
                      <span>Chỉ xem</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
