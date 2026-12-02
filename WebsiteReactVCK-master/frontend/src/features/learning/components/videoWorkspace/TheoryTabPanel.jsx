import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  Check,
  FileText,
  Info,
  Layers,
} from "lucide-react";
import DocumentPreviewModal from "../DocumentPreviewModal";
import { sanitizeTheoryHtml } from "./workspaceUtils";

export default function TheoryTabPanel({
  activeUnit,
  courseTitle,
  slideFiles = [],
  showInlineSlidePreview = true,
  onToggleInlineSlidePreview,
  onOpenFileUrl,
  onPreviewFile,
}) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState(0);
  const safeSlideIndex = slideFiles.length > 0 ? Math.min(selectedSlideIndex, slideFiles.length - 1) : 0;
  const currentSlide = slideFiles[safeSlideIndex] || null;
  const theory = activeUnit?.theory || {};
  const hasAnyTheory = Boolean(
    theory.summary
    || theory.contentHtml
    || (Array.isArray(theory.keyTakeaways) && theory.keyTakeaways.length > 0)
    || theory.transcript
    || slideFiles.length > 0,
  );

  return (
    <div className="space-y-5 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <BookOpen className="h-5 w-5 shrink-0 text-blue-700 dark:text-blue-400" />
            <span>Lý thuyết bài giảng &amp; Slide trình chiếu</span>
          </h3>
          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
            {theory.title || activeUnit?.title}
          </p>
        </div>

        {slideFiles.length > 0 && (
          <button
            type="button"
            onClick={onToggleInlineSlidePreview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>{showInlineSlidePreview ? "Thu gọn Slide" : `Mở Slide (${slideFiles.length})`}</span>
          </button>
        )}
      </div>

      {/* Summary Box */}
      {theory.summary && (
        <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 p-4 dark:border-blue-500/30 dark:bg-blue-500/10">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
            <Info className="h-3.5 w-3.5" />
            <span>Tóm tắt cốt lõi</span>
          </div>
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
            {theory.summary}
          </p>
        </div>
      )}

      {/* Key Takeaways */}
      {Array.isArray(theory.keyTakeaways) && theory.keyTakeaways.length > 0 && (
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Kiến thức trọng tâm
          </h4>
          <div className="grid gap-2 sm:grid-cols-2">
            {theory.keyTakeaways.map((takeaway, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                  <Check className="h-3 w-3" strokeWidth={2.75} />
                </span>
                <span className="text-xs font-medium leading-relaxed text-slate-700 dark:text-slate-200">
                  {takeaway}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Theory HTML Content or Empty State */}
      {theory.contentHtml ? (
        <div
          className="prose prose-sm max-w-none text-slate-700 dark:prose-invert dark:text-slate-300"
          dangerouslySetInnerHTML={{
            __html: sanitizeTheoryHtml(theory.contentHtml),
          }}
        />
      ) : !hasAnyTheory ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-800/30">
          <BookOpen className="mx-auto mb-2.5 h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Chưa có bài soạn lý thuyết văn bản cho bài học này.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Bạn hãy theo dõi video bài giảng và các tài liệu đính kèm ở tab Tài liệu.
          </p>
        </div>
      ) : null}

      {/* Transcript */}
      {theory.transcript && (
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>Transcript bài giảng</span>
          </div>
          <div className="max-h-60 overflow-y-auto whitespace-pre-line font-sans text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {theory.transcript}
          </div>
        </div>
      )}

      {/* Embedded Slide / Document Preview */}
      <AnimatePresence initial={false}>
        {currentSlide && showInlineSlidePreview && (
          <motion.div
            key={currentSlide.id || safeSlideIndex}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <Layers className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span className="truncate">Slide &amp; Giáo trình: {currentSlide.fileName}</span>
                </h4>
                {slideFiles.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {slideFiles.map((file, idx) => (
                      <button
                        key={file.id || idx}
                        type="button"
                        onClick={() => setSelectedSlideIndex(idx)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                          safeSlideIndex === idx
                            ? "bg-blue-700 text-white dark:bg-blue-600"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        Slide {idx + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <DocumentPreviewModal
                file={currentSlide}
                courseTitle={courseTitle}
                unitTitle={activeUnit?.title}
                onDownload={currentSlide.downloadUrl ? () => onOpenFileUrl?.(currentSlide.downloadUrl, currentSlide.fileName) : undefined}
                onOpenFullscreen={() => onPreviewFile?.(currentSlide)}
                inline
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
