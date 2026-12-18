import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  BookOpen,
  Calculator,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FolderOpen,
  Languages,
  Flag,
  StickyNote,
} from "lucide-react";

export default function VideoWorkspaceTabs({
  activeTab,
  onSelectTab,
  hasTheory = false,
  filesCount = 0,
  exercisesCount = 0,
  hasPendingQuiz = false,
  vocabularyCount = 0,
  formulasCount = 0,
  notesCount = 0,
}) {
  const navRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const tabs = [
    {
      id: "theory",
      label: "Lý thuyết & Slide",
      icon: BookOpen,
      count: null,
      isEmpty: !hasTheory,
    },
    {
      id: "files",
      label: "Tài liệu",
      icon: FolderOpen,
      count: filesCount,
      isEmpty: filesCount === 0,
    },
    {
      id: "exercises",
      label: "Bài tập & Quiz",
      icon: FileCheck2,
      count: exercisesCount,
      isEmpty: exercisesCount === 0,
      hasAlertDot: hasPendingQuiz,
    },
    {
      id: "vocabulary",
      label: "Từ vựng",
      icon: Languages,
      count: vocabularyCount,
      isEmpty: vocabularyCount === 0,
    },
    {
      id: "formulas",
      label: "Công thức",
      icon: Calculator,
      count: formulasCount,
      isEmpty: formulasCount === 0,
    },
    {
      id: "notes",
      label: "Ghi chú",
      icon: StickyNote,
      count: notesCount,
      isEmpty: false,
    },
    { id: "reports", label: "Báo lỗi", icon: Flag, isEmpty: false },
  ];

  const updateScrollIndicators = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollIndicators();
    const el = navRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(updateScrollIndicators);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateScrollIndicators, filesCount, exercisesCount, vocabularyCount, formulasCount, notesCount]);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const activeBtn = el.querySelector('[aria-selected="true"]');
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
    }
  }, [activeTab]);

  const scrollTabs = (direction) => {
    const el = navRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 200, behavior: "smooth" });
  };

  return (
    <div className="relative border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollTabs(-1)}
          aria-label="Cuộn sang trái"
          className="absolute inset-y-0 left-0 z-10 flex items-center bg-gradient-to-r from-white via-white/95 to-transparent pl-1.5 pr-3 text-slate-500 transition hover:text-blue-700 dark:from-slate-900 dark:via-slate-900/95 dark:text-slate-400 dark:hover:text-blue-300"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <ChevronLeft className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      <nav
        ref={navRef}
        onScroll={updateScrollIndicators}
        className="thin-scrollbar-x flex items-center gap-1 overflow-x-auto px-2 pb-1 sm:gap-1.5 sm:px-4"
        aria-label="Nội dung bài học"
        role="tablist"
      >
        {tabs.map(({ id, label, icon: Icon, count, isEmpty, hasAlertDot }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectTab(id)}
              className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-2.5 text-xs transition sm:px-3 ${
                isActive
                  ? "font-bold text-blue-700 dark:text-blue-300"
                  : "font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              } ${!isActive && isEmpty ? "opacity-60 hover:opacity-90" : ""}`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
              {typeof count === "number" && count > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${
                    isActive
                      ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  {count}
                </span>
              )}
              {hasAlertDot && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                  title="Có bài trắc nghiệm chưa hoàn thành"
                />
              )}
              {isActive && (
                <motion.span
                  layoutId="video-workspace-active-tab"
                  transition={{ type: "spring", stiffness: 450, damping: 36 }}
                  className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-blue-700 dark:bg-blue-400"
                />
              )}
            </button>
          );
        })}
      </nav>

      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollTabs(1)}
          aria-label="Cuộn sang phải"
          className="absolute inset-y-0 right-0 z-10 flex items-center bg-gradient-to-l from-white via-white/95 to-transparent pl-3 pr-1.5 text-slate-500 transition hover:text-blue-700 dark:from-slate-900 dark:via-slate-900/95 dark:text-slate-400 dark:hover:text-blue-300"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}
    </div>
  );
}
