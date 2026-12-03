import { useEffect, useMemo, useState } from "react";
import {
  FiAlertCircle,
  FiArrowLeft,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiChevronRight,
  FiClock,
  FiCreditCard,
  FiDollarSign,
  FiDownload,
  FiEdit2,
  FiFileText,
  FiLayers,
  FiLock,
  FiPrinter,
  FiRefreshCw,
  FiSave,
  FiSliders,
  FiUnlock,
} from "react-icons/fi";
import toast from "react-hot-toast";
import Loading from "../../../components/Loading.jsx";
import {
  adminTeacherSalariesExportUrl,
  updateTeacherClassSalarySettlement,
} from "../../api/lmsClient";

const PAYMENT_STATUS_LABELS = {
  pending: "Chưa thanh toán",
  processing: "Đang xử lý",
  partial: "Trả 1 phần (còn nợ)",
  paid: "Đã thanh toán xong",
  hold: "Tạm giữ",
};

const formatVnd = (amount) => `${Number(amount || 0).toLocaleString("vi-VN")} ₫`;

const formatDateRange = (firstAt, lastAt) => {
  const fmt = (v) => {
    if (!v) return "";
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  };
  const a = fmt(firstAt);
  const b = fmt(lastAt);
  if (a && b) return a === b ? a : `${a} → ${b}`;
  return a || b || "Chưa có lịch buổi học";
};

const isClassCleared = (cls) => cls?.paymentStatus === "paid" && Number(cls?.remainingAmount || 0) === 0;

export default function AdminTeacherClassPayrollView({
  teacherDetail,
  loadingDetail,
  selectedClassId,
  onSelectClassId,
  onBackToList,
  onRefresh,
  exportFrom,
  exportTo,
  renderPaymentBadge,
  onOpenEditTeacherRate,
  onOpenClassRateModal,
  onOpenSessionModal,
  onToggleSessionStatus,
  onFaceAttendanceOverride,
  onOpenFacePreview,
  overridingSessionId,
  onToggleTeacherVisibility,
  togglingVisibilityId,
}) {
  const [classListTab, setClassListTab] = useState("unpaid"); // unpaid | paid | all
  const [classDetailTab, setClassDetailTab] = useState("sessions"); // sessions | settlement | payslip

  // Per-class settlement form state
  const [bonusInput, setBonusInput] = useState(0);
  const [deductionInput, setDeductionInput] = useState(0);
  const [paidAmountInput, setPaidAmountInput] = useState(0);
  const [statusInput, setStatusInput] = useState("pending");
  const [notesInput, setNotesInput] = useState("");
  const [savingSettlement, setSavingSettlement] = useState(false);

  // Quick incremental payment form for THIS class
  const [payNowAmount, setPayNowAmount] = useState("");
  const [payNowRef, setPayNowRef] = useState("");
  const [payNowNote, setPayNowNote] = useState("");
  const [recordingPayment, setRecordingPayment] = useState(false);

  const classes = useMemo(() => teacherDetail?.classes || [], [teacherDetail]);

  const { unpaidClasses, paidClasses, visibleClasses } = useMemo(() => {
    const unpaid = classes.filter((c) => !isClassCleared(c));
    const paid = classes.filter((c) => isClassCleared(c));
    const visible = classListTab === "unpaid" ? unpaid : classListTab === "paid" ? paid : classes;
    return { unpaidClasses: unpaid, paidClasses: paid, visibleClasses: visible };
  }, [classes, classListTab]);

  // If currently on unpaid tab and teacher has 0 unpaid classes but has paid classes, auto switch to all so nothing looks empty
  useEffect(() => {
    if (!selectedClassId && classes.length > 0 && classListTab === "unpaid" && unpaidClasses.length === 0 && paidClasses.length > 0) {
      setClassListTab("all");
    }
  }, [selectedClassId, classes.length, classListTab, unpaidClasses.length, paidClasses.length]);

  const activeClass = useMemo(() => {
    if (!selectedClassId) return null;
    return classes.find((c) => String(c.classId) === String(selectedClassId)) || null;
  }, [classes, selectedClassId]);

  // Sync per-class settlement inputs whenever activeClass changes
  useEffect(() => {
    if (!activeClass) return;
    setBonusInput(Number(activeClass.bonusAmount || 0));
    setDeductionInput(Number(activeClass.deductionAmount || 0));
    setPaidAmountInput(Number(activeClass.paidAmount || 0));
    setStatusInput(activeClass.paymentStatus || "pending");
    setNotesInput(activeClass.paymentNotes || activeClass.settlement?.notes || "");
    setPayNowAmount(activeClass.remainingAmount > 0 ? String(activeClass.remainingAmount) : "");
    setPayNowRef("");
    setPayNowNote("");
  }, [activeClass]);

  const previewNet = useMemo(() => {
    if (!activeClass) return 0;
    return Math.max(
      0,
      Math.round(Number(activeClass.accruedSalary || 0))
        + Math.max(0, Math.round(Number(bonusInput) || 0))
        - Math.max(0, Math.round(Number(deductionInput) || 0)),
    );
  }, [activeClass, bonusInput, deductionInput]);

  const previewRemaining = useMemo(() => {
    const paid = Math.max(0, Math.round(Number(paidAmountInput) || 0));
    return Math.max(0, previewNet - paid);
  }, [previewNet, paidAmountInput]);

  const handleSaveClassSettlement = async (e) => {
    e.preventDefault();
    if (!teacherDetail?.teacher || !activeClass) return;

    const bonusNum = Math.max(0, Math.round(Number(bonusInput) || 0));
    const dedNum = Math.max(0, Math.round(Number(deductionInput) || 0));
    const paidNum = Math.max(0, Math.round(Number(paidAmountInput) || 0));
    const netTotal = Math.max(0, Math.round(Number(activeClass.accruedSalary || 0)) + bonusNum - dedNum);

    const finalPaid = statusInput === "paid" && paidNum === 0 ? netTotal : paidNum;
    const finalRemaining = statusInput === "paid" && paidNum === 0 ? 0 : Math.max(0, netTotal - finalPaid);

    setSavingSettlement(true);
    try {
      const res = await updateTeacherClassSalarySettlement(
        teacherDetail.teacher.id,
        activeClass.classId,
        {
          bonusAmount: bonusNum,
          deductionAmount: dedNum,
          paidAmount: finalPaid,
          remainingAmount: finalRemaining,
          paymentStatus: statusInput,
          notes: notesInput,
        },
      );
      toast.success(res?.message || `Đã lưu quyết toán cho lớp ${activeClass.code}`);
      await onRefresh();
    } catch (error) {
      toast.error(error?.message || "Không thể lưu quyết toán của lớp này");
    } finally {
      setSavingSettlement(false);
    }
  };

  const handleRecordClassPayment = async (e) => {
    e.preventDefault();
    if (!teacherDetail?.teacher || !activeClass) return;

    const amountNum = Math.round(Number(String(payNowAmount).replace(/\D/g, "")) || 0);
    if (amountNum <= 0) {
      toast.error("Vui lòng nhập số tiền thanh toán lớn hơn 0.");
      return;
    }

    setRecordingPayment(true);
    try {
      const res = await updateTeacherClassSalarySettlement(
        teacherDetail.teacher.id,
        activeClass.classId,
        {
          bonusAmount: Number(activeClass.bonusAmount || 0),
          deductionAmount: Number(activeClass.deductionAmount || 0),
          recordPaymentAmount: amountNum,
          paymentMethod: "bank_transfer",
          transferReference: payNowRef.trim() || null,
          notes: payNowNote.trim() || activeClass.paymentNotes || `Thanh toán lương lớp ${activeClass.code}: ${activeClass.title}`,
        },
      );
      toast.success(res?.message || `Đã ghi nhận thanh toán ${formatVnd(amountNum)} cho lớp ${activeClass.code}`);
      await onRefresh();
    } catch (error) {
      toast.error(error?.message || "Không thể ghi nhận thanh toán cho lớp này");
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleQuickMarkClassPaid = async (cls) => {
    if (!teacherDetail?.teacher || !cls) return;
    const remaining = Math.max(0, Number(cls.remainingAmount || 0));
    const confirmed = window.confirm(
      remaining > 0
        ? `Xác nhận thanh toán đủ ${formatVnd(remaining)} còn lại cho lớp "${cls.code}: ${cls.title}"? (Lớp này sẽ chuyển sang mục Đã thanh toán xong, hoàn toàn tách biệt với các lớp khác)`
        : `Đánh dấu lớp "${cls.code}: ${cls.title}" là Đã thanh toán xong?`,
    );
    if (!confirmed) return;

    try {
      await updateTeacherClassSalarySettlement(
        teacherDetail.teacher.id,
        cls.classId,
        remaining > 0
          ? {
              bonusAmount: Number(cls.bonusAmount || 0),
              deductionAmount: Number(cls.deductionAmount || 0),
              recordPaymentAmount: remaining,
              paymentMethod: "bank_transfer",
              notes: cls.paymentNotes || `Tất toán đủ lương lớp ${cls.code}: ${cls.title}`,
            }
          : {
              bonusAmount: Number(cls.bonusAmount || 0),
              deductionAmount: Number(cls.deductionAmount || 0),
              paidAmount: Number(cls.netAccruedSalary || 0),
              remainingAmount: 0,
              paymentStatus: "paid",
              notes: cls.paymentNotes || `Đã tất toán lớp ${cls.code}`,
            },
      );
      toast.success(`Đã tất toán xong lớp ${cls.code}: ${cls.title}`);
      await onRefresh();
    } catch (error) {
      toast.error(error?.message || "Không thể tất toán lớp này");
    }
  };

  if (loadingDetail && !teacherDetail) {
    return (
      <div className="rounded-3xl border border-white/85 bg-white/95 p-12 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <Loading loading={true} text="Đang tải danh sách lớp & bảng lương của giảng viên..." fullScreen={false} />
      </div>
    );
  }

  if (!teacherDetail?.teacher) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center space-y-3 dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
          Không tìm thấy thông tin bảng lương của giảng viên.
        </p>
        <button
          type="button"
          onClick={onBackToList}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
        >
          <FiArrowLeft className="h-3.5 w-3.5" /> Quay lại danh sách
        </button>
      </div>
    );
  }

  const teacher = teacherDetail.teacher;
  const summary = teacherDetail.summary || {};
  const legacySettlement = teacherDetail.legacySettlement || null;
  const unassignedPayments = teacherDetail.unassignedPaymentHistory || [];

  return (
    <div className="space-y-4">
      {/* Breadcrumb Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
          <button
            type="button"
            onClick={onBackToList}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FiArrowLeft className="h-3.5 w-3.5" />
            <span>Danh sách giảng viên</span>
          </button>

          <FiChevronRight className="h-3.5 w-3.5 text-slate-400" />

          <button
            type="button"
            onClick={() => onSelectClassId(null)}
            className={`rounded-xl px-2.5 py-1.5 transition ${
              !activeClass
                ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-sky-300"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            {teacher.fullName || teacher.username} ({classes.length} lớp)
          </button>

          {activeClass && (
            <>
              <FiChevronRight className="h-3.5 w-3.5 text-slate-400" />
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-white">
                <span className="font-mono text-[10px] opacity-90">{activeClass.code}</span>
                <span className="max-w-[240px] truncate">{activeClass.title}</span>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={adminTeacherSalariesExportUrl({
              format: "xlsx",
              scope: "full",
              teacherId: teacher.id,
              classId: activeClass ? activeClass.classId : "",
              from: exportFrom,
              to: exportTo,
            })}
            download
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
          >
            <FiDownload className="h-3.5 w-3.5" />
            <span>{activeClass ? `Xuất Excel lớp ${activeClass.code}` : "Xuất Excel GV (tách lớp)"}</span>
          </a>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingDetail}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loadingDetail ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          LEVEL A: DANH SÁCH CÁC LỚP PHỤ TRÁCH CỦA GIẢNG VIÊN (TÁCH BIỆT HOÀN TOÀN)
         ===================================================================== */}
      {!activeClass ? (
        <div className="space-y-4">
          {/* Teacher Profile Header Card */}
          <div className="flex flex-col gap-4 rounded-3xl border border-white/85 bg-white/95 p-5 shadow-[0_6px_24px_rgba(20,60,100,0.06)] lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src={
                  teacher.avatarUrl ||
                  `https://api.dicebear.com/7.x/avataaars/svg?seed=${teacher.username || "Teacher"}`
                }
                alt=""
                className="h-14 w-14 shrink-0 rounded-2xl border border-slate-200 bg-slate-100 object-cover dark:border-slate-700"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-lg font-black text-[#102f63] dark:text-white">
                    {teacher.fullName || teacher.username}
                  </h2>
                  <span className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-sky-300">
                    {teacher.role === "admin" ? "Admin" : "Giảng viên"}
                  </span>
                  <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    Đơn giá cơ bản: {formatVnd(teacher.hourlyRate)}/h
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenEditTeacherRate(teacher)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    <FiEdit2 className="h-3 w-3" /> Sửa đơn giá
                  </button>
                </div>
                <p className="mt-1 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                  @{teacher.username} · {teacher.email} · Face ID:{" "}
                  <strong>
                    {teacher.faceEnrollmentStatus === "approved"
                      ? "Đã duyệt & khóa"
                      : teacher.faceEnrollmentStatus === "pending_approval"
                        ? "Chờ duyệt"
                        : "Chưa đăng ký"}
                  </strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {teacher.role !== "admin" && (
                <button
                  type="button"
                  disabled={togglingVisibilityId === teacher.id}
                  onClick={() => onToggleTeacherVisibility(teacher)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${
                    teacher.salaryVisibleToTeacher
                      ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "border-slate-200 bg-slate-100 text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  {teacher.salaryVisibleToTeacher ? <FiUnlock className="h-3.5 w-3.5" /> : <FiLock className="h-3.5 w-3.5" />}
                  <span>{teacher.salaryVisibleToTeacher ? "GV đang xem được lương" : "Đang khóa xem lương GV"}</span>
                </button>
              )}
            </div>
          </div>

          {/* Separated 2-Bucket Summary Strip (Unpaid Classes vs Paid Classes — NEVER mixed!) */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/25">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Các lớp chưa thanh toán / Đang nợ ({unpaidClasses.length} lớp)
                </span>
                <FiClock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-black text-rose-600 dark:text-rose-400">
                Còn nợ: {formatVnd(summary.unpaidClassesRemainingAmount ?? unpaidClasses.reduce((s, c) => s + Number(c.remainingAmount || 0), 0))}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                Chỉ tính công nợ của các lớp đang mở hoặc chưa trả xong — không gộp lớp cũ đã tất toán.
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  Các lớp đã thanh toán xong ({paidClasses.length} lớp)
                </span>
                <FiCheckCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-black text-emerald-700 dark:text-emerald-300">
                Đã tất toán: {formatVnd(summary.paidClassesTotalAmount ?? paidClasses.reduce((s, c) => s + Number(c.paidAmount || 0), 0))}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                Các lớp cũ đã thanh toán sạch sẽ được tách riêng ở đây để tra cứu lịch sử rõ ràng.
              </p>
            </div>
          </div>

          {/* Class Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/95 p-2 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setClassListTab("unpaid")}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  classListTab === "unpaid"
                    ? "bg-amber-500 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <FiClock className="h-3.5 w-3.5" />
                <span>Lớp cần thanh toán &amp; Đang nợ</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                  classListTab === "unpaid" ? "bg-white text-amber-700" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                }`}>
                  {unpaidClasses.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setClassListTab("paid")}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  classListTab === "paid"
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <FiCheckCircle className="h-3.5 w-3.5" />
                <span>Lớp đã thanh toán xong</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                  classListTab === "paid" ? "bg-white text-emerald-700" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                }`}>
                  {paidClasses.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setClassListTab("all")}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                  classListTab === "all"
                    ? "bg-slate-800 text-white shadow-xs dark:bg-slate-200 dark:text-slate-900"
                    : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                }`}
              >
                <span>Tất cả lớp ({classes.length})</span>
              </button>
            </div>

            <span className="px-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Nhấn vào từng lớp bên dưới để xem chi tiết buổi dạy, chấm công &amp; quyết toán riêng lớp đó.
            </span>
          </div>

          {/* Separated Per-Class Cards */}
          {visibleClasses.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-white/90 p-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
              {classes.length === 0
                ? "Giảng viên này chưa được phân công phụ trách lớp học nào."
                : classListTab === "unpaid"
                  ? "Tất cả các lớp của giảng viên này đã được thanh toán xong!"
                  : "Chưa có lớp nào ở mục Đã thanh toán xong."}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleClasses.map((cls) => {
                const cleared = isClassCleared(cls);
                const adjustNet = Number(cls.bonusAmount || 0) - Number(cls.deductionAmount || 0);
                return (
                  <div
                    key={cls.classId}
                    className={`rounded-3xl border p-4 sm:p-5 transition shadow-[0_6px_24px_rgba(20,60,100,0.05)] dark:shadow-none ${
                      cleared
                        ? "border-emerald-200/80 bg-emerald-50/20 dark:border-emerald-900/60 dark:bg-emerald-950/15"
                        : "border-white/90 bg-white/95 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900/95 dark:hover:border-blue-700"
                    }`}
                  >
                    {/* Top Row: Class identity + Status + Actions */}
                    <div className="flex flex-col gap-3 border-b border-slate-100 pb-3.5 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-black uppercase text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-sky-300">
                            {cls.code}
                          </span>
                          <h3 className="text-base font-black text-[#102f63] dark:text-white">
                            {cls.title}
                          </h3>
                          {renderPaymentBadge(cls.paymentStatus)}
                          {cls.classStatus === "completed" || (cls.totalSessions > 0 && cls.completedSessions >= cls.totalSessions) ? (
                            <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              Đã dạy xong khóa
                            </span>
                          ) : (
                            <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
                              Đang giảng dạy
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>Khóa: <strong className="text-slate-700 dark:text-slate-200">{cls.courseTitle}</strong></span>
                          <span>·</span>
                          <span>Vai trò: <strong className="text-slate-700 dark:text-slate-200">{cls.teachingRole === "lead" ? "Giảng viên chính" : "Trợ giảng"}</strong></span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                            <FiCalendar className="h-3 w-3 text-slate-400" />
                            {formatDateRange(cls.firstSessionAt, cls.lastSessionAt)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenClassRateModal(cls)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          title="Chỉnh đơn giá riêng cho lớp này"
                        >
                          <FiEdit2 className="h-3 w-3" />
                          <span>Đơn giá lớp</span>
                        </button>

                        {!cleared && (
                          <button
                            type="button"
                            onClick={() => handleQuickMarkClassPaid(cls)}
                            className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                            title="Tất toán toàn bộ công nợ còn lại của riêng lớp này"
                          >
                            <FiCheck className="h-3.5 w-3.5" />
                            <span>Tất toán lớp này</span>
                          </button>
                        )}

                        <a
                          href={adminTeacherSalariesExportUrl({
                            format: "xlsx",
                            scope: "full",
                            teacherId: teacher.id,
                            classId: cls.classId,
                            from: exportFrom,
                            to: exportTo,
                          })}
                          download
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          title="Xuất Excel riêng lớp này"
                        >
                          <FiDownload className="h-3.5 w-3.5" />
                        </a>

                        <button
                          type="button"
                          onClick={() => {
                            setClassDetailTab("sessions");
                            onSelectClassId(cls.classId);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700"
                        >
                          <span>Chi tiết &amp; Quyết toán lớp</span>
                          <FiChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Explicit Per-Class Math Breakdown Grid (6 clear cells — ZERO ambiguity!) */}
                    <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                      <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="text-[10px] font-bold uppercase text-slate-400">Đơn giá lớp</p>
                        <p className="mt-1 font-mono text-xs sm:text-sm font-black text-[#102f63] dark:text-sky-300">
                          {formatVnd(cls.effectiveHourlyRate)}/h
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          {cls.hasCustomRate ? "Đơn giá riêng lớp" : "Theo đơn giá cơ bản"}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="text-[10px] font-bold uppercase text-slate-400">Tiến độ &amp; Giờ dạy</p>
                        <p className="mt-1 font-mono text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                          {cls.completedSessions}/{cls.totalSessions} buổi ({cls.progressPct}%)
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {cls.completedHours}h / {cls.totalHours}h
                          {cls.attendancePendingSessions > 0 && (
                            <span className="ml-1 font-sans font-bold text-amber-600">
                              · {cls.attendancePendingSessions} thiếu công
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="text-[10px] font-bold uppercase text-slate-400">1. Lương giờ dạy</p>
                        <p className="mt-1 font-mono text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                          {formatVnd(cls.accruedSalary)}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                          Dự kiến: {formatVnd(cls.projectedSalary)}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="text-[10px] font-bold uppercase text-slate-400">2. Thưởng / Phạt lớp</p>
                        <p className={`mt-1 font-mono text-xs sm:text-sm font-black ${
                          adjustNet > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : adjustNet < 0
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-slate-500"
                        }`}>
                          {adjustNet > 0 ? `+${formatVnd(adjustNet)}` : formatVnd(adjustNet)}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                          +{formatVnd(cls.bonusAmount)} / -{formatVnd(cls.deductionAmount)}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-blue-200/70 bg-blue-50/50 p-2.5 dark:border-blue-900/50 dark:bg-blue-950/25">
                        <p className="text-[10px] font-bold uppercase text-blue-700 dark:text-sky-400">3. Thực lĩnh lớp</p>
                        <p className="mt-1 font-mono text-xs sm:text-sm font-black text-blue-800 dark:text-sky-300">
                          {formatVnd(cls.netAccruedSalary)}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                          Đã trả: {formatVnd(cls.paidAmount)}
                        </p>
                      </div>

                      <div className={`rounded-2xl border p-2.5 ${
                        Number(cls.remainingAmount || 0) > 0
                          ? "border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/25"
                          : "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/25"
                      }`}>
                        <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">4. Còn nợ lớp này</p>
                        <p className={`mt-1 font-mono text-xs sm:text-sm font-black ${
                          Number(cls.remainingAmount || 0) > 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-emerald-700 dark:text-emerald-300"
                        }`}>
                          {formatVnd(cls.remainingAmount)}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          {cls.paidAt ? `Trả gần nhất: ${new Date(cls.paidAt).toLocaleDateString("vi-VN")}` : "Chưa chi trả"}
                        </p>
                      </div>
                    </div>

                    {cls.paymentNotes && (
                      <p className="mt-2.5 rounded-xl bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                        <strong>Ghi chú lớp:</strong> {cls.paymentNotes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Isolated Legacy Unassigned Settlement Notice (ONLY shown if old pre-split data exists) */}
          {(legacySettlement || unassignedPayments.length > 0) && (
            <div className="rounded-2xl border border-amber-300/80 bg-amber-50/60 p-4 dark:border-amber-800/70 dark:bg-amber-950/20 space-y-2">
              <div className="flex items-start gap-2.5">
                <FiAlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="min-w-0 text-xs">
                  <p className="font-black text-amber-900 dark:text-amber-200">
                    Khoản quyết toán cũ trước khi tách theo từng lớp (chưa gắn lớp cụ thể)
                  </p>
                  <p className="mt-0.5 text-amber-800/90 dark:text-amber-300/90">
                    Dữ liệu này được giữ tách riêng hoàn toàn để không làm lẫn số liệu của từng lớp ở trên:
                    {legacySettlement && (
                      <span className="ml-1 font-mono font-bold">
                        Thưởng +{formatVnd(legacySettlement.bonusAmount)} · Khấu trừ -{formatVnd(legacySettlement.deductionAmount)} · Đã trả {formatVnd(legacySettlement.paidAmount)}
                      </span>
                    )}
                  </p>
                  {legacySettlement?.notes && (
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      Ghi chú cũ: {legacySettlement.notes}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ===================================================================
           LEVEL B: CHI TIẾT & QUYẾT TOÁN RIÊNG CHO 1 LỚP CỤ THỂ (100% TÁCH BIỆT)
           =================================================================== */
        <div className="space-y-4">
          {/* Quick Switcher between this teacher's classes (clearly isolated pills) */}
          {classes.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <span className="shrink-0 text-[11px] font-bold text-slate-400 mr-1">Đổi lớp khác:</span>
              {classes.map((cls) => {
                const isCurrent = String(cls.classId) === String(activeClass.classId);
                const cleared = isClassCleared(cls);
                return (
                  <button
                    key={cls.classId}
                    type="button"
                    onClick={() => onSelectClassId(cls.classId)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      isCurrent
                        ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                        : cleared
                          ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    <span className="font-mono text-[10px] opacity-85">{cls.code}</span>
                    <span className="max-w-[160px] truncate">{cls.title}</span>
                    {cleared ? (
                      <FiCheckCircle className="h-3 w-3 shrink-0" />
                    ) : (
                      <span className={`rounded-full px-1.5 py-0.2 font-mono text-[9.5px] ${
                        isCurrent ? "bg-white/20 text-white" : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                      }`}>
                        {formatVnd(cls.remainingAmount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Selected Class Banner */}
          <div className="rounded-3xl border border-white/85 bg-white/95 p-5 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none space-y-4">
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-black uppercase text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-sky-300">
                    {activeClass.code}
                  </span>
                  <h2 className="text-lg font-black text-[#102f63] dark:text-white">
                    {activeClass.title}
                  </h2>
                  {renderPaymentBadge(activeClass.paymentStatus)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Giảng viên: <strong className="text-slate-800 dark:text-slate-200">{teacher.fullName || teacher.username}</strong> · Khóa học:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">{activeClass.courseTitle}</strong> · Thời gian:{" "}
                  <span className="font-mono">{formatDateRange(activeClass.firstSessionAt, activeClass.lastSessionAt)}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenClassRateModal(activeClass)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <FiEdit2 className="h-3.5 w-3.5" />
                  <span>Đơn giá lớp: {formatVnd(activeClass.effectiveHourlyRate)}/h</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClassDetailTab("payslip");
                    setTimeout(() => window.print(), 150);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <FiPrinter className="h-3.5 w-3.5" />
                  <span>In phiếu lớp này</span>
                </button>
              </div>
            </div>

            {/* 4 Explicit Per-Class Calculation Cards (THIS CLASS ONLY) */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <p className="text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-400">
                  1. Lương giờ dạy lớp này
                </p>
                <p className="mt-1 font-mono text-base sm:text-lg font-black text-emerald-700 dark:text-emerald-300">
                  {formatVnd(activeClass.accruedSalary)}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                  {activeClass.completedSessions}/{activeClass.totalSessions} buổi · {activeClass.completedHours}h × {formatVnd(activeClass.effectiveHourlyRate)}/h
                </p>
              </div>

              <div className="rounded-2xl border border-blue-200/80 bg-blue-50/60 p-3.5 dark:border-blue-900/50 dark:bg-blue-950/30">
                <p className="text-[10px] font-bold uppercase text-blue-800 dark:text-sky-400">
                  2. Thưởng / Khấu trừ lớp này
                </p>
                <p className="mt-1 font-mono text-base sm:text-lg font-black text-blue-700 dark:text-sky-300">
                  +{formatVnd(activeClass.bonusAmount)} / -{formatVnd(activeClass.deductionAmount)}
                </p>
                <p className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-400">
                  Áp dụng riêng cho lớp {activeClass.code}
                </p>
              </div>

              <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-3.5 text-white shadow-xs">
                <p className="text-[10px] font-bold uppercase text-blue-100">
                  3. Thực lĩnh lớp này
                </p>
                <p className="mt-1 font-mono text-base sm:text-lg font-black">
                  {formatVnd(activeClass.netAccruedSalary)}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] text-blue-100/90">
                  Dự kiến cả khóa: {formatVnd(activeClass.projectedSalary)}
                </p>
              </div>

              <div className={`rounded-2xl border p-3.5 ${
                Number(activeClass.remainingAmount || 0) > 0
                  ? "border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30"
                  : "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30"
              }`}>
                <p className="text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                  4. Đã trả / Còn nợ lớp này
                </p>
                <p className={`mt-1 font-mono text-base sm:text-lg font-black ${
                  Number(activeClass.remainingAmount || 0) > 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-emerald-700 dark:text-emerald-300"
                }`}>
                  Còn nợ: {formatVnd(activeClass.remainingAmount)}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                  Đã thanh toán: {formatVnd(activeClass.paidAmount)}
                </p>
              </div>
            </div>

            {/* Per-Class Attendance Audit Strip */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-800/40">
              <span className="font-bold text-slate-600 dark:text-slate-300">Đối soát chấm công lớp {activeClass.code}:</span>
              <span className={`rounded-full border px-2 py-0.5 font-mono font-bold ${
                (activeClass.attendancePendingSessions || 0) > 0
                  ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}>
                Thiếu vào/ra: {activeClass.attendancePendingSessions || 0} buổi
              </span>
              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Đi muộn: {activeClass.lateSessionsCount || 0}
              </span>
              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Về sớm: {activeClass.earlyLeaveSessionsCount || 0}
              </span>
            </div>

            {/* 3 Inner Tabs for THIS CLASS ONLY */}
            <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-100 pt-1 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setClassDetailTab("sessions")}
                className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 text-xs font-bold transition ${
                  classDetailTab === "sessions"
                    ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <FiLayers className="h-3.5 w-3.5" />
                <span>Chi tiết buổi học &amp; chấm công ({activeClass.sessions?.length || 0} buổi)</span>
              </button>

              <button
                type="button"
                onClick={() => setClassDetailTab("settlement")}
                className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 text-xs font-bold transition ${
                  classDetailTab === "settlement"
                    ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <FiSliders className="h-3.5 w-3.5" />
                <span>Quyết toán &amp; Thanh toán lớp này</span>
              </button>

              <button
                type="button"
                onClick={() => setClassDetailTab("payslip")}
                className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 text-xs font-bold transition ${
                  classDetailTab === "payslip"
                    ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <FiFileText className="h-3.5 w-3.5" />
                <span>Phiếu lương lớp này</span>
              </button>
            </div>

            {/* TAB 1: SESSIONS OF THIS CLASS ONLY */}
            {classDetailTab === "sessions" && (
              <div>
                {(activeClass.sessions || []).length === 0 ? (
                  <p className="py-8 text-center text-xs italic text-slate-400">
                    Lớp này chưa có buổi học nào.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
                    <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
                      <thead className="bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                        <tr>
                          <th className="px-3 py-2.5">#</th>
                          <th className="px-3 py-2.5">Buổi học</th>
                          <th className="px-3 py-2.5">Thời gian</th>
                          <th className="px-3 py-2.5 text-center">Thời lượng</th>
                          <th className="px-3 py-2.5">Chấm công vào/ra</th>
                          <th className="px-3 py-2.5 text-center">Trạng thái</th>
                          <th className="px-3 py-2.5 text-right">Thù lao</th>
                          <th className="px-3 py-2.5 text-right">Sửa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                        {activeClass.sessions.map((sess) => {
                          const sDate = sess.startTime ? new Date(sess.startTime) : null;
                          const eDate = sess.endTime ? new Date(sess.endTime) : null;
                          const dateStr = sDate && !Number.isNaN(sDate.getTime())
                            ? sDate.toLocaleDateString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })
                            : "Chưa định";
                          const timeStr = sDate && !Number.isNaN(sDate.getTime())
                            ? sDate.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
                            : "";
                          const endTimeStr = eDate && !Number.isNaN(eDate.getTime())
                            ? eDate.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
                            : "";
                          const fa = sess.faceAttendance || {};
                          const fmtHm = (val) => (
                            val && !Number.isNaN(new Date(val).getTime())
                              ? new Date(val).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
                              : "--:--"
                          );
                          const actualDurationStr = (() => {
                            if (!fa.checkInAt || !fa.checkOutAt) return null;
                            const mins = Math.max(0, Math.round((new Date(fa.checkOutAt) - new Date(fa.checkInAt)) / 60000));
                            const h = Math.floor(mins / 60);
                            const m = mins % 60;
                            return h > 0 ? `${h}h${m > 0 ? ` ${m}p` : ""}` : `${m}p`;
                          })();
                          const isBusyOverride = overridingSessionId === sess.id;

                          return (
                            <tr
                              key={sess.id}
                              className={
                                sess.isAttendancePending
                                  ? "bg-amber-50/40 dark:bg-amber-950/15"
                                  : sess.isCompleted
                                    ? "bg-emerald-50/20 dark:bg-emerald-950/10"
                                    : ""
                              }
                            >
                              <td className="px-3 py-2.5 font-mono font-bold text-slate-400">
                                {sess.sessionNumber}
                              </td>
                              <td className="max-w-[220px] truncate px-3 py-2.5 font-bold text-slate-900 dark:text-white">
                                {sess.title}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {dateStr} {timeStr && `(${timeStr}${endTimeStr ? `–${endTimeStr}` : ""})`}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-center font-mono font-bold text-slate-700 dark:text-slate-200">
                                <span className="inline-flex items-center gap-1">
                                  {sess.durationHours}h
                                  {sess.isCustomDuration && (
                                    <span className="text-[9px] text-blue-600 dark:text-blue-400">(sửa)</span>
                                  )}
                                </span>
                                {actualDurationStr && (
                                  <span className="block text-[9px] font-normal text-slate-400">
                                    Thực tế: {actualDurationStr}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-[11px]">
                                {!fa.required && !fa.hasRecord ? (
                                  <span className="text-slate-400">Không bắt buộc</span>
                                ) : (
                                  <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-1 font-mono">
                                      <span className="text-slate-600 dark:text-slate-300">Vào: <strong>{fmtHm(fa.checkInAt)}</strong></span>
                                      {fa.lateMinutes > 0 && (
                                        <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                          Muộn {fa.lateMinutes}p
                                        </span>
                                      )}
                                      <span className="text-slate-300 dark:text-slate-600">|</span>
                                      <span className="text-slate-600 dark:text-slate-300">Ra: <strong>{fmtHm(fa.checkOutAt)}</strong></span>
                                      {fa.earlyLeaveMinutes > 0 && (
                                        <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                          Sớm {fa.earlyLeaveMinutes}p
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {fa.adminOverrideStatus === "approved" && (
                                        <span className="rounded bg-emerald-100 px-1.5 text-[9px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                          Đã duyệt
                                        </span>
                                      )}
                                      {fa.adminOverrideStatus === "rejected" && (
                                        <span className="rounded bg-rose-100 px-1.5 text-[9px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                          Từ chối
                                        </span>
                                      )}
                                      {sess.isAttendancePending && (
                                        <span className="rounded bg-amber-100 px-1.5 text-[9px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                          Chờ xác nhận lương
                                        </span>
                                      )}
                                      {(fa.checkInPhotoUrl || fa.checkOutPhotoUrl) && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenFacePreview(sess)}
                                          className="text-[10px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                                        >
                                          Xem ảnh
                                        </button>
                                      )}
                                      {(fa.required || fa.hasRecord) && (
                                        <>
                                          {fa.adminOverrideStatus !== "approved" && !fa.payrollEligible && (
                                            <button
                                              type="button"
                                              disabled={isBusyOverride}
                                              onClick={() => onFaceAttendanceOverride(sess, "approved")}
                                              className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                                            >
                                              Duyệt lương
                                            </button>
                                          )}
                                          {fa.adminOverrideStatus !== "rejected" && (
                                            <button
                                              type="button"
                                              disabled={isBusyOverride}
                                              onClick={() => onFaceAttendanceOverride(sess, "rejected")}
                                              className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                            >
                                              Từ chối
                                            </button>
                                          )}
                                          {fa.adminOverrideStatus && (
                                            <button
                                              type="button"
                                              disabled={isBusyOverride}
                                              onClick={() => onFaceAttendanceOverride(sess, "reset")}
                                              className="text-[9px] font-bold text-slate-500 hover:underline dark:text-slate-400"
                                            >
                                              Hoàn tác
                                            </button>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-center">
                                {sess.isAttendancePending ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                    Thiếu vào/ra
                                  </span>
                                ) : sess.isCompleted ? (
                                  <button
                                    type="button"
                                    onClick={() => onToggleSessionStatus(sess)}
                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 transition hover:bg-rose-50 hover:text-rose-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                    title="Bấm để chuyển về chưa diễn ra"
                                  >
                                    <FiCheckCircle className="h-2.5 w-2.5" /> Đã dạy
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onToggleSessionStatus(sess)}
                                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-700 dark:bg-slate-800 dark:text-slate-400"
                                    title="Bấm để đánh dấu đã dạy"
                                  >
                                    Chưa diễn ra
                                  </button>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-black">
                                {sess.isCompleted ? (
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    +{formatVnd(sess.earnedAmount)}
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-semibold text-slate-400">
                                    Dự kiến: {formatVnd(sess.projectedAmount)}
                                  </span>
                                )}
                                {sess.salaryOverride && (
                                  <span
                                    className="block max-w-[180px] truncate text-[9.5px] font-sans font-medium text-amber-600 dark:text-amber-300"
                                    title={sess.salaryOverride.note || "Đã điều chỉnh thù lao"}
                                  >
                                    ✎ {sess.salaryOverride.note || "Đã điều chỉnh"}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => onOpenSessionModal(sess)}
                                  className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-sky-300"
                                  title="Chỉnh sửa giờ dạy / trạng thái buổi học"
                                >
                                  <FiEdit2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: SETTLEMENT & PAYMENT HISTORY OF THIS CLASS ONLY */}
            {classDetailTab === "settlement" && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* Left: Quick Record Payment for THIS CLASS */}
                <div className="space-y-4">
                  <form
                    onSubmit={handleRecordClassPayment}
                    className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20 space-y-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="flex items-center gap-2 text-sm font-black text-emerald-900 dark:text-emerald-200">
                        <FiCreditCard className="h-4 w-4 text-emerald-600" />
                        Ghi nhận đợt thanh toán cho lớp {activeClass.code}
                      </h4>
                      {activeClass.remainingAmount > 0 && (
                        <button
                          type="button"
                          onClick={() => setPayNowAmount(String(activeClass.remainingAmount))}
                          className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-300"
                        >
                          Điền đủ phần còn nợ ({formatVnd(activeClass.remainingAmount)})
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Khoản thanh toán này chỉ ghi nhận cho <strong>riêng lớp {activeClass.code}: {activeClass.title}</strong>. Khi thanh toán đủ, lớp này tự chuyển sang <strong>Đã thanh toán xong</strong> và tách hẳn khỏi các lớp mới.
                    </p>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                          Số tiền thanh toán đợt này (VNĐ)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="10000"
                          value={payNowAmount}
                          onChange={(e) => setPayNowAmount(e.target.value)}
                          placeholder="Ví dụ: 4000000"
                          className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 font-mono text-xs font-black text-emerald-700 focus:border-emerald-500 focus:outline-none dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                          Mã tham chiếu / Mã CK (tùy chọn)
                        </label>
                        <input
                          type="text"
                          value={payNowRef}
                          onChange={(e) => setPayNowRef(e.target.value)}
                          placeholder="VD: VCB-202612-01"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Nội dung chuyển khoản / Ghi chú đợt trả
                      </label>
                      <input
                        type="text"
                        value={payNowNote}
                        onChange={(e) => setPayNowNote(e.target.value)}
                        placeholder={`Thanh toán lương lớp ${activeClass.code}: ${activeClass.title}`}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={recordingPayment}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <FiCheck className="h-3.5 w-3.5" />
                        <span>{recordingPayment ? "Đang ghi nhận..." : "Xác nhận thanh toán lớp này"}</span>
                      </button>
                    </div>
                  </form>

                  {/* Payment History Table OF THIS CLASS ONLY */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
                    <h5 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Lịch sử thanh toán riêng lớp {activeClass.code} ({(activeClass.paymentHistory || []).length})
                    </h5>
                    {(activeClass.paymentHistory || []).length === 0 ? (
                      <p className="py-3 text-xs text-slate-400">
                        Chưa có đợt thanh toán nào cho riêng lớp này.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
                          <thead className="bg-slate-50/90 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                            <tr>
                              <th className="px-2.5 py-2">Ngày trả</th>
                              <th className="px-2.5 py-2 text-right">Số tiền</th>
                              <th className="px-2.5 py-2 text-right">Còn nợ sau đợt</th>
                              <th className="px-2.5 py-2">Ghi chú / Mã CK</th>
                              <th className="px-2.5 py-2 text-center">Bill</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                            {activeClass.paymentHistory.map((item) => (
                              <tr key={item.id || item.externalPaymentId}>
                                <td className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px]">
                                  {item.paidAt ? new Date(item.paidAt).toLocaleString("vi-VN") : "—"}
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                  +{formatVnd(item.cashAmount + item.advanceAppliedAmount)}
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold">
                                  {formatVnd(item.remainingAfter)}
                                </td>
                                <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300">
                                  {item.transferReference || item.receiptCode ? (
                                    <span className="mr-1.5 font-mono font-bold text-slate-700 dark:text-slate-200">
                                      [{item.transferReference || item.receiptCode}]
                                    </span>
                                  ) : null}
                                  {item.notes || "—"}
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-2 text-center">
                                  {item.proofUrl ? (
                                    <a
                                      href={item.proofUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="font-bold text-blue-600 hover:underline dark:text-sky-400"
                                    >
                                      Xem bill
                                    </a>
                                  ) : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Adjust Bonus / Deduction / Total Paid / Status for THIS CLASS */}
                <form
                  onSubmit={handleSaveClassSettlement}
                  className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/30 space-y-4 h-fit"
                >
                  <div>
                    <h4 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                      <FiSliders className="h-4 w-4 text-blue-600" />
                      Chỉnh sửa quyết toán riêng lớp {activeClass.code}
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Mọi khoản thưởng, khấu trừ, số tiền đã trả và trạng thái ở đây chỉ áp dụng cho lớp <strong>{activeClass.title}</strong>.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Thưởng / Phụ cấp lớp (VNĐ)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="10000"
                        value={bonusInput}
                        onChange={(e) => setBonusInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-bold text-emerald-600 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Khấu trừ / Phạt lớp (VNĐ)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="10000"
                        value={deductionInput}
                        onChange={(e) => setDeductionInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-bold text-rose-600 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Tổng đã thanh toán lớp này (VNĐ)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="10000"
                        value={paidAmountInput}
                        onChange={(e) => setPaidAmountInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-bold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Trạng thái thanh toán lớp
                      </label>
                      <select
                        value={statusInput}
                        onChange={(e) => setStatusInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="pending">Chưa thanh toán</option>
                        <option value="processing">Đang xử lý thanh toán</option>
                        <option value="partial">Thanh toán 1 phần (còn nợ)</option>
                        <option value="paid">Đã thanh toán xong</option>
                        <option value="hold">Tạm giữ chi trả</option>
                      </select>
                    </div>
                  </div>

                  {/* Live Formula Preview Box */}
                  <div className="rounded-xl border border-blue-200/80 bg-white p-3 font-mono text-[11px] space-y-1 dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-500">Lương giờ dạy lớp:</span>
                      <span className="font-bold">{formatVnd(activeClass.accruedSalary)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-500">Thực lĩnh dự kiến sau lưu:</span>
                      <span className="font-black text-blue-700 dark:text-sky-400">{formatVnd(previewNet)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-100 pt-1 dark:border-slate-800">
                      <span className="font-sans font-bold text-slate-700 dark:text-slate-200">Còn nợ sau lưu:</span>
                      <span className={`font-black ${previewRemaining > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                        {formatVnd(statusInput === "paid" && Number(paidAmountInput) === 0 ? 0 : previewRemaining)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Ghi chú quyết toán lớp
                    </label>
                    <textarea
                      rows={3}
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                      placeholder={`VD: Đã thanh toán đủ lớp ${activeClass.title}...`}
                      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingSettlement}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      <FiSave className="h-3.5 w-3.5" />
                      <span>{savingSettlement ? "Đang lưu..." : `Lưu quyết toán lớp ${activeClass.code}`}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* TAB 3: PRINTABLE PAYSLIP FOR THIS CLASS ONLY */}
            {classDetailTab === "payslip" && (
              <div className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 text-slate-800 shadow-xs dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                  <div>
                    <h2 className="text-base sm:text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                      Học Viện Tin Học CSCA
                    </h2>
                    <p className="text-xs font-bold text-blue-700 dark:text-sky-400">
                      PHIẾU THANH TOÁN THÙ LAO THEO LỚP ({activeClass.code})
                    </p>
                  </div>
                  <div className="text-left sm:text-right font-mono text-xs text-slate-500">
                    <p>Ngày xuất: {new Date().toLocaleDateString("vi-VN")}</p>
                    <p>Trạng thái: {PAYMENT_STATUS_LABELS[activeClass.paymentStatus] || activeClass.paymentStatus}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <p className="text-slate-400">Giảng viên</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {teacher.fullName || teacher.username}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">{teacher.email}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Lớp học quyết toán</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {activeClass.code}: {activeClass.title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {activeClass.courseTitle} · {formatDateRange(activeClass.firstSessionAt, activeClass.lastSessionAt)}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 border-y border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                    <thead className="bg-slate-50/90 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                      <tr>
                        <th className="px-2 py-2 text-left">Buổi dạy</th>
                        <th className="px-2 py-2 text-center">Ngày dạy</th>
                        <th className="px-2 py-2 text-center">Số giờ</th>
                        <th className="px-2 py-2 text-right">Đơn giá</th>
                        <th className="px-2 py-2 text-right">Thành tiền</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono dark:divide-slate-800/60">
                      {(activeClass.sessions || []).filter((s) => s.isCompleted).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-2 py-4 text-center font-sans italic text-slate-400">
                            Chưa có buổi dạy hoàn thành đủ công trong lớp này.
                          </td>
                        </tr>
                      ) : (
                        activeClass.sessions
                          .filter((s) => s.isCompleted)
                          .map((sess) => (
                            <tr key={sess.id}>
                              <td className="px-2 py-2 text-left font-sans font-medium">
                                Buổi #{sess.sessionNumber}: {sess.title}
                              </td>
                              <td className="whitespace-nowrap px-2 py-2 text-center">
                                {sess.startTime ? new Date(sess.startTime).toLocaleDateString("vi-VN") : "—"}
                              </td>
                              <td className="whitespace-nowrap px-2 py-2 text-center">
                                {sess.durationHours}h
                              </td>
                              <td className="whitespace-nowrap px-2 py-2 text-right">
                                {formatVnd(sess.effectiveHourlyRate ?? activeClass.effectiveHourlyRate)}/h
                              </td>
                              <td className="whitespace-nowrap px-2 py-2 text-right font-bold text-emerald-600 dark:text-emerald-400">
                                {formatVnd(sess.earnedAmount)}
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-1.5 border-t border-slate-100 pt-2 font-mono text-xs dark:border-slate-800">
                  <div className="flex justify-between gap-4">
                    <span className="font-sans text-slate-500">1. Lương giờ dạy lớp ({activeClass.completedSessions} buổi / {activeClass.completedHours}h):</span>
                    <span className="font-bold">{formatVnd(activeClass.accruedSalary)}</span>
                  </div>
                  <div className="flex justify-between gap-4 text-blue-600 dark:text-sky-400">
                    <span className="font-sans">2. Thưởng &amp; phụ cấp lớp:</span>
                    <span>+{formatVnd(activeClass.bonusAmount)}</span>
                  </div>
                  <div className="flex justify-between gap-4 text-rose-600 dark:text-rose-400">
                    <span className="font-sans">3. Khấu trừ lớp:</span>
                    <span>-{formatVnd(activeClass.deductionAmount)}</span>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-slate-200 pt-2 text-base font-black text-slate-900 dark:border-slate-700 dark:text-white">
                    <span className="font-sans">TỔNG THỰC LĨNH LỚP {activeClass.code}:</span>
                    <span>{formatVnd(activeClass.netAccruedSalary)}</span>
                  </div>
                  <div className="flex justify-between gap-4 text-emerald-600 dark:text-emerald-400">
                    <span className="font-sans">4. Đã thanh toán cho lớp này:</span>
                    <span className="font-bold">-{formatVnd(activeClass.paidAmount)}</span>
                  </div>
                  <div className={`flex justify-between gap-4 border-t border-dashed border-slate-200 pt-2 text-sm font-black dark:border-slate-700 ${
                    Number(activeClass.remainingAmount || 0) > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}>
                    <span className="font-sans">5. CÒN NỢ CHƯA THANH TOÁN:</span>
                    <span>{formatVnd(activeClass.remainingAmount)}</span>
                  </div>
                </div>

                {activeClass.paymentNotes && (
                  <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-900">
                    <p className="font-bold text-slate-500">Ghi chú quyết toán lớp:</p>
                    <p className="mt-0.5">{activeClass.paymentNotes}</p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4 pt-6 text-center text-xs">
                  <div>
                    <p className="font-bold">Người lập bảng</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">(Ký và ghi rõ họ tên)</p>
                    <div className="h-14" />
                  </div>
                  <div>
                    <p className="font-bold">Giảng viên nhận tiền</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">(Ký và ghi rõ họ tên)</p>
                    <div className="h-14" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
