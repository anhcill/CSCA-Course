import { useEffect, useRef, useState } from "react";
import { Flag } from "lucide-react";
import { recordReportRequest as request } from "../../api/lmsClient";

const labels = {
  question: "Nội dung câu hỏi",
  answer: "Đáp án hoặc điểm",
  solution: "Lời giải",
  video: "Video",
  material: "Học liệu",
  other: "Khác",
};
const stages = {
  open: "Chờ xử lý",
  reviewing: "Đang kiểm tra",
  resolved: "Đã xử lý",
};
const field =
  "rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-2 text-sm max-w-full";
const primary =
  "rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-60";
function ReportForm({ context, onSent, cancel }) {
  const [category, setCategory] = useState(
    context.questionId ? "question" : "video",
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    setError("");
    try {
      await request("/reports", {
        method: "POST",
        body: JSON.stringify({ ...context, category, message }),
      });
      setMessage("");
      onSent();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-3">
      <select
        aria-label="Loại lỗi"
        className={field}
        value={category}
        onChange={(e) => setCategory(e.target.value)}
      >
        {(context.questionId
          ? ["question", "answer", "solution", "other"]
          : ["video", "material", "other"]
        ).map((k) => (
          <option key={k} value={k}>
            {labels[k]}
          </option>
        ))}
      </select>
      <textarea
        aria-label="Mô tả lỗi"
        className={field + " w-full"}
        rows={4}
        maxLength={2000}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder={
          context.questionId
            ? "Bạn thấy điểm nào chưa đúng trong câu này?"
            : "Mô tả lỗi ở buổi này, kèm mốc thời gian nếu có…"
        }
      />
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3">
        {cancel && (
          <button type="button" disabled={busy} onClick={cancel}>
            Hủy
          </button>
        )}
        <button
          type="button"
          className={primary}
          onClick={send}
          disabled={busy || !message.trim()}
        >
          {busy ? "Đang gửi…" : "Gửi báo lỗi"}
        </button>
      </div>
    </div>
  );
}

export function QuestionReportButton({ attemptId, questionId, number }) {
  const dialog = useRef(null);
  const [sent, setSent] = useState(false);
  const [open, setOpen] = useState(false);
  if (sent)
    return (
      <span
        role="status"
        className="text-xs text-emerald-700 dark:text-emerald-300"
      >
        Đã gửi báo lỗi
      </span>
    );
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          dialog.current.showModal();
        }}
        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:underline"
      >
        <Flag size={13} /> Báo lỗi
      </button>
      <dialog
        aria-label={"Báo lỗi câu " + number}
        ref={dialog}
        className="m-auto w-[min(92vw,440px)] rounded-2xl p-5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 backdrop:bg-black/60"
      >
        <h3 className="mb-4 font-bold">Báo lỗi câu {number}</h3>
        {open && (
          <ReportForm
            context={{ attemptId, questionId }}
            cancel={() => dialog.current.close()}
            onSent={() => {
              dialog.current.close();
              setSent(true);
            }}
          />
        )}
      </dialog>
    </>
  );
}

function Reply({ item, base, refresh }) {
  const [reply, setReply] = useState(item.reply || "");
  const [status, setStatus] = useState(item.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    try {
      await request(base + "/" + item.id, {
        method: "PATCH",
        body: JSON.stringify({ status, reply }),
      });
      refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-2">
      {item.question_id && (
        <details>
          <summary className="cursor-pointer font-bold text-blue-700 dark:text-blue-300">
            Xem câu hỏi #{item.question_id}
          </summary>
          <div className="whitespace-pre-wrap py-2">
            {item.passage_text}
            <p className="font-bold">{item.question_text}</p>
            {Array.isArray(item.options_json) &&
              item.options_json.map((o) => (
                <p key={o.key}>
                  {o.key}. {o.text || o.value}
                </p>
              ))}
            <p>Đáp án đúng {item.correct_answer}</p>
            {item.explanation}
          </div>
        </details>
      )}
      <textarea
        aria-label="Phản hồi cho học viên"
        className={field}
        value={reply}
        maxLength={2000}
        placeholder="Phản hồi cho học viên…"
        onChange={(e) => setReply(e.target.value)}
      />
      <div className="flex flex-wrap justify-between gap-2">
        <select
          className={field}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          aria-label="Trạng thái"
        >
          {Object.entries(stages).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={primary}
          disabled={busy}
          onClick={save}
        >
          Lưu phản hồi
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function RecordReports({ courseId, profileId, context }) {
  const admin = Boolean(courseId);
  const base = admin
    ? "/admin/courses/" + courseId + "/reports"
    : "/reports/mine/" + profileId;
  const [offset, page] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, reload] = useState(0);
  function refresh(msg = "") {
    setNotice(msg);
    reload((x) => x + 1);
  }
  useEffect(() => {
    let current = true;
    setData(null);
    setError("");
    if (!admin && !profileId) return;
    request(base + "?offset=" + offset)
      .then((res) => {
        if (current) setData(res.data);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [base, offset, tick, admin, profileId]);
  return (
    <section className="space-y-4 text-sm text-slate-800 dark:text-slate-100 [overflow-wrap:anywhere]">
      {!admin && (
        <>
          <h3 className="font-bold">Báo lỗi buổi học này</h3>
          <ReportForm
            context={context}
            onSent={() => {
              page(0);
              refresh("Đã gửi báo lỗi.");
            }}
          />
        </>
      )}
      {notice && (
        <p role="status" className="text-emerald-700 dark:text-emerald-300">
          {notice}
        </p>
      )}
      {(admin || profileId) && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="font-bold">
              {admin
                ? "Báo lỗi của học viên"
                : "Báo lỗi của bạn trong khóa học"}
            </h3>
            <button
              className="text-blue-700 dark:text-blue-300"
              type="button"
              onClick={() => refresh()}
            >
              Làm mới
            </button>
          </div>
          {error ? (
            <p role="alert">{error}</p>
          ) : !data ? (
            <p>Đang tải…</p>
          ) : !data.items.length ? (
            <p>Chưa có báo lỗi.</p>
          ) : (
            data.items.map((item) => (
              <article
                className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
                key={item.id}
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <b>
                    #{item.id} · {labels[item.category]}
                  </b>
                  <span className="font-semibold text-blue-700 dark:text-blue-300">
                    {stages[item.status]}
                  </span>
                </div>
                <p>
                  {item.quiz_title || item.unit_title}
                  {item.question_number ? " · Câu " + item.question_number : ""}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {admin && item.reporter + " · "}
                  {new Date(item.created_at).toLocaleString("vi-VN")}
                </p>
                <p className="whitespace-pre-wrap">{item.message}</p>
                {admin ? (
                  <Reply
                    item={item}
                    base={base}
                    refresh={() => refresh("Đã lưu phản hồi #" + item.id)}
                  />
                ) : (
                  item.reply && (
                    <p className="whitespace-pre-wrap">
                      <b>Phản hồi từ Moly</b>
                      <br />
                      {item.reply}
                    </p>
                  )
                )}
              </article>
            ))
          )}
          <div className="flex gap-4">
            {offset > 0 && (
              <button type="button" onClick={() => page(offset - 100)}>
                Trang trước
              </button>
            )}
            {data?.more && (
              <button type="button" onClick={() => page(offset + 100)}>
                Trang sau
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
