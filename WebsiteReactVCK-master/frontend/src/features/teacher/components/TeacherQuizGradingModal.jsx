import { useCallback, useEffect, useState, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import {
  FiX,
  FiCheckCircle,
  FiFileText,
  FiClock,
  FiMaximize2,
  FiRotateCw,
  FiExternalLink,
  FiInfo,
  FiUploadCloud,
  FiTrash2,
  FiPaperclip,
  FiAlertCircle,
  FiEye,
  FiEyeOff,
  FiList,
  FiGrid,
} from "react-icons/fi";
import {
  fetchTeacherQuizAttempt,
  gradeTeacherQuizEssay,
  requestSubmissionUploadUrl,
  confirmSubmissionAsset,
} from "../../api/lmsClient";
import Loading from "../../../components/Loading.jsx";
import { attachmentsForQuestion, normalizeEssayResponse } from "../../assignments/utils/quizQuestionPresentation";
import RichMathText from "../../../components/common/RichMathText.jsx";
import {
  isSubmissionImageFile,
  isSubmissionPdfFile,
  SUBMISSION_IMAGE_PDF_ACCEPT,
  uploadSubmissionFileToR2,
} from "../../../utils/submissionUpload.js";

const QUESTION_QUICK_CHIPS = [
  { label: "Chính xác", text: "Lời giải rõ ràng, chính xác hoàn toàn." },
  { label: "Thiếu bước", text: "Đúng hướng nhưng còn thiếu bước biến đổi / điều kiện xác định." },
  { label: "Sai tính toán", text: "Phương pháp đúng nhưng nhầm lẫn ở bước tính toán cuối." },
  { label: "Trình bày", text: "Cần trình bày mạch lạc và kết luận đầy đủ hơn." },
  { label: "Chưa làm", text: "Chưa nộp bài giải cho câu hỏi này." },
];

const OVERALL_QUICK_CHIPS = [
  {
    label: "Xuất sắc",
    text: "Phần tự luận trình bày rất rõ ràng, tư duy chặt chẽ. Tiếp tục phát huy!",
  },
  {
    label: "Nắm chắc kiến thức",
    text: "Em nắm chắc kiến thức cơ bản, chỉ cần rà soát kỹ hơn các bước biến đổi cuối.",
  },
  {
    label: "Cần ôn tự luận",
    text: "Cần luyện tập thêm dạng bài tự luận và xem kỹ phần lời giải mẫu của giáo viên.",
  },
  {
    label: "Chú ý thời gian",
    text: "Chú ý phân bổ thời gian hợp lý hơn để hoàn thành đầy đủ tất cả các câu tự luận.",
  },
];

export default function TeacherQuizGradingModal({
  isOpen,
  onClose,
  quizId,
  student,
  essayMaxScore = 3,
  onGraded,
  onPrevious,
  onNext,
  positionLabel = "",
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [attemptDetail, setAttemptDetail] = useState(null);
  const [activeTab, setActiveTab] = useState("essay"); // "essay" | "mc"
  const [mcViewMode, setMcViewMode] = useState("omr"); // "omr" | "detailed"
  const [mcFilter, setMcFilter] = useState("all"); // "all" | "wrong"
  const [questionLang, setQuestionLang] = useState("zh"); // "zh" (mặc định) | "vi" | "bilingual"
  const [essayScore, setEssayScore] = useState(0);
  const [essayFeedback, setEssayFeedback] = useState("");
  const [gradesByQuestion, setGradesByQuestion] = useState({});
  const [lightboxImg, setLightboxImg] = useState(null);
  const [rotation, setRotation] = useState(0);
  const [uploadingForQuestionId, setUploadingForQuestionId] = useState(null);
  const [showLatexPreview, setShowLatexPreview] = useState({});
  const [showOverallLatexPreview, setShowOverallLatexPreview] = useState(false);
  const fileInputRefs = useRef({});

  useEffect(() => {
    if (!isOpen || !quizId || !student?.attemptId) return;

    let isMounted = true;
    setLoading(true);
    fetchTeacherQuizAttempt(quizId, student.attemptId)
      .then((res) => {
        if (!isMounted) return;
        if (res?.success && res?.data) {
          setAttemptDetail(res.data);
          const currentGrade = res.data.attempt?.essayGrade;
          if (currentGrade && typeof currentGrade.score === "number") {
            setEssayScore(currentGrade.score);
            setEssayFeedback(currentGrade.feedback || "");
            setGradesByQuestion(currentGrade.gradesByQuestion || {});
          } else {
            setEssayScore(0);
            setEssayFeedback("");
            setGradesByQuestion({});
          }
        } else {
          toast.error("Không thể tải chi tiết bài nộp của học viên");
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error("Error loading attempt detail:", err);
        toast.error("Lỗi khi tải bài nộp học viên");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, quizId, student?.attemptId]);

  const attempt = attemptDetail?.attempt;
  const essay = attempt?.essay;

  // Filter essay questions
  const essayQuestions = useMemo(() => (attemptDetail?.computed?.review || [])
    .map((item, index) => {
      const rawCn = (item.questionTextCn || "").trim();
      const rawVi = (item.questionTextVi || item.questionText || "").trim();
      const hasChinese = /[\u4e00-\u9fff]/.test(rawVi);
      const promptCn = rawCn || (hasChinese ? rawVi : "");
      const promptVi = (!hasChinese ? rawVi : "") || (rawVi !== promptCn ? rawVi : "");
      return {
        id: item.questionId,
        displayNumber: index + 1,
        prompt: item.questionText || item.prompt || "",
        promptCn: promptCn || null,
        promptVi: promptVi || null,
        imageUrl: item.imageUrl || null,
        explanation: item.explanation || "",
        explanationCn: item.explanationCn || "",
        points: Number(item.points) || 1,
        questionType: item.questionType,
      };
    })
    .filter((item) => item.questionType === "essay" || item.questionType === "translation"), [attemptDetail]);

  const getLocalizedPrompt = (group) => {
    const zh = group.promptCn || (group.prompt && /[\u4e00-\u9fff]/.test(group.prompt) ? group.prompt : "") || group.prompt;
    const vi = group.promptVi || (!(/[\u4e00-\u9fff]/.test(group.prompt || "")) ? group.prompt : "") || group.prompt;
    if (questionLang === "vi") return vi || zh;
    if (questionLang === "bilingual") {
      if (zh && vi && zh !== vi) return `${zh}\n\n*(${vi})*`;
      return zh || vi;
    }
    return zh || vi;
  };

  const getLocalizedMcQuestion = (item) => {
    const rawCn = (item.questionTextCn || "").trim();
    const rawVi = (item.questionTextVi || item.questionText || "").trim();
    const hasChinese = /[\u4e00-\u9fff]/.test(rawVi);
    const zh = rawCn || (hasChinese ? rawVi : "") || item.questionText;
    const vi = (!hasChinese ? rawVi : "") || (rawVi !== zh ? rawVi : "") || item.questionText;
    if (questionLang === "vi") return vi || zh;
    if (questionLang === "bilingual") {
      if (zh && vi && zh !== vi) return `${zh}\n\n*(${vi})*`;
      return zh || vi;
    }
    return zh || vi;
  };

  const getLocalizedOption = (opt) => {
    const zh = opt?.textCn || opt?.text || opt?.key || "";
    const vi = opt?.textVi || opt?.text || opt?.textCn || opt?.key || "";
    if (questionLang === "vi") return vi || zh;
    if (questionLang === "bilingual") {
      if (zh && vi && zh !== vi) return `${zh} (${vi})`;
      return zh || vi;
    }
    return zh || vi;
  };

  const getLocalizedExplanation = (item) => {
    const zh = item.explanationCn || item.explanation || "";
    const vi = item.explanation || item.explanationCn || "";
    if (questionLang === "vi") return vi || zh;
    if (questionLang === "bilingual") {
      if (zh && vi && zh !== vi) return `${zh}\n\n*(${vi})*`;
      return zh || vi;
    }
    return zh || vi;
  };

  useEffect(() => {
    if (!loading && attemptDetail && essayQuestions.length === 0) setActiveTab("mc");
  }, [attemptDetail, essayQuestions.length, loading]);

  const normalizedEssay = useMemo(() => normalizeEssayResponse(essay, essayQuestions), [essay, essayQuestions]);
  const attachments = normalizedEssay.attachments;
  const essayGroups = useMemo(() => essayQuestions.map((question) => {
    const qKey = String(question.id);
    const directAnswer = attempt?.answers?.[qKey];
    const directText = typeof directAnswer === "string"
      ? directAnswer
      : (typeof directAnswer?.text === "string" ? directAnswer.text : "");
    return {
      ...question,
      attachments: attachmentsForQuestion(attachments, question.id),
      text: normalizedEssay.textByQuestion?.[qKey] || directText || "",
      notes: normalizedEssay.notesByQuestion?.[qKey] || "",
    };
  }), [attachments, attempt?.answers, essayQuestions, normalizedEssay.notesByQuestion, normalizedEssay.textByQuestion]);

  const unassignedAttachments = useMemo(
    () => attachments.filter((attachment) => !attachment?.questionId),
    [attachments],
  );

  // Filter ONLY multiple choice questions
  const mcOnlyReview = useMemo(() => (attemptDetail?.computed?.review || []).filter(
    (item) => item.questionType !== "essay" && item.questionType !== "translation"
  ), [attemptDetail]);

  const mcScore = useMemo(() => {
    const raw = mcOnlyReview.reduce((sum, item) => sum + (item.earnedPoints || 0), 0);
    return Math.round(raw * 100) / 100;
  }, [mcOnlyReview]);

  const mcMaxScore = useMemo(() => {
    const raw = mcOnlyReview.reduce((sum, item) => sum + (Number(item.points) || 0), 0);
    return Math.round(raw * 100) / 100;
  }, [mcOnlyReview]);

  const mcCorrectCount = useMemo(() => mcOnlyReview.filter((r) => r.isCorrect).length, [mcOnlyReview]);
  const mcUnansweredCount = useMemo(() => mcOnlyReview.filter((r) => !r.studentAnswer || (Array.isArray(r.studentAnswer) && r.studentAnswer.length === 0)).length, [mcOnlyReview]);
  const mcIncorrectCount = mcOnlyReview.length - mcCorrectCount - mcUnansweredCount;
  const questionEssayMaxScore = useMemo(
    () => essayQuestions.reduce((sum, question) => sum + (Number(question.points) || 0), 0),
    [essayQuestions],
  );
  const effectiveEssayMaxScore = questionEssayMaxScore > 0
    ? Math.round(questionEssayMaxScore * 100) / 100
    : Number(essayMaxScore || 0);

  // Answer keys (A, B, C, D)
  const answerKeys = useMemo(() => {
    const keys = new Set();
    mcOnlyReview.forEach((item) => {
      if (Array.isArray(item.options)) {
        item.options.forEach((opt) => {
          if (opt?.key) keys.add(String(opt.key).toUpperCase());
        });
      }
    });
    return keys.size ? [...keys].sort() : ["A", "B", "C", "D"];
  }, [mcOnlyReview]);

  const totalPossibleScore = attemptDetail?.computed?.maxScore || student?.maxScore || (mcMaxScore + effectiveEssayMaxScore);
  const projectedTotalScore = Math.min(totalPossibleScore, Math.round((mcScore + Number(essayScore || 0)) * 100) / 100);

  // Handle per-question score update
  const handleQuestionScoreChange = (qId, val, maxQScore) => {
    const num = Number(val);
    const safeScore = Math.max(0, Math.min(Number(maxQScore || 10), isNaN(num) ? 0 : num));
    setGradesByQuestion((prev) => {
      const next = {
        ...prev,
        [String(qId)]: {
          ...(prev[String(qId)] || {}),
          score: safeScore,
        },
      };
      // Auto sum
      const sum = Object.values(next).reduce((acc, item) => acc + (Number(item?.score) || 0), 0);
      setEssayScore(Math.round(sum * 100) / 100);
      return next;
    });
  };

  // Handle per-question feedback update
  const handleQuestionFeedbackChange = (qId, feedback) => {
    setGradesByQuestion((prev) => ({
      ...prev,
      [String(qId)]: {
        ...(prev[String(qId)] || {}),
        feedback,
      },
    }));
  };

  // Handle teacher file upload for a specific question
  const handleTeacherFileUpload = async (qId, files) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const isImage = isSubmissionImageFile(file);
    const isPdf = isSubmissionPdfFile(file);
    if (!isImage && !isPdf) {
      toast.error("Vui lòng chọn file hình ảnh (JPG, PNG, WEBP, HEIC) hoặc file PDF bài chữa.");
      return;
    }
    setUploadingForQuestionId(qId);
    const toastId = toast.loading(`Đang tải tệp bài chữa "${file.name}"...`);
    try {
      const uploaded = await uploadSubmissionFileToR2(file, {
        assetKind: "file",
        requestUploadUrl: requestSubmissionUploadUrl,
        confirmAsset: confirmSubmissionAsset,
      });
      const fileItem = {
        assetId: uploaded.assetId,
        id: `asset-${uploaded.assetId}`,
        name: uploaded.filename,
        size: uploaded.sizeBytes,
        mimeType: uploaded.mimeType,
        isPdf: uploaded.isPdf,
        url: uploaded.url,
        uploadedAt: new Date().toISOString(),
      };

      setGradesByQuestion((prev) => {
        const cur = prev[String(qId)] || {};
        const atts = Array.isArray(cur.attachments) ? cur.attachments : [];
        return {
          ...prev,
          [String(qId)]: {
            ...cur,
            attachments: [...atts, fileItem],
          },
        };
      });
      toast.success(`Đã tải lên tệp bài chữa "${uploaded.filename}"!`, { id: toastId });
    } catch (err) {
      console.error("Upload error:", err);
      toast.error(err?.message || "Lỗi khi tải tệp", { id: toastId });
    } finally {
      setUploadingForQuestionId(null);
    }
  };

  // Remove teacher attachment
  const handleRemoveTeacherAttachment = (qId, attId) => {
    setGradesByQuestion((prev) => {
      const cur = prev[String(qId)] || {};
      const atts = Array.isArray(cur.attachments) ? cur.attachments : [];
      return {
        ...prev,
        [String(qId)]: {
          ...cur,
          attachments: atts.filter((a) => a.id !== attId && a.assetId !== attId),
        },
      };
    });
    toast.success("Đã gỡ tệp đính kèm bài chữa");
  };

  const handleFillAllEssayScores = useCallback((mode) => {
    if (!essayGroups.length) return;
    setGradesByQuestion((prev) => {
      const next = { ...prev };
      let total = 0;
      for (const group of essayGroups) {
        const qId = String(group.id);
        const pts = mode === "full" ? Number(group.points) || 0 : 0;
        next[qId] = { ...(prev[qId] || {}), score: pts };
        total += pts;
      }
      setEssayScore(Math.round(total * 100) / 100);
      return next;
    });
    toast.success(mode === "full" ? "Đã điền điểm tối đa cho tất cả câu tự luận" : "Đã đặt điểm các câu tự luận về 0");
  }, [essayGroups]);

  const saveGrade = useCallback(async ({ moveNext = false } = {}) => {
    if (saving || !student?.attemptId) return;
    const numericScore = Number(essayScore);
    if (isNaN(numericScore) || numericScore < 0) {
      toast.error("Điểm tự luận phải là số lớn hơn hoặc bằng 0!");
      return;
    }
    if (numericScore > effectiveEssayMaxScore) {
      toast.error(`Điểm tự luận không được vượt quá ${effectiveEssayMaxScore} điểm!`);
      return;
    }

    setSaving(true);
    try {
      const res = await gradeTeacherQuizEssay(quizId, student.attemptId, {
        essayScore: numericScore,
        essayFeedback: essayFeedback.trim(),
        gradesByQuestion,
      });
      if (res?.success) {
        toast.success(`Đã lưu điểm tự luận (${numericScore}đ) cho học viên ${student.fullName || student.username}! 🌟`);
        if (onGraded) {
          onGraded({
            ...student,
            score: res.data.score,
            essayGrade: res.data.essayGrade,
          });
        }
        if (moveNext && onNext) onNext();
        else onClose();
      } else {
        throw new Error(res?.message || "Không thể lưu điểm");
      }
    } catch (err) {
      toast.error(err?.message || "Lỗi khi lưu điểm tự luận");
    } finally {
      setSaving(false);
    }
  }, [saving, student, essayScore, effectiveEssayMaxScore, quizId, essayFeedback, gradesByQuestion, onGraded, onNext, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        saveGrade({ moveNext: Boolean(onNext) });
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
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, saveGrade, onNext, onPrevious, saving, lightboxImg, onClose]);

  const handleSave = (event) => {
    event.preventDefault();
    saveGrade();
  };

  if (!isOpen) return null;

  const modalContent = (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
      <div className="relative flex flex-col w-full max-w-6xl h-[93vh] max-h-[920px] rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        {/* HEADER: Clean 2-tier bar (Identity + Controls) — zero overflow/clipping */}
        <header className="shrink-0 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {/* Row 1: Student identity, attempt/position pills, Prev/Next, Close */}
          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-3.5 pb-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-sky-400">
                <FiFileText className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    {student?.fullName || student?.username || "Chấm bài học viên"}
                  </h2>
                  {student?.username && student?.fullName && student.username.trim().toLowerCase() !== student.fullName.trim().toLowerCase() && (
                    <span className="hidden sm:inline text-xs text-slate-400 truncate">@{student.username}</span>
                  )}
                  <span className="whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    Lượt {student?.attemptNumber || 1}
                  </span>
                  {positionLabel && (
                    <span className="whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      Bài {positionLabel}
                    </span>
                  )}
                  {student?.submittedAt && (
                    <span className="hidden md:inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-400">
                      <FiClock className="h-3 w-3" />
                      {new Date(student.submittedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700/80 dark:bg-slate-800/70">
                <button
                  type="button"
                  onClick={onPrevious}
                  disabled={!onPrevious || saving}
                  className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white transition"
                  title="Bài trước (Alt + ←)"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!onNext || saving}
                  className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white transition"
                  title="Bài tiếp theo (Alt + →)"
                >
                  →
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
                title="Đóng (Esc)"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Row 2: Clean Tabs + Language Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 pb-3">
            {/* Primary Tab Switcher */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setActiveTab("essay")}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "essay"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <span>Tự luận</span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {essayQuestions.length} câu{attachments.length > 0 ? ` · ${attachments.length} ảnh` : ""}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("mc")}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "mc"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <span>Trắc nghiệm</span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {mcOnlyReview.length} câu · {mcScore}đ
                </span>
              </button>
            </div>

            {/* Right controls: Language switcher */}
            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
              {[
                { key: "zh", label: "Trung", title: "Tiếng Trung (mặc định)" },
                { key: "vi", label: "Việt", title: "Tiếng Việt" },
                { key: "bilingual", label: "Song ngữ", title: "Song ngữ Trung - Việt" },
              ].map((lang) => (
                <button
                  key={lang.key}
                  type="button"
                  onClick={() => setQuestionLang(lang.key)}
                  title={lang.title}
                  className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    questionLang === lang.key
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* BODY */}
        <div className="flex-1 min-h-0 overflow-hidden">
          {loading ? (
            <div className="flex h-full items-center justify-center py-20">
              <Loading loading text="Đang tải dữ liệu bài làm của học viên..." fullScreen={false} />
            </div>
          ) : activeTab === "essay" ? (
            /* TAB 1: CLEAN ESSAY GRADING WORKSPACE */
            <div className="grid grid-cols-1 lg:grid-cols-12 h-full divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {/* Left Column: Essay Questions & Student Photos (7 cols) */}
              <div className="lg:col-span-7 h-full overflow-y-auto bg-slate-50/50 dark:bg-slate-950/40 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Bài làm tự luận ({essayGroups.length} câu · {attachments.length} ảnh)
                    </span>
                    <span className="hidden sm:inline text-slate-400">· Bấm ảnh để phóng to</span>
                  </div>
                  {essayGroups.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleFillAllEssayScores("full")}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                      >
                        Tối đa tất cả ({effectiveEssayMaxScore}đ)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFillAllEssayScores("zero")}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        Đặt 0đ
                      </button>
                    </div>
                  )}
                </div>

                {/* Render questions list */}
                {essayGroups.length === 0 && unassignedAttachments.length === 0 && !normalizedEssay.generalNotes ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
                    <FiInfo className="mx-auto h-7 w-7 mb-2 text-amber-500" />
                    <p className="font-semibold text-sm text-slate-800 dark:text-slate-200">Học viên chưa tải lên ảnh bài làm tự luận</p>
                    <p className="text-xs mt-1 text-slate-500 dark:text-slate-400">
                      Bạn vẫn có thể nhập điểm và nhận xét ở khung bên phải.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Groups by question — single clean flat surface per question */}
                    {essayGroups.map((group) => {
                      const qId = String(group.id);
                      const qGrade = gradesByQuestion[qId] || {};
                      const currentQScore = qGrade.score !== undefined ? qGrade.score : "";
                      const currentQFeedback = qGrade.feedback || "";
                      const currentTeacherAttachments = Array.isArray(qGrade.attachments) ? qGrade.attachments : [];
                      const isPreviewingLatex = Boolean(showLatexPreview[qId]);
                      const quickPoints = [0, Number((group.points / 2).toFixed(2)), group.points].filter((v, i, a) => a.indexOf(v) === i);

                      return (
                        <section
                          key={qId}
                          className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden"
                        >
                          {/* Card Header: Question label + inline Score Input & Quick Points */}
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                            <div className="flex items-center gap-2">
                              <span className="rounded-lg bg-slate-900 px-2.5 py-0.5 text-xs font-bold text-white dark:bg-blue-600">
                                Câu {group.displayNumber}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {group.points}đ
                              </span>
                              {group.attachments.length > 0 && (
                                <span className="text-xs text-slate-400">
                                  · {group.attachments.length} ảnh
                                </span>
                              )}
                            </div>

                            {/* Inline Score Controls right in the header */}
                            <div className="flex items-center gap-1.5">
                              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                                {quickPoints.map((pt) => {
                                  const isActive = currentQScore !== "" && Number(currentQScore) === pt;
                                  return (
                                    <button
                                      key={pt}
                                      type="button"
                                      onClick={() => handleQuestionScoreChange(qId, pt, group.points)}
                                      className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                                        isActive
                                          ? "bg-blue-600 text-white"
                                          : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                                      }`}
                                    >
                                      {pt}
                                    </button>
                                  );
                                })}
                              </div>
                              <input
                                type="number"
                                min="0"
                                max={group.points}
                                step="0.25"
                                value={currentQScore}
                                onChange={(e) => handleQuestionScoreChange(qId, e.target.value, group.points)}
                                placeholder="0.0"
                                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-mono text-xs font-bold text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                              />
                              <span className="text-xs font-medium text-slate-400">/ {group.points}đ</span>
                            </div>
                          </div>

                          {/* Card Body */}
                          <div className="p-4 space-y-3.5">
                            {/* Prompt */}
                            {(group.prompt || group.promptCn) && (
                              <div className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                                <RichMathText value={getLocalizedPrompt(group)} />
                              </div>
                            )}

                            {/* Question diagram if present */}
                            {group.imageUrl && (
                              <div className="max-w-sm rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700">
                                <img
                                  src={group.imageUrl}
                                  alt={`Hình minh họa Câu ${group.displayNumber}`}
                                  className="max-h-52 mx-auto object-contain"
                                  loading="lazy"
                                />
                              </div>
                            )}

                            {/* Reference solution collapsible */}
                            {(group.explanation || group.explanationCn) && (
                              <details className="rounded-xl border border-sky-200/70 bg-sky-50/50 px-3 py-2 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/25 dark:text-sky-200">
                                <summary className="cursor-pointer font-semibold select-none">
                                  Xem hướng dẫn chấm / đáp án mẫu
                                </summary>
                                <div className="mt-2 border-t border-sky-200/60 pt-2 leading-relaxed dark:border-sky-900/40">
                                  <RichMathText value={getLocalizedExplanation(group)} />
                                </div>
                              </details>
                            )}

                            {/* Student typed essay text */}
                            {group.text && (
                              <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 px-3.5 py-2.5 text-xs text-slate-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-slate-100">
                                <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 mb-1">
                                  Bài tự luận học viên đã nhập
                                </span>
                                <p className="whitespace-pre-wrap leading-6">{group.text}</p>
                              </div>
                            )}

                            {/* Student Photos / PDFs */}
                            {group.attachments.length > 0 ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {group.attachments.map((att, idx) => {
                                  const isPdf = Boolean(att.isPdf) || String(att.mimeType || "").toLowerCase() === "application/pdf" || /\.pdf$/i.test(String(att.name || ""));
                                  return (
                                  <div
                                    key={att.id || idx}
                                    className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                                  >
                                    {isPdf ? (
                                      <a
                                        href={att.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="flex h-44 w-full flex-col items-center justify-center gap-2 bg-slate-100/80 px-4 text-center hover:bg-slate-200/70 dark:bg-slate-900 dark:hover:bg-slate-800 transition"
                                      >
                                        <FiFileText className="h-9 w-9 text-rose-500" />
                                        <span className="max-w-full truncate text-xs font-bold text-slate-700 dark:text-slate-200">
                                          {att.name || `Tệp PDF ${idx + 1}`}
                                        </span>
                                        <span className="text-[11px] font-semibold text-blue-600 dark:text-sky-400">
                                          Mở file PDF trong tab mới ↗
                                        </span>
                                      </a>
                                    ) : (
                                      <button
                                        type="button"
                                        className="relative flex h-48 w-full cursor-zoom-in items-center justify-center overflow-hidden bg-slate-950/5 dark:bg-slate-950"
                                        onClick={() => { setLightboxImg(att.url); setRotation(0); }}
                                      >
                                        <img
                                          src={att.url}
                                          alt={att.name || `Trang ${idx + 1}`}
                                          className="h-full w-full object-contain transition duration-200 group-hover:scale-[1.03]"
                                          loading="lazy"
                                        />
                                        <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition group-hover:opacity-100">
                                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-900 shadow-sm dark:bg-slate-900/95 dark:text-white">
                                            <FiMaximize2 className="h-3.5 w-3.5" /> Phóng to
                                          </span>
                                        </span>
                                      </button>
                                    )}
                                    <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
                                      <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                                        {isPdf ? (att.name || `PDF ${idx + 1}`) : `Trang ${idx + 1}`}{att.size ? ` · ${Math.round(att.size / 1024)} KB` : ""}
                                      </span>
                                      <a
                                        href={att.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                        title="Mở tab mới"
                                      >
                                        <FiExternalLink className="h-3.5 w-3.5" />
                                      </a>
                                    </div>
                                  </div>
                                  );
                                })}
                              </div>
                            ) : !group.text ? (
                              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-2.5 text-center text-xs text-slate-400 dark:border-slate-800">
                                Học viên chưa nhập chữ hoặc đính kèm tệp cho câu này.
                              </p>
                            ) : null}

                            {/* Student note (avoid duplicating if same as text) */}
                            {group.notes && group.notes !== group.text && (
                              <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                                <span className="font-semibold text-slate-500 dark:text-slate-400">Ghi chú HS: </span>
                                <span className="whitespace-pre-wrap">{group.notes}</span>
                              </div>
                            )}

                            {/* Clean Feedback + Actions Area (no nested box) */}
                            <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                              <textarea
                                rows={2}
                                value={currentQFeedback}
                                onChange={(e) => handleQuestionFeedbackChange(qId, e.target.value)}
                                placeholder={`Nhận xét Câu ${group.displayNumber} (hỗ trợ LaTeX $...$)...`}
                                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700/80 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 transition"
                              />

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                {/* Subtle quick chips */}
                                <div className="flex flex-wrap items-center gap-1">
                                  {QUESTION_QUICK_CHIPS.map((chip) => (
                                    <button
                                      key={chip.label}
                                      type="button"
                                      onClick={() =>
                                        handleQuestionFeedbackChange(
                                          qId,
                                          currentQFeedback.trim() ? `${currentQFeedback.trim()} ${chip.text}` : chip.text
                                        )
                                      }
                                      className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-sky-500/40 dark:hover:bg-sky-500/10 dark:hover:text-sky-300"
                                    >
                                      {chip.label}
                                    </button>
                                  ))}
                                </div>

                                {/* Compact inline tools: LaTeX preview + Upload correction */}
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setShowLatexPreview((prev) => ({ ...prev, [qId]: !prev[qId] }))}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
                                  >
                                    {isPreviewingLatex ? <><FiEyeOff className="h-3 w-3" /> Ẩn LaTeX</> : <><FiEye className="h-3 w-3" /> LaTeX</>}
                                  </button>

                                  <label
                                    className={`inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300 transition ${
                                      uploadingForQuestionId === qId ? "pointer-events-none opacity-50" : "cursor-pointer"
                                    }`}
                                  >
                                    <FiUploadCloud className="h-3.5 w-3.5" />
                                    <span>{uploadingForQuestionId === qId ? "Đang tải..." : "Ảnh chữa bài"}</span>
                                    <input
                                      type="file"
                                      ref={(el) => { fileInputRefs.current[qId] = el; }}
                                      accept={SUBMISSION_IMAGE_PDF_ACCEPT}
                                      className="sr-only"
                                      disabled={uploadingForQuestionId === qId}
                                      onChange={(e) => {
                                        if (e.target.files?.length) handleTeacherFileUpload(qId, e.target.files);
                                        e.target.value = "";
                                      }}
                                    />
                                  </label>
                                </div>
                              </div>

                              {/* Live KaTeX Preview (only when toggled on) */}
                              {isPreviewingLatex && (
                                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 leading-relaxed">
                                  {currentQFeedback ? (
                                    <RichMathText value={currentQFeedback} />
                                  ) : (
                                    <span className="italic text-slate-400">Chưa có nội dung để xem trước.</span>
                                  )}
                                </div>
                              )}

                              {/* Attached teacher files (only shown when present) */}
                              {currentTeacherAttachments.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                  {currentTeacherAttachments.map((att, idx) => (
                                    <div
                                      key={att.id || idx}
                                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800/60"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => { setLightboxImg(att.url); setRotation(0); }}
                                        className="flex items-center gap-2 min-w-0 text-left hover:text-blue-600 dark:hover:text-sky-300"
                                        title="Bấm để xem"
                                      >
                                        <FiPaperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                        <span className="truncate font-medium text-slate-700 dark:text-slate-200 text-[11px]">
                                          {att.name || "File bài chữa"}
                                        </span>
                                      </button>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <a
                                          href={att.url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                          title="Mở tab mới"
                                        >
                                          <FiExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveTeacherAttachment(qId, att.id || att.assetId)}
                                          className="p-1 text-slate-400 hover:text-rose-500"
                                          title="Gỡ file"
                                        >
                                          <FiTrash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </section>
                      );
                    })}

                    {/* Unassigned / Legacy attachments if any */}
                    {unassignedAttachments.length > 0 && (
                      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            Ảnh bài làm chung ({unassignedAttachments.length})
                          </h4>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {unassignedAttachments.map((att, idx) => (
                            <div
                              key={att.id || idx}
                              className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                            >
                              <button
                                type="button"
                                className="relative flex h-44 w-full cursor-zoom-in items-center justify-center overflow-hidden"
                                onClick={() => { setLightboxImg(att.url); setRotation(0); }}
                              >
                                <img
                                  src={att.url}
                                  alt={att.name || `Ảnh ${idx + 1}`}
                                  className="h-full w-full object-contain"
                                  loading="lazy"
                                />
                              </button>
                              <div className="flex items-center justify-between border-t border-slate-200 bg-white px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
                                <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                                  {att.name || `Ảnh bài giải ${idx + 1}`}
                                </span>
                                <a href={att.url} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                                  <FiExternalLink className="h-3.5 w-3.5" />
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </div>

              {/* Right Column: Clean Summary, Overall Feedback & Save Bar (5 cols) */}
              <div className="lg:col-span-5 h-full flex flex-col bg-white dark:bg-slate-900 overflow-hidden">
                <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col">
                  <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                    {/* Compact 3-column Score Summary */}
                    <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
                      <div className="p-3 text-center">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Trắc nghiệm</span>
                        <span className="mt-0.5 block font-mono text-base font-bold text-slate-900 dark:text-white">
                          {mcScore}đ
                        </span>
                      </div>
                      <div className="p-3 text-center">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Tự luận</span>
                        <span className="mt-0.5 block font-mono text-base font-bold text-blue-600 dark:text-sky-400">
                          +{Number(essayScore || 0)}đ
                        </span>
                      </div>
                      <div className="p-3 text-center">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Tổng điểm</span>
                        <span className="mt-0.5 block font-mono text-base font-black text-emerald-600 dark:text-emerald-400">
                          {projectedTotalScore}/{totalPossibleScore}
                        </span>
                      </div>
                    </div>

                    {/* Overall Essay Score Input */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Tổng điểm tự luận <span className="text-rose-500">*</span>
                        </label>
                        <span className="text-[11px] text-slate-400">Tự cộng từ từng câu</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          max={effectiveEssayMaxScore}
                          step="0.25"
                          value={essayScore}
                          onChange={(e) => setEssayScore(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white transition"
                          placeholder="0.0"
                          required
                        />
                        <span className="shrink-0 text-xs font-semibold text-slate-400">
                          / {effectiveEssayMaxScore}đ
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {[0, 1, 1.5, 2, 2.5, effectiveEssayMaxScore]
                          .filter((s, i, a) => s <= effectiveEssayMaxScore && a.indexOf(s) === i)
                          .map((pt) => {
                            const isActive = Number(essayScore) === pt;
                            return (
                              <button
                                key={pt}
                                type="button"
                                onClick={() => setEssayScore(pt)}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                  isActive
                                    ? "border-blue-600 bg-blue-600 text-white"
                                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-sky-500/40"
                                }`}
                              >
                                {pt}đ
                              </button>
                            );
                          })}
                      </div>
                    </div>

                    {/* Overall Feedback */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Nhận xét chung
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowOverallLatexPreview((prev) => !prev)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400"
                        >
                          {showOverallLatexPreview ? <><FiEyeOff className="h-3 w-3" /> Ẩn LaTeX</> : <><FiEye className="h-3 w-3" /> Xem LaTeX</>}
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={essayFeedback}
                        onChange={(e) => setEssayFeedback(e.target.value)}
                        placeholder="Nhập nhận xét tổng quát cho học viên (hỗ trợ LaTeX $...$)..."
                        className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 transition"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {OVERALL_QUICK_CHIPS.map((chip) => (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() =>
                              setEssayFeedback((prev) =>
                                prev.trim() ? `${prev.trim()}\n${chip.text}` : chip.text
                              )
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-sky-500/40 dark:hover:bg-sky-500/10 dark:hover:text-sky-300"
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>

                      {showOverallLatexPreview && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 leading-relaxed">
                          {essayFeedback ? (
                            <RichMathText value={essayFeedback} />
                          ) : (
                            <span className="italic text-slate-400">Chưa có nội dung để xem trước.</span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Previously graded indicator */}
                    {attempt?.essayGrade && (
                      <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                        <FiCheckCircle className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          Đã chấm <strong>{attempt.essayGrade.score}đ</strong> bởi {attempt.essayGrade.graderName || "GV"}
                          {attempt.essayGrade.gradedAt ? ` · ${new Date(attempt.essayGrade.gradedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}` : ""}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Sticky Footer Action Bar */}
                  <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/95 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <FiCheckCircle className="h-4 w-4" />
                        {saving ? "Đang lưu..." : "Lưu & đóng"}
                      </button>
                      <button
                        type="button"
                        disabled={saving || !onNext}
                        onClick={() => saveGrade({ moveNext: true })}
                        title="Phím tắt: Ctrl + Enter"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <span>Lưu & bài tiếp →</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400 text-center">
                      <span className="font-mono">Ctrl+Enter</span> lưu & tiếp · <span className="font-mono">Alt+←/→</span> chuyển bài
                    </p>
                  </div>
                </form>
              </div>
            </div>
          ) : (
            /* TAB 2: CLEAN MULTIPLE CHOICE REVIEW (OMR + DETAILED) */
            <div className="h-full flex flex-col overflow-hidden bg-slate-50/40 dark:bg-slate-950/30">
              {/* Compact Sub-header */}
              <div className="shrink-0 border-b border-slate-200 bg-white px-4 sm:px-6 py-3 dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-mono font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    {mcScore} / {mcMaxScore}đ
                  </span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">{mcCorrectCount} đúng</span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-semibold text-rose-600 dark:text-rose-400">{mcIncorrectCount} sai</span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-medium text-slate-500 dark:text-slate-400">{mcUnansweredCount} bỏ trống</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Filter: All vs Incorrect/Unanswered */}
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setMcFilter("all")}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        mcFilter === "all"
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                      }`}
                    >
                      Tất cả ({mcOnlyReview.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMcFilter("wrong")}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        mcFilter === "wrong"
                          ? "bg-white text-rose-600 shadow-xs dark:bg-slate-700 dark:text-rose-300"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                      }`}
                    >
                      Câu sai/trống ({mcIncorrectCount + mcUnansweredCount})
                    </button>
                  </div>

                  {/* View mode: OMR vs Detailed */}
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setMcViewMode("omr")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        mcViewMode === "omr"
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                      }`}
                    >
                      <FiGrid className="h-3.5 w-3.5" /> Phiếu OMR
                    </button>
                    <button
                      type="button"
                      onClick={() => setMcViewMode("detailed")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        mcViewMode === "detailed"
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                      }`}
                    >
                      <FiList className="h-3.5 w-3.5" /> Chi tiết
                    </button>
                  </div>
                </div>
              </div>

              {/* MC Body Content */}
              <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
                {(() => {
                  const visibleMc = mcFilter === "wrong"
                    ? mcOnlyReview.filter((item) => !item.isCorrect)
                    : mcOnlyReview;

                  if (mcOnlyReview.length === 0) {
                    return (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                        Đề thi này không có câu hỏi trắc nghiệm.
                      </div>
                    );
                  }

                  if (visibleMc.length === 0) {
                    return (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-8 text-center text-xs font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                        Học viên làm đúng toàn bộ {mcOnlyReview.length} câu trắc nghiệm!
                      </div>
                    );
                  }

                  if (mcViewMode === "omr") {
                    return (
                      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto dark:border-slate-800 dark:bg-slate-900">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold text-[11px] dark:bg-slate-800/60 dark:border-slate-800 dark:text-slate-400">
                            <tr>
                              <th className="py-2.5 px-3 w-20">Câu</th>
                              {answerKeys.map((k) => (
                                <th key={k} className="py-2.5 px-2 text-center w-11">{k}</th>
                              ))}
                              <th className="py-2.5 px-3 text-center w-24">HS chọn</th>
                              <th className="py-2.5 px-3 text-center w-24">Đáp án</th>
                              <th className="py-2.5 px-3 text-center w-20">Điểm</th>
                              <th className="py-2.5 px-3 text-center w-24">Kết quả</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {visibleMc.map((item, idx) => {
                              const studentAns = item.studentAnswer;
                              const studentKeys = Array.isArray(studentAns) ? studentAns.map(String) : (studentAns ? [String(studentAns)] : []);
                              const correctAns = item.correctAnswer;
                              const correctKeys = Array.isArray(correctAns) ? correctAns.map(String) : (correctAns ? [String(correctAns)] : []);
                              const isCorrect = item.isCorrect;
                              const isUnanswered = studentKeys.length === 0;

                              return (
                                <tr
                                  key={item.questionId || idx}
                                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                                >
                                  <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-200">
                                    Câu {item.position || (idx + 1)}
                                  </td>
                                  {answerKeys.map((key) => {
                                    const isSelected = studentKeys.includes(key);
                                    const isTheCorrectKey = correctKeys.includes(key);
                                    let bubbleClass = "border border-slate-200 text-slate-400 dark:border-slate-700 dark:text-slate-500";
                                    if (isSelected && isCorrect) {
                                      bubbleClass = "bg-emerald-600 text-white font-bold";
                                    } else if (isSelected && !isCorrect) {
                                      bubbleClass = "bg-rose-600 text-white font-bold";
                                    } else if (isTheCorrectKey && (!isSelected || !isCorrect)) {
                                      bubbleClass = "border-2 border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold";
                                    }
                                    return (
                                      <td key={key} className="py-2 px-2 text-center">
                                        <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${bubbleClass}`}>
                                          {key}
                                        </span>
                                      </td>
                                    );
                                  })}
                                  <td className="py-2 px-3 text-center font-mono font-bold">
                                    <span className={isCorrect ? "text-emerald-600 dark:text-emerald-400" : isUnanswered ? "text-slate-400" : "text-rose-600 dark:text-rose-400"}>
                                      {isUnanswered ? "—" : studentKeys.join(", ")}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-center font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                    {correctKeys.join(", ") || "—"}
                                  </td>
                                  <td className="py-2 px-3 text-center font-mono text-slate-600 dark:text-slate-300">
                                    {item.earnedPoints}/{item.points}
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    {isCorrect ? (
                                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                                        Đúng
                                      </span>
                                    ) : isUnanswered ? (
                                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                        Trống
                                      </span>
                                    ) : (
                                      <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                                        Sai
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-3">
                      {visibleMc.map((item, index) => {
                        const studentAns = item.studentAnswer;
                        const isCorrect = item.isCorrect;
                        const options = Array.isArray(item.options) ? item.options : [];

                        return (
                          <article
                            key={item.questionId || index}
                            className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-bold ${
                                    isCorrect
                                      ? "bg-emerald-600 text-white"
                                      : studentAns
                                      ? "bg-rose-600 text-white"
                                      : "bg-slate-400 text-white"
                                  }`}
                                >
                                  {item.position || (index + 1)}
                                </span>
                                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                  Câu {item.position || (index + 1)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 text-xs">
                                <span className="text-slate-500 dark:text-slate-400">
                                  Chọn:{" "}
                                  <strong className={isCorrect ? "font-mono text-emerald-600 dark:text-emerald-400" : studentAns ? "font-mono text-rose-600 dark:text-rose-400" : "text-slate-400"}>
                                    {Array.isArray(studentAns) ? studentAns.join(", ") : studentAns || "Trống"}
                                  </strong>
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">
                                  Đáp án:{" "}
                                  <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                                    {Array.isArray(item.correctAnswer) ? item.correctAnswer.join(", ") : item.correctAnswer}
                                  </strong>
                                </span>
                                <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                                  {item.earnedPoints}/{item.points}đ
                                </span>
                              </div>
                            </div>

                            {(item.questionText || item.questionTextCn) && (
                              <div className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                                <RichMathText value={getLocalizedMcQuestion(item)} />
                              </div>
                            )}

                            {item.imageUrl && (
                              <div className="max-w-sm rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700">
                                <img
                                  src={item.imageUrl}
                                  alt={`Hình minh họa Câu ${item.position || (index + 1)}`}
                                  className="max-h-52 mx-auto object-contain"
                                  loading="lazy"
                                />
                              </div>
                            )}

                            {options.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {options.map((opt) => {
                                  const isSelected = Array.isArray(studentAns) ? studentAns.includes(opt.key) : studentAns === opt.key;
                                  const isCorrectOpt = Array.isArray(item.correctAnswer) ? item.correctAnswer.includes(opt.key) : item.correctAnswer === opt.key;

                                  let optCardClass = "border-slate-200 bg-slate-50/60 text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300";
                                  if (isSelected && isCorrectOpt) {
                                    optCardClass = "border-emerald-500 bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200";
                                  } else if (isSelected && !isCorrectOpt) {
                                    optCardClass = "border-rose-500 bg-rose-50/70 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200";
                                  } else if (isCorrectOpt) {
                                    optCardClass = "border-emerald-400/80 border-dashed bg-emerald-50/40 text-emerald-800 dark:bg-emerald-950/25 dark:text-emerald-300";
                                  }

                                  return (
                                    <div
                                      key={opt.key}
                                      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${optCardClass}`}
                                    >
                                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                        isSelected
                                          ? isCorrectOpt
                                            ? "bg-emerald-600 text-white"
                                            : "bg-rose-600 text-white"
                                          : isCorrectOpt
                                          ? "border border-emerald-500 text-emerald-600 dark:text-emerald-400"
                                          : "border border-slate-300 text-slate-500 dark:border-slate-700"
                                      }`}>
                                        {opt.key}
                                      </span>
                                      <div className="flex-1 min-w-0">
                                        <RichMathText value={getLocalizedOption(opt)} />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {item.explanation && (
                              <div className="rounded-xl border border-sky-200/80 bg-sky-50/60 px-3 py-2 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200 leading-relaxed">
                                <span className="font-semibold">Lời giải: </span>
                                <RichMathText value={getLocalizedExplanation(item)} className="mt-1" />
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FULL-SCREEN LIGHTBOX MODAL */}
      {lightboxImg && (
        <div className="fixed inset-0 z-60 flex flex-col items-center justify-center bg-slate-950/95 backdrop-blur-md p-4 animate-fadeIn">
          {/* Controls Bar */}
          <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
            <button
              type="button"
              onClick={() => setRotation((prev) => (prev + 90) % 360)}
              className="rounded-xl bg-slate-800/90 text-white p-2.5 hover:bg-slate-700 transition flex items-center gap-1.5 text-xs font-bold"
              title="Xoay ảnh 90°"
            >
              <FiRotateCw className="h-4 w-4" /> Xoay ảnh
            </button>
            <a
              href={lightboxImg}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-slate-800/90 text-white p-2.5 hover:bg-slate-700 transition flex items-center gap-1.5 text-xs font-bold"
              title="Mở tab mới"
            >
              <FiExternalLink className="h-4 w-4" /> Mở ảnh gốc
            </a>
            <button
              type="button"
              onClick={() => setLightboxImg(null)}
              className="rounded-xl bg-rose-600 text-white p-2.5 hover:bg-rose-500 transition"
              title="Đóng xem ảnh"
            >
              <FiX className="h-4 w-4" />
            </button>
          </div>

          <div className="relative max-h-[85vh] max-w-[90vw] overflow-auto flex items-center justify-center">
            <img
              src={lightboxImg}
              alt="Ảnh bài làm phóng to"
              style={{ transform: `rotate(${rotation}deg)` }}
              className="max-h-[85vh] max-w-[90vw] object-contain transition-transform duration-300 select-none shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
