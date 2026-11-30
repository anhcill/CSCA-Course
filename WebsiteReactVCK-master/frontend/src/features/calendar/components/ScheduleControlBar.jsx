import { Calendar as CalendarIcon, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Columns3, List } from "lucide-react";

const getDateRangeLabel = (currentDate, viewMode) => {
  const d = new Date(currentDate);
  if (Number.isNaN(d.getTime())) return "";

  if (viewMode === "day") {
    return d.toLocaleDateString("vi-VN", {
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  if (viewMode === "week") {
    const day = d.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(d);
    monday.setDate(d.getDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    const fmt = (val) => `${String(val.getDate()).padStart(2, "0")}/${String(val.getMonth() + 1).padStart(2, "0")}`;
    return `${fmt(monday)} – ${fmt(sunday)}, ${sunday.getFullYear()}`;
  }

  if (viewMode === "month") {
    return `Tháng ${d.getMonth() + 1}, ${d.getFullYear()}`;
  }

  return `Tháng ${d.getMonth() + 1}, ${d.getFullYear()}`;
};

const VIEW_MODES = [
  { id: "day", label: "Ngày", icon: CalendarIcon },
  { id: "week", label: "Tuần", icon: Columns3 },
  { id: "month", label: "Tháng", icon: CalendarRange },
  { id: "list", label: "Danh sách", icon: List },
];

export default function ScheduleControlBar({
  currentDate,
  onPrev,
  onNext,
  onToday,
  viewMode,
  onViewModeChange,
}) {
  const rangeLabel = getDateRangeLabel(currentDate, viewMode);

  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900 min-w-0 max-w-full">
      {/* Left: Today + Prev/Next + Clear Contextual Range */}
      <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToday}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 text-xs font-bold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:bg-slate-800 dark:hover:text-sky-300"
          >
            <CalendarDays className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
            <span>Hôm nay</span>
          </button>

          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50/80 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={onPrev}
              aria-label="Khoảng thời gian trước"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-blue-600 hover:shadow-2xs dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-sky-400"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Khoảng thời gian sau"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-blue-600 hover:shadow-2xs dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-sky-400"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <h2 className="min-w-0 truncate text-sm font-extrabold capitalize tracking-tight text-slate-900 dark:text-white sm:text-[15px] sm:pl-1">
          {rangeLabel}
        </h2>
      </div>

      {/* Right: Segmented View Switcher */}
      <div className="grid grid-cols-4 sm:flex sm:items-center gap-0.5 rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/80">
        {VIEW_MODES.map((item) => {
          const Icon = item.icon;
          const active = viewMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onViewModeChange(item.id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? "bg-blue-600 text-white shadow-xs dark:bg-sky-600"
                  : "text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-white"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0 hidden xs:inline sm:inline" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
