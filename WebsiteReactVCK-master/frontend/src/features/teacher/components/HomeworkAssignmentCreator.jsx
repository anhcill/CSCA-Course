import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
  CheckCircle2,
  ChevronDown,
  FileText,
  Mic,
  PenTool,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  createAssignment,
  deleteClassFile,
  fetchTeacherClassesLookup,
  uploadClassFile,
} from "../../api/lmsClient";
import FileUploadProgressBox from "../../../components/common/FileUploadProgressBox.jsx";
import { vietnamDateTimeInputToIso } from "../../quizzes/utils/quizDateTime.js";
import {
  buildDeadlinePresets,
  formatClassSessionOption,
  pickPreferredSessionId,
} from "../utils/deadlinePresets.js";

const MAX_ASSIGNMENT_ATTACHMENT_BYTES = 25 * 1024 * 1024;

const ASSIGNMENT_TYPES = [
  {
    id: "homework",
    label: "Bài tập về nhà",
    hint: "Nộp ảnh, PDF, Word hoặc bài tập tổng hợp.",
    icon: FileText,
    tone: "border-blue-500 bg-blue-50/90 text-blue-900 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-100",
  },
  {
    id: "essay",
    label: "Viết luận / Tự luận",
    hint: "Chấm bài tự luận chi tiết tại Cổng chấm.",
    icon: PenTool,
    tone: "border-amber-500 bg-amber-50/90 text-amber-900 dark:border-amber-500 dark:bg-amber-950/40 dark:text-amber-100",
  },
  {
    id: "speaking",
    label: "Ghi âm nói / HSKK",
    hint: "Học viên thu âm hoặc tải tệp audio bài nói.",
    icon: Mic,
    tone: "border-emerald-500 bg-emerald-50/90 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100",
  },
];

export default function HomeworkAssignmentCreator({
  classes: providedClasses = null,
  classesLoading: providedLoading = null,
  initialClassId = "",
  initialSessionId = "",
  onCreated,
  onSwitchToHomeworkQuiz,
}) {
  const navigate = useNavigate();
  const [localClasses, setLocalClasses] = useState([]);
  const [localLoading, setLocalLoading] = useState(providedClasses === null);

  useEffect(() => {
    if (providedClasses !== null) return undefined;
    let active = true;
    setLocalLoading(true);
    fetchTeacherClassesLookup()
      .then((res) => {
        if (!active) return;
        const rows = res?.data || res || [];
        setLocalClasses(Array.isArray(rows) ? rows : []);
      })
      .catch((err) => {
        if (active) toast.error(err?.message || "Không thể tải danh sách lớp học");
      })
      .finally(() => {
        if (active) setLocalLoading(false);
      });
    return () => {
      active = false;
    };
  }, [providedClasses]);

  const classList = providedClasses ?? localClasses;
  const classesLoading = providedLoading ?? localLoading;
  const activeClasses = useMemo(
    () => (Array.isArray(classList) ? classList.filter((item) => item.status === "active") : []),
    [classList],
  );

  const [classId, setClassId] = useState(initialClassId ? String(initialClassId) : "");
  const [sessionId, setSessionId] = useState(initialSessionId ? String(initialSessionId) : "");
  const [type, setType] = useState("homework");
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [maxScore, setMaxScore] = useState(10);
  const [description, setDescription] = useState("");
  const [showRubric, setShowRubric] = useState(false);
  const [rubric, setRubric] = useState([]);

  const [selectedFile, setSelectedFile] = useState(null);
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [isDeletingFile, setIsDeletingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastCreated, setLastCreated] = useState(null);
  const fileInputRef = useRef(null);

  // Auto-select initial class (from URL or single active class)
  useEffect(() => {
    if (classesLoading || activeClasses.length === 0) return;
    setClassId((current) => {
      if (current && activeClasses.some((item) => String(item.id) === String(current))) {
        return current;
      }
      if (initialClassId && activeClasses.some((item) => String(item.id) === String(initialClassId))) {
        return String(initialClassId);
      }
      return activeClasses.length === 1 ? String(activeClasses[0].id) : "";
    });
  }, [activeClasses, classesLoading, initialClassId]);

  const selectedClass = useMemo(
    () => activeClasses.find((item) => String(item.id) === String(classId)) || null,
    [activeClasses, classId],
  );

  const classSessions = useMemo(
    () => (Array.isArray(selectedClass?.sessions) ? selectedClass.sessions : []),
    [selectedClass],
  );

  useEffect(() => {
    if (!selectedClass) {
      setSessionId("");
      return;
    }
    setSessionId((current) => {
      if (current && classSessions.some((s) => String(s.id) === String(current))) return current;
      if (initialSessionId && classSessions.some((s) => String(s.id) === String(initialSessionId))) {
        return String(initialSessionId);
      }
      return pickPreferredSessionId(classSessions);
    });
  }, [classSessions, initialSessionId, selectedClass]);

  const selectedSession = useMemo(
    () => classSessions.find((s) => String(s.id) === String(sessionId)) || null,
    [classSessions, sessionId],
  );

  const deadlinePresets = useMemo(
    () => buildDeadlinePresets(selectedSession),
    [selectedSession],
  );

  // Set default tomorrow 23:59 deadline once if unset
  useEffect(() => {
    if (!dueDate && deadlinePresets.length > 0) {
      const tomorrow = deadlinePresets.find((p) => p.id === "tomorrow") || deadlinePresets[0];
      if (tomorrow?.value) setDueDate(tomorrow.value);
    }
  }, [deadlinePresets, dueDate]);

  const resetForm = ({ keepClass = true } = {}) => {
    if (!keepClass) {
      setClassId(activeClasses.length === 1 ? String(activeClasses[0].id) : "");
    }
    setTitle("");
    setDescription("");
    setMaxScore(10);
    setRubric([]);
    setShowRubric(false);
    setSelectedFile(null);
    setAttachmentUrl("");
    setUploadProgress(null);
    const tomorrow = deadlinePresets.find((p) => p.id === "tomorrow") || deadlinePresets[0];
    setDueDate(tomorrow?.value || "");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const uploadAttachment = async (file) => {
    if (!file || uploadingFile || submitting || isDeletingFile) return;
    if (!classId) {
      toast.error("Vui lòng chọn lớp học trước khi tải tệp đính kèm.");
      return;
    }
    if (file.size > MAX_ASSIGNMENT_ATTACHMENT_BYTES) {
      setSelectedFile(file);
      setUploadProgress({
        status: "error",
        percent: 0,
        stage: "error",
        message: "Kích thước tệp vượt quá giới hạn",
        errorMessage: "Tệp đính kèm phải nhỏ hơn hoặc bằng 25MB.",
      });
      return;
    }

    const oldFileId = selectedFile?.id;
    if (oldFileId) {
      deleteClassFile(oldFileId).catch(() => {});
    }

    setSelectedFile(file);
    setUploadingFile(true);
    setUploadProgress({
      status: "uploading",
      percent: 5,
      stage: "init",
      message: "Đang khởi tạo tải lên...",
      loaded: 0,
      total: file.size,
    });

    try {
      const response = await uploadClassFile(classId, file, {
        sessionId: sessionId || undefined,
        folder: "assignments",
        onProgress: (p) => {
          setUploadProgress((curr) => ({
            ...curr,
            status: p.stage === "done" ? "success" : "uploading",
            percent: p.percent,
            stage: p.stage,
            message: p.message,
            loaded: p.loaded ?? curr?.loaded ?? 0,
            total: p.total ?? file.size,
          }));
        },
      });

      const uploadedFile = response?.data;
      const uploadedFileUrl = uploadedFile?.viewUrl || uploadedFile?.downloadUrl || uploadedFile?.fileUrl;
      if (!response?.success || !uploadedFile?.id || !uploadedFileUrl) {
        throw new Error(response?.message || "Tải lên tệp đính kèm thất bại");
      }

      setAttachmentUrl(uploadedFileUrl);
      setSelectedFile({
        id: uploadedFile.id,
        name: uploadedFile.name || uploadedFile.fileName || file.name,
        size: uploadedFile.sizeBytes || file.size,
      });
      setUploadProgress({
        status: "success",
        percent: 100,
        stage: "done",
        message: `Đã đính kèm "${file.name}"`,
        loaded: file.size,
        total: file.size,
      });
      toast.success("Đã đính kèm tệp bài tập!");
    } catch (error) {
      const errText = error?.message || "Không thể tải lên tệp đính kèm.";
      setUploadProgress({
        status: "error",
        percent: 0,
        stage: "error",
        message: "Lỗi tải tệp",
        errorMessage: errText,
        loaded: 0,
        total: file.size,
      });
      toast.error(errText);
    } finally {
      setUploadingFile(false);
    }
  };

  const handleDeleteAttachment = async () => {
    if (!selectedFile) return;
    if (selectedFile.id) {
      setIsDeletingFile(true);
      try {
        await deleteClassFile(selectedFile.id);
      } catch (err) {
        toast.error(err?.message || "Không thể xóa tệp khỏi hệ thống.");
        setIsDeletingFile(false);
        return;
      } finally {
        setIsDeletingFile(false);
      }
    }
    setSelectedFile(null);
    setAttachmentUrl("");
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const rubricTotal = rubric.reduce((sum, item) => sum + (Number(item.maxPoints) || 0), 0);
  const rubricMatches = rubric.length === 0 || Math.abs(rubricTotal - Number(maxScore || 0)) < 0.005;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!classId) {
      toast.error("Vui lòng chọn lớp học nhận BTVN.");
      return;
    }
    if (!title.trim()) {
      toast.error("Vui lòng nhập tiêu đề BTVN.");
      return;
    }
    const dueIso = vietnamDateTimeInputToIso(dueDate);
    if (!dueIso) {
      toast.error("Vui lòng chọn hạn nộp hợp lệ.");
      return;
    }
    if (rubric.length > 0) {
      const invalidCriterion = rubric.find((item) => !item.title.trim() || Number(item.maxPoints) <= 0);
      if (invalidCriterion) {
        toast.error("Mỗi tiêu chí trong rubric cần có tên và điểm lớn hơn 0.");
        return;
      }
      if (!rubricMatches) {
        toast.error(`Tổng điểm rubric (${rubricTotal}) phải bằng thang điểm (${maxScore}).`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const response = await createAssignment({
        classId: Number(classId),
        courseId: selectedClass?.courseId ? Number(selectedClass.courseId) : undefined,
        sessionId: sessionId ? Number(sessionId) : undefined,
        title: title.trim(),
        description: description.trim() || undefined,
        dueDate: dueIso,
        maxScore: Number(maxScore) || 10,
        rubric: rubric.length > 0
          ? rubric.map((item) => ({
              title: item.title.trim(),
              description: item.description?.trim() || "",
              maxPoints: Number(item.maxPoints),
            }))
          : undefined,
        assignmentType: type === "speaking" ? "hskk" : type,
        attachmentUrl: attachmentUrl || undefined,
      });
      const created = response?.data || {};
      setLastCreated({
        title: created.title || title.trim(),
        classTitle: selectedClass?.title || `Lớp #${classId}`,
      });
      toast.success(`Đã giao BTVN "${created.title || title.trim()}" thành công!`);
      resetForm({ keepClass: true });
      onCreated?.(created);
    } catch (error) {
      toast.error(error?.message || "Không thể giao BTVN.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {lastCreated && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/40">
          <div className="flex items-center gap-2.5 text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              Đã giao <b>{lastCreated.title}</b> cho <b>{lastCreated.classTitle}</b>. Học viên đã nhận thông báo ngay.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate("/lms/teacher/assignments/review")}
            className="shrink-0 self-start sm:self-auto rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
          >
            Xem ở Bài tập nộp →
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)] items-start">
        {/* CỘT TRÁI: THÔNG TIN CHÍNH & ĐÍNH KÈM */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">
                  Nội dung BTVN & Hình thức nộp
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Học viên nộp ảnh, PDF, Word hoặc ghi âm — giáo viên chấm tại mục Bài tập nộp.
                </p>
              </div>
              {onSwitchToHomeworkQuiz && (
                <button
                  type="button"
                  onClick={onSwitchToHomeworkQuiz}
                  className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 transition"
                >
                  <Sparkles className="h-3 w-3" /> Muốn BTVN chấm trắc nghiệm tự động?
                </button>
              )}
            </div>

            {/* Hình thức */}
            <div>
              <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Hình thức bài tập
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {ASSIGNMENT_TYPES.map((item) => {
                  const Icon = item.icon;
                  const active = type === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setType(item.id)}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? `${item.tone} ring-1 ring-current/20`
                          : "border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="text-xs font-black">{item.label}</span>
                      </div>
                      <p className="mt-1 text-[10px] opacity-80 leading-snug">{item.hint}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tiêu đề */}
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Tiêu đề BTVN <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={255}
                placeholder={
                  type === "speaking"
                    ? "Ví dụ: Luyện nói HSKK trung cấp — Giới thiệu kế hoạch học tập"
                    : type === "essay"
                    ? "Ví dụ: Viết đoạn văn 250 chữ chủ đề Du học Trung Quốc"
                    : "Ví dụ: BTVN Buổi 5 — Giải 10 bài tập Đạo hàm"
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {/* Hướng dẫn */}
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Hướng dẫn làm bài <span className="font-normal text-slate-400">(tùy chọn)</span>
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Yêu cầu cụ thể cho học viên: cách trình bày, số trang tối thiểu, hoặc lưu ý nộp bài..."
                className="w-full resize-none rounded-xl border border-slate-300 bg-white p-3 text-xs leading-relaxed text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </section>

          {/* Đính kèm file */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-black text-slate-900 dark:text-white">
                  Đính kèm đề bài / Tài liệu mẫu <span className="font-normal text-slate-400">(tùy chọn)</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Hỗ trợ PDF, Word, Excel, ảnh, MP3/Audio hoặc ZIP tối đa 25MB.
                </p>
              </div>
              {selectedFile && !uploadingFile && (
                <button
                  type="button"
                  onClick={handleDeleteAttachment}
                  disabled={isDeletingFile}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" /> {isDeletingFile ? "Đang xóa..." : "Xóa file"}
                </button>
              )}
            </div>

            <div
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                uploadAttachment(event.dataTransfer.files?.[0]);
              }}
              className="rounded-2xl border border-dashed border-sky-300 bg-sky-50/40 p-4 text-center transition hover:border-blue-500 dark:border-slate-700 dark:bg-slate-950/50"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.jpg,.jpeg,.png,.webp,.zip,.mp3,.m4a,.wav,.webm,.ogg"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) uploadAttachment(file);
                }}
                disabled={!classId || uploadingFile || submitting}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={!classId || uploadingFile || submitting}
                className="w-full space-y-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <UploadCloud className="mx-auto h-6 w-6 text-blue-600 dark:text-sky-400" />
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {!classId
                    ? "Chọn lớp học ở cột phải trước khi tải file"
                    : uploadingFile
                    ? "Đang tải tệp lên..."
                    : selectedFile
                    ? `Đã đính kèm: ${selectedFile.name}`
                    : "Nhấn chọn tệp hoặc kéo thả vào đây"}
                </p>
              </button>
            </div>

            {uploadProgress && (
              <FileUploadProgressBox
                file={selectedFile}
                progress={uploadProgress}
                isDeleting={isDeletingFile}
                onReplace={() => fileInputRef.current?.click()}
                onRemove={handleDeleteAttachment}
                onRetry={() => uploadAttachment(selectedFile)}
                onCancel={handleDeleteAttachment}
              />
            )}
          </section>
        </div>

        {/* CỘT PHẢI: LỚP HỌC, HẠN NỘP, THANG ĐIỂM & RUBRIC */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <h2 className="text-sm font-black text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
              Lớp nhận bài & Hạn nộp
            </h2>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Lớp học áp dụng <span className="text-rose-500">*</span>
              </label>
              <select
                value={classId}
                disabled={classesLoading}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSessionId("");
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">
                  {classesLoading
                    ? "Đang tải danh sách lớp..."
                    : activeClasses.length
                    ? "-- Chọn lớp học --"
                    : "Chưa có lớp đang hoạt động"}
                </option>
                {activeClasses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}{item.courseTitle ? ` · ${item.courseTitle}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Gắn theo buổi học <span className="font-normal text-slate-400">(tùy chọn)</span>
              </label>
              <select
                value={sessionId}
                disabled={!selectedClass}
                onChange={(e) => setSessionId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">Không gắn buổi cụ thể (chung toàn lớp)</option>
                {classSessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {formatClassSessionOption(session)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_110px] gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Hạn nộp bài <span className="text-rose-500">*</span>
                </label>
                <input
                  type="datetime-local"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Thang điểm
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxScore}
                  onChange={(e) => setMaxScore(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-center font-mono text-xs font-black text-blue-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-sky-300"
                />
              </div>
            </div>

            {deadlinePresets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-400 mr-0.5">Chọn nhanh:</span>
                {deadlinePresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setDueDate(preset.value)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                      dueDate === preset.value
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {/* Rubric Collapsible */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowRubric((prev) => !prev)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition"
              >
                <span>
                  Rubric chấm điểm{" "}
                  <span className="font-normal text-slate-400">
                    ({rubric.length > 0 ? `${rubric.length} tiêu chí` : "Tùy chọn"})
                  </span>
                </span>
                <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${showRubric ? "rotate-180" : ""}`} />
              </button>

              {showRubric && (
                <div className="border-t border-slate-200/80 dark:border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Tổng điểm tiêu chí cần khớp thang {maxScore}.</span>
                    <button
                      type="button"
                      onClick={() =>
                        setRubric((curr) => [
                          ...curr,
                          { id: `${Date.now()}-${curr.length}`, title: "", description: "", maxPoints: "" },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                    >
                      <Plus className="h-3 w-3" /> Tiêu chí
                    </button>
                  </div>

                  {rubric.map((criterion, index) => (
                    <div
                      key={criterion.id}
                      className="grid grid-cols-[minmax(0,1fr)_68px_auto] gap-1.5 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <input
                        value={criterion.title}
                        onChange={(e) =>
                          setRubric((curr) =>
                            curr.map((item, i) => (i === index ? { ...item, title: e.target.value } : item)),
                          )
                        }
                        placeholder={`Tiêu chí ${index + 1}`}
                        className="w-full bg-transparent text-xs font-bold outline-none dark:text-white"
                      />
                      <input
                        type="number"
                        min="0.25"
                        max="999"
                        step="0.25"
                        value={criterion.maxPoints}
                        onChange={(e) =>
                          setRubric((curr) =>
                            curr.map((item, i) => (i === index ? { ...item, maxPoints: e.target.value } : item)),
                          )
                        }
                        placeholder="Điểm"
                        className="rounded-lg border border-slate-200 bg-slate-50 px-1 text-center font-mono text-xs font-bold outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setRubric((curr) => curr.filter((_, i) => i !== index))}
                        className="px-1.5 text-xs font-bold text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        ✕
                      </button>
                    </div>
                  ))}

                  {rubric.length > 0 && (
                    <p className={`text-[11px] font-bold ${rubricMatches ? "text-emerald-600" : "text-amber-600"}`}>
                      Tổng: {rubricTotal}/{maxScore} điểm {rubricMatches ? "✓ Khớp" : "— chưa khớp thang điểm"}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Submit Actions */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={submitting || uploadingFile}
                onClick={() => resetForm({ keepClass: true })}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 transition"
              >
                Làm mới form
              </button>
              <button
                type="submit"
                disabled={submitting || uploadingFile}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white shadow-sm shadow-blue-600/25 hover:bg-blue-700 disabled:opacity-50 transition"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{uploadingFile ? "Đang tải tệp..." : submitting ? "Đang xuất bản..." : "Giao BTVN ngay"}</span>
              </button>
            </div>
          </section>
        </div>
      </form>
    </div>
  );
}
