import { useState } from "react";
import {
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  History,
  Link2,
  Plus,
  Settings2,
  User,
} from "lucide-react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import {
  formatCompactMeetingUrl,
  getRelativeDayBadge,
} from "./calendarSubjectUtils";

const getStatusMeta = (session, now = new Date()) => {
  const hasReason = Boolean(session.change_reason);
  const hasEndedByClock = session.end_time && new Date(session.end_time).getTime() < now.getTime();
  if (session.status === "cancelled") {
    return {
      label: "Đã hủy",
      dot: "bg-rose-500",
      pill: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/70",
    };
  }
  if (session.status === "live") {
    return {
      label: "Đang học",
      dot: "bg-emerald-500 animate-pulse",
      pill: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70",
    };
  }
  if (session.status === "rescheduled" || hasReason) {
    return {
      label: "Đã dời lịch",
      dot: "bg-amber-500",
      pill: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70",
    };
  }
  if (session.status === "completed" || hasEndedByClock) {
    return {
      label: "Đã xong",
      dot: "bg-slate-400",
      pill: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
    };
  }
  return {
    label: "Đã lên lịch",
    dot: "bg-blue-500",
    pill: "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/50 dark:text-sky-300 dark:ring-blue-800/70",
  };
};

const formatDateTimeParts = (start, end) => {
  if (!start) return { dateStr: "—", timeStr: "—" };
  const s = new Date(start);
  const e = end ? new Date(end) : null;
  const startTime = s.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  });
  const endTime = e
    ? e.toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh",
    })
    : "";
  const dateStr = s.toLocaleDateString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  });
  return { dateStr, timeStr: endTime ? `${startTime} – ${endTime}` : startTime };
};

const getProviderBadgeClass = (provider) => {
  if (provider === "Google Meet" || provider === "Google Calendar") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70";
  }
  if (provider === "Zoom" || provider === "Microsoft Teams" || provider === "VooV Meeting") {
    return "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70";
  }
  return "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
};

export default function AdminCalendarSessionRow({
  session,
  subjectTheme,
  hideClassBadge = false,
  onOpenHistory,
  onReschedule,
  onConfigureMeetingLink,
}) {
  const [copied, setCopied] = useState(false);
  const statusMeta = getStatusMeta(session);
  const { dateStr, timeStr } = formatDateTimeParts(session.start_time, session.end_time);
  const dayBadge = getRelativeDayBadge(session.start_time);
  const teacherText = (Array.isArray(session.teacher_names) && session.teacher_names.length > 0)
    ? session.teacher_names.join(", ")
    : session.teacher_name || "Chưa phân công";
  const hasMeetingUrl = Boolean(session.meeting_url);
  const providerLabel = session.meeting_provider || (hasMeetingUrl ? "Phòng học" : null);
  const isJitsiFallback = session.meeting_provider === "Jitsi";
  const isCancelled = session.status === "cancelled";

  const copyMeetingUrl = async () => {
    if (!session.meeting_url) return;
    try {
      await navigator.clipboard.writeText(session.meeting_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Không thể sao chép link");
    }
  };

  return (
    <tr className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/45 transition-colors">
      {/* Time & Date */}
      <td className="px-4 py-3 align-top whitespace-nowrap">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-black tracking-tight text-slate-900 dark:text-white">
              {timeStr}
            </span>
            {dayBadge && (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                dayBadge === "Hôm nay"
                  ? "bg-emerald-500 text-white"
                  : "bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300"
              }`}>
                {dayBadge}
              </span>
            )}
          </div>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {dateStr}
          </span>
        </div>
      </td>

      {/* Session Title & Class */}
      <td className="px-4 py-3 align-top">
        <div className="min-w-[200px] max-w-[340px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
              {session.title || `Buổi học #${session.id}`}
            </span>
            {session.session_kind === "makeup" && (
              <span className="rounded-md bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                Học bù
              </span>
            )}
            {session.session_kind === "supplemental" && (
              <span className="rounded-md bg-cyan-100 px-1.5 py-0.5 text-[10px] font-bold text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300">
                Bổ sung
              </span>
            )}
          </div>

          {!hideClassBadge && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${subjectTheme.classPill}`}>
                {session.live_class_title}
              </span>
            </div>
          )}

          {session.change_reason && (
            <p
              className="mt-1 truncate text-[11px] italic text-amber-700 dark:text-amber-400"
              title={session.change_reason}
            >
              Lý do: {session.change_reason}
            </p>
          )}
        </div>
      </td>

      {/* Teacher */}
      <td className="px-4 py-3 align-top whitespace-nowrap">
        <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
          <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="font-semibold">{teacherText}</span>
        </div>
      </td>

      {/* Direct Meeting Link Control */}
      <td className="px-4 py-3 align-top">
        {hasMeetingUrl ? (
          <div className="flex flex-wrap items-center gap-1.5 min-w-[230px]">
            <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold ${getProviderBadgeClass(providerLabel)}`}>
              {providerLabel}
            </span>
            <button
              type="button"
              onClick={copyMeetingUrl}
              title={`Sao chép: ${session.meeting_url}`}
              className="inline-flex max-w-[165px] items-center gap-1 rounded-lg bg-slate-100/90 px-2 py-1 text-[11px] font-mono text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition"
            >
              <span className="truncate">{formatCompactMeetingUrl(session.meeting_url)}</span>
              {copied ? <Check className="h-3 w-3 shrink-0 text-emerald-500" /> : <Copy className="h-3 w-3 shrink-0 text-slate-400" />}
            </button>
            <a
              href={session.meeting_url}
              target="_blank"
              rel="noopener noreferrer"
              title="Mở phòng học"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60 transition"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {!isCancelled && session.status !== "completed" && (
              <button
                type="button"
                onClick={() => onConfigureMeetingLink?.(session)}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                  isJitsiFallback
                    ? "border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-sky-300 dark:hover:bg-blue-900/60"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
                title="Gắn Google Meet hoặc đổi link phòng học"
              >
                <Link2 className="h-3 w-3" />
                <span>{isJitsiFallback ? "Gắn Meet/Link" : "Đổi link"}</span>
              </button>
            )}
          </div>
        ) : (isCancelled || session.status === "completed") ? (
          <span className="text-[11px] text-slate-400">—</span>
        ) : (
          <button
            type="button"
            onClick={() => onConfigureMeetingLink?.(session)}
            className="inline-flex items-center gap-1 rounded-xl border border-dashed border-amber-300 bg-amber-50/80 px-2.5 py-1 text-[11px] font-bold text-amber-700 hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/50 transition"
          >
            <Plus className="h-3.5 w-3.5" /> Gắn link Google Meet
          </button>
        )}
      </td>

      {/* Status */}
      <td className="px-4 py-3 align-top whitespace-nowrap">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${statusMeta.pill}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
          {statusMeta.label}
        </span>
      </td>

      {/* Actions */}
      <td className="px-4 py-3 align-top whitespace-nowrap text-right">
        <div className="inline-flex items-center justify-end gap-1">
          {!["completed", "ended", "cancelled"].includes(session.status) && (
            <button
              type="button"
              onClick={() => onReschedule(session)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-blue-950/50 dark:hover:text-sky-300 transition"
              title="Đổi ngày hoặc giờ cho buổi học này"
            >
              <CalendarClock className="h-3.5 w-3.5" /> Đổi buổi
            </button>
          )}

          {(Boolean(session.change_reason) || session.change_log_count > 0 || session.status === "rescheduled") && (
            <button
              type="button"
              onClick={() => onOpenHistory(session)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/60 transition"
              title="Xem lịch sử thay đổi"
              aria-label="Lịch sử thay đổi"
            >
              <History className="h-3.5 w-3.5" />
            </button>
          )}

          <Link
            to={`/admin/classes/${session.live_class_id}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100 transition"
            title="Mở chi tiết lớp học"
            aria-label="Quản lý lớp học"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </Link>
        </div>
      </td>
    </tr>
  );
}
