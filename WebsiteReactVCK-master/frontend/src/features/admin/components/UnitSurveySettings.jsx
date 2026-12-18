import { useState } from "react";

export default function UnitSurveySettings({ survey, save, busy }) {
  const [enabled, setEnabled] = useState(Boolean(survey?.enabled));
  const [prompt, setPrompt] = useState(survey?.prompt || "Bạn hài lòng ở mức nào với khóa học này?");
  const dirty = enabled !== Boolean(survey?.enabled) || (enabled && prompt.trim() !== survey?.prompt);
  return (
    <section className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/50 p-4 text-xs text-slate-700 dark:border-teal-900 dark:bg-teal-950/20 dark:text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
          <input type="checkbox" className="accent-teal-600" checked={enabled} disabled={busy}
            onChange={e => setEnabled(e.target.checked)} /> Khảo sát cuối bài / cuối khóa
        </label>
        {dirty && <button type="button" disabled={busy || (enabled && !prompt.trim())}
          className="rounded-lg bg-teal-700 px-3 py-2 font-bold text-white disabled:opacity-50"
          onClick={() => save({ kind: "survey", enabled, prompt: enabled ? prompt.trim() : survey.prompt })}>
          {enabled ? "Lưu khảo sát" : "Xác nhận tắt khảo sát"}
        </button>}
      </div>
      {enabled && <textarea aria-label="Câu hỏi khảo sát" maxLength={500} rows={2}
        className="w-full rounded-xl border border-teal-200 p-3 dark:border-teal-800 dark:bg-slate-900"
        value={prompt} onChange={e => setPrompt(e.target.value)} disabled={busy || survey?.total > 0} />}
      <p>Học viên đánh giá từ 1 đến 5 và có thể viết góp ý. Cần gửi để hoàn thành bài, không tính điểm.</p>
      {survey?.total > 0 && <details>
        <summary className="cursor-pointer font-semibold text-teal-700 dark:text-teal-300">
          {survey.total} phản hồi · Trung bình {Number(survey.average).toLocaleString("vi-VN")}/5 · Xem 100 phản hồi gần nhất
        </summary>
        <p className="my-2">Câu hỏi đã có phản hồi nên được giữ nguyên khi tắt hoặc bật lại.</p>
        <div className="max-h-56 overflow-auto">
          {survey.responses.map((r,i) => <div key={i} className="border-t border-teal-200/50 py-2">
            <strong>{r.rating}/5</strong> · {new Date(r.at).toLocaleString("vi-VN")}
            <p className="whitespace-pre-wrap break-words">{r.feedback}</p>
          </div>)}
        </div>
      </details>}
    </section>
  );
}
