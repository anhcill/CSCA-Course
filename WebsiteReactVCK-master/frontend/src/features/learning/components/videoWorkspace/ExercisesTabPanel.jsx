import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
} from "lucide-react";
import { REQUIRED_WATCH_PERCENT } from "./workspaceUtils";

export default function ExercisesTabPanel({
  quizzes = [],
  videoRequirements = [],
  watchWaived = false,
  hasVideo = true,
  assignments = [],
  canSubmitAssignments = true,
  onStartQuiz,
  onStartAssignment,
}) {
  return (
    <div className="space-y-6 p-4 sm:p-6">
      {(quizzes.length > 0 || assignments.length === 0) && (
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              <FileCheck2 className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              <span>Trắc nghiệm &amp; Quiz củng cố</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {hasVideo && watchWaived ? "Tạm thời không cần xem đủ 50% video để sang bài tiếp theo. Bạn vẫn cần đạt điểm yêu cầu của từng đề." : hasVideo ? `Đạt điểm yêu cầu và xem ít nhất ${REQUIRED_WATCH_PERCENT}% video để hoàn thành phần này.` : "Đạt điểm yêu cầu của từng đề để hoàn thành phần trắc nghiệm."}
            </p>
          </div>
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {quizzes.length} bài quiz
          </span>
        </div>

        {quizzes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-400">
            Bài học này không có bài kiểm tra.
          </div>
        ) : (
          <div className="space-y-2.5">
            {quizzes.map((quiz) => (
              <div
                key={quiz.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition sm:flex-row sm:items-center ${
                  quiz.isCompleted
                    ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                    : "border-slate-200/80 bg-slate-50/70 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-blue-500/40"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {quiz.title}
                    </h4>
                    {quiz.isCompleted ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Đã hoàn thành
                        {quiz.bestScore !== null && quiz.bestScore !== undefined
                          ? ` · ${quiz.bestScore}${quiz.maxScore ? `/${quiz.maxScore}` : ""}`
                          : ""}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        <Clock className="h-3 w-3" />
                        {videoRequirements.some((item) => String(item.id) === String(quiz.id))
                          ? "Cần hoàn thành để xem video"
                          : "Cần hoàn thành để mở bài tiếp"}
                      </span>
                    )}
                  </div>

                  <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Thời gian: {quiz.durationMinutes} phút</span>
                    <span>·</span>
                    <span>Điểm đạt: {quiz.passingScore}%</span>
                    {quiz.attemptsCount > 0 && (
                      <>
                        <span>·</span>
                        <span>Số lần nộp: {quiz.attemptsCount}</span>
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onStartQuiz?.(quiz)}
                  className={`inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition sm:self-auto ${
                    quiz.isCompleted
                      ? "border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-500/15"
                      : "bg-blue-700 text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                  }`}
                >
                  <span>{quiz.isCompleted ? "Làm lại quiz" : "Làm bài quiz"}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      )}
      {/* Assignments Section */}
      {canSubmitAssignments && assignments.length > 0 && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              <FileText className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              <span>Bài tập tự luận &amp; Speaking</span>
            </h3>
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {assignments.length} bài tập
            </span>
          </div>

          {assignments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-400">
              Chưa có bài tập tự luận cho bài học này.
            </div>
          ) : (
            <div className="space-y-2.5">
              {assignments.map((assignment) => (
                <div
                  key={assignment.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-blue-500/40 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {assignment.title}
                      </h4>
                      {assignment.isSubmitted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Đã nộp bài
                          {assignment.score !== null && assignment.score !== undefined
                            ? ` · ${assignment.score}/${assignment.maxScore}đ`
                            : ""}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                          Chưa nộp
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Thang điểm: {assignment.maxScore}đ
                      {assignment.dueDate
                        ? ` · Hạn nộp: ${new Date(assignment.dueDate).toLocaleDateString("vi-VN")}`
                        : ""}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onStartAssignment?.(assignment)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 sm:self-auto"
                  >
                    <span>{assignment.isSubmitted ? "Xem bài đã nộp" : "Nộp bài ngay"}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
