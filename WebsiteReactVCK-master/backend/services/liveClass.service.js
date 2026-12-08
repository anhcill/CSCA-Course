import { query } from "../db/connect.js";

const DEFAULT_JITSI_HOST = "meet.jit.si";
export const MEETING_OPEN_EARLY_MINUTES = 15;
export const MEETING_CLOSE_LATE_MINUTES = 30;

export const getMeetingAccessWindow = (startTime, endTime, now = Date.now()) => {
  const start = new Date(startTime).getTime();
  const end = new Date(endTime).getTime();
  const current = now instanceof Date ? now.getTime() : Number(now);
  const opensAt = start - MEETING_OPEN_EARLY_MINUTES * 60 * 1000;
  const closesAt = end + MEETING_CLOSE_LATE_MINUTES * 60 * 1000;
  return {
    opensAt,
    closesAt,
    isOpen: Number.isFinite(start) && Number.isFinite(end) && current >= opensAt && current <= closesAt,
    isTooEarly: Number.isFinite(start) && current < opensAt,
    isClosed: Number.isFinite(end) && current > closesAt,
  };
};

const normalizeMeetingHost = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const candidate = value.trim().toLowerCase();
  try {
    const parsed = new URL(candidate.includes("://") ? candidate : `https://${candidate}`);
    return parsed.hostname || null;
  } catch {
    return null;
  }
};

const getJitsiHosts = () => {
  const configuredHosts = [process.env.JITSI_HOST, process.env.JITSI_ALLOWED_HOSTS]
    .filter(Boolean)
    .flatMap((value) => value.split(","))
    .map(normalizeMeetingHost)
    .filter(Boolean);
  return new Set([DEFAULT_JITSI_HOST, ...configuredHosts]);
};

const isExactOrSubdomain = (hostname, domain) => hostname === domain || hostname.endsWith(`.${domain}`);

const isZoomHost = (hostname) => isExactOrSubdomain(hostname, "zoom.us");
const isJitsiHost = (hostname) => getJitsiHosts().has(hostname);
const isGoogleCalendarHost = (hostname) => hostname === "calendar.app.google" || hostname === "calendar.google.com";
const isTeamsHost = (hostname) => hostname === "teams.microsoft.com" || hostname === "teams.live.com";
const isVoovHost = (hostname) => hostname === "meeting.tencent.com" || isExactOrSubdomain(hostname, "voovmeeting.com");
const isWebexHost = (hostname) => isExactOrSubdomain(hostname, "webex.com");
const isClassInHost = (hostname) => isExactOrSubdomain(hostname, "classin.com") || isExactOrSubdomain(hostname, "eeo.cn");

const PROVIDER_DETECTORS = [
  ["Google Meet", (hostname) => hostname === "meet.google.com"],
  ["Google Calendar", isGoogleCalendarHost],
  ["Zoom", isZoomHost],
  ["Microsoft Teams", isTeamsHost],
  ["VooV Meeting", isVoovHost],
  ["Webex", isWebexHost],
  ["ClassIn", isClassInHost],
  ["Jitsi", isJitsiHost],
];

export const getMeetingProvider = (meetingUrl) => {
  if (!meetingUrl) return null;
  let hostname;
  try {
    hostname = new URL(meetingUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  const match = PROVIDER_DETECTORS.find(([, check]) => check(hostname));
  return match ? match[0] : null;
};

export const validateMeetingUrl = (meetingUrl) => {
  if (meetingUrl === undefined || meetingUrl === null || meetingUrl === "") return null;
  if (typeof meetingUrl !== "string" || meetingUrl.length > 1000) return "meetUrl không hợp lệ";

  try {
    const parsed = new URL(meetingUrl);
    if (parsed.protocol !== "https:" || !getMeetingProvider(meetingUrl)) {
      return "meetUrl phải là đường dẫn HTTPS của Google Meet, Google Calendar, Zoom hoặc Jitsi (hoặc Teams, VooV, Webex, ClassIn)";
    }
  } catch {
    return "meetUrl không hợp lệ";
  }

  return null;
};

const formatSessionNotification = (session, mode) => {
  const start = new Date(session.start_time).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "short",
    timeStyle: "short",
  });

  if (mode === "link-changed") {
    return {
      title: "Link phòng học đã được cập nhật",
      message: `Buổi học “${session.title}” lúc ${start} đã có link phòng học mới.`,
      dedupeKey: `live-session:${session.id}:link:${new Date(session.updated_at).getTime()}`,
    };
  }

  if (mode === "rescheduled") {
    return {
      title: "Lịch buổi học đã thay đổi",
      message: `Buổi học “${session.title}” đã được chuyển sang ${start}.${session.change_reason ? ` Lý do: ${session.change_reason}` : ""}`,
      dedupeKey: `live-session:${session.id}:schedule:${new Date(session.updated_at).getTime()}`,
    };
  }

  if (mode === "cancelled") {
    return {
      title: "Buổi học đã được hủy",
      message: `Buổi học “${session.title}” lúc ${start} đã được hủy.${session.cancel_reason ? ` Lý do: ${session.cancel_reason}` : ""}`,
      dedupeKey: `live-session:${session.id}:cancelled:${new Date(session.updated_at).getTime()}`,
    };
  }

  return {
    title: "Buổi học Live sắp bắt đầu",
    message: `Buổi học “${session.title}” sẽ bắt đầu lúc ${start}.`,
    dedupeKey: `live-session:${session.id}:upcoming`,
  };
};

export const notifyClassStudents = async (session, mode = "upcoming") => {
  const notification = formatSessionNotification(session, mode);
  await query(
    `INSERT INTO notifications (user_id, title, message, type, link_url, dedupe_key)
     SELECT ce.user_id, $2, $3, 'live_class', $4, $5
     FROM class_enrollments ce
     JOIN live_classes lc ON lc.id = ce.live_class_id
     LEFT JOIN courses c ON c.id = lc.course_id
     WHERE ce.live_class_id = $1 AND ce.status = 'active'
       AND ce.learning_mode = 'live'
       AND (
         COALESCE(c.is_management_managed, FALSE) = FALSE
         OR EXISTS (
           SELECT 1 FROM lms_access_grants g
           WHERE g.user_id = ce.user_id AND g.course_id = lc.course_id
             AND g.access_status = 'active' AND g.valid_from <= NOW()
             AND (g.valid_until IS NULL OR g.valid_until > NOW())
         )
       )
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
    [session.live_class_id, notification.title, notification.message, "/lms/live-schedule", notification.dedupeKey],
  );
};

export const notifyUpcomingSessions = async (sessions) => {
  for (const session of sessions) {
    await notifyClassStudents(session, "upcoming");
  }
};

export const isSupportedMeetingHost = (meetingUrl) => {
  if (!meetingUrl) return false;
  try {
    const parsed = new URL(meetingUrl);
    return parsed.protocol === "https:" && Boolean(getMeetingProvider(meetingUrl));
  } catch {
    return false;
  }
};
