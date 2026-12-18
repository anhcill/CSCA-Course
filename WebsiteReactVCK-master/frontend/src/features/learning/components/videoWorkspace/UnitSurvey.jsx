import { useState } from "react";
import toast from "react-hot-toast";
import { submitRecordSurvey } from "../../../api/lmsClient";

export default function UnitSurvey({ survey, offeringId, unitId, onSaved, preview }) {
  const [rating, setRating] = useState(survey.rating);
  const [feedback, setFeedback] = useState(survey.feedback || "");
  const [busy, setBusy] = useState(false);
  const submit = async event => {
    event.preventDefault();
    if (!rating || busy || preview || survey.rating) return;
    setBusy(true);
    try {
      await submitRecordSurvey(offeringId, unitId, { surveyId: survey.id, prompt: survey.prompt, rating, feedback });
      toast.success("Cảm ơn bạn đã chia sẻ!");
      await onSaved();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-teal-200 bg-teal-50/50 p-5 text-slate-800 dark:border-teal-800 dark:bg-teal-950/25 dark:text-slate-100 sm:p-7">
      <p className="text-xs font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">
        {survey.rating ? "Đã gửi khảo sát" : "Khảo sát • Không tính điểm"}
      </p>
      <fieldset disabled={busy || Boolean(survey.rating) || preview}>
        <legend className="mb-4 text-lg font-bold">{survey.prompt}</legend>
        <div className="grid max-w-sm grid-cols-5 gap-2">
          {[1,2,3,4,5].map(n => (
            <label key={n}>
              <input type="radio" className="peer sr-only" name="rating" value={n}
                checked={rating === n} onChange={() => setRating(n)} required />
              <span className="block cursor-pointer rounded-xl border border-teal-300 py-3 text-center font-bold peer-checked:bg-teal-700 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500">{n}</span>
            </label>
          ))}
        </div>
        <div className="mt-2 flex max-w-sm justify-between text-xs"><span>Rất không hài lòng</span><span>Rất hài lòng</span></div>
        <label className="mt-5 block text-sm font-medium">Góp ý thêm (không bắt buộc)
          <textarea className="mt-2 block w-full rounded-xl border border-teal-200 bg-white p-3 text-sm dark:border-teal-900 dark:bg-slate-900"
            rows={3} maxLength={2000} value={feedback} onChange={e => setFeedback(e.target.value)} />
        </label>
      </fieldset>
      {!survey.rating && (preview ? <p className="text-xs">Chế độ xem trước</p> :
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={!rating || busy} className="rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
            {busy ? "Đang gửi…" : "Gửi khảo sát"}
          </button>
          <span className="text-xs">Mỗi tài khoản gửi một lần. Không thể sửa sau khi gửi.</span>
        </div>)}
    </form>
  );
}
