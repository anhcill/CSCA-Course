import { useCallback, useEffect, useState } from "react";
import {
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiImage,
  FiRefreshCw,
  FiSearch,
  FiX,
} from "react-icons/fi";
import toast from "react-hot-toast";
import {
  adminTeacherSalariesExportUrl,
  fetchAdminTeacherAttendanceLogs,
} from "../../api/lmsClient";
import { overrideAdminSessionFaceAttendance } from "../../api/teacherFaceAttendanceClient";
import Loading from "../../../components/Loading.jsx";

const STATUS_OPTIONS = [
  { value: "all", label: "Tất cả buổi dạy" },
  { value: "checked_in", label: "Đã có chấm công" },
  { value: "eligible", label: "Đủ công" },
  { value: "pending", label: "Thiếu chấm công" },
  { value: "late_or_early", label: "Đi muộn / Về sớm" },
  { value: "overridden", label: "Admin đã duyệt/từ chối" },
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

export default function AdminAttendanceLogsPanel({
  teachers = [],
  from = "",
  to = "",
  onFromChange,
  onToChange,
  onUpdated,
}) {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState({ sessions: [], grandTotals: null });
  const [teacherId, setTeacherId] = useState("");
  const [attendanceStatus, setAttendanceStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [actingSessionKey, setActingSessionKey] = useState(null);
  const [previewRow, setPreviewRow] = useState(null);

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
      setReport(res?.data || { sessions: [], grandTotals: null });
    } catch (error) {
      toast.error(error?.message || "Không thể tải nhật ký chấm công");
    } finally {
      setLoading(false);
    }
  }, [teacherId, from, to, search, attendanceStatus]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLogs();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadLogs]);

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

  const sessions = report?.sessions || [];
  const totals = report?.grandTotals || {
    sessionsCount: 0,
    completedSessions: 0,
    attendancePendingSessions: 0,
    lateSessionsCount: 0,
    earlyLeaveSessionsCount: 0,
    sessionsEarnedAmount: 0,
  };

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
      {/* Compact Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/95">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Buổi hiển thị</p>
          <p className="mt-1 font-mono text-lg font-black text-slate-900 dark:text-white">
            {sessions.length}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/50 px-3.5 py-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Đủ công</p>
          <p className="mt-1 font-mono text-lg font-black text-emerald-700 dark:text-emerald-300">
            {totals.completedSessions}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-2.5 dark:border-amber-900/50 dark:bg-amber-950/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">Thiếu vào/ra</p>
          <p className="mt-1 font-mono text-lg font-black text-amber-700 dark:text-amber-300">
            {totals.attendancePendingSessions}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/95">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Muộn / Sớm</p>
          <p className="mt-1 font-mono text-lg font-black text-slate-900 dark:text-white">
            {totals.lateSessionsCount} <span className="text-xs font-normal text-slate-400">/</span> {totals.earlyLeaveSessionsCount}
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-blue-200/70 bg-blue-50/50 px-3.5 py-2.5 dark:border-blue-900/50 dark:bg-blue-950/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">Tổng lương lọc</p>
          <p className="mt-1 truncate font-mono text-base font-black text-blue-700 dark:text-sky-300">
            {formatVnd(totals.sessionsEarnedAmount)}
          </p>
        </div>
      </div>

      {/* Filter & Export Toolbar */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white/95 p-3 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-52">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm GV, email..."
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

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800/80">
            <FiCalendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="date"
              value={from}
              onChange={(e) => onFromChange?.(e.target.value)}
              aria-label="Từ ngày"
              className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={to}
              onChange={(e) => onToChange?.(e.target.value)}
              aria-label="Đến ngày"
              className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
            />
            {(from || to) && (
              <button
                type="button"
                onClick={() => {
                  onFromChange?.("");
                  onToChange?.("");
                }}
                className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                title="Xóa lọc ngày"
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
            <span>Xuất Excel chi tiết</span>
          </a>
          <a
            href={adminTeacherSalariesExportUrl({
              format: "csv",
              scope: "sessions",
              teacherId,
              from,
              to,
              search,
            })}
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            title="Xuất CSV từng buổi gửi về Internal"
          >
            <FiDownload className="h-3.5 w-3.5" />
            <span>CSV chi tiết</span>
          </a>
          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            title="Làm mới nhật ký"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Main Attendance Logs Table */}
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
                    Không có dữ liệu chấm công nào trong bộ lọc hiện tại.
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
                      {/* Planned date & time */}
                      <td className="px-3 py-2.5 pl-4 whitespace-nowrap font-mono">
                        <p className="font-bold text-slate-900 dark:text-white">{row.plannedDateVn || "—"}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.plannedStartHm}–{row.plannedEndHm} · <strong>{row.plannedDurationHours}h</strong>
                        </p>
                      </td>

                      {/* Teacher */}
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-slate-900 dark:text-white truncate max-w-[160px]">
                          {row.teacherName}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 truncate max-w-[160px]">
                          @{row.teacherUsername}
                        </p>
                      </td>

                      {/* Class & Session */}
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

                      {/* Actual Check-in & Check-out */}
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px]">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400 w-7">Vào:</span>
                            <span className={row.checkInAt ? "font-bold text-slate-900 dark:text-white" : "text-slate-400"}>
                              {row.checkInHm || "Chưa chấm"}
                            </span>
                            {row.lateMinutes > 0 && (
                              <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                +{row.lateMinutes}p
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400 w-7">Ra:</span>
                            <span className={row.checkOutAt ? "font-bold text-slate-900 dark:text-white" : "text-slate-400"}>
                              {row.checkOutHm || "Chưa chấm"}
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

                      {/* Reconciliation status + photo */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-1">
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
                            <p className="max-w-[140px] truncate text-[10px] text-slate-400" title={row.adminOverrideNote}>
                              {row.adminOverrideNote}
                            </p>
                          )}
                        </div>
                      </td>

                      {/* Earned amount */}
                      <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono">
                        {row.isCompleted ? (
                          <span className="font-black text-emerald-600 dark:text-emerald-400">
                            +{formatVnd(row.earnedAmount)}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {formatVnd(row.projectedAmount)}
                          </span>
                        )}
                      </td>

                      {/* Admin override actions */}
                      <td className="px-3 py-2.5 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {row.adminOverrideStatus !== "approved" && !row.payrollEligible && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOverride(row, "approved")}
                              className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Duyệt
                            </button>
                          )}
                          {row.adminOverrideStatus !== "rejected" && (row.faceRequired || row.hasRecord || row.isCompleted) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOverride(row, "rejected")}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300"
                            >
                              Từ chối
                            </button>
                          )}
                          {row.adminOverrideStatus && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOverride(row, "reset")}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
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

      {/* Photo Preview Lightbox */}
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
    </div>
  );
}
