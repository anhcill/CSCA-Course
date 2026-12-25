/* eslint-disable no-unused-vars */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiArchive,
  FiAward,
  FiBarChart2,
  FiBookOpen,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiChevronDown,
  FiClock,
  FiClipboard,
  FiDownload,
  FiEdit3,
  FiFileText,
  FiFilter,
  FiLayers,
  FiMaximize2,
  FiMinus,
  FiPlayCircle,
  FiPlus,
  FiRadio,
  FiRefreshCw,
  FiSearch,
  FiSend,
  FiSidebar,
  FiTrash2,
  FiUserCheck,
  FiUserX,
  FiUsers,
  FiX,
  FiZap,
} from "react-icons/fi";
import { EmptyState } from "../../../components/common/StateView";
import Loading from "../../../components/Loading.jsx";
import RichMathText from "../../../components/common/RichMathText.jsx";
import QuickPaperQuizBuilder from "../components/QuickPaperQuizBuilder.jsx";
import TeacherQuizGradingModal from "../components/TeacherQuizGradingModal";
import TeacherAssignmentReportPanel from "../components/TeacherAssignmentReportPanel";
import {
  GradingEmptyState,
  GradingErrorState,
  GradingFilterToolbar,
  GradingMetricsStrip,
  GradingStatusPill,
  GradingSurfaceHeader,
  GradingTableSkeleton,
} from "../components/UnifiedGradingShared";
import usePersistentClassSelection from "../hooks/usePersistentClassSelection";
import { notifyQuizChange } from "../hooks/useSourceQuizRefresh";
import { getQuizClasses, quizClassId, quizManagementPath } from "../utils/quizManagement";
import {
  archiveTeacherQuiz,
  deleteTeacherQuiz,
  fetchTeacherAssignments,
  fetchTeacherQuizzes,
  fetchTeacherClassesLookup,
  fetchTeacherQuizReport,
} from "../../api/lmsClient";
import { parseQuizDescription } from "../utils/quizAnswerKey";

const formatQuizSession = (quiz) => quiz?.sessionStart
  ? new Date(quiz.sessionStart).toLocaleString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "Chưa gắn buổi học";

const isQuizExpired = (quiz, now = new Date()) => {
  if (!quiz) return false;
  if (quiz.status === "DRAFT") return false;
  if (quiz.status === "ARCHIVED") return true;

  if (quiz.availableUntil) {
    const until = new Date(quiz.availableUntil);
    if (!isNaN(until.getTime()) && until < now) return true;
  }

  if (quiz.activityScope === "homework") {
    if (quiz.dueDate) {
      const due = new Date(quiz.dueDate);
      if (!isNaN(due.getTime()) && due < now) return true;
    }
  } else {
    if (quiz.sessionEnd) {
      const end = new Date(quiz.sessionEnd);
      if (!isNaN(end.getTime()) && end < now) return true;
    } else if (quiz.sessionStart) {
      const start = new Date(quiz.sessionStart);
      if (!isNaN(start.getTime()) && start < now) return true;
    }
  }

  return false;
};

const isRecordQuiz = (quiz) => {
  if (!quiz) return false;
  if (typeof quiz.isRecord === "boolean") return quiz.isRecord;
  if (quiz.deliveryType === "record") return true;
  if (quiz.deliveryType === "live") return false;
  return !(quiz.liveClassId ?? quiz.classId ?? quiz.live_class_id);
};

function QuizStatsModal({
  quiz,
  onClose,
  embeddedFullScreen = false,
  seamless = false,
  onExpandFullScreen = null,
  sidebarOpen = true,
  onToggleSidebar = null,
  onQuizGraded = null,
}) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [activeReportTab, setActiveReportTab] = useState("students"); // "students" (mặc định) | "questions"
  const [tabFilter, setTabFilter] = useState("all"); // "pending_grading" | "all" | "submitted" | "not_started" | "in_progress"
  const [search, setSearch] = useState("");
  const [selectedAttemptForGrading, setSelectedAttemptForGrading] = useState(null);
  const [questionLang, setQuestionLang] = useState("zh"); // "zh" (trùng ngôn ngữ làm quiz) | "vi" | "bilingual"
  const suggestedFilterAppliedRef = useRef(false);

  const essayConfig = useMemo(() => quiz?.essayConfig || parseQuizDescription(quiz?.description)?.essayConfig, [quiz]);

  useEffect(() => {
    setActiveReportTab("students");
    setTabFilter("all");
    setSearch("");
    setSelectedAttemptForGrading(null);
    suggestedFilterAppliedRef.current = false;
  }, [quiz?.id]);

  const loadReport = useCallback(async () => {
    if (!quiz?.id) return;
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetchTeacherQuizReport(quiz.id);
      if (res?.success && res?.data) {
        setData(res.data);
      } else {
        throw new Error(res?.message || "Không thể tải báo cáo");
      }
    } catch (err) {
      console.error("Không thể tải báo cáo quiz:", err);
      setData(null);
      setLoadError(err?.message || "Không thể tải báo cáo chi tiết của quiz này.");
    } finally {
      setLoading(false);
    }
  }, [quiz?.id]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const summary = data?.summary || {
    totalStudents: 0,
    submittedCount: 0,
    unsubmittedCount: 0,
    inProgressCount: 0,
    submissionRate: 0,
    avgScore: null,
    maxScore: null,
    minScore: null,
    passedCount: 0,
    failedCount: 0,
    distribution: { excellent: 0, good: 0, average: 0, weak: 0 },
  };

  const students = useMemo(() => data?.students || [], [data?.students]);
  const questionAnalytics = useMemo(() => data?.questions || [], [data?.questions]);
  const sortedQuestionAnalytics = useMemo(() => {
    return [...questionAnalytics].sort((a, b) => (a.correctRate ?? 101) - (b.correctRate ?? 101));
  }, [questionAnalytics]);

  const renderQuestionText = (question) => {
    const zh = question.textCn || (question.text && /[\u4e00-\u9fff]/.test(question.text) ? question.text : "") || question.text || "Câu hỏi";
    const vi = question.textVi || (!(/[\u4e00-\u9fff]/.test(question.text || "")) ? question.text : "") || question.text || "";

    if (questionLang === "vi") {
      return (
        <RichMathText
          value={vi || zh || "Câu hỏi"}
          className="text-[13px] font-medium leading-relaxed text-slate-800 dark:text-slate-100"
        />
      );
    }
    if (questionLang === "bilingual") {
      return (
        <div className="space-y-1.5">
          <RichMathText
            value={zh}
            className="text-[13px] font-bold leading-relaxed text-slate-900 dark:text-white"
          />
          {vi && vi !== zh && (
            <RichMathText
              value={vi}
              className="text-xs font-normal leading-relaxed text-slate-500 dark:text-slate-400"
            />
          )}
        </div>
      );
    }
    // "zh" - default (Tiếng Trung - trùng với ngôn ngữ học sinh làm bài)
    return (
      <RichMathText
        value={zh}
        className="text-[13px] font-medium leading-relaxed text-slate-800 dark:text-slate-100"
      />
    );
  };
  const reportMeta = data?.report || {};
  const pendingEssayCount = useMemo(
    () => summary.pendingEssayCount ?? students.filter((student) => student.status === "submitted" && student.hasEssay && !student.essayGrade).length,
    [students, summary.pendingEssayCount],
  );
  const gradedEssayCount = useMemo(
    () => summary.fullyGradedCount ?? students.filter((student) => student.status === "submitted" && student.hasEssay && student.essayGrade).length,
    [students, summary.fullyGradedCount],
  );
  useEffect(() => {
    if (!suggestedFilterAppliedRef.current && pendingEssayCount > 0) {
      suggestedFilterAppliedRef.current = true;
      setTabFilter("pending_grading");
    }
  }, [pendingEssayCount]);
  const gradedResultCount = summary.fullyGradedCount ?? summary.submittedCount;
  const passRate = gradedResultCount > 0
    ? Math.round((summary.passedCount / gradedResultCount) * 100)
    : null;
  const distributionItems = [
    { key: "excellent", label: "Xuất sắc", range: "≥ 80%", value: summary.distribution?.excellent || 0, color: "#10b981" },
    { key: "good", label: "Khá", range: "65–79%", value: summary.distribution?.good || 0, color: "#3b82f6" },
    { key: "average", label: "Trung bình", range: "50–64%", value: summary.distribution?.average || 0, color: "#f59e0b" },
    { key: "weak", label: "Cần cố gắng", range: "< 50%", value: summary.distribution?.weak || 0, color: "#f43f5e" },
  ];
  const distributionTotal = distributionItems.reduce((total, item) => total + item.value, 0);
  let distributionCursor = 0;
  const donutSegments = distributionItems
    .filter((item) => item.value > 0)
    .map((item) => {
      const start = distributionCursor;
      distributionCursor += (item.value / Math.max(distributionTotal, 1)) * 100;
      return `${item.color} ${start}% ${distributionCursor}%`;
    });
  const donutBackground = donutSegments.length
    ? `conic-gradient(${donutSegments.join(", ")})`
    : "conic-gradient(#cbd5e1 0 100%)";

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (tabFilter === "pending_grading" && !(s.status === "submitted" && s.hasEssay && !s.essayGrade)) return false;
      if (tabFilter === "submitted" && s.status !== "submitted") return false;
      if (tabFilter === "not_started" && s.status !== "not_started") return false;
      if (tabFilter === "in_progress" && s.status !== "in_progress") return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const nameMatch = (s.fullName || "").toLowerCase().includes(q);
        const userMatch = (s.username || "").toLowerCase().includes(q);
        const emailMatch = (s.email || "").toLowerCase().includes(q);
        if (!nameMatch && !userMatch && !emailMatch) return false;
      }
      return true;
    }).sort((a, b) => {
      const aPending = a.status === "submitted" && a.hasEssay && !a.essayGrade ? 1 : 0;
      const bPending = b.status === "submitted" && b.hasEssay && !b.essayGrade ? 1 : 0;
      if (aPending !== bPending) return bPending - aPending;
      return String(a.fullName || a.username || "").localeCompare(String(b.fullName || b.username || ""), "vi");
    });
  }, [students, tabFilter, search]);

  const gradingQueue = useMemo(
    () => students
      .filter((student) => student.status === "submitted" && student.attemptId)
      .sort((a, b) => {
        const aPending = a.hasEssay && !a.essayGrade ? 1 : 0;
        const bPending = b.hasEssay && !b.essayGrade ? 1 : 0;
        if (aPending !== bPending) return bPending - aPending;
        return String(a.fullName || a.username || "").localeCompare(String(b.fullName || b.username || ""), "vi");
      }),
    [students],
  );
  const selectedGradingIndex = selectedAttemptForGrading
    ? gradingQueue.findIndex((student) => student.attemptId === selectedAttemptForGrading.attemptId)
    : -1;
  const nextPendingAttempt = useMemo(
    () => gradingQueue.find((student) => student.hasEssay && !student.essayGrade) || null,
    [gradingQueue],
  );

  const handleExportCSV = () => {
    if (!students.length) {
      toast.error("Không có dữ liệu học viên để xuất file");
      return;
    }
    const headers = [
      "STT",
      "Họ và tên",
      "Tên đăng nhập",
      "Email",
      "Trạng thái",
      "Điểm số",
      "Điểm tối đa",
      "Tỷ lệ (%)",
      "Kết quả",
      "Số lượt làm",
      "Thời gian nộp bài",
    ];

    const rows = students.map((s, idx) => {
      const statusText = s.status === "submitted" ? "Đã nộp bài" : (s.status === "in_progress" ? "Đang làm bài" : "Chưa làm bài");
      const resultText = s.status === "submitted" ? (s.passed ? "ĐẠT" : "CHƯA ĐẠT") : "CHƯA NỘP";
      const submittedTime = s.submittedAt ? new Date(s.submittedAt).toLocaleString("vi-VN") : "";
      return [
        idx + 1,
        `"${(s.fullName || "").replace(/"/g, '""')}"`,
        `"${(s.username || "").replace(/"/g, '""')}"`,
        `"${(s.email || "").replace(/"/g, '""')}"`,
        `"${statusText}"`,
        s.score !== null ? s.score : "",
        s.maxScore !== null ? s.maxScore : "",
        s.scorePercentage !== null ? `${s.scorePercentage}%` : "",
        `"${resultText}"`,
        s.attemptNumber || (s.status === "submitted" ? 1 : 0),
        `"${submittedTime}"`,
      ];
    });

    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const cleanTitle = (quiz.title || "quiz").replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9-]/g, "_");
    link.setAttribute("href", url);
    link.setAttribute("download", `Bao_cao_quiz_${cleanTitle}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("Đã xuất file báo cáo điểm thành công!");
  };

  const quizIsRecord = isRecordQuiz(quiz);
  const scorePolicyLabel = data?.quiz?.attemptScorePolicy === "latest"
    ? "Mới nhất"
    : data?.quiz?.attemptScorePolicy === "first"
      ? "Đầu tiên"
      : "Cao nhất";

  const quizSubtitle = [quiz.courseTitle, quiz.classTitle, quiz.sessionTitle].filter(Boolean).join(" · ");
  const quizStatusChip =
    quiz.status === "ARCHIVED" ? (
      <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        Đã lưu trữ
      </span>
    ) : quiz.status === "DRAFT" ? (
      <span className="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
        Bản nháp
      </span>
    ) : data && reportMeta.status === "provisional" ? (
      <span className="hidden sm:inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
        Điểm tạm thời
      </span>
    ) : null;

  const shellContent = (
    <div
      role={embeddedFullScreen ? "region" : "dialog"}
      aria-modal={embeddedFullScreen ? undefined : "true"}
      aria-labelledby="quiz-report-title"
      className={
        seamless
          ? "flex h-full w-full min-w-0 flex-col overflow-hidden bg-white dark:bg-slate-900"
          : embeddedFullScreen
            ? "flex h-full min-h-[calc(100dvh-165px)] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
            : "flex h-[100dvh] w-full max-w-full min-w-0 flex-col overflow-hidden bg-white dark:bg-slate-900"
      }
    >
      {/* Header đồng nhất với TeacherAssignmentReportPanel */}
      <GradingSurfaceHeader
        title={quiz.title}
        titleId="quiz-report-title"
        subtitle={quizSubtitle}
        icon={<FiBarChart2 className="h-4 w-4" />}
        iconTone={quizIsRecord ? "violet" : "sky"}
        scopeLabel={quizIsRecord ? "Record" : "Live"}
        scopeTone={quizIsRecord ? "violet" : "emerald"}
        secondaryBadge={quiz.hasEssayQuestions ? "Quiz · Có tự luận" : "Quiz trắc nghiệm"}
        statusBadge={quizStatusChip}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={embeddedFullScreen ? onToggleSidebar : null}
        onExpandFullScreen={embeddedFullScreen ? onExpandFullScreen : null}
        onExportCSV={handleExportCSV}
        exportDisabled={loading || !students.length}
        onRefresh={loadReport}
        loading={loading}
        onClose={!embeddedFullScreen ? onClose : null}
      />

      {/* Thanh Tab gạch chân gọn gàng: Báo cáo học viên (MẶC ĐỊNH) | Phân tích từng câu */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-4 dark:border-slate-800/90 dark:bg-slate-900 sm:px-5">
        <div role="tablist" aria-label="Chế độ xem báo cáo quiz" className="-mb-px flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeReportTab === "students"}
            onClick={() => setActiveReportTab("students")}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs font-semibold transition-[color,border-color] duration-150 ease-out focus-visible:outline-none ${
              activeReportTab === "students"
                ? "border-sky-600 text-slate-950 dark:border-sky-400 dark:text-white"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <FiUsers className="h-3.5 w-3.5" />
            <span>Báo cáo học viên</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {summary.submittedCount}/{summary.totalStudents}
            </span>
            {pendingEssayCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-700 dark:bg-amber-400/20 dark:text-amber-300">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                {pendingEssayCount} chờ chấm
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeReportTab === "questions"}
            onClick={() => setActiveReportTab("questions")}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs font-semibold transition-[color,border-color] duration-150 ease-out focus-visible:outline-none ${
              activeReportTab === "questions"
                ? "border-sky-600 text-slate-950 dark:border-sky-400 dark:text-white"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <FiBarChart2 className="h-3.5 w-3.5" />
            <span>Phân tích từng câu</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {questionAnalytics.length}
            </span>
          </button>
        </div>

        <div className="hidden md:flex items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {summary.inProgressCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-700 dark:text-sky-300">
              <FiClock className="h-3 w-3" /> {summary.inProgressCount} đang làm
            </span>
          )}
          {reportMeta.emailDelivery && (
            <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold tabular-nums ${
              reportMeta.emailDelivery.failedCount > 0
                ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}>
              <FiSend className="h-3 w-3" /> Email {reportMeta.emailDelivery.sentCount}/{reportMeta.emailDelivery.recipientCount}
            </span>
          )}
        </div>
      </div>

      {/* Content Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-4 dark:bg-slate-950/35 sm:p-5">
        {loading ? (
          <GradingTableSkeleton />
        ) : loadError ? (
          <GradingErrorState message={loadError} onRetry={loadReport} />
        ) : activeReportTab === "questions" ? (
          /* TAB 2: PHÂN TÍCH TỪNG CÂU (TÁCH RIÊNG + RENDER CÔNG THỨC KATEX) */
          <section aria-labelledby="question-analysis-title" className="space-y-3">
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200/85 bg-white px-4 py-3 dark:border-slate-800/90 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 id="question-analysis-title" className="text-sm font-semibold text-slate-950 dark:text-white">
                  Phân tích từng câu hỏi ({questionAnalytics.length} câu)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Sắp xếp câu có tỷ lệ đúng thấp lên đầu để dễ rà soát và chữa bài.
                </p>
              </div>
              {/* Chuyển đổi ngôn ngữ hiển thị câu hỏi */}
              <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/85 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70">
                {[
                  { key: "zh", label: "Tiếng Trung", title: "Hiển thị tiếng Trung (trùng ngôn ngữ học sinh làm bài)" },
                  { key: "vi", label: "Tiếng Việt", title: "Hiển thị tiếng Việt" },
                  { key: "bilingual", label: "Song ngữ", title: "Hiển thị song ngữ Trung - Việt" },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setQuestionLang(opt.key)}
                    title={opt.title}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-[background-color,color,box-shadow] duration-150 ${
                      questionLang === opt.key
                        ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {sortedQuestionAnalytics.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200/90 bg-white p-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Đề kiểm tra này chưa có dữ liệu phân tích câu hỏi.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/85 bg-white dark:border-slate-800/90 dark:bg-slate-900">
                <table className="min-w-full divide-y divide-slate-200/80 text-xs dark:divide-slate-800">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 text-left text-[11px] font-semibold text-slate-500 backdrop-blur-sm dark:bg-slate-950/90 dark:text-slate-400">
                    <tr>
                      <th className="w-14 px-3.5 py-2.5 text-center">Câu</th>
                      <th className="px-3.5 py-2.5">Nội dung câu hỏi</th>
                      <th className="w-28 px-3.5 py-2.5 text-right whitespace-nowrap">Làm / trống</th>
                      <th className="w-32 px-3.5 py-2.5 text-right whitespace-nowrap">Đúng / sai</th>
                      <th className="w-32 px-3.5 py-2.5 text-right whitespace-nowrap">Tỷ lệ đúng</th>
                      <th className="w-52 px-3.5 py-2.5">Phân bố chọn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {sortedQuestionAnalytics.map((question) => {
                      const rate = question.correctRate;
                      const isWeak = rate !== null && rate < 50;
                      const isMid = rate !== null && rate >= 50 && rate < 75;
                      return (
                        <tr key={question.questionId} className="align-top transition-[background-color] duration-150 hover:bg-slate-50/80 dark:hover:bg-slate-800/35">
                          <td className="whitespace-nowrap px-3.5 py-3 text-center font-mono text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                            {question.position}
                          </td>
                          <td className="min-w-[320px] max-w-[640px] space-y-2 px-3.5 py-3 text-slate-700 dark:text-slate-200">
                            {renderQuestionText(question)}
                            {question.imageUrl && (
                              <div className="max-w-xs rounded-lg border border-slate-200 bg-white p-1.5 dark:border-slate-700">
                                <img
                                  src={question.imageUrl}
                                  alt={`Hình câu ${question.position}`}
                                  className="mx-auto max-h-36 object-contain"
                                  loading="lazy"
                                />
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {question.answered || 0} / {question.blank || 0}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {question.type === "essay" || question.type === "translation"
                              ? `${question.graded || 0} chấm · ${question.pending || 0} chờ`
                              : `${question.correct || 0} / ${question.incorrect || 0}`}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3 text-right">
                            {rate === null ? (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            ) : (
                              <div className="inline-flex flex-col items-end gap-1">
                                <span
                                  className={`font-mono text-xs font-bold tabular-nums ${
                                    isWeak
                                      ? "text-rose-600 dark:text-rose-400"
                                      : isMid
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-emerald-600 dark:text-emerald-400"
                                  }`}
                                >
                                  {rate}%
                                </span>
                                <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                  <div
                                    className={`h-full rounded-full ${
                                      isWeak ? "bg-rose-500" : isMid ? "bg-amber-500" : "bg-emerald-500"
                                    }`}
                                    style={{ width: `${Math.min(100, Math.max(0, rate))}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {Object.entries(question.optionCounts || {}).map(([key, count]) => `${key}: ${count}`).join(" · ") || "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : (
          /* TAB 1 (MẶC ĐỊNH): BÁO CÁO HỌC VIÊN ĐỒNG NHẤT */
          <>
            <GradingMetricsStrip
              headingId="quiz-overview-title"
              submittedCount={summary.submittedCount}
              totalStudents={summary.totalStudents}
              submissionRate={summary.submissionRate}
              unsubmittedCount={summary.unsubmittedCount}
              pendingCount={pendingEssayCount}
              gradedCount={gradedEssayCount}
              avgScore={summary.avgScore}
              maxScore={summary.maxScore}
              passRate={passRate}
              passingThreshold={quiz.passingScore || 60}
              passedCount={summary.passedCount}
              gradedResultCount={gradedResultCount}
              distributionItems={distributionItems}
              metaItems={[
                {
                  label: "TG TB",
                  value: summary.averageDurationSeconds == null ? "—" : `${Math.round(summary.averageDurationSeconds / 60)}p`,
                },
                { label: "Tự nộp", value: summary.autoSubmittedCount || 0 },
                { label: "Điểm", value: scorePolicyLabel },
              ]}
              activeFilter={tabFilter}
              onSelectFilter={setTabFilter}
            />

            <GradingFilterToolbar
              tabs={[
                { key: "all", label: "Tất cả", count: summary.totalStudents },
                { key: "pending_grading", label: "Cần chấm", count: pendingEssayCount, accent: "amber" },
                { key: "submitted", label: "Đã nộp", count: summary.submittedCount },
                { key: "not_started", label: "Chưa làm", count: summary.unsubmittedCount },
                ...(summary.inProgressCount > 0
                  ? [{ key: "in_progress", label: "Đang làm", count: summary.inProgressCount }]
                  : []),
              ]}
              activeTab={tabFilter}
              onTabChange={setTabFilter}
              search={search}
              onSearchChange={setSearch}
              pendingCount={pendingEssayCount}
              onStartNextGrading={nextPendingAttempt ? () => setSelectedAttemptForGrading(nextPendingAttempt) : null}
            />

            {/* Bảng danh sách học viên đồng nhất với bài tập tự luận */}
            {filteredStudents.length === 0 ? (
              <GradingEmptyState
                tabFilter={tabFilter}
                search={search}
                totalStudents={summary.totalStudents}
                onResetFilter={() => setTabFilter("all")}
                onClearSearch={() => setSearch("")}
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/85 bg-white dark:border-slate-800/90 dark:bg-slate-900">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200/85 bg-slate-50/95 text-[11px] font-semibold text-slate-500 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-400">
                    <tr>
                      <th className="w-11 px-3 py-2.5 text-center">#</th>
                      <th className="px-3 py-2.5">Học viên</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-center">Trạng thái</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">Điểm / Lượt</th>
                      <th className="whitespace-nowrap px-3 py-2.5">Nộp lúc</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-center">Xếp loại</th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredStudents.map((student, index) => {
                      const isSubmitted = student.status === "submitted";
                      const isInProgress = student.status === "in_progress";
                      const isPendingEssay = isSubmitted && student.hasEssay && !student.essayGrade;
                      const score = student.scorePercentage;
                      let perfLevel = null;
                      let perfColor = "";
                      if (isSubmitted && score !== null) {
                        if (score >= 80) {
                          perfLevel = "Xuất sắc";
                          perfColor = "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300";
                        } else if (score >= 65) {
                          perfLevel = "Khá";
                          perfColor = "bg-sky-500/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300";
                        } else if (score >= 50) {
                          perfLevel = "Trung bình";
                          perfColor = "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300";
                        } else {
                          perfLevel = "Cần cố gắng";
                          perfColor = "bg-rose-500/10 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300";
                        }
                      }

                      return (
                        <tr
                          key={student.userId || index}
                          className="transition-[background-color] duration-150 hover:bg-slate-50/90 dark:hover:bg-slate-800/35"
                        >
                          <td className="px-3 py-2.5 text-center font-mono text-[11px] tabular-nums text-slate-400">
                            {index + 1}
                          </td>
                          <td className="min-w-[190px] px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {student.avatarUrl ? (
                                <img
                                  src={student.avatarUrl}
                                  alt={student.fullName}
                                  className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                                />
                              ) : (
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                  {(student.fullName || "H")[0]?.toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                                  {student.fullName}
                                </div>
                                <div className="truncate text-[11px] text-slate-400" title={student.email || student.username}>
                                  @{student.username}
                                  {student.email ? <span className="hidden 2xl:inline"> · {student.email}</span> : null}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-center">
                            {isPendingEssay ? (
                              <GradingStatusPill variant="pending" label="Chờ chấm TL" />
                            ) : isSubmitted ? (
                              <GradingStatusPill variant="submitted" label="Đã nộp" />
                            ) : isInProgress ? (
                              <GradingStatusPill variant="in_progress" label="Đang làm" />
                            ) : (
                              <GradingStatusPill variant="not_started" label="Chưa làm" />
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                            {isSubmitted && score !== null ? (
                              <div className="inline-flex items-baseline gap-1.5">
                                <span className="font-mono text-[13px] font-bold text-slate-950 dark:text-white">
                                  {score}%
                                </span>
                                {student.score !== null && student.maxScore !== null && (
                                  <span className="text-[11px] text-slate-400">
                                    {student.score}/{student.maxScore}đ
                                  </span>
                                )}
                                <span className="text-[10px] font-medium text-slate-400">
                                  · {student.totalAttempts || 1}L
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {student.submittedAt ? (
                              new Date(student.submittedAt).toLocaleString("vi-VN", {
                                day: "2-digit",
                                month: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            ) : isSubmitted ? (
                              "Đã nộp"
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-center">
                            {perfLevel ? (
                              <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${perfColor}`}>
                                {perfLevel}
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            {isSubmitted && student.attemptId ? (
                              <button
                                type="button"
                                onClick={() => setSelectedAttemptForGrading(student)}
                                className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-semibold transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                                  isPendingEssay
                                    ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
                                    : "border border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
                                }`}
                                title="Xem chi tiết bài làm & chấm điểm tự luận"
                              >
                                <FiEdit3 className="h-3 w-3 shrink-0" />
                                <span>
                                  {student.hasEssay
                                    ? student.essayGrade
                                      ? student.essayGrade.score != null
                                        ? `TL +${student.essayGrade.score}đ`
                                        : "Đã chấm TL"
                                      : "Chấm tự luận"
                                    : "Xem bài"}
                                </span>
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

      {/* Footer — chỉ hiện ở chế độ mở overlay toàn màn hình, ẩn khi embedded để tối đa chiều cao xem học viên */}
      {!seamless && (
        <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/70 sm:px-6">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {activeReportTab === "questions" ? (
              <>Tổng cộng: <b>{sortedQuestionAnalytics.length}</b> câu hỏi trong đề</>
            ) : (
              <>Hiển thị: <b>{filteredStudents.length}</b> / {summary.totalStudents} học viên</>
            )}
          </span>
          {!embeddedFullScreen && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-200 px-4 py-1.5 text-xs font-black text-slate-800 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition"
            >
              Đóng toàn màn hình
            </button>
          )}
        </div>
      )}

      {/* TEACHER ESSAY & QUIZ ATTEMPT GRADING MODAL */}
      {selectedAttemptForGrading && (
        <TeacherQuizGradingModal
          isOpen={Boolean(selectedAttemptForGrading)}
          onClose={() => setSelectedAttemptForGrading(null)}
          quizId={quiz.id}
          student={selectedAttemptForGrading}
          essayMaxScore={essayConfig?.maxScore || 3}
          positionLabel={selectedGradingIndex >= 0 ? `${selectedGradingIndex + 1}/${gradingQueue.length}` : ""}
          onPrevious={selectedGradingIndex > 0 ? () => setSelectedAttemptForGrading(gradingQueue[selectedGradingIndex - 1]) : null}
          onNext={selectedGradingIndex >= 0 && selectedGradingIndex < gradingQueue.length - 1
            ? () => setSelectedAttemptForGrading(gradingQueue[selectedGradingIndex + 1])
            : null}
          onGraded={(updatedStudent) => {
            setData((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                students: prev.students.map((s) => (s.userId === updatedStudent.userId ? { ...s, ...updatedStudent } : s)),
              };
            });
            loadReport();
            onQuizGraded?.();
          }}
        />
      )}
    </div>
  );

  if (embeddedFullScreen) {
    return shellContent;
  }

  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] w-full max-w-full overflow-hidden bg-slate-950/80 backdrop-blur-xs">
      {shellContent}
    </div>
  );
}

export default function TeacherQuizPage({
  embedded = false,
  initialTab = null,
  initialAssignmentId = null,
  initialSubmissionId = null,
} = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdminView = location.pathname.startsWith("/admin/");
  const quizEditorBasePath = isAdminView
    ? "/admin/quizzes"
    : "/lms/teacher/quizzes";
  const fromSource = searchParams.get("source") === "1";
  const openQuizEditor = (quiz) => navigate(quizManagementPath(location.pathname, {
    reuseId: searchParams.get("reuseId"),
    classId: quizClassId(quiz), quizId: quiz.id, source: fromSource, record: isRecordQuiz(quiz),
  }));
  const requestedClassId = searchParams.get("classId");
  const requestedSessionId = searchParams.get("sessionId");
  const requestedReportQuizId = searchParams.get("reportQuizId");
  const requestedTabParam = searchParams.get("tab");
  const requestedScope = searchParams.get("scope") === "homework" ? "homework" : "session";
  const shouldOpenBuilder = searchParams.get("new") === "1";
  const reportOpenedRef = useRef(null);

  // Tab state: "assigned" (Đăng đề & Tạo Quiz) | "grading" (Check & Chấm bài gộp Quiz + Tự luận) | "create"
  const [activeTab, setActiveTab] = useState(() => {
    if (initialTab === "grading") return "grading";
    if (shouldOpenBuilder || (requestedClassId && !requestedTabParam)) return "create";
    if (requestedTabParam === "grading") return "grading";
    return "assigned";
  });

  // Delivery scope tab: "live" (Lớp Live đang phụ trách - mặc định ưu tiên) | "record" (Khóa / Lớp Record - tách riêng)
  const [deliveryTab, setDeliveryTab] = useState(() => searchParams.get("delivery") === "record" ? "record" : "live");
  const [recordCourseFilter, setRecordCourseFilter] = useState("all");
  const [selectedGradingKey, setSelectedGradingKey] = useState(() => (
    initialAssignmentId ? `assignment:${initialAssignmentId}` : null
  ));
  const [gradingTypeFilter, setGradingTypeFilter] = useState("all"); // "all" | "quiz" | "assignment"
  const [gradingPendingOnly, setGradingPendingOnly] = useState(false);
  const [gradingSearchQuery, setGradingSearchQuery] = useState("");
  const [gradingSidebarOpen, setGradingSidebarOpen] = useState(true);

  useEffect(() => {
    if (embedded || initialTab) return;
    if (requestedTabParam === "grading") {
      setActiveTab("grading");
    } else if (requestedTabParam === "manage") {
      setActiveTab("assigned");
    }
  }, [embedded, initialTab, requestedTabParam]);

  const switchMainTab = useCallback((nextTab) => {
    setActiveTab(nextTab);
    if (embedded || initialTab) return;
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === "grading") {
      nextParams.set("tab", "grading");
    } else if (nextTab === "assigned") {
      nextParams.set("tab", "manage");
    } else {
      nextParams.delete("tab");
    }
    setSearchParams(nextParams, { replace: true });
  }, [embedded, initialTab, searchParams, setSearchParams]);

  const [quizzes, setQuizzes] = useState([]);
  const [standaloneAssignments, setStandaloneAssignments] = useState([]);
  const [classes, setClasses] = useState([]);

  useEffect(() => {
    let active = true;
    fetchTeacherClassesLookup().then((response) => {
      const rows = response?.data ?? response;
      if (active && Array.isArray(rows)) setClasses(rows);
    }).catch(() => {
      if (active) toast.error("Không tải được danh sách lớp. Chỉ hiển thị lớp đã có đề.");
    });
    return () => { active = false; };
  }, []);
  const [loading, setLoading] = useState(true);

  // Filter & Search states for Assigned Quizzes
  const [searchQuery, setSearchQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expiryTab, setExpiryTab] = useState("all");

  // Selected quiz for statistics modal
  const [selectedQuizForStats, setSelectedQuizForStats] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [quizResponse, assignmentResponse] = await Promise.all([
        fetchTeacherQuizzes(),
        fetchTeacherAssignments().catch(() => ({ data: [] })),
      ]);
      setQuizzes(quizResponse?.data || []);
      setStandaloneAssignments(Array.isArray(assignmentResponse?.data) ? assignmentResponse.data : []);
    } catch (error) {
      toast.error(error?.message || "Không thể tải dữ liệu đề kiểm tra");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!requestedReportQuizId || selectedQuizForStats || reportOpenedRef.current === requestedReportQuizId) return;
    const requestedQuiz = quizzes.find((quiz) => String(quiz.id) === String(requestedReportQuizId));
    if (requestedQuiz) {
      reportOpenedRef.current = requestedReportQuizId;
      setSelectedQuizForStats(requestedQuiz);
    }
  }, [quizzes, requestedReportQuizId, selectedQuizForStats]);

  // Sorting Quizzes: Newest created always at the top
  const sortedQuizzes = useMemo(() => {
    return [...quizzes].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [quizzes]);

  // Tách riêng hoàn toàn Lớp Live đang phụ trách (ưu tiên mặc định) vs Khóa / Lớp Record
  const liveQuizzes = useMemo(
    () => sortedQuizzes.filter((q) => !isRecordQuiz(q)),
    [sortedQuizzes],
  );
  const recordQuizzes = useMemo(
    () => sortedQuizzes.filter((q) => isRecordQuiz(q)),
    [sortedQuizzes],
  );
  const quizzesInDeliveryTab = useMemo(
    () => (deliveryTab === "record" ? recordQuizzes : liveQuizzes),
    [deliveryTab, liveQuizzes, recordQuizzes],
  );

  const liveAssignments = useMemo(
    () => standaloneAssignments.filter((item) => !isRecordQuiz(item)),
    [standaloneAssignments],
  );
  const recordAssignments = useMemo(
    () => standaloneAssignments.filter((item) => isRecordQuiz(item)),
    [standaloneAssignments],
  );
  const liveGradingCount = useMemo(
    () => liveQuizzes.filter((q) => q.status !== "DRAFT").length + liveAssignments.length,
    [liveQuizzes, liveAssignments],
  );
  const recordGradingCount = useMemo(
    () => recordQuizzes.filter((q) => q.status !== "DRAFT").length + recordAssignments.length,
    [recordQuizzes, recordAssignments],
  );

  const quizClasses = useMemo(
    () => getQuizClasses(classes, [...liveQuizzes, ...liveAssignments]),
    [classes, liveQuizzes, liveAssignments],
  );

  const recordCourses = useMemo(() => {
    const map = new Map();
    for (const q of [...recordQuizzes, ...recordAssignments]) {
      const id = q.courseId ? String(q.courseId) : (q.courseTitle || "record-unknown");
      if (!map.has(id)) {
        map.set(id, q.courseTitle || q.classTitle || "Khóa Record");
      }
    }
    return [...map.entries()].map(([id, title]) => ({ id, title }));
  }, [recordQuizzes, recordAssignments]);

  const quizClassIds = useMemo(() => quizClasses.map((item) => item.id), [quizClasses]);
  const [storedClassFilter, storeClassFilter] = usePersistentClassSelection({
    scope: "quizzes",
    availableClassIds: quizClassIds,
    allValue: "all",
    ready: !loading,
    preferredValue: !shouldOpenBuilder && requestedClassId ? requestedClassId : null,
  });

  const quizClassFilter = requestedTabParam === "manage" && requestedClassId ? requestedClassId : storedClassFilter;
  const setQuizClassFilter = (id) => {
    storeClassFilter(id);
    if (embedded) return;
    const params = new URLSearchParams(searchParams);
    params.set("tab", activeTab === "grading" ? "grading" : "manage");
    params.set("classId", id);
    params.delete("source");
    params.delete("new");
    params.delete("sessionId");
    setSearchParams(params, { replace: true });
  };

  const openNewQuizEditor = () => {
    if (isAdminView) {
      const query = deliveryTab === "live" && quizClassFilter !== "all" ? "?classId=" + encodeURIComponent(quizClassFilter) : "";
      navigate(`${quizEditorBasePath}/new${query}`);
      return;
    }
    const params = new URLSearchParams({ type: "quiz" });
    if (deliveryTab === "live" && quizClassFilter && quizClassFilter !== "all") {
      params.set("classId", String(quizClassFilter));
    }
    navigate(`/lms/teacher/create?${params.toString()}`);
  };

  const baseFilteredByClass = useMemo(() => {
    if (deliveryTab === "record") {
      if (recordCourseFilter === "all") return recordQuizzes;
      return recordQuizzes.filter(
        (q) => String(q.courseId ?? q.courseTitle ?? "record-unknown") === String(recordCourseFilter),
      );
    }
    return quizClassFilter === "all"
      ? liveQuizzes
      : liveQuizzes.filter((q) => String(q.liveClassId ?? q.classId ?? q.live_class_id ?? "") === String(quizClassFilter));
  }, [deliveryTab, recordCourseFilter, recordQuizzes, quizClassFilter, liveQuizzes]);

  // Danh sách gộp thống nhất Quiz (TN + Tự luận) & Bài tập tự luận của học viên cho màn hình Check & Chấm bài
  const gradingScopedItems = useMemo(() => {
    const quizList = baseFilteredByClass
      .filter((quiz) => quiz.status !== "DRAFT")
      .map((quiz) => ({
        ...quiz,
        itemKind: "quiz",
        itemKey: `quiz:${quiz.id}`,
      }));

    const scopedAssignments = deliveryTab === "record"
      ? (recordCourseFilter === "all"
          ? recordAssignments
          : recordAssignments.filter(
              (item) => String(item.courseId ?? item.courseTitle ?? "record-unknown") === String(recordCourseFilter),
            ))
      : (quizClassFilter === "all"
          ? liveAssignments
          : liveAssignments.filter(
              (item) => String(item.liveClassId ?? item.classId ?? "") === String(quizClassFilter),
            ));

    const assignmentList = scopedAssignments.map((item) => ({
      ...item,
      itemKind: "assignment",
      itemKey: `assignment:${item.id}`,
    }));

    let combined = [];
    if (gradingTypeFilter === "quiz") combined = quizList;
    else if (gradingTypeFilter === "assignment") combined = assignmentList;
    else combined = [...quizList, ...assignmentList];

    return combined.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [
    baseFilteredByClass,
    deliveryTab,
    gradingTypeFilter,
    liveAssignments,
    quizClassFilter,
    recordAssignments,
    recordCourseFilter,
  ]);

  const gradingPendingItemsCount = useMemo(
    () => gradingScopedItems.filter((item) => Number(item.pendingEssayCount || item.pendingCount || 0) > 0).length,
    [gradingScopedItems],
  );

  const gradingItems = useMemo(() => {
    const qText = gradingSearchQuery.trim().toLowerCase();
    return gradingScopedItems.filter((item) => {
      if (gradingPendingOnly && Number(item.pendingEssayCount || item.pendingCount || 0) <= 0) {
        return false;
      }
      if (!qText) return true;
      return (
        (item.title || "").toLowerCase().includes(qText) ||
        (item.classTitle || "").toLowerCase().includes(qText) ||
        (item.courseTitle || "").toLowerCase().includes(qText) ||
        (item.sessionTitle || "").toLowerCase().includes(qText)
      );
    });
  }, [gradingScopedItems, gradingPendingOnly, gradingSearchQuery]);

  const selectedGradingItem = useMemo(() => {
    if (!gradingItems.length) return null;
    if (selectedGradingKey) {
      const found = gradingItems.find((item) => item.itemKey === selectedGradingKey);
      if (found) return found;
    }
    return gradingItems[0];
  }, [gradingItems, selectedGradingKey]);

  useEffect(() => {
    if (activeTab !== "grading") return;
    if (selectedGradingItem && selectedGradingItem.itemKey !== selectedGradingKey) {
      setSelectedGradingKey(selectedGradingItem.itemKey);
    }
  }, [activeTab, selectedGradingItem, selectedGradingKey]);

  const quizOverview = useMemo(() => {
    let active = 0;
    let expired = 0;
    let drafts = 0;
    let archived = 0;
    let submissions = 0;
    const now = new Date();
    for (const q of baseFilteredByClass) {
      submissions += Number(q.attemptsCount || 0);
      if (q.status === "DRAFT") {
        drafts++;
      } else if (q.status === "ARCHIVED") {
        archived++;
        expired++;
      } else if (isQuizExpired(q, now)) {
        expired++;
      } else {
        active++;
      }
    }
    return { active, expired, drafts, archived, submissions, total: baseFilteredByClass.length };
  }, [baseFilteredByClass]);

  const { active: activeQuizzesCount, expired: expiredQuizzesCount } = quizOverview;

  // Filtering Quizzes
  const filteredQuizzes = useMemo(() => {
    const now = new Date();
    return baseFilteredByClass.filter((quiz) => {
      const expired = isQuizExpired(quiz, now);
      if (expiryTab === "active" && (quiz.status !== "PUBLISHED" || expired)) return false;
      if (expiryTab === "draft" && quiz.status !== "DRAFT") return false;
      if (expiryTab === "expired" && quiz.status !== "ARCHIVED" && !(quiz.status === "PUBLISHED" && expired)) return false;

      if (statusFilter !== "all" && quiz.status !== statusFilter) return false;
      if (scopeFilter !== "all" && quiz.activityScope !== scopeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchTitle = (quiz.title || "").toLowerCase().includes(q);
        const matchCourse = (quiz.courseTitle || "").toLowerCase().includes(q);
        const matchClass = (quiz.classTitle || "").toLowerCase().includes(q);
        if (!matchTitle && !matchCourse && !matchClass) return false;
      }
      return true;
    });
  }, [baseFilteredByClass, expiryTab, statusFilter, scopeFilter, searchQuery]);

  const handleArchiveQuiz = async (quiz) => {
    if (!window.confirm(`Lưu trữ quiz “${quiz.title}”? Học viên sẽ không thể bắt đầu lượt làm mới.`)) return;
    try {
      const response = await archiveTeacherQuiz(quiz.id);
      notifyQuizChange(quizClassId(quiz));
      setQuizzes((current) => current.map((item) => (
        item.id === quiz.id ? { ...item, ...(response?.data || {}), status: "ARCHIVED" } : item
      )));
      toast.success("Đã lưu trữ quiz và giữ nguyên lịch sử bài làm.");
    } catch (error) {
      toast.error(error?.message || "Không thể lưu trữ quiz");
    }
  };

  return (
    <div className={
      embedded
        ? "w-full min-w-0 overflow-x-clip font-sans text-slate-900 dark:text-slate-100"
        : activeTab === "grading"
          ? "min-h-screen w-full overflow-x-clip bg-transparent px-1.5 py-1.5 pb-2 font-sans text-slate-900 dark:text-slate-100 sm:px-2.5"
          : "min-h-screen w-full overflow-x-clip bg-transparent px-3 py-4 pb-20 font-sans text-slate-900 dark:text-slate-100 sm:px-5 lg:px-6"
    }>
      <div className={
        embedded || activeTab === "grading"
          ? "w-full max-w-none space-y-3 min-w-0"
          : "mx-auto max-w-[1440px] min-w-0 space-y-4"
      }>
        {/* Compact Action Bar — chỉ hiện riêng khi không ở chế độ grading hợp nhất */}
        {activeTab !== "grading" && (
        <header className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between rounded-2xl border border-white/85 bg-white/92 px-3.5 py-3 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {!embedded && (
              <h1 className="text-base sm:text-lg font-black tracking-tight text-[#102f63] dark:text-white">
                Quản lý bài tập
              </h1>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                Đang mở: {quizOverview.active}
              </span>
              {quizOverview.drafts > 0 && (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  Nháp: {quizOverview.drafts}
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                Lượt nộp: {quizOverview.submissions}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-950/80 self-stretch lg:self-auto">
            <button
              type="button"
              onClick={() => switchMainTab("assigned")}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                activeTab === "assigned"
                  ? "bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-sky-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              }`}
            >
              <FiClipboard className="h-3.5 w-3.5" />
              <span>Bài tập ({quizzesInDeliveryTab.length})</span>
            </button>
            <button
              type="button"
              onClick={() => switchMainTab("grading")}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition"
            >
              <FiBarChart2 className="h-3.5 w-3.5" />
              <span>Chấm bài</span>
            </button>
            <button
              type="button"
              onClick={openNewQuizEditor}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                activeTab === "create"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              }`}
            >
              <FiPlus className="h-3.5 w-3.5" />
              <span>Tạo đề mới</span>
            </button>
          </div>
        </header>
        )}

        {/* TÁCH RIÊNG RÕ RÀNG: LỚP LIVE ĐANG PHỤ TRÁCH vs KHÓA / LỚP RECORD (cho tab Đăng đề & Tạo Quiz) */}
        {activeTab === "assigned" && (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-white/85 bg-white/92 p-2.5 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex w-full sm:w-auto items-center gap-1.5 rounded-xl bg-slate-100/95 p-1 dark:bg-slate-950/90">
              <button
                type="button"
                onClick={() => setDeliveryTab("live")}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-black transition ${
                  deliveryTab === "live"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  {deliveryTab === "live" && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                  )}
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${deliveryTab === "live" ? "bg-white" : "bg-emerald-500"}`} />
                </span>
                <span>Lớp Live đang phụ trách</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  deliveryTab === "live"
                    ? "bg-white/20 text-white"
                    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300"
                }`}>
                  {liveQuizzes.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryTab("record")}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-black transition ${
                  deliveryTab === "record"
                    ? "bg-violet-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <FiPlayCircle className="h-3.5 w-3.5 shrink-0" />
                <span>Khóa / Lớp Record</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  deliveryTab === "record"
                    ? "bg-white/20 text-white"
                    : "bg-violet-100 text-violet-700 dark:bg-violet-950/80 dark:text-violet-300"
                }`}>
                  {recordQuizzes.length}
                </span>
              </button>
            </div>

            <p className="px-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {deliveryTab === "live"
                ? "Ưu tiên quản lý đề kiểm tra các lớp Live đang giảng dạy (không lẫn lớp Record)."
                : "Khu vực riêng cho đề kiểm tra thuộc khóa học / lớp Record tự học."}
            </p>
          </div>
        )}

        {/* TAB CHECK & CHẤM BÀI — HỢP NHẤT LIỀN KHỐI QUIZ (TN + TỰ LUẬN) & BÀI TẬP TỰ LUẬN */}
        {activeTab === "grading" && (
          <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-[0_8px_28px_rgba(15,23,42,0.06)] dark:border-slate-800/90 dark:bg-slate-900 xl:h-[calc(100dvh-72px)]">
            {/* TOP BAR HỢP NHẤT: Tiêu đề + Chuyển Live/Record + 2 nút hành động gọn gàng */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/85 bg-slate-50/80 px-3.5 py-2 dark:border-slate-800/90 dark:bg-slate-950/70 sm:px-4">
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                {!embedded && (
                  <h1 className="shrink-0 text-[15px] font-bold tracking-[-0.015em] text-slate-950 dark:text-white">
                    Check &amp; Chấm bài
                  </h1>
                )}

                {/* Segmented switcher điềm tĩnh: Lớp Live vs Khóa Record */}
                <div
                  role="tablist"
                  aria-label="Phạm vi lớp chấm bài"
                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/85 bg-slate-100/90 p-0.5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={deliveryTab === "live"}
                    onClick={() => setDeliveryTab("live")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                      deliveryTab === "live"
                        ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${deliveryTab === "live" ? "bg-emerald-500" : "bg-emerald-500/50"}`} />
                    <span>Lớp Live</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-700/80 dark:text-slate-200">
                      {liveGradingCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={deliveryTab === "record"}
                    onClick={() => setDeliveryTab("record")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                      deliveryTab === "record"
                        ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    <FiPlayCircle className={`h-3.5 w-3.5 shrink-0 ${deliveryTab === "record" ? "text-violet-500" : "text-slate-400"}`} />
                    <span>Khóa Record</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-700/80 dark:text-slate-200">
                      {recordGradingCount}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => (initialTab ? navigate(isAdminView ? "/admin/quizzes" : "/lms/teacher/quizzes?tab=manage") : switchMainTab("assigned"))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FiClipboard className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Đăng đề &amp; Tạo Quiz</span>
                </button>
                <button
                  type="button"
                  onClick={openNewQuizEditor}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 ease-out hover:bg-sky-500 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50"
                >
                  <FiPlus className="h-3.5 w-3.5" />
                  <span>Tạo đề mới</span>
                </button>
              </div>
            </div>

            {/* THÂN WORKSPACE HỢP NHẤT: CỘT DANH SÁCH BÀI (QUIZ + TỰ LUẬN) + CỘT BÁO CÁO & CHẤM BÀI */}
            <div className="flex min-h-0 flex-1 flex-col xl:flex-row xl:divide-x xl:divide-slate-200/85 dark:xl:divide-slate-800/90">
              {/* CỘT TRÁI: RAIL DANH SÁCH ĐỀ KIỂM TRA + BÀI TẬP TỰ LUẬN */}
              {gradingSidebarOpen && (
                <aside className="flex w-full shrink-0 flex-col border-b border-slate-200/85 bg-slate-50/75 dark:border-slate-800/90 dark:bg-slate-950/60 xl:w-[292px] 2xl:w-[316px] xl:border-b-0">
                  <div className="space-y-2 border-b border-slate-200/80 p-3 dark:border-slate-800/90">
                    {/* Header nhỏ + nút lọc nhanh "Chỉ chờ chấm" */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {deliveryTab === "live" ? "Bài lớp Live" : "Bài khóa Record"}
                        <span className="ml-1 font-normal tabular-nums text-slate-400">({gradingItems.length})</span>
                      </span>

                      <button
                        type="button"
                        onClick={() => setGradingPendingOnly((prev) => !prev)}
                        aria-pressed={gradingPendingOnly}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97] ${
                          gradingPendingOnly
                            ? "bg-amber-500 text-slate-950"
                            : gradingPendingItemsCount > 0
                              ? "border border-amber-500/35 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                              : "border border-slate-200/80 bg-white text-slate-500 hover:text-slate-800 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-400"
                        }`}
                        title="Chỉ hiển thị các bài đang có tự luận chờ chấm"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${gradingPendingOnly ? "bg-slate-950" : gradingPendingItemsCount > 0 ? "bg-amber-500" : "bg-slate-400"}`} />
                        <span>Chờ chấm</span>
                        <span className="tabular-nums">{gradingPendingItemsCount}</span>
                      </button>
                    </div>

                    {/* Tìm kiếm có nút xóa nhanh */}
                    <div className="relative">
                      <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={gradingSearchQuery}
                        onChange={(e) => setGradingSearchQuery(e.target.value)}
                        placeholder={deliveryTab === "live" ? "Tìm tên bài, lớp Live..." : "Tìm tên bài, khóa Record..."}
                        aria-label="Tìm bài kiểm tra hoặc bài tập"
                        className="h-8 w-full rounded-lg border border-slate-200/90 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition-[border-color,box-shadow] duration-150 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                      />
                      {gradingSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setGradingSearchQuery("")}
                          aria-label="Xóa từ khóa tìm bài"
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          <FiX className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Lọc loại bài: Tất cả | Quiz | Tự luận */}
                    <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-slate-200/85 bg-slate-100/90 p-0.5 dark:border-slate-800 dark:bg-slate-900">
                      {[
                        { key: "all", label: "Tất cả" },
                        { key: "quiz", label: "Quiz" },
                        { key: "assignment", label: "Tự luận" },
                      ].map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setGradingTypeFilter(tab.key)}
                          className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-[background-color,color,box-shadow] duration-150 ${
                            gradingTypeFilter === tab.key
                              ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {/* Dropdown chọn lớp / khóa được tinh chỉnh gọn mắt */}
                    {deliveryTab === "live" && quizClasses.length > 1 && (
                      <div className="relative">
                        <select
                          aria-label="Lọc bài theo lớp Live"
                          value={quizClassFilter}
                          onChange={(e) => setQuizClassFilter(e.target.value)}
                          className="h-8 w-full appearance-none rounded-lg border border-slate-200/90 bg-white pl-2.5 pr-8 text-xs font-medium text-slate-700 outline-none transition-[border-color,box-shadow] duration-150 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <option value="all">Tất cả lớp Live ({quizClasses.length})</option>
                          {quizClasses.map((cls) => (
                            <option key={cls.id} value={cls.id}>{cls.title}</option>
                          ))}
                        </select>
                        <FiChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      </div>
                    )}

                    {deliveryTab === "record" && recordCourses.length > 1 && (
                      <div className="relative">
                        <select
                          aria-label="Lọc bài theo khóa Record"
                          value={recordCourseFilter}
                          onChange={(e) => setRecordCourseFilter(e.target.value)}
                          className="h-8 w-full appearance-none rounded-lg border border-slate-200/90 bg-white pl-2.5 pr-8 text-xs font-medium text-slate-700 outline-none transition-[border-color,box-shadow] duration-150 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <option value="all">Tất cả khóa Record ({recordCourses.length})</option>
                          {recordCourses.map((course) => (
                            <option key={course.id} value={course.id}>{course.title}</option>
                          ))}
                        </select>
                        <FiChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      </div>
                    )}
                  </div>

                  {/* Danh sách bài dạng floating-card gọn nhẹ, dễ quét */}
                  <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2 max-h-[34vh] xl:max-h-none">
                    {loading ? (
                      <div className="space-y-2 p-1" role="status" aria-busy="true" aria-label="Đang tải danh sách bài">
                        {Array.from({ length: 6 }).map((_, i) => (
                          <div key={i} className="space-y-2 rounded-xl border border-slate-200/60 bg-white/60 p-3 dark:border-slate-800/70 dark:bg-slate-900/50">
                            <div className="h-3.5 w-4/5 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
                            <div className="h-2.5 w-3/5 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                          </div>
                        ))}
                      </div>
                    ) : gradingItems.length === 0 ? (
                      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200/90 bg-white/70 px-4 py-8 text-center dark:border-slate-800 dark:bg-slate-900/50">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {gradingPendingOnly
                            ? "Không có bài nào đang chờ chấm"
                            : "Không tìm thấy bài phù hợp"}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {gradingPendingOnly
                            ? "Tất cả bài tự luận trong bộ lọc này đã được xử lý."
                            : "Thử xóa bộ lọc hoặc chuyển giữa Lớp Live và Khóa Record."}
                        </p>
                        {(gradingPendingOnly || gradingSearchQuery || gradingTypeFilter !== "all") && (
                          <button
                            type="button"
                            onClick={() => {
                              setGradingPendingOnly(false);
                              setGradingSearchQuery("");
                              setGradingTypeFilter("all");
                            }}
                            className="mt-3 inline-flex h-7 items-center rounded-lg bg-slate-900 px-3 text-[11px] font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                          >
                            Xóa bộ lọc
                          </button>
                        )}
                      </div>
                    ) : (
                      gradingItems.map((item) => {
                        const isAssignment = item.itemKind === "assignment";
                        const active = selectedGradingItem && selectedGradingItem.itemKey === item.itemKey;
                        const pendingCount = Number(item.pendingEssayCount || item.pendingCount || 0);
                        const attemptsCount = Number(item.attemptsCount || 0);
                        const typeLabel = isAssignment
                          ? "Tự luận"
                          : item.hasEssayQuestions
                            ? "Quiz + TL"
                            : "Quiz";
                        const typeDotClass = isAssignment
                          ? "bg-amber-500"
                          : item.hasEssayQuestions
                            ? "bg-sky-500"
                            : "bg-slate-400 dark:bg-slate-500";

                        return (
                          <button
                            key={item.itemKey}
                            type="button"
                            onClick={() => setSelectedGradingKey(item.itemKey)}
                            aria-current={active ? "true" : undefined}
                            className={`group w-full rounded-xl px-3 py-2.5 text-left transition-[background-color,box-shadow,color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                              active
                                ? "bg-white ring-1 ring-slate-200/95 shadow-sm dark:bg-slate-800/90 dark:ring-slate-700/90"
                                : "hover:bg-white/75 dark:hover:bg-slate-900/70"
                            }`}
                          >
                            {/* Dòng 1: Tên bài + số nộp gọn bên phải */}
                            <div className="flex items-start justify-between gap-2">
                              <p
                                className={`line-clamp-2 text-[13px] leading-snug ${
                                  active
                                    ? "font-semibold text-slate-950 dark:text-white"
                                    : "font-medium text-slate-800 group-hover:text-slate-950 dark:text-slate-200 dark:group-hover:text-white"
                                }`}
                              >
                                {item.title}
                              </p>
                              <span
                                className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                  attemptsCount > 0
                                    ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
                                    : "text-slate-400 dark:text-slate-500"
                                }`}
                              >
                                {attemptsCount} nộp
                              </span>
                            </div>

                            {/* Dòng 2: Metadata gọn gàng (loại bài · lớp · số câu/điểm) */}
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="inline-flex min-w-0 items-center gap-1.5">
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${typeDotClass}`} aria-hidden="true" />
                                <span className="shrink-0 font-medium text-slate-600 dark:text-slate-300">{typeLabel}</span>
                                <span className="text-slate-300 dark:text-slate-600">·</span>
                                <span className="truncate">
                                  {deliveryTab === "record" ? (item.courseTitle || item.classTitle) : item.classTitle}
                                </span>
                              </span>
                              <span className="shrink-0 tabular-nums text-slate-400 dark:text-slate-500">
                                {isAssignment
                                  ? `${item.maxScore || 10}đ`
                                  : `${item.questionCount || 0}c · ${item.timeLimitMinutes || 0}p`}
                              </span>
                            </div>

                            {/* Dòng 3 (chỉ hiện khi có bài chờ chấm): nổi bật rõ ràng mà không gây rối cho các bài đã xong */}
                            {pendingCount > 0 && (
                              <div className="mt-1.5">
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-800 dark:bg-amber-400/20 dark:text-amber-300">
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                  {pendingCount} bài chờ chấm
                                </span>
                              </div>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </aside>
              )}

              {/* CỘT PHẢI: BÁO CÁO HỌC VIÊN + CHẤM BÀI ĐỒNG NHẤT CHO CẢ QUIZ VÀ BÀI TẬP TỰ LUẬN */}
              <div className="min-w-0 min-h-0 flex-1 flex flex-col">
                {selectedGradingItem ? (
                  selectedGradingItem.itemKind === "assignment" ? (
                    <TeacherAssignmentReportPanel
                      assignment={selectedGradingItem}
                      sidebarOpen={gradingSidebarOpen}
                      onToggleSidebar={() => setGradingSidebarOpen((prev) => !prev)}
                      initialSubmissionId={
                        initialAssignmentId && String(selectedGradingItem.id) === String(initialAssignmentId)
                          ? initialSubmissionId
                          : null
                      }
                      onAssignmentGraded={loadData}
                    />
                  ) : (
                    <QuizStatsModal
                      quiz={selectedGradingItem}
                      embeddedFullScreen
                      seamless
                      sidebarOpen={gradingSidebarOpen}
                      onToggleSidebar={() => setGradingSidebarOpen((prev) => !prev)}
                      onExpandFullScreen={() => setSelectedQuizForStats(selectedGradingItem)}
                      onQuizGraded={loadData}
                    />
                  )
                ) : (
                  <div className="flex flex-1 min-h-[55vh] flex-col items-center justify-center p-10 text-center">
                    <FiBarChart2 className="h-10 w-10 text-slate-300 dark:text-slate-700" />
                    <h3 className="mt-3 text-sm font-black text-slate-800 dark:text-white">
                      Chưa có bài kiểm tra hoặc bài tập tự luận để hiển thị
                    </h3>
                    <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                      {deliveryTab === "live"
                        ? "Hãy chọn bài từ lớp Live hoặc chuyển sang tab Khóa / Lớp Record để kiểm tra bài tự học."
                        : "Chưa có bài kiểm tra hoặc bài tập tự luận nào trong nhóm Khóa / Lớp Record."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB 1: DANH SÁCH QUIZ ĐÃ GIAO (ĐĂNG ĐỀ & TẠO QUIZ) */}
        {activeTab === "assigned" && (
          <section className="space-y-4 animate-in fade-in duration-200">
            {deliveryTab === "live" && !loading && (quizClasses.length > 0 || requestedClassId) && (
              <nav aria-label="Bài tập theo lớp" className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-2 text-sm font-bold text-slate-800 dark:text-white">
                  {fromSource ? "Lớp nguồn · Thay đổi sẽ áp dụng cho đề gốc" : "Chọn lớp để quản lý bài tập"}
                  {quizClassFilter !== "all" && " · " + (quizClasses.find((cls) => cls.id === quizClassFilter)?.title || "Lớp #" + quizClassFilter)}
                </h2>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {[{ id: "all", title: "Tất cả lớp", count: liveQuizzes.length }, ...quizClasses].map((cls) => (
                    <button key={cls.id} type="button" aria-pressed={quizClassFilter === cls.id}
                      onClick={() => setQuizClassFilter(cls.id)}
                      className="shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-left text-xs font-bold text-slate-700 hover:border-sky-400 aria-pressed:border-sky-600 aria-pressed:bg-sky-600 aria-pressed:text-white dark:border-slate-700 dark:text-slate-100">
                      {cls.title}
                      <span className="mt-1 block text-[11px] font-medium opacity-85">{cls.count} bài tập{cls.id !== "all" && " · #" + cls.id}</span>
                    </button>
                  ))}
                </div>
              </nav>
            )}
            <div className="flex flex-col gap-3 rounded-2xl border border-white/85 bg-white/88 p-2.5 shadow-[0_8px_24px_rgba(32,78,120,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex max-w-full overflow-x-auto rounded-xl border border-sky-100 bg-sky-50/80 p-1 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setExpiryTab("active")}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-black transition-all ${
                    expiryTab === "active"
                      ? "bg-white text-emerald-700 shadow-xs dark:bg-slate-800 dark:text-emerald-400"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  <span>Đang mở / Còn hạn</span>
                  <span
                    className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                      expiryTab === "active"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300"
                        : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {activeQuizzesCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpiryTab("draft")}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-black transition-all ${
                    expiryTab === "draft"
                      ? "bg-white text-amber-700 shadow-xs dark:bg-slate-800 dark:text-amber-400"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <FiEdit3 className="h-3.5 w-3.5" />
                  <span>Bản nháp</span>
                  <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
                    {quizOverview.drafts}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpiryTab("expired")}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-black transition-all ${
                    expiryTab === "expired"
                      ? "bg-white text-rose-700 shadow-xs dark:bg-slate-800 dark:text-rose-400"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <FiArchive className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Đã kết thúc</span>
                  <span
                    className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                      expiryTab === "expired"
                        ? "bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300"
                        : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {expiredQuizzesCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpiryTab("all")}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-black transition-all ${
                    expiryTab === "all"
                      ? "bg-white text-sky-700 shadow-xs dark:bg-slate-800 dark:text-sky-300"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <span>Tất cả</span>
                  <span
                    className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                      expiryTab === "all"
                        ? "bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300"
                        : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {quizOverview.total}
                  </span>
                </button>
              </div>

              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1">
                {expiryTab === "active" && "🟢 Hiển thị các bài kiểm tra đang trong thời hạn làm bài"}
                {expiryTab === "draft" && "✏️ Đề đang soạn, học viên chưa nhìn thấy"}
                {expiryTab === "expired" && "📦 Đề đã hết hạn hoặc buổi học đã qua — xem lại kết quả & phổ điểm"}
                {expiryTab === "all" && `Toàn bộ đề thuộc ${deliveryTab === "live" ? "Lớp Live đang phụ trách" : "Khóa / Lớp Record"}`}
              </div>
            </div>

            {/* Thanh tìm kiếm & lọc */}
            <div className="flex flex-col gap-3 rounded-2xl border border-white/85 bg-white/88 p-3.5 shadow-[0_8px_24px_rgba(32,78,120,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 md:flex-row md:items-center md:justify-between">
              <div className="relative flex-1">
                <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={deliveryTab === "live" ? "Tìm theo tên đề, lớp Live, khóa học..." : "Tìm theo tên đề, khóa Record..."}
                  className="w-full rounded-xl border border-sky-100 bg-sky-50/60 pl-10 pr-3 py-2 text-xs font-medium outline-none transition focus:border-sky-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {deliveryTab === "live" && quizClasses.length > 0 && (
                  <select
                    aria-label="Lọc quiz theo lớp Live"
                    value={quizClassFilter}
                    onChange={(e) => setQuizClassFilter(e.target.value)}
                    className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-xs font-bold text-slate-700 outline-none transition focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
                  >
                    <option value="all">Tất cả lớp Live ({quizClasses.length})</option>
                    {quizClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.title}
                      </option>
                    ))}
                  </select>
                )}

                {deliveryTab === "record" && recordCourses.length > 0 && (
                  <select
                    aria-label="Lọc quiz theo khóa Record"
                    value={recordCourseFilter}
                    onChange={(e) => setRecordCourseFilter(e.target.value)}
                    className="rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-2 text-xs font-bold text-slate-700 outline-none transition focus:border-violet-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
                  >
                    <option value="all">Tất cả khóa Record ({recordCourses.length})</option>
                    {recordCourses.map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.title}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value)}
                  className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-xs font-bold text-slate-700 outline-none transition focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
                >
                  <option value="all">Tất cả dạng đề</option>
                  <option value="session">Quiz trong buổi học</option>
                  <option value="homework">Bài tập về nhà</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-xs font-bold text-slate-700 outline-none transition focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="PUBLISHED">Đang công bố</option>
                  <option value="DRAFT">Bản nháp</option>
                  <option value="ARCHIVED">Đã lưu trữ</option>
                </select>

                <button
                  type="button"
                  onClick={openNewQuizEditor}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-black text-white hover:bg-sky-700 shadow-sm transition shrink-0"
                >
                  <FiPlus className="h-3.5 w-3.5" /> Thêm mới
                </button>
              </div>
            </div>

            {loading ? (
              <Loading loading text="Đang tải danh sách đề kiểm tra..." fullScreen={false} className="min-h-[40vh] py-16" />
            ) : deliveryTab === "live" && quizClassFilter !== "all" && !baseFilteredByClass.length ? (
              <EmptyState title="Lớp này chưa có bài tập" description="Tạo đề đầu tiên cho lớp đã chọn."
                actionLabel="Tạo đề mới" onAction={openNewQuizEditor} />
            ) : filteredQuizzes.length === 0 ? (
              <EmptyState
                title={
                  quizzesInDeliveryTab.length === 0
                    ? (deliveryTab === "live" ? "Chưa có đề kiểm tra nào cho lớp Live" : "Chưa có đề kiểm tra nào cho khóa Record")
                    : expiryTab === "active"
                    ? "Không có đề kiểm tra nào đang mở"
                    : expiryTab === "draft"
                    ? "Không có bản nháp nào"
                    : expiryTab === "expired"
                    ? "Chưa có đề kiểm tra nào hết hạn"
                    : "Không có đề phù hợp với tìm kiếm"
                }
                description={
                  quizzesInDeliveryTab.length === 0
                    ? (deliveryTab === "live"
                        ? "Tạo đề kiểm tra cho lớp Live đang phụ trách để học viên làm bài và theo dõi báo cáo."
                        : "Chưa có đề kiểm tra nào gắn với khóa học / lớp Record.")
                    : expiryTab === "active"
                    ? (activeQuizzesCount === 0 && expiredQuizzesCount > 0
                        ? `Tất cả ${expiredQuizzesCount} bài kiểm tra trước đó đã kết thúc. Bạn có thể chuyển sang tab “Đã kết thúc” để xem lại báo cáo học viên hoặc tạo đề mới.`
                        : "Hiện không có đề nào trong thời hạn nộp bài. Tạo đề mới cho lớp học để học viên làm bài.")
                    : expiryTab === "draft"
                    ? "Các đề đang soạn sẽ nằm ở đây cho đến khi bạn kiểm tra đủ lớp, thời gian và câu hỏi rồi xuất bản."
                    : expiryTab === "expired"
                    ? "Các đề kiểm tra sau khi hết hạn nộp hoặc buổi học kết thúc sẽ được tự động lưu trữ tại tab này."
                    : "Hãy thử thay đổi từ khóa hoặc bộ lọc trạng thái để xem các đề khác."
                }
                actionLabel={
                  expiryTab === "active" && activeQuizzesCount === 0 && expiredQuizzesCount > 0
                    ? `Xem ${expiredQuizzesCount} đề đã kết thúc`
                    : expiryTab === "expired" && activeQuizzesCount > 0
                    ? "Xem đề đang mở"
                    : "Tạo đề mới"
                }
                onAction={() => {
                  if (expiryTab === "active" && activeQuizzesCount === 0 && expiredQuizzesCount > 0) {
                    setExpiryTab("expired");
                  } else if (expiryTab === "expired" && activeQuizzesCount > 0) {
                    setExpiryTab("active");
                  } else {
                    openNewQuizEditor();
                  }
                }}
              />
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                {filteredQuizzes.map((quiz) => {
                  const isExpired = isQuizExpired(quiz);
                  return (
                    <article
                      key={quiz.id}
                      className={`group relative flex flex-col justify-between rounded-3xl border bg-white/92 p-5 shadow-[0_10px_28px_rgba(32,78,120,0.09)] backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg dark:bg-slate-900/92 ${
                        isExpired
                          ? "border-slate-200/90 hover:border-slate-400 opacity-95 dark:border-slate-800"
                          : "border-slate-200 hover:border-violet-400 dark:border-slate-800"
                      }`}
                    >
                      <div className="space-y-3">
                        {/* Top Badges */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                           {quiz.status === "ARCHIVED" ? (
                              <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 font-mono text-[10px] font-black text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                ĐÃ LƯU TRỮ
                              </span>
                            ) : isExpired ? (
                              <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 font-mono text-[10px] font-black text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                ĐÃ HẾT HẠN
                              </span>
                            ) : (
                              <span
                                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-black ${
                                  quiz.status === "PUBLISHED"
                                     ? "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                                    : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                }`}
                              >
                                {quiz.status === "PUBLISHED" ? "ĐANG CÔNG BỐ" : "BẢN NHÁP"}
                              </span>
                            )}
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black ${
                                 quiz.activityScope === "homework"
                                   ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300"
                                   : "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                              }`}
                            >
                              {quiz.activityScope === "homework" ? "BTVN" : "BUỔI HỌC"}
                            </span>
                          </div>
                          <span className="text-[11px] font-medium text-slate-400">
                            {new Date(quiz.createdAt).toLocaleDateString("vi-VN")}
                          </span>
                        </div>

                        {/* Title */}
                        <h2
                          className="text-base font-black text-slate-950 transition hover:text-sky-700 dark:text-white dark:hover:text-sky-400"
                          title={quiz.title}
                        >
                          <button type="button" className="line-clamp-2 text-left" onClick={() => openQuizEditor(quiz)}>{quiz.title}</button>
                        </h2>

                        {/* Course and Class */}
                        <div className="space-y-1 text-xs">
                          <p className="flex items-center gap-1.5 truncate font-bold text-sky-700 dark:text-sky-300">
                            <FiBookOpen className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span className="truncate">{quiz.courseTitle}</span>
                          </p>
                          <p className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-950 dark:text-slate-300 flex items-center gap-1.5">
                            <FiUsers className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">
                              {quiz.classTitle} · {formatQuizSession(quiz)}
                              {isExpired && quiz.activityScope !== "homework" ? " (Buổi đã kết thúc)" : ""}
                            </span>
                          </p>
                          {quiz.activityScope === "homework" && (
                            <p className={`text-[11px] font-bold flex items-center gap-1 ${
                              isExpired
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-emerald-700 dark:text-emerald-300"
                            }`}>
                              <FiClock className="h-3 w-3 shrink-0" />
                              {isExpired ? "Đã hết hạn: " : "Hạn nộp: "}
                              {quiz.dueDate ? new Date(quiz.dueDate).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "Chưa đặt"}
                            </p>
                          )}
                        </div>

                        {/* PDF & Solution Badges */}
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {quiz.hasPaper && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-black text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200/60 dark:border-blue-900/60">
                              📄 Đề PDF
                            </span>
                          )}
                          {quiz.hasSolution && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[10px] font-black text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border border-sky-200/60 dark:border-sky-900/60">
                              💡 Lời giải PDF
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Stats & Actions */}
                      <div className="mt-4 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="grid grid-cols-4 gap-1.5 text-center">
                          <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-950">
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Câu</span>
                            <span className="mt-0.5 block font-mono text-xs font-black">{quiz.questionCount}</span>
                          </div>
                          <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-950">
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Phút</span>
                            <span className="mt-0.5 block font-mono text-xs font-black">{quiz.timeLimitMinutes}</span>
                          </div>
                          <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-950">
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Nộp</span>
                            <span className="mt-0.5 block font-mono text-xs font-black text-violet-600 dark:text-violet-300">
                              {quiz.attemptsCount}
                            </span>
                          </div>
                          <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-950">
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Điểm TB</span>
                            <span className="mt-0.5 block font-mono text-xs font-black text-emerald-600 dark:text-emerald-400">
                              {quiz.avgScore !== null ? `${quiz.avgScore}%` : "—"}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button type="button" onClick={() => openQuizEditor(quiz)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-700 px-3 py-2 text-xs font-bold text-white hover:bg-sky-800">
                            <FiEdit3 /> Xem tổng quan & sửa đề
                          </button>
                          {quiz.status !== "DRAFT" && (
                          <button
                            type="button"
                            onClick={() => setSelectedQuizForStats(quiz)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-sky-200/80 bg-sky-50 px-3 py-2 text-xs font-black text-sky-800 transition hover:bg-sky-100 dark:border-sky-800/80 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-900/50"
                          >
                            <FiBarChart2 /> Chấm bài
                          </button>
                          )}

                          {quiz.status !== "ARCHIVED" && quiz.status !== "DRAFT" && (
                            <button type="button" onClick={() => handleArchiveQuiz(quiz)} className="rounded-xl p-2 text-slate-400 transition hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-950/30" title="Lưu trữ quiz và giữ lịch sử điểm">
                              <FiArchive className="h-4 w-4" />
                            </button>
                          )}

                          {!quiz.hasAttempts && Number(quiz.attemptsCount || 0) === 0 && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Xóa quiz “${quiz.title}”? Thao tác này không thể hoàn tác.`)) return;
                                try {
                                  await deleteTeacherQuiz(quiz.id);
                                  notifyQuizChange(quizClassId(quiz));
                                  setQuizzes((current) => current.filter((item) => item.id !== quiz.id));
                                  toast.success("Đã xóa quiz.");
                                } catch (error) {
                                  toast.error(error?.message || "Không thể xóa quiz");
                                }
                              }}
                              className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30"
                              title="Chỉ xóa được đề chưa có lượt làm"
                            >
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400"><FiTrash2 /> Xóa đề</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: TẠO QUIZ MỚI (DÙNG SHARED BUILDER) */}
        {activeTab === "create" && (
          <QuickPaperQuizBuilder
            initialClassId={requestedClassId || ""}
            initialSessionId={requestedSessionId || ""}
            initialScope={requestedScope}
            allowManualMode
            onCancel={() => switchMainTab("assigned")}
            onSaved={async () => {
              await loadData();
              switchMainTab("assigned");
            }}
            onSwitchToStructured={() => navigate(`${quizEditorBasePath}/new`)}
          />
        )}
      </div>

      {/* MODAL THỐNG KÊ CHI TIẾT KẾT QUẢ QUIZ */}
      {selectedQuizForStats && (
        <QuizStatsModal
          quiz={selectedQuizForStats}
          onClose={() => setSelectedQuizForStats(null)}
          onQuizGraded={loadData}
        />
      )}
    </div>
  );
}
