import {
  CheckCircle2,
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
    <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:px-5">
      {/* Row 1: Unit Title + Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              {sectionLabel}
            </span>
            {activeUnitMeta && (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Clock className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                {formatVideoDurationLabel(activeUnitMeta)}
              </span>
            )}
            {isCompletedUnit && (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Hoàn thành
              </span>
            )}
          </div>
          <h2 className="break-words text-base font-bold leading-snug text-slate-900 dark:text-white sm:text-lg">
            {activeUnit?.title || "Đang tải bài học..."}
          </h2>
        </div>

        {/* Single unified action bar */}
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
          {!isLocked && onQuickNoteAtTime && (
            <button
              type="button"
              onClick={() => onQuickNoteAtTime(Math.floor(currentTime || 0))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
            >
              <StickyNote className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>+ Ghi chú</span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-blue-700 disabled:pointer-events-none disabled:opacity-35 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-blue-300"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bài trước</span>
            </button>
            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
            <button
              type="button"
              disabled={!nextUnit}
              onClick={() => nextUnit && onSelectUnit?.(nextUnit)}
              title={
                nextUnit
                  ? nextUnit.isLocked
                    ? nextUnit.lockReason || `Xem khoảng ${REQUIRED_WATCH_PERCENT}% video và hoàn thành bài trắc nghiệm để tiếp tục nhé`
                    : `Bài tiếp: ${nextUnit.title}`
                  : "Đã ở bài cuối"
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition disabled:pointer-events-none disabled:opacity-35 ${
                nextUnit?.isLocked
                  ? "text-slate-500 hover:bg-white dark:text-slate-400 dark:hover:bg-slate-700"
                  : "text-slate-700 hover:bg-white hover:text-blue-700 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-blue-300"
              }`}
            >
              {nextUnit?.isLocked && <Lock className="h-3 w-3 text-amber-500" />}
              <span className="hidden sm:inline">Bài tiếp</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Refresh Player */}
          {!isLocked && canPlayVideo && onRefreshPlayer && (
            <button
              type="button"
              onClick={onRefreshPlayer}
              disabled={tokenLoading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
              title="Làm mới luồng phát video"
              aria-label="Làm mới luồng phát video"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${tokenLoading ? "animate-spin text-blue-600 dark:text-blue-400" : ""}`} />
            </button>
          )}

          {/* Subtle Save-Status Dot */}
          {!isLocked && (
            <span
              className="inline-flex items-center gap-1.5 px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400"
              title={`Trạng thái tiến độ: ${statusMeta.label}`}
            >
              <span className={`h-2 w-2 rounded-full ${statusMeta.dot}`} />
              <span className="hidden xl:inline">{statusMeta.label}</span>
            </span>
          )}
        </div>
      </div>

      {/* Row 2: Slim 6px Progress Bar + 2 Inline Status Pills */}
      <div className="mt-3.5 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              activeVideoCompleted ? "bg-emerald-500" : "bg-blue-600 dark:bg-blue-500"
            }`}
            style={{ width: `${clampedPercent}%` }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-500"
            style={{ left: `${REQUIRED_WATCH_PERCENT}%` }}
            title={`Mục tiêu ${REQUIRED_WATCH_PERCENT}% để mở bài tiếp theo`}
          />
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {/* Watch metadata */}
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Đã xem{" "}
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
              <span className="ml-2 text-slate-400 dark:text-slate-500">
                · Phần {selectedPartIndex + 1}/{partCount} ({Math.round(partCompletionPercent)}%)
              </span>
            )}
          </p>

          {/* 2 Inline Status Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                activeVideoCompleted
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                  : "border-blue-200/80 bg-blue-50/70 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300"
              }`}
            >
              {activeVideoCompleted ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Clock className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="font-mono">
                Video: {clampedPercent}% / {REQUIRED_WATCH_PERCENT}%
              </span>
            </span>

            {quizCount > 0 ? (
              <button
                type="button"
                onClick={onOpenExercisesTab}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  quizDone
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100/80 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                }`}
              >
                {quizDone ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="font-mono">
                  Quiz: {completedQuizCount}/{quizCount}
                </span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>Quiz: Không bắt buộc</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
