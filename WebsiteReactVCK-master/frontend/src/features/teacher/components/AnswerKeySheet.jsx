import { optionIndexForQuizKey, QUIZ_OPTION_KEYS } from "../utils/quizAnswerKey";

export default function AnswerKeySheet({
  questions,
  onChooseAnswer,
  onScrollToQuestion,
  onToggleEssay,
  onUpdatePoints,
}) {
  const maxOptions = Math.max(4, ...questions.map((q) => q.options?.length || 4));
  const visibleKeys = QUIZ_OPTION_KEYS.slice(0, Math.min(maxOptions, 6));

  return (
    <div className="overflow-x-auto max-h-[420px] overflow-y-auto pr-1">
      <div
        className="grid min-w-[320px] items-center gap-y-1.5 text-center text-xs font-bold text-slate-700 dark:text-slate-200"
        style={{ gridTemplateColumns: `88px repeat(${visibleKeys.length}, minmax(34px, 1fr))` }}
      >
        <span className="text-[10px] font-black uppercase tracking-wide text-slate-400">Câu / Loại</span>
        {visibleKeys.map((key) => (
          <span key={key} className="text-xs font-black text-blue-700 dark:text-sky-300">
            {key}
          </span>
        ))}
        {questions.map((question, index) => {
          const isEssay = Boolean(question.isEssay || question.type === "essay");
          return (
            <div className="contents" key={question.id || `q-${index}`}>
              <div className="flex items-center justify-between pr-1 gap-1">
                <button
                  type="button"
                  onClick={() => onScrollToQuestion?.(index)}
                  className="font-black text-slate-700 hover:text-blue-600 dark:text-slate-200 text-[11px] truncate"
                  title={`Đi tới câu ${index + 1}`}
                >
                  Câu {index + 1}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleEssay?.(index)}
                  title={
                    isEssay
                      ? "Đang là Tự luận. Bấm để đổi thành Trắc nghiệm"
                      : "Đang là Trắc nghiệm. Bấm để đổi thành Tự luận"
                  }
                  className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase transition shrink-0 ${
                    isEssay
                      ? "bg-amber-500 text-white shadow-2xs hover:bg-amber-600"
                      : "bg-slate-100 text-slate-500 hover:bg-amber-100 hover:text-amber-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-amber-950/50"
                  }`}
                >
                  {isEssay ? "TL" : "TN"}
                </button>
              </div>

              {isEssay ? (
                <div
                  className="flex items-center justify-between gap-1.5 rounded-lg border border-amber-300 bg-amber-50/90 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  style={{ gridColumn: `span ${visibleKeys.length}` }}
                >
                  <span className="truncate text-[10px] text-amber-800 dark:text-amber-300 font-extrabold">
                    Tự luận (Nộp ảnh bài làm)
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Điểm:</span>
                    <input
                      type="number"
                      min="0.25"
                      max="50"
                      step="0.25"
                      value={question.points ?? 2}
                      onChange={(e) => onUpdatePoints?.(index, e.target.value)}
                      className="h-5 w-12 rounded border border-amber-300 bg-white px-1 text-center text-[11px] font-black text-amber-900 focus:border-amber-500 focus:outline-none dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
                      title="Nhập số điểm cho câu tự luận này"
                    />
                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300">đ</span>
                  </div>
                </div>
              ) : (
                visibleKeys.map((key) => {
                  const optionIndex = optionIndexForQuizKey(key);
                  const exists = optionIndex < (question.options?.length || 4);
                  const active = question.correctAnswer === optionIndex;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!exists}
                      onClick={() => onChooseAnswer(index, optionIndex)}
                      aria-label={`Câu ${index + 1}, chọn đáp án ${key}`}
                      className={`mx-auto flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-black transition-all disabled:cursor-not-allowed disabled:opacity-20 ${
                        active
                          ? "border-blue-600 bg-blue-600 text-white shadow-sm shadow-blue-600/30 scale-105"
                          : "border-slate-300 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-blue-950/30"
                      }`}
                    >
                      {key}
                    </button>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
