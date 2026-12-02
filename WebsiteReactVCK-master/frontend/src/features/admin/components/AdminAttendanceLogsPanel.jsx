import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  FiCalendar,
  FiCheckCircle,
  FiChevronDown,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiDownload,
  FiImage,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiUsers,
  FiX,
  FiXCircle,
} from "react-icons/fi";
import toast from "react-hot-toast";
import {
  adminTeacherSalariesExportUrl,
  fetchAdminTeacherAttendanceLogs,
} from "../../api/lmsClient";
import {
  fetchAdminFaceVerificationEvents,
  overrideAdminSessionFaceAttendance,
} from "../../api/teacherFaceAttendanceClient";
import Loading from "../../../components/Loading.jsx";

const STATUS_OPTIONS = [
  { value: "all", label: "Tất cả buổi dạy" },
  { value: "checked_in", label: "Đã có chấm công" },
  { value: "eligible", label: "Đủ công" },
  { value: "pending", label: "Thiếu chấm công" },
  { value: "late_or_early", label: "Đi muộn / Về sớm" },
  { value: "overridden", label: "Admin đã duyệt/từ chối" },
];

const EVENT_SCOPE_OPTIONS = [
  { value: "all", label: "Tất cả lượt quét" },
  { value: "test_only", label: "Chỉ Admin Test" },
  { value: "real_only", label: "Chỉ Chấm công thật" },
];

const formatVnd = (amount) => `${Number(amount || 0).toLocaleString("vi-VN")} ₫`;

const formatMinutes = (minutes) => {
  if (minutes === null || minutes === undefined) return "—";
  const m = Number(minutes);
  if (!Number.isFinite(m)) return "—";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h${rem > 0 ? ` ${rem}p` : ""}` : `${rem}p`;
};

const formatVnDateTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

const formatVnTimeHms = (iso, fallbackHm = "") => {
  if (!iso) return fallbackHm || "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallbackHm || "";
  return d.toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
};

const formatShortDayMonth = (plannedDateVn, iso) => {
  if (plannedDateVn && /^\d{2}\/\d{2}/.test(plannedDateVn)) {
    return plannedDateVn.slice(0, 5);
  }
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
  });
};

const formatYmdToVnDisplay = (ymd) => {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || "—";
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = dt.toLocaleDateString("vi-VN", { weekday: "short", timeZone: "UTC" });
  return `${weekday}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
};

const shiftYmd = (ymd, deltaDays) => {
  const base = ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : getVnDateParts().today;
  const [y, m, d] = base.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

const getVnDateParts = (baseDate = new Date()) => {
  const vnMs = baseDate.getTime() + 7 * 3600 * 1000;
  const d = new Date(vnMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const fmt = (dt) => dt.toISOString().slice(0, 10);
  const today = fmt(new Date(Date.UTC(year, month, day)));
  const yesterday = fmt(new Date(Date.UTC(year, month, day - 1)));
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const weekStart = fmt(new Date(Date.UTC(year, month, day + mondayOffset)));
  const weekEnd = fmt(new Date(Date.UTC(year, month, day + mondayOffset + 6)));
  const monthStart = fmt(new Date(Date.UTC(year, month, 1)));
  const monthEnd = fmt(new Date(Date.UTC(year, month + 1, 0)));
  return { today, yesterday, weekStart, weekEnd, monthStart, monthEnd };
};

const describeProvider = (provider) => {
  switch (String(provider || "")) {
    case "aws_streaming_liveness":
      return "AWS 3D Liveness";
    case "aws_active_challenge":
      return "AWS Cử chỉ 2 khung";
    case "aws_detect_faces":
      return "AWS DetectFaces";
    case "device_webauthn":
      return "Face ID máy (0 ₫)";
    case "manual":
      return "Ảnh duyệt tay";
    case "mock":
      return "Mô phỏng (Dev)";
    default:
      return provider || "—";
  }
};

export default function AdminAttendanceLogsPanel({
  teachers = [],
  from = "",
  to = "",
  onFromChange,
  onToChange,
  onUpdated,
}) {
  const [subView, setSubView] = useState("by_teacher"); // 'by_teacher' | 'sessions' | 'scan_events'
  const [activePreset, setActivePreset] = useState(() => {
    const { today, yesterday, weekStart, weekEnd, monthStart, monthEnd } = getVnDateParts();
    if (!from && !to) return "today";
    if (from === today && to === today) return "today";
    if (from === yesterday && to === yesterday) return "yesterday";
    if (from && from === to) return "single_day";
    if (from === weekStart && to === weekEnd) return "week";
    if (from === monthStart && to === monthEnd) return "month";
    return "custom";
  });
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState({ sessions: [], teacherSummaries: [], grandTotals: null });
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsData, setEventsData] = useState({ events: [], summary: null });
  const [teacherId, setTeacherId] = useState("");
  const [attendanceStatus, setAttendanceStatus] = useState("all");
  const [eventScope, setEventScope] = useState("all");
  const [search, setSearch] = useState("");
  const [actingSessionKey, setActingSessionKey] = useState(null);
  const [expandedTeacherIds, setExpandedTeacherIds] = useState({});
  const [previewRow, setPreviewRow] = useState(null);
  const [previewEvent, setPreviewEvent] = useState(null);

  // Default to "Hôm nay" (prioritize Day view first) on first mount if parent hasn't set a range yet
  useEffect(() => {
    if (!from && !to && activePreset === "today") {
      const { today } = getVnDateParts();
      onFromChange?.(today);
      onToChange?.(today);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isSingleDay = Boolean(from && to && from === to);

  const selectSingleDay = (ymd) => {
    if (!ymd) return;
    const { today, yesterday } = getVnDateParts();
    if (ymd === today) setActivePreset("today");
    else if (ymd === yesterday) setActivePreset("yesterday");
    else setActivePreset("single_day");
    onFromChange?.(ymd);
    onToChange?.(ymd);
  };

  const stepSingleDay = (deltaDays) => {
    const base = isSingleDay ? from : getVnDateParts().today;
    selectSingleDay(shiftYmd(base, deltaDays));
  };

  const applyPreset = (preset) => {
    const p = getVnDateParts();
    setActivePreset(preset);
    if (preset === "today") {
      onFromChange?.(p.today);
      onToChange?.(p.today);
    } else if (preset === "yesterday") {
      onFromChange?.(p.yesterday);
      onToChange?.(p.yesterday);
    } else if (preset === "week") {
      onFromChange?.(p.weekStart);
      onToChange?.(p.weekEnd);
    } else if (preset === "month") {
      onFromChange?.(p.monthStart);
      onToChange?.(p.monthEnd);
    } else {
      onFromChange?.("");
      onToChange?.("");
    }
  };

  const toggleExpandTeacher = (id) => {
    const key = String(id);
    setExpandedTeacherIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const loadLogs = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchAdminTeacherAttendanceLogs({
        teacherId,
        from,
        to,
        search,
        attendanceStatus,
      });
      setReport(res?.data || { sessions: [], teacherSummaries: [], grandTotals: null });
    } catch (error) {
      toast.error(error?.message || "Không thể tải báo cáo chấm công");
    } finally {
      setLoading(false);
    }
  }, [teacherId, from, to, search, attendanceStatus]);

  const loadEvents = useCallback(async () => {
    try {
      setEventsLoading(true);
      const res = await fetchAdminFaceVerificationEvents({
        teacherId,
        from,
        to,
        scope: eventScope,
        search,
        limit: 250,
      });
      setEventsData(res?.data || { events: [], summary: null });
    } catch {
      setEventsData({ events: [], summary: null });
    } finally {
      setEventsLoading(false);
    }
  }, [teacherId, from, to, eventScope, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLogs();
      loadEvents();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadLogs, loadEvents]);

  useEffect(() => {
    const handleRefresh = () => {
      loadLogs();
      loadEvents();
    };
    window.addEventListener("csca:teacher-face-attendance-updated", handleRefresh);
    return () => window.removeEventListener("csca:teacher-face-attendance-updated", handleRefresh);
  }, [loadLogs, loadEvents]);

  const handleOverride = async (row, decision) => {
    let note = "";
    if (decision === "approved" || decision === "rejected") {
      const promptText =
        decision === "approved"
          ? "Ghi chú duyệt tính công cho buổi này (tùy chọn):"
          : "Nhập lý do từ chối tính công buổi này:";
      const entered = window.prompt(promptText, "");
      if (entered === null) return;
      note = entered;
    }

    const rowKey = `${row.sessionId}-${row.teacherId}`;
    try {
      setActingSessionKey(rowKey);
      const res = await overrideAdminSessionFaceAttendance(row.sessionId, row.teacherId, {
        decision,
        note,
      });
      toast.success(res?.message || "Đã cập nhật trạng thái đối soát công");
      await loadLogs();
      onUpdated?.();
    } catch (error) {
      toast.error(error?.message || "Không thể cập nhật trạng thái chấm công");
    } finally {
      setActingSessionKey(null);
    }
  };

  const sessions = useMemo(() => {
    const list = report?.sessions || [];
    return [...list].sort((a, b) => {
      const ta = new Date(a.startTime || a.checkInAt || 0).getTime();
      const tb = new Date(b.startTime || b.checkInAt || 0).getTime();
      return tb - ta;
    });
  }, [report?.sessions]);
  const events = useMemo(() => eventsData?.events || [], [eventsData?.events]);
  const eventSummary = eventsData?.summary || { total: 0, passed: 0, failed: 0, adminTestCount: 0, realCheckCount: 0, totalCostUsd: 0 };

  // Build exact per-teacher attendance report strictly for the selected period (Day-first / Week / Month / Custom)
  const perTeacherReport = useMemo(() => {
    const map = new Map();
    const ensure = (id, name, username) => {
      const key = String(id);
      if (!map.has(key)) {
        map.set(key, {
          teacherId: Number(id),
          teacherName: name || username || `GV #${id}`,
          teacherUsername: username || "",
          totalSessions: 0,
          completedSessions: 0,
          checkedInCount: 0,
          pendingSessions: 0,
          lateCount: 0,
          totalLateMinutes: 0,
          earlyLeaveCount: 0,
          totalEarlyMinutes: 0,
          plannedHours: 0,
          actualMinutes: 0,
          earnedAmount: 0,
          adminTestCount: 0,
          adminTestPassed: 0,
          lastScanAt: null,
          firstCheckInAt: null,
          lastCheckOutAt: null,
          sessions: [],
          scanEvents: [],
        });
      }
      return map.get(key);
    };

    for (const s of sessions) {
      const row = ensure(s.teacherId, s.teacherName, s.teacherUsername);
      row.totalSessions += 1;
      row.sessions.push(s);
      if (s.isCompleted) row.completedSessions += 1;
      if (s.checkInAt || s.checkOutAt) row.checkedInCount += 1;
      if (s.isAttendancePending) row.pendingSessions += 1;
      if (s.lateMinutes > 0 || s.checkInStatus === "late") {
        row.lateCount += 1;
        row.totalLateMinutes += Number(s.lateMinutes || 0);
      }
      if (s.earlyLeaveMinutes > 0 || s.checkOutStatus === "early_leave") {
        row.earlyLeaveCount += 1;
        row.totalEarlyMinutes += Number(s.earlyLeaveMinutes || 0);
      }
      row.plannedHours += Number(s.plannedDurationHours || 0);
      if (s.actualDurationMinutes != null) row.actualMinutes += Number(s.actualDurationMinutes || 0);
      row.earnedAmount += Number(s.earnedAmount || 0);
      if (s.checkInAt && (!row.firstCheckInAt || new Date(s.checkInAt) < new Date(row.firstCheckInAt))) {
        row.firstCheckInAt = s.checkInAt;
      }
      if (s.checkOutAt && (!row.lastCheckOutAt || new Date(s.checkOutAt) > new Date(row.lastCheckOutAt))) {
        row.lastCheckOutAt = s.checkOutAt;
      }
      const scanTs = s.checkOutAt || s.checkInAt;
      if (scanTs && (!row.lastScanAt || new Date(scanTs) > new Date(row.lastScanAt))) {
        row.lastScanAt = scanTs;
      }
    }

    for (const ev of events) {
      const targetId = ev.targetTeacherId || ev.actorUserId;
      if (!targetId) continue;
      const row = ensure(targetId, ev.targetTeacherName !== "—" ? ev.targetTeacherName : ev.actorName, "");
      row.scanEvents.push(ev);
      if (ev.isTest || ev.eventType === "admin_test") {
        row.adminTestCount += 1;
        if (ev.passed) row.adminTestPassed += 1;
      }
      if (ev.createdAt && (!row.lastScanAt || new Date(ev.createdAt) > new Date(row.lastScanAt))) {
        row.lastScanAt = ev.createdAt;
      }
    }

    for (const row of map.values()) {
      row.sessions.sort((a, b) => {
        const ta = new Date(a.startTime || a.checkInAt || 0).getTime();
        const tb = new Date(b.startTime || b.checkInAt || 0).getTime();
        return tb - ta;
      });
      row.scanEvents.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    }

    return [...map.values()].sort(
      (a, b) => b.checkedInCount - a.checkedInCount || b.totalSessions - a.totalSessions || b.adminTestCount - a.adminTestCount || a.teacherName.localeCompare(b.teacherName),
    );
  }, [sessions, events]);

  const totals = report?.grandTotals || {
    sessionsCount: 0,
    completedSessions: 0,
    attendancePendingSessions: 0,
    lateSessionsCount: 0,
    earlyLeaveSessionsCount: 0,
    sessionsEarnedAmount: 0,
  };

  const periodLabel = useMemo(() => {
    if (activePreset === "today") return `Hôm nay · ${formatYmdToVnDisplay(from)}`;
    if (activePreset === "yesterday") return `Hôm qua · ${formatYmdToVnDisplay(from)}`;
    if (isSingleDay) return `Ngày ${formatYmdToVnDisplay(from)}`;
    if (activePreset === "week") return `Tuần này (${from} → ${to})`;
    if (activePreset === "month") return `Tháng này (${from} → ${to})`;
    if (from || to) return `Khoảng ${from || "..."} → ${to || "..."}`;
    return "Toàn bộ thời gian";
  }, [activePreset, from, to, isSingleDay]);

  const renderReconBadge = (row) => {
    switch (row.reconciliationCode) {
      case "eligible":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
            <FiCheckCircle className="h-3 w-3" /> Đủ công
          </span>
        );
      case "admin_approved":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300">
            <FiCheckCircle className="h-3 w-3" /> Admin duyệt
          </span>
        );
      case "admin_rejected":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300">
            Từ chối công
          </span>
        );
      case "pending":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
            <FiClock className="h-3 w-3" /> Thiếu vào/ra
          </span>
        );
      case "legacy_completed":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
            Đã hoàn thành
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
            {row.reconciliationLabel || "Chưa diễn ra"}
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Day-First Quick Period Selector (Ưu tiên chọn từng ngày -> Hôm nay / Hôm qua / Tuần / Tháng / Tất cả) + View Switcher */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white/95 p-3 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Primary Day Stepper */}
          <div className="inline-flex items-center rounded-xl border border-blue-200 bg-blue-50/70 p-0.5 dark:border-blue-800/70 dark:bg-blue-950/40">
            <button
              type="button"
              onClick={() => stepSingleDay(-1)}
              className="rounded-lg p-1.5 text-blue-700 transition hover:bg-white dark:text-sky-300 dark:hover:bg-slate-800"
              title="Xem ngày trước"
              aria-label="Xem ngày trước"
            >
              <FiChevronLeft className="h-3.5 w-3.5" />
            </button>
            <label className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-bold text-blue-800 dark:text-sky-200">
              <FiCalendar className="h-3.5 w-3.5 shrink-0" />
              <input
                type="date"
                value={isSingleDay ? from : getVnDateParts().today}
                onChange={(e) => selectSingleDay(e.target.value)}
                aria-label="Chọn ngày chấm công"
                className="bg-transparent font-mono text-xs font-bold text-blue-900 outline-none dark:text-sky-100"
              />
            </label>
            <button
              type="button"
              onClick={() => stepSingleDay(1)}
              className="rounded-lg p-1.5 text-blue-700 transition hover:bg-white dark:text-sky-300 dark:hover:bg-slate-800"
              title="Xem ngày tiếp theo"
              aria-label="Xem ngày tiếp theo"
            >
              <FiChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {[
            { id: "today", label: "Hôm nay" },
            { id: "yesterday", label: "Hôm qua" },
            { id: "week", label: "Tuần này" },
            { id: "month", label: "Tháng này" },
            { id: "all", label: "Tất cả" },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                activePreset === preset.id
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Sub-view tabs */}
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-800/90">
          <button
            type="button"
            onClick={() => setSubView("by_teacher")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              subView === "by_teacher"
                ? "bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-sky-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            <FiUsers className="h-3.5 w-3.5" />
            <span>Theo từng người ({perTeacherReport.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView("sessions")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              subView === "sessions"
                ? "bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-sky-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            <FiClock className="h-3.5 w-3.5" />
            <span>Chi tiết buổi dạy ({sessions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView("scan_events")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              subView === "scan_events"
                ? "bg-white text-violet-700 shadow-xs dark:bg-slate-900 dark:text-violet-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }`}
          >
            <FiShield className="h-3.5 w-3.5" />
            <span>Lịch sử Quét & Admin Test</span>
            {eventSummary.adminTestCount > 0 && (
              <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] font-black leading-none text-white">
                {eventSummary.adminTestCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Compact 6-Card Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/95">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Buổi trong kỳ</p>
          <p className="mt-1 font-mono text-lg font-black text-slate-900 dark:text-white">{sessions.length}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/50 px-3.5 py-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Đủ công</p>
          <p className="mt-1 font-mono text-lg font-black text-emerald-700 dark:text-emerald-300">
            {sessions.filter((s) => s.isCompleted).length}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-2.5 dark:border-amber-900/50 dark:bg-amber-950/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">Thiếu vào/ra</p>
          <p className="mt-1 font-mono text-lg font-black text-amber-700 dark:text-amber-300">
            {sessions.filter((s) => s.isAttendancePending).length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/95">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Muộn / Sớm</p>
          <p className="mt-1 font-mono text-lg font-black text-slate-900 dark:text-white">
            {totals.lateSessionsCount} <span className="text-xs font-normal text-slate-400">/</span> {totals.earlyLeaveSessionsCount}
          </p>
        </div>
        <div className="rounded-2xl border border-violet-200/70 bg-violet-50/50 px-3.5 py-2.5 dark:border-violet-900/50 dark:bg-violet-950/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">Lượt Admin Test</p>
          <p className="mt-1 font-mono text-lg font-black text-violet-700 dark:text-violet-300">
            {eventSummary.adminTestCount}
            <span className="ml-1 text-[10px] font-semibold text-violet-500">({eventSummary.total} tổng quét)</span>
          </p>
        </div>
        <div className="rounded-2xl border border-blue-200/70 bg-blue-50/50 px-3.5 py-2.5 dark:border-blue-900/50 dark:bg-blue-950/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">Tổng lương kỳ</p>
          <p className="mt-1 truncate font-mono text-base font-black text-blue-700 dark:text-sky-300">
            {formatVnd(totals.sessionsEarnedAmount)}
          </p>
        </div>
      </div>

      {/* Filter & Export Toolbar */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white/95 p-3 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-48">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm GV, lớp, lý do..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-9 pr-3 py-2 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
            />
          </div>

          <select
            value={teacherId}
            onChange={(e) => setTeacherId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
          >
            <option value="">Tất cả giảng viên</option>
            {teachers.map((t) => (
              <option key={t.id} value={String(t.id)}>
                {t.fullName || t.username}
              </option>
            ))}
          </select>

          {subView === "scan_events" ? (
            <select
              value={eventScope}
              onChange={(e) => setEventScope(e.target.value)}
              className="rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-2 text-xs font-bold text-violet-800 focus:border-violet-500 focus:outline-none dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200"
            >
              {EVENT_SCOPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={attendanceStatus}
              onChange={(e) => setAttendanceStatus(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800/80">
            <FiCalendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setActivePreset("custom");
                onFromChange?.(e.target.value);
              }}
              aria-label="Từ ngày"
              className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setActivePreset("custom");
                onToChange?.(e.target.value);
              }}
              aria-label="Đến ngày"
              className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
            />
            {(from || to) && (
              <button
                type="button"
                onClick={() => applyPreset("all")}
                className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                title="Xem tất cả thời gian"
              >
                <FiX className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={adminTeacherSalariesExportUrl({
              format: "xlsx",
              scope: "full",
              teacherId,
              from,
              to,
              search,
            })}
            download
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
            title="Xuất Excel 2 sheet (Tổng hợp + Chi tiết giờ kế hoạch & giờ chấm thực tế)"
          >
            <FiDownload className="h-3.5 w-3.5" />
            <span>Xuất Excel</span>
          </a>
          <button
            type="button"
            onClick={() => {
              loadLogs();
              loadEvents();
            }}
            disabled={loading || eventsLoading}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            title="Làm mới dữ liệu"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loading || eventsLoading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* VIEW 1: PER-TEACHER ATTENDANCE REPORT (DAY-FIRST WITH ACTUAL CHECK-IN / CHECK-OUT TIMES) */}
      {subView === "by_teacher" && (
        <div className="overflow-hidden rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                Báo cáo chấm công từng người · {periodLabel}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Hiển thị trực tiếp giờ chấm vào / chấm ra thực tế (ưu tiên ngày mới nhất). Nhấn vào dòng giảng viên để mở rộng đủ các buổi dạy.
              </p>
            </div>
            {!isSingleDay && (
              <button
                type="button"
                onClick={() => applyPreset("today")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-bold text-blue-700 transition hover:bg-blue-100 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-sky-300"
              >
                <FiCalendar className="h-3.5 w-3.5" />
                <span>Về xem Hôm nay</span>
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
              <thead className="bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 pl-4">Giảng viên</th>
                  <th className="px-3 py-2.5 min-w-[280px]">
                    {isSingleDay ? "Giờ chấm vào / ra thực tế (trong ngày)" : "Chấm vào / ra thực tế (Ngày mới nhất trước)"}
                  </th>
                  <th className="px-3 py-2.5 text-center">Đủ công / Lịch</th>
                  <th className="px-3 py-2.5 text-center">Muộn / Sớm</th>
                  <th className="px-3 py-2.5 text-center">Giờ KH / Thực tế</th>
                  <th className="px-3 py-2.5 text-center">Admin Test</th>
                  <th className="px-3 py-2.5 text-right">Lương trong kỳ</th>
                  <th className="px-3 py-2.5 pr-4 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-12">
                      <Loading loading={true} text="Đang tổng hợp báo cáo theo từng người..." fullScreen={false} />
                    </td>
                  </tr>
                ) : perTeacherReport.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400 dark:text-slate-500">
                      Không có dữ liệu chấm công hay quét thử nào trong kỳ <strong>{periodLabel}</strong>. Hãy dùng nút <strong>← Ngày trước</strong> hoặc chuyển sang <strong>Tuần này</strong> / <strong>Tháng này</strong>.
                    </td>
                  </tr>
                ) : (
                  perTeacherReport.map((row) => {
                    const ratePct = row.totalSessions > 0
                      ? Math.round((row.completedSessions / row.totalSessions) * 100)
                      : null;
                    const isExpanded = Boolean(expandedTeacherIds[String(row.teacherId)]);
                    const maxInlinePreview = isSingleDay ? row.sessions.length : 2;
                    const previewSessions = row.sessions.slice(0, maxInlinePreview);
                    const hiddenSessionsCount = Math.max(0, row.sessions.length - previewSessions.length);
                    const latestTestEvent = row.scanEvents.find((ev) => ev.isTest || ev.eventType === "admin_test");

                    return (
                      <Fragment key={row.teacherId}>
                        <tr
                          onClick={() => row.sessions.length > 0 && toggleExpandTeacher(row.teacherId)}
                          className={`transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                            row.sessions.length > 0 ? "cursor-pointer" : ""
                          } ${isExpanded ? "bg-blue-50/40 dark:bg-blue-950/20" : ""}`}
                        >
                          <td className="px-3 py-2.5 pl-4 align-top">
                            <div className="flex items-start gap-2">
                              {row.sessions.length > 0 ? (
                                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                  {isExpanded ? (
                                    <FiChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <FiChevronRight className="h-3.5 w-3.5" />
                                  )}
                                </span>
                              ) : (
                                <span className="mt-0.5 h-5 w-5 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 dark:text-white">{row.teacherName}</p>
                                <p className="text-[10px] text-slate-400">
                                  {row.lastScanAt ? `Quét gần nhất: ${formatVnDateTime(row.lastScanAt)}` : "Chưa có lượt quét Face ID"}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* ACTUAL CHECK-IN / CHECK-OUT COLUMN (DATE-FIRST) */}
                          <td className="px-3 py-2.5 align-top">
                            {previewSessions.length > 0 ? (
                              <div className="space-y-1.5">
                                {previewSessions.map((sess) => {
                                  const inTime = formatVnTimeHms(sess.checkInAt, sess.checkInHm);
                                  const outTime = formatVnTimeHms(sess.checkOutAt, sess.checkOutHm);
                                  const hasAnyScan = Boolean(sess.checkInAt || sess.checkOutAt);
                                  const shortDay = formatShortDayMonth(sess.plannedDateVn, sess.startTime);
                                  return (
                                    <div
                                      key={`${sess.sessionId}-${sess.teacherId}`}
                                      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-slate-200/70 bg-slate-50/80 px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-800/60"
                                    >
                                      <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                                        {!isSingleDay && <span>{shortDay}</span>}
                                        <span>{sess.plannedStartHm}–{sess.plannedEndHm}</span>
                                      </span>
                                      {hasAnyScan ? (
                                        <>
                                          <span className="inline-flex items-center gap-1">
                                            <span className="text-[10px] font-sans text-slate-400">Vào:</span>
                                            <strong className={sess.checkInAt ? (sess.lateMinutes > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400") : "font-normal text-slate-400"}>
                                              {inTime || "Chưa chấm"}
                                            </strong>
                                            {sess.lateMinutes > 0 && (
                                              <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                                +{sess.lateMinutes}p
                                              </span>
                                            )}
                                          </span>
                                          <span className="text-slate-300 dark:text-slate-600">→</span>
                                          <span className="inline-flex items-center gap-1">
                                            <span className="text-[10px] font-sans text-slate-400">Ra:</span>
                                            <strong className={sess.checkOutAt ? (sess.earlyLeaveMinutes > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400") : "font-normal text-slate-400"}>
                                              {outTime || "Chưa chấm"}
                                            </strong>
                                            {sess.earlyLeaveMinutes > 0 && (
                                              <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                                -{sess.earlyLeaveMinutes}p
                                              </span>
                                            )}
                                          </span>
                                        </>
                                      ) : (
                                        <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                                          {sess.reconciliationCode === "admin_approved"
                                            ? "Admin duyệt tay (không quét)"
                                            : sess.reconciliationCode === "legacy_completed"
                                              ? "Hoàn thành cũ (chưa quét Face ID)"
                                              : "Chưa chấm vào / ra"}
                                        </span>
                                      )}
                                      {(sess.checkInPhotoUrl || sess.checkOutPhotoUrl) && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setPreviewRow(sess);
                                          }}
                                          className="ml-auto inline-flex items-center gap-0.5 font-sans text-[10px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                                          title="Xem ảnh Face ID buổi này"
                                        >
                                          <FiImage className="h-3 w-3" /> Ảnh
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                                {hiddenSessionsCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleExpandTeacher(row.teacherId);
                                    }}
                                    className="text-[10px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                                  >
                                    {isExpanded ? "Thu gọn danh sách buổi" : `+ Xem thêm ${hiddenSessionsCount} buổi khác`}
                                  </button>
                                )}
                              </div>
                            ) : latestTestEvent ? (
                              <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-violet-200/70 bg-violet-50/60 px-2.5 py-1 font-mono text-[11px] text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/30 dark:text-violet-300">
                                <span className="font-sans text-[10px] font-bold">Admin Test:</span>
                                <strong>{formatVnDateTime(latestTestEvent.createdAt)}</strong>
                                <span className="font-sans text-[10px]">
                                  ({latestTestEvent.passed ? "Đạt" : "Chưa đạt"})
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">Chưa có buổi dạy / lượt quét</span>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-center align-top font-mono">
                            <div>
                              <span className="font-black text-emerald-600 dark:text-emerald-400">{row.completedSessions}</span>
                              <span className="text-slate-400"> / </span>
                              <span className="font-bold text-slate-800 dark:text-slate-200">{row.totalSessions}</span>
                              {ratePct !== null && (
                                <span className="ml-1 text-[10px] text-slate-400">({ratePct}%)</span>
                              )}
                            </div>
                            {row.pendingSessions > 0 && (
                              <span className="mt-1 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                Thiếu {row.pendingSessions}
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-center align-top font-mono text-[11px]">
                            {row.lateCount > 0 || row.earlyLeaveCount > 0 ? (
                              <span className="font-bold text-amber-700 dark:text-amber-300">
                                {row.lateCount}m ({row.totalLateMinutes}p) / {row.earlyLeaveCount}s
                              </span>
                            ) : (
                              <span className="font-semibold text-emerald-600 dark:text-emerald-400">Đúng giờ</span>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-center align-top font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            <strong>{Number(row.plannedHours.toFixed(2))}h</strong>
                            <span className="text-slate-400"> / </span>
                            <span className={row.actualMinutes > 0 ? "font-bold text-emerald-600 dark:text-emerald-400" : "text-slate-400"}>
                              {row.actualMinutes > 0 ? formatMinutes(row.actualMinutes) : "—"}
                            </span>
                          </td>

                          <td className="px-3 py-2.5 text-center align-top font-mono">
                            {row.adminTestCount > 0 ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTeacherId(String(row.teacherId));
                                  setEventScope("test_only");
                                  setSubView("scan_events");
                                }}
                                className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700 hover:bg-violet-200 dark:bg-violet-950/60 dark:text-violet-300"
                              >
                                {row.adminTestCount} lượt ({row.adminTestPassed} đạt)
                              </button>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-right align-top font-mono font-black text-blue-700 dark:text-sky-300 whitespace-nowrap">
                            {formatVnd(row.earnedAmount)}
                          </td>

                          <td className="px-3 py-2.5 pr-4 text-right align-top whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTeacherId(String(row.teacherId));
                                setSubView(row.totalSessions > 0 ? "sessions" : "scan_events");
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300"
                            >
                              Xem chi tiết
                            </button>
                          </td>
                        </tr>

                        {/* INLINE EXPANDED SESSIONS BY DATE (NEWEST DAY FIRST) */}
                        {isExpanded && row.sessions.length > 0 && (
                          <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                            <td colSpan={8} className="px-4 py-3">
                              <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
                                <table className="min-w-full divide-y divide-slate-100 text-left text-[11px] dark:divide-slate-800">
                                  <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                                    <tr>
                                      <th className="px-3 py-2">Ngày & Giờ KH</th>
                                      <th className="px-3 py-2">Lớp & Buổi dạy</th>
                                      <th className="px-3 py-2">Chấm vào thực tế</th>
                                      <th className="px-3 py-2">Chấm ra thực tế</th>
                                      <th className="px-3 py-2 text-center">Thực tế</th>
                                      <th className="px-3 py-2 text-center">Đối soát</th>
                                      <th className="px-3 py-2 text-right">Ảnh</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                    {row.sessions.map((sess) => {
                                      const inHms = formatVnTimeHms(sess.checkInAt, sess.checkInHm);
                                      const outHms = formatVnTimeHms(sess.checkOutAt, sess.checkOutHm);
                                      return (
                                        <tr key={`exp-${sess.sessionId}-${sess.teacherId}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                                          <td className="px-3 py-2 font-mono whitespace-nowrap">
                                            <span className="font-bold text-slate-900 dark:text-white">{sess.plannedDateVn || "—"}</span>
                                            <span className="ml-1.5 text-slate-500 dark:text-slate-400">
                                              {sess.plannedStartHm}–{sess.plannedEndHm}
                                            </span>
                                          </td>
                                          <td className="px-3 py-2">
                                            <span className="mr-1.5 rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[9px] font-black text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                                              {sess.classCode}
                                            </span>
                                            <span className="font-semibold text-slate-800 dark:text-slate-200">{sess.sessionTitle}</span>
                                          </td>
                                          <td className="px-3 py-2 font-mono whitespace-nowrap">
                                            <span className={sess.checkInAt ? "font-bold text-emerald-700 dark:text-emerald-400" : "text-slate-400"}>
                                              {inHms || "Chưa chấm"}
                                            </span>
                                            {sess.lateMinutes > 0 && (
                                              <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                                Muộn +{sess.lateMinutes}p
                                              </span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 font-mono whitespace-nowrap">
                                            <span className={sess.checkOutAt ? "font-bold text-emerald-700 dark:text-emerald-400" : "text-slate-400"}>
                                              {outHms || "Chưa chấm"}
                                            </span>
                                            {sess.earlyLeaveMinutes > 0 && (
                                              <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                                Sớm -{sess.earlyLeaveMinutes}p
                                              </span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 text-center font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                            {sess.actualDurationMinutes != null ? formatMinutes(sess.actualDurationMinutes) : "—"}
                                          </td>
                                          <td className="px-3 py-2 text-center whitespace-nowrap">
                                            {renderReconBadge(sess)}
                                          </td>
                                          <td className="px-3 py-2 text-right whitespace-nowrap">
                                            {sess.checkInPhotoUrl || sess.checkOutPhotoUrl ? (
                                              <button
                                                type="button"
                                                onClick={() => setPreviewRow(sess)}
                                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-400"
                                              >
                                                <FiImage className="h-3 w-3" /> Xem ảnh
                                              </button>
                                            ) : (
                                              <span className="text-slate-400">—</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 2: DETAILED PER-SESSION ATTENDANCE LOGS */}
      {subView === "sessions" && (
        <div className="overflow-hidden rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
              <thead className="bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 pl-4">Ngày & Giờ kế hoạch</th>
                  <th className="px-3 py-2.5">Giảng viên</th>
                  <th className="px-3 py-2.5">Lớp & Buổi dạy</th>
                  <th className="px-3 py-2.5">Chấm công thực tế</th>
                  <th className="px-3 py-2.5 text-center">Đối soát</th>
                  <th className="px-3 py-2.5 text-right">Thành tiền</th>
                  <th className="px-3 py-2.5 pr-4 text-right">Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-12">
                      <Loading loading={true} text="Đang tải nhật ký chấm công..." fullScreen={false} />
                    </td>
                  </tr>
                ) : sessions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400 dark:text-slate-500">
                      Không có buổi dạy nào trong bộ lọc <strong>{periodLabel}</strong>.
                    </td>
                  </tr>
                ) : (
                  sessions.map((row) => {
                    const rowKey = `${row.sessionId}-${row.teacherId}`;
                    const busy = actingSessionKey === rowKey;
                    return (
                      <tr
                        key={rowKey}
                        className={`transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                          row.isAttendancePending ? "bg-amber-50/40 dark:bg-amber-950/15" : ""
                        }`}
                      >
                        <td className="px-3 py-2.5 pl-4 whitespace-nowrap font-mono">
                          <p className="font-bold text-slate-900 dark:text-white">{row.plannedDateVn || "—"}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {row.plannedStartHm}–{row.plannedEndHm} · <strong>{row.plannedDurationHours}h</strong>
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-slate-900 dark:text-white truncate max-w-[160px]">
                            {row.teacherName}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400 truncate max-w-[160px]">
                            @{row.teacherUsername}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[9px] font-black text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                              {row.classCode}
                            </span>
                            <p className="font-bold text-slate-800 dark:text-slate-100 truncate max-w-[190px]">
                              {row.sessionTitle}
                            </p>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[230px]">
                            {row.classTitle}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px]">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-400 w-7">Vào:</span>
                              <span className={row.checkInAt ? (row.lateMinutes > 0 ? "font-bold text-amber-700 dark:text-amber-300" : "font-bold text-emerald-700 dark:text-emerald-400") : "text-slate-400"}>
                                {formatVnTimeHms(row.checkInAt, row.checkInHm) || "Chưa chấm"}
                              </span>
                              {row.lateMinutes > 0 && (
                                <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                  +{row.lateMinutes}p
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-400 w-7">Ra:</span>
                              <span className={row.checkOutAt ? (row.earlyLeaveMinutes > 0 ? "font-bold text-amber-700 dark:text-amber-300" : "font-bold text-emerald-700 dark:text-emerald-400") : "text-slate-400"}>
                                {formatVnTimeHms(row.checkOutAt, row.checkOutHm) || "Chưa chấm"}
                              </span>
                              {row.earlyLeaveMinutes > 0 && (
                                <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                  -{row.earlyLeaveMinutes}p
                                </span>
                              )}
                            </div>
                            {row.actualDurationMinutes !== null && (
                              <p className="text-[10px] text-slate-400">
                                Thực tế: {formatMinutes(row.actualDurationMinutes)}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <div className="flex flex-col items-center gap-1">
                            {renderReconBadge(row)}
                            {(row.checkInPhotoUrl || row.checkOutPhotoUrl) && (
                              <button
                                type="button"
                                onClick={() => setPreviewRow(row)}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                              >
                                <FiImage className="h-3 w-3" /> Xem ảnh
                              </button>
                            )}
                            {row.adminOverrideNote && (
                              <span className="max-w-[140px] truncate text-[10px] text-slate-400" title={row.adminOverrideNote}>
                                {row.adminOverrideNote}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono font-black">
                          {row.isCompleted ? (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {formatVnd(row.earnedAmount)}
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-400">
                              {formatVnd(row.projectedAmount)}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {row.adminOverrideStatus !== "approved" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleOverride(row, "approved")}
                                className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                Duyệt
                              </button>
                            )}
                            {row.adminOverrideStatus !== "rejected" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleOverride(row, "rejected")}
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                              >
                                Từ chối
                              </button>
                            )}
                            {row.adminOverrideStatus && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleOverride(row, "reset")}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                Hoàn tác
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 3: FACE ID VERIFICATION EVENTS & ADMIN TEST LOG */}
      {subView === "scan_events" && (
        <div className="overflow-hidden rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                Nhật ký Quét Face ID & Admin Test · {periodLabel}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Mọi lượt <strong>Quét thử Face ID của Admin</strong> và chấm công thật (kể cả quét trượt) đều được lưu chi tiết để kiểm tra & đối soát chi phí AWS (lượt Admin Test <strong>không cộng vào lương</strong>).
              </p>
            </div>
            <span className="rounded-xl bg-violet-50 px-3 py-1 font-mono text-xs font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
              Tổng AWS kỳ này: ${Number(eventSummary.totalCostUsd || 0).toFixed(4)} (~{Math.round(Number(eventSummary.totalCostUsd || 0) * 25500).toLocaleString("vi-VN")} ₫)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
              <thead className="bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 pl-4">Thời gian (VN)</th>
                  <th className="px-3 py-2.5">Loại</th>
                  <th className="px-3 py-2.5">Người quét → Đối chiếu</th>
                  <th className="px-3 py-2.5">Phương thức</th>
                  <th className="px-3 py-2.5 text-center">Kết quả & Điểm AI</th>
                  <th className="px-3 py-2.5 text-right">Chi phí AWS</th>
                  <th className="px-3 py-2.5 pr-4 text-right">Ảnh / Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {eventsLoading ? (
                  <tr>
                    <td colSpan={7} className="py-12">
                      <Loading loading={true} text="Đang tải nhật ký quét Face ID..." fullScreen={false} />
                    </td>
                  </tr>
                ) : events.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400 dark:text-slate-500">
                      Chưa có lượt quét Face ID hoặc Admin Test nào được ghi trong kỳ <strong>{periodLabel}</strong>.
                    </td>
                  </tr>
                ) : (
                  events.map((ev) => (
                    <tr
                      key={ev.id}
                      className={`transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                        ev.isTest ? "bg-violet-50/30 dark:bg-violet-950/10" : ""
                      }`}
                    >
                      <td className="px-3 py-2.5 pl-4 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-200">
                        <p className="font-bold">{formatVnDateTime(ev.createdAt)}</p>
                        {ev.latencyMs != null && (
                          <p className="text-[10px] text-slate-400">{ev.latencyMs}ms · #{ev.id}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {ev.isTest || ev.eventType === "admin_test" ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-100 px-2 py-0.5 text-[10px] font-black text-violet-800 dark:border-violet-800 dark:bg-violet-950/70 dark:text-violet-300">
                            Admin Test
                          </span>
                        ) : ev.eventType === "check_in" ? (
                          <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            Chấm Vào
                          </span>
                        ) : ev.eventType === "check_out" ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Chấm Ra
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            Đăng ký mẫu
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {ev.actorName}
                          {ev.targetTeacherName && ev.targetTeacherName !== ev.actorName && (
                            <span className="font-normal text-slate-500"> → {ev.targetTeacherName}</span>
                          )}
                        </p>
                        {(ev.classTitle || ev.sessionTitle) && (
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                            {ev.classTitle}{ev.sessionTitle ? ` · ${ev.sessionTitle}` : ""}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <p>{describeProvider(ev.provider)}</p>
                        {ev.awsRegion && <p className="font-mono text-[10px] text-slate-400">{ev.awsRegion}</p>}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="flex flex-col items-center gap-0.5">
                          {ev.passed ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <FiCheckCircle className="h-3 w-3" /> ĐẠT
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              <FiXCircle className="h-3 w-3" /> CHƯA ĐẠT
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {ev.livenessConfidence != null ? `Sống ${ev.livenessConfidence}%` : ""}
                            {ev.livenessConfidence != null && ev.faceSimilarity != null ? " · " : ""}
                            {ev.faceSimilarity != null ? `Khớp ${ev.faceSimilarity}%` : ""}
                          </span>
                          {ev.reason && (
                            <span className="max-w-[180px] truncate text-[10px] text-slate-400" title={ev.reason}>
                              {ev.reason}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono text-[11px]">
                        {ev.estimatedCostUsd > 0 ? (
                          <div>
                            <p className="font-bold text-slate-900 dark:text-white">${ev.estimatedCostUsd.toFixed(4)}</p>
                            <p className="text-[10px] text-slate-400">
                              ~{Math.round(ev.estimatedCostUsd * 25500).toLocaleString("vi-VN")} ₫
                            </p>
                          </div>
                        ) : (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">0 ₫</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 pr-4 text-right whitespace-nowrap">
                        {ev.photoUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewEvent(ev)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-400"
                          >
                            <FiImage className="h-3 w-3" /> Xem ảnh
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Session Photo Preview Lightbox */}
      {previewRow && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setPreviewRow(null)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-black text-[#102f63] dark:text-white">
                  {previewRow.teacherName} · {previewRow.sessionTitle}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {previewRow.plannedDateVn} ({previewRow.plannedStartHm}–{previewRow.plannedEndHm})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRow(null)}
                className="shrink-0 rounded-xl bg-slate-100 p-1.5 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-slate-200/80 p-3 dark:border-slate-800">
                <p className="text-xs font-bold text-slate-800 dark:text-white">Chấm Vào ca</p>
                {previewRow.checkInPhotoUrl ? (
                  <img
                    src={previewRow.checkInPhotoUrl}
                    alt="Ảnh chấm công vào"
                    className="aspect-square w-full rounded-xl bg-slate-100 object-cover dark:bg-slate-800"
                  />
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800">
                    Chưa có ảnh vào ca
                  </div>
                )}
                <div className="space-y-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <p>Giờ vào: {previewRow.checkInDateTimeVn || "—"}</p>
                  {previewRow.checkInFaceSimilarity != null && (
                    <p>Độ khớp khuôn mặt: {previewRow.checkInFaceSimilarity}%</p>
                  )}
                </div>
              </div>

              <div className="space-y-2 rounded-2xl border border-slate-200/80 p-3 dark:border-slate-800">
                <p className="text-xs font-bold text-slate-800 dark:text-white">Chấm Ra ca</p>
                {previewRow.checkOutPhotoUrl ? (
                  <img
                    src={previewRow.checkOutPhotoUrl}
                    alt="Ảnh chấm công ra"
                    className="aspect-square w-full rounded-xl bg-slate-100 object-cover dark:bg-slate-800"
                  />
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800">
                    Chưa có ảnh ra ca
                  </div>
                )}
                <div className="space-y-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <p>Giờ ra: {previewRow.checkOutDateTimeVn || "—"}</p>
                  {previewRow.checkOutFaceSimilarity != null && (
                    <p>Độ khớp khuôn mặt: {previewRow.checkOutFaceSimilarity}%</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Test / Scan Event Photo Preview Modal */}
      {previewEvent && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setPreviewEvent(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-white/80 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  {previewEvent.isTest ? "Ảnh Quét thử Admin Test" : "Ảnh xác thực Face ID"} #{previewEvent.id}
                </h4>
                <p className="text-[11px] text-slate-500">{formatVnDateTime(previewEvent.createdAt)}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewEvent(null)}
                className="rounded-xl bg-slate-100 p-1.5 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewEvent.photoUrl}
              alt="Ảnh xác thực Face ID"
              className="aspect-square w-full rounded-2xl bg-slate-100 object-cover dark:bg-slate-800"
            />
            <div className="rounded-2xl bg-slate-50 p-3 text-xs space-y-1 dark:bg-slate-800/70">
              <p><strong>Người quét:</strong> {previewEvent.actorName} → <strong>Đối chiếu:</strong> {previewEvent.targetTeacherName}</p>
              <p><strong>Liveness:</strong> {previewEvent.livenessConfidence ?? "—"}% · <strong>Độ khớp:</strong> {previewEvent.faceSimilarity ?? "—"}%</p>
              <p><strong>Chi phí AWS:</strong> ${Number(previewEvent.estimatedCostUsd || 0).toFixed(4)} (~{Math.round(Number(previewEvent.estimatedCostUsd || 0) * 25500).toLocaleString("vi-VN")} ₫)</p>
              {previewEvent.reason && <p><strong>Ghi chú:</strong> {previewEvent.reason}</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
