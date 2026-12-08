import { useMemo, useState } from "react";
import { FiCheckCircle, FiClipboard, FiFileText, FiX, FiAlertCircle } from "react-icons/fi";
import RichMathText from "../../../components/common/RichMathText.jsx";
import { parseBulkQuestionsText } from "../utils/parseBulkQuestionsText.js";

const SAMPLE_BULK_TEXT = `Câu 1: Cho tập hợp N, Z, Q. Khẳng định nào sau đây đúng?
A. Q ⊂ Z
B. Z ⊂ N
*C. Z ⊂ Q
D. R ⊂ Q
Giải thích: Mọi số nguyên đều là số hữu tỉ.

Câu 2: Nghiệm của phương trình 2x - 6 = 0 là:
A. 1
B. 2
C. 3
D. 4
Đáp án: C`;

export default function BulkTextQuestionModal({ isOpen, onClose, onImportItems }) {
  const [rawText, setRawText] = useState("");
  const [autoFormatMath, setAutoFormatMath] = useState(true);

  const parsedItems = useMemo(
    () => (rawText.trim() ? parseBulkQuestionsText(rawText, { autoFormatMath }) : []),
    [autoFormatMath, rawText],
  );

  if (!isOpen) return null;

  const detectedCount = parsedItems.filter((item) => item.questionType === "essay" || item.hasDetectedAnswer).length;

  const handleConfirmImport = () => {
    if (parsedItems.length === 0) return;
    onImportItems?.(parsedItems);
    setRawText("");
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-sky-950/60 dark:text-sky-300">
              <FiClipboard className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-black text-slate-950 dark:text-white">
                Dán đề hàng loạt từ Word / Notepad / AI
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Hỗ trợ đánh dấu đáp án bằng dấu sao (*C.), dòng &quot;Đáp án: C&quot;, hoặc bảng đáp án cuối đoạn &quot;Đáp án: 1A 2B...&quot;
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

        {/* Body */}
        <div className="grid flex-1 gap-4 overflow-y-auto p-5 lg:grid-cols-2">
          {/* Left: Raw Paste */}
          <div className="flex flex-col space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Nội dung đề dán vào
              </label>
              <button
                type="button"
                onClick={() => setRawText(SAMPLE_BULK_TEXT)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                Chèn mẫu minh họa
              </button>
            </div>

            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={14}
              placeholder={`Câu 1: Nội dung câu hỏi...\nA. Lựa chọn 1\nB. Lựa chọn 2\n*C. Lựa chọn đúng (hoặc ghi "Đáp án: C")\nD. Lựa chọn 4\n\nCâu 2: ...`}
              className="w-full flex-1 resize-y rounded-2xl border border-slate-300 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-900 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoFormatMath}
                onChange={(e) => setAutoFormatMath(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Tự chuẩn hóa công thức toán học phổ thông (x^2, &lt;=, &gt;=, công thức OCR...)</span>
            </label>
          </div>

          {/* Right: Live Parsed Preview */}
          <div className="flex flex-col space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Xem trước câu đã tách
              </span>
              <div className="flex items-center gap-1.5 text-[11px] font-bold">
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                  {parsedItems.length} câu
                </span>
                {parsedItems.length > 0 && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 ${
                      detectedCount === parsedItems.length
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                    }`}
                  >
                    {detectedCount}/{parsedItems.length} có đáp án
                  </span>
                )}
              </div>
            </div>

            <div className="max-h-[400px] flex-1 space-y-2.5 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              {parsedItems.length === 0 ? (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center text-xs text-slate-400 px-6">
                  <FiFileText className="mb-2 h-7 w-7 opacity-40" />
                  <p className="font-semibold text-slate-500 dark:text-slate-400">
                    Chưa có câu hỏi nào được nhận diện
                  </p>
                  <p className="mt-1 text-[11px]">
                    Dán đề có đánh số `Câu 1:`, `1.`, `Question 1:` và các lựa chọn `A. B. C. D.` ở khung bên trái.
                  </p>
                </div>
              ) : (
                parsedItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-black text-white">
                          Câu {idx + 1}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            item.questionType === "essay"
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {item.questionType === "essay" ? "Tự luận" : `Trắc nghiệm (${item.answers.length} lựa chọn)`}
                        </span>
                      </div>
                      {item.questionType !== "essay" && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            item.hasDetectedAnswer
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                          }`}
                        >
                          {item.hasDetectedAnswer ? (
                            <>
                              <FiCheckCircle className="h-3 w-3" /> Đáp án {item.correctAnswer}
                            </>
                          ) : (
                            <>
                              <FiAlertCircle className="h-3 w-3" /> Tạm đặt {item.correctAnswer}
                            </>
                          )}
                        </span>
                      )}
                    </div>

                    <div className="text-slate-800 dark:text-slate-100 font-medium">
                      <RichMathText value={item.questionText || item.questionTextCn} />
                    </div>

                    {item.answers.length > 0 && item.questionType !== "essay" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {item.answers.map((ans, optIdx) => {
                          const key = String.fromCharCode(65 + optIdx);
                          const isCorrect = item.correctAnswer === key;
                          return (
                            <div
                              key={key}
                              className={`flex items-start gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                                isCorrect
                                  ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                                  : "border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300"
                              }`}
                            >
                              <b className="shrink-0">{key}.</b>
                              <RichMathText value={ans.text || ans.textCn || "..."} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <span className="text-xs text-slate-500">
            Sau khi chèn, bạn vẫn có thể chỉnh sửa từng câu hoặc dùng công thức trực quan nếu cần.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={parsedItems.length === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition"
            >
              <FiCheckCircle className="h-3.5 w-3.5" />
              <span>Thêm {parsedItems.length} câu vào đề</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
