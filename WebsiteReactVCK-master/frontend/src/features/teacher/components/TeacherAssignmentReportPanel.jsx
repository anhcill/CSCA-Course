import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiEdit3,
  FiFileText,
  FiRefreshCw,
  FiSearch,
  FiSidebar,
  FiUsers,
} from "react-icons/fi";
import Loading from "../../../components/Loading.jsx";
import { fetchTeacherAssignmentReport } from "../../api/lmsClient";
import TeacherAssignmentGradingModal from "./TeacherAssignmentGradingModal";

export default function TeacherAssignmentReportPanel({
  assignment,
  sidebarOpen = true,
  onToggleSidebar = null,
  initialSubmissionId = null,
  onAssignmentGraded = null,
}) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [tabFilter, setTabFilter] = useState("all"); // "pending_grading" | "all" | "submitted" | "not_started"
  const [search, setSearch] = useState("");
  const [selectedStudent, setSelectedStudent] = useState(null);
  const suggestedFilterRef = useRef(false);
  const deepLinkOpenedRef = useRef(null);

  useEffect(() => {
    setTabFilter("all");
    setSearch("");
    setSelectedStudent(null);
    suggestedFilterRef.current = false;
  }, [assignment?.id]);

  const loadReport = useCallback(async () => {
    if (!assignment?.id) return;
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetchTeacherAssignmentReport(assignment.id);
      if (res?.success && res?.data) {
        setData(res.data);
      } else {
        throw new Error(res?.message || "Không thể tải báo cáo bài tập");
      }
    } catch (err) {
      console.error("Không thể tải báo cáo bài tập tự luận:", err);
      setData(null);
      setLoadError(err?.message || "Không thể tải báo cáo bài tập tự luận này.");
    } finally {
      setLoading(false);
    }
  }, [assignment?.id]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const summary = data?.summary || {
    totalStudents: 0,
    submittedCount: 0,
    unsubmittedCount: 0,
    pendingGradingCount: 0,
    gradedCount: 0,
    submissionRate: 0,
    avgScore: null,
    maxScore: null,
    passedCount: 0,
    distribution: { excellent: 0, good: 0, average: 0, weak: 0 },
  };
  const assignmentMeta = data?.assignment || assignment;
  const students = useMemo(() => data?.students || [], [data?.students]);

  useEffect(() => {
    if (!suggestedFilterRef.current && summary.pendingGradingCount > 0) {
      suggestedFilterRef.current = true;
      setTabFilter("pending_grading");
    }
  }, [summary.pendingGradingCount]);

  useEffect(() => {
    if (!initialSubmissionId || deepLinkOpenedRef.current === initialSubmissionId || !students.length) return;
    const match = students.find((s) => String(s.submissionId || "") === String(initialSubmissionId));
    if (match) {
      deepLinkOpenedRef.current = initialSubmissionId;
      setSelectedStudent(match);
    }
  }, [initialSubmissionId, students]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => {
        if (tabFilter === "pending_grading" && !s.pendingGrading) return false;
        if (tabFilter === "submitted" && s.status !== "submitted") return false;
        if (tabFilter === "not_started" && s.status !== "not_started") return false;
        if (q) {
          const hit =
            (s.fullName || "").toLowerCase().includes(q) ||
            (s.username || "").toLowerCase().includes(q) ||
            (s.email || "").toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ap = a.pendingGrading ? 1 : 0;
        const bp = b.pendingGrading ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return String(a.fullName || a.username || "").localeCompare(String(b.fullName || b.username || ""), "vi");
      });
  }, [students, tabFilter, search]);

  const gradingQueue = useMemo(
    () =>
      students
        .filter((s) => s.status === "submitted" && s.submissionId)
        .sort((a, b) => {
          const ap = a.pendingGrading ? 1 : 0;
          const bp = b.pendingGrading ? 1 : 0;
          if (ap !== bp) return bp - ap;
          return String(a.fullName || a.username || "").localeCompare(String(b.fullName || b.username || ""), "vi");
        }),
    [students],
  );

  const selectedIndex = selectedStudent
    ? gradingQueue.findIndex((s) => String(s.submissionId) === String(selectedStudent.submissionId))
    : -1;

  const passRate = summary.gradedCount > 0 ? Math.round((summary.passedCount / summary.gradedCount) * 100) : null;
  const distributionItems = [
    { key: "excellent", label: "Xuất sắc", range: "≥ 80%", value: summary.distribution?.excellent || 0, color: "#10b981" },
    { key: "good", label: "Khá", range: "65–79%", value: summary.distribution?.good || 0, color: "#3b82f6" },
    { key: "average", label: "Trung bình", range: "50–64%", value: summary.distribution?.average || 0, color: "#f59e0b" },
    { key: "weak", label: "Cần cố gắng", range: "< 50%", value: summary.distribution?.weak || 0, color: "#f43f5e" },
  ];
  const distributionTotal = distributionItems.reduce((total, item) => total + item.value, 0);

  const handleExportCSV = () => {
    if (!students.length) {
      toast.error("Không có dữ liệu học viên để xuất file");
      return;
    }
    const headers = ["STT", "Họ và tên", "Tên đăng nhập", "Email", "Trạng thái", "Điểm", "Điểm tối đa", "Tỷ lệ (%)", "Nộp lúc"];
    const rows = students.map((s, idx) => [
      idx + 1,
      `"${(s.fullName || "").replace(/"/g, '""')}"`,
      `"${(s.username || "").replace(/"/g, '""')}"`,
      `"${(s.email || "").replace(/"/g, '""')}"`,
      `"${s.status === "submitted" ? (s.pendingGrading ? "Chờ chấm" : "Đã chấm") : "Chưa làm"}"`,
      s.score ?? "",
      s.maxScore ?? assignmentMeta?.maxScore ?? 10,
      s.scorePercentage != null ? `${s.scorePercentage}%` : "",
      `"${s.submittedAt ? new Date(s.submittedAt).toLocaleString("vi-VN") : ""}"`,
    ]);
    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const cleanTitle = (assignmentMeta?.title || "bai_tap").replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9-]/g, "_");
    link.href = url;
    link.download = `Bao_cao_tu_luan_${cleanTitle}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("Đã xuất file báo cáo bài tập tự luận!");
  };

  const isRecord = Boolean(assignmentMeta?.isRecord);

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-white dark:bg-slate-900">
      {/* Header đồng nhất với QuizStatsModal */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 xl:inline-flex"
              title={sidebarOpen ? "Ẩn danh sách bài để mở rộng báo cáo" : "Hiện danh sách bài"}
            >
              <FiSidebar className="h-4 w-4" />
            </button>
          )}
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white shadow-xs">
            <FiFileText className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-sm font-black text-slate-950 dark:text-white sm:text-base">
                {assignmentMeta?.title}
              </h2>
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase ${
                isRecord
                  ? "bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300"
                  : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
              }`}>
                {isRecord ? "Record" : "Live"}
              </span>
              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                Bài tập tự luận · {assignmentMeta?.maxScore || 10}đ
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {assignmentMeta?.courseTitle} · {assignmentMeta?.classTitle}
              {assignmentMeta?.sessionTitle ? ` · ${assignmentMeta.sessionTitle}` : ""}
              {assignmentMeta?.dueDate
                ? ` · Hạn: ${new Date(assignmentMeta.dueDate).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={loading || !students.length}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <FiDownload className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span className="hidden md:inline">Xuất Excel</span>
          </button>
          <button
            type="button"
            onClick={loadReport}
            disabled={loading}
            className="rounded-xl border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Làm mới"
          >
            <FiRefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Sub-header tab bar đồng nhất */}
      <div className="flex shrink-0 items-center gap-1 border-b border-slate-200/80 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-5">
        <div className="-mb-px inline-flex items-center gap-2 border-b-2 border-sky-600 px-3.5 py-2.5 text-xs font-black text-sky-700 dark:border-sky-400 dark:text-sky-300">
          <FiUsers className="h-3.5 w-3.5" />
          <span>Báo cáo học viên</span>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-black text-sky-700 dark:bg-sky-950 dark:text-sky-300">
            {summary.submittedCount}/{summary.totalStudents}
          </span>
          {summary.pendingGradingCount > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-white">
              {summary.pendingGradingCount} chờ chấm
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-4 dark:bg-slate-950/30 sm:p-5">
        {loading ? (
          <Loading loading text="Đang tải báo cáo bài tập tự luận..." fullScreen={false} className="py-16" />
        ) : loadError ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
            <p className="font-bold">{loadError}</p>
            <button
              type="button"
              onClick={loadReport}
              className="mt-3 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
            >
              Thử lại
            </button>
          </div>
        ) : (
          <>
            {/* 4 KPI cards đồng nhất */}
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setTabFilter("submitted")}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  tabFilter === "submitted"
                    ? "border-emerald-400 bg-emerald-50/70 ring-1 ring-emerald-500/20 dark:border-emerald-600 dark:bg-emerald-950/30"
                    : "border-slate-200/90 bg-white hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Đã nộp bài</span>
                  <span className="rounded-full bg-emerald-50 px-1.5 text-[10px] font-black text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
                    {summary.submissionRate}%
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                    {summary.submittedCount}
                  </span>
                  <span className="text-[11px] font-bold text-slate-400">/ {summary.totalStudents} HV</span>
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${Math.min(100, Math.max(0, Number(summary.submissionRate) || 0))}%` }}
                  />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTabFilter("not_started")}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  tabFilter === "not_started"
                    ? "border-rose-400 bg-rose-50/70 ring-1 ring-rose-500/20 dark:border-rose-600 dark:bg-rose-950/30"
                    : "border-slate-200/90 bg-white hover:border-rose-300 dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Chưa làm</span>
                  <FiAlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-black tabular-nums text-rose-600 dark:text-rose-400">
                    {summary.unsubmittedCount}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">học viên</span>
                </div>
                <p className="mt-0.5 truncate text-[10px] font-medium text-slate-400">
                  {summary.unsubmittedCount > 0 ? "Bấm lọc danh sách cần nhắc" : "Tất cả đã nộp"}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setTabFilter("pending_grading")}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  tabFilter === "pending_grading"
                    ? "border-amber-400 bg-amber-50/70 ring-1 ring-amber-500/20 dark:border-amber-600 dark:bg-amber-950/30"
                    : "border-slate-200/90 bg-white hover:border-amber-300 dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Cần chấm TL</span>
                  <FiEdit3 className={`h-3.5 w-3.5 ${summary.pendingGradingCount > 0 ? "text-amber-500" : "text-sky-500"}`} />
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className={`text-xl font-black tabular-nums ${
                    summary.pendingGradingCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-sky-600 dark:text-sky-400"
                  }`}>
                    {summary.pendingGradingCount}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">bài chờ</span>
                </div>
                <p className="mt-0.5 truncate text-[10px] font-medium text-slate-400">
                  {summary.gradedCount} bài tự luận đã chấm
                </p>
              </button>

              <button
                type="button"
                onClick={() => setTabFilter("all")}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  tabFilter === "all"
                    ? "border-sky-400 bg-sky-50/60 ring-1 ring-sky-500/20 dark:border-sky-600 dark:bg-sky-950/30"
                    : "border-slate-200/90 bg-white hover:border-sky-300 dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Điểm TB</span>
                  <span className="rounded-full bg-indigo-50 px-1.5 text-[10px] font-black text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                    Đạt: {passRate === null ? "—" : `${passRate}%`}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-black tabular-nums text-slate-950 dark:text-white">
                    {summary.avgScore !== null ? `${summary.avgScore}%` : "—"}
                  </span>
                  {summary.maxScore !== null && (
                    <span className="text-[11px] font-semibold text-slate-400">max {summary.maxScore}%</span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-[10px] font-medium text-slate-400">
                  Đạt ≥ 60% ({summary.passedCount}/{summary.gradedCount})
                </p>
              </button>
            </div>

            {/* Thanh phổ điểm */}
            <div className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px]">
                <span className="font-black text-slate-700 dark:text-slate-200">Phổ điểm:</span>
                {distributionItems.map((item) => (
                  <span key={item.key} className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="font-semibold text-slate-600 dark:text-slate-300">{item.label}</span>
                    <b className="font-black tabular-nums text-slate-950 dark:text-white">{item.value}</b>
                  </span>
                ))}
              </div>
              {distributionTotal > 0 && (
                <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  {distributionItems.map((item) =>
                    item.value > 0 ? (
                      <div
                        key={item.key}
                        style={{ width: `${(item.value / distributionTotal) * 100}%`, backgroundColor: item.color }}
                      />
                    ) : null,
                  )}
                </div>
              )}
            </div>

            {/* Filter + Search */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800/80">
                {[
                  { key: "pending_grading", label: `Cần chấm (${summary.pendingGradingCount})` },
                  { key: "all", label: `Tất cả (${summary.totalStudents})` },
                  { key: "submitted", label: `Đã nộp (${summary.submittedCount})` },
                  { key: "not_started", label: `Chưa làm (${summary.unsubmittedCount})` },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setTabFilter(tab.key)}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-black transition ${
                      tabFilter === tab.key
                        ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <FiSearch className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm tên, username, email..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs font-medium outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Table */}
            {filteredStudents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs font-semibold text-slate-400 dark:border-slate-800 dark:bg-slate-900">
                Không tìm thấy học viên nào phù hợp với bộ lọc.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="w-10 px-2.5 py-2.5 text-center">#</th>
                      <th className="px-3 py-2.5">Học viên</th>
                      <th className="whitespace-nowrap px-2.5 py-2.5 text-center">Trạng thái</th>
                      <th className="whitespace-nowrap px-2.5 py-2.5 text-center">Điểm</th>
                      <th className="whitespace-nowrap px-2.5 py-2.5">Nộp lúc</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {filteredStudents.map((student, index) => {
                      const isSubmitted = student.status === "submitted";
                      return (
                        <tr key={student.userId || index} className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                          <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-bold text-slate-400">
                            {index + 1}
                          </td>
                          <td className="min-w-[180px] px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[11px] font-black text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                                {(student.fullName || "H")[0]?.toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="truncate font-bold text-slate-900 dark:text-white">{student.fullName}</div>
                                <div className="truncate text-[11px] text-slate-400">
                                  @{student.username}
                                  {student.email ? <span className="hidden 2xl:inline"> · {student.email}</span> : null}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center">
                            {isSubmitted ? (
                              student.returnRequested ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-black text-amber-700 dark:text-amber-300">
                                  <FiClock className="h-3 w-3" /> Yêu cầu nộp lại
                                </span>
                              ) : student.pendingGrading ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-black text-amber-700 dark:text-amber-300">
                                  <FiClock className="h-3 w-3" /> Chờ chấm
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-black text-emerald-700 dark:text-emerald-300">
                                  <FiCheckCircle className="h-3 w-3" /> Đã chấm
                                </span>
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-black text-rose-700 dark:text-rose-300">
                                <FiAlertTriangle className="h-3 w-3" /> Chưa làm
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center">
                            {student.score !== null && student.score !== undefined ? (
                              <span className="font-mono text-[13px] font-black text-slate-950 dark:text-white">
                                {student.score}/{student.maxScore}đ
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {student.submittedAt
                              ? new Date(student.submittedAt).toLocaleString("vi-VN", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : <span className="text-slate-300 dark:text-slate-600">—</span>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            {isSubmitted && student.submissionId ? (
                              <button
                                type="button"
                                onClick={() => setSelectedStudent(student)}
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition ${
                                  student.pendingGrading
                                    ? "bg-amber-600 hover:bg-amber-500"
                                    : "bg-emerald-600 hover:bg-emerald-500"
                                }`}
                              >
                                <FiEdit3 className="h-3 w-3" />
                                {student.pendingGrading ? "Chấm bài" : `Đã chấm (${student.score ?? 0}đ)`}
                              </button>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {selectedStudent && (
        <TeacherAssignmentGradingModal
          isOpen={Boolean(selectedStudent)}
          onClose={() => setSelectedStudent(null)}
          assignment={assignmentMeta}
          student={selectedStudent}
          positionLabel={selectedIndex >= 0 ? `${selectedIndex + 1}/${gradingQueue.length}` : ""}
          onPrevious={selectedIndex > 0 ? () => setSelectedStudent(gradingQueue[selectedIndex - 1]) : null}
          onNext={selectedIndex >= 0 && selectedIndex < gradingQueue.length - 1 ? () => setSelectedStudent(gradingQueue[selectedIndex + 1]) : null}
          onGraded={() => {
            loadReport();
            if (onAssignmentGraded) onAssignmentGraded();
          }}
        />
      )}
    </div>
  );
}
