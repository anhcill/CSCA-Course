import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileCheck2,
  Lock,
  Play,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  formatVideoDurationLabel,
  isVideoRequirementCompleted,
} from "./workspaceUtils";

function CurriculumUnitRow({ unit, index, isCurrent, onSelectUnit }) {
  const isDone = Boolean(unit.isCompleted);
  const isLocked = Boolean(unit.isLocked);
  const pct = Math.min(100, Math.max(0, Math.round(unit.progressPercent || 0)));
  const videoDone = isVideoRequirementCompleted(unit);
  const hasQuiz = Number(unit.quizCount || 0) > 0;
  const quizDone = !hasQuiz || Number(unit.completedQuizCount || 0) >= Number(unit.quizCount || 0);
  const durationLabel = formatVideoDurationLabel(unit);

  return (
    <button
      type="button"
      onClick={() => onSelectUnit?.(unit)}
      title={isLocked ? unit.lockReason || "Hoàn thành bài trước để mở khóa" : unit.title}
      className={`group relative flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
        isCurrent
          ? "border-blue-300 bg-blue-50/90 shadow-sm dark:border-blue-700 dark:bg-blue-950/40"
          : isLocked
            ? "border-slate-200/60 bg-slate-50/60 opacity-75 hover:opacity-100 dark:border-slate-800/80 dark:bg-slate-900/50"
            : "border-slate-200/70 bg-white hover:border-blue-200 hover:bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-slate-700 dark:hover:bg-slate-800/60"
      }`}
    >
      {/* Left Accent Bar for Active Unit */}
      {isCurrent && (
        <span
          className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-blue-700 dark:bg-blue-400"
          aria-hidden="true"
        />
      )}

      {/* Compact Status Icon */}
      <span
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold transition ${
          isCurrent
            ? "bg-blue-700 text-white dark:bg-blue-500"
            : isDone
              ? "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:ring-emerald-500/30"
              : isLocked
                ? "bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500"
                : "bg-slate-100 text-slate-600 group-hover:bg-blue-50 group-hover:text-blue-700 dark:bg-slate-800 dark:text-slate-300 dark:group-hover:bg-blue-500/15 dark:group-hover:text-blue-300"
        }`}
      >
        {isLocked ? (
          <Lock className="h-3 w-3" />
        ) : isDone ? (
          <CheckCircle2 className="h-3.5 w-3.5" />
        ) : isCurrent ? (
          <Play className="h-3 w-3 fill-current" />
        ) : (
          <span>{unit.sessionNumber || index + 1}</span>
        )}
      </span>

      {/* Title + Single Compact Metadata Row */}
      <div className="min-w-0 flex-1 space-y-1.5">
        <h4
          className={`line-clamp-2 text-xs leading-snug ${
            isCurrent
              ? "font-bold text-blue-950 dark:text-blue-100"
              : isLocked
                ? "font-medium text-slate-500 dark:text-slate-400"
                : "font-semibold text-slate-800 dark:text-slate-100"
          }`}
        >
          {unit.title}
        </h4>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
          <span className="inline-flex items-center gap-1 font-mono text-slate-500 dark:text-slate-400">
            <Clock className="h-2.5 w-2.5 shrink-0" />
            <span>{durationLabel}</span>
          </span>

          {unit.hasVideo && (
          <div className="flex items-center gap-1.5">
            <div className="h-[3px] w-12 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                style={{ width: `${pct}%` }}
                className={`h-full rounded-full transition-all duration-300 ${
                  videoDone ? "bg-emerald-500" : pct > 0 ? "bg-blue-600 dark:bg-blue-400" : "bg-transparent"
                }`}
              />
            </div>
            <span
              className={`font-mono font-semibold ${
                videoDone
                  ? "text-emerald-600 dark:text-emerald-400"
                  : isCurrent
                    ? "text-blue-700 dark:text-blue-300"
                    : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {pct}%
            </span>
          </div>

          )}
          {unit.hasSurvey && unit.hasVideo && <span className="text-teal-600 dark:text-teal-300">Khảo sát</span>}
          {/* Mini Quiz Pill */}
          {hasQuiz && (
            <span
              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold leading-none ${
                quizDone
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                  : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
              }`}
            >
              {quizDone ? (
                <>
                  <Check className="h-2.5 w-2.5" strokeWidth={2.75} />
                  <span>Quiz</span>
                </>
              ) : (
                <>
                  <FileCheck2 className="h-2.5 w-2.5" />
                  <span>
                    Quiz {unit.completedQuizCount || 0}/{unit.quizCount}
                  </span>
                </>
              )}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

function CurriculumContent({
  units = [],
  totalUnits = 0,
  completedUnits = 0,
  activeUnitId,
  searchTerm = "",
  onSearchTermChange,
  canReviewFreely = false,
  onSelectUnit,
  listMaxHeightClass = "max-h-[calc(100vh-16rem)]",
}) {
  const [expandedSections, setExpandedSections] = useState({});

  const groupedSections = useMemo(() => {
    const groups = [];
    const map = new Map();
    units.forEach((unit, idx) => {
      const key = (unit.sectionTitle || "").trim() || "__DEFAULT__";
      if (!map.has(key)) {
        const group = {
          key,
          title: key === "__DEFAULT__" ? "Danh sách bài giảng" : key,
          items: [],
        };
        map.set(key, group);
        groups.push(group);
      }
      map.get(key).items.push({ unit, index: idx });
    });
    return groups;
  }, [units]);

  const useChapterGrouping = groupedSections.length > 1;

  // By default keep ALL chapters collapsed except the active unit's chapter
  // so the sidebar stays compact and lets users expand other chapters on demand.
  useEffect(() => {
    if (!useChapterGrouping) return;
    const activeGroup = activeUnitId
      ? groupedSections.find((g) =>
          g.items.some(({ unit }) => String(unit.id) === String(activeUnitId)),
        )
      : groupedSections[0];
    if (activeGroup) {
      setExpandedSections({ [activeGroup.key]: true });
    }
  }, [activeUnitId, groupedSections, useChapterGrouping]);

  const toggleSection = (key) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandedCount = useMemo(
    () => groupedSections.filter((g) => Boolean(expandedSections[g.key])).length,
    [expandedSections, groupedSections],
  );
  const allExpanded = useChapterGrouping && expandedCount === groupedSections.length;

  const handleToggleAllSections = () => {
    if (allExpanded) {
      setExpandedSections({});
    } else {
      const next = {};
      groupedSections.forEach((g) => {
        next[g.key] = true;
      });
      setExpandedSections(next);
    }
  };

  return (
    <div className="flex flex-col space-y-3">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <BookOpen className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          <span>Lộ trình bài giảng</span>
        </h3>
        <div className="flex items-center gap-1.5">
          {useChapterGrouping && !searchTerm.trim() && (
            <button
              type="button"
              onClick={handleToggleAllSections}
              className="rounded-lg px-2 py-0.5 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              title={allExpanded ? "Thu gọn tất cả chương" : "Mở tất cả chương"}
            >
              {allExpanded ? "Thu gọn" : "Mở hết"}
            </button>
          )}
          <span className="rounded-full border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
            {completedUnits}/{totalUnits}
          </span>
        </div>
      </div>

      {/* 1-Line Compact Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => onSearchTermChange?.(e.target.value)}
          placeholder="Tìm kiếm bài giảng..."
          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 transition focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:bg-slate-900"
        />
        {searchTerm && (
          <button
            type="button"
            onClick={() => onSearchTermChange?.("")}
            className="absolute right-2 top-1.5 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
            aria-label="Xóa tìm kiếm"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Subtle 1-Line Sequential Hint */}
      <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
        <span className="truncate">
          {canReviewFreely
            ? "Học viên lớp Live có thể chọn bất kỳ bài nào để xem lại."
            : "Hoàn thành yêu cầu của từng bài để học tiếp."}
        </span>
      </p>

      {/* Units List */}
      <div className={`space-y-2 overflow-y-auto pr-1 ${listMaxHeightClass}`}>
        {units.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400 dark:border-slate-800">
            Không tìm thấy bài giảng phù hợp.
          </div>
        ) : useChapterGrouping ? (
          groupedSections.map((group) => {
            const isExpanded = Boolean(expandedSections[group.key]) || Boolean(searchTerm.trim());
            const groupDone = group.items.filter(({ unit }) => unit.isCompleted).length;
            const hasActiveInGroup = group.items.some(({ unit }) => String(unit.id) === String(activeUnitId));
            return (
              <div key={group.key} className="space-y-1">
                <button
                  type="button"
                  onClick={() => toggleSection(group.key)}
                  aria-expanded={isExpanded}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition active:scale-[0.99] ${
                    hasActiveInGroup
                      ? "bg-blue-50/80 text-blue-900 hover:bg-blue-100/70 dark:bg-blue-950/35 dark:text-blue-200 dark:hover:bg-blue-950/50"
                      : "bg-slate-100/80 text-slate-700 hover:bg-slate-200/70 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-200 dark:text-slate-400 ${
                        isExpanded ? "rotate-90 text-blue-600 dark:text-blue-400" : ""
                      }`}
                    />
                    <span className="truncate text-[11px] font-bold uppercase tracking-wider">
                      {group.title}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {groupDone}/{group.items.length}
                  </span>
                </button>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="space-y-1.5 pb-1 pl-0.5 pt-0.5">
                        {group.items.map(({ unit, index }) => (
                          <CurriculumUnitRow
                            key={unit.id}
                            unit={unit}
                            index={index}
                            isCurrent={String(unit.id) === String(activeUnitId)}
                            onSelectUnit={onSelectUnit}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })
        ) : (
          units.map((unit, index) => (
            <CurriculumUnitRow
              key={unit.id}
              unit={unit}
              index={index}
              isCurrent={String(unit.id) === String(activeUnitId)}
              onSelectUnit={onSelectUnit}
            />
          ))
        )}
      </div>
    </div>
  );
}

export default function CurriculumSidebar({
  units = [],
  totalUnits = 0,
  completedUnits = 0,
  activeUnitId,
  searchTerm = "",
  onSearchTermChange,
  canReviewFreely = false,
  onSelectUnit,
}) {
  return (
    <aside className="hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-20 lg:col-span-4 lg:block">
      <CurriculumContent
        units={units}
        totalUnits={totalUnits}
        completedUnits={completedUnits}
        activeUnitId={activeUnitId}
        searchTerm={searchTerm}
        onSearchTermChange={onSearchTermChange}
        canReviewFreely={canReviewFreely}
        onSelectUnit={onSelectUnit}
      />
    </aside>
  );
}

export function MobileCurriculumDrawer({
  isOpen = false,
  onClose,
  units = [],
  totalUnits = 0,
  completedUnits = 0,
  activeUnitId,
  searchTerm = "",
  onSearchTermChange,
  canReviewFreely = false,
  onSelectUnit,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/70 backdrop-blur-sm lg:hidden">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[85vh] flex-col space-y-3 rounded-t-3xl border-t border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex items-center justify-between">
          <div className="mx-auto h-1 w-12 rounded-full bg-slate-300 dark:bg-slate-700" />
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-3 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Đóng lộ trình"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <CurriculumContent
          units={units}
          totalUnits={totalUnits}
          completedUnits={completedUnits}
          activeUnitId={activeUnitId}
          searchTerm={searchTerm}
          onSearchTermChange={onSearchTermChange}
          canReviewFreely={canReviewFreely}
          onSelectUnit={(unit) => {
            onSelectUnit?.(unit);
            onClose?.();
          }}
          listMaxHeightClass="max-h-[55vh] pb-2"
        />
      </div>
    </div>
  );
}
