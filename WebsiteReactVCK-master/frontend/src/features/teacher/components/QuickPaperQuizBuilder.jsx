import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import FileUploadProgressBox from "../../../components/common/FileUploadProgressBox.jsx";
import QuestionBankSampler from "./QuestionBankSampler.jsx";
import AnswerKeySheet from "./AnswerKeySheet.jsx";
import {
  createQuestionBankItem,
  createTeacherQuiz,
  deleteTeacherFile,
  fetchQuestionBank,
  fetchTeacherClassesLookup,
  uploadCourseQuizPaper,
} from "../../api/lmsClient";
import {
  formatQuizDescription,
  optionIndexForQuizKey,
  parseQuizAnswerKey,
  QUIZ_OPTION_KEYS,
} from "../utils/quizAnswerKey";
import { vietnamDateTimeInputToIso } from "../../quizzes/utils/quizDateTime.js";
import {
  buildDeadlinePresets,
  formatClassSessionOption,
  pickPreferredSessionId,
} from "../utils/deadlinePresets.js";

const DEFAULT_ESSAY_PROMPT =
  "Học sinh trình bày bài làm tự luận ra giấy thi, chụp ảnh các trang bài làm rõ nét và tải lên trước khi bấm nộp bài.";

const createBlankQuestion = () => ({
  id: `question-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  questionText: "",
  options: ["", "", "", ""],
  correctAnswer: 0,
  explanation: "",
  points: 1,
});

const createPaperQuestion = (index) => ({
  ...createBlankQuestion(),
  questionText: `Câu ${index + 1} — xem nội dung trong file đề PDF.`,
  options: ["A", "B", "C", "D"],
});

const optionKeyAt = (index) => QUIZ_OPTION_KEYS[index] || String(index + 1);

const normalizeQuestionForSubmit = (question, index = 0, mode = "manual") => {
  const isEssay = question?.type === "essay" || Boolean(question?.isEssay);
  if (isEssay) {
    return {
      questionText: String(question?.questionText || `Câu ${index + 1} — xem nội dung tự luận trong đề.`).trim(),
      type: "essay",
      options: [],
      correctAnswer: null,
      explanation: String(question?.explanation || "").trim(),
      points: Number(question?.points) || 2,
    };
  }

  const rawOptions = Array.isArray(question?.options) ? question.options : [];
  let options = rawOptions
    .map((text, originalIndex) => ({ text: String(text || "").trim(), originalIndex }))
    .filter((option) => option.text);

  if (options.length < 2 && (mode === "paper" || !options.length || String(question?.questionText || "").includes("PDF"))) {
    options = ["A", "B", "C", "D"].map((text, originalIndex) => ({ text, originalIndex }));
  }

  let correctAnswer = options.findIndex((option) => option.originalIndex === question?.correctAnswer);
  if (correctAnswer === -1 && options.length > 0) {
    correctAnswer = typeof question?.correctAnswer === "number" && question.correctAnswer >= 0 && question.correctAnswer < options.length
      ? question.correctAnswer
      : 0;
  }

  return {
    questionText: String(question?.questionText || `Câu ${index + 1}`).trim(),
    type: "single",
    options: options.map((option) => option.text),
    correctAnswer,
    explanation: String(question?.explanation || "").trim(),
    points: Number(question?.points) || 1,
  };
};

export default function QuickPaperQuizBuilder({
  classes: providedClasses = null,
  classesLoading: providedLoading = null,
  initialClassId = "",
  initialSessionId = "",
  initialScope = "session",
  initialQuizMode = "paper",
  allowManualMode = true,
  onSaved,
  onCancel,
  onSwitchToStructured,
}) {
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
      .catch((error) => {
        if (active) toast.error(error?.message || "Không thể tải danh sách lớp được phân công");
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
    () => (Array.isArray(classList) ? classList.filter((item) => item.status === "active" && item.courseId) : []),
    [classList],
  );

  // Builder state
  const [quizTitle, setQuizTitle] = useState("");
  const [quizDesc, setQuizDesc] = useState("");
  const [quizMode, setQuizMode] = useState(initialQuizMode);
  const [liveClassId, setLiveClassId] = useState(initialClassId ? String(initialClassId) : "");
  const [classSessionId, setClassSessionId] = useState(initialSessionId ? String(initialSessionId) : "");
  const [activityScope, setActivityScope] = useState(initialScope === "homework" ? "homework" : "session");
  const [dueDate, setDueDate] = useState("");

  // Settings
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [timeLimit, setTimeLimit] = useState(30);
  const [passScore, setPassScore] = useState(60);
  const [attemptLimit, setAttemptLimit] = useState(1);
  const [attemptScorePolicy, setAttemptScorePolicy] = useState("best");
  const [reviewPolicy, setReviewPolicy] = useState("after_submit");
  const [shuffleQuestions, setShuffleQuestions] = useState(true);

  // Paper & Questions state
  const [questions, setQuestions] = useState(() => [
    initialQuizMode === "paper" ? createPaperQuestion(0) : createBlankQuestion(),
  ]);
  const [answerKeyPaste, setAnswerKeyPaste] = useState("");
  const [paperAnswerTab, setPaperAnswerTab] = useState("paste"); // "paste" | "manual"
  const [manualQuestionCount, setManualQuestionCount] = useState(40);
  const [quickFillSequence, setQuickFillSequence] = useState("");

  // PDF Uploads
  const [paperFile, setPaperFile] = useState(null);
  const [paperPreviewUrl, setPaperPreviewUrl] = useState("");
  const [showPaperPreview, setShowPaperPreview] = useState(false);
  const [paperProgress, setPaperProgress] = useState(null);
  const [uploadingPaper, setUploadingPaper] = useState(false);
  const [deletingPaper, setDeletingPaper] = useState(false);
  const [solutionFile, setSolutionFile] = useState(null);
  const [solutionProgress, setSolutionProgress] = useState(null);
  const [uploadingSolution, setUploadingSolution] = useState(false);
  const [deletingSolution, setDeletingSolution] = useState(false);
  const paperFileInputRef = useRef(null);
  const solutionFileInputRef = useRef(null);
  const paperPreviewUrlRef = useRef("");

  const updatePaperPreviewUrl = (nextUrl) => {
    if (paperPreviewUrlRef.current && paperPreviewUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(paperPreviewUrlRef.current);
    }
    paperPreviewUrlRef.current = nextUrl || "";
    setPaperPreviewUrl(nextUrl || "");
    if (!nextUrl) setShowPaperPreview(false);
  };

  useEffect(() => {
    return () => {
      if (paperPreviewUrlRef.current) {
        URL.revokeObjectURL(paperPreviewUrlRef.current);
      }
    };
  }, []);

  // Essay config
  const [hasEssaySection, setHasEssaySection] = useState(false);
  const [essayMaxScore, setEssayMaxScore] = useState(3);
  const [essayPrompt, setEssayPrompt] = useState(DEFAULT_ESSAY_PROMPT);
  const [essayRangeFrom, setEssayRangeFrom] = useState(36);
  const [essayRangeTo, setEssayRangeTo] = useState(40);
  const [essayRangePoints, setEssayRangePoints] = useState(2);

  // Question bank (manual mode)
  const [questionBank, setQuestionBank] = useState([]);
  const [saving, setSaving] = useState(false);
  const [lastSavedQuiz, setLastSavedQuiz] = useState(null);

  // Auto-select initial class (from URL or single active class)
  useEffect(() => {
    if (classesLoading || activeClasses.length === 0) return;
    setLiveClassId((current) => {
      if (current && activeClasses.some((item) => String(item.id) === String(current))) return current;
      if (initialClassId && activeClasses.some((item) => String(item.id) === String(initialClassId))) {
        return String(initialClassId);
      }
      return activeClasses.length === 1 ? String(activeClasses[0].id) : "";
    });
  }, [activeClasses, classesLoading, initialClassId]);

  const selectedClass = useMemo(
    () => activeClasses.find((item) => String(item.id) === String(liveClassId)) || null,
    [activeClasses, liveClassId],
  );
  const courseId = selectedClass?.courseId ? String(selectedClass.courseId) : "";
  const classSessions = useMemo(
    () => (Array.isArray(selectedClass?.sessions) ? selectedClass.sessions : []),
    [selectedClass],
  );

  // Auto-select nearest session when class changes
  useEffect(() => {
    if (!selectedClass) {
      setClassSessionId("");
      return;
    }
    setClassSessionId((current) => {
      if (current && classSessions.some((s) => String(s.id) === String(current))) return current;
      if (initialSessionId && classSessions.some((s) => String(s.id) === String(initialSessionId))) {
        return String(initialSessionId);
      }
      return pickPreferredSessionId(classSessions);
    });
  }, [classSessions, initialSessionId, selectedClass]);

  const selectedSession = useMemo(
    () => classSessions.find((s) => String(s.id) === String(classSessionId)) || null,
    [classSessions, classSessionId],
  );
  const deadlinePresets = useMemo(
    () => buildDeadlinePresets(selectedSession),
    [selectedSession],
  );

  useEffect(() => {
    if (quizMode !== "manual" || !courseId) {
      setQuestionBank([]);
      return undefined;
    }
    let active = true;
    fetchQuestionBank({ courseId })
      .then((res) => {
        if (active) setQuestionBank(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [courseId, quizMode]);

  const essayCount = useMemo(
    () => questions.filter((q) => q.isEssay || q.type === "essay").length,
    [questions],
  );
  const mcCount = questions.length - essayCount;
  const totalPoints = useMemo(
    () => questions.reduce((sum, q) => sum + (Number(q.points) || (q.isEssay || q.type === "essay" ? 2 : 1)), 0),
    [questions],
  );

  useEffect(() => {
    if (essayCount > 0 && !hasEssaySection) {
      setHasEssaySection(true);
    }
  }, [essayCount, hasEssaySection]);

  const parsedAnswerKey = useMemo(() => parseQuizAnswerKey(answerKeyPaste), [answerKeyPaste]);
  const matchedAnswerCount = useMemo(
    () => parsedAnswerKey.entries.filter(({ questionNumber }) => questionNumber <= questions.length).length,
    [parsedAnswerKey, questions.length],
  );
  const paperAnswersAreApplied = useMemo(() => {
    if (questions.length === 0) return false;
    const allHaveAnswers = questions.every((q) => {
      if (q.isEssay || q.type === "essay") return true;
      return typeof q.correctAnswer === "number" && q.correctAnswer >= 0 && q.correctAnswer < (q.options?.length || 4);
    });
    if (paperAnswerTab === "manual") return allHaveAnswers;
    if (!parsedAnswerKey.entries.length) return false;
    const largestQuestionNumber = Math.max(...parsedAnswerKey.entries.map((entry) => entry.questionNumber));
    return (
      questions.length >= largestQuestionNumber
      && Array.from({ length: largestQuestionNumber }, (_, index) => {
        const q = questions[index];
        if (q?.isEssay || q?.type === "essay") return true;
        return parsedAnswerKey.answerByQuestion.has(index + 1);
      }).every(Boolean)
      && allHaveAnswers
    );
  }, [paperAnswerTab, parsedAnswerKey, questions]);

  const resetBuilder = () => {
    setQuizTitle("");
    setQuizDesc("");
    setActivityScope(initialScope === "homework" ? "homework" : "session");
    setDueDate("");
    setTimeLimit(30);
    setPassScore(60);
    setAttemptLimit(1);
    setAttemptScorePolicy("best");
    setReviewPolicy("after_submit");
    setShuffleQuestions(true);
    setQuestions([quizMode === "paper" ? createPaperQuestion(0) : createBlankQuestion()]);
    setAnswerKeyPaste("");
    setPaperAnswerTab("paste");
    setManualQuestionCount(40);
    setQuickFillSequence("");
    setPaperFile(null);
    updatePaperPreviewUrl("");
    setPaperProgress(null);
    setSolutionFile(null);
    setSolutionProgress(null);
    setHasEssaySection(false);
    setEssayMaxScore(3);
    setEssayPrompt(DEFAULT_ESSAY_PROMPT);
    if (paperFileInputRef.current) paperFileInputRef.current.value = "";
    if (solutionFileInputRef.current) solutionFileInputRef.current.value = "";
  };

  const selectQuizMode = (nextMode) => {
    if (nextMode === quizMode) return;
    setQuizMode(nextMode);
    setPaperFile(null);
    updatePaperPreviewUrl("");
    setPaperProgress(null);
    setAnswerKeyPaste("");
    setPaperAnswerTab("paste");
    setManualQuestionCount(40);
    setQuickFillSequence("");
    setQuestions([nextMode === "paper" ? createPaperQuestion(0) : createBlankQuestion()]);
  };

  const updateQuestion = (index, patch) => {
    setQuestions((current) => current.map((q, idx) => (idx === index ? { ...q, ...patch } : q)));
  };

  const updateOption = (questionIndex, optionIndex, value) => {
    setQuestions((current) =>
      current.map((question, index) => {
        if (index !== questionIndex) return question;
        return {
          ...question,
          options: question.options.map((opt, optIdx) => (optIdx === optionIndex ? value : opt)),
        };
      }),
    );
  };

  const syncAnswerKeyIntoQuestions = (parsedKey) => {
    if (!parsedKey?.entries?.length) return 0;
    let applied = 0;
    const largestQuestionNumber = Math.max(...parsedKey.entries.map((entry) => entry.questionNumber));
    setQuestions((current) => {
      const hasOnlyBlankStarter =
        current.length === 1 && !current[0].questionText.trim() && current[0].options.every((opt) => !opt.trim());
      const allArePaperQuestions = current.every((q) => q.questionText.includes("file đề PDF"));
      let workingQuestions = current;
      if (quizMode === "paper" && (hasOnlyBlankStarter || allArePaperQuestions)) {
        workingQuestions = Array.from({ length: largestQuestionNumber }, (_, index) => {
          if (index === 0 && hasOnlyBlankStarter) return createPaperQuestion(0);
          return current[index] || createPaperQuestion(index);
        });
      } else if (quizMode === "paper" && largestQuestionNumber > current.length) {
        workingQuestions = [
          ...current,
          ...Array.from({ length: largestQuestionNumber - current.length }, (_, i) => createPaperQuestion(current.length + i)),
        ];
      }
      return workingQuestions.map((question, index) => {
        const answerKey = parsedKey.answerByQuestion.get(index + 1);
        const validOpts = question.options?.filter((o) => String(o || "").trim());
        let currentOptions = question.options;
        if (quizMode === "paper" && (!validOpts || validOpts.length < 2)) {
          currentOptions = ["A", "B", "C", "D"];
        }
        if (!answerKey) {
          return {
            ...question,
            options: currentOptions,
            questionText: question.questionText || (quizMode === "paper" ? `Câu ${index + 1} — xem nội dung trong file đề PDF.` : question.questionText),
          };
        }
        const answerIndex = optionIndexForQuizKey(answerKey);
        if (answerIndex < 0) return { ...question, options: currentOptions };
        const nextOptions = [...currentOptions];
        while (nextOptions.length <= answerIndex) {
          nextOptions.push(QUIZ_OPTION_KEYS[nextOptions.length] || `Phương án ${nextOptions.length + 1}`);
        }
        applied += 1;
        return {
          ...question,
          options: nextOptions,
          correctAnswer: answerIndex,
          questionText: question.questionText || (quizMode === "paper" ? `Câu ${index + 1} — xem nội dung trong file đề PDF.` : question.questionText),
        };
      });
    });
    setManualQuestionCount(largestQuestionNumber);
    return applied;
  };

  const handleAnswerKeyPasteChange = (nextValue) => {
    setAnswerKeyPaste(nextValue);
    if (quizMode === "paper") {
      const parsed = parseQuizAnswerKey(nextValue);
      if (parsed.entries.length > 0) {
        syncAnswerKeyIntoQuestions(parsed);
      }
    }
  };

  const applyPastedAnswerKey = () => {
    if (!parsedAnswerKey.entries.length) {
      toast.error("Chưa nhận diện được đáp án. Ví dụ hợp lệ: 1a 2b 3c hoặc 1. A, Câu 2: B.");
      return;
    }
    const applied = syncAnswerKeyIntoQuestions(parsedAnswerKey);
    toast.success(`Đã đồng bộ ${applied} đáp án vào bảng câu PDF.`);
  };

  const handleApplyQuestionCount = (countToSet) => {
    const targetCount = Math.max(1, Math.min(200, Number(countToSet) || 1));
    setManualQuestionCount(targetCount);
    setQuestions((current) => {
      const nextList = [];
      for (let i = 0; i < targetCount; i += 1) {
        const existing = current[i];
        const validOpts = existing?.options?.filter((o) => String(o || "").trim());
        if (existing && validOpts && validOpts.length >= 2) {
          nextList.push({
            ...existing,
            questionText: existing.questionText?.trim() || `Câu ${i + 1} — xem nội dung trong file đề PDF.`,
            options: existing.options,
            correctAnswer: typeof existing.correctAnswer === "number" && existing.correctAnswer >= 0 ? existing.correctAnswer : 0,
          });
        } else {
          nextList.push({
            ...createPaperQuestion(i),
            correctAnswer: typeof existing?.correctAnswer === "number" && existing.correctAnswer >= 0 ? existing.correctAnswer : 0,
          });
        }
      }
      setAnswerKeyPaste(nextList.map((q, idx) => `${idx + 1} ${QUIZ_OPTION_KEYS[q.correctAnswer] || "A"}`).join("\n"));
      return nextList;
    });
    toast.success(`Đã tạo bảng ${targetCount} câu hỏi.`);
  };

  const handleQuickFillSequence = () => {
    const raw = quickFillSequence.trim();
    if (!raw) {
      toast.error("Vui lòng nhập chuỗi đáp án (ví dụ: ABCDDCBA...).");
      return;
    }
    const letters = raw.toUpperCase().replace(/[^A-F]/g, "").split("");
    if (!letters.length) {
      toast.error("Không tìm thấy ký tự đáp án A/B/C/D hợp lệ.");
      return;
    }
    setQuestions((current) => {
      const count = Math.max(current.length, letters.length);
      const nextList = [];
      for (let i = 0; i < count; i += 1) {
        let base = i < current.length ? current[i] : createPaperQuestion(i);
        const validOpts = base?.options?.filter((o) => String(o || "").trim());
        if (!validOpts || validOpts.length < 2) {
          base = {
            ...createPaperQuestion(i),
            ...base,
            options: ["A", "B", "C", "D"],
            questionText: base.questionText?.trim() || `Câu ${i + 1} — xem nội dung trong file đề PDF.`,
          };
        }
        const newAns = letters[i] ? optionIndexForQuizKey(letters[i]) : base.correctAnswer;
        nextList.push({ ...base, correctAnswer: newAns >= 0 ? newAns : (base.correctAnswer ?? 0) });
      }
      setAnswerKeyPaste(nextList.map((q, idx) => `${idx + 1} ${QUIZ_OPTION_KEYS[q.correctAnswer] || "A"}`).join("\n"));
      return nextList;
    });
    setManualQuestionCount((curr) => Math.max(curr, letters.length));
    toast.success(`Đã điền nhanh ${letters.length} đáp án.`);
    setQuickFillSequence("");
  };

  const handleSetAllAnswers = (optionIndex) => {
    setQuestions((current) => {
      const updated = current.map((q) => (q.isEssay || q.type === "essay" ? q : { ...q, correctAnswer: optionIndex }));
      const key = QUIZ_OPTION_KEYS[optionIndex] || "A";
      setAnswerKeyPaste(updated.map((q, idx) => (q.isEssay || q.type === "essay" ? `${idx + 1} TL` : `${idx + 1} ${key}`)).join("\n"));
      return updated;
    });
  };

  const handleToggleQuestionEssay = (index) => {
    setQuestions((curr) =>
      curr.map((target, i) => {
        if (i !== index) return target;
        const isCurrentlyEssay = Boolean(target.isEssay || target.type === "essay");
        return {
          ...target,
          isEssay: !isCurrentlyEssay,
          type: !isCurrentlyEssay ? "essay" : "single",
          options: !isCurrentlyEssay ? [] : (target.options?.length >= 2 ? target.options : ["A", "B", "C", "D"]),
          correctAnswer: !isCurrentlyEssay ? null : (typeof target.correctAnswer === "number" && target.correctAnswer >= 0 ? target.correctAnswer : 0),
          points: !isCurrentlyEssay ? (Number(target.points) > 1 ? Number(target.points) : 2) : 1,
        };
      }),
    );
  };

  const handleUpdateQuestionPoints = (index, pointsValue) => {
    const val = parseFloat(pointsValue);
    setQuestions((curr) =>
      curr.map((item, i) => (i === index ? { ...item, points: Number.isNaN(val) ? pointsValue : val } : item)),
    );
  };

  const handleMarkLastQuestionsAsEssay = (count) => {
    if (!questions.length) return;
    const startIdx = Math.max(0, questions.length - count);
    setQuestions((curr) =>
      curr.map((q, idx) =>
        idx >= startIdx
          ? { ...q, isEssay: true, type: "essay", options: [], correctAnswer: null, points: Number(q.points) > 1 ? q.points : 2 }
          : q,
      ),
    );
    setHasEssaySection(true);
    toast.success(`Đã đánh dấu câu ${startIdx + 1}–${questions.length} là Tự luận.`);
  };

  const handleClearAllEssay = () => {
    setQuestions((curr) =>
      curr.map((q) => ({
        ...q,
        isEssay: false,
        type: "single",
        options: q.options?.length >= 2 ? q.options : ["A", "B", "C", "D"],
        correctAnswer: typeof q.correctAnswer === "number" && q.correctAnswer >= 0 ? q.correctAnswer : 0,
        points: 1,
      })),
    );
  };

  const handleApplyEssayRange = () => {
    const from = Math.max(1, Math.min(questions.length, essayRangeFrom));
    const to = Math.max(1, Math.min(questions.length, essayRangeTo));
    const minIdx = Math.min(from, to) - 1;
    const maxIdx = Math.max(from, to) - 1;
    const pts = Math.max(0.25, Math.min(50, Number(essayRangePoints) || 2));

    setQuestions((curr) =>
      curr.map((q, idx) =>
        idx >= minIdx && idx <= maxIdx
          ? { ...q, isEssay: true, type: "essay", options: [], correctAnswer: null, points: pts }
          : q,
      ),
    );
    setHasEssaySection(true);
    toast.success(`Đã đánh dấu câu ${minIdx + 1}–${maxIdx + 1} là Tự luận (${pts}đ/câu).`);
  };

  const uploadPdfForCourse = async ({ file, isSolution }) => {
    if (!file) return;
    if (!courseId) {
      toast.error("Hãy chọn lớp học trước khi tải file PDF.");
      return;
    }
    const label = isSolution ? "file lời giải PDF" : "file đề PDF";
    const setFile = isSolution ? setSolutionFile : setPaperFile;
    const setProg = isSolution ? setSolutionProgress : setPaperProgress;
    const setBusy = isSolution ? setUploadingSolution : setUploadingPaper;
    const prevFile = isSolution ? solutionFile : paperFile;

    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setFile(file);
      setProg({
        status: "error",
        percent: 0,
        stage: "error",
        message: "Định dạng không hợp lệ",
        errorMessage: `Chỉ chấp nhận định dạng .pdf cho ${label}.`,
      });
      toast.error(`Chỉ chấp nhận file PDF cho ${label}.`);
      return;
    }
    if (file.size > 400 * 1024 * 1024) {
      setFile(file);
      setProg({
        status: "error",
        percent: 0,
        stage: "error",
        message: "Vượt quá dung lượng",
        errorMessage: "Dung lượng tối đa 400MB.",
      });
      return;
    }
    if (prevFile?.id) {
      deleteTeacherFile(prevFile.id).catch(() => {});
    }

    setFile(file);
    if (!isSolution) {
      updatePaperPreviewUrl(URL.createObjectURL(file));
    }
    setBusy(true);
    setProg({
      status: "uploading",
      percent: 5,
      stage: "init",
      message: `Đang khởi tạo tải ${label}...`,
      loaded: 0,
      total: file.size,
    });

    try {
      const response = await uploadCourseQuizPaper(courseId, file, {
        onProgress: (p) => {
          setProg((curr) => ({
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
      if (!response?.success || !response?.data?.id) {
        throw new Error(response?.message || "Không thể xác nhận file PDF");
      }
      setFile({ id: response.data.id, name: response.data.name || file.name, size: file.size });
      setProg({
        status: "success",
        percent: 100,
        stage: "done",
        message: `Đã tải "${file.name}"`,
        loaded: file.size,
        total: file.size,
      });
      toast.success(isSolution ? "Đã tải file lời giải chi tiết." : "Đã tải đề PDF. Hãy nhập hoặc dán bảng đáp án bên phải.");
    } catch (error) {
      const errText = error?.message || `Không thể tải ${label}.`;
      setProg({
        status: "error",
        percent: 0,
        stage: "error",
        message: `Lỗi tải ${label}`,
        errorMessage: errText,
        loaded: 0,
        total: file.size,
      });
      toast.error(errText);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUploadedPdf = async (isSolution) => {
    const file = isSolution ? solutionFile : paperFile;
    if (!file) return;
    const setDeleting = isSolution ? setDeletingSolution : setDeletingPaper;
    const setFile = isSolution ? setSolutionFile : setPaperFile;
    const setProg = isSolution ? setSolutionProgress : setPaperProgress;
    const inputRef = isSolution ? solutionFileInputRef : paperFileInputRef;

    if (file.id) {
      setDeleting(true);
      try {
        await deleteTeacherFile(file.id);
      } catch (err) {
        toast.error(err?.message || "Không thể xóa file.");
        setDeleting(false);
        return;
      } finally {
        setDeleting(false);
      }
    }
    setFile(null);
    if (!isSolution) updatePaperPreviewUrl("");
    setProg(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const saveQuestionToBank = async (questionIndex) => {
    if (!courseId) {
      toast.error("Hãy chọn lớp học trước khi lưu vào ngân hàng.");
      return;
    }
    const question = normalizeQuestionForSubmit(questions[questionIndex], questionIndex, quizMode);
    if (!question.questionText || question.options.length < 2 || question.correctAnswer < 0) {
      toast.error("Hoàn thiện câu hỏi, phương án và đáp án đúng trước khi lưu.");
      return;
    }
    try {
      const response = await createQuestionBankItem({ courseId: Number(courseId), ...question });
      setQuestionBank((current) => [response.data, ...current]);
      toast.success("Đã lưu câu hỏi vào ngân hàng khóa học.");
    } catch (error) {
      toast.error(error?.message || "Không thể lưu câu hỏi.");
    }
  };

  const validateQuestions = () => {
    for (let index = 0; index < questions.length; index += 1) {
      const normalized = normalizeQuestionForSubmit(questions[index], index, quizMode);
      if (!normalized.questionText) return `Câu ${index + 1} chưa có nội dung.`;
      if (normalized.type === "essay") {
        if (!Number.isFinite(normalized.points) || normalized.points <= 0 || normalized.points > 100) {
          return `Điểm câu tự luận ${index + 1} không hợp lệ.`;
        }
        continue;
      }
      if (normalized.options.length < 2) return `Câu ${index + 1} cần tối thiểu 2 lựa chọn.`;
      if (normalized.correctAnswer < 0) return `Câu ${index + 1} chưa có đáp án đúng.`;
      if (!Number.isFinite(normalized.points) || normalized.points <= 0 || normalized.points > 100) {
        return `Điểm câu ${index + 1} không hợp lệ.`;
      }
    }
    return "";
  };

  const handleSaveQuiz = async (status) => {
    if (uploadingPaper || uploadingSolution) {
      toast.error("Đợi file PDF tải lên hoàn tất trước khi lưu.");
      return;
    }
    if (!quizTitle.trim()) {
      toast.error("Hãy nhập tên đề kiểm tra.");
      return;
    }
    if (!courseId || !liveClassId || !classSessionId) {
      toast.error("Hãy chọn lớp học và buổi học áp dụng.");
      return;
    }
    const dueIso = activityScope === "homework" ? vietnamDateTimeInputToIso(dueDate) : null;
    if (activityScope === "homework") {
      if (!dueIso || new Date(dueIso).getTime() <= Date.now()) {
        toast.error("Quiz về nhà cần có hạn nộp ở tương lai.");
        return;
      }
    }
    if (quizMode === "paper") {
      if (!paperFile?.id) {
        toast.error("Hãy tải file PDF đề kiểm tra lên trước.");
        return;
      }
      if (questions.length === 0) {
        toast.error("Đề kiểm tra cần ít nhất 1 câu hỏi.");
        return;
      }
      const unassignedIndex = questions.findIndex((q) => {
        if (q.type === "essay" || q.isEssay) return false;
        return typeof q.correctAnswer !== "number" || q.correctAnswer < 0 || q.correctAnswer >= (q.options?.length || 4);
      });
      if (unassignedIndex !== -1) {
        toast.error(`Câu ${unassignedIndex + 1} chưa chọn đáp án đúng.`);
        return;
      }
      if (paperAnswerTab === "paste" && !paperAnswersAreApplied) {
        toast.error("Bảng đáp án còn thiếu câu từ Câu 1 trở đi. Hãy kiểm tra lại danh sách đáp án rồi bấm “Đồng bộ lại”.");
        return;
      }
    }
    const questionError = validateQuestions();
    if (questionError) {
      toast.error(questionError);
      return;
    }

    try {
      setSaving(true);
      const totalEssayPoints = questions
        .filter((q) => q.isEssay || q.type === "essay")
        .reduce((sum, q) => sum + (Number(q.points) || 2), 0);
      const hasAnyEssay = essayCount > 0 || hasEssaySection;

      const response = await createTeacherQuiz({
        title: quizTitle.trim(),
        description: formatQuizDescription({
          text: quizDesc.trim(),
          essayConfig: {
            enabled: hasAnyEssay,
            maxScore: totalEssayPoints > 0 ? totalEssayPoints : Number(essayMaxScore) || 3,
            prompt: essayPrompt.trim(),
          },
        }),
        courseId: Number(courseId),
        liveClassId: Number(liveClassId),
        classSessionId: Number(classSessionId),
        activityScope,
        dueDate: activityScope === "homework" ? dueIso : undefined,
        durationMinutes: Number(timeLimit),
        passingScore: Number(passScore),
        attemptLimit: Number(attemptLimit),
        attemptScorePolicy,
        reviewPolicy,
        shuffleQuestions,
        paperFileId: paperFile?.id || undefined,
        solutionFileId: solutionFile?.id ? Number(solutionFile.id) : undefined,
        status,
        questions: questions.map((q, idx) => normalizeQuestionForSubmit(q, idx, quizMode)),
      });

      const created = response?.data || {};
      setLastSavedQuiz({
        title: created.title || quizTitle.trim(),
        status,
        classTitle: selectedClass?.title || "",
      });
      toast.success(
        status === "PUBLISHED"
          ? `Đã xuất bản “${created.title || quizTitle.trim()}” thành công!`
          : "Đã lưu nháp đề kiểm tra.",
      );
      resetBuilder();
      onSaved?.(created, status);
    } catch (error) {
      toast.error(error?.message || "Không thể lưu đề kiểm tra");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {lastSavedQuiz && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              {lastSavedQuiz.status === "PUBLISHED" ? "Đã xuất bản" : "Đã lưu nháp"}{" "}
              <b>{lastSavedQuiz.title}</b>
              {lastSavedQuiz.classTitle ? ` cho lớp ${lastSavedQuiz.classTitle}` : ""}.
            </span>
          </div>
          {onSwitchToStructured && (
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              Bạn có thể tiếp tục tạo đề khác hoặc mở Quản lý Quiz.
            </span>
          )}
        </div>
      )}

      {/* Optional manual switch bar (shown only when used standalone in TeacherQuizPage) */}
      {allowManualMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => selectQuizMode("paper")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                quizMode === "paper"
                  ? "bg-white text-blue-700 shadow-2xs dark:bg-slate-800 dark:text-sky-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
              }`}
            >
              PDF đề + Dán đáp án (Nhanh)
            </button>
            <button
              type="button"
              onClick={() => selectQuizMode("manual")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                quizMode === "manual"
                  ? "bg-white text-blue-700 shadow-2xs dark:bg-slate-800 dark:text-sky-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
              }`}
            >
              Tự soạn nhanh từng câu
            </button>
          </div>
          {onSwitchToStructured && (
            <button
              type="button"
              onClick={onSwitchToStructured}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 dark:text-sky-400"
            >
              <Layers className="h-3.5 w-3.5" /> Cần Import PDF/DOCX hoặc Đọc hiểu? →
            </button>
          )}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(360px,0.92fr)] items-start">
        {/* CỘT TRÁI: THÔNG TIN ĐỀ + PDF ĐỀ + TÙY CHỌN */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-black text-slate-900 dark:text-white">
                Thông tin đề & Lớp áp dụng
              </h2>
              {selectedClass?.courseTitle && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300 truncate max-w-[200px]">
                  {selectedClass.courseTitle}
                </span>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Tên đề kiểm tra <span className="text-rose-500">*</span>
              </label>
              <input
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value)}
                maxLength={255}
                placeholder={
                  activityScope === "homework"
                    ? "Ví dụ: BTVN Quiz 05 — Hàm số lượng giác"
                    : "Ví dụ: Kiểm tra nhanh Buổi 5"
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {/* Scope Selector */}
            <div>
              <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Hình thức giao bài
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActivityScope("session");
                    setDueDate("");
                  }}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    activityScope === "session"
                      ? "border-blue-500 bg-blue-50/90 text-blue-950 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-100"
                      : "border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60"
                  }`}
                >
                  <b className="block text-xs">Quiz trong buổi học</b>
                  <span className="mt-0.5 block text-[10px] opacity-75">Mở tự do theo khung giờ buổi học.</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivityScope("homework")}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    activityScope === "homework"
                      ? "border-emerald-500 bg-emerald-50/90 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100"
                      : "border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60"
                  }`}
                >
                  <b className="block text-xs">Quiz bài tập về nhà (BTVN)</b>
                  <span className="mt-0.5 block text-[10px] opacity-75">Có hạn nộp & tự động chấm điểm.</span>
                </button>
              </div>
            </div>

            {/* Class -> Session */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Lớp học <span className="text-rose-500">*</span>
                </label>
                <select
                  value={liveClassId}
                  disabled={classesLoading}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextClass = activeClasses.find((item) => String(item.id) === nextId);
                    const prevCourseId = selectedClass?.courseId ? String(selectedClass.courseId) : "";
                    const nextCourseId = nextClass?.courseId ? String(nextClass.courseId) : "";
                    if (prevCourseId !== nextCourseId && (paperFile?.id || solutionFile?.id)) {
                      // PDF papers are scoped to courseId on backend
                      setPaperFile(null);
                      setPaperProgress(null);
                      setSolutionFile(null);
                      setSolutionProgress(null);
                    }
                    setLiveClassId(nextId);
                    setClassSessionId(nextClass ? pickPreferredSessionId(nextClass.sessions) : "");
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">
                    {classesLoading
                      ? "Đang tải lớp học..."
                      : activeClasses.length
                      ? "-- Chọn lớp học --"
                      : "Không có lớp đang hoạt động"}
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
                  Buổi học <span className="text-rose-500">*</span>
                </label>
                <select
                  value={classSessionId}
                  disabled={!selectedClass || classSessions.length === 0}
                  onChange={(e) => setClassSessionId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">
                    {selectedClass ? "-- Chọn buổi học --" : "-- Chọn lớp trước --"}
                  </option>
                  {classSessions.map((session) => (
                    <option key={session.id} value={session.id}>
                      {formatClassSessionOption(session)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activityScope === "homework" && (
              <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20 space-y-2">
                <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Hạn nộp Quiz BTVN <span className="text-rose-500">*</span>
                </label>
                <input
                  type="datetime-local"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-500 dark:border-emerald-800 dark:bg-slate-950 dark:text-white"
                />
                {deadlinePresets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">Chọn nhanh:</span>
                    {deadlinePresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDueDate(preset.value)}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                          dueDate === preset.value
                            ? "bg-emerald-600 text-white"
                            : "bg-white text-emerald-800 border border-emerald-200 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Quick Duration + Collapsible Advanced Settings */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Thời gian (phút):
                </label>
                <input
                  type="number"
                  min="1"
                  max="240"
                  value={timeLimit}
                  onChange={(e) => setTimeLimit(e.target.value)}
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-mono text-xs font-black text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <div className="hidden sm:flex items-center gap-1">
                  {[15, 30, 45, 60, 90].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTimeLimit(m)}
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                        Number(timeLimit) === m
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {m}p
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition"
              >
                <span>Cài đặt nâng cao ({attemptLimit} lượt · {passScore}%)</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
              </button>
            </div>

            {showAdvanced && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                      Điểm đạt (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={passScore}
                      onChange={(e) => setPassScore(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                      Số lượt làm
                    </label>
                    <select
                      value={attemptLimit}
                      onChange={(e) => setAttemptLimit(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      {[1, 2, 3, 4, 5].map((cnt) => (
                        <option key={cnt} value={cnt}>{cnt} lượt</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                      Lấy điểm lượt
                    </label>
                    <select
                      value={attemptScorePolicy}
                      onChange={(e) => setAttemptScorePolicy(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      <option value="best">Cao nhất</option>
                      <option value="latest">Mới nhất</option>
                      <option value="first">Đầu tiên</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                      Công bố đáp án
                    </label>
                    <select
                      value={reviewPolicy}
                      onChange={(e) => setReviewPolicy(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      <option value="after_submit">Ngay sau nộp</option>
                      <option value="after_close">Khi quiz đóng</option>
                      <option value="never">Không công bố</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Trộn thứ tự câu hỏi cho mỗi học viên</span>
                </label>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    Hướng dẫn làm bài <span className="font-normal text-slate-400">(tùy chọn)</span>
                  </label>
                  <textarea
                    value={quizDesc}
                    onChange={(e) => setQuizDesc(e.target.value)}
                    rows={2}
                    maxLength={4000}
                    placeholder="Ví dụ: Đọc kỹ đề, mỗi câu chọn 1 đáp án đúng."
                    className="w-full resize-none rounded-lg border border-slate-300 bg-white p-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Upload PDF đề & PDF lời giải (khi mode === paper) */}
          {quizMode === "paper" && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3.5">
              <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                <h2 className="text-sm font-black text-slate-900 dark:text-white">
                  File đề & Lời giải PDF
                </h2>
                <span className="text-[11px] text-slate-500">Học viên xem đề trực tiếp khi làm bài</span>
              </div>

              {/* Box 1: File đề PDF */}
              <div className="rounded-2xl border border-blue-200/90 bg-blue-50/40 p-4 dark:border-sky-900/50 dark:bg-sky-950/20">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-xs font-black text-white">
                        1
                      </span>
                      <p className="truncate text-xs font-black text-slate-900 dark:text-white">
                        {paperFile ? `Đề PDF: ${paperFile.name}` : "File PDF đề kiểm tra (Bắt buộc)"}
                      </p>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {!courseId
                        ? "Chọn lớp học ở trên trước khi tải đề PDF."
                        : "Hiển thị trực tiếp ở khung đề bài bên trái màn hình học viên."}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={paperFileInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      disabled={!courseId || uploadingPaper || deletingPaper}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) uploadPdfForCourse({ file, isSolution: false });
                      }}
                      className="hidden"
                    />
                    {!paperFile ? (
                      <button
                        type="button"
                        disabled={!courseId || uploadingPaper}
                        onClick={() => paperFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{uploadingPaper ? "Đang tải..." : "Chọn PDF đề"}</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={uploadingPaper || deletingPaper}
                          onClick={() => paperFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <RefreshCw className="h-3 w-3" /> Thay file
                        </button>
                        <button
                          type="button"
                          disabled={uploadingPaper || deletingPaper}
                          onClick={() => handleDeleteUploadedPdf(false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" /> {deletingPaper ? "Đang xóa..." : "Xóa"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {paperProgress && (
                  <div className="mt-3">
                    <FileUploadProgressBox
                      file={paperFile}
                      progress={paperProgress}
                      isDeleting={deletingPaper}
                      onReplace={() => paperFileInputRef.current?.click()}
                      onRemove={() => handleDeleteUploadedPdf(false)}
                      onCancel={() => handleDeleteUploadedPdf(false)}
                    />
                  </div>
                )}
              </div>

              {/* Box 2: File lời giải PDF */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-700 text-xs font-black text-white dark:bg-slate-700">
                        2
                      </span>
                      <p className="truncate text-xs font-black text-slate-900 dark:text-white">
                        {solutionFile ? `Lời giải: ${solutionFile.name}` : "File lời giải PDF (Tùy chọn)"}
                      </p>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Học viên chỉ xem được sau khi nộp hoặc đóng đề (theo chính sách công bố).
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={solutionFileInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      disabled={!courseId || uploadingSolution || deletingSolution}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) uploadPdfForCourse({ file, isSolution: true });
                      }}
                      className="hidden"
                    />
                    {!solutionFile ? (
                      <button
                        type="button"
                        disabled={!courseId || uploadingSolution}
                        onClick={() => solutionFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{uploadingSolution ? "Đang tải..." : "Chọn lời giải"}</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={uploadingSolution || deletingSolution}
                          onClick={() => solutionFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <RefreshCw className="h-3 w-3" /> Thay file
                        </button>
                        <button
                          type="button"
                          disabled={uploadingSolution || deletingSolution}
                          onClick={() => handleDeleteUploadedPdf(true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" /> {deletingSolution ? "Đang xóa..." : "Xóa"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {solutionProgress && (
                  <div className="mt-3">
                    <FileUploadProgressBox
                      file={solutionFile}
                      progress={solutionProgress}
                      isDeleting={deletingSolution}
                      onReplace={() => solutionFileInputRef.current?.click()}
                      onRemove={() => handleDeleteUploadedPdf(true)}
                      onCancel={() => handleDeleteUploadedPdf(true)}
                    />
                  </div>
                )}
              </div>

              {/* Hướng dẫn tự luận nếu có */}
              {(hasEssaySection || essayCount > 0) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/20 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-200">
                    <span>Hướng dẫn phần Tự luận ({essayCount} câu chụp ảnh nộp bài)</span>
                  </div>
                  <input
                    type="text"
                    value={essayPrompt}
                    onChange={(e) => setEssayPrompt(e.target.value)}
                    placeholder="Ghi chú yêu cầu học viên chụp ảnh bài tự luận..."
                    className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-amber-500 dark:border-amber-800 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              )}
            </section>
          )}
        </div>

        {/* CỘT PHẢI: BẢNG ĐÁP ÁN HOẶC SOẠN NHANH */}
        <div className="space-y-4">
          {quizMode === "paper" ? (
            <>
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
                <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setPaperAnswerTab("paste")}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                      paperAnswerTab === "paste"
                        ? "bg-white text-blue-700 shadow-2xs dark:bg-slate-800 dark:text-sky-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    <Clipboard className="h-3.5 w-3.5" /> Dán đáp án (1A, 2B...)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaperAnswerTab("manual");
                      if (questions.length <= 1) handleApplyQuestionCount(manualQuestionCount || 40);
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                      paperAnswerTab === "manual"
                        ? "bg-white text-blue-700 shadow-2xs dark:bg-slate-800 dark:text-sky-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Tạo theo số câu
                  </button>
                </div>

                {paperAnswerTab === "paste" ? (
                  <div className="space-y-2.5">
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Dán đáp án là tự nhận diện ngay: <b>1a 2b 3c</b>, <b>1. A</b>, <b>Câu 1: A</b>, bảng Excel hoặc chuỗi <b>ABCD...</b>
                    </p>
                    <textarea
                      value={answerKeyPaste}
                      onChange={(e) => handleAnswerKeyPasteChange(e.target.value)}
                      rows={5}
                      placeholder={"Ví dụ:\n1a 2b 3c 4d\nhoặc dán từng dòng từ bảng đáp án..."}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/70 p-2.5 font-mono text-xs outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-700 dark:text-slate-300">
                        Nhận diện tự động:{" "}
                        <b className="text-blue-600 dark:text-sky-400">
                          {parsedAnswerKey.entries.length === 0
                            ? "0 câu"
                            : questions.length === parsedAnswerKey.entries.length
                            ? `${matchedAnswerCount}/${questions.length} câu`
                            : `${parsedAnswerKey.entries.length} câu`}
                        </b>
                        {paperAnswersAreApplied && parsedAnswerKey.entries.length > 0 && (
                          <span className="ml-2 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            ✓ Đã khớp đủ
                          </span>
                        )}
                        {!paperAnswersAreApplied && parsedAnswerKey.entries.length > 0 && (
                          <span className="ml-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            Có số câu còn thiếu từ Câu 1
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={applyPastedAnswerKey}
                        className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 transition"
                      >
                        <Check className="h-3.5 w-3.5" /> Đồng bộ lại
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60 space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                        <span>Số lượng câu của đề:</span>
                        <span className="text-blue-600 dark:text-sky-400">{questions.length} câu</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max="200"
                          value={manualQuestionCount}
                          onChange={(e) => setManualQuestionCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center text-xs font-black dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplyQuestionCount(manualQuestionCount)}
                          className="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 transition"
                        >
                          Áp dụng số câu
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-slate-400 mr-1">Nhanh:</span>
                        {[10, 20, 25, 40, 50].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleApplyQuestionCount(preset)}
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                              questions.length === preset
                                ? "bg-blue-600 text-white"
                                : "bg-white border border-slate-200 text-slate-700 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                            }`}
                          >
                            {preset} câu
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={quickFillSequence}
                        onChange={(e) => setQuickFillSequence(e.target.value.toUpperCase())}
                        placeholder="Điền chuỗi nhanh: VD ABCDABCD..."
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold uppercase tracking-widest outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={handleQuickFillSequence}
                        disabled={!quickFillSequence.trim()}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40"
                      >
                        Điền nhanh
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllAnswers(0)}
                        className="rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        Tất cả A
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* AnswerKeySheet Card */}
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-black text-slate-900 dark:text-white">Bảng đáp án trực quan</h3>
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                        {questions.length} câu · {Math.round(totalPoints * 100) / 100}đ
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Bấm A/B/C/D để sửa · Bấm <b>[TN / TL]</b> để chuyển thành Tự luận chụp ảnh
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-bold">
                    {paperPreviewUrl && (
                      <button
                        type="button"
                        onClick={() => setShowPaperPreview((prev) => !prev)}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 transition"
                      >
                        {showPaperPreview ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        <span>{showPaperPreview ? "Ẩn đề PDF" : "Xem đề PDF"}</span>
                      </button>
                    )}
                    <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                      TN: {mcCount}
                    </span>
                    <span className={`rounded-md px-2 py-0.5 ${essayCount > 0 ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800"}`}>
                      TL: {essayCount}
                    </span>
                  </div>
                </div>

                {showPaperPreview && paperPreviewUrl && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-950 space-y-1.5">
                    <div className="flex items-center justify-between px-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Xem trước trực tiếp file đề PDF vừa chọn</span>
                      <a
                        href={paperPreviewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 hover:underline dark:text-sky-400"
                      >
                        Mở tab lớn →
                      </a>
                    </div>
                    <iframe
                      src={paperPreviewUrl}
                      title="Xem trước file đề PDF"
                      className="h-[340px] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800"
                    />
                  </div>
                )}

                {/* Quick Essay Toolbar */}
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-2.5 dark:border-amber-900/40 dark:bg-amber-950/20 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      Đánh dấu câu Tự luận:
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMarkLastQuestionsAsEssay(5)}
                        className="rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
                      >
                        5 câu cuối là TL
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkLastQuestionsAsEssay(10)}
                        className="rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
                      >
                        10 câu cuối là TL
                      </button>
                      {essayCount > 0 && (
                        <button
                          type="button"
                          onClick={handleClearAllEssay}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          Đưa hết về TN
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-amber-200/50 dark:border-amber-900/30 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                    <span>Dải từ câu</span>
                    <input
                      type="number"
                      min="1"
                      max={questions.length}
                      value={essayRangeFrom}
                      onChange={(e) => setEssayRangeFrom(Math.max(1, Math.min(questions.length, Number(e.target.value) || 1)))}
                      className="w-11 rounded border border-slate-300 bg-white py-0.5 text-center text-[11px] font-black dark:border-slate-700 dark:bg-slate-900"
                    />
                    <span>đến</span>
                    <input
                      type="number"
                      min="1"
                      max={questions.length}
                      value={essayRangeTo}
                      onChange={(e) => setEssayRangeTo(Math.max(1, Math.min(questions.length, Number(e.target.value) || 1)))}
                      className="w-11 rounded border border-slate-300 bg-white py-0.5 text-center text-[11px] font-black dark:border-slate-700 dark:bg-slate-900"
                    />
                    <span>·</span>
                    <input
                      type="number"
                      min="0.25"
                      max="50"
                      step="0.25"
                      value={essayRangePoints}
                      onChange={(e) => setEssayRangePoints(e.target.value)}
                      className="w-11 rounded border border-slate-300 bg-white py-0.5 text-center text-[11px] font-black dark:border-slate-700 dark:bg-slate-900"
                    />
                    <span>đ/câu</span>
                    <button
                      type="button"
                      onClick={handleApplyEssayRange}
                      className="rounded-md bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-500"
                    >
                      Áp dụng
                    </button>
                  </div>
                </div>

                <AnswerKeySheet
                  questions={questions}
                  onChooseAnswer={(questionIndex, answerIndex) => {
                    updateQuestion(questionIndex, { correctAnswer: answerIndex, isEssay: false, type: "single" });
                    setAnswerKeyPaste((currentText) => {
                      const lines = currentText ? currentText.split("\n") : [];
                      while (lines.length < questions.length) {
                        const idx = lines.length;
                        const existingKey = QUIZ_OPTION_KEYS[questions[idx]?.correctAnswer] || "A";
                        lines.push(`${idx + 1} ${existingKey}`);
                      }
                      lines[questionIndex] = `${questionIndex + 1} ${QUIZ_OPTION_KEYS[answerIndex] || "A"}`;
                      return lines.join("\n");
                    });
                  }}
                  onToggleEssay={handleToggleQuestionEssay}
                  onUpdatePoints={handleUpdateQuestionPoints}
                />
              </div>
            </>
          ) : (
            /* Manual quick mode */
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-black text-slate-900 dark:text-white">
                    Danh sách câu hỏi ({questions.length} câu)
                  </h3>
                  <p className="text-[10px] text-slate-400">Soạn nhanh nội dung & chọn đáp án đúng.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuestions((curr) => [...curr, createBlankQuestion()])}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Thêm câu
                </button>
              </div>

              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {questions.map((question, questionIndex) => (
                  <div
                    key={question.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-black text-white">
                          Câu {questionIndex + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleQuestionEssay(questionIndex)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            question.isEssay || question.type === "essay"
                              ? "bg-amber-500 text-white"
                              : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {question.isEssay || question.type === "essay" ? "Tự luận" : "Trắc nghiệm"}
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0.25"
                          max="100"
                          step="0.25"
                          value={question.points}
                          onChange={(e) => updateQuestion(questionIndex, { points: e.target.value })}
                          className="w-12 rounded border border-slate-300 bg-white px-1 py-0.5 text-center text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                        <button
                          type="button"
                          disabled={!courseId}
                          onClick={() => saveQuestionToBank(questionIndex)}
                          className="rounded px-2 py-1 text-[10px] font-bold text-blue-600 hover:bg-blue-50 disabled:opacity-40"
                        >
                          Lưu NH
                        </button>
                        <button
                          type="button"
                          disabled={questions.length === 1}
                          onClick={() => setQuestions((curr) => curr.filter((_, idx) => idx !== questionIndex))}
                          className="rounded p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <textarea
                      value={question.questionText}
                      onChange={(e) => updateQuestion(questionIndex, { questionText: e.target.value })}
                      rows={2}
                      placeholder={`Nội dung Câu ${questionIndex + 1}...`}
                      className="w-full resize-none rounded-lg border border-slate-200 bg-white p-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />

                    {!(question.isEssay || question.type === "essay") && (
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {question.options.map((option, optIdx) => {
                          const key = optionKeyAt(optIdx);
                          const active = question.correctAnswer === optIdx;
                          return (
                            <div
                              key={key}
                              className={`flex items-center gap-1.5 rounded-lg border p-1.5 ${
                                active
                                  ? "border-blue-500 bg-blue-50/70 dark:bg-sky-950/40"
                                  : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => updateQuestion(questionIndex, { correctAnswer: optIdx })}
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-black ${
                                  active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 text-slate-500"
                                }`}
                              >
                                {key}
                              </button>
                              <input
                                value={option}
                                onChange={(e) => updateOption(questionIndex, optIdx, e.target.value)}
                                placeholder={`Đáp án ${key}`}
                                className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {courseId && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                    <span>Ngân hàng câu hỏi khóa học</span>
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-black text-blue-700 dark:bg-sky-950 dark:text-sky-300">
                      {questionBank.length}
                    </span>
                  </div>
                  <QuestionBankSampler
                    courseId={courseId}
                    onAdd={(items) =>
                      setQuestions((curr) => [
                        ...curr.filter((q) => q.questionText.trim() || q.options.some((o) => o.trim())),
                        ...items.map((it) => ({ ...it, id: crypto.randomUUID() })),
                      ])
                    }
                  />
                </div>
              )}
            </div>
          )}

          {/* Action Bar */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
              <span>
                <b>{questions.length}</b> câu · <b>{timeLimit}</b> phút
                {quizMode === "paper" && (paperFile?.id ? " · Đã có PDF đề" : " · Chưa tải PDF đề")}
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={saving}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  Hủy
                </button>
              )}
              <button
                type="button"
                disabled={saving || uploadingPaper || uploadingSolution}
                onClick={() => handleSaveQuiz("DRAFT")}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition"
              >
                Lưu nháp
              </button>
              <button
                type="button"
                disabled={saving || uploadingPaper || uploadingSolution}
                onClick={() => handleSaveQuiz("PUBLISHED")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white shadow-sm shadow-blue-600/25 hover:bg-blue-700 disabled:opacity-50 transition"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{saving ? "Đang xuất bản..." : "Xuất bản ngay"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
