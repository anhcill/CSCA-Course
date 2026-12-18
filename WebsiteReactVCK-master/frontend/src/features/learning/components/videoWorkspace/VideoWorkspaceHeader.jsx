import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Clock,
  FileCheck2,
  Moon,
  PlayCircle,
  ShieldCheck,
  Sun,
  Trophy,
} from "lucide-react";
import { REQUIRED_WATCH_PERCENT } from "./workspaceUtils";

export default function VideoWorkspaceHeader({
  courseTitle,
  progress = {},
  totalUnits = 0,
  unitWatchPercent = 0,
  activeVideoCompleted = false,
  showPlayer = true,
  activeQuizCount = 0,
  needsVideoQuiz = false,
  watchWaived = false,
  activeCompletedQuizCount = 0,
  activeQuizCompleted = true,
  isDarkMode = false,
  onToggleTheme,
  onOpenDevicesModal,
  onOpenMobileCurriculum,
}) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef(null);

  useEffect(() => {
    if (!popoverOpen) return undefined;
    const handleClickOutside = (event) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target)) {
        setPopoverOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === "Escape") setPopoverOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [popoverOpen]);

  const completedUnits = Number(progress.completedUnits || 0);
  const resolvedTotalUnits = Number(progress.totalUnits || totalUnits || 0);
  const overallPercent = Math.min(100, Math.max(0, Math.round(Number(progress.overallPercent || 0))));
  const clampedUnitPercent = Math.min(100, Math.max(0, Math.round(Number(unitWatchPercent || 0))));

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">
        {/* Left: Back & Course Title */}
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <Link
            to="/courses"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500/40 dark:hover:bg-slate-800 dark:hover:text-blue-400"
            title="Quay lại danh sách khóa học"
            aria-label="Quay lại danh sách khóa học"
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>

          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-sm font-bold text-slate-900 dark:text-white sm:text-base">
              {courseTitle || "Không gian bài giảng Video"}
            </h1>
            <span className="hidden shrink-0 items-center gap-1 rounded-md border border-blue-200/80 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 md:inline-flex">
              <PlayCircle className="h-3 w-3" />
              Khóa học Video
            </span>
          </div>
        </div>

        {/* Right: Security, Theme, Progress Popover, Mobile Curriculum */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Trusted Devices Pill */}
          <button
            type="button"
            onClick={onOpenDevicesModal}
            className="hidden items-center gap-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100/80 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/20 md:inline-flex"
            title="Xem danh sách thiết bị tin cậy"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>2 thiết bị tin cậy</span>
          </button>

          {/* Compact Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-blue-300 hover:bg-slate-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
            title={isDarkMode ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối để xem video"}
            aria-label={isDarkMode ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
          >
            {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Compact Progress Ring Button + Summary Popover */}
          <div className="relative" ref={popoverRef}>
            <button
              type="button"
              onClick={() => setPopoverOpen((prev) => !prev)}
              aria-expanded={popoverOpen}
              aria-label="Xem tóm tắt tiến độ học tập"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-left transition hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-blue-500/40"
            >
              <div className="relative h-6 w-6 shrink-0">
                <svg className="h-full w-full -rotate-90" viewBox="0 0 36 36">
                  <path
                    className="text-slate-200 dark:text-slate-700"
                    strokeWidth="4"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    className={`${overallPercent >= 100 ? "text-emerald-500" : "text-blue-600 dark:text-blue-400"} transition-all duration-500`}
                    strokeDasharray={`${overallPercent}, 100`}
                    strokeWidth="4"
                    strokeLinecap="round"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center font-mono text-[8px] font-bold text-slate-700 dark:text-slate-200">
                  {overallPercent}
                </span>
              </div>
              <div className="hidden pr-0.5 sm:block">
                <p className="text-[11px] font-bold leading-none text-slate-800 dark:text-slate-100">
                  {completedUnits}/{resolvedTotalUnits} bài
                </p>
                <p className="mt-0.5 text-[10px] font-medium leading-none text-slate-500 dark:text-slate-400">
                  Tiến độ {overallPercent}%
                </p>
              </div>
            </button>

            {popoverOpen && (
              <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:w-80">
                <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                      Tổng quan tiến độ
                    </h3>
                  </div>
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    {overallPercent}%
                  </span>
                </div>

                <div className="space-y-2.5">
                  {showPlayer && (
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                          activeVideoCompleted
                            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
                            : "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"
                        }`}
                      >
                        {activeVideoCompleted ? <CheckCircle2 className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Thời gian xem bài</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {watchWaived ? "Tạm thời không cần xem đủ 50% video để sang bài tiếp theo" : activeVideoCompleted ? "Đã đạt điều kiện mở bài" : `Mục tiêu ${REQUIRED_WATCH_PERCENT}% video`}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {clampedUnitPercent}%
                    </span>
                  </div>

                  )}
                  {/* Metric 2: Current Unit Quizzes */}
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                          activeQuizCount === 0 || activeQuizCompleted
                            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
                            : "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
                        }`}
                      >
                        <FileCheck2 className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Trắc nghiệm bài này</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {activeQuizCount === 0
                            ? "Không yêu cầu ở buổi này"
                            : activeQuizCompleted
                              ? "Đã hoàn thành Quiz"
                              : needsVideoQuiz
                                ? "Cần hoàn thành để xem video"
                                : "Cần hoàn thành để mở bài tiếp"}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {activeCompletedQuizCount}/{activeQuizCount}
                    </span>
                  </div>

                  {/* Metric 3: Course Overall */}
                  <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2.5 dark:border-blue-500/20 dark:bg-blue-500/10">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">Tổng tiến độ khóa</span>
                      <span className="font-mono font-bold text-blue-700 dark:text-blue-300">
                        {completedUnits}/{resolvedTotalUnits} bài
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-blue-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          overallPercent >= 100 ? "bg-emerald-500" : "bg-blue-600 dark:bg-blue-400"
                        }`}
                        style={{ width: `${overallPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Mobile shortcut to trusted devices */}
                <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800 md:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setPopoverOpen(false);
                      onOpenDevicesModal?.();
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Xem 2 thiết bị tin cậy
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Curriculum Trigger */}
          <button
            type="button"
            onClick={onOpenMobileCurriculum}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 lg:hidden"
            title="Mở lộ trình bài giảng"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Lộ trình</span>
          </button>
        </div>
      </div>
    </header>
  );
}
