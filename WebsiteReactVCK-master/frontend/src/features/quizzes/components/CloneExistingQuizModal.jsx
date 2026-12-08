import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { FiCopy, FiFileText, FiSearch, FiX } from "react-icons/fi";
import { fetchTeacherQuizEditor, fetchTeacherQuizzes } from "../../api/lmsClient.js";

function cloneItemsWithFreshIds(items = []) {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return (Array.isArray(items) ? items : []).map((item, idx) => {
    const cloned = { ...item, id: `clone-${stamp}-${idx}` };
    if (Array.isArray(item.answers)) {
      cloned.answers = item.answers.map((ans) => ({ ...ans }));
    }
    if (Array.isArray(item.options)) {
      cloned.options = item.options.map((opt) => (typeof opt === "object" && opt !== null ? { ...opt } : opt));
    }
    if (Array.isArray(item.questions)) {
      cloned.questions = item.questions.map((sub, subIdx) => ({
        ...sub,
        id: `clone-sub-${stamp}-${idx}-${subIdx}`,
        answers: Array.isArray(sub.answers) ? sub.answers.map((ans) => ({ ...ans })) : undefined,
      }));
    }
    if (Array.isArray(item.linkedOptions)) {
      cloned.linkedOptions = item.linkedOptions.map((opt) => ({ ...opt }));
    }
    return cloned;
  });
}

export default function CloneExistingQuizModal({ isOpen, onClose, onCloneQuiz }) {
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copyingId, setCopyingId] = useState(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    setLoading(true);
    fetchTeacherQuizzes()
      .then((res) => {
        if (!active) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        // Non-paper quizzes with questions can be cloned cleanly into QuizEditorWorkspace
        setQuizzes(rows.filter((q) => !q.hasPaper && Number(q.questionCount || 0) > 0));
      })
      .catch((err) => {
        if (active) toast.error(err?.message || "Không thể tải danh sách đề đã có");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const filteredQuizzes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return quizzes;
    return quizzes.filter(
      (item) =>
        (item.title || "").toLowerCase().includes(q) ||
        (item.classTitle || "").toLowerCase().includes(q) ||
        (item.courseTitle || "").toLowerCase().includes(q),
    );
  }, [quizzes, search]);

  if (!isOpen) return null;

  const handleSelectQuiz = async (quiz) => {
    if (copyingId) return;
    setCopyingId(quiz.id);
    try {
      const res = await fetchTeacherQuizEditor(quiz.id);
      const data = res?.data || res;
      if (!data?.items?.length) {
        toast.error("Đề này chưa có câu hỏi chi tiết để nhân bản.");
        return;
      }
      onCloneQuiz?.({
        title: `${data.title || quiz.title} (Bản sao)`,
        description: data.description || "",
        durationMinutes: data.durationMinutes || 45,
        passingScore: data.passingScore ?? 60,
        attemptLimit: data.attemptLimit || 1,
        attemptScorePolicy: data.attemptScorePolicy || "best",
        reviewPolicy: data.reviewPolicy || "after_submit",
        shuffleQuestions: Boolean(data.shuffleQuestions),
        activityScope: data.activityScope || "session",
        items: cloneItemsWithFreshIds(data.items),
      });
      toast.success(`Đã sao chép "${quiz.title}" (${data.items.length} mục). Hãy chọn lớp/buổi mới để xuất bản.`);
      onClose?.();
    } catch (err) {
      toast.error(err?.message || "Không thể sao chép nội dung đề");
    } finally {
      setCopyingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-sky-950/60 dark:text-sky-300">
              <FiCopy className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-black text-slate-950 dark:text-white">
                Nhân bản từ đề đã tạo
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Sao chép toàn bộ câu hỏi và cấu hình từ đề cũ sang lớp hoặc buổi học mới trong vài giây.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <FiX className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <div className="relative">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên đề, tên lớp hoặc khóa học..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loading ? (
            <p className="py-12 text-center text-xs font-semibold text-slate-400">Đang tải danh sách đề...</p>
          ) : filteredQuizzes.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              <FiFileText className="mx-auto mb-2 h-7 w-7 opacity-40" />
              Không có đề soạn câu hỏi phù hợp để nhân bản.
            </div>
          ) : (
            filteredQuizzes.map((quiz) => (
              <div
                key={quiz.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition hover:border-blue-300 hover:bg-blue-50/30 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-sky-800"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-black text-slate-900 dark:text-white">{quiz.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {quiz.classTitle} · {quiz.questionCount} câu · {quiz.timeLimitMinutes || 45} phút
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(copyingId)}
                  onClick={() => handleSelectQuiz(quiz)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 transition"
                >
                  <FiCopy className="h-3 w-3" />
                  <span>{copyingId === quiz.id ? "Đang chép..." : "Lấy đề này"}</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
