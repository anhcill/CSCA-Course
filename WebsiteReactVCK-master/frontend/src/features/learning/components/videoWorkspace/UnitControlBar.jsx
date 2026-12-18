import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileCheck2,
  Lock,
  RefreshCw,
  StickyNote,
} from "lucide-react";
import { formatTimeMMSS } from "../../utils/videoTime";
import { REQUIRED_WATCH_PERCENT, formatVideoDurationLabel } from "./workspaceUtils";

const SAVE_STATUS_CONFIG = {
  saved: {
    dot: "bg-emerald-500",
    label: "Đã lưu",
  },
  saving: {
    dot: "bg-blue-500 animate-pulse",
    label: "Đang lưu...",
  },
  pending: {
    dot: "bg-amber-500",
    label: "Chờ lưu",
  },
  error: {
    dot: "bg-red-500",
    label: "Thử lưu lại",
  },
};

export default function UnitControlBar({
  activeUnit,
  activeUnitMeta,
  isCompletedUnit = false,
  activeVideoCompleted = false,
  unitWatchPercent = 0,
  currentTime = 0,
  watchedSeconds = 0,
  unitDurationSeconds = 0,
  partCount = 1,
  selectedPartIndex = 0,
  partCompletionPercent = 0,
  saveStatus = "saved",
  tokenLoading = false,
  canPlayVideo = true,
  prevUnit = null,
  nextUnit = null,
  onSelectUnit,
  onQuickNoteAtTime,
  onRefreshPlayer,
  onOpenExercisesTab,
}) {
  const [showDetails, setShowDetails] = useState(false);

  const isLocked = Boolean(activeUnit?.isLocked);
  const clampedPercent = Math.min(100, Math.max(0, Math.round(Number(unitWatchPercent || 0))));
  const quizCount = Number(activeUnitMeta?.quizCount ?? activeUnit?.quizzes?.length ?? 0);
  const completedQuizCount = Number(
    activeUnitMeta?.completedQuizCount
    ?? (activeUnit?.quizzes || []).filter((q) => q.isCompleted).length
    ?? 0,
  );
  const quizDone = quizCount === 0 || Boolean(activeUnitMeta?.isQuizCompleted) || completedQuizCount >= quizCount;
  const statusMeta = SAVE_STATUS_CONFIG[saveStatus] || SAVE_STATUS_CONFIG.saved;
  const sectionLabel = activeUnit?.sectionTitle || (activeUnit?.sessionNumber ? `Buổi ${activeUnit.sessionNumber}` : "Bài học");

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Slim Top Progress Strip (always visible, zero vertical bulk) */}
      <div className="relative h-1 w-full bg-slate-100 dark:bg-slate-800">
        <motion.div
          className={`h-full ${
            activeVideoCompleted ? "bg-emerald-500" : "bg-blue-600 dark:bg-blue-500"
          }`}
          initial={false}
          animate={{ width: `${clampedPercent}%` }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        />
        {!activeUnitMeta?.watchWaiverUntil && <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-500"
          style={{ left: `${REQUIRED_WATCH_PERCENT}%` }}
          title={`Mục tiêu ${REQUIRED_WATCH_PERCENT}% để mở bài tiếp theo`}
        />}
      </div>

      <div className="p-3 sm:px-4 sm:py-3">
        {/* Compact Main Row: Title + Inline Progress Chips + Actions */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="truncate text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                {sectionLabel}
              </span>
              {activeUnitMeta && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  <Clock className="h-2.5 w-2.5" />
                  {formatVideoDurationLabel(activeUnitMeta)}
                </span>
              )}
              {isCompletedUnit && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <CheckCircle2 className="h-2.5 w-2.5" />
                  Hoàn thành
                </span>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 truncate text-sm font-bold leading-snug text-slate-900 dark:text-white sm:text-base">
                {activeUnit?.title || "Đang tải bài học..."}
              </h2>

              {/* Compact inline status chips */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowDetails((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition active:scale-[0.97] ${
                    activeVideoCompleted
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "border-blue-200/80 bg-blue-50/70 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300"
                  }`}
                  title="Bấm xem chi tiết tiến độ video"
                >
                  <span>{clampedPercent}%{!activeUnitMeta?.watchWaiverUntil && `/${REQUIRED_WATCH_PERCENT}%`}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform duration-200 ${showDetails ? "rotate-180" : ""}`}
                  />
                </button>

                {quizCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenExercisesTab}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition active:scale-[0.97] ${
                      quizDone
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100/80 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                    }`}
                  >
                    <FileCheck2 className="h-2.5 w-2.5 shrink-0" />
                    <span>Quiz {completedQuizCount}/{quizCount}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Compact Action Bar */}
          <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
            {!isLocked && onQuickNoteAtTime && (
              <button
                type="button"
                onClick={() => onQuickNoteAtTime(Math.floor(currentTime || 0))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700 active:scale-[0.97] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
              >
                <StickyNote className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>Ghi chú</span>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {formatTimeMMSS(currentTime)}
                </span>
              </button>
            )}

            {/* Segmented Prev / Next */}
            <div className="inline-flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80">
              <button
                type="button"
                disabled={!prevUnit}
                onClick={() => prevUnit && onSelectUnit?.(prevUnit)}
                title={prevUnit ? `Bài trước: ${prevUnit.title}` : "Không có bài trước"}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-blue-700 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-35 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-blue-300"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Trước</span>
              </button>
              <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
              <button
                type="button"
                disabled={!nextUnit}
                onClick={() => nextUnit && onSelectUnit?.(nextUnit)}
                title={
                  nextUnit
                    ? nextUnit.isLocked
                      ? nextUnit.lockReason || (activeUnitMeta?.watchWaiverUntil ? "Hoàn thành các yêu cầu còn lại" : `Xem khoảng ${REQUIRED_WATCH_PERCENT}% video và hoàn thành bài trắc nghiệm để tiếp tục nhé`)
                      : `Bài tiếp: ${nextUnit.title}`
                    : "Đã ở bài cuối"
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition active:scale-[0.97] disabled:pointer-events-none disabled:opacity-35 ${
                  nextUnit?.isLocked
                    ? "text-slate-500 hover:bg-white dark:text-slate-400 dark:hover:bg-slate-700"
                    : "text-slate-700 hover:bg-white hover:text-blue-700 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-blue-300"
                }`}
              >
                {nextUnit?.isLocked && <Lock className="h-3 w-3 text-amber-500" />}
                <span className="hidden md:inline">Tiếp</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Refresh Player */}
            {!isLocked && canPlayVideo && onRefreshPlayer && (
              <button
                type="button"
                onClick={onRefreshPlayer}
                disabled={tokenLoading}
                className="inline-flex h-7 w-7 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-blue-300 hover:text-blue-700 active:scale-[0.95] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
                title="Làm mới luồng phát video"
                aria-label="Làm mới luồng phát video"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${tokenLoading ? "animate-spin text-blue-600 dark:text-blue-400" : ""}`} />
              </button>
            )}

            {/* Subtle Save-Status Dot */}
            {!isLocked && (
              <span
                className="inline-flex items-center px-0.5"
                title={`Trạng thái tiến độ: ${statusMeta.label}`}
              >
                <span className={`h-2 w-2 rounded-full ${statusMeta.dot}`} />
              </span>
            )}
          </div>
        </div>

        {/* Collapsible Watch Details (smooth slide-down on click) */}
        <AnimatePresence initial={false}>
          {showDetails && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <p>
                  Đã ghi nhận:{" "}
                  <strong className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {formatTimeMMSS(watchedSeconds)}
                  </strong>
                  {unitDurationSeconds > 0 && (
                    <>
                      {" / "}
                      <span className="font-mono font-medium text-slate-600 dark:text-slate-300">
                        {formatTimeMMSS(unitDurationSeconds)}
                      </span>
                    </>
                  )}
                  {partCount > 1 && (
                    <span className="ml-2 text-slate-400">
                      · Phần {selectedPartIndex + 1}/{partCount} ({Math.round(partCompletionPercent)}%)
                    </span>
                  )}
                </p>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                  <span>{statusMeta.label}</span>
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
