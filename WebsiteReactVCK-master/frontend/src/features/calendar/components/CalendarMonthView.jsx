import { useMemo } from "react";
import PropTypes from "prop-types";
import { ClipboardList } from "lucide-react";
import { formatCompactTime, getSessionPalette } from "../utils/calendarEventLayout.js";

const getMonthMatrix = (date) => {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = d.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const startDay = (firstDay.getDay() + 6) % 7; // Monday as 0
  const daysInMonth = lastDay.getDate();

  const matrix = [];
  let currentWeek = [];

  const prevMonthLastDay = new Date(year, month, 0).getDate();
  for (let i = startDay - 1; i >= 0; i -= 1) {
    currentWeek.push({
      date: new Date(year, month - 1, prevMonthLastDay - i),
      isCurrentMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    currentWeek.push({
      date: new Date(year, month, day),
      isCurrentMonth: true,
    });
    if (currentWeek.length === 7) {
      matrix.push(currentWeek);
      currentWeek = [];
    }
  }

  let nextDay = 1;
  while (currentWeek.length > 0 && currentWeek.length < 7) {
    currentWeek.push({
      date: new Date(year, month + 1, nextDay++),
      isCurrentMonth: false,
    });
  }
  if (currentWeek.length === 7) matrix.push(currentWeek);

  return matrix;
};

const WEEKDAY_HEADERS = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "CN"];

export default function CalendarMonthView({
  currentDate,
  events = [],
  onSelectEvent,
  onSelectDate,
}) {
  const monthMatrix = useMemo(() => getMonthMatrix(currentDate), [currentDate]);
  const todayStr = new Date().toDateString();

  const eventsByDay = useMemo(() => {
    const map = new Map();
    for (const ev of events) {
      const key = new Date(ev.start_time || ev.due_date).toDateString();
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(ev);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) => new Date(a.start_time || a.due_date).getTime() - new Date(b.start_time || b.due_date).getTime(),
      );
    }
    return map;
  }, [events]);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      {/* Weekday Header */}
      <div className="grid grid-cols-7 border-b border-slate-200/80 bg-slate-50/80 py-2.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400">
        {WEEKDAY_HEADERS.map((name) => (
          <div key={name}>{name}</div>
        ))}
      </div>

      {/* Days Grid */}
      <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
        {monthMatrix.map((week, wIdx) => (
          <div key={wIdx} className="grid grid-cols-7 divide-x divide-slate-200/80 dark:divide-slate-800 min-h-[104px] sm:min-h-[118px]">
            {week.map(({ date, isCurrentMonth }) => {
              const dateStr = date.toDateString();
              const isToday = dateStr === todayStr;
              const dayEvents = eventsByDay.get(dateStr) || [];

              return (
                <div
                  key={dateStr}
                  onClick={() => onSelectDate && onSelectDate(date)}
                  className={`min-w-0 cursor-pointer overflow-hidden p-1.5 flex flex-col transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                    !isCurrentMonth ? "bg-slate-50/50 dark:bg-slate-950/45 text-slate-400 dark:text-slate-600" : ""
                  } ${isToday ? "bg-blue-50/35 dark:bg-sky-950/20" : ""}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold tabular-nums ${
                        isToday
                          ? "bg-blue-600 text-white shadow-2xs dark:bg-sky-500"
                          : isCurrentMonth
                            ? "text-slate-800 dark:text-slate-200"
                            : "text-slate-400 dark:text-slate-600"
                      }`}
                    >
                      {date.getDate()}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[10px] font-bold tabular-nums text-slate-400 dark:text-slate-500">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 space-y-1">
                    {dayEvents.slice(0, 3).map((ev) => {
                      const isSession = !ev.eventType || ev.eventType === "SESSION";
                      const palette = isSession ? getSessionPalette(ev) : null;
                      const timeStr = formatCompactTime(ev.start_time || ev.due_date);
                      const scopeLabel = ev.class_title || ev.course_title;

                      return (
                        <button
                          key={`${ev.eventType || "SESSION"}-${ev.id}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectEvent(ev);
                          }}
                          title={`${timeStr} · ${ev.title}${scopeLabel ? ` (${scopeLabel})` : ""}`}
                          className={`flex w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-left text-[10.5px] font-semibold transition ${
                            isSession
                              ? `${palette.pill}`
                              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-200"
                          }`}
                        >
                          {isSession ? (
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${palette.dot}`} />
                          ) : (
                            <ClipboardList className="h-2.5 w-2.5 shrink-0" />
                          )}
                          <span className="hidden sm:inline shrink-0 tabular-nums font-bold opacity-85">
                            {timeStr}
                          </span>
                          <span className="truncate">{ev.title}</span>
                        </button>
                      );
                    })}
                    {dayEvents.length > 3 && (
                      <p className="px-1 text-[10px] font-extrabold text-blue-600 dark:text-sky-400">
                        +{dayEvents.length - 3} buổi khác
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

CalendarMonthView.propTypes = {
  currentDate: PropTypes.oneOfType([PropTypes.instanceOf(Date), PropTypes.string, PropTypes.number]).isRequired,
  events: PropTypes.arrayOf(PropTypes.object),
  onSelectEvent: PropTypes.func.isRequired,
  onSelectDate: PropTypes.func,
};
