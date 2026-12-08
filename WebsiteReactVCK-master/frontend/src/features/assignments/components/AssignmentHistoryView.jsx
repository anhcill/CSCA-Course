import { useCallback, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  FileText,
  History,
  Hourglass,
  Loader2,
  Play,
  RotateCcw,
} from "lucide-react";
import {
  fetchStudentQuizAttempts,
  fetchSubmissionHistory,
} from "../../api/lmsClient";
import {
  formatAttemptDuration,
  formatHistoryDateTime,
  formatScoreCompact,
  getScorePolicyLabel,
} from "../utils/assignmentHistory";

function AttemptStatusPill({ attempt }) {
  if (attempt.status === "in_progress") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300">
        <Clock className="h-2.5 w-2.5" />
        Đang làm
      </span>
    );
  }
  if (attempt.passed === true) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
        <CheckCircle2 className="h-2.5 w-2.5" />
        Đạt
      </span>
    );
  }
  if (attempt.passed === false) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
        <AlertCircle className="h-2.5 w-2.5" />
        Chưa đạt
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      <CheckCircle2 className="h-2.5 w-2.5" />
      Đã nộp
    </span>
  );
}

function QuizAttemptList({
  item,
  cacheEntry,
  onRetryLoad,
  onInspectQuizAttempt,
  onStartNewAttempt,
}) {
  if (!cacheEntry || cacheEntry.status === "loading") {
    return (
      <div className="flex items-center gap-2 py-4 text-xs text-slate-500 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
        <span>Đang tải danh sách các lần làm bài...</span>
      </div>
    );
  }

  if (cacheEntry.status === "error") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200/80 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
        <span className="flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {cacheEntry.error || "Không thể tải chi tiết lịch sử lượt làm bài."}
        </span>
        <button
          type="button"
          onClick={onRetryLoad}
          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 shadow-2xs transition hover:bg-rose-100 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/60"
        >
          <RotateCcw className="h-3 w-3" />
          Thử lại
        </button>
      </div>
    );
  }

  const data = cacheEntry.data || {};
  const attempts = Array.isArray(data.attempts) ? data.attempts : [];
  const showRepresentativeBadge = attempts.filter((a) => a.status === "submitted").length > 1;
  const canStartNew = Boolean(data.canStartNewAttempt);

  if (attempts.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs text-slate-500 dark:text-slate-400">
        <span>Chưa có dữ liệu lượt làm chi tiết cho bài kiểm tra này.</span>
        <button
          type="button"
          onClick={() => onInspectQuizAttempt(item, null)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-bold text-blue-700 transition hover:bg-blue-600 hover:text-white dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
        >
          <Eye className="h-3.5 w-3.5" />
          Mở bài kiểm tra
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {attempts.length} lần làm
            {data.attemptLimit ? ` / tối đa ${data.attemptLimit} lượt` : ""}
          </span>
          {showRepresentativeBadge && (
            <>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <span>Cách tính điểm: {getScorePolicyLabel(data.attemptScorePolicy)}</span>
            </>
          )}
          {data.passingScore > 0 && (
            <>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <span>Điểm đạt: {data.passingScore}%</span>
            </>
          )}
        </div>

        {canStartNew && (
          <button
            type="button"
            onClick={() => onStartNewAttempt(item)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 transition hover:bg-blue-600 hover:text-white dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-600 dark:hover:text-white"
          >
            <Play className="h-3 w-3" />
            Làm thêm lượt mới
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-200/70 overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/90">
        {attempts.map((attempt) => {
          const scoreText = formatScoreCompact(attempt.score, attempt.maxScore);
          const durationText = formatAttemptDuration(attempt.durationSeconds);
          const timeText = formatHistoryDateTime(attempt.submittedAt || attempt.startedAt);
          const isInProgress = attempt.status === "in_progress";

          return (
            <div
              key={attempt.id}
              className="flex flex-col gap-2.5 px-3.5 py-2.5 transition hover:bg-slate-50/90 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/40"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                    Lần #{attempt.attemptNumber}
                  </span>
                  <AttemptStatusPill attempt={attempt} />
                  {showRepresentativeBadge && attempt.isRepresentative && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300">
                      <Award className="h-2.5 w-2.5" />
                      Tính điểm
                    </span>
                  )}
                  {attempt.autoSubmitted && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      Hết giờ tự nộp
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {timeText && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-slate-400" />
                      {isInProgress ? `Bắt đầu: ${timeText}` : `Nộp lúc: ${timeText}`}
                    </span>
                  )}
                  {durationText && (
                    <span>Thời gian làm: {durationText}</span>
                  )}
                  {attempt.essayGrade && typeof attempt.essayGrade.score === "number" && (
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                      Tự luận: {attempt.essayGrade.score} đ
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <div className="text-left sm:text-right">
                  {scoreText ? (
                    <>
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {scoreText}
                      </div>
                      {attempt.percentage !== null && attempt.percentage !== undefined && (
                        <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          {Math.round(attempt.percentage)}%
                        </div>
                      )}
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">
                      {isInProgress ? "Đang làm" : "-"}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onInspectQuizAttempt(item, attempt)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold transition whitespace-nowrap ${
                    isInProgress
                      ? "bg-blue-600 text-white shadow-2xs hover:bg-blue-700"
                      : "border border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-600 dark:hover:bg-sky-950/60 dark:hover:text-sky-300"
                  }`}
                >
                  {isInProgress ? (
                    <>
                      Tiếp tục làm
                      <ArrowRight className="h-3 w-3" />
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      Xem chi tiết
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function HomeworkSubmissionList({ item, cacheEntry, onRetryLoad, onOpenAssignmentDetail }) {
  if (cacheEntry?.status === "loading") {
    return (
      <div className="flex items-center gap-2 py-4 text-xs text-slate-500 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
        <span>Đang tải lịch sử nộp bài...</span>
      </div>
    );
  }

  if (cacheEntry?.status === "error") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200/80 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
        <span className="flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {cacheEntry.error || "Không thể tải lịch sử nộp bài."}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRetryLoad}
            className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:bg-slate-900 dark:text-rose-300"
          >
            <RotateCcw className="h-3 w-3" />
            Thử lại
          </button>
          <button
            type="button"
            onClick={() => onOpenAssignmentDetail(item)}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
          >
            Xem bài nộp
          </button>
        </div>
      </div>
    );
  }

  const data = cacheEntry?.data || null;
  const revisions = Array.isArray(data?.revisions) ? data.revisions : [];
  const grades = Array.isArray(data?.grades) ? data.grades : [];
  const current = data?.current || null;
  const raw = item.raw || {};
  const latestGrade = grades[0] || null;
  const scoreVal = current?.score ?? latestGrade?.score ?? raw.score ?? null;
  const maxScoreVal = raw.max_score ?? 10;
  const feedbackText = current?.feedback_text || latestGrade?.feedback_text || raw.feedback_text || "";

  const entries = revisions.length > 0
    ? [...revisions]
        .sort((a, b) => Number(b.revision_number || 0) - Number(a.revision_number || 0))
        .map((rev, idx) => {
          const matchingGrade = grades.find(
            (g) => Number(g.revision_number || 0) === Number(rev.revision_number || 0),
          ) || (idx === 0 ? latestGrade : null);
          return {
            key: `rev-${rev.id || rev.revision_number || idx}`,
            label: `Lần nộp #${rev.revision_number || revisions.length - idx}`,
            submittedAt: rev.submitted_at || rev.created_at || current?.submitted_at || raw.submitted_at,
            score: matchingGrade?.score ?? (idx === 0 ? scoreVal : null),
            feedback: matchingGrade?.feedback_text || (idx === 0 ? feedbackText : ""),
            isLatest: idx === 0,
          };
        })
    : [
        {
          key: `single-${raw.submission_id || item.id}`,
          label: "Lần nộp #1",
          submittedAt: current?.submitted_at || raw.submitted_at,
          score: scoreVal,
          feedback: feedbackText,
          isLatest: true,
        },
      ];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="font-semibold text-slate-700 dark:text-slate-200">
          {entries.length} lần nộp bài tập
        </span>
        {item.canResubmit && (
          <button
            type="button"
            onClick={() => onOpenAssignmentDetail(item)}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 transition hover:bg-blue-600 hover:text-white dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
          >
            Nộp bổ sung / chỉnh sửa
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-200/70 overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/90">
        {entries.map((entry) => {
          const scoreText = formatScoreCompact(entry.score, maxScoreVal);
          const timeText = formatHistoryDateTime(entry.submittedAt);
          return (
            <div
              key={entry.key}
              className="flex flex-col gap-2.5 px-3.5 py-2.5 transition hover:bg-slate-50/90 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/40"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                    {entry.label}
                  </span>
                  {scoreText ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      Đã chấm
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
                      <Hourglass className="h-2.5 w-2.5" />
                      Chờ chấm
                    </span>
                  )}
                  {entries.length > 1 && entry.isLatest && (
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                      Bản mới nhất
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {timeText && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-slate-400" />
                      Nộp lúc: {timeText}
                    </span>
                  )}
                  {entry.feedback && (
                    <span className="truncate max-w-md text-slate-600 dark:text-slate-300">
                      Nhận xét: “{entry.feedback}”
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <div className="text-left sm:text-right">
                  {scoreText ? (
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {scoreText}
                    </div>
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">Chưa có điểm</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAssignmentDetail(item)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 shadow-2xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-600 dark:hover:bg-sky-950/60 dark:hover:text-sky-300"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Xem chi tiết
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AssignmentHistoryView({
  items = [],
  onInspectQuizAttempt,
  onStartNewQuizAttempt,
  onOpenAssignmentDetail,
}) {
  const [typeFilter, setTypeFilter] = useState("all"); // "all" | "quiz" | "homework"
  const [expandedKeys, setExpandedKeys] = useState({});
  const [quizAttemptsCache, setQuizAttemptsCache] = useState({});
  const [submissionHistoryCache, setSubmissionHistoryCache] = useState({});

  const counts = useMemo(() => {
    let quiz = 0;
    let homework = 0;
    items.forEach((item) => {
      if (item.isQuiz) quiz += 1;
      else homework += 1;
    });
    return { all: items.length, quiz, homework };
  }, [items]);

  const filteredItems = useMemo(() => {
    if (typeFilter === "quiz") return items.filter((it) => it.isQuiz);
    if (typeFilter === "homework") return items.filter((it) => !it.isQuiz);
    return items;
  }, [items, typeFilter]);

  const loadQuizAttempts = useCallback(async (quizId) => {
    const key = String(quizId);
    setQuizAttemptsCache((prev) => ({
      ...prev,
      [key]: { status: "loading", data: prev[key]?.data || null, error: null },
    }));
    try {
      const res = await fetchStudentQuizAttempts(quizId);
      const data = res?.data || res || {};
      setQuizAttemptsCache((prev) => ({
        ...prev,
        [key]: { status: "loaded", data, error: null },
      }));
    } catch (err) {
      setQuizAttemptsCache((prev) => ({
        ...prev,
        [key]: {
          status: "error",
          data: null,
          error: err?.message || "Không thể tải danh sách lần làm bài.",
        },
      }));
    }
  }, []);

  const loadHomeworkHistory = useCallback(async (submissionId) => {
    if (!submissionId) return;
    const key = String(submissionId);
    setSubmissionHistoryCache((prev) => ({
      ...prev,
      [key]: { status: "loading", data: prev[key]?.data || null, error: null },
    }));
    try {
      const res = await fetchSubmissionHistory(submissionId);
      const data = res?.data || res || {};
      setSubmissionHistoryCache((prev) => ({
        ...prev,
        [key]: { status: "loaded", data, error: null },
      }));
    } catch (err) {
      setSubmissionHistoryCache((prev) => ({
        ...prev,
        [key]: {
          status: "error",
          data: null,
          error: err?.message || "Không thể tải lịch sử nộp bài.",
        },
      }));
    }
  }, []);

  const toggleItem = useCallback((item) => {
    const itemKey = `${item.isQuiz ? "quiz" : "hw"}-${item.id}`;
    setExpandedKeys((prev) => {
      const willExpand = !prev[itemKey];
      if (willExpand) {
        if (item.isQuiz) {
          const cached = quizAttemptsCache[String(item.id)];
          if (!cached || cached.status === "error") {
            loadQuizAttempts(item.id);
          }
        } else if (item.raw?.submission_id) {
          const cached = submissionHistoryCache[String(item.raw.submission_id)];
          if (!cached || cached.status === "error") {
            loadHomeworkHistory(item.raw.submission_id);
          }
        }
      }
      return { ...prev, [itemKey]: willExpand };
    });
  }, [loadHomeworkHistory, loadQuizAttempts, quizAttemptsCache, submissionHistoryCache]);

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-white/80 bg-white/95 px-6 py-12 text-center shadow-[0_8px_30px_rgba(32,78,120,0.06)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-[0_8px_30px_rgba(0,0,0,0.4)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          <History className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-sm font-bold text-slate-800 dark:text-slate-100">
          Chưa có lịch sử làm bài
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Sau khi bạn hoàn thành Quiz hoặc nộp bài tập, từng bài sẽ được gom gọn tại đây để bạn xem lại chi tiết mọi lần làm.
        </p>
      </div>
    );
  }

  const subTabs = [
    { id: "all", label: "Tất cả bài đã làm", count: counts.all },
    { id: "quiz", label: "Quiz / Kiểm tra", count: counts.quiz },
    { id: "homework", label: "Bài tập nộp", count: counts.homework },
  ];

  return (
    <div className="overflow-hidden rounded-2xl border border-white/80 bg-white/95 shadow-[0_8px_30px_rgba(32,78,120,0.06)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-[0_8px_30px_rgba(0,0,0,0.4)]">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex flex-wrap items-center gap-1.5">
          {subTabs.map((tab) => {
            const active = typeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? "bg-slate-900 text-white shadow-2xs dark:bg-sky-500/20 dark:text-sky-300 dark:ring-1 dark:ring-sky-500/40"
                    : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Nhấn vào từng bài để mở danh sách các lần làm và xem chi tiết
        </p>
      </div>

      {/* Grouped Assessment List */}
      {filteredItems.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          Không có bài đã làm nào trong mục này.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredItems.map((item) => {
            const itemKey = `${item.isQuiz ? "quiz" : "hw"}-${item.id}`;
            const isExpanded = Boolean(expandedKeys[itemKey]);
            const quizCache = item.isQuiz ? quizAttemptsCache[String(item.id)] : null;
            const hwCache = !item.isQuiz && item.raw?.submission_id
              ? submissionHistoryCache[String(item.raw.submission_id)]
              : null;
            const attemptCount = item.isQuiz
              ? (quizCache?.data?.attempts?.length ?? Math.max(1, Number(item.attemptCount || 1)))
              : (hwCache?.data?.revisions?.length || 1);
            const scoreCompact = formatScoreCompact(item.raw?.score, item.raw?.max_score ?? 10);
            const latestSubmitted = formatHistoryDateTime(item.raw?.submitted_at);
            const Icon = item.isQuiz ? Calendar : FileText;

            return (
              <div key={itemKey} className="transition-colors">
                {/* Summary Row (1 bài đã làm = 1 dòng gọn gàng) */}
                <button
                  type="button"
                  onClick={() => toggleItem(item)}
                  aria-expanded={isExpanded}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${
                    isExpanded
                      ? "bg-blue-50/50 dark:bg-sky-950/25"
                      : "hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        item.isQuiz
                          ? "bg-rose-50 text-rose-500 dark:bg-rose-950/60 dark:text-rose-400"
                          : "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-bold text-slate-900 dark:text-white">
                          {item.title}
                        </span>
                        <span className="inline-flex items-center rounded-full border border-slate-200/90 bg-slate-100/90 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {attemptCount} lần {item.isQuiz ? "làm" : "nộp"}
                        </span>
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate">{item.courseTitle}</span>
                        {item.courseCode && (
                          <>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="truncate">{item.courseCode}</span>
                          </>
                        )}
                        {latestSubmitted && (
                          <>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="whitespace-nowrap">Gần nhất: {latestSubmitted}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Summary: Representative Score + Expand Chevron */}
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="hidden text-right sm:block">
                      {scoreCompact ? (
                        <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                          {scoreCompact}
                        </div>
                      ) : item.isInProgress ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                          Đang làm
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          Đang chấm
                        </span>
                      )}
                      <div className="text-[10px] text-slate-400 dark:text-slate-500">
                        {item.isQuiz ? "Điểm ghi nhận" : "Kết quả"}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                        isExpanded
                          ? "border-blue-300 bg-blue-600 text-white dark:border-sky-500 dark:bg-sky-600"
                          : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
                      }`}
                    >
                      <span className="hidden md:inline">
                        {isExpanded ? "Thu gọn" : "Xem lịch sử"}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </span>
                  </div>
                </button>

                {/* Expanded Nested Attempt History */}
                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/75 px-4 py-3.5 sm:pl-14 dark:border-slate-800/80 dark:bg-slate-950/60">
                    {item.isQuiz ? (
                      <QuizAttemptList
                        item={item}
                        cacheEntry={quizCache}
                        onRetryLoad={() => loadQuizAttempts(item.id)}
                        onInspectQuizAttempt={onInspectQuizAttempt}
                        onStartNewAttempt={onStartNewQuizAttempt}
                      />
                    ) : (
                      <HomeworkSubmissionList
                        item={item}
                        cacheEntry={hwCache}
                        onRetryLoad={() => loadHomeworkHistory(item.raw?.submission_id)}
                        onOpenAssignmentDetail={onOpenAssignmentDetail}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
