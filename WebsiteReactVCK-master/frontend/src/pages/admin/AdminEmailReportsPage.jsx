import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudDownload,
  Download,
  ExternalLink,
  Eye,
  Filter,
  FlaskConical,
  Mail,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  SkipForward,
  Sparkles,
  User,
  Users,
  X,
} from "lucide-react";
import { useAuthContext } from "../../context/AuthContext";
import {
  adminEmailReportsExportUrl,
  fetchAdminEmailReports,
  sendAdminTestEmailRequest,
  syncAdminEmailReportsFromBrevo,
} from "../../features/api/lmsClient";
import Loading from "../../components/Loading.jsx";

const CARD_CLASS =
  "rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-[0_6px_24px_rgba(20,60,100,0.06)] dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none";
const FILTER_BAR_CLASS =
  "rounded-2xl border border-slate-200/80 bg-white/90 p-3.5 dark:border-slate-800 dark:bg-slate-900/90";
const INPUT_CLASS =
  "w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:focus:border-sky-500";
const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

const CATEGORY_BADGE_STYLE = {
  quiz_published:
    "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300",
  content_reuse:
    "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/50 dark:text-violet-300",
  homework_assigned:
    "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300",
  quiz_reminder_12h:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300",
  assignment_reminder_12h:
    "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/60 dark:bg-orange-950/50 dark:text-orange-300",
  quiz_close_report:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300",
  grading:
    "border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-300",
  enrollment:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/50 dark:text-blue-300",
  auth:
    "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  admin_test:
    "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-800/60 dark:bg-fuchsia-950/50 dark:text-fuchsia-300",
  general:
    "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

const ROLE_BADGE_STYLE = {
  student: "bg-sky-100/80 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
  teacher: "bg-emerald-100/80 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  admin: "bg-purple-100/80 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300",
  guest: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
};

const formatTimeVn = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

const formatDateVn = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

function StatusBadge({ status, label }) {
  if (status === "sent") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" />
        {label || "Đã gửi"}
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300">
        <AlertTriangle className="h-3 w-3" />
        {label || "Thất bại"}
      </span>
    );
  }
  if (status === "mock") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300">
        <FlaskConical className="h-3 w-3" />
        Mock
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      <SkipForward className="h-3 w-3" />
      {label || "Đã bỏ qua"}
    </span>
  );
}

export default function AdminEmailReportsPage() {
  const { authUser } = useAuthContext();

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [logs, setLogs] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    sent: 0,
    failed: 0,
    mock: 0,
    skipped: 0,
    successRate: null,
    uniqueRecipients: 0,
    last24hSent: 0,
    last7dSent: 0,
  });
  const [byCategory, setByCategory] = useState([]);
  const [byClass, setByClass] = useState([]);
  const [filterOptions, setFilterOptions] = useState({ classes: [], courses: [], categories: [] });
  const [providerHealth, setProviderHealth] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [syncingBrevo, setSyncingBrevo] = useState(false);

  // Filters
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  // Modals
  const [selectedLog, setSelectedLog] = useState(null);
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testNote, setTestNote] = useState("");
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setAppliedSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const activeFilters = useMemo(
    () => ({
      status: statusFilter,
      category: categoryFilter,
      classId: classFilter,
      recipientRole: roleFilter,
      from: fromDate,
      to: toDate,
      search: appliedSearch,
    }),
    [statusFilter, categoryFilter, classFilter, roleFilter, fromDate, toDate, appliedSearch],
  );

  const hasActiveFilter = Boolean(
    statusFilter !== "all"
    || categoryFilter !== "all"
    || classFilter !== "all"
    || roleFilter !== "all"
    || fromDate
    || toDate
    || appliedSearch,
  );

  const loadReports = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const res = await fetchAdminEmailReports({
        ...activeFilters,
        page,
        limit: 25,
      });
      if (!res?.success) throw new Error(res?.message || "Không thể tải báo cáo gửi mail.");
      const data = res.data || {};
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      setSummary(data.summary || {
        total: 0, sent: 0, failed: 0, mock: 0, skipped: 0,
        successRate: null, uniqueRecipients: 0, last24hSent: 0, last7dSent: 0,
      });
      setByCategory(Array.isArray(data.byCategory) ? data.byCategory : []);
      setByClass(Array.isArray(data.byClass) ? data.byClass : []);
      setFilterOptions(data.filterOptions || { classes: [], courses: [], categories: [] });
      setProviderHealth(data.providerHealth || null);
      setPagination(data.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
    } catch (err) {
      console.error("Error loading email reports:", err);
      setLogs([]);
      setErrorMessage(err?.message || "Không thể tải báo cáo gửi mail.");
    } finally {
      setLoading(false);
    }
  }, [activeFilters, page]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const resetFilters = () => {
    setStatusFilter("all");
    setCategoryFilter("all");
    setClassFilter("all");
    setRoleFilter("all");
    setFromDate("");
    setToDate("");
    setSearchInput("");
    setAppliedSearch("");
    setPage(1);
  };

  const openTestModal = () => {
    setTestEmail(authUser?.email || "");
    setTestNote("");
    setTestModalOpen(true);
  };

  const handleSendTestEmail = async (e) => {
    e.preventDefault();
    const email = testEmail.trim();
    if (!email) {
      toast.error("Vui lòng nhập địa chỉ email nhận kiểm tra.");
      return;
    }
    setSendingTest(true);
    try {
      const res = await sendAdminTestEmailRequest({ email, note: testNote.trim() });
      toast.success(res?.message || `Đã gửi email kiểm tra tới ${email}`);
      setTestModalOpen(false);
      loadReports();
    } catch (err) {
      toast.error(err?.message || "Không thể gửi email kiểm tra.");
      loadReports();
    } finally {
      setSendingTest(false);
    }
  };

  const handleSyncFromBrevo = async () => {
    setSyncingBrevo(true);
    try {
      const res = await syncAdminEmailReportsFromBrevo({ days: 90 });
      toast.success(res?.message || "Đã đồng bộ lịch sử gửi mail từ Brevo.");
      setPage(1);
      await loadReports();
    } catch (err) {
      toast.error(err?.message || "Không thể đồng bộ lịch sử từ Brevo.");
    } finally {
      setSyncingBrevo(false);
    }
  };

  const exportXlsxHref = useMemo(
    () => adminEmailReportsExportUrl({ ...activeFilters, format: "xlsx" }),
    [activeFilters],
  );

  return (
    <div className="min-w-0 space-y-5 pb-10">
      {/* Header */}
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-[#102f63] dark:text-white">
              Báo cáo gửi mail
            </h1>
            {providerHealth && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  providerHealth.isConfigured
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    providerHealth.isConfigured ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {providerHealth.isConfigured
                  ? `Brevo hoạt động · ${providerHealth.senderEmail}`
                  : "Chế độ Mock (chưa có BREVO_API_KEY)"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Theo dõi toàn bộ email đã gửi từ hệ thống: gửi cho ai, thuộc lớp/khóa nào, lý do gửi là gì và trạng thái giao nhận Brevo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncFromBrevo}
            disabled={syncingBrevo || loading}
            className={BTN_SECONDARY}
            title="Kéo lại toàn bộ lịch sử email Moly Course (bao gồm khóa Record, lớp Live, Quiz, Chấm bài...) từ Brevo 90 ngày qua"
          >
            <CloudDownload className={`h-3.5 w-3.5 ${syncingBrevo ? "animate-pulse text-blue-600" : ""}`} />
            <span>{syncingBrevo ? "Đang đồng bộ Brevo..." : "Đồng bộ từ Brevo"}</span>
          </button>
          <button type="button" onClick={openTestModal} className={BTN_PRIMARY}>
            <Send className="h-3.5 w-3.5" />
            <span>Gửi mail kiểm tra</span>
          </button>
          <a href={exportXlsxHref} className={BTN_SECONDARY}>
            <Download className="h-3.5 w-3.5" />
            <span>Xuất Excel</span>
          </a>
          <button type="button" onClick={loadReports} disabled={loading} className={BTN_SECONDARY}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </header>

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className={`${CARD_CLASS} p-4`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Tổng lượt gửi
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
              <Mail className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
            {summary.total.toLocaleString("vi-VN")}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            24h qua: <strong className="text-slate-700 dark:text-slate-200">{summary.last24hSent}</strong> · 7 ngày:{" "}
            <strong className="text-slate-700 dark:text-slate-200">{summary.last7dSent}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={() => { setStatusFilter(statusFilter === "sent" ? "all" : "sent"); setPage(1); }}
          className={`${CARD_CLASS} p-4 text-left transition hover:border-emerald-300 dark:hover:border-emerald-700 ${
            statusFilter === "sent" ? "ring-2 ring-emerald-500/40" : ""
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Gửi thành công
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
              {summary.sent.toLocaleString("vi-VN")}
            </span>
            {summary.successRate !== null && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                {summary.successRate}%
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Đã có xác nhận từ Brevo API
          </p>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter(statusFilter === "failed" ? "all" : "failed"); setPage(1); }}
          className={`${CARD_CLASS} p-4 text-left transition hover:border-rose-300 dark:hover:border-rose-700 ${
            statusFilter === "failed" ? "ring-2 ring-rose-500/40" : ""
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Gửi thất bại
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-rose-600 dark:text-rose-400">
            {summary.failed.toLocaleString("vi-VN")}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Bấm vào thẻ để lọc các mail lỗi
          </p>
        </button>

        <div className={`${CARD_CLASS} p-4`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Người nhận duy nhất
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
            {summary.uniqueRecipients.toLocaleString("vi-VN")}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Mock: <strong className="text-amber-600 dark:text-amber-400">{summary.mock}</strong> · Bỏ qua:{" "}
            <strong className="text-slate-700 dark:text-slate-200">{summary.skipped}</strong>
          </p>
        </div>
      </section>

      {/* Quick Category & Class Breakdown */}
      {(byCategory.length > 0 || byClass.length > 0) && (
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {/* Breakdown by Reason / Category */}
          <div className={`${CARD_CLASS} p-4`}>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                Phân bổ theo lý do gửi
              </h2>
              {categoryFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => { setCategoryFilter("all"); setPage(1); }}
                  className="text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                >
                  Xem tất cả
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {byCategory.map((item) => {
                const active = categoryFilter === item.category;
                return (
                  <button
                    key={item.category}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(active ? "all" : item.category);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                        : CATEGORY_BADGE_STYLE[item.category] || CATEGORY_BADGE_STYLE.general
                    }`}
                  >
                    <span>{item.label}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.2 text-[10px] font-black ${
                        active ? "bg-white/20 text-white" : "bg-white/70 text-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
                      }`}
                    >
                      {item.total}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Breakdown by Class */}
          <div className={`${CARD_CLASS} p-4`}>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <BookOpen className="h-3.5 w-3.5 text-emerald-500" />
                Top lớp / khóa Record nhận mail nhiều nhất
              </h2>
              {classFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => { setClassFilter("all"); setPage(1); }}
                  className="text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                >
                  Xem tất cả
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {byClass.slice(0, 8).map((item) => {
                const key = item.filterKey || (item.liveClassId ? String(item.liveClassId) : "none");
                const active = classFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setClassFilter(active ? "all" : key);
                      setPage(1);
                    }}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    {item.isRecord && (
                      <span
                        className={`rounded px-1 text-[9px] font-black uppercase ${
                          active ? "bg-white/25 text-white" : "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-950/70 dark:text-fuchsia-300"
                        }`}
                      >
                        Record
                      </span>
                    )}
                    <span className="truncate max-w-[180px]">{item.classTitle}</span>
                    <span
                      className={`rounded-md px-1.5 text-[10px] font-black ${
                        active ? "bg-white/20 text-white" : "bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      }`}
                    >
                      {item.total}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Detailed Filters Bar */}
      <section className={FILTER_BAR_CLASS}>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          {/* Search */}
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm người nhận, email, lớp, tiêu đề, tên quiz..."
              className={`${INPUT_CLASS} pl-8`}
            />
          </div>

          {/* Class / Record Course selector */}
          <select
            value={classFilter}
            onChange={(e) => { setClassFilter(e.target.value); setPage(1); }}
            aria-label="Lọc theo lớp học hoặc khóa Record"
            className={INPUT_CLASS}
          >
            <option value="all">Tất cả lớp &amp; khóa học</option>
            <option value="record">Tất cả Khóa học Record</option>
            <option value="none">Hệ thống / Tài khoản</option>
            {(filterOptions.classes || []).length > 0 && (
              <optgroup label="Lớp học trực tiếp (Live)">
                {(filterOptions.classes || []).map((cls) => (
                  <option key={cls.id} value={String(cls.id)}>
                    {cls.title} {cls.courseTitle ? `(${cls.courseTitle})` : ""}
                  </option>
                ))}
              </optgroup>
            )}
            {(filterOptions.courses || []).length > 0 && (
              <optgroup label="Khóa học Record / Khóa học">
                {(filterOptions.courses || []).map((course) => (
                  <option key={course.id} value={`course:${course.id}`}>
                    {course.isRecordCourse ? "[Record] " : ""}{course.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          {/* Category selector */}
          <select
            value={categoryFilter}
            onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
            aria-label="Lọc theo lý do gửi"
            className={INPUT_CLASS}
          >
            <option value="all">Tất cả lý do gửi</option>
            {(filterOptions.categories || []).map((cat) => (
              <option key={cat.key} value={cat.key}>
                {cat.label}
              </option>
            ))}
          </select>

          {/* Status selector */}
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            aria-label="Lọc theo trạng thái"
            className={INPUT_CLASS}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="sent">Đã gửi thành công</option>
            <option value="failed">Gửi thất bại</option>
            <option value="mock">Chế độ Mock</option>
            <option value="skipped">Đã bỏ qua</option>
          </select>

          {/* Recipient role selector */}
          <select
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
            aria-label="Lọc theo vai trò người nhận"
            className={INPUT_CLASS}
          >
            <option value="all">Tất cả người nhận</option>
            <option value="student">Học viên</option>
            <option value="teacher">Giảng viên</option>
            <option value="admin">Quản trị viên</option>
            <option value="guest">Khách / Đăng ký mới</option>
          </select>
        </div>

        {/* Date range + Reset */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-bold">
              <Filter className="h-3.5 w-3.5" />
              Khoảng ngày:
            </span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
            <span>→</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => { setToDate(e.target.value); setPage(1); }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <X className="h-3.5 w-3.5" />
              Xóa bộ lọc
            </button>
          )}
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <span>{errorMessage}</span>
          <button type="button" onClick={loadReports} className="font-bold underline">
            Thử lại
          </button>
        </div>
      )}

      {/* Email Delivery Log Table */}
      <section className={`${CARD_CLASS} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Lịch sử gửi email ({pagination.total.toLocaleString("vi-VN")} bản ghi)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Hiển thị rõ người nhận, lớp học, lý do gửi và kết quả giao nhận Brevo. Bấm biểu tượng xem để kiểm tra đầy đủ.
            </p>
          </div>
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Trang {pagination.page} / {pagination.totalPages}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-3.5 py-2.5">Thời gian</th>
                <th className="px-3.5 py-2.5">Gửi cho ai</th>
                <th className="px-3.5 py-2.5">Cho lớp nào</th>
                <th className="px-3.5 py-2.5">Gửi vì cái gì &amp; Tiêu đề</th>
                <th className="px-3.5 py-2.5 text-center">Trạng thái</th>
                <th className="px-3.5 py-2.5 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800/70 dark:text-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-14">
                    <Loading loading={true} text="Đang tải báo cáo gửi mail..." fullScreen={false} />
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    Không có bản ghi gửi email nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr
                    key={log.id}
                    className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    {/* Time & Source */}
                    <td className="whitespace-nowrap px-3.5 py-3 align-top">
                      <div className="flex items-center gap-1 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100">
                        <Clock className="h-3 w-3 shrink-0 text-slate-400" />
                        <span>{formatTimeVn(log.sentAt || log.createdAt)}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDateVn(log.sentAt || log.createdAt)}
                      </div>
                      <span className="mt-1 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {log.triggerSourceLabel}
                      </span>
                    </td>

                    {/* Recipient */}
                    <td className="px-3.5 py-3 align-top">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                        <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="max-w-[190px] truncate">
                          {log.recipientName || log.recipientEmail.split("@")[0]}
                        </span>
                      </div>
                      <div className="mt-0.5 max-w-[220px] truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {log.recipientEmail}
                      </div>
                      <span
                        className={`mt-1 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          ROLE_BADGE_STYLE[log.recipientRole] || ROLE_BADGE_STYLE.guest
                        }`}
                      >
                        {log.recipientRoleLabel}
                      </span>
                    </td>

                    {/* Class / Course / Session */}
                    <td className="px-3.5 py-3 align-top">
                      {log.classTitle ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {log.isRecord && (
                              <span className="inline-block rounded-md bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-extrabold text-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-300">
                                Khóa Record
                              </span>
                            )}
                            <span className="max-w-[210px] font-bold text-slate-900 dark:text-white leading-snug">
                              {log.classTitle}
                            </span>
                          </div>
                          {log.courseTitle && log.courseTitle !== log.classTitle && (
                            <div className="mt-0.5 max-w-[210px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                              Khóa: {log.courseTitle}
                            </div>
                          )}
                          {log.sessionTitle && (
                            <div className="mt-0.5 max-w-[210px] truncate text-[11px] text-blue-600 dark:text-sky-400">
                              {log.sessionTitle}
                            </div>
                          )}
                        </>
                      ) : log.courseTitle ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {log.isRecord && (
                              <span className="inline-block rounded-md bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-extrabold text-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-300">
                                Khóa Record
                              </span>
                            )}
                            <span className="max-w-[210px] font-bold text-slate-900 dark:text-white">
                              {log.courseTitle}
                            </span>
                          </div>
                          <span className="mt-0.5 inline-block text-[10px] font-semibold text-slate-400">
                            {log.isRecord ? "Khóa Record độc lập" : "Cấp khóa học"}
                          </span>
                        </>
                      ) : (
                        <span className="inline-block rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Hệ thống / Tài khoản
                        </span>
                      )}
                    </td>

                    {/* Reason & Subject */}
                    <td className="px-3.5 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[10px] font-extrabold ${
                            CATEGORY_BADGE_STYLE[log.category] || CATEGORY_BADGE_STYLE.general
                          }`}
                        >
                          {log.categoryLabel}
                        </span>
                        {log.entityTitle && (
                          <span className="max-w-[220px] truncate text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            • {log.entityTitle}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                        {log.reasonLabel}
                      </div>
                      <div className="mt-0.5 max-w-[360px] truncate text-[11px] text-slate-500 dark:text-slate-400" title={log.subject}>
                        {log.subject}
                      </div>
                    </td>

                    {/* Status */}
                    <td className="px-3.5 py-3 text-center align-top">
                      <StatusBadge status={log.status} label={log.statusLabel} />
                      {log.errorMessage && (
                        <div
                          className="mx-auto mt-1 max-w-[160px] truncate text-[10px] font-medium text-rose-600 dark:text-rose-400"
                          title={log.errorMessage}
                        >
                          {log.errorMessage}
                        </div>
                      )}
                    </td>

                    {/* Inspect */}
                    <td className="px-3.5 py-3 text-right align-top">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-sky-700 dark:hover:bg-sky-950/40 dark:hover:text-sky-400"
                        title="Xem chi tiết bản ghi gửi mail"
                        aria-label="Xem chi tiết bản ghi gửi mail"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Hiển thị trang <strong>{pagination.page}</strong> / {pagination.totalPages} ({pagination.total.toLocaleString("vi-VN")} bản ghi)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={BTN_SECONDARY}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Trước
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages || loading}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className={BTN_SECONDARY}
              >
                Sau
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Detail Modal */}
      {selectedLog && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSelectedLog(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5 dark:border-slate-800">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Chi tiết bản ghi gửi email #{selectedLog.id}
                  </h3>
                  <StatusBadge status={selectedLog.status} label={selectedLog.statusLabel} />
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {formatTimeVn(selectedLog.sentAt || selectedLog.createdAt)} · {formatDateVn(selectedLog.sentAt || selectedLog.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Gửi cho ai</div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  {selectedLog.recipientName || "—"} ({selectedLog.recipientRoleLabel})
                </div>
                <div className="mt-0.5 font-mono text-slate-600 dark:text-slate-300">{selectedLog.recipientEmail}</div>
              </div>

              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Lớp / Khóa học</div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  {selectedLog.classTitle || "Hệ thống / Không gắn lớp"}
                </div>
                {selectedLog.courseTitle && (
                  <div className="mt-0.5 text-slate-600 dark:text-slate-300">Khóa: {selectedLog.courseTitle}</div>
                )}
                {selectedLog.sessionTitle && (
                  <div className="mt-0.5 text-blue-600 dark:text-sky-400">Buổi: {selectedLog.sessionTitle}</div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 sm:col-span-2 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Gửi vì cái gì</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[10px] font-extrabold ${
                      CATEGORY_BADGE_STYLE[selectedLog.category] || CATEGORY_BADGE_STYLE.general
                    }`}
                  >
                    {selectedLog.categoryLabel}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">{selectedLog.eventType}</span>
                </div>
                <div className="mt-1.5 font-bold text-slate-900 dark:text-white">{selectedLog.reasonLabel}</div>
                <div className="mt-1 text-slate-600 dark:text-slate-300">
                  <strong>Tiêu đề:</strong> {selectedLog.subject}
                </div>
                {selectedLog.entityTitle && (
                  <div className="mt-1 text-slate-600 dark:text-slate-300">
                    <strong>Đối tượng:</strong> {selectedLog.entityTitle}
                    {selectedLog.entityId ? ` (#${selectedLog.entityId})` : ""}
                  </div>
                )}
                {selectedLog.actionUrl && (
                  <div className="mt-1.5">
                    <a
                      href={selectedLog.actionUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-blue-600 hover:underline dark:text-sky-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở liên kết trong email
                    </a>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Nguồn kích hoạt</div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">{selectedLog.triggerSourceLabel}</div>
                <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                  Người thao tác: {selectedLog.actorName || (selectedLog.triggerSource === "worker" ? "Worker tự động" : "Hệ thống")}
                </div>
                {selectedLog.templateName && (
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">{selectedLog.templateName}</div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Thông tin Brevo</div>
                <div className="mt-1 font-mono text-[11px] break-all text-slate-700 dark:text-slate-200">
                  {selectedLog.providerMessageId || "Không có Message ID"}
                </div>
              </div>

              {selectedLog.errorMessage && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-3 sm:col-span-2 dark:border-rose-900/60 dark:bg-rose-950/40">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                    Chi tiết lỗi
                  </div>
                  <div className="mt-1 font-mono text-xs text-rose-700 dark:text-rose-300 break-words">
                    {selectedLog.errorMessage}
                  </div>
                </div>
              )}

              {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 && (
                <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 sm:col-span-2 dark:border-slate-800 dark:bg-slate-800/50">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Metadata kỹ thuật</div>
                  <pre className="mt-1.5 overflow-x-auto rounded-xl bg-slate-900 p-2.5 text-[11px] text-slate-100">
                    {JSON.stringify(selectedLog.metadata, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Send Test Email Modal */}
      {testModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => !sendingTest && setTestModalOpen(false)}
        >
          <form
            onSubmit={handleSendTestEmail}
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">Gửi email kiểm tra</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Xác minh kết nối Brevo trực tiếp từ hệ thống.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={sendingTest}
                onClick={() => setTestModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Email người nhận
                </label>
                <input
                  type="email"
                  required
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="admin@gmail.com"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Ghi chú kiểm tra (tuỳ chọn)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={testNote}
                  onChange={(e) => setTestNote(e.target.value)}
                  placeholder="Ví dụ: Kiểm tra Brevo sau khi nâng cấp luồng mail"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={sendingTest}
                onClick={() => setTestModalOpen(false)}
                className={BTN_SECONDARY}
              >
                Hủy
              </button>
              <button type="submit" disabled={sendingTest} className={BTN_PRIMARY}>
                <Send className="h-3.5 w-3.5" />
                <span>{sendingTest ? "Đang gửi..." : "Gửi ngay"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
