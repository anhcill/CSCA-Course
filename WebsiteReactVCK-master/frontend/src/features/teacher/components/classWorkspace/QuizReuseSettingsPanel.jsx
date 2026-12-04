import { useState } from "react";
import {
  Bell,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Mail,
  SlidersHorizontal,
} from "lucide-react";
import { toLocalDateTimeInputValue } from "./contentReuseUtils";

/**
 * Reusable Quiz Settings Panel used in BOTH Full Class Wizard & Single-Session Drawer:
 * - Status (DRAFT / PUBLISHED / keep)
 * - New Quiz Schedule (custom open/close/due dates, relative-to-session auto schedule, shift, clear, keep)
 * - Attempt limit (1..5), Score Policy, Duration, Passing Score, Review Policy, Scope, Shuffle
 * - Student & Teacher in-app + Brevo email notification toggles
 */
export default function QuizReuseSettingsPanel({
  quizConfig,
  onChangeQuizConfig,
  conflictPolicy,
  onChangeConflictPolicy,
  targetSession = null,
  studentCount = null,
  teacherCount = null,
  compact = false,
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const patch = (updates) => {
    onChangeQuizConfig({ ...quizConfig, ...updates });
  };

  const applyQuickOpen = (anchor) => {
    let dt = new Date();
    if (anchor === "session_start" && targetSession?.startTime) {
      dt = new Date(targetSession.startTime);
    } else if (anchor === "session_end" && (targetSession?.endTime || targetSession?.startTime)) {
      dt = new Date(targetSession.endTime || targetSession.startTime);
    }
    patch({ availableFrom: toLocalDateTimeInputValue(dt) });
  };

  const applyQuickCloseDays = (days) => {
    const base = quizConfig.availableFrom
      ? new Date(quizConfig.availableFrom)
      : (targetSession?.startTime ? new Date(targetSession.startTime) : new Date());
    const target = new Date(base.getTime());
    target.setDate(target.getDate() + days);
    target.setHours(23, 59, 0, 0);
    const val = toLocalDateTimeInputValue(target);
    patch({
      availableUntil: val,
      ...(quizConfig.separateDueDate ? {} : { dueDate: val }),
    });
  };

  const willPublish = quizConfig.statusMode !== "draft";

  return (
    <div className={`rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-800/50 ${compact ? "p-3.5" : "p-4"} space-y-3.5 text-xs`}>
      {/* Row 1: Core controls */}
      <div className={`grid gap-2.5 ${compact ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
            Trạng thái Quiz
          </label>
          <select
            value={quizConfig.statusMode}
            onChange={(e) => {
              const nextStatus = e.target.value;
              const autoDate = nextStatus === "published" && quizConfig.dateMode === "clear"
                ? (targetSession ? "custom" : "relative_to_session")
                : quizConfig.dateMode;
              patch({ statusMode: nextStatus, dateMode: autoDate });
            }}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="draft">Nháp (DRAFT) — Chưa mở</option>
            <option value="published">Công bố ngay (PUBLISHED)</option>
            <option value="keep">Giữ nguyên trạng thái lớp cũ</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
            Số lượt làm Quiz
          </label>
          <select
            value={quizConfig.attemptLimit}
            onChange={(e) => patch({ attemptLimit: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="">Giữ nguyên theo đề cũ</option>
            <option value="1">Tối đa 1 lượt</option>
            <option value="2">Tối đa 2 lượt</option>
            <option value="3">Tối đa 3 lượt</option>
            <option value="4">Tối đa 4 lượt</option>
            <option value="5">Tối đa 5 lượt</option>
          </select>
        </div>

        {onChangeConflictPolicy && (
          <div className={compact ? "" : "sm:col-span-2"}>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              Khi buổi đích bị trùng
            </label>
            <select
              value={conflictPolicy}
              onChange={(e) => onChangeConflictPolicy(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="append_skip_duplicates">Bổ sung &amp; tự bỏ qua mục trùng (An toàn)</option>
              <option value="append_all">Bổ sung tất cả (kể cả trùng tên)</option>
              <option value="replace_selected_types">Thay thế các loại đã chọn ở buổi đích</option>
            </select>
          </div>
        )}
      </div>

      {/* Row 2: New Quiz Schedule Mode */}
      <div className="rounded-xl border border-violet-200/70 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/25 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-violet-800 dark:text-violet-300">
            <CalendarClock className="h-3.5 w-3.5" /> Lịch mở / đóng &amp; Hạn nộp Quiz mới
          </span>
        </div>

        <select
          value={quizConfig.dateMode}
          onChange={(e) => patch({ dateMode: e.target.value })}
          className="w-full rounded-xl border border-violet-200 dark:border-violet-800 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
        >
          <option value="custom">Đặt lịch mới cụ thể (Chọn ngày giờ mở &amp; hạn đóng)</option>
          <option value="relative_to_session">Tự đặt lịch theo từng buổi học mới (Khuyên dùng khi nhập nhiều buổi)</option>
          <option value="shift_by_session">Dịch tự động theo độ lệch ngày buổi cũ → mới</option>
          <option value="clear">Xóa hạn cũ (chưa đặt hạn nộp)</option>
          <option value="keep">Giữ nguyên ngày giờ từ lớp cũ</option>
        </select>

        {/* Custom exact schedule pickers */}
        {quizConfig.dateMode === "custom" && (
          <div className="space-y-2.5 pt-1">
            <div className="grid sm:grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Giờ mở đề</label>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => applyQuickOpen("now")}
                      className="rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-bold text-blue-600 dark:text-sky-400 hover:bg-blue-50"
                    >
                      Mở ngay
                    </button>
                    {targetSession?.endTime && (
                      <button
                        type="button"
                        onClick={() => applyQuickOpen("session_end")}
                        className="rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-bold text-blue-600 dark:text-sky-400 hover:bg-blue-50"
                      >
                        Cuối buổi
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="datetime-local"
                  value={quizConfig.availableFrom}
                  onChange={(e) => patch({ availableFrom: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    {quizConfig.separateDueDate ? "Giờ đóng đề" : "Giờ đóng đề & Hạn nộp"}
                  </label>
                  <div className="flex gap-1">
                    {[3, 5, 7].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => applyQuickCloseDays(d)}
                        className="rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300 hover:bg-violet-50"
                      >
                        +{d}d
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="datetime-local"
                  value={quizConfig.availableUntil}
                  onChange={(e) => patch({
                    availableUntil: e.target.value,
                    ...(quizConfig.separateDueDate ? {} : { dueDate: e.target.value }),
                  })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(quizConfig.separateDueDate)}
                onChange={(e) => patch({
                  separateDueDate: e.target.checked,
                  dueDate: e.target.checked ? (quizConfig.dueDate || quizConfig.availableUntil) : quizConfig.availableUntil,
                })}
                className="rounded border-slate-300 text-violet-600"
              />
              <span>Đặt Hạn nộp riêng khác Giờ đóng đề</span>
            </label>

            {quizConfig.separateDueDate && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Hạn nộp riêng (phải ≥ giờ đóng đề)
                </label>
                <input
                  type="datetime-local"
                  value={quizConfig.dueDate}
                  onChange={(e) => patch({ dueDate: e.target.value })}
                  className="w-full sm:w-1/2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
            )}
          </div>
        )}

        {/* Relative-to-session auto schedule */}
        {quizConfig.dateMode === "relative_to_session" && (
          <div className="grid sm:grid-cols-3 gap-2 pt-1">
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Mốc mở đề</label>
              <select
                value={quizConfig.openAnchor}
                onChange={(e) => patch({ openAnchor: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-semibold"
              >
                <option value="session_end">Lúc kết thúc buổi học mới</option>
                <option value="session_start">Lúc bắt đầu buổi học mới</option>
                <option value="now">Ngay lúc công bố</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Hạn đóng sau (ngày)</label>
              <input
                type="number"
                min={1}
                max={60}
                value={quizConfig.dueAfterDays}
                onChange={(e) => patch({ dueAfterDays: Number(e.target.value) || 5 })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Giờ đóng (VN)</label>
              <input
                type="time"
                value={quizConfig.dueTimeVn}
                onChange={(e) => patch({ dueTimeVn: e.target.value || "23:59" })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
              />
            </div>
          </div>
        )}
      </div>

      {/* Row 3: Notifications & Emails (Students + Teachers) */}
      <div className={`rounded-xl border p-3 space-y-2 ${
        willPublish
          ? "border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/25"
          : "border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/40"
      }`}>
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
          <Mail className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Thông báo &amp; Email khi công bố Quiz</span>
        </div>

        {willPublish ? (
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={quizConfig.notifyStudents !== false}
                onChange={(e) => patch({ notifyStudents: e.target.checked })}
                className="rounded border-slate-300 text-emerald-600"
              />
              <span>
                Gửi thông báo trong LMS &amp; Email cho Học viên
                {typeof studentCount === "number" ? ` (${studentCount} học viên)` : ""}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={quizConfig.notifyTeachers !== false}
                onChange={(e) => patch({ notifyTeachers: e.target.checked })}
                className="rounded border-slate-300 text-emerald-600"
              />
              <span>
                Gửi thông báo &amp; Email xác nhận cho Giảng viên phụ trách lớp
                {typeof teacherCount === "number" ? ` (${teacherCount} giảng viên)` : ""}
              </span>
            </label>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-start gap-1 pt-0.5">
              <Bell className="h-3 w-3 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <span>
                Quiz đã đặt hạn đóng sẽ tự động kích hoạt email nhắc hạn 12h trước giờ đóng cho học viên và gửi báo cáo tổng hợp cho giảng viên sau khi đề đóng.
              </span>
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Đang chọn <strong>Nháp (DRAFT)</strong> — học viên sẽ <strong>chưa nhìn thấy</strong> Quiz cho tới khi bạn công bố.
            </p>
            {(quizConfig.availableFrom || quizConfig.availableUntil) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/80 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                <span>Bạn đã đặt lịch mở/đóng nhưng trạng thái vẫn là Nháp (DRAFT).</span>
                <button
                  type="button"
                  onClick={() => patch({ statusMode: "published" })}
                  className="rounded-md bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-emerald-500"
                >
                  Chuyển sang Công bố ngay
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Row 4: Collapsible Advanced Quiz Policies */}
      <div>
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Cài đặt nâng cao Quiz (thời lượng, điểm đạt, tính điểm, xem đáp án, xáo trộn)</span>
          {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        {showAdvanced && (
          <div className="mt-2.5 grid sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/60 p-3">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Cách tính điểm nhiều lượt
              </label>
              <select
                value={quizConfig.attemptScorePolicy}
                onChange={(e) => patch({ attemptScorePolicy: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-semibold"
              >
                <option value="">Giữ nguyên</option>
                <option value="best">Điểm cao nhất</option>
                <option value="latest">Lần làm gần nhất</option>
                <option value="first">Lần làm đầu tiên</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Thời lượng (phút)
              </label>
              <input
                type="number"
                min={1}
                max={600}
                placeholder="Giữ nguyên"
                value={quizConfig.durationMinutes}
                onChange={(e) => patch({ durationMinutes: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Điểm đạt (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                placeholder="Giữ nguyên"
                value={quizConfig.passingScore}
                onChange={(e) => patch({ passingScore: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Xem lại đáp án
              </label>
              <select
                value={quizConfig.reviewPolicy}
                onChange={(e) => patch({ reviewPolicy: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-semibold"
              >
                <option value="">Giữ nguyên</option>
                <option value="after_submit">Ngay sau khi nộp</option>
                <option value="after_close">Sau khi đóng đề</option>
                <option value="never">Không cho xem</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Loại Quiz
              </label>
              <select
                value={quizConfig.activityScope}
                onChange={(e) => patch({ activityScope: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-semibold"
              >
                <option value="">Giữ nguyên</option>
                <option value="homework">Bài tập về nhà (homework)</option>
                <option value="session">Kiểm tra tại buổi (session)</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Xáo trộn câu hỏi
              </label>
              <select
                value={quizConfig.shuffleQuestions}
                onChange={(e) => patch({ shuffleQuestions: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-semibold"
              >
                <option value="">Giữ nguyên</option>
                <option value="true">Bật xáo trộn</option>
                <option value="false">Tắt xáo trộn</option>
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
