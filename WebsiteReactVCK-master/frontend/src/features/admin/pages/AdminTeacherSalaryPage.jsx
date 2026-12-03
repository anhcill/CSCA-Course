import { useState, useEffect, useCallback, useMemo } from "react";
import {
  FiDollarSign,
  FiEdit2,
  FiSearch,
  FiDownload,
  FiRefreshCw,
  FiUsers,
  FiClock,
  FiTrendingUp,
  FiAlertCircle,
  FiCheckCircle,
  FiLayers,
  FiCheck,
  FiX,
  FiShield,
  FiLock,
  FiUnlock,
  FiCpu,
  FiChevronRight,
  FiCalendar,
} from "react-icons/fi";
import toast from "react-hot-toast";
import {
  fetchAdminTeacherSalaries,
  fetchAdminTeacherSalaryDetail,
  updateTeacherHourlyRate,
  updateTeacherClassHourlyRate,
  updateSessionSalaryParameters,
  cancelLiveSession,
  updateTeacherSalaryVisibility,
  bulkUpdateTeacherSalaryVisibility,
  adminTeacherSalariesExportUrl,
} from "../../api/lmsClient";
import Loading from "../../../components/Loading.jsx";
import AdminTeacherFaceEnrollmentsPanel from "../components/AdminTeacherFaceEnrollmentsPanel.jsx";
import AdminAttendanceLogsPanel from "../components/AdminAttendanceLogsPanel.jsx";
import AdminAwsAttendanceCostPanel from "../components/AdminAwsAttendanceCostPanel.jsx";
import AdminTeacherClassPayrollView from "../components/AdminTeacherClassPayrollView.jsx";
import { overrideAdminSessionFaceAttendance } from "../../api/teacherFaceAttendanceClient";

const PRESET_RATES = [150000, 200000, 250000, 300000, 400000, 500000];

const formatVnd = (amount) => `${Number(amount || 0).toLocaleString("vi-VN")} ₫`;

const formatShortDateRange = (firstAt, lastAt) => {
  const fmt = (v) => {
    if (!v) return "";
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "2-digit" });
  };
  const a = fmt(firstAt);
  const b = fmt(lastAt);
  if (a && b) return a === b ? a : `${a}–${b}`;
  return a || b || "Chưa có lịch";
};

const isClassCleared = (cls) => cls?.paymentStatus === "paid" && Number(cls?.remainingAmount || 0) === 0;

export default function AdminTeacherSalaryPage() {
  const [data, setData] = useState({ kpis: null, classKpis: null, teachers: [], classPayrolls: [] });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [rateStatus, setRateStatus] = useState("all"); // all | assigned | unassigned
  const [paymentStatus, setPaymentStatus] = useState("all"); // all | pending | processing | partial | paid | hold
  const [payrollViewMode, setPayrollViewMode] = useState("teachers"); // teachers | classes
  const [payoutViewTab, setPayoutViewTab] = useState("unpaid"); // unpaid | paid | all
  const [exportFrom, setExportFrom] = useState("");
  const [exportTo, setExportTo] = useState("");
  const [activeSection, setActiveSection] = useState("payroll"); // payroll | attendance | aws_cost | biometrics
  const [pendingFaceCount, setPendingFaceCount] = useState(0);

  // In-page drill-down state (NO nested tables / NO cramped modal!)
  const [selectedTeacherId, setSelectedTeacherId] = useState(null);
  const [selectedClassId, setSelectedClassId] = useState(null);
  const [teacherDetail, setTeacherDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Base rate edit modal
  const [editingTeacher, setEditingTeacher] = useState(null);
  const [hourlyRateInput, setHourlyRateInput] = useState("");
  const [submittingRate, setSubmittingRate] = useState(false);

  // Class rate override modal
  const [editingClassRate, setEditingClassRate] = useState(null);
  const [classRateInput, setClassRateInput] = useState("");
  const [submittingClassRate, setSubmittingClassRate] = useState(false);

  // Session edit modal
  const [editingSession, setEditingSession] = useState(null);
  const [sessionHoursInput, setSessionHoursInput] = useState("");
  const [sessionStatusInput, setSessionStatusInput] = useState("ended");
  const [submittingSession, setSubmittingSession] = useState(false);

  // Face attendance photo preview & override busy state
  const [facePreviewSession, setFacePreviewSession] = useState(null);
  const [overridingSessionId, setOverridingSessionId] = useState(null);

  // Per-teacher & bulk salary visibility lock state
  const [togglingVisibilityId, setTogglingVisibilityId] = useState(null);
  const [bulkTogglingVisibility, setBulkTogglingVisibility] = useState(false);

  const loadSalaries = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetchAdminTeacherSalaries({ search, rateStatus, paymentStatus: "all" });
      setData(response?.data || { kpis: null, classKpis: null, teachers: [], classPayrolls: [] });
    } catch (error) {
      console.error("Error loading teacher salaries:", error);
      toast.error(error?.message || "Không thể tải danh sách lương giảng viên");
    } finally {
      setLoading(false);
    }
  }, [search, rateStatus]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadSalaries();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadSalaries]);

  const loadDetailData = useCallback(async (teacherId) => {
    if (!teacherId) return;
    setLoadingDetail(true);
    try {
      const res = await fetchAdminTeacherSalaryDetail(teacherId);
      setTeacherDetail(res?.data || null);
    } catch (error) {
      console.error("Error loading teacher detail:", error);
      toast.error(error?.message || "Không thể tải chi tiết lương giảng viên");
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const handleOpenTeacherClasses = (teacherId, initialClassId = null) => {
    setSelectedTeacherId(teacherId);
    setSelectedClassId(initialClassId);
    setTeacherDetail(null);
    loadDetailData(teacherId);
  };

  const handleBackToList = () => {
    setSelectedTeacherId(null);
    setSelectedClassId(null);
    setTeacherDetail(null);
  };

  const handleRefreshDetailAndOverview = useCallback(async () => {
    await Promise.all([
      selectedTeacherId ? loadDetailData(selectedTeacherId) : Promise.resolve(),
      loadSalaries(),
    ]);
  }, [selectedTeacherId, loadDetailData, loadSalaries]);

  const handleToggleTeacherSalaryVisibility = async (teacher) => {
    if (!teacher || teacher.role === "admin" || togglingVisibilityId) return;
    const nextVisible = !teacher.salaryVisibleToTeacher;
    setTogglingVisibilityId(teacher.id);
    try {
      const res = await updateTeacherSalaryVisibility(teacher.id, nextVisible);
      toast.success(res?.message || (nextVisible ? "Đã mở bảng lương cho GV xem" : "Đã tạm khóa bảng lương GV"));
      await handleRefreshDetailAndOverview();
    } catch (error) {
      toast.error(error?.message || "Không thể cập nhật trạng thái mở/khóa bảng lương");
    } finally {
      setTogglingVisibilityId(null);
    }
  };

  const handleBulkSalaryVisibility = async (visible) => {
    if (bulkTogglingVisibility) return;
    const confirmed = window.confirm(
      visible
        ? "Mở quyền xem bảng lương tổng kết cho TẤT CẢ giảng viên?"
        : "Tạm khóa bảng lương đối với TẤT CẢ giảng viên (chỉ Admin xem được)?",
    );
    if (!confirmed) return;
    setBulkTogglingVisibility(true);
    try {
      const res = await bulkUpdateTeacherSalaryVisibility({ visible });
      toast.success(res?.message || (visible ? "Đã mở bảng lương cho tất cả giảng viên" : "Đã khóa bảng lương tất cả giảng viên"));
      await handleRefreshDetailAndOverview();
    } catch (error) {
      toast.error(error?.message || "Không thể cập nhật hàng loạt quyền xem bảng lương");
    } finally {
      setBulkTogglingVisibility(false);
    }
  };

  const handleOpenEditModal = (teacher) => {
    setEditingTeacher(teacher);
    setHourlyRateInput(String(teacher.hourlyRate || 0));
  };

  const handleFaceAttendanceOverride = async (sess, decision) => {
    if (!selectedTeacherId) return;
    let note = "";
    if (decision === "approved" || decision === "rejected") {
      const promptLabel =
        decision === "approved"
          ? "Ghi chú duyệt tính lương cho buổi này (tùy chọn):"
          : "Nhập lý do từ chối tính lương buổi này:";
      const entered = window.prompt(promptLabel, "");
      if (entered === null) return;
      note = entered;
    }

    try {
      setOverridingSessionId(sess.id);
      const res = await overrideAdminSessionFaceAttendance(sess.id, selectedTeacherId, {
        decision,
        note,
      });
      toast.success(res?.message || "Đã cập nhật trạng thái chấm công tính lương");
      await handleRefreshDetailAndOverview();
    } catch (error) {
      toast.error(error?.message || "Không thể cập nhật trạng thái chấm công");
    } finally {
      setOverridingSessionId(null);
    }
  };

  const handleSaveHourlyRate = async (e) => {
    e.preventDefault();
    if (!editingTeacher) return;

    const rateNum = Number(String(hourlyRateInput).replace(/\D/g, ""));
    if (!Number.isFinite(rateNum) || rateNum < 0) {
      toast.error("Vui lòng nhập mức lương hợp lệ.");
      return;
    }

    setSubmittingRate(true);
    try {
      await updateTeacherHourlyRate(editingTeacher.id, rateNum);
      toast.success(
        `Đã gán mức lương ${rateNum.toLocaleString("vi-VN")} ₫/giờ cho ${editingTeacher.fullName || editingTeacher.username}.`,
      );
      setEditingTeacher(null);
      await handleRefreshDetailAndOverview();
    } catch (error) {
      console.error("Error updating hourly rate:", error);
      toast.error(error?.message || "Không thể cập nhật mức lương");
    } finally {
      setSubmittingRate(false);
    }
  };

  const handleOpenClassRateModal = (cls) => {
    setEditingClassRate(cls);
    setClassRateInput(
      cls.teacherClassRateOverride
        ? String(cls.teacherClassRateOverride)
        : String(cls.effectiveHourlyRate || 0),
    );
  };

  const handleSaveClassRate = async (e, resetToDefault = false) => {
    if (e) e.preventDefault();
    if (!editingClassRate || !teacherDetail?.teacher) return;

    let targetRate = null;
    if (!resetToDefault) {
      const num = Number(String(classRateInput).replace(/\D/g, ""));
      if (!Number.isFinite(num) || num < 0) {
        toast.error("Vui lòng nhập mức thù lao hợp lệ.");
        return;
      }
      targetRate = num;
    }

    setSubmittingClassRate(true);
    try {
      await updateTeacherClassHourlyRate(
        teacherDetail.teacher.id,
        editingClassRate.classId,
        targetRate,
      );
      toast.success(
        resetToDefault
          ? `Đã khôi phục đơn giá mặc định cho lớp ${editingClassRate.code}.`
          : `Đã cập nhật đơn giá ${targetRate.toLocaleString("vi-VN")} ₫/giờ cho lớp ${editingClassRate.code}.`,
      );
      setEditingClassRate(null);
      await handleRefreshDetailAndOverview();
    } catch (error) {
      console.error("Error updating class hourly rate:", error);
      toast.error(error?.message || "Không thể cập nhật mức lương cho lớp");
    } finally {
      setSubmittingClassRate(false);
    }
  };

  const handleOpenSessionModal = (session) => {
    setEditingSession(session);
    setSessionHoursInput(String(session.durationHours || 2.0));
    setSessionStatusInput(session.status || (session.isCompleted ? "ended" : "scheduled"));
  };

  const handleSaveSession = async (e) => {
    e.preventDefault();
    if (!editingSession || !teacherDetail?.teacher) return;

    const numH = Number(sessionHoursInput);
    if (!Number.isFinite(numH) || numH <= 0 || numH > 16) {
      toast.error("Số giờ của buổi học phải từ 0.25h đến 16h.");
      return;
    }

    setSubmittingSession(true);
    try {
      if (sessionStatusInput === "cancelled") {
        const reason = window.prompt(
          "Nhập lý do hủy buổi học (giáo trình sẽ tự dồn sang buổi tiếp theo):",
          "Giáo viên bận",
        );
        if (!reason?.trim()) {
          setSubmittingSession(false);
          return;
        }
        await cancelLiveSession({ sessionId: editingSession.id, reason: reason.trim() });
      } else {
        await updateSessionSalaryParameters(editingSession.id, {
          durationHours: numH,
          status: sessionStatusInput,
        });
      }
      toast.success(
        sessionStatusInput === "cancelled"
          ? `Đã hủy buổi "${editingSession.title}", không tính lương và cập nhật lại lịch.`
          : `Đã cập nhật buổi học "${editingSession.title}" (${numH}h).`,
      );
      setEditingSession(null);
      await handleRefreshDetailAndOverview();
    } catch (error) {
      console.error("Error updating session parameters:", error);
      toast.error(error?.message || "Không thể cập nhật thông số buổi học");
    } finally {
      setSubmittingSession(false);
    }
  };

  const handleToggleSessionStatus = async (session) => {
    if (!teacherDetail?.teacher) return;
    const nextStatus = session.isCompleted ? "scheduled" : "ended";
    try {
      await updateSessionSalaryParameters(session.id, { status: nextStatus });
      toast.success(
        nextStatus === "ended"
          ? `Đã đánh dấu hoàn thành buổi "${session.title}" (+${formatVnd(session.projectedAmount)})`
          : `Đã chuyển buổi "${session.title}" về chưa diễn ra`,
      );
      await handleRefreshDetailAndOverview();
    } catch (error) {
      console.error("Error toggling session status:", error);
      toast.error(error?.message || "Không thể chuyển trạng thái buổi học");
    }
  };

  const kpis = data.kpis || {
    totalTeachersCount: 0,
    assignedHourlyRateCount: 0,
    unassignedHourlyRateCount: 0,
    totalAccruedSalary: 0,
    totalNetSalary: 0,
    totalPaidAmount: 0,
    totalRemainingDebt: 0,
    totalProjectedSalary: 0,
    totalCompletedHours: 0,
    totalCompletedSessions: 0,
    paidCount: 0,
    partialCount: 0,
    pendingCount: 0,
    salaryVisibleCount: 0,
    nonAdminTeachersCount: 0,
  };

  const classKpis = data.classKpis || {
    totalClassPayrollsCount: 0,
    unpaidClassesCount: 0,
    paidClassesCount: 0,
    partialClassesCount: 0,
    pendingClassesCount: 0,
    totalUnpaidRemainingDebt: 0,
    totalPaidClassesAmount: 0,
    totalClassAccruedSalary: 0,
  };

  const { unpaidTeachers, paidTeachers, displayedTeachers } = useMemo(() => {
    const all = data.teachers || [];
    const hasUnpaid = (t) => {
      if ((t.classes || []).length > 0) return Number(t.unpaidClassesCount || 0) > 0;
      return t.paymentStatus !== "paid" || Number(t.remainingAmount || 0) > 0;
    };
    const unpaid = all.filter(hasUnpaid);
    const paid = all.filter((t) => !hasUnpaid(t));
    const base = payoutViewTab === "unpaid" ? unpaid : payoutViewTab === "paid" ? paid : all;
    const filtered = base.filter((t) => {
      if (!paymentStatus || paymentStatus === "all") return true;
      if ((t.classes || []).length > 0) {
        return t.classes.some((c) => c.paymentStatus === paymentStatus);
      }
      return t.paymentStatus === paymentStatus;
    });
    return { unpaidTeachers: unpaid, paidTeachers: paid, displayedTeachers: filtered };
  }, [data.teachers, payoutViewTab, paymentStatus]);

  const { unpaidClassRows, paidClassRows, displayedClassRows } = useMemo(() => {
    const all = data.classPayrolls || [];
    const unpaid = all.filter((c) => !isClassCleared(c));
    const paid = all.filter((c) => isClassCleared(c));
    const base = payoutViewTab === "unpaid" ? unpaid : payoutViewTab === "paid" ? paid : all;
    const filtered = base.filter((c) => {
      if (!paymentStatus || paymentStatus === "all") return true;
      return c.paymentStatus === paymentStatus;
    });
    return { unpaidClassRows: unpaid, paidClassRows: paid, displayedClassRows: filtered };
  }, [data.classPayrolls, payoutViewTab, paymentStatus]);

  const renderPaymentBadge = (status) => {
    switch (status) {
      case "paid":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
            <FiCheck className="h-3 w-3" /> Đã thanh toán
          </span>
        );
      case "partial":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300">
            <FiClock className="h-3 w-3" /> Trả 1 phần (còn nợ)
          </span>
        );
      case "processing":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-sky-300">
            <FiClock className="h-3 w-3" /> Đang xử lý
          </span>
        );
      case "hold":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300">
            <FiAlertCircle className="h-3 w-3" /> Tạm giữ
          </span>
        );
      case "pending":
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
            <FiClock className="h-3 w-3" /> Chưa thanh toán
          </span>
        );
    }
  };

  return (
    <div className="min-w-0 space-y-5 pb-12">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-[#102f63] dark:text-white">
            Lương &amp; chấm công giảng viên
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Quản lý lương <strong>tách riêng từng lớp học</strong> — lớp cũ đã quyết toán tách biệt hoàn toàn khỏi lớp mới.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={adminTeacherSalariesExportUrl({
              format: "xlsx",
              scope: "full",
              from: exportFrom,
              to: exportTo,
              search,
              rateStatus,
              paymentStatus,
            })}
            download
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"
            title="Xuất Excel 3 sheet: Lương tách từng lớp + Tổng hợp GV + Chi tiết buổi & chấm công"
          >
            <FiDownload className="h-3.5 w-3.5" />
            <span>Xuất Excel (tách lớp)</span>
          </a>
          <a
            href={adminTeacherSalariesExportUrl({
              format: "csv",
              scope: "classes",
              from: exportFrom,
              to: exportTo,
              search,
              rateStatus,
              paymentStatus,
            })}
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title="Xuất CSV bảng lương tách theo từng lớp"
          >
            <FiDownload className="h-3.5 w-3.5" />
            <span>CSV theo lớp</span>
          </a>
          <button
            type="button"
            onClick={loadSalaries}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards — Separated clearly between Unpaid Classes vs Paid Classes */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="min-w-0 rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 p-3.5 sm:p-4 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Công nợ lớp chưa trả
            </span>
            <span className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl ${
              Number(classKpis.totalUnpaidRemainingDebt || 0) > 0
                ? "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"
                : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400"
            }`}>
              <FiTrendingUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </span>
          </div>
          <p className={`mt-2 truncate font-mono text-base sm:text-xl font-black tabular-nums ${
            Number(classKpis.totalUnpaidRemainingDebt || 0) > 0
              ? "text-rose-600 dark:text-rose-400"
              : "text-emerald-600 dark:text-emerald-400"
          }`}>
            {formatVnd(classKpis.totalUnpaidRemainingDebt)}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {classKpis.unpaidClassesCount} lớp cần thanh toán
            {classKpis.partialClassesCount > 0 ? ` (${classKpis.partialClassesCount} trả 1 phần)` : ""}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 p-3.5 sm:p-4 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Lớp đã thanh toán xong
            </span>
            <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <FiCheckCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </span>
          </div>
          <p className="mt-2 truncate font-mono text-base sm:text-xl font-black tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatVnd(classKpis.totalPaidClassesAmount)}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {classKpis.paidClassesCount} / {classKpis.totalClassPayrollsCount} lớp đã tất toán sạch
          </p>
        </div>

        <div className="min-w-0 rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 p-3.5 sm:p-4 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Thù lao dạy học
            </span>
            <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-sky-400">
              <FiDollarSign className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </span>
          </div>
          <p className="mt-2 truncate font-mono text-base sm:text-xl font-black tabular-nums text-[#102f63] dark:text-white">
            {formatVnd(kpis.totalAccruedSalary)}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {kpis.totalCompletedSessions} buổi ({kpis.totalCompletedHours}h)
          </p>
        </div>

        <div className="min-w-0 rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 p-3.5 sm:p-4 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Gán đơn giá GV
            </span>
            <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <FiUsers className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1 font-mono">
            <span className="text-base sm:text-xl font-black tabular-nums text-slate-900 dark:text-white">
              {kpis.assignedHourlyRateCount}
            </span>
            <span className="truncate text-[11px] font-bold text-slate-400">
              / {kpis.totalTeachersCount} GV
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px]">
            {kpis.unassignedHourlyRateCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                <FiAlertCircle className="h-3 w-3 shrink-0" /> {kpis.unassignedHourlyRateCount} chưa gán
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                <FiCheckCircle className="h-3 w-3 shrink-0" /> Đã gán đầy đủ
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Section Switcher Tabs */}
      <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white/90 p-1.5 dark:border-slate-800 dark:bg-slate-900/90">
        <button
          type="button"
          onClick={() => setActiveSection("payroll")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            activeSection === "payroll"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <FiDollarSign className="h-3.5 w-3.5" />
          <span>Bảng lương &amp; quyết toán</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("attendance")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            activeSection === "attendance"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <FiClock className="h-3.5 w-3.5" />
          <span>Báo cáo chấm công</span>
          {(kpis.totalAttendancePendingSessions || 0) > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                activeSection === "attendance"
                  ? "bg-white text-blue-700"
                  : "bg-amber-500 text-white"
              }`}
            >
              {kpis.totalAttendancePendingSessions}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("aws_cost")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            activeSection === "aws_cost"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <FiCpu className="h-3.5 w-3.5" />
          <span>Chi phí AWS chấm công</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("biometrics")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            activeSection === "biometrics"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <FiShield className="h-3.5 w-3.5" />
          <span>Khuôn mặt giảng viên</span>
          {pendingFaceCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                activeSection === "biometrics"
                  ? "bg-white text-blue-700"
                  : "bg-amber-500 text-white"
              }`}
            >
              {pendingFaceCount}
            </span>
          )}
        </button>
      </div>

      {/* Attendance Report Panel */}
      {activeSection === "attendance" && (
        <AdminAttendanceLogsPanel
          teachers={data.teachers || []}
          from={exportFrom}
          to={exportTo}
          onFromChange={setExportFrom}
          onToChange={setExportTo}
          onUpdated={loadSalaries}
        />
      )}

      {/* AWS Attendance Cost Panel */}
      {activeSection === "aws_cost" && (
        <AdminAwsAttendanceCostPanel teachers={data.teachers || []} />
      )}

      {/* Biometrics Panel */}
      <div className={activeSection === "biometrics" ? "block" : "hidden"}>
        <AdminTeacherFaceEnrollmentsPanel
          onEnrollmentReviewed={loadSalaries}
          onPendingCountChange={setPendingFaceCount}
        />
      </div>

      {/* Payroll Section */}
      {activeSection === "payroll" && (
        selectedTeacherId ? (
          /* IN-PAGE DRILL-DOWN: TEACHER -> SEPARATED CLASSES -> SINGLE CLASS DETAIL */
          <AdminTeacherClassPayrollView
            teacherDetail={teacherDetail}
            loadingDetail={loadingDetail}
            selectedClassId={selectedClassId}
            onSelectClassId={setSelectedClassId}
            onBackToList={handleBackToList}
            onRefresh={handleRefreshDetailAndOverview}
            exportFrom={exportFrom}
            exportTo={exportTo}
            renderPaymentBadge={renderPaymentBadge}
            onOpenEditTeacherRate={handleOpenEditModal}
            onOpenClassRateModal={handleOpenClassRateModal}
            onOpenSessionModal={handleOpenSessionModal}
            onToggleSessionStatus={handleToggleSessionStatus}
            onFaceAttendanceOverride={handleFaceAttendanceOverride}
            onOpenFacePreview={setFacePreviewSession}
            overridingSessionId={overridingSessionId}
            onToggleTeacherVisibility={handleToggleTeacherSalaryVisibility}
            togglingVisibilityId={togglingVisibilityId}
          />
        ) : (
          <div className="space-y-4">
            {/* End-of-Term Salary Visibility Lock Banner */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/75 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/50 dark:bg-amber-950/25">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  {(kpis.salaryVisibleCount || 0) > 0 ? <FiUnlock className="h-4 w-4" /> : <FiLock className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-black text-slate-900 dark:text-white">
                    Kiểm soát hiển thị bảng lương cho Giảng viên:{" "}
                    <span className={(kpis.salaryVisibleCount || 0) > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-300"}>
                      {(kpis.salaryVisibleCount || 0) > 0
                        ? `Đang mở cho ${kpis.salaryVisibleCount}/${kpis.nonAdminTeachersCount || 0} giảng viên`
                        : "Đang khóa toàn bộ (chỉ Admin xem được)"}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                    Mặc định giảng viên không thấy bảng lương. Khi tổng kết cuối khóa/cuối lớp, bật ở cột <strong>Hiển thị GV</strong> để mở cho từng giảng viên.
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkTogglingVisibility || (kpis.nonAdminTeachersCount || 0) === 0}
                  onClick={() => handleBulkSalaryVisibility(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  <FiUnlock className="h-3.5 w-3.5" />
                  <span>Mở tất cả GV</span>
                </button>
                <button
                  type="button"
                  disabled={bulkTogglingVisibility || (kpis.salaryVisibleCount || 0) === 0}
                  onClick={() => handleBulkSalaryVisibility(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/80 dark:bg-slate-900 dark:text-amber-300"
                >
                  <FiLock className="h-3.5 w-3.5" />
                  <span>Khóa tất cả GV</span>
                </button>
              </div>
            </div>

            {/* View Mode + Payment Status Sub-Tabs Bar */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white/95 p-2.5 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900/95">
              {/* Left: Primary View Mode Toggle (By Teacher vs Flat Per-Class) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700 dark:bg-slate-800/80">
                  <button
                    type="button"
                    onClick={() => setPayrollViewMode("teachers")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      payrollViewMode === "teachers"
                        ? "bg-white text-[#102f63] shadow-xs dark:bg-slate-900 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    <FiUsers className="h-3.5 w-3.5" />
                    <span>Theo giảng viên ({(data.teachers || []).length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayrollViewMode("classes")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      payrollViewMode === "classes"
                        ? "bg-white text-[#102f63] shadow-xs dark:bg-slate-900 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    <FiLayers className="h-3.5 w-3.5" />
                    <span>Bảng tách từng lớp ({(data.classPayrolls || []).length})</span>
                  </button>
                </div>

                <span className="hidden h-5 w-px bg-slate-200 sm:inline-block dark:bg-slate-700" />

                {/* Payment Filter Tabs */}
                <button
                  type="button"
                  onClick={() => {
                    setPayoutViewTab("unpaid");
                    setPaymentStatus("all");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    payoutViewTab === "unpaid"
                      ? "bg-amber-500 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <FiClock className="h-3.5 w-3.5" />
                  <span>Cần thanh toán &amp; Đang nợ</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                    payoutViewTab === "unpaid"
                      ? "bg-white text-amber-700"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                  }`}>
                    {payrollViewMode === "classes" ? unpaidClassRows.length : unpaidTeachers.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPayoutViewTab("paid");
                    setPaymentStatus("all");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    payoutViewTab === "paid"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <FiCheckCircle className="h-3.5 w-3.5" />
                  <span>Đã thanh toán xong</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                    payoutViewTab === "paid"
                      ? "bg-white text-emerald-700"
                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                  }`}>
                    {payrollViewMode === "classes" ? paidClassRows.length : paidTeachers.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPayoutViewTab("all")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    payoutViewTab === "all"
                      ? "bg-slate-800 text-white shadow-xs dark:bg-slate-200 dark:text-slate-900"
                      : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                  }`}
                >
                  <span>
                    Tất cả ({payrollViewMode === "classes" ? (data.classPayrolls || []).length : (data.teachers || []).length})
                  </span>
                </button>
              </div>

              <span className="px-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {payrollViewMode === "teachers"
                  ? "Nhấn vào giảng viên hoặc từng thẻ lớp để mở bảng tính riêng từng lớp."
                  : "Mỗi dòng là 1 lớp độc lập — lớp cũ và lớp mới hoàn toàn tách biệt."}
              </span>
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white/90 p-3 md:flex-row md:items-center md:justify-between dark:border-slate-800 dark:bg-slate-900/90">
              <div className="relative w-full md:w-72">
                <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm tên, email giảng viên..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-9 pr-3 py-2 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={rateStatus}
                  onChange={(e) => setRateStatus(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
                >
                  <option value="all">Tất cả đơn giá</option>
                  <option value="assigned">Đã gán lương (&gt; 0đ)</option>
                  <option value="unassigned">Chưa gán lương (0đ)</option>
                </select>

                <select
                  value={paymentStatus}
                  onChange={(e) => {
                    const nextStatus = e.target.value;
                    setPaymentStatus(nextStatus);
                    if (nextStatus === "paid") setPayoutViewTab("paid");
                    else if (["pending", "processing", "partial", "hold"].includes(nextStatus)) {
                      setPayoutViewTab("unpaid");
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
                >
                  <option value="all">Tất cả thanh toán</option>
                  <option value="pending">Chưa thanh toán</option>
                  <option value="processing">Đang xử lý</option>
                  <option value="partial">Trả 1 phần (còn nợ)</option>
                  <option value="paid">Đã thanh toán</option>
                  <option value="hold">Tạm giữ</option>
                </select>

                <div
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800/80"
                  title="Chọn khoảng ngày cho file xuất Excel/CSV"
                >
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Kỳ xuất:</span>
                  <input
                    type="date"
                    value={exportFrom}
                    onChange={(e) => setExportFrom(e.target.value)}
                    aria-label="Từ ngày"
                    className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
                  />
                  <span className="text-slate-400">→</span>
                  <input
                    type="date"
                    value={exportTo}
                    onChange={(e) => setExportTo(e.target.value)}
                    aria-label="Đến ngày"
                    className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
                  />
                  {(exportFrom || exportTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setExportFrom("");
                        setExportTo("");
                      }}
                      className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                      title="Xóa lọc ngày"
                    >
                      <FiX className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* ===============================================================
                TABLE MODE 1: THEO GIẢNG VIÊN (KHÔNG GỘP LỒNG LỚP CŨ & MỚI)
               =============================================================== */}
            {payrollViewMode === "teachers" ? (
              <div className="rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800 text-left text-xs">
                    <thead className="bg-slate-50/90 dark:bg-slate-800/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2.5 pl-4">Giảng viên</th>
                        <th className="px-3 py-2.5 text-center">Đơn giá cơ bản</th>
                        <th className="px-3 py-2.5">Các lớp phụ trách (tách rõ)</th>
                        <th className="px-3 py-2.5 text-right">Còn nợ (lớp chưa trả)</th>
                        <th className="px-3 py-2.5 text-right">Đã trả xong (lớp cũ)</th>
                        <th className="px-3 py-2.5 text-center">Hiển thị GV</th>
                        <th className="px-3 py-2.5 pr-4 text-right">Thao tác</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {loading ? (
                        <tr>
                          <td colSpan={7} className="py-12">
                            <Loading loading={true} text="Đang tải danh sách giảng viên..." fullScreen={false} />
                          </td>
                        </tr>
                      ) : displayedTeachers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-slate-400 dark:text-slate-500">
                            {payoutViewTab === "unpaid"
                              ? "Không có giảng viên nào có lớp đang chờ thanh toán."
                              : payoutViewTab === "paid"
                                ? "Chưa có giảng viên nào đã tất toán toàn bộ các lớp."
                                : "Không tìm thấy giảng viên nào phù hợp."}
                          </td>
                        </tr>
                      ) : (
                        displayedTeachers.map((t) => {
                          const roleBadge =
                            t.role === "admin"
                              ? "bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/70"
                              : "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70";
                          const tClasses = t.classes || [];
                          const unpaidCount = Number(t.unpaidClassesCount ?? tClasses.filter((c) => !isClassCleared(c)).length);
                          const paidCountCls = Number(t.paidClassesCount ?? tClasses.filter((c) => isClassCleared(c)).length);
                          const unpaidDebt = Number(t.unpaidClassesRemainingAmount ?? t.remainingAmount ?? 0);
                          const paidTotal = Number(t.paidClassesTotalAmount ?? 0);

                          return (
                            <tr
                              key={t.id}
                              onClick={() => handleOpenTeacherClasses(t.id, null)}
                              className="cursor-pointer transition hover:bg-blue-50/40 dark:hover:bg-slate-800/50"
                            >
                              <td className="px-3 py-3 pl-4">
                                <div className="flex items-center gap-2.5 min-w-[200px]">
                                  <img
                                    src={
                                      t.avatarUrl ||
                                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${t.username || "Teacher"}`
                                    }
                                    alt=""
                                    className="h-9 w-9 shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover dark:border-slate-700 dark:bg-slate-800"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <p className="truncate font-bold text-slate-900 dark:text-white text-xs sm:text-sm max-w-[165px]">
                                        {t.fullName || t.username}
                                      </p>
                                      <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase ${roleBadge}`}>
                                        {t.role === "admin" ? "Admin" : "GV"}
                                      </span>
                                    </div>
                                    <p className="truncate font-mono text-[11px] text-slate-400 max-w-[210px]">
                                      @{t.username} · {t.email}
                                    </p>
                                  </div>
                                </div>
                              </td>

                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                {t.hourlyRate > 0 ? (
                                  <span className="inline-flex items-center rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300">
                                    {formatVnd(t.hourlyRate)}/h
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300">
                                    Chưa gán
                                  </span>
                                )}
                              </td>

                              {/* Separated Class Chips — NO merging! */}
                              <td className="px-3 py-3 min-w-[280px]">
                                {tClasses.length === 0 ? (
                                  <span className="text-[11px] italic text-slate-400">Chưa phụ trách lớp nào</span>
                                ) : (
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {unpaidCount > 0 && (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                          <FiClock className="h-2.5 w-2.5" /> {unpaidCount} lớp chưa xong
                                        </span>
                                      )}
                                      {paidCountCls > 0 && (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                          <FiCheck className="h-2.5 w-2.5" /> {paidCountCls} lớp đã trả xong
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {tClasses.slice(0, 4).map((cls) => {
                                        const cleared = isClassCleared(cls);
                                        return (
                                          <button
                                            key={cls.classId}
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenTeacherClasses(t.id, cls.classId);
                                            }}
                                            title={`Mở riêng lớp ${cls.code}: ${cls.title} (${cls.completedSessions}/${cls.totalSessions} buổi · Còn nợ ${formatVnd(cls.remainingAmount)})`}
                                            className={`inline-flex max-w-[200px] items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                                              cleared
                                                ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                                                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-600"
                                            }`}
                                          >
                                            <span className="font-mono text-[9.5px] font-black opacity-75">{cls.code}</span>
                                            <span className="truncate">{cls.title}</span>
                                            {cleared ? (
                                              <FiCheckCircle className="h-3 w-3 shrink-0 text-emerald-600" />
                                            ) : (
                                              <span className="shrink-0 font-mono text-[9.5px] font-bold text-rose-600 dark:text-rose-400">
                                                · {formatVnd(cls.remainingAmount)}
                                              </span>
                                            )}
                                          </button>
                                        );
                                      })}
                                      {tClasses.length > 4 && (
                                        <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                          +{tClasses.length - 4} lớp khác
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </td>

                              <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                                {unpaidCount === 0 && tClasses.length > 0 ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                    <FiCheckCircle className="h-3.5 w-3.5" /> 0 ₫ (Sạch nợ)
                                  </span>
                                ) : (
                                  <>
                                    <p className={`text-xs font-black ${unpaidDebt > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-500"}`}>
                                      {formatVnd(unpaidDebt)}
                                    </p>
                                    <span className="text-[10px] font-sans text-slate-400">
                                      {unpaidCount > 0 ? `Từ ${unpaidCount} lớp chưa xong` : "Chưa phát sinh"}
                                    </span>
                                  </>
                                )}
                              </td>

                              <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                                <p className={`text-xs font-bold ${paidTotal > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`}>
                                  {formatVnd(paidTotal)}
                                </p>
                                <span className="text-[10px] font-sans text-slate-400">
                                  {paidCountCls} lớp đã tất toán
                                </span>
                              </td>

                              <td
                                className="px-3 py-3 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {t.role === "admin" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:border-purple-800/70 dark:bg-purple-950/50 dark:text-purple-300">
                                    Quyền Admin
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={togglingVisibilityId === t.id}
                                    onClick={() => handleToggleTeacherSalaryVisibility(t)}
                                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold transition disabled:opacity-60 ${
                                      t.salaryVisibleToTeacher
                                        ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300"
                                        : "border-slate-200 bg-slate-100 text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                    }`}
                                  >
                                    {t.salaryVisibleToTeacher ? (
                                      <>
                                        <FiUnlock className="h-3 w-3 shrink-0" />
                                        <span>Đang mở</span>
                                      </>
                                    ) : (
                                      <>
                                        <FiLock className="h-3 w-3 shrink-0" />
                                        <span>Đang khóa</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </td>

                              <td
                                className="px-3 py-3 pr-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenTeacherClasses(t.id, null)}
                                    className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-blue-700"
                                  >
                                    <span>Xem các lớp</span>
                                    <FiChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                  <a
                                    href={adminTeacherSalariesExportUrl({
                                      format: "xlsx",
                                      scope: "full",
                                      teacherId: t.id,
                                      from: exportFrom,
                                      to: exportTo,
                                    })}
                                    download
                                    className="rounded-xl border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300"
                                    title="Xuất Excel tách lớp của giảng viên này"
                                  >
                                    <FiDownload className="h-3.5 w-3.5" />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditModal(t)}
                                    className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                                    title="Gán đơn giá cơ bản theo giờ"
                                  >
                                    <FiEdit2 className="h-3.5 w-3.5" />
                                  </button>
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
            ) : (
              /* ===============================================================
                 TABLE MODE 2: BẢNG PHẲNG TÁCH TỪNG LỚP (1 DÒNG = 1 LỚP × 1 GV)
                 =============================================================== */
              <div className="rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800 text-left text-xs">
                    <thead className="bg-slate-50/90 dark:bg-slate-800/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2.5 pl-4">Lớp học (tách riêng)</th>
                        <th className="px-3 py-2.5">Giảng viên</th>
                        <th className="px-3 py-2.5 text-center">Đơn giá lớp</th>
                        <th className="px-3 py-2.5 text-center">Tiến độ &amp; Giờ</th>
                        <th className="px-3 py-2.5 text-right">Lương dạy</th>
                        <th className="px-3 py-2.5 text-right">Thưởng / Phạt</th>
                        <th className="px-3 py-2.5 text-right">Thực lĩnh / Còn nợ</th>
                        <th className="px-3 py-2.5 text-center">Trạng thái lớp</th>
                        <th className="px-3 py-2.5 pr-4 text-right">Thao tác</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {loading ? (
                        <tr>
                          <td colSpan={9} className="py-12">
                            <Loading loading={true} text="Đang tải bảng lương từng lớp..." fullScreen={false} />
                          </td>
                        </tr>
                      ) : displayedClassRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-12 text-center text-slate-400 dark:text-slate-500">
                            {payoutViewTab === "unpaid"
                              ? "Sạch công nợ! Không có lớp nào đang chờ thanh toán."
                              : payoutViewTab === "paid"
                                ? "Chưa có lớp nào ở mục Đã thanh toán xong."
                                : "Không tìm thấy lớp học nào phù hợp."}
                          </td>
                        </tr>
                      ) : (
                        displayedClassRows.map((cp) => {
                          const adjustNet = Number(cp.bonusAmount || 0) - Number(cp.deductionAmount || 0);
                          const cleared = isClassCleared(cp);

                          return (
                            <tr
                              key={`${cp.teacherId}-${cp.classId}`}
                              onClick={() => handleOpenTeacherClasses(cp.teacherId, cp.classId)}
                              className={`cursor-pointer transition ${
                                cleared
                                  ? "bg-emerald-50/20 hover:bg-emerald-50/50 dark:bg-emerald-950/10 dark:hover:bg-emerald-950/25"
                                  : "hover:bg-blue-50/40 dark:hover:bg-slate-800/50"
                              }`}
                            >
                              <td className="px-3 py-3 pl-4 min-w-[220px]">
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-black text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-sky-300">
                                      {cp.code}
                                    </span>
                                    <p className="truncate font-bold text-slate-900 dark:text-white max-w-[190px]">
                                      {cp.title}
                                    </p>
                                  </div>
                                  <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400 max-w-[240px]">
                                    {cp.courseTitle} ·{" "}
                                    <span className="inline-flex items-center gap-0.5 font-mono">
                                      <FiCalendar className="h-2.5 w-2.5" />
                                      {formatShortDateRange(cp.firstSessionAt, cp.lastSessionAt)}
                                    </span>
                                  </p>
                                </div>
                              </td>

                              <td className="px-3 py-3 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <img
                                    src={
                                      cp.teacherAvatarUrl ||
                                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${cp.teacherUsername || "Teacher"}`
                                    }
                                    alt=""
                                    className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate font-bold text-slate-900 dark:text-white max-w-[140px]">
                                      {cp.teacherName}
                                    </p>
                                    <p className="text-[10px] text-slate-400">
                                      {cp.teachingRole === "lead" ? "GV chính" : "Trợ giảng"}
                                    </p>
                                  </div>
                                </div>
                              </td>

                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                  {formatVnd(cp.effectiveHourlyRate)}/h
                                </span>
                                {cp.hasCustomRate && (
                                  <span className="ml-1 rounded bg-amber-100 px-1 py-0.2 text-[9px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                    Riêng
                                  </span>
                                )}
                              </td>

                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                <p className="font-bold text-slate-900 dark:text-white">
                                  {cp.completedSessions}/{cp.totalSessions} buổi ({cp.progressPct}%)
                                </p>
                                <p className="font-mono text-[10px] text-slate-400">
                                  {cp.completedHours}h / {cp.totalHours}h
                                </p>
                              </td>

                              <td className="px-3 py-3 text-right font-mono font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {formatVnd(cp.accruedSalary)}
                              </td>

                              <td className="px-3 py-3 text-right font-mono text-[11px] whitespace-nowrap">
                                {adjustNet > 0 ? (
                                  <span className="font-bold text-emerald-600 dark:text-emerald-400">+{formatVnd(adjustNet)}</span>
                                ) : adjustNet < 0 ? (
                                  <span className="font-bold text-rose-600 dark:text-rose-400">{formatVnd(adjustNet)}</span>
                                ) : (
                                  <span className="text-slate-400">0 ₫</span>
                                )}
                              </td>

                              <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                                <p className="text-xs font-black text-slate-900 dark:text-white">
                                  {formatVnd(cp.netAccruedSalary)}
                                </p>
                                {cleared ? (
                                  <span className="mt-0.5 inline-block text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                    Đã trả {formatVnd(cp.paidAmount)} · Sạch nợ
                                  </span>
                                ) : Number(cp.paidAmount || 0) > 0 ? (
                                  <span className="mt-0.5 inline-block text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                    Đã trả {formatVnd(cp.paidAmount)} · Nợ {formatVnd(cp.remainingAmount)}
                                  </span>
                                ) : (
                                  <span className="mt-0.5 inline-block text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                                    Còn nợ: {formatVnd(cp.remainingAmount)}
                                  </span>
                                )}
                              </td>

                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  {renderPaymentBadge(cp.paymentStatus)}
                                  {cp.paidAt && (
                                    <span className="font-mono text-[10px] text-slate-400">
                                      {new Date(cp.paidAt).toLocaleDateString("vi-VN")}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td
                                className="px-3 py-3 pr-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenTeacherClasses(cp.teacherId, cp.classId)}
                                    className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-blue-700"
                                  >
                                    <span>Mở lớp</span>
                                    <FiChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                  <a
                                    href={adminTeacherSalariesExportUrl({
                                      format: "xlsx",
                                      scope: "full",
                                      teacherId: cp.teacherId,
                                      classId: cp.classId,
                                      from: exportFrom,
                                      to: exportTo,
                                    })}
                                    download
                                    className="rounded-xl border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300"
                                    title="Xuất Excel riêng lớp này"
                                  >
                                    <FiDownload className="h-3.5 w-3.5" />
                                  </a>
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
          </div>
        )
      )}

      {/* Modal: Gán / Chỉnh sửa mức lương cơ bản theo giờ */}
      {editingTeacher && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setEditingTeacher(null)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="flex items-center gap-2 text-base font-black text-[#102f63] dark:text-white">
                <FiDollarSign className="h-5 w-5 text-emerald-600" />
                Đơn giá lương cơ bản
              </h3>
              <button
                type="button"
                onClick={() => setEditingTeacher(null)}
                className="rounded-xl bg-slate-100 p-1.5 text-slate-500 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHourlyRate} className="space-y-4">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <img
                  src={
                    editingTeacher.avatarUrl ||
                    `https://api.dicebear.com/7.x/avataaars/svg?seed=${editingTeacher.username || "Teacher"}`
                  }
                  alt=""
                  className="h-10 w-10 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-600"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {editingTeacher.fullName || editingTeacher.username}
                  </p>
                  <p className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                    {editingTeacher.email}
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Mức lương theo giờ (VNĐ / giờ)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    step="10000"
                    required
                    value={hourlyRateInput}
                    onChange={(e) => setHourlyRateInput(e.target.value)}
                    placeholder="Ví dụ: 250000"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 pr-20 font-mono text-sm font-black text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    VNĐ / giờ
                  </span>
                </div>
              </div>

              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Chọn nhanh mức chuẩn
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {PRESET_RATES.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setHourlyRateInput(String(rate))}
                      className={`rounded-xl border px-2 py-1.5 font-mono text-xs font-bold transition ${
                        Number(hourlyRateInput) === rate
                          ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {formatVnd(rate)}/h
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingTeacher(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submittingRate}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                >
                  {submittingRate ? "Đang lưu..." : "Lưu đơn giá"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUB-MODAL: Chỉnh sửa đơn giá riêng theo từng lớp học */}
      {editingClassRate && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setEditingClassRate(null)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="flex items-center gap-2 text-base font-black text-[#102f63] dark:text-white">
                <FiDollarSign className="h-5 w-5 text-emerald-600" />
                Đơn giá riêng cho lớp
              </h3>
              <button
                type="button"
                onClick={() => setEditingClassRate(null)}
                className="rounded-xl bg-slate-100 p-1.5 text-slate-500 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => handleSaveClassRate(e, false)} className="space-y-4">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-black uppercase text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-sky-300">
                  {editingClassRate.code}
                </span>
                <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                  {editingClassRate.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Đơn giá cơ bản của GV:{" "}
                  <strong>{formatVnd(teacherDetail?.teacher?.hourlyRate)}/h</strong>
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Mức lương áp dụng cho lớp này (VNĐ / giờ)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    step="10000"
                    required
                    value={classRateInput}
                    onChange={(e) => setClassRateInput(e.target.value)}
                    placeholder="Ví dụ: 350000"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 pr-20 font-mono text-sm font-black text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    VNĐ / giờ
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {PRESET_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setClassRateInput(String(rate))}
                    className={`rounded-xl border px-2 py-1.5 font-mono text-xs font-bold transition ${
                      Number(classRateInput) === rate
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {formatVnd(rate)}/h
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => handleSaveClassRate(null, true)}
                  disabled={submittingClassRate}
                  className="text-xs font-bold text-rose-600 hover:underline dark:text-rose-400"
                >
                  Dùng lương mặc định
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingClassRate(null)}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={submittingClassRate}
                    className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    {submittingClassRate ? "Đang lưu..." : "Lưu đơn giá"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUB-MODAL: Chỉnh sửa thông số buổi học */}
      {editingSession && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setEditingSession(null)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="flex items-center gap-2 text-base font-black text-[#102f63] dark:text-white">
                <FiClock className="h-5 w-5 text-blue-600" />
                Chỉnh sửa giờ dạy &amp; buổi học
              </h3>
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="rounded-xl bg-slate-100 p-1.5 text-slate-500 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSession} className="space-y-4">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {editingSession.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Mã buổi: #{editingSession.id} · Buổi #{editingSession.sessionNumber}
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Thời lượng giảng dạy thực tế (Giờ)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0.25"
                    max="12"
                    step="0.25"
                    required
                    value={sessionHoursInput}
                    onChange={(e) => setSessionHoursInput(e.target.value)}
                    placeholder="2.0"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 pr-14 font-mono text-sm font-black text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    giờ
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[1.0, 1.5, 2.0, 2.5, 3.0].map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setSessionHoursInput(String(h))}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-bold transition ${
                        Number(sessionHoursInput) === h
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {h}h
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Trạng thái buổi học
                </label>
                <select
                  value={sessionStatusInput}
                  onChange={(e) => setSessionStatusInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-xs font-bold text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
                >
                  <option value="ended">Đã dạy / Kết thúc (tính thù lao)</option>
                  <option value="scheduled">Chưa diễn ra (dự kiến, chưa tính lương)</option>
                  <option value="live">Đang diễn ra</option>
                  <option value="cancelled">Đã hủy (không tính thù lao)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingSession(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submittingSession}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                >
                  {submittingSession ? "Đang lưu..." : "Cập nhật buổi học"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Face Attendance Snapshot Lightbox Modal */}
      {facePreviewSession && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setFacePreviewSession(null)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-black text-[#102f63] dark:text-white">
                  Ảnh chấm công: {facePreviewSession.title}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ảnh đối chiếu khuôn mặt khi vào lớp và ra lớp
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFacePreviewSession(null)}
                className="shrink-0 rounded-xl bg-slate-100 p-1.5 text-slate-500 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-slate-200/80 p-3 dark:border-slate-800">
                <p className="text-xs font-bold text-slate-800 dark:text-white">Vào ca</p>
                {facePreviewSession.faceAttendance?.checkInPhotoUrl ? (
                  <img
                    src={facePreviewSession.faceAttendance.checkInPhotoUrl}
                    alt="Ảnh chấm công vào"
                    className="aspect-square w-full rounded-xl bg-slate-100 object-cover dark:bg-slate-800"
                  />
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    Chưa có ảnh vào ca
                  </div>
                )}
                <div className="space-y-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <p>
                    Giờ vào:{" "}
                    {facePreviewSession.faceAttendance?.checkInAt
                      ? new Date(facePreviewSession.faceAttendance.checkInAt).toLocaleString("vi-VN")
                      : "—"}
                  </p>
                  {facePreviewSession.faceAttendance?.checkInLivenessScore != null && (
                    <p>Xác thực trực tiếp: {facePreviewSession.faceAttendance.checkInLivenessScore}%</p>
                  )}
                  {facePreviewSession.faceAttendance?.checkInFaceSimilarity != null && (
                    <p>Khớp khuôn mặt: {facePreviewSession.faceAttendance.checkInFaceSimilarity}%</p>
                  )}
                </div>
              </div>

              <div className="space-y-2 rounded-2xl border border-slate-200/80 p-3 dark:border-slate-800">
                <p className="text-xs font-bold text-slate-800 dark:text-white">Ra ca</p>
                {facePreviewSession.faceAttendance?.checkOutPhotoUrl ? (
                  <img
                    src={facePreviewSession.faceAttendance.checkOutPhotoUrl}
                    alt="Ảnh chấm công ra"
                    className="aspect-square w-full rounded-xl bg-slate-100 object-cover dark:bg-slate-800"
                  />
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    Chưa có ảnh ra ca
                  </div>
                )}
                <div className="space-y-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <p>
                    Giờ ra:{" "}
                    {facePreviewSession.faceAttendance?.checkOutAt
                      ? new Date(facePreviewSession.faceAttendance.checkOutAt).toLocaleString("vi-VN")
                      : "—"}
                  </p>
                  {facePreviewSession.faceAttendance?.checkOutLivenessScore != null && (
                    <p>Xác thực trực tiếp: {facePreviewSession.faceAttendance.checkOutLivenessScore}%</p>
                  )}
                  {facePreviewSession.faceAttendance?.checkOutFaceSimilarity != null && (
                    <p>Khớp khuôn mặt: {facePreviewSession.faceAttendance.checkOutFaceSimilarity}%</p>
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
