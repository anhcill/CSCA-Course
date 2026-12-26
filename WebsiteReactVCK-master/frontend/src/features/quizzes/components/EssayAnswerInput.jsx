import { useEffect, useRef, useState } from 'react';
import {
  FiAlertCircle,
  FiCamera,
  FiCheck,
  FiFile,
  FiPaperclip,
  FiRotateCw,
  FiTrash2,
  FiUploadCloud,
  FiX,
  FiZoomIn,
} from 'react-icons/fi';
import { confirmSubmissionAsset, requestSubmissionUploadUrl } from '../../api/lmsClient.js';
import {
  SUBMISSION_FILE_ACCEPT,
  uploadSubmissionFileToR2,
} from '../../../utils/submissionUpload.js';

const MAX_FILES = 20;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

const normalizeValue = (value) => ({
  text: typeof value?.text === 'string' ? value.text : '',
  notes: typeof value?.notes === 'string' ? value.notes : '',
  attachments: Array.isArray(value?.attachments) ? value.attachments : [],
});

const formatFileSize = (bytes) => {
  const size = Number(bytes || 0);
  if (!size) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const isImageAttachment = (attachment) => (
  String(attachment?.mimeType || '').startsWith('image/')
  || /\.(?:jpe?g|jfif|png|webp|gif|heic|heif|avif|bmp)$/i.test(String(attachment?.name || ''))
);

const attachmentPreviewSrc = (attachment) => (
  attachment?.previewUrl
  || attachment?.url
  || (attachment?.assetId ? `/api/assignments/submission-assets/${attachment.assetId}/access` : '')
);

export default function EssayAnswerInput({
  questionId,
  value,
  onChange,
  onUploadingChange,
  onPickerOpen,
}) {
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadMessage, setUploadMessage] = useState('');
  const [error, setError] = useState('');
  const [lightboxItem, setLightboxItem] = useState(null);
  const [lightboxRotation, setLightboxRotation] = useState(0);
  const answer = normalizeValue(value);

  const latestAnswerRef = useRef(answer);
  latestAnswerRef.current = answer;
  const latestOnChangeRef = useRef(onChange);
  latestOnChangeRef.current = onChange;

  useEffect(() => {
    onUploadingChange?.(uploading);
    return () => {
      if (uploading) onUploadingChange?.(false);
    };
  }, [uploading, onUploadingChange]);

  const updateAnswer = (patch) => {
    const current = latestAnswerRef.current;
    const next = { ...current, ...patch };
    latestAnswerRef.current = next;
    latestOnChangeRef.current(next);
  };

  const uploadFiles = async (fileList) => {
    if (uploading) return;
    const currentAttachments = latestAnswerRef.current.attachments;
    const availableSlots = MAX_FILES - currentAttachments.length;
    const files = Array.from(fileList || []).slice(0, Math.max(0, availableSlots));
    if (files.length === 0) {
      setError(availableSlots <= 0 ? `Mỗi câu được đính kèm tối đa ${MAX_FILES} ảnh/tệp.` : 'Chưa chọn tệp để tải lên.');
      return;
    }

    setUploading(true);
    setUploadProgress(10);
    setError('');
    const uploaded = [];
    const failedErrors = [];
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        try {
          setUploadMessage(`Đang nén & tải ảnh ${index + 1}/${files.length}...`);
          setUploadProgress(Math.round(((index + 0.35) / files.length) * 100));
          const result = await uploadSubmissionFileToR2(file, {
            assetKind: 'file',
            maxBytes: MAX_FILE_BYTES,
            requestUploadUrl: requestSubmissionUploadUrl,
            confirmAsset: confirmSubmissionAsset,
          });
          uploaded.push({
            assetId: result.assetId,
            id: `asset-${result.assetId}`,
            name: result.filename,
            size: result.sizeBytes,
            mimeType: result.mimeType,
            url: result.url,
            previewUrl: result.previewUrl || result.url,
            uploadedAt: new Date().toISOString(),
          });
          setUploadProgress(Math.round(((index + 1) / files.length) * 100));
        } catch (fileError) {
          failedErrors.push(fileError?.message || `Không thể tải "${file.name || 'tệp'}" lên.`);
        }
      }
      if (uploaded.length > 0) {
        updateAnswer({ attachments: [...latestAnswerRef.current.attachments, ...uploaded] });
      }
      if (failedErrors.length > 0) {
        setError(failedErrors[0]);
      }
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadMessage('');
    }
  };

  const handlePaste = (event) => {
    const items = event.clipboardData?.items;
    if (!items || uploading) return;
    const pastedImages = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }
    if (pastedImages.length > 0) {
      event.preventDefault();
      void uploadFiles(pastedImages);
    }
  };

  const removeAttachment = (assetId) => {
    const target = latestAnswerRef.current.attachments.find(
      (attachment) => String(attachment.assetId) === String(assetId),
    );
    if (target?.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(target.previewUrl);
    }
    updateAnswer({
      attachments: latestAnswerRef.current.attachments.filter(
        (attachment) => String(attachment.assetId) !== String(assetId),
      ),
    });
  };

  const openPreview = (attachment) => {
    setLightboxRotation(0);
    setLightboxItem(attachment);
  };

  const isFull = answer.attachments.length >= MAX_FILES;

  return (
    <div className="space-y-4 select-text" onPaste={handlePaste}>
      {/* Text answer area (16px on mobile prevents iOS Safari auto-zoom) */}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label
            htmlFor={`essay-answer-${questionId}`}
            className="text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Nhập lời giải (không bắt buộc nếu đã chụp ảnh)
          </label>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
            <FiCheck size={11} className="text-emerald-500" /> Tự lưu
          </span>
        </div>
        <textarea
          id={`essay-answer-${questionId}`}
          value={answer.text}
          onChange={(event) => updateAnswer({ text: event.target.value })}
          rows={5}
          className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-base leading-relaxed text-slate-900 placeholder:text-slate-400 outline-none transition-[border-color,box-shadow] duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 sm:text-sm"
          placeholder="Nhập nội dung bài làm tại đây, hoặc chụp / chọn ảnh bài viết tay bên dưới..."
        />
      </div>

      {/* Photo & File Upload Area — Touch-first on Mobile/Tablet, Drag & Drop + Ctrl+V on Desktop */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Ảnh chụp bài làm / Tệp đính kèm
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {answer.attachments.length}/{MAX_FILES}
          </span>
        </div>

        {/* Mobile & Tablet primary 2-button bar (48px tall, thumb-friendly) */}
        <div className="grid grid-cols-2 gap-2.5 lg:hidden">
          <label
            onClick={() => onPickerOpen?.()}
            className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-3 text-xs font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 active:scale-[0.98] ${
              uploading || isFull ? 'pointer-events-none opacity-50' : 'cursor-pointer hover:bg-blue-700'
            }`}
          >
            <FiCamera size={18} className="shrink-0" />
            <span>{uploading ? 'Đang tải...' : 'Chụp ảnh'}</span>
            <input
              type="file"
              capture="environment"
              disabled={uploading || isFull}
              accept="image/*"
              onChange={(event) => {
                if (event.target.files?.length) void uploadFiles(event.target.files);
                event.target.value = '';
              }}
              className="sr-only"
            />
          </label>

          <label
            onClick={() => onPickerOpen?.()}
            className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs font-semibold text-slate-800 shadow-sm transition-[background-color,transform] duration-150 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 ${
              uploading || isFull ? 'pointer-events-none opacity-50' : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <FiPaperclip size={17} className="shrink-0 text-blue-600 dark:text-blue-400" />
            <span>Thư viện / Tệp</span>
            <input
              type="file"
              multiple
              disabled={uploading || isFull}
              accept={SUBMISSION_FILE_ACCEPT}
              onChange={(event) => {
                if (event.target.files?.length) void uploadFiles(event.target.files);
                event.target.value = '';
              }}
              className="sr-only"
            />
          </label>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 lg:hidden">
          Tự động nén ảnh &amp; hỗ trợ ảnh iPhone (HEIC), JPG, PNG, PDF. Bấm vào ảnh đã tải để kiểm tra độ nét.
        </p>

        {/* Desktop Dropzone */}
        <div
          onDragEnter={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            event.preventDefault();
            if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void uploadFiles(event.dataTransfer.files);
          }}
          className={`hidden rounded-2xl border-2 border-dashed p-5 text-center transition-colors lg:block ${
            dragging
              ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30'
              : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/50'
          }`}
        >
          <FiUploadCloud className="mx-auto mb-2 text-blue-600 dark:text-blue-400" size={26} />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Kéo-thả, dán (Ctrl+V) hoặc chọn ảnh bài làm
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Hỗ trợ JPG, PNG, WEBP, HEIC (iPhone), PDF, Word · Tối đa {MAX_FILES} tệp/câu, mỗi tệp 25MB
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <label
              onClick={() => onPickerOpen?.()}
              className={`inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.98] ${
                uploading || isFull ? 'pointer-events-none opacity-50' : 'cursor-pointer'
              }`}
            >
              <FiPaperclip size={14} />
              <span>{uploading ? 'Đang tải lên...' : 'Chọn ảnh hoặc tệp'}</span>
              <input
                type="file"
                multiple
                disabled={uploading || isFull}
                accept={SUBMISSION_FILE_ACCEPT}
                onChange={(event) => {
                  if (event.target.files?.length) void uploadFiles(event.target.files);
                  event.target.value = '';
                }}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* Upload progress indicator */}
        {uploading && (
          <div
            role="status"
            aria-live="polite"
            className="space-y-1.5 rounded-xl border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900/60 dark:bg-blue-950/30"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-blue-700 dark:text-blue-300">
                {uploadMessage || 'Đang xử lý & tải ảnh lên...'}
              </span>
              <span className="shrink-0 font-mono font-bold tabular-nums text-blue-700 dark:text-blue-300">
                {uploadProgress}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-blue-900/60">
              <div
                className="h-full rounded-full bg-blue-600 transition-[width] duration-200 ease-out"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* Upload error banner */}
        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <div className="flex items-start gap-2">
              <FiAlertCircle className="mt-0.5 shrink-0" size={14} />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError('')}
              aria-label="Đóng thông báo lỗi"
              className="rounded p-0.5 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/50"
            >
              <FiX size={14} />
            </button>
          </div>
        )}
      </div>

      {/* Uploaded Thumbnail Gallery — inspect photos IN-PAGE without opening new tab */}
      {answer.attachments.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {answer.attachments.map((attachment, idx) => {
            const isImg = isImageAttachment(attachment);
            const src = attachmentPreviewSrc(attachment);
            return (
              <div
                key={attachment.assetId || attachment.id || idx}
                className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                {isImg ? (
                  <button
                    type="button"
                    onClick={() => openPreview(attachment)}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                    title="Chạm để phóng to kiểm tra ảnh"
                  >
                    <img
                      src={src}
                      alt={attachment.name || `Ảnh bài làm ${idx + 1}`}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                    <span className="absolute left-1.5 top-1.5 rounded-md bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                      #{idx + 1}
                    </span>
                    <span className="absolute bottom-1.5 right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-950/70 text-white">
                      <FiZoomIn size={12} />
                    </span>
                  </button>
                ) : (
                  <a
                    href={src}
                    target="_blank"
                    rel="noreferrer"
                    className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 bg-slate-50 p-3 text-blue-600 dark:bg-slate-950 dark:text-blue-400"
                  >
                    <FiFile size={24} />
                    <span className="text-[10px] font-semibold">Mở tệp</span>
                  </a>
                )}

                <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 px-2.5 py-2 dark:border-slate-800">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                      {attachment.name || `Ảnh ${idx + 1}`}
                    </p>
                    {attachment.size > 0 && (
                      <p className="text-[10px] tabular-nums text-slate-400">
                        {formatFileSize(attachment.size)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeAttachment(attachment.assetId)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 active:scale-95 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    title="Xóa tệp này"
                    aria-label={`Xóa ${attachment.name || `tệp ${idx + 1}`}`}
                  >
                    <FiTrash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* In-Page Lightbox Viewer (keeps student inside exam page — zero tab-switch warnings!) */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh bài làm"
          onClick={() => setLightboxItem(null)}
          className="fixed inset-0 z-[1200] flex flex-col bg-slate-950/95 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-3 text-white"
            style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
          >
            <p className="truncate text-xs font-semibold text-slate-100">
              {lightboxItem.name || 'Ảnh bài làm'}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setLightboxRotation((deg) => (deg + 90) % 360)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/20 active:scale-95"
              >
                <FiRotateCw size={14} />
                <span>Xoay</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                aria-label="Đóng xem ảnh"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25 active:scale-95"
              >
                <FiX size={18} />
              </button>
            </div>
          </div>

          <div
            onClick={() => setLightboxItem(null)}
            className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          >
            <img
              src={attachmentPreviewSrc(lightboxItem)}
              alt={lightboxItem.name || 'Ảnh bài làm'}
              onClick={(e) => e.stopPropagation()}
              style={{ transform: `rotate(${lightboxRotation}deg)` }}
              className="max-h-full max-w-full rounded-lg object-contain transition-transform duration-200 ease-out"
            />
          </div>
        </div>
      )}
    </div>
  );
}
