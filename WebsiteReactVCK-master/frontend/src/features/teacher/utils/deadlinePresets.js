import { toVietnamDateTimeInput } from "../../quizzes/utils/quizDateTime.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

const vnDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: VN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function vnEndOfDayIso(offsetDays, now = new Date()) {
  const target = new Date(now.getTime() + offsetDays * DAY_MS);
  const ymd = vnDateFormatter.format(target);
  return `${ymd}T23:59:00+07:00`;
}

function daysUntilSundayVn(now = new Date()) {
  const weekdayFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: VN_TIME_ZONE,
    weekday: "short",
  });
  const shortDay = weekdayFormatter.format(now);
  const map = { Mon: 6, Tue: 5, Wed: 4, Thu: 3, Fri: 2, Sat: 1, Sun: 0 };
  const diff = map[shortDay] ?? 0;
  return diff === 0 ? 7 : diff;
}

/**
 * Picks the nearest upcoming or currently active non-cancelled session.
 * Falls back to the latest session if every session is already in the past.
 */
export function pickPreferredSessionId(sessions = [], now = new Date()) {
  const valid = (Array.isArray(sessions) ? sessions : []).filter(
    (s) => s && s.id && s.status !== "cancelled",
  );
  if (valid.length === 0) return "";

  const nowMs = now.getTime();
  const sortedAsc = [...valid].sort((a, b) => {
    const aMs = a.startTime ? new Date(a.startTime).getTime() : Number.MAX_SAFE_INTEGER;
    const bMs = b.startTime ? new Date(b.startTime).getTime() : Number.MAX_SAFE_INTEGER;
    return aMs - bMs;
  });

  const upcoming = sortedAsc.find((s) => {
    const compareTime = s.endTime || s.startTime;
    if (!compareTime) return false;
    const ms = new Date(compareTime).getTime();
    return Number.isFinite(ms) && ms >= nowMs;
  });

  return String((upcoming || sortedAsc[sortedAsc.length - 1]).id);
}

/**
 * Formats a class session cleanly for select dropdowns.
 */
export function formatClassSessionOption(session) {
  if (!session) return "Buổi học";
  const start = session.startTime ? new Date(session.startTime) : null;
  const validStart = start && !Number.isNaN(start.getTime());
  if (!validStart) return session.title || "Buổi học";
  const datePart = start.toLocaleDateString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
  const timePart = start.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${datePart} · ${timePart} — ${session.title || "Buổi học"}`;
}

/**
 * Quick Vietnam-timezone `datetime-local` values for Quiz & BTVN deadlines.
 */
export function buildDeadlinePresets(session = null, now = new Date()) {
  const presets = [
    { id: "tonight", label: "Tối nay 23:59", value: toVietnamDateTimeInput(vnEndOfDayIso(0, now)) },
    { id: "tomorrow", label: "Ngày mai 23:59", value: toVietnamDateTimeInput(vnEndOfDayIso(1, now)) },
    { id: "plus3", label: "+3 ngày", value: toVietnamDateTimeInput(vnEndOfDayIso(3, now)) },
    { id: "sunday", label: "Cuối tuần CN", value: toVietnamDateTimeInput(vnEndOfDayIso(daysUntilSundayVn(now), now)) },
  ];

  if (session?.startTime) {
    const sessionStart = new Date(session.startTime);
    if (!Number.isNaN(sessionStart.getTime()) && sessionStart.getTime() > now.getTime() + 15 * 60 * 1000) {
      presets.unshift({
        id: "before_session",
        label: "Trước giờ học",
        value: toVietnamDateTimeInput(sessionStart.toISOString()),
      });
    }
  }

  return presets.filter((p) => Boolean(p.value));
}
