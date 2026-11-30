import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { CalendarDays, ClipboardList, Clock, FileQuestion, Layers, Play, Video } from "lucide-react";
import { isSessionRescheduled } from "../sessionScheduleChange.js";
import {
  formatCompactTime,
  formatCompactTimeRange,
  getSessionPalette,
  layoutDayEvents,
} from "../utils/calendarEventLayout.js";

const DAY_ROW_HEIGHT = 76;

export default function CalendarDayView({
  currentDate,
  events = [],
  onSelectEvent,
  onJoinSession,
  isTeacher = false,
}) {
  const [nowTick, setNowTick] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  const targetDate = useMemo(() => new Date(currentDate), [currentDate]);
  const dateStr = targetDate.toDateString();
  const isToday = dateStr === nowTick.toDateString();
  const nowHoursFloat = nowTick.getHours() + nowTick.getMinutes() / 60;

  const { daySessions, dayDeadlines } = useMemo(() => {
    const sessions = [];
    const deadlines = [];
    for (const ev of events) {
      if (new Date(ev.start_time || ev.due_date).toDateString() !== dateStr) continue;
      if (ev.eventType && ev.eventType !== "SESSION") deadlines.push(ev);
      else sessions.push(ev);
    }
    sessions.sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
    deadlines.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
    return { daySessions: sessions, dayDeadlines: deadlines };
  }, [events, dateStr]);

  // Auto-fit timeline window around the day's sessions (default 14h - 23h)
  const { hours, minHour, maxHour } = useMemo(() => {
    let startH = 14;
    let endH = 23;
    if (daySessions.length > 0) {
      let earliest = 23;
      let latest = 8;
      for (const s of daySessions) {
        const start = new Date(s.start_time);
        const end = s.end_time ? new Date(s.end_time) : new Date(start.getTime() + 90 * 60 * 1000);
        earliest = Math.min(earliest, start.getHours());
        latest = Math.max(latest, end.getHours() + (end.getMinutes() > 0 ? 1 : 0));
      }
      startH = Math.max(6, Math.min(earliest - 1, 17));
      endH = Math.min(23, Math.max(latest, 21));
    }
    const list = [];
    for (let h = startH; h <= endH; h += 1) list.push(h);
    return { hours: list, minHour: startH, maxHour: startH + list.length };
  }, [daySessions]);

  // Full-width day view supports up to 4 concurrent lanes side-by-side effortlessly
  const dayLayout = useMemo(
    () =>
      layoutDayEvents(daySessions, {
        minHour,
        maxHour,
        rowHeight: DAY_ROW_HEIGHT,
        minCardHeight: 54,
        maxVisibleLanes: 6,
      }),
    [daySessions, minHour, maxHour],
  );

  const showNowLine = isToday && nowHoursFloat >= minHour && nowHoursFloat <= maxHour;
  const nowTopPx = (nowHoursFloat - minHour) * DAY_ROW_HEIGHT;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/70">
        <div>
          <h3 className="text-sm sm:text-base font-black capitalize text-slate-900 dark:text-white">
            {targetDate.toLocaleDateString("vi-VN", {
              weekday: "long",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {daySessions.length} buổi học · {dayDeadlines.length} hạn nộp
          </p>
        </div>

        {dayLayout.hasConflicts && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
            <Layers className="h-3.5 w-3.5" />
            <span>Có lịch trùng giờ — đang tách cột song song</span>
          </span>
        )}
      </div>

      {/* Deadlines bar if any */}
      {dayDeadlines.length > 0 && (
        <div className="border-b border-amber-200/70 bg-amber-50/35 px-4 py-2.5 dark:border-amber-900/40 dark:bg-amber-950/20">
          <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Hạn nộp trong ngày ({dayDeadlines.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {dayDeadlines.map((dl) => {
              const isQuiz = dl.eventType === "QUIZ_DUE";
              return (
                <button
                  key={`${dl.eventType}-${dl.id}`}
                  type="button"
                  onClick={() => onSelectEvent(dl)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    isQuiz
                      ? "border-purple-200 bg-purple-50 text-purple-900 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-200"
                      : "border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-sky-200"
                  }`}
                >
                  {isQuiz ? <FileQuestion className="h-3.5 w-3.5" /> : <ClipboardList className="h-3.5 w-3.5" />}
                  <span>{dl.title}</span>
                  <span className="tabular-nums opacity-75">· {formatCompactTime(dl.due_date)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Body */}
      {daySessions.length === 0 ? (
        <div className="py-12 px-4 text-center">
          <CalendarDays className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-sm font-bold text-slate-700 dark:text-slate-300">
            Không có buổi học nào trong ngày này
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Bạn có thể chuyển sang ngày khác hoặc xem chế độ Tuần để nắm lịch tổng thể.
          </p>
        </div>
      ) : (
        <div className="relative grid grid-cols-[62px_minmax(0,1fr)]">
          {/* Hour Gutter */}
          <div className="relative divide-y divide-slate-100 bg-slate-50/50 dark:divide-slate-800/80 dark:bg-slate-950/40">
            {hours.map((hour) => (
              <div
                key={`day-h-${hour}`}
                style={{ height: `${DAY_ROW_HEIGHT}px` }}
                className="flex items-start justify-end pr-2.5 pt-2 text-[11px] font-bold tabular-nums text-slate-400 dark:text-slate-500"
              >
                {hour < 10 ? `0${hour}:00` : `${hour}:00`}
              </div>
            ))}

            {showNowLine && (
              <div
                style={{ top: `${nowTopPx}px` }}
                className="pointer-events-none absolute right-1.5 z-30 -translate-y-1/2 rounded bg-rose-500 px-1 py-[1px] text-[10px] font-black tabular-nums text-white"
              >
                {formatCompactTime(nowTick)}
              </div>
            )}
          </div>

          {/* Full-width Timeline Column */}
          <div
            className={`relative border-l border-slate-200/80 dark:border-slate-800 ${
              isToday ? "bg-blue-50/10 dark:bg-sky-950/10" : ""
            }`}
            style={{ height: `${hours.length * DAY_ROW_HEIGHT}px` }}
          >
            {hours.map((_, idx) => (
              <div
                key={`day-line-${idx}`}
                style={{ height: `${DAY_ROW_HEIGHT}px` }}
                className="relative border-b border-slate-100 dark:border-slate-800/80"
              >
                <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100/80 dark:border-slate-800/35" />
              </div>
            ))}

            {showNowLine && (
              <div
                style={{ top: `${nowTopPx}px` }}
                className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
              >
                <span className="-ml-1 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                <div className="h-[1.5px] flex-1 bg-rose-500/85" />
              </div>
            )}

            {dayLayout.cards.map((card) => {
              const { event, topPx, heightPx, leftPct, widthPct } = card;
              const palette = getSessionPalette(event);
              const isLive = event.uiState === "live";
              const isJoinable = isLive || event.uiState === "open";
              const isRescheduled = isSessionRescheduled(event);
              const scopeLabel = event.class_title || event.room || event.course_title;

              return (
                <div
                  key={`day-card-${event.id}`}
                  onClick={() => onSelectEvent(event)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectEvent(event);
                    }
                  }}
                  style={{
                    top: `${topPx}px`,
                    height: `${heightPx}px`,
                    left: `calc(${leftPct}% + 4px)`,
                    width: `calc(${widthPct}% - 8px)`,
                  }}
                  className={`group absolute z-10 flex cursor-pointer flex-col justify-between overflow-hidden rounded-xl border p-3 pl-4 transition hover:z-30 hover:shadow-md ${palette.surface} ${palette.border}`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-0 left-0 w-1 ${isLive ? "bg-rose-500" : palette.accentBar}`}
                  />

                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-extrabold tabular-nums ${isLive ? "text-rose-600 dark:text-rose-300" : palette.time}`}>
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          {formatCompactTimeRange(event)}
                        </span>
                        {isLive && (
                          <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                            LIVE
                          </span>
                        )}
                        {isRescheduled && (
                          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-white">
                            Đổi lịch
                          </span>
                        )}
                      </div>

                      <h4 className={`mt-1 line-clamp-2 text-sm font-extrabold leading-snug ${palette.title}`}>
                        {event.title}
                      </h4>
                    </div>

                    {isJoinable && onJoinSession && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onJoinSession(event);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-blue-700"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>{isTeacher ? "Vào dạy" : "Vào lớp"}</span>
                      </button>
                    )}
                  </div>

                  {heightPx >= 86 && (
                    <div className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs ${palette.meta}`}>
                      {scopeLabel && (
                        <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                          <Video className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{scopeLabel}</span>
                        </span>
                      )}
                      {event.instructor_name && (
                        <span className="truncate">GV: {event.instructor_name}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

CalendarDayView.propTypes = {
  currentDate: PropTypes.oneOfType([PropTypes.instanceOf(Date), PropTypes.string, PropTypes.number]).isRequired,
  events: PropTypes.arrayOf(PropTypes.object),
  onSelectEvent: PropTypes.func.isRequired,
  onJoinSession: PropTypes.func.isRequired,
  isTeacher: PropTypes.bool,
};
