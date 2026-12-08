import { useEffect, useRef, useState } from 'react';
import { FiCamera, FiFile, FiImage, FiPaperclip, FiTrash2, FiUploadCloud } from 'react-icons/fi';
import { confirmSubmissionAsset, requestSubmissionUploadUrl } from '../../api/lmsClient.js';
import {
  SUBMISSION_FILE_ACCEPT,
  SUBMISSION_IMAGE_ONLY_ACCEPT,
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
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const isImageAttachment = (attachment) => (
  String(attachment?.mimeType || '').startsWith('image/')
  || /\.(?:jpe?g|jfif|png|webp|gif|heic|heif|avif|bmp)$/i.test(String(attachment?.name || ''))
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
  const [uploadMessage, setUploadMessage] = useState('');
  const [error, setError] = useState('');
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
      setError(availableSlots <= 0 ? `Mỗi câu được đính kèm tối đa ${MAX_FILES} tệp.` : 'Chưa chọn tệp để tải lên.');
      return;
    }

    setUploading(true);
    setError('');
    const uploaded = [];
    const failedErrors = [];
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        try {
          setUploadMessage(`Đang xử lý & tải ${index + 1}/${files.length}: ${file.name || 'ảnh bài làm'}`);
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
            uploadedAt: new Date().toISOString(),
          });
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
    updateAnswer({
      attachments: latestAnswerRef.current.attachments.filter((attachment) => String(attachment.assetId) !== String(assetId)),
    });
  };

  const isFull = answer.attachments.length >= MAX_FILES;

  return (
    <div className="space-y-4" onPaste={handlePaste}>
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor={`essay-answer-${questionId}`} className="text-xs font-bold text-slate-700 dark:text-slate-200">
            Bài làm tự luận
          </label>
          <span className="text-[11px] text-slate-400">Tự động lưu khi nhập</span>
        </div>
        <textarea
          id={`essay-answer-${questionId}`}
          value={answer.text}
          onChange={(event) => updateAnswer({ text: event.target.value })}
          rows={9}
          className="w-full resize-y rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm leading-6 text-slate-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-blue-950"
          placeholder="Nhập bài làm tại đây (hoặc nhấn Ctrl+V để dán ảnh trực tiếp). Bạn cũng có thể đính kèm ảnh chụp bài viết tay ở bên dưới..."
        />
      </div>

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
        className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
          dragging
            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30'
            : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/50'
        }`}
      >
        <FiUploadCloud className="mx-auto mb-2 text-blue-600" size={28} />
        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
          Kéo-thả, dán (Ctrl+V) hoặc chọn ảnh bài làm
        </p>
        <p className="mt-1 text-[11px] text-slate-500">
          Hỗ trợ JPG, PNG, WEBP, HEIC (iPhone), PDF, Word • Tối đa {MAX_FILES} tệp/câu, mỗi tệp 25MB
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <label
            onClick={() => onPickerOpen?.()}
            className={`inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-blue-700 ${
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

          <label
            onClick={() => onPickerOpen?.()}
            className={`sm:hidden inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 ${
              uploading || isFull ? 'pointer-events-none opacity-50' : 'cursor-pointer'
            }`}
          >
            <FiCamera size={14} />
            <span>Chụp ảnh</span>
            <input
              type="file"
              capture="environment"
              disabled={uploading || isFull}
              accept={SUBMISSION_IMAGE_ONLY_ACCEPT}
              onChange={(event) => {
                if (event.target.files?.length) void uploadFiles(event.target.files);
                event.target.value = '';
              }}
              className="sr-only"
            />
          </label>
        </div>
        {uploadMessage && <p className="mt-2 truncate text-xs font-medium text-blue-600">{uploadMessage}</p>}
        {error && <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
      </div>

      {answer.attachments.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200">Tệp đã đính kèm</span>
            <span className="text-slate-400">{answer.attachments.length}/{MAX_FILES}</span>
          </div>
          {answer.attachments.map((attachment) => (
            <div
              key={attachment.assetId}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/40">
                {isImageAttachment(attachment) ? <FiImage size={17} /> : <FiFile size={17} />}
              </span>
              <div className="min-w-0 flex-1">
                <a
                  href={attachment.url || `/api/assignments/submission-assets/${attachment.assetId}/access`}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate text-xs font-bold text-slate-800 hover:text-blue-600 dark:text-slate-100"
                >
                  {attachment.name || `Tệp ${attachment.assetId}`}
                </a>
                <span className="text-[11px] text-slate-400">{formatFileSize(attachment.size)}</span>
              </div>
              <button
                type="button"
                onClick={() => removeAttachment(attachment.assetId)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                title="Gỡ tệp khỏi câu trả lời"
              >
                <FiTrash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
