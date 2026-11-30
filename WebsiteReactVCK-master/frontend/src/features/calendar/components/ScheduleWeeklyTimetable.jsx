import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  ChevronRight,
  Clock,
  Layers,
  Moon,
  Play,
  Sun,
  Sunset,
  X,
} from "lucide-react";
import {
  formatCompactTime,
  formatCompactTimeRange,
  getSessionPalette,
  layoutDayEvents,
} from "../utils/calendarEventLayout.js";
import { isSessionRescheduled } from "../sessionScheduleChange.js";

const TIME_RANGES = {
  evening_only: {
    label: "Buổi tối (17h – 23h)",
    shortLabel: "Tối",
    hours: [17, 18, 19, 20, 21, 22, 23],
    startHour: 17,
    icon: Moon,
  },
  afternoon_evening: {
    label: "Chiều & Tối (14h – 23h)",
    shortLabel: "Chiều & Tối",
    hours: [14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
    startHour: 14,
    icon: Sunset,
  },
  all_day: {
    label: "Cả ngày (08h – 23h)",
    shortLabel: "Cả ngày",
    hours: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
    startHour: 8,
    icon: Sun,
  },
};

const ROW_HEIGHT = 68; // desktop px per hour (spacious, clean 2-hour cards)
const MOBILE_ROW_HEIGHT = 60; // mobile px per hour
const WEEKDAY_NAMES = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
const WEEKDAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const TIME_RANGE_STORAGE_KEY = "csca_calendar_time_range";
const MOBILE_SPAN_STORAGE_KEY = "csca_calendar_mobile_span";
const DEFAULT_TIME_RANGE = "afternoon_evening";

const getInitialTimeRange = () => {
  if (typeof window === "undefined") return DEFAULT_TIME_RANGE;
  try {
    const savedRange = window.localStorage.getItem(TIME_RANGE_STORAGE_KEY);
    return savedRange && TIME_RANGES[savedRange] ? savedRange : DEFAULT_TIME_RANGE;
  } catch {
    return DEFAULT_TIME_RANGE;
  }
};

const getInitialMobileSpan = () => {
  if (typeof window === "undefined") return 1;
  try {
    const saved = Number(window.localStorage.getItem(MOBILE_SPAN_STORAGE_KEY));
    return saved === 3 ? 3 : 1;
  } catch {
    return 1;
  }
};

const getWeekDates = (date) => {
  const d = new Date(date);
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMonday);
  monday.setHours(0, 0, 0, 0);

  return Array.from({ length: 7 }, (_, i) => {
    const dayDate = new Date(monday);
    dayDate.setDate(monday.getDate() + i);
    return dayDate;
  });
};

const getLineClampClass = (heightPx, isCompact) => {
  if (heightPx < 58) return "line-clamp-1";
  if (heightPx < 96) return "line-clamp-2";
  return isCompact ? "line-clamp-3" : "line-clamp-3";
};

function TimetableEventCard({
  card,
  isNarrow = false,
  onSelectEvent,
}) {
  const { event, topPx, heightPx, leftPct, widthPct, visibleCols, isOverlap } = card;
  const palette = getSessionPalette(event);
  const isCompact = isNarrow || visibleCols >= 2;
  const isLive = event.uiState === "live";
  const isCompleted = event.uiState === "completed";
  const isRescheduled = isSessionRescheduled(event);

  const timeRange = formatCompactTimeRange(event, { tight: isCompact });
  const scopeLabel = event.class_title || event.room || event.course_title || "";
  const showMeta = heightPx >= 78 && Boolean(scopeLabel);
  const clampClass = getLineClampClass(showMeta ? heightPx - 20 : heightPx, isCompact);

  const fullTooltip = [
    timeRange,
    event.title,
    scopeLabel ? `Lớp: ${scopeLabel}` : "",
    event.instructor_name ? `GV: ${event.instructor_name}` : "",
  ].filter(Boolean).join(" · ");

  // Horizontal spacing keeps a crisp 3px gutter between adjacent lanes with zero overlap
  const leftExpr = `calc(${leftPct}% + 2px)`;
  const widthExpr = `calc(${widthPct}% - 4px)`;

  return (
    <button
      type="button"
      onClick={() => onSelectEvent?.(event)}
      title={fullTooltip}
      style={{
        top: `${topPx}px`,
        height: `${heightPx}px`,
        left: leftExpr,
        width: widthExpr,
      }}
      className={`group absolute z-10 flex flex-col justify-between overflow-hidden rounded-lg border text-left transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-blue-500/60 hover:z-30 hover:shadow-md ${
        isLive ? "ring-1 ring-rose-500/60 dark:ring-rose-400/60" : ""
      } ${isCompleted ? "opacity-75 hover:opacity-100" : ""} ${palette.surface} ${palette.border}`}
    >
      {/* Crisp left color accent bar */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 w-[3px] ${
          isLive ? "bg-rose-500" : palette.accentBar
        }`}
      />

      <div className={`flex h-full w-full flex-col justify-between overflow-hidden ${isCompact ? "py-1 pl-2 pr-1.5" : "py-1.5 pl-2.5 pr-2"}`}>
        <div className="min-w-0">
          {/* Top row: Single-line tabular time + subtle live/rescheduled dot */}
          <div className="flex items-center justify-between gap-1">
            <span
              className={`whitespace-nowrap tabular-nums font-bold tracking-tight leading-none ${
                isCompact ? "text-[10px]" : "text-[11px]"
              } ${isLive ? "text-rose-600 dark:text-rose-300" : palette.time}`}
            >
              {timeRange}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {isLive && (
                <span className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-1 py-[1px] text-[8px] font-black uppercase tracking-wider text-white">
                  <span className="h-1 w-1 rounded-full bg-white animate-pulse" />
                  {!isCompact && "LIVE"}
                </span>
              )}
              {!isLive && isRescheduled && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                  title="Buổi học đã đổi lịch"
                />
              )}
            </span>
          </div>

          {/* Title: clean word wrapping (never mid-word letter split), exact line-clamp */}
          <h4
            className={`mt-1 break-normal font-bold leading-[1.28] ${clampClass} ${
              isCompact ? "text-[11px]" : "text-[12px]"
            } ${palette.title}`}
          >
            {event.title}
          </h4>
        </div>

        {/* Bottom metadata row (only when vertical height allows clean breathing room) */}
        {showMeta && (
          <div className={`mt-1 flex items-center gap-1.5 min-w-0 ${palette.meta}`}>
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${palette.dot}`} />
            <span className="truncate text-[10px] font-semibold leading-none">
              {scopeLabel}
            </span>
          </div>
        )}
      </div>

      {/* Subtle corner indicator when this card is part of a multi-event overlap */}
      {isOverlap && !isLive && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-1 bottom-1 h-1 w-1 rounded-full bg-amber-500/70 opacity-0 transition group-hover:opacity-100"
        />
      )}
    </button>
  );
}

function OverflowClusterBadge({ badge, onOpenCluster }) {
  const leftExpr = `calc(${badge.leftPct}% + 2px)`;
  const widthExpr = `calc(${badge.widthPct}% - 4px)`;

  if (badge.isCollapsedSlot) {
    return (
      <button
        type="button"
        onClick={() => onOpenCluster?.(badge)}
        style={{
          top: `${badge.topPx}px`,
          height: `${badge.heightPx}px`,
          left: leftExpr,
          width: widthExpr,
        }}
        className="absolute z-10 flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg border border-amber-400/70 bg-amber-50/95 px-1.5 py-1 text-center shadow-2xs transition hover:z-30 hover:border-amber-500 hover:bg-amber-100 dark:border-amber-500/45 dark:bg-amber-950/75 dark:hover:border-amber-400 dark:hover:bg-amber-900/80"
      >
        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-800 dark:text-amber-200 whitespace-nowrap">
          <Layers className="h-3 w-3 shrink-0" />
          {badge.hiddenCount} buổi trùng
        </span>
        <span className="text-[9.5px] font-bold tabular-nums text-amber-700/90 dark:text-amber-300/90 whitespace-nowrap">
          {badge.timeLabel}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenCluster?.(badge)}
      style={{
        top: `${badge.topPx}px`,
        height: `${badge.heightPx}px`,
        left: leftExpr,
        width: widthExpr,
      }}
      className="absolute z-10 flex items-center justify-center gap-1 overflow-hidden rounded-md border border-amber-400/80 bg-amber-100/95 px-1.5 text-[10px] font-extrabold text-amber-900 shadow-2xs transition hover:z-30 hover:bg-amber-200 dark:border-amber-500/50 dark:bg-amber-950/90 dark:text-amber-200 dark:hover:bg-amber-900/95"
      title={`Xem ${badge.clusterEvents.length} buổi học trùng khung giờ này`}
    >
      <Layers className="h-3 w-3 shrink-0" />
      <span className="truncate whitespace-nowrap">+{badge.hiddenCount} trùng giờ</span>
    </button>
  );
}

function ConflictClusterModal({ cluster, onClose, onSelectEvent, onJoinSession, isTeacher }) {
  if (!cluster) return null;

  const { dayDate, events = [] } = cluster;
  const dateLabel = dayDate
    ? dayDate.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })
    : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Danh sách buổi học trùng khung giờ"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 bg-amber-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-amber-950/30">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{events.length} buổi học trùng khung giờ</span>
            </div>
            <h3 className="mt-0.5 text-sm font-black capitalize text-slate-900 dark:text-white">
              {dateLabel}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 transition hover:bg-white/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] space-y-2.5 overflow-y-auto p-4">
          {events.map((ev) => {
            const palette = getSessionPalette(ev);
            const isLive = ev.uiState === "live";
            const isJoinable = isLive || ev.uiState === "open";
            const scopeLabel = ev.class_title || ev.room || ev.course_title;

            return (
              <div
                key={`cluster-ev-${ev.id}`}
                onClick={() => {
                  onClose();
                  onSelectEvent?.(ev);
                }}
                className={`relative cursor-pointer overflow-hidden rounded-xl border p-3 pl-4 transition hover:shadow-sm ${palette.surface} ${palette.border}`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-1 ${isLive ? "bg-rose-500" : palette.accentBar}`}
                />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 text-xs font-extrabold tabular-nums ${isLive ? "text-rose-600 dark:text-rose-300" : palette.time}`}>
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        {formatCompactTimeRange(ev)}
                      </span>
                      {isLive && (
                        <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                          Đang diễn ra
                        </span>
                      )}
                      {isSessionRescheduled(ev) && (
                        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-white">
                          Đổi lịch
                        </span>
                      )}
                    </div>
                    <h4 className={`mt-1 text-sm font-bold leading-snug ${palette.title}`}>
                      {ev.title}
                    </h4>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                      {scopeLabel && (
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <span className={`h-2 w-2 rounded-full ${palette.dot}`} />
                          {scopeLabel}
                        </span>
                      )}
                      {ev.instructor_name && (
                        <span className="text-slate-500 dark:text-slate-400">
                          GV: {ev.instructor_name}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 self-center">
                    {isJoinable && onJoinSession ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClose();
                          onJoinSession(ev);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-blue-700"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>{isTeacher ? "Vào dạy" : "Vào lớp"}</span>
                      </button>
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function ScheduleWeeklyTimetable({
  currentDate,
  onDateChange,
  onSelectDay,
  events = [],
  onSelectEvent,
  onJoinSession,
  isTeacher = false,
}) {
  const [rangeKey, setRangeKey] = useState(getInitialTimeRange);
  const [mobileSpan, setMobileSpan] = useState(getInitialMobileSpan); // 1 | 3
  const [nowTick, setNowTick] = useState(() => new Date());
  const [activeCluster, setActiveCluster] = useState(null);
  const touchStartRef = useRef(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  const selectedRange = TIME_RANGES[rangeKey] || TIME_RANGES[DEFAULT_TIME_RANGE];
  const hours = selectedRange.hours;
  const minHour = selectedRange.startHour;
  const maxHour = minHour + hours.length;

  const handleRangeChange = (nextRange) => {
    setRangeKey(nextRange);
    try {
      window.localStorage.setItem(TIME_RANGE_STORAGE_KEY, nextRange);
    } catch {
      // Ignore storage errors
    }
  };

  const handleMobileSpanChange = (span) => {
    setMobileSpan(span);
    try {
      window.localStorage.setItem(MOBILE_SPAN_STORAGE_KEY, String(span));
    } catch {
      // Ignore storage errors
    }
  };

  const weekDays = useMemo(() => getWeekDates(currentDate), [currentDate]);
  const selectedDayStr = new Date(currentDate).toDateString();
  const todayStr = nowTick.toDateString();
  const nowHoursFloat = nowTick.getHours() + nowTick.getMinutes() / 60;
  const nowTimeText = formatCompactTime(nowTick);

  // Events in current week
  const displayEvents = useMemo(() => {
    const weekStart = weekDays[0].getTime();
    const weekEnd = weekDays[6].getTime() + 24 * 60 * 60 * 1000;
    return events.filter((ev) => {
      const time = new Date(ev.start_time || ev.due_date).getTime();
      return time >= weekStart && time < weekEnd;
    });
  }, [weekDays, events]);

  // Index events by day string for fast O(1) lookup
  const eventsByDay = useMemo(() => {
    const map = new Map();
    for (const ev of displayEvents) {
      const key = new Date(ev.start_time || ev.due_date).toDateString();
      if (!map.has(key)) map.set(key, { sessions: [], deadlines: [] });
      if (ev.eventType && ev.eventType !== "SESSION") {
        map.get(key).deadlines.push(ev);
      } else {
        map.get(key).sessions.push(ev);
      }
    }
    for (const bucket of map.values()) {
      bucket.sessions.sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
      bucket.deadlines.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
    }
    return map;
  }, [displayEvents]);

  // Precompute collision-free layouts for all 7 desktop columns
  const desktopLayoutsByDay = useMemo(() => {
    const map = new Map();
    for (const dayDate of weekDays) {
      const key = dayDate.toDateString();
      const sessions = eventsByDay.get(key)?.sessions || [];
      map.set(
        key,
        layoutDayEvents(sessions, {
          minHour,
          maxHour,
          rowHeight: ROW_HEIGHT,
          minCardHeight: 48,
          maxVisibleLanes: 2,
        }),
      );
    }
    return map;
  }, [weekDays, eventsByDay, minHour, maxHour]);

  // Distinct class/subject legend for current week
  const legendItems = useMemo(() => {
    const seen = new Map();
    for (const ev of displayEvents) {
      if (ev.eventType && ev.eventType !== "SESSION") continue;
      const label = ev.class_title || ev.course_title;
      if (!label) continue;
      if (!seen.has(label)) {
        seen.set(label, { label, palette: getSessionPalette(ev) });
      }
    }
    return [...seen.values()].slice(0, 6);
  }, [displayEvents]);

  const hasAnySessionThisWeek = displayEvents.some((ev) => !ev.eventType || ev.eventType === "SESSION");

  const hiddenOutOfRangeSessionsCount = useMemo(() => {
    return displayEvents.filter((ev) => {
      if (ev.eventType && ev.eventType !== "SESSION") return false;
      const start = new Date(ev.start_time || ev.due_date);
      const end = ev.end_time ? new Date(ev.end_time) : new Date(start.getTime() + 90 * 60 * 1000);
      const startHours = start.getHours() + start.getMinutes() / 60;
      const endHours = end.getHours() + end.getMinutes() / 60;
      return endHours <= minHour || startHours >= maxHour;
    }).length;
  }, [displayEvents, minHour, maxHour]);

  // Mobile 1-day or 3-day slice (fits 100% of mobile viewport)
  const mobileVisibleDays = useMemo(() => {
    const selectedIdx = Math.max(
      0,
      weekDays.findIndex((d) => d.toDateString() === selectedDayStr),
    );
    if (mobileSpan === 1) return [weekDays[selectedIdx]];
    const startIdx = Math.min(Math.max(0, selectedIdx), 4);
    return weekDays.slice(startIdx, startIdx + 3);
  }, [weekDays, selectedDayStr, mobileSpan]);

  // Auto-fit hours on mobile so morning classes are never clipped off-screen
  const mobileHours = useMemo(() => {
    let startH = minHour;
    let endH = minHour + hours.length - 1;
    for (const dayDate of mobileVisibleDays) {
      const bucket = eventsByDay.get(dayDate.toDateString());
      if (!bucket) continue;
      for (const ev of bucket.sessions) {
        const s = new Date(ev.start_time);
        const e = ev.end_time ? new Date(ev.end_time) : new Date(s.getTime() + 90 * 60 * 1000);
        startH = Math.min(startH, Math.max(6, s.getHours()));
        endH = Math.max(endH, Math.min(23, e.getHours() + (e.getMinutes() > 0 ? 1 : 0)));
      }
    }
    const list = [];
    for (let h = startH; h <= endH; h += 1) list.push(h);
    return { hours: list, minHour: startH, maxHour: startH + list.length };
  }, [mobileVisibleDays, eventsByDay, minHour, hours.length]);

  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e) => {
    if (!touchStartRef.current || !onDateChange || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    const nextDate = new Date(currentDate);
    nextDate.setDate(nextDate.getDate() + (dx < 0 ? mobileSpan : -mobileSpan));
    onDateChange(nextDate);
  };

  const selectedMobileBucket = eventsByDay.get(selectedDayStr) || { sessions: [], deadlines: [] };
  const otherWeekSessions = useMemo(
    () =>
      displayEvents
        .filter((ev) => (!ev.eventType || ev.eventType === "SESSION") && new Date(ev.start_time).toDateString() !== selectedDayStr)
        .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()),
    [displayEvents, selectedDayStr],
  );

  const showGutterNowLabel =
    weekDays.some((d) => d.toDateString() === todayStr)
    && nowHoursFloat >= minHour
    && nowHoursFloat <= maxHour;
  const desktopNowTopPx = (nowHoursFloat - minHour) * ROW_HEIGHT;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      {/* Top Toolbar: Mobile Span + Time Range + Legend hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 sm:px-4 dark:border-slate-800 dark:bg-slate-950/70">
        {/* Mobile 1-day / 3-day toggle */}
        <div className="flex items-center gap-0.5 rounded-xl border border-slate-200/80 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900 md:hidden">
          <button
            type="button"
            onClick={() => handleMobileSpanChange(1)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
              mobileSpan === 1
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            1 ngày
          </button>
          <button
            type="button"
            onClick={() => handleMobileSpanChange(3)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
              mobileSpan === 3
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            3 ngày
          </button>
        </div>

        {/* Desktop: Quick Subject Color Legend OR Time Range label */}
        <div className="hidden md:flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          {legendItems.length > 1 ? (
            legendItems.map((item) => (
              <span
                key={item.label}
                className="inline-flex max-w-[180px] items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                title={item.label}
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${item.palette.dot}`} />
                <span className="truncate">{item.label}</span>
              </span>
            ))
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
              <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
              <span>Khung giờ hiển thị</span>
            </div>
          )}
        </div>

        {/* Time range pills */}
        <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200/80 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
          {Object.entries(TIME_RANGES).map(([key, config]) => {
            const Icon = config.icon;
            const isActive = rangeKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleRangeChange(key)}
                className={`flex items-center gap-1 rounded-lg px-2 sm:px-2.5 py-1 text-[11px] font-bold transition ${
                  isActive
                    ? "bg-blue-600 text-white shadow-2xs dark:bg-sky-600"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                }`}
                title={config.label}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span>{config.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MOBILE VIEW (< md): 7-Day Strip + Collision-Free 1-Day / 3-Day Grid   */}
      {/* ===================================================================== */}
      <div className="md:hidden">
        {/* 7-Day Week Strip */}
        <div className="grid grid-cols-7 gap-0.5 border-b border-slate-200/80 bg-white px-2 py-2 dark:border-slate-800 dark:bg-slate-900">
          {weekDays.map((dayDate, idx) => {
            const dStr = dayDate.toDateString();
            const isSelected = dStr === selectedDayStr;
            const isToday = dStr === todayStr;
            const bucket = eventsByDay.get(dStr);
            const hasSess = Boolean(bucket?.sessions.length);
            const hasDl = Boolean(bucket?.deadlines.length);

            return (
              <button
                key={dStr}
                type="button"
                onClick={() => onDateChange?.(dayDate)}
                className="flex flex-col items-center gap-1 rounded-xl py-1 transition active:scale-95"
              >
                <span
                  className={`text-[10px] font-bold uppercase ${
                    isSelected
                      ? "text-blue-600 dark:text-sky-400"
                      : isToday
                        ? "text-blue-500 dark:text-sky-400"
                        : "text-slate-400 dark:text-slate-500"
                  }`}
                >
                  {WEEKDAY_SHORT[idx]}
                </span>
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold transition ${
                    isSelected
                      ? "bg-blue-600 text-white shadow-sm shadow-blue-600/30"
                      : isToday
                        ? "bg-blue-50 text-blue-700 ring-1 ring-blue-400 dark:bg-blue-950/60 dark:text-sky-300 dark:ring-sky-500/60"
                        : "text-slate-700 dark:text-slate-200"
                  }`}
                >
                  {dayDate.getDate()}
                </span>
                <span className="flex h-1.5 items-center gap-0.5">
                  {hasSess && (
                    <span className={`h-1.5 w-1.5 rounded-full ${isSelected ? "bg-blue-500 dark:bg-sky-400" : "bg-blue-500/80"}`} />
                  )}
                  {hasDl && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* All-Day / Deadline Chips Row for visible mobile day(s) */}
        {mobileVisibleDays.some((d) => (eventsByDay.get(d.toDateString())?.deadlines.length || 0) > 0) && (
          <div className="border-b border-amber-200/60 bg-amber-50/40 px-3 py-2 dark:border-amber-900/40 dark:bg-amber-950/20">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Hạn nộp:
              </span>
              {mobileVisibleDays.flatMap((d) =>
                (eventsByDay.get(d.toDateString())?.deadlines || []).map((dl) => {
                  const isQuiz = dl.eventType === "QUIZ_DUE";
                  return (
                    <button
                      key={`mob-dl-${dl.eventType}-${dl.id}`}
                      type="button"
                      onClick={() => onSelectEvent?.(dl)}
                      className={`max-w-full truncate rounded-lg border px-2 py-1 text-[11px] font-bold ${
                        isQuiz
                          ? "border-purple-200 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-200"
                          : "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-sky-200"
                      }`}
                    >
                      {isQuiz ? "Quiz: " : "BT: "}
                      {dl.title}
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        )}

        {/* Mobile Timeline Body */}
        <div onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} className="select-none">
          {mobileSpan === 3 && (
            <div className="grid grid-cols-[44px_repeat(3,minmax(0,1fr))] border-b border-slate-200/80 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="py-1.5 text-center text-[10px] font-bold text-slate-400">Giờ</div>
              {mobileVisibleDays.map((dayDate) => {
                const isToday = dayDate.toDateString() === todayStr;
                const isSelected = dayDate.toDateString() === selectedDayStr;
                const wdIdx = (dayDate.getDay() + 6) % 7;
                return (
                  <button
                    key={`m3-hdr-${dayDate.toISOString()}`}
                    type="button"
                    onClick={() => onDateChange?.(dayDate)}
                    className={`border-l border-slate-200/70 py-1.5 text-center dark:border-slate-800 ${
                      isSelected ? "bg-blue-50/70 dark:bg-blue-950/35" : ""
                    }`}
                  >
                    <span className={`block text-[10px] font-bold ${isToday || isSelected ? "text-blue-600 dark:text-sky-400" : "text-slate-500 dark:text-slate-400"}`}>
                      {WEEKDAY_SHORT[wdIdx]} · {dayDate.getDate()}/{dayDate.getMonth() + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {mobileSpan === 1 && selectedMobileBucket.sessions.length === 0 ? (
            <div className="p-4 space-y-3">
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center dark:border-slate-800 dark:bg-slate-950/40">
                <CalendarDays className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p className="mt-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  Không có buổi học vào {WEEKDAY_NAMES[(new Date(currentDate).getDay() + 6) % 7]}, {new Date(currentDate).getDate()}/{new Date(currentDate).getMonth() + 1}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Chạm ngày có chấm xanh phía trên hoặc vuốt ngang để xem ngày khác.
                </p>
              </div>

              {otherWeekSessions.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Lịch trong tuần này ({otherWeekSessions.length})
                  </p>
                  {otherWeekSessions.map((ev) => {
                    const start = new Date(ev.start_time);
                    const wdIdx = (start.getDay() + 6) % 7;
                    const palette = getSessionPalette(ev);
                    return (
                      <button
                        key={`wk-jump-${ev.id}`}
                        type="button"
                        onClick={() => onSelectEvent?.(ev)}
                        className={`relative flex w-full items-center justify-between gap-2.5 overflow-hidden rounded-xl border p-3 pl-4 text-left transition active:scale-[0.99] ${palette.surface} ${palette.border}`}
                      >
                        <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${palette.accentBar}`} />
                        <div className="min-w-0 flex-1">
                          <div className={`text-[11px] font-bold tabular-nums ${palette.time}`}>
                            {WEEKDAY_SHORT[wdIdx]} {start.getDate()}/{start.getMonth() + 1} · {formatCompactTimeRange(ev)}
                          </div>
                          <p className={`mt-0.5 truncate text-xs font-extrabold ${palette.title}`}>
                            {ev.title}
                          </p>
                          {(ev.class_title || ev.room) && (
                            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {ev.class_title || ev.room}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div
              className={`relative grid ${
                mobileSpan === 1
                  ? "grid-cols-[48px_minmax(0,1fr)]"
                  : "grid-cols-[44px_repeat(3,minmax(0,1fr))]"
              }`}
            >
              {/* Left Hour Gutter */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {mobileHours.hours.map((hour) => (
                  <div
                    key={`mh-${hour}`}
                    style={{ height: `${MOBILE_ROW_HEIGHT}px` }}
                    className="flex items-start justify-center pt-1.5 text-[10px] font-bold tabular-nums text-slate-400 dark:text-slate-500"
                  >
                    {hour < 10 ? `0${hour}:00` : `${hour}:00`}
                  </div>
                ))}
              </div>

              {/* Mobile Day Columns */}
              {mobileVisibleDays.map((dayDate) => {
                const dStr = dayDate.toDateString();
                const isToday = dStr === todayStr;
                const dayEvents = eventsByDay.get(dStr)?.sessions || [];
                const totalHeight = mobileHours.hours.length * MOBILE_ROW_HEIGHT;
                const showNowLine =
                  isToday
                  && nowHoursFloat >= mobileHours.minHour
                  && nowHoursFloat <= mobileHours.maxHour;
                const nowTopPx = (nowHoursFloat - mobileHours.minHour) * MOBILE_ROW_HEIGHT;

                const dayLayout = layoutDayEvents(dayEvents, {
                  minHour: mobileHours.minHour,
                  maxHour: mobileHours.maxHour,
                  rowHeight: MOBILE_ROW_HEIGHT,
                  minCardHeight: 46,
                  maxVisibleLanes: mobileSpan === 1 ? 3 : 1,
                });

                return (
                  <div
                    key={`mcol-${dStr}`}
                    style={{ height: `${totalHeight}px` }}
                    className={`relative border-l border-slate-100 dark:border-slate-800/80 ${
                      isToday ? "bg-blue-50/15 dark:bg-sky-950/10" : ""
                    }`}
                  >
                    {mobileHours.hours.map((hour) => (
                      <div
                        key={`ml-${hour}`}
                        style={{ height: `${MOBILE_ROW_HEIGHT}px` }}
                        className="relative border-b border-slate-100/90 dark:border-slate-800/70"
                      >
                        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100/80 dark:border-slate-800/35" />
                      </div>
                    ))}

                    {showNowLine && (
                      <div
                        style={{ top: `${nowTopPx}px` }}
                        className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                      >
                        <span className="-ml-1 h-2 w-2 rounded-full bg-rose-500 shadow-xs" />
                        <div className="h-[1.5px] flex-1 bg-rose-500/85" />
                      </div>
                    )}

                    {dayLayout.cards.map((card) => (
                      <TimetableEventCard
                        key={`mev-${card.event.id}`}
                        card={card}
                        isNarrow={mobileSpan === 3}
                        onSelectEvent={onSelectEvent}
                      />
                    ))}

                    {dayLayout.overflowBadges.map((badge) => (
                      <OverflowClusterBadge
                        key={badge.id}
                        badge={badge}
                        onOpenCluster={(selectedBadge) =>
                          setActiveCluster({ dayDate, events: selectedBadge.clusterEvents })
                        }
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* DESKTOP 7-DAY SCIENTIFIC TIMETABLE (>= md)                            */}
      {/* ===================================================================== */}
      <div className="hidden md:block">
        {hiddenOutOfRangeSessionsCount > 0 && rangeKey !== "all_day" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/70 bg-amber-50/80 px-4 py-2 text-xs dark:border-amber-900/50 dark:bg-amber-950/30">
            <span className="font-semibold text-amber-900 dark:text-amber-200">
              Có <strong>{hiddenOutOfRangeSessionsCount}</strong> buổi học tuần này nằm ngoài khung giờ đang chọn.
            </span>
            <button
              type="button"
              onClick={() => handleRangeChange("all_day")}
              className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
            >
              Mở rộng Cả ngày (08h–23h)
            </button>
          </div>
        )}

        {!hasAnySessionThisWeek && (
          <div className="flex items-center justify-between border-b border-slate-200/70 bg-slate-50/60 px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/90">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Tuần này chưa có buổi học trực tuyến nào được xếp lịch.
            </span>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Dùng mũi tên hoặc lịch tháng để chuyển sang tuần khác.
            </span>
          </div>
        )}

        <div
          className="overflow-x-auto [scrollbar-width:thin]"
          style={{ WebkitOverflowScrolling: "touch", contain: "layout style" }}
        >
          <div className="min-w-[840px]">
            {/* 7-Day Column Header */}
            <div className="grid grid-cols-[58px_repeat(7,minmax(110px,1fr))] border-b border-slate-200/90 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="flex items-center justify-center py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Giờ
              </div>

              {weekDays.map((dayDate, idx) => {
                const dateIsoDay = dayDate.toDateString();
                const isToday = dateIsoDay === todayStr;
                const dayNum = dayDate.getDate();
                const monthNum = dayDate.getMonth() + 1;
                const dayDeadlines = eventsByDay.get(dateIsoDay)?.deadlines || [];
                const dayLayout = desktopLayoutsByDay.get(dateIsoDay);
                const sessionCount = eventsByDay.get(dateIsoDay)?.sessions.length || 0;

                return (
                  <button
                    key={dayDate.toISOString()}
                    type="button"
                    onClick={() => onSelectDay?.(dayDate)}
                    title={`Nhấn để xem chi tiết ngày ${dayNum}/${monthNum}`}
                    className={`group relative flex flex-col items-center justify-center border-l border-slate-200/80 py-2.5 px-1 text-center transition hover:bg-blue-50/40 dark:border-slate-800 dark:hover:bg-slate-900/80 ${
                      isToday ? "bg-blue-50/50 dark:bg-sky-950/30" : ""
                    }`}
                  >
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wide ${
                        isToday ? "text-blue-600 dark:text-sky-400" : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {WEEKDAY_NAMES[idx]}
                    </span>

                    <div className="mt-1 flex items-center gap-1.5">
                      <span
                        className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-1.5 text-xs font-black tabular-nums transition ${
                          isToday
                            ? "bg-blue-600 text-white shadow-xs dark:bg-sky-500"
                            : "text-slate-800 group-hover:bg-slate-200/70 dark:text-slate-100 dark:group-hover:bg-slate-800"
                        }`}
                      >
                        {dayNum}
                      </span>
                      <span className="text-[10.5px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                        /{monthNum < 10 ? `0${monthNum}` : monthNum}
                      </span>
                    </div>

                    {/* Subtle per-day indicator strip */}
                    {(dayLayout?.hasConflicts || dayDeadlines.length > 0 || sessionCount > 0) && (
                      <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
                        {dayLayout?.hasConflicts && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-[1px] text-[9px] font-extrabold text-amber-800 dark:bg-amber-950/80 dark:text-amber-300"
                            title="Ngày này có lịch trùng giờ — nhấn để xem chế độ Ngày"
                          >
                            <Layers className="h-2.5 w-2.5" />
                            Trùng giờ
                          </span>
                        )}
                        {!dayLayout?.hasConflicts && sessionCount > 0 && (
                          <span className="text-[9.5px] font-semibold text-slate-400 dark:text-slate-500">
                            {sessionCount} buổi
                          </span>
                        )}
                        {dayDeadlines.length > 0 && (
                          <span className="rounded-full bg-purple-100 px-1.5 py-[1px] text-[9px] font-bold text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
                            {dayDeadlines.length} hạn nộp
                          </span>
                        )}
                      </div>
                    )}

                    {isToday && (
                      <div className="absolute bottom-0 inset-x-4 h-[2px] rounded-full bg-blue-600 dark:bg-sky-400" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Deadlines Strip Row */}
            {displayEvents.some((ev) => ev.eventType && ev.eventType !== "SESSION") && (
              <div className="grid grid-cols-[58px_repeat(7,minmax(110px,1fr))] border-b border-amber-200/70 bg-amber-50/35 dark:border-amber-900/40 dark:bg-amber-950/15">
                <div className="flex items-center justify-center p-1.5 text-center text-[10px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  Hạn nộp
                </div>
                {weekDays.map((dayDate) => {
                  const dateIsoDay = dayDate.toDateString();
                  const dayDeadlines = eventsByDay.get(dateIsoDay)?.deadlines || [];
                  return (
                    <div
                      key={`deadline-row-${dateIsoDay}`}
                      className="space-y-1 border-l border-slate-200/70 p-1.5 dark:border-slate-800"
                    >
                      {dayDeadlines.map((dl) => {
                        const isQuiz = dl.eventType === "QUIZ_DUE";
                        const scopeLabel = dl.class_title || dl.course_title || "Lớp học";
                        const dueTime = formatCompactTime(dl.due_date);
                        return (
                          <button
                            key={`dl-chip-${dl.eventType}-${dl.id}`}
                            type="button"
                            onClick={() => onSelectEvent?.(dl)}
                            title={`${dl.title} - ${scopeLabel}`}
                            className={`w-full rounded-lg border px-2 py-1 text-left transition ${
                              isQuiz
                                ? "border-purple-200/80 bg-purple-50/90 text-purple-900 hover:bg-purple-100 dark:border-purple-800/70 dark:bg-purple-950/60 dark:text-purple-200"
                                : "border-blue-200/80 bg-blue-50/90 text-blue-900 hover:bg-blue-100 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-200"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[9.5px] font-bold">
                              <span className={isQuiz ? "text-purple-600 dark:text-purple-300" : "text-blue-600 dark:text-sky-300"}>
                                {isQuiz ? "Quiz" : "Bài tập"}
                              </span>
                              <span className="tabular-nums text-slate-500 dark:text-slate-400">{dueTime}</span>
                            </div>
                            <p className="mt-0.5 truncate text-[10.5px] font-bold text-slate-800 dark:text-slate-100">
                              {dl.title}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Desktop Hourly Timetable Grid */}
            <div className="relative grid grid-cols-[58px_repeat(7,minmax(110px,1fr))]">
              {/* Left Hour Gutter */}
              <div className="relative divide-y divide-slate-100 bg-slate-50/40 dark:divide-slate-800/80 dark:bg-slate-950/40">
                {hours.map((hour) => (
                  <div
                    key={hour}
                    style={{ height: `${ROW_HEIGHT}px` }}
                    className="flex items-start justify-end pr-2 pt-1.5 text-[11px] font-bold tabular-nums text-slate-400 dark:text-slate-500"
                  >
                    {hour < 10 ? `0${hour}:00` : `${hour}:00`}
                  </div>
                ))}

                {/* Current time pill aligned with red line */}
                {showGutterNowLabel && (
                  <div
                    style={{ top: `${desktopNowTopPx}px` }}
                    className="pointer-events-none absolute right-1 z-30 -translate-y-1/2 rounded bg-rose-500 px-1 py-[1px] text-[9.5px] font-black tabular-nums text-white shadow-xs"
                  >
                    {nowTimeText}
                  </div>
                )}
              </div>

              {/* 7 Day Columns */}
              {weekDays.map((dayDate, dayIdx) => {
                const dateIsoDay = dayDate.toDateString();
                const isToday = dateIsoDay === todayStr;
                const dayLayout = desktopLayoutsByDay.get(dateIsoDay) || { cards: [], overflowBadges: [] };
                const showNowLine =
                  isToday
                  && nowHoursFloat >= minHour
                  && nowHoursFloat <= maxHour;

                return (
                  <div
                    key={dayIdx}
                    className={`relative border-l border-slate-200/70 dark:border-slate-800 ${
                      isToday ? "bg-blue-50/15 dark:bg-sky-950/10" : ""
                    }`}
                    style={{ height: `${hours.length * ROW_HEIGHT}px` }}
                  >
                    {/* Hourly + subtle half-hour dashed grid lines */}
                    {hours.map((_, hIdx) => (
                      <div
                        key={hIdx}
                        style={{ height: `${ROW_HEIGHT}px` }}
                        className="relative border-b border-slate-100 dark:border-slate-800/80"
                      >
                        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100/80 dark:border-slate-800/35" />
                      </div>
                    ))}

                    {/* Subtle Current-Time Red Indicator Line */}
                    {showNowLine && (
                      <div
                        style={{ top: `${desktopNowTopPx}px` }}
                        className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                      >
                        <span className="-ml-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                        <div className="h-[1.5px] flex-1 bg-rose-500/85" />
                      </div>
                    )}

                    {/* Collision-free Event Cards */}
                    {dayLayout.cards.map((card) => (
                      <TimetableEventCard
                        key={card.event.id}
                        card={card}
                        onSelectEvent={onSelectEvent}
                      />
                    ))}

                    {/* Non-overlapping +N Conflict Cluster Badges */}
                    {dayLayout.overflowBadges.map((badge) => (
                      <OverflowClusterBadge
                        key={badge.id}
                        badge={badge}
                        onOpenCluster={(selectedBadge) =>
                          setActiveCluster({ dayDate, events: selectedBadge.clusterEvents })
                        }
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Cluster Modal for 3+ concurrent sessions */}
      <ConflictClusterModal
        cluster={activeCluster}
        onClose={() => setActiveCluster(null)}
        onSelectEvent={onSelectEvent}
        onJoinSession={onJoinSession}
        isTeacher={isTeacher}
      />
    </div>
  );
}
