import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import {
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiExternalLink,
  FiFileText,
  FiMaximize2,
  FiMic,
  FiRotateCw,
  FiX,
} from "react-icons/fi";
import { gradeSubmission } from "../../api/lmsClient";
import GradingWorkflowPanel from "../../assignments/components/GradingWorkflowPanel";
import SubmissionAnnotations from "../../assignments/components/SubmissionAnnotations";

const QUICK_FEEDBACK = [
  { label: "Xuất sắc", text: "Bài làm rất xuất sắc! Em nắm vững kiến thức, trình bày rõ ràng và lập luận chặt chẽ." },
  { label: "Khá tốt", text: "Bài làm tốt, hướng giải đúng nhưng cần trình bày chi tiết hơn ở một số bước tính." },
  { label: "Thiếu bước giải", text: "Em cần ghi rõ công thức, đơn vị và các bước biến đổi để đạt điểm tối đa." },
  { label: "Cần xem lại", text: "Bài làm còn một số lỗi cơ bản. Em hãy xem lại bài giảng và chữa kỹ các câu sai nhé." },
  { label: "Nhắc nộp đúng hạn", text: "Lần sau em chú ý theo dõi hạn nộp để hoàn thành bài đúng thời gian quy định nhé." },
];

function getFileKind(file) {
  const fileName = String(file?.fileName || file?.name || "").toLowerCase();
  const fileUrl = String(file?.fileUrl || file?.url || "").split(/[?#]/)[0].toLowerCase();
  const mimeType = String(file?.mimeType || file?.contentType || "").toLowerCase();
  if (mimeType.startsWith("image/") || [fileName, fileUrl].some((v) => /\.(?:jpe?g|png|webp|gif|bmp|svg)$/.test(v))) return "image";
  if (mimeType === "application/pdf" || [fileName, fileUrl].some((v) => /\.pdf$/.test(v))) return "pdf";
  return "file";
}

function getQuickScores(maxScore) {
  const max = Number(maxScore) || 10;
  return [...new Set([0, Number((max * 0.5).toFixed(1)), Number((max * 0.7).toFixed(1)), Number((max * 0.85).toFixed(1)), max])]
    .filter((v) => v >= 0 && v <= max);
}

export default function TeacherAssignmentGradingModal({
  isOpen,
  onClose,
  assignment,
  student,
  positionLabel = "",
  onPrevious = null,
  onNext = null,
  onGraded = null,
}) {
  const maxScore = Number(student?.maxScore ?? assignment?.maxScore ?? 10);
  const [score, setScore] = useState(student?.score ?? Number((maxScore * 0.8).toFixed(1)));
  const [feedback, setFeedback] = useState(student?.feedbackText || "");
  const [rubricScores, setRubricScores] = useState([]);
  const [annotations, setAnnotations] = useState([]);
  const [changeReason, setChangeReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [lightboxImg, setLightboxImg] = useState(null);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (!student) return;
    const ms = Number(student.maxScore ?? assignment?.maxScore ?? 10);
    setScore(student.score !== null && student.score !== undefined ? student.score : Number((ms * 0.8).toFixed(1)));
    setFeedback(student.feedbackText || "");
    setAnnotations(Array.isArray(student.annotations) ? student.annotations : []);
    setChangeReason("");
    setActiveFileIndex(0);
    setRubricScores(
      (student.rubric || assignment?.rubric || []).map((criterion) => {
        const saved = (student.rubricScores || []).find((item) => item.criterionId === criterion.id);
        return { criterionId: criterion.id, score: saved?.score ?? 0, feedback: saved?.feedback || "" };
      }),
    );
  }, [student, assignment]);

  const files = useMemo(() => {
    if (!student) return [];
    if (Array.isArray(student.fileAssets) && student.fileAssets.length > 0) return student.fileAssets;
    if (student.fileUrl) {
      return [{ id: "main", fileName: student.fileName || "Tệp bài làm", fileUrl: student.fileUrl }];
    }
    return [];
  }, [student]);

  const currentFile = files[activeFileIndex] || files[0] || null;
  const isAlreadyGraded = student?.submissionStatus === "graded";

  const submissionAdapter = useMemo(() => {
    if (!student?.submissionId) return null;
    return {
      id: student.submissionId,
      revision: student.revision || 1,
      returnRequested: Boolean(student.returnRequested),
      returnReason: student.returnReason || null,
      resubmitUntil: student.resubmitUntil || null,
      status: student.submissionStatus,
    };
  }, [student]);

  const handleSubmit = useCallback(async ({ moveNext = false } = {}) => {
    if (!student?.submissionId || saving || student.returnRequested) return;
    const numericScore = Number(score);
    if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > maxScore) {
      toast.error(`Điểm phải nằm trong khoảng 0 – ${maxScore}`);
      return;
    }
    if (isAlreadyGraded && changeReason.trim().length < 10) {
      toast.error("Vui lòng nhập lý do sửa điểm tối thiểu 10 ký tự");
      return;
    }

    setSaving(true);
    try {
      const res = await gradeSubmission({
        submissionId: student.submissionId,
        score: numericScore,
        feedbackText: feedback.trim(),
        rubricScores: rubricScores.length ? rubricScores : undefined,
        revision: student.revision || 1,
        annotations,
        changeReason: isAlreadyGraded ? changeReason.trim() : undefined,
      });
      if (!res?.success) throw new Error(res?.message || "Không thể lưu điểm");
      toast.success(`Đã lưu điểm (${numericScore}/${maxScore}đ) cho ${student.fullName || student.username}!`);
      if (onGraded) onGraded();
      if (moveNext && onNext) onNext();
      else onClose();
    } catch (err) {
      toast.error(err?.message || "Lỗi khi lưu điểm bài tập tự luận");
    } finally {
      setSaving(false);
    }
  }, [student, saving, score, maxScore, isAlreadyGraded, changeReason, feedback, rubricScores, annotations, onGraded, onNext, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        handleSubmit({ moveNext: Boolean(onNext) });
      } else if (event.altKey && event.key === "ArrowLeft" && onPrevious && !saving) {
        event.preventDefault();
        onPrevious();
      } else if (event.altKey && event.key === "ArrowRight" && onNext && !saving) {
        event.preventDefault();
        onNext();
      } else if (event.key === "Escape") {
        event.preventDefault();
        if (lightboxImg) setLightboxImg(null);
        else onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleSubmit, onNext, onPrevious, saving, lightboxImg, onClose]);

  if (!isOpen || !student) return null;

  const modalContent = (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-sm sm:p-4">
      <div className="relative flex h-[92vh] max-h-[920px] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
              <FiFileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white sm:text-base">
                  {student.fullName || student.username}
                </h2>
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                  Bài tập tự luận
                </span>
                {positionLabel && (
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    Bài {positionLabel}
                  </span>
                )}
                {student.submittedAt && (
                  <span className="hidden items-center gap-1 text-xs text-slate-400 md:inline-flex">
                    <FiClock className="h-3 w-3" />
                    {new Date(student.submittedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {assignment?.title} · {assignment?.classTitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/70">
              <button
                type="button"
                onClick={onPrevious}
                disabled={!onPrevious || saving}
                className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-white disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Bài trước (Alt + ←)"
              >
                ←
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={!onNext || saving}
                className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-white disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Bài tiếp (Alt + →)"
              >
                →
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              title="Đóng (Esc)"
            >
              <FiX className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200 overflow-hidden dark:divide-slate-800 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left: Student submission content (text + files + audio) */}
          <div className="h-full space-y-4 overflow-y-auto bg-slate-50/60 p-4 dark:bg-slate-950/40 sm:p-5 lg:col-span-7">
            {student.returnRequested && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                Bài này đang được yêu cầu học viên nộp lại{student.returnReason ? `: ${student.returnReason}` : "."}
              </div>
            )}

            {student.contentText && (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Nội dung bài tự luận
                </h3>
                <p className="whitespace-pre-wrap text-sm leading-6 text-slate-800 dark:text-slate-100">
                  {student.contentText}
                </p>
              </section>
            )}

            {student.audioUrl && (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <FiMic className="h-3.5 w-3.5" /> Bản ghi âm ({student.audioName || "Audio"})
                </h3>
                <audio controls src={student.audioUrl} className="w-full" />
              </section>
            )}

            {files.length > 0 && (
              <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Tệp bài làm đã nộp ({files.length})
                  </h3>
                  {currentFile?.fileUrl && (
                    <div className="flex items-center gap-2 text-xs">
                      <a
                        href={currentFile.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-sky-400"
                      >
                        <FiExternalLink className="h-3.5 w-3.5" /> Mở tab mới
                      </a>
                      <a
                        href={currentFile.fileUrl}
                        download={currentFile.fileName || "bai-lam"}
                        className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:underline dark:text-slate-300"
                      >
                        <FiDownload className="h-3.5 w-3.5" /> Tải về
                      </a>
                    </div>
                  )}
                </div>

                {files.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {files.map((file, idx) => (
                      <button
                        key={file.id || idx}
                        type="button"
                        onClick={() => setActiveFileIndex(idx)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          idx === activeFileIndex
                            ? "border-blue-600 bg-blue-600 text-white"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                      >
                        {file.fileName || `Tệp ${idx + 1}`}
                      </button>
                    ))}
                  </div>
                )}

                {currentFile && (() => {
                  const kind = getFileKind(currentFile);
                  if (kind === "image") {
                    return (
                      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => { setLightboxImg(currentFile.fileUrl); setRotation(0); }}
                          className="group relative flex max-h-[460px] w-full cursor-zoom-in items-center justify-center p-2"
                        >
                          <img
                            src={currentFile.fileUrl}
                            alt={currentFile.fileName || "Bài làm học viên"}
                            className="max-h-[440px] w-auto object-contain"
                          />
                          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2.5 py-1 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
                            <FiMaximize2 className="h-3.5 w-3.5" /> Phóng to
                          </span>
                        </button>
                      </div>
                    );
                  }
                  if (kind === "pdf") {
                    return (
                      <iframe
                        title={currentFile.fileName || "Xem PDF"}
                        src={currentFile.fileUrl}
                        className="h-[460px] w-full rounded-xl border border-slate-200 dark:border-slate-800"
                      />
                    );
                  }
                  return (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                      <p className="font-semibold text-slate-700 dark:text-slate-200">{currentFile.fileName}</p>
                      <p className="mt-1">Bấm &ldquo;Mở tab mới&rdquo; hoặc &ldquo;Tải về&rdquo; phía trên để xem tệp gốc.</p>
                    </div>
                  );
                })()}
              </section>
            )}

            {!student.contentText && !student.audioUrl && files.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                Học viên chưa đính kèm văn bản hay tệp nào trong lượt nộp này.
              </div>
            )}

            <SubmissionAnnotations
              annotations={annotations}
              onChange={setAnnotations}
              readOnly={Boolean(student.returnRequested)}
            />
          </div>

          {/* Right: Score, Feedback, Rubric & Workflow */}
          <form
            onSubmit={(e) => { e.preventDefault(); handleSubmit({ moveNext: false }); }}
            className="flex h-full flex-col overflow-hidden bg-white dark:bg-slate-900 lg:col-span-5"
          >
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Điểm số <span className="text-rose-500">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max={maxScore}
                    step="0.25"
                    value={score}
                    onChange={(e) => setScore(e.target.value)}
                    disabled={Boolean(student.returnRequested)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    required
                  />
                  <span className="shrink-0 text-xs font-semibold text-slate-400">/ {maxScore}đ</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {getQuickScores(maxScore).map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => setScore(pt)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                        Number(score) === pt
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {pt}đ
                    </button>
                  ))}
                </div>
              </div>

              {(student.rubric || []).length > 0 && (
                <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">Tiêu chí chấm (Rubric)</h4>
                  {(student.rubric || []).map((criterion, idx) => {
                    const current = rubricScores[idx] || { criterionId: criterion.id, score: 0, feedback: "" };
                    return (
                      <div key={criterion.id || idx} className="flex items-center justify-between gap-2 text-xs">
                        <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-300">
                          {criterion.title || criterion.name}
                        </span>
                        <input
                          type="number"
                          min="0"
                          max={criterion.maxScore || maxScore}
                          step="0.25"
                          value={current.score}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value) || 0;
                            setRubricScores((prev) => {
                              const next = [...prev];
                              next[idx] = { ...current, score: nextVal };
                              const sum = next.reduce((acc, item) => acc + (Number(item?.score) || 0), 0);
                              setScore(Math.min(maxScore, Number(sum.toFixed(2))));
                              return next;
                            });
                          }}
                          className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-center font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Nhận xét cho học viên
                </label>
                <textarea
                  rows={4}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  disabled={Boolean(student.returnRequested)}
                  placeholder="Nhập nhận xét chi tiết cho học viên..."
                  className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-900 outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_FEEDBACK.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => setFeedback((cur) => (cur.trim() ? `${cur.trim()}\n${chip.text}` : chip.text))}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              {isAlreadyGraded && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-800/60 dark:bg-amber-950/25">
                  <label className="mb-1 block text-xs font-bold text-amber-800 dark:text-amber-300">
                    Lý do điều chỉnh điểm đã chấm (tối thiểu 10 ký tự):
                  </label>
                  <textarea
                    rows={2}
                    required
                    minLength={10}
                    value={changeReason}
                    onChange={(e) => setChangeReason(e.target.value)}
                    placeholder="Ghi rõ lý do sửa điểm để lưu nhật ký..."
                    className="w-full rounded-lg border border-amber-300 bg-white p-2 text-xs text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {submissionAdapter && (
                <details className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <summary className="cursor-pointer text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Lưu nháp / Trả bài làm lại / Lịch sử
                  </summary>
                  <div className="mt-2.5">
                    <GradingWorkflowPanel
                      key={`${submissionAdapter.id}:${submissionAdapter.revision}`}
                      submission={submissionAdapter}
                      payload={{ score, feedbackText: feedback, rubricScores, annotations }}
                      onRestore={(draft) => {
                        setScore(draft.score);
                        setFeedback(draft.feedbackText);
                        setRubricScores(draft.rubricScores || []);
                        setAnnotations(draft.annotations || []);
                      }}
                      onReturned={() => {
                        if (onGraded) onGraded();
                        onClose();
                      }}
                    />
                  </div>
                </details>
              )}
            </div>

            <div className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="submit"
                  disabled={saving || Boolean(student.returnRequested)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <FiCheckCircle className="h-4 w-4" />
                  {saving ? "Đang lưu..." : "Lưu & đóng"}
                </button>
                <button
                  type="button"
                  disabled={saving || !onNext || Boolean(student.returnRequested)}
                  onClick={() => handleSubmit({ moveNext: true })}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  Lưu & bài tiếp →
                </button>
              </div>
              <p className="text-center text-[11px] text-slate-400">
                <span className="font-mono">Ctrl+Enter</span> lưu & tiếp · <span className="font-mono">Alt+←/→</span> chuyển bài
              </p>
            </div>
          </form>
        </div>
      </div>

      {lightboxImg && (
        <div className="fixed inset-0 z-[130] flex flex-col items-center justify-center bg-slate-950/95 p-4 backdrop-blur-md">
          <div className="absolute right-4 top-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRotation((prev) => (prev + 90) % 360)}
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700"
            >
              <FiRotateCw className="h-4 w-4" /> Xoay
            </button>
            <button
              type="button"
              onClick={() => setLightboxImg(null)}
              className="rounded-xl bg-rose-600 p-2 text-white hover:bg-rose-500"
            >
              <FiX className="h-4 w-4" />
            </button>
          </div>
          <img
            src={lightboxImg}
            alt="Ảnh bài làm phóng to"
            style={{ transform: `rotate(${rotation}deg)` }}
            className="max-h-[85vh] max-w-[90vw] object-contain transition-transform"
          />
        </div>
      )}
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
