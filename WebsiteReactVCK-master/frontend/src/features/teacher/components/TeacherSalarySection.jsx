import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  HelpCircle,
  RefreshCw,
  ScanFace,
  Search,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";

const PAYMENT_STATUS_META = {
  paid: {
    label: "Đã thanh toán xong",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  partial: {
    label: "Thanh toán 1 phần",
    className: "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
  processing: {
    label: "Đang xử lý",
    className: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-sky-300",
  },
  hold: {
    label: "Tạm giữ",
    className: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300",
  },
  pending: {
    label: "Chưa thanh toán",
    className: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300",
  },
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

export default function TeacherSalarySection({ salaryData, onRefresh, refreshing = false }) {
  const [expandedClassId, setExpandedClassId] = useState(null);
  const [classTab, setClassTab] = useState("all"); // unpaid | paid | all
  const [showFormulaModal, setShowFormulaModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const { summary, legacySettlement, teacher, classes = [], unassignedPaymentHistory = [] } = salaryData || {};
  const hourlyRate = Number(summary?.hourlyRate || 0);

  const toggleClassExpand = (classId) => {
    setExpandedClassId((prev) => (prev === classId ? null : classId));
  };

  const { unpaidClasses, paidClasses, filteredClasses } = useMemo(() => {
    const unpaid = classes.filter((c) => !isClassCleared(c));
    const paid = classes.filter((c) => isClassCleared(c));
    const base = classTab === "unpaid" ? unpaid : classTab === "paid" ? paid : classes;
    const q = searchQuery.toLowerCase().trim();
    const filtered = !q
      ? base
      : base.filter((cls) => (
          String(cls.title || "").toLowerCase().includes(q)
          || String(cls.code || "").toLowerCase().includes(q)
          || String(cls.courseTitle || "").toLowerCase().includes(q)
        ));
    return { unpaidClasses: unpaid, paidClasses: paid, filteredClasses: filtered };
  }, [classes, classTab, searchQuery]);

  const unpaidRemainingTotal = useMemo(
    () => summary?.unpaidClassesRemainingAmount ?? unpaidClasses.reduce((s, c) => s + Number(c.remainingAmount || 0), 0),
    [summary, unpaidClasses],
  );

  const paidClassesTotal = useMemo(
    () => summary?.paidClassesTotalAmount ?? paidClasses.reduce((s, c) => s + Number(c.paidAmount || 0), 0),
    [summary, paidClasses],
  );

  const upcomingTeachingSessions = useMemo(() => {
    const now = Date.now();
    return classes
      .flatMap((cls) =>
        (cls.sessions || []).map((s) => ({
          ...s,
          classId: cls.classId,
          classCode: cls.code,
          classTitle: cls.title,
          effectiveHourlyRate: cls.effectiveHourlyRate,
          avgDurationHours: cls.avgDurationHours,
        })),
      )
      .filter((s) => {
        const time = s.startTime ? new Date(s.startTime).getTime() : 0;
        return !s.isCompleted && time >= now - 60 * 60 * 1000;
      })
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
      .slice(0, 4);
  }, [classes]);

  if (!summary) return null;

  const faceStatusLabel =
    teacher?.faceEnrollmentStatus === "approved"
      ? "Face ID đã kích hoạt"
      : teacher?.faceEnrollmentStatus === "pending_approval"
        ? "Face ID chờ xác nhận"
        : "Chưa đăng ký Face ID";

  return (
    <div className="space-y-4">
      {/* Compact Header Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/80 bg-white/95 px-4 py-2.5 shadow-[0_6px_25px_rgba(32,78,120,0.06)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
        <div className="flex flex-wrap items-center gap-2">
          {hourlyRate > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Coins className="h-3.5 w-3.5" />
              Đơn giá cơ bản: <span className="font-mono font-black">{formatVnd(hourlyRate)}/h</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300">
              <AlertCircle className="h-3.5 w-3.5" />
              Chưa thiết lập đơn giá/h
            </span>
          )}

          <Link
            to="/lms/teach/settings#face-enrollment"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${
              teacher?.faceEnrollmentStatus === "approved"
                ? "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-sky-300"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <ScanFace className="h-3.5 w-3.5" />
            <span>{faceStatusLabel}</span>
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFormulaModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <HelpCircle className="h-3.5 w-3.5 text-slate-500" />
            <span>Công thức</span>
          </button>

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>{refreshing ? "Đang tải..." : "Làm mới"}</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 Separated KPI Cards (Unpaid Classes vs Paid Classes — NEVER lumped!) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-700 to-sky-800 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-100">
              Còn chờ thanh toán
            </span>
            <Wallet className="h-4 w-4 text-blue-100" />
          </div>
          <p className="mt-2 font-mono text-xl sm:text-2xl font-black tracking-tight">
            {formatVnd(unpaidRemainingTotal)}
          </p>
          <p className="mt-1 truncate text-[11px] text-blue-100/90">
            Từ {unpaidClasses.length} lớp chưa tất toán (tách riêng lớp cũ)
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-4 shadow-[0_6px_25px_rgba(32,78,120,0.06)] dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Lớp đã thanh toán xong
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-xl sm:text-2xl font-black text-emerald-700 dark:text-emerald-300">
            {formatVnd(paidClassesTotal)}
          </p>
          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
            {paidClasses.length} / {classes.length} lớp đã nhận đủ
          </p>
        </div>

        <div className={`rounded-2xl border p-4 shadow-[0_6px_25px_rgba(32,78,120,0.06)] dark:shadow-none ${
          (summary.attendancePendingSessions || 0) > 0
            ? "border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25"
            : "border-white/80 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95"
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Đối soát chấm công
            </span>
            <ShieldCheck className={`h-4 w-4 ${(summary.attendancePendingSessions || 0) > 0 ? "text-amber-500" : "text-indigo-500"}`} />
          </div>
          <p className={`mt-2 font-mono text-xl sm:text-2xl font-black ${
            (summary.attendancePendingSessions || 0) > 0
              ? "text-amber-700 dark:text-amber-300"
              : "text-[#102f63] dark:text-white"
          }`}>
            {(summary.attendancePendingSessions || 0) > 0
              ? `${summary.attendancePendingSessions} thiếu`
              : "Đủ công"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {summary.lateSessionsCount || 0} muộn · {summary.earlyLeaveSessionsCount || 0} về sớm
          </p>
        </div>

        <div className="rounded-2xl border border-white/80 bg-white/95 p-4 shadow-[0_6px_25px_rgba(32,78,120,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Tổng buổi &amp; dự kiến
            </span>
            <TrendingUp className="h-4 w-4 text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1 font-mono">
            <span className="text-xl sm:text-2xl font-black text-[#102f63] dark:text-white">
              {summary.completedSessions}
            </span>
            <span className="text-xs font-bold text-slate-400">/ {summary.totalSessions} buổi</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {summary.completedHours}h / {summary.totalHours}h · Còn {summary.remainingSessions} buổi
          </p>
        </div>
      </div>

      {/* Main 2-Column Content */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* Left: Separated Per-Class Cards */}
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/95 p-2 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setClassTab("all")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  classTab === "all"
                    ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                Tất cả lớp ({classes.length})
              </button>
              <button
                type="button"
                onClick={() => setClassTab("unpaid")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  classTab === "unpaid"
                    ? "bg-amber-500 text-white"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                Chưa thanh toán ({unpaidClasses.length})
              </button>
              <button
                type="button"
                onClick={() => setClassTab("paid")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  classTab === "paid"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                Đã thanh toán xong ({paidClasses.length})
              </button>
            </div>

            {classes.length > 2 && (
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm lớp, khóa học..."
                  className="h-8 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-blue-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            )}
          </div>

          {filteredClasses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white/90 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
              {classes.length === 0
                ? "Hiện bạn chưa được phân công phụ trách lớp học nào."
                : "Không có lớp học nào trong mục này."}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredClasses.map((cls) => {
                const isExpanded = expandedClassId === cls.classId;
                const cleared = isClassCleared(cls);
                const statusMeta = PAYMENT_STATUS_META[cls.paymentStatus] || PAYMENT_STATUS_META.pending;
                const clsHistory = cls.paymentHistory || [];

                return (
                  <div
                    key={cls.classId}
                    className={`overflow-hidden rounded-2xl border shadow-[0_6px_25px_rgba(32,78,120,0.06)] transition dark:shadow-none ${
                      cleared
                        ? "border-emerald-200/80 bg-emerald-50/15 dark:border-emerald-900/60 dark:bg-emerald-950/15"
                        : "border-white/85 bg-white/95 hover:border-sky-300 dark:border-slate-800 dark:bg-slate-900/95 dark:hover:border-sky-700"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleClassExpand(cls.classId)}
                      className="w-full p-4 text-left transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40 space-y-3"
                    >
                      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-black uppercase text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                              {cls.code}
                            </span>
                            <h4 className="truncate text-sm sm:text-base font-black text-[#102f63] dark:text-white">
                              {cls.title}
                            </h4>
                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusMeta.className}`}>
                              {statusMeta.label}
                            </span>
                            {cls.hasCustomRate && (
                              <span className="rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[9px] font-bold text-purple-700 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-300">
                                Đơn giá riêng
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {cls.courseTitle} · {formatDateRange(cls.firstSessionAt, cls.lastSessionAt)} · Đơn giá{" "}
                            <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                              {formatVnd(cls.effectiveHourlyRate)}/h
                            </strong>
                          </p>
                        </div>

                        <span className="self-end sm:self-center rounded-xl bg-slate-100 p-1.5 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </span>
                      </div>

                      {/* Per-Class Transparent Math Row */}
                      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 sm:grid-cols-5 dark:border-slate-800">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Buổi đủ công</p>
                          <p className="font-mono text-xs font-black text-slate-900 dark:text-white">
                            {cls.completedSessions}/{cls.totalSessions} buổi ({cls.completedHours}h)
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Lương giờ dạy</p>
                          <p className="font-mono text-xs font-black text-slate-900 dark:text-white">
                            {formatVnd(cls.accruedSalary)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Thưởng / Khấu trừ</p>
                          <p className="font-mono text-xs font-bold text-slate-600 dark:text-slate-300">
                            +{formatVnd(cls.bonusAmount || 0)} / -{formatVnd(cls.deductionAmount || 0)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-slate-400">Thực lĩnh / Đã nhận</p>
                          <p className="font-mono text-xs font-black text-blue-700 dark:text-sky-400">
                            {formatVnd(cls.netAccruedSalary ?? cls.accruedSalary)}
                          </p>
                          <p className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                            Đã nhận: {formatVnd(cls.paidAmount || 0)}
                          </p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-[10px] font-bold uppercase text-slate-400">Còn lại lớp này</p>
                          <p className={`font-mono text-xs sm:text-sm font-black ${
                            Number(cls.remainingAmount || 0) > 0
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}>
                            {formatVnd(cls.remainingAmount ?? cls.accruedSalary)}
                          </p>
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-slate-100 bg-slate-50/50 p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-950/40 space-y-3.5">
                        {/* Per-Class Settlement Notes & Payment History */}
                        {(cls.paymentNotes || clsHistory.length > 0 || cls.proofUrl) && (
                          <div className="rounded-xl border border-slate-200/80 bg-white p-3 text-xs space-y-2 dark:border-slate-800 dark:bg-slate-900">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-black text-slate-800 dark:text-white">
                                Quyết toán &amp; Lịch sử chi trả riêng lớp {cls.code}
                              </p>
                              {cls.proofUrl && (
                                <a
                                  href={cls.proofUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                                >
                                  Xem ảnh bill CK →
                                </a>
                              )}
                            </div>
                            {cls.paymentNotes && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                <strong>Ghi chú:</strong> {cls.paymentNotes}
                              </p>
                            )}
                            {clsHistory.length > 0 && (
                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                {clsHistory.map((item) => (
                                  <div
                                    key={item.id || item.externalPaymentId}
                                    className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-2 text-[11px] dark:border-slate-800 dark:bg-slate-800/60"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                        +{formatVnd(item.cashAmount + item.advanceAppliedAmount)}
                                      </span>
                                      <span className="font-mono text-[10px] text-slate-400">
                                        {item.paidAt ? new Date(item.paidAt).toLocaleDateString("vi-VN") : "—"}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 truncate text-slate-600 dark:text-slate-300">
                                      {item.transferReference || item.receiptCode ? `[${item.transferReference || item.receiptCode}] ` : ""}
                                      {item.notes || "Thanh toán lương lớp"}
                                    </p>
                                    <div className="mt-0.5 flex items-center justify-between text-[10px]">
                                      <span className="text-slate-500">
                                        Còn nợ sau đợt: <strong className="font-mono">{formatVnd(item.remainingAfter)}</strong>
                                      </span>
                                      {item.proofUrl && (
                                        <a
                                          href={item.proofUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="font-bold text-blue-600 hover:underline dark:text-sky-400"
                                        >
                                          Bill →
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Sessions Table for THIS CLASS */}
                        {(cls.sessions || []).length === 0 ? (
                          <p className="py-3 text-center text-xs italic text-slate-400">
                            Lớp này chưa có buổi học nào.
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
                            <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
                              <thead className="bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                                <tr>
                                  <th className="px-3 py-2.5">#</th>
                                  <th className="px-3 py-2.5">Buổi dạy</th>
                                  <th className="px-3 py-2.5">Ngày &amp; Giờ kế hoạch</th>
                                  <th className="px-3 py-2.5">Chấm công thực tế</th>
                                  <th className="px-3 py-2.5 text-center">Thời lượng</th>
                                  <th className="px-3 py-2.5 text-center">Trạng thái</th>
                                  <th className="px-3 py-2.5 text-right">Thành tiền</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {cls.sessions.map((sess) => {
                                  const startDate = sess.startTime ? new Date(sess.startTime) : null;
                                  const endDate = sess.endTime ? new Date(sess.endTime) : null;
                                  const dateStr = startDate && !Number.isNaN(startDate.getTime())
                                    ? startDate.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" })
                                    : "Chưa định";
                                  const startHm = startDate && !Number.isNaN(startDate.getTime())
                                    ? startDate.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
                                    : "";
                                  const endHm = endDate && !Number.isNaN(endDate.getTime())
                                    ? endDate.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
                                    : "";
                                  const fa = sess.faceAttendance || {};
                                  const fmtHm = (val) => (
                                    val && !Number.isNaN(new Date(val).getTime())
                                      ? new Date(val).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
                                      : "--:--"
                                  );
                                  const actualDuration = (() => {
                                    if (!fa.checkInAt || !fa.checkOutAt) return null;
                                    const mins = Math.max(0, Math.round((new Date(fa.checkOutAt) - new Date(fa.checkInAt)) / 60000));
                                    const h = Math.floor(mins / 60);
                                    const m = mins % 60;
                                    return h > 0 ? `${h}h${m > 0 ? ` ${m}p` : ""}` : `${m}p`;
                                  })();

                                  return (
                                    <tr
                                      key={sess.id}
                                      className={
                                        sess.isAttendancePending
                                          ? "bg-amber-50/40 dark:bg-amber-950/15"
                                          : sess.isCompleted
                                            ? "bg-emerald-50/20 dark:bg-emerald-950/15"
                                            : ""
                                      }
                                    >
                                      <td className="px-3 py-2.5 font-mono font-bold text-slate-400">
                                        {sess.sessionNumber}
                                      </td>
                                      <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white max-w-[190px] truncate">
                                        <Link
                                          to={`/lms/teach/classes/${cls.classId}/sessions/${sess.id}`}
                                          className="hover:text-blue-600 hover:underline dark:hover:text-sky-400"
                                        >
                                          {sess.title}
                                        </Link>
                                      </td>
                                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                        {dateStr}{" "}
                                        {startHm && <span className="text-slate-400">({startHm}–{endHm})</span>}
                                      </td>
                                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px]">
                                        {!fa.required && !fa.hasRecord ? (
                                          <span className="font-sans text-slate-400">Không bắt buộc</span>
                                        ) : (
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span>Vào: <strong>{fmtHm(fa.checkInAt)}</strong></span>
                                            {fa.lateMinutes > 0 && (
                                              <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                                +{fa.lateMinutes}p
                                              </span>
                                            )}
                                            <span className="text-slate-300 dark:text-slate-600">|</span>
                                            <span>Ra: <strong>{fmtHm(fa.checkOutAt)}</strong></span>
                                            {fa.earlyLeaveMinutes > 0 && (
                                              <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                                -{fa.earlyLeaveMinutes}p
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                      <td className="px-3 py-2.5 text-center whitespace-nowrap font-mono font-bold text-slate-800 dark:text-slate-200">
                                        {sess.durationHours}h
                                        {actualDuration && (
                                          <span className="block text-[9px] font-normal text-slate-400">
                                            TT: {actualDuration}
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                        {sess.isAttendancePending ? (
                                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
                                            <Clock className="h-3 w-3" /> Thiếu vào/ra
                                          </span>
                                        ) : sess.isCompleted ? (
                                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                                            <CheckCircle2 className="h-3 w-3" /> Đủ công
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                            Chưa diễn ra
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono font-black">
                                        {sess.isCompleted ? (
                                          <span className="text-emerald-600 dark:text-emerald-400">
                                            +{formatVnd(sess.earnedAmount)}
                                          </span>
                                        ) : (
                                          <span className="text-[11px] font-medium text-slate-400">
                                            {formatVnd(sess.projectedAmount)}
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
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Isolated Legacy Pre-Split Settlement Notice (ONLY if non-empty) */}
          {(legacySettlement || unassignedPaymentHistory.length > 0) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/20 space-y-1">
              <p className="font-black text-amber-900 dark:text-amber-200">
                Khoản quyết toán cũ trước khi tách theo từng lớp
              </p>
              {legacySettlement && (
                <p className="font-mono text-[11px] text-amber-800 dark:text-amber-300">
                  Thưởng +{formatVnd(legacySettlement.bonusAmount)} · Khấu trừ -{formatVnd(legacySettlement.deductionAmount)} · Đã nhận {formatVnd(legacySettlement.paidAmount)}
                </p>
              )}
              {legacySettlement?.notes && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300">{legacySettlement.notes}</p>
              )}
            </div>
          )}
        </div>

        {/* Right: Upcoming Sessions & Per-Class Breakdown Summary */}
        <div className="space-y-3">
          <div className="rounded-2xl border border-white/85 bg-white/95 p-4 shadow-[0_6px_25px_rgba(32,78,120,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <CalendarCheck className="h-4 w-4" />
              </span>
              <h3 className="text-xs font-black text-slate-900 dark:text-white">Tóm tắt theo từng lớp</h3>
            </div>

            <div className="space-y-2 text-xs">
              {classes.length === 0 ? (
                <p className="text-slate-400">Chưa có lớp học nào.</p>
              ) : (
                classes.map((cls) => {
                  const cleared = isClassCleared(cls);
                  return (
                    <button
                      key={cls.classId}
                      type="button"
                      onClick={() => setExpandedClassId(cls.classId)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-2 text-left transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-800/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-800 dark:text-slate-100">
                          {cls.code}: {cls.title}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {cls.completedSessions}/{cls.totalSessions} buổi · {cleared ? "Đã trả xong" : "Còn chờ trả"}
                        </p>
                      </div>
                      <span className={`shrink-0 font-mono text-[11px] font-black ${
                        cleared
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}>
                        {cleared ? formatVnd(cls.paidAmount) : formatVnd(cls.remainingAmount)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-white/85 bg-white/95 p-4 shadow-[0_6px_25px_rgba(32,78,120,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-sky-400">
                  <Calendar className="h-4 w-4" />
                </span>
                <h3 className="text-xs font-black text-slate-900 dark:text-white">Buổi dạy sắp tới</h3>
              </div>
              <Link
                to="/lms/teach/calendar"
                className="text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
              >
                Lịch dạy →
              </Link>
            </div>

            <div className="mt-3 space-y-2">
              {upcomingTeachingSessions.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-slate-400">
                  Chưa có buổi dạy kế tiếp
                </p>
              ) : (
                upcomingTeachingSessions.map((sess) => {
                  const d = sess.startTime ? new Date(sess.startTime) : null;
                  const dayNum = d ? String(d.getDate()).padStart(2, "0") : "--";
                  const monthLabel = d ? `T${d.getMonth() + 1}` : "";
                  const timeStr = d ? d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "";
                  const estFee = Math.round((sess.durationHours || sess.avgDurationHours || 2) * (sess.effectiveHourlyRate || hourlyRate));

                  return (
                    <Link
                      key={sess.id}
                      to={`/lms/teach/classes/${sess.classId}/sessions/${sess.id}`}
                      className="flex items-center justify-between gap-2 rounded-xl p-1.5 -mx-1.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                          <span className="text-xs font-black text-blue-600 dark:text-sky-400 leading-none">{dayNum}</span>
                          <span className="mt-0.5 text-[8px] font-bold text-slate-400 leading-none">{monthLabel}</span>
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-bold text-slate-800 dark:text-slate-100">
                            {sess.title}
                          </p>
                          <p className="truncate text-[10px] text-slate-400">
                            {sess.classCode} · {timeStr} ({sess.durationHours || 2}h)
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                        +{formatVnd(estFee)}
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Formula Modal */}
      {showFormulaModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowFormulaModal(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-white/80 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="flex items-center gap-2 text-sm font-black text-[#102f63] dark:text-white">
                <Coins className="h-4 w-4 text-emerald-600" />
                Cách tính thù lao tách riêng từng lớp
              </h3>
              <button
                type="button"
                onClick={() => setShowFormulaModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 font-mono text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                {summary.formulaNote || "Thực nhận mỗi lớp = (Số buổi đủ công × Số giờ × Đơn giá lớp) + Thưởng lớp - Khấu trừ lớp"}
              </div>
              <p>
                Mỗi lớp học có bảng tính, thưởng/khấu trừ, lịch sử thanh toán và trạng thái quyết toán <strong>riêng biệt hoàn toàn</strong> — lớp đã thanh toán xong không bao giờ bị gộp chung với lớp mới.
              </p>
            </div>
            <div className="text-right">
              <button
                type="button"
                onClick={() => setShowFormulaModal(false)}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
