import {
  BookOpen,
  Calculator,
  FileCheck2,
  FolderOpen,
  Languages,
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
  ];

  return (
    <div className="border-b border-slate-200/80 bg-white px-2 dark:border-slate-800 dark:bg-slate-900 sm:px-4">
      <nav
        className="flex items-center gap-1 overflow-x-auto no-scrollbar sm:gap-2"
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
              className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-xs transition sm:px-3.5 ${
                isActive
                  ? "border-blue-700 font-bold text-blue-700 dark:border-blue-400 dark:text-blue-300"
                  : "border-transparent font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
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
            </button>
          );
        })}
      </nav>
    </div>
  );
}
