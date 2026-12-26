import { QuestionReportButton } from "../../learning/components/RecordReports";
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { enterAssessmentFullscreen, getFullscreenElement, toggleAssessmentFullscreen } from '../../../utils/assessmentDisplay.js';
import {
  FiClock,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiAlertCircle,
  FiAlertTriangle,
  FiFlag,
  FiMaximize,
  FiMinimize,
  FiSave,
  FiCheck,
  FiGrid,
  FiX,
  FiBookOpen,
  FiDownload,
  FiInfo,
} from 'react-icons/fi';
import RichMathText from '../../../components/common/RichMathText.jsx';
import Loading from '../../../components/Loading.jsx';
import { EmptyState, ErrorState, PermissionDeniedState } from '../../../components/common/StateView.jsx';
import EssayAnswerInput from '../components/EssayAnswerInput.jsx';
import { MOCK_STUDENT_QUIZ_PLAYER_DATA } from '../constants/mockQuizData.js';
import {
  fetchStudentQuizStart,
  saveQuizAttemptAnswer,
  submitQuizAttempt,
} from '../../api/lmsClient.js';

const MANUAL_GRADE_TYPES = new Set(['essay', 'translation']);

const isEssayQuestion = (question) => MANUAL_GRADE_TYPES.has(
  question?.questionType || question?.question_type || question?.type
);

const essayAnswerFor = (answers, questionId) => {
  const direct = answers?.[questionId];
  if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
    return {
      text: typeof direct.text === 'string' ? direct.text : '',
      notes: typeof direct.notes === 'string' ? direct.notes : '',
      attachments: Array.isArray(direct.attachments) ? direct.attachments : [],
    };
  }
  const scoped = answers?._essay?.byQuestion?.[questionId];
  if (scoped && typeof scoped === 'object') {
    return {
      text: typeof scoped.text === 'string' ? scoped.text : '',
      notes: typeof scoped.notes === 'string' ? scoped.notes : '',
      attachments: Array.isArray(scoped.attachments) ? scoped.attachments : [],
    };
  }
  return { text: typeof direct === 'string' ? direct : '', notes: '', attachments: [] };
};

const hasAnswerContent = (question, answers) => {
  if (isEssayQuestion(question)) {
    const essay = essayAnswerFor(answers, question.id);
    return Boolean(essay.text.trim() || essay.notes.trim() || essay.attachments.length > 0);
  }
  const answer = answers?.[question.id];
  return Array.isArray(answer) ? answer.length > 0 : Boolean(answer);
};

const localizedText = (item, showChinese, primaryKey = 'questionText', chineseKey = 'questionTextCn') => {
  if (!item) return '';
  const englishKey = `${primaryKey}En`;
  return showChinese
    ? (item[chineseKey] || item[primaryKey] || item[englishKey] || '')
    : (item[primaryKey] || item[chineseKey] || item[englishKey] || '');
};

const localizedOptionText = (option, showChinese) => (
  showChinese
    ? (option?.textCn || option?.text || option?.textEn || '')
    : (option?.text || option?.textCn || option?.textEn || '')
);

const hasChineseContent = (item) => {
  if (!item) return false;
  if (item.questionTextCn || item.passageTextCn) return true;
  const directOptions = item.options || item.answers || item.linkedOptions || [];
  if (directOptions.some((option) => option?.textCn)) return true;
  const children = item.questions || item.subQuestions || item.subItems || [];
  return children.some((child) => child?.questionTextCn
    || (child?.options || child?.answers || []).some((option) => option?.textCn));
};

export default function QuizPlayerPage() {
  const { courseId, classId, quizId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const backUrl = searchParams.get('backUrl') || searchParams.get('returnUrl');
  const requestedAttemptId = searchParams.get('attemptId') || null;
  const rawProfileId = searchParams.get('videoCourseProfileId');
  const initialNewAttemptRef = useRef(
    searchParams.get('newAttempt') === '1' || searchParams.get('newAttempt') === 'true'
  );
  const videoCourseProfileId = useMemo(() => {
    if (rawProfileId) return rawProfileId;
    if (backUrl) {
      const match = backUrl.match(/\/video-courses\/([^/?#]+)/);
      if (match) return decodeURIComponent(match[1]);
    }
    return null;
  }, [rawProfileId, backUrl]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [essayUploading, setEssayUploading] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showMobilePalette, setShowMobilePalette] = useState(false);
  const [passageCollapsed, setPassageCollapsed] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submitResult, setSubmitResult] = useState(null);
  const [canStartNewAttempt, setCanStartNewAttempt] = useState(false);

  // Core quiz and attempt states
  const [quiz, setQuiz] = useState(null);
  const [attemptId, setAttemptId] = useState(null);
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState({});
  const [currentItemIndex, setCurrentItemIndex] = useState(0);
  const [activeSubIndex, setActiveSubIndex] = useState(0);

  // Timer & Autosave
  const [timeLeft, setTimeLeft] = useState(3600);
  const [autosaveStatus, setAutosaveStatus] = useState('saved'); // 'saved' | 'saving' | 'local' | 'error'
  const [lastSavedTime, setLastSavedTime] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(getFullscreenElement()));
  const [tabViolations, setTabViolations] = useState(0);
  const [showViolationBanner, setShowViolationBanner] = useState(false);
  const [showChinese, setShowChinese] = useState(true);

  // Palette filter
  const [paletteFilter, setPaletteFilter] = useState('all'); // 'all' | 'unanswered' | 'flagged'

  const autosaveTimeoutRef = useRef(null);
  const answersRef = useRef({});
  const reviewSectionRef = useRef(null);
  const pickerSuppressUntilRef = useRef(0);

  // Flattened questions list for index-based palette and count
  const flattenedQuestions = useMemo(() => {
    const list = [];
    (quiz?.items || []).forEach((item, itemIdx) => {
      if (item.kind === 'reading_group') {
        (item.questions || item.subQuestions || []).forEach((sq, subIdx) => {
          list.push({
            id: sq.id || sq._localId || `rq-${itemIdx}-${subIdx}`,
            itemIdx,
            subIdx,
            kind: 'reading_sub',
            parentItem: item,
            question: sq,
            number: list.length + 1,
          });
        });
      } else if (item.kind === 'fill_blank_group') {
        (item.questions || item.subItems || []).forEach((subItem, subIdx) => {
          list.push({
            id: subItem.id || subItem._localId || `fb-${itemIdx}-${subIdx}`,
            itemIdx,
            subIdx,
            kind: 'fill_blank_sub',
            parentItem: item,
            question: subItem,
            number: list.length + 1,
          });
        });
      } else {
        list.push({
          id: item.id || `q-${itemIdx}`,
          itemIdx,
          subIdx: 0,
          kind: 'single_choice',
          parentItem: item,
          question: item,
          number: list.length + 1,
        });
      }
    });
    return list;
  }, [quiz?.items]);

  // Load quiz data on mount
  const loadQuiz = useCallback(({ newAttempt = false } = {}) => {
    let isMounted = true;
    setLoading(true);
    setLoadError(null);
    if (newAttempt) {
      setIsSubmitted(false);
      setSubmitResult(null);
      setCanStartNewAttempt(false);
      setAnswers({});
      answersRef.current = {};
      setFlagged({});
      setCurrentItemIndex(0);
      setActiveSubIndex(0);
      setShowChinese(true);
    }

    const targetAttemptId = newAttempt ? null : requestedAttemptId;
    fetchStudentQuizStart(quizId, {
      attemptId: targetAttemptId,
      newAttempt,
      videoCourseProfileId,
      backUrl,
    })
      .then((res) => {
        if (!isMounted) return;
        const data = res?.data || res;
        if (data && (data.quiz || data.title)) {
          const loadedQuiz = data.quiz || data;
          if (!loadedQuiz.items || loadedQuiz.items.length === 0) {
            setLoadError({
              type: 'empty',
              title: 'Đề thi chưa có câu hỏi',
              message: 'Nội dung đề thi này đang được cập nhật. Vui lòng quay lại sau.',
            });
            return;
          }
          setQuiz(loadedQuiz);
          setCanStartNewAttempt(Boolean(data.canStartNewAttempt));

          const attempt = data.attempt || {};
          const loadedAttemptId = attempt.id || `local-${quizId}`;
          setAttemptId(loadedAttemptId);

          // Restore answers from server + localStorage backup
          const localCache = localStorage.getItem(`csca_quiz_answers_${quizId}_${loadedAttemptId}`);
          let mergedAnswers = attempt.answers || {};
          if (attempt.status === 'in_progress' && localCache) {
            try {
              const parsed = JSON.parse(localCache);
              mergedAnswers = { ...mergedAnswers, ...parsed };
            } catch {
              // ignore
            }
          }
          // If result has review items, ensure student answers are merged into state
          if (data.result?.review && Array.isArray(data.result.review)) {
            data.result.review.forEach((r) => {
              if (r.studentAnswer !== undefined && r.studentAnswer !== null) {
                mergedAnswers[String(r.questionId)] = r.studentAnswer;
              }
            });
          }
          answersRef.current = mergedAnswers;
          setAnswers(mergedAnswers);

          // If attempt is already submitted OR result payload is present, display the result screen!
          const isOverdueUnsubmitted = Boolean(
            data.isOverdueUnsubmitted ||
            data.result?.isOverdueUnsubmitted ||
            data.quiz?.isOverdueUnsubmitted ||
            attempt.status === 'closed_unsubmitted'
          );

          const isAttemptSubmitted = Boolean(
            data.result ||
            attempt.status === 'submitted' ||
            isOverdueUnsubmitted ||
            (attempt.remainingSeconds !== undefined && attempt.remainingSeconds <= 0 && attempt.submittedAt)
          );

          if (isAttemptSubmitted) {
            const rawScore = Number(data.result?.score ?? attempt.score ?? 0);
            const rawMaxScore = Number(data.result?.maxScore ?? attempt.max_score ?? loadedQuiz.maxScore ?? 10);
            const passed = isOverdueUnsubmitted
              ? false
              : (data.result?.passed ?? (attempt.passed ?? (rawScore >= (loadedQuiz.passingScore || 6))));
            setIsSubmitted(true);
            setSubmitResult(data.result || {
              attemptId: loadedAttemptId,
              score: rawScore,
              maxScore: rawMaxScore,
              percentage: data.result?.percentage ?? (rawMaxScore > 0 ? Math.round((rawScore / rawMaxScore) * 100) : 0),
              passed,
              passingScore: loadedQuiz.passingScore || 6,
              reviewPolicy: loadedQuiz.reviewPolicy || 'after_submit',
              reviewAvailable: true,
              review: data.result?.review || [],
              solutionUrl: data.result?.solutionUrl || loadedQuiz.solutionUrl || null,
              paperUrl: loadedQuiz.paperUrl || null,
              isOverdueUnsubmitted,
              alreadySubmitted: true,
            });
            return;
          }

          // Set countdown for active/in-progress attempt
          if (attempt.remainingSeconds !== undefined && attempt.remainingSeconds !== null) {
            if (attempt.remainingSeconds <= 0) {
              setLoadError({
                type: 'expired',
                title: 'Bài thi đã hết thời gian làm bài',
                message: 'Lượt thi của bạn đã kết thúc. Bạn không thể tiếp tục làm bài.',
              });
              return;
            }
            setTimeLeft(Math.max(0, attempt.remainingSeconds));
          } else if (loadedQuiz.durationMinutes) {
            setTimeLeft(loadedQuiz.durationMinutes * 60);
          }
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        const status = err?.response?.status || err?.status;
        const code = err?.response?.data?.errorCode || err?.errorCode || err?.code;
        const msg = err?.response?.data?.message || err?.message || '';
        const opensAt = err?.response?.data?.opensAt || err?.details?.opensAt || null;

        if (status === 403 || code === 'FORBIDDEN' || msg.includes('permission') || msg.includes('enroll')) {
          setLoadError({
            type: 'permission',
            title: 'Truy cập bài thi bị từ chối',
            message: 'Bạn chưa ghi danh vào lớp học này hoặc không có quyền tham gia làm đề thi này.',
          });
        } else if (code === 'QUIZ_NOT_OPEN' || msg.includes('chưa mở') || msg.includes('chưa đến giờ')) {
          setLoadError({
            type: 'not_open',
            title: 'Chưa đến giờ làm bài thi nha! ⏰',
            message: msg || (opensAt ? `Bài kiểm tra chưa đến giờ mở đâu nè! ⏰ Bài thi sẽ bắt đầu lúc ${new Date(opensAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}. Bạn chuẩn bị ôn bài xíu rồi quay lại nhé! ✨` : 'Bài kiểm tra chưa đến giờ mở đâu nè! ⏰ Bạn vui lòng quay lại sau nha! ✨'),
          });
        } else if (status === 410 || code === 'EXPIRED' || code === 'QUIZ_CLOSED' || msg.includes('expired') || msg.includes('đã đóng') || msg.includes('hết hạn')) {
          setLoadError({
            type: 'expired',
            title: 'Bài kiểm tra đã đóng 🔒',
            message: msg || 'Thời hạn mở đề thi đã kết thúc. Vui lòng liên hệ giảng viên nếu bạn cần làm bù nhé!',
          });
        } else if (status === 404 || code === 'NOT_FOUND') {
          setLoadError({
            type: 'not_found',
            title: 'Không tìm thấy bài kiểm tra',
            message: 'Đề thi không tồn tại hoặc đã bị gỡ khỏi hệ thống.',
          });
        } else {
          // Mock content is reserved for explicit preview routes; localhost must expose real API failures.
          if (quizId === 'demo' || quizId === 'preview') {
            setQuiz(MOCK_STUDENT_QUIZ_PLAYER_DATA);
            setAttemptId(`local-preview-${quizId}`);
            answersRef.current = MOCK_STUDENT_QUIZ_PLAYER_DATA.savedAnswers || {};
            setAnswers(answersRef.current);
            setTimeLeft(MOCK_STUDENT_QUIZ_PLAYER_DATA.serverRemainingSeconds || 3600);
          } else {
            setLoadError({
              type: 'error',
              title: 'Lỗi tải bài kiểm tra',
              message: msg || 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
            });
          }
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [backUrl, quizId, requestedAttemptId, videoCourseProfileId]);

  useEffect(() => {
    const wantsNewAttempt = initialNewAttemptRef.current;
    if (wantsNewAttempt) {
      initialNewAttemptRef.current = false;
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('newAttempt');
      setSearchParams(nextParams, { replace: true });
    }
    return loadQuiz({ newAttempt: wantsNewAttempt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadQuiz]);

  useEffect(() => {
    setShowChinese(true);
  }, [quizId]);

  useEffect(() => () => {
    if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current);
  }, []);

  const handleAutoSubmitRef = useRef(null);
  const handleSelectAnswerRef = useRef(null);

  // Timer Countdown
  useEffect(() => {
    if (timeLeft <= 0 || isSubmitted) return;

    const interval = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          handleAutoSubmitRef.current?.();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [timeLeft, isSubmitted]);

  // Anti-cheating: Visibility and tab switch tracking
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && !isSubmitted) {
        if (Date.now() < pickerSuppressUntilRef.current) return;
        setTabViolations((prev) => {
          const updated = prev + 1;
          setShowViolationBanner(true);
          return updated;
        });
      }
    };

    const handleBeforeUnload = (e) => {
      if (!isSubmitted) {
        e.preventDefault();
        e.returnValue = 'Bạn có bài thi đang diễn ra, rời khỏi có thể mất bài làm.';
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isSubmitted]);

  // Fullscreen toggle helper
  const toggleFullscreen = toggleAssessmentFullscreen;

  useEffect(() => {
    const syncFullscreenState = () => setIsFullscreen(Boolean(getFullscreenElement()));
    syncFullscreenState();
    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState);
    };
  }, []);

  // Autosave answer change
  const triggerAutosave = useCallback(
    (questionId, value) => {
      const currentAnswers = { ...answersRef.current, [questionId]: value };
      answersRef.current = currentAnswers;

      // 1. Immediately save to localStorage
      try {
        const cacheKey = `csca_quiz_answers_${quizId}_${attemptId || 'active'}`;
        localStorage.setItem(cacheKey, JSON.stringify(currentAnswers));
        setAutosaveStatus('local');
      } catch {
        // ignore
      }

      // 2. Debounced API sync
      if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current);
      autosaveTimeoutRef.current = setTimeout(async () => {
        if (!attemptId) return;
        try {
          setAutosaveStatus('saving');
          await saveQuizAttemptAnswer(attemptId, {
            answers: currentAnswers,
            clientTimestamp: new Date().toISOString(),
          });
          setAutosaveStatus('saved');
          setLastSavedTime(new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        } catch (err) {
          console.warn('Autosave to server failed, retained locally in browser:', err);
          setAutosaveStatus('local');
        }
      }, 600);
    },
    [attemptId, quizId]
  );

  const handleSelectAnswer = (questionId, value) => {
    const nextAnswers = { ...answersRef.current, [questionId]: value };
    answersRef.current = nextAnswers;
    setAnswers(nextAnswers);
    triggerAutosave(questionId, value);
  };

  const handleToggleFlag = (questionId) => {
    setFlagged((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

  const formatTimer = (seconds) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Submission handler
  const handleAutoSubmit = () => {
    alert('Hết thời gian làm bài! Hệ thống đang tự động nộp bài làm của bạn.');
    executeSubmit();
  };

  const executeSubmit = async () => {
    setSubmitting(true);
    setShowSubmitModal(false);

    try {
      let result;
      if (attemptId && !attemptId.startsWith('local-')) {
        const currentAnswers = answersRef.current;
        const res = await submitQuizAttempt(attemptId, {
          answers: currentAnswers,
          clientTimestamp: new Date().toISOString(),
        });
        result = res?.data || res;
        localStorage.removeItem(`csca_quiz_answers_${quizId}_${attemptId}`);
      }

      if (!result) {
        // Fallback simulated evaluation for preview
        const currentAnswers = answersRef.current;
        let correctCount = 0;
        const objectiveQuestions = flattenedQuestions.filter((fq) => !isEssayQuestion(fq.question));
        objectiveQuestions.forEach((fq) => {
          const ans = currentAnswers[fq.id];
          const correct = fq.question.correctAnswer || fq.question.correctAnswerKey;
          if (ans && correct && ans === correct) {
            correctCount += 1;
          }
        });
        const score = Math.round((correctCount / Math.max(1, objectiveQuestions.length)) * 100) / 10;
        result = {
          attemptId: attemptId || 1,
          score,
          maxScore: 10,
          passingScore: quiz.passingScore || 60,
          passed: score >= ((quiz.passingScore || 60) / 10),
          reviewPolicy: quiz.reviewPolicy || 'after_submit',
          answers: currentAnswers,
        };
      }

      setSubmitResult(result);
      setIsSubmitted(true);
      if (typeof result.canStartNewAttempt === 'boolean') {
        setCanStartNewAttempt(result.canStartNewAttempt);
      } else {
        const closesAtValue = quiz.availableUntil || quiz.dueDate;
        const stillOpen = !closesAtValue || new Date(closesAtValue).getTime() > Date.now();
        const effectiveLimit = result.attemptLimit !== undefined ? result.attemptLimit : quiz.attemptLimit;
        const hasUnlimitedAttempts = effectiveLimit === null || effectiveLimit === undefined;
        setCanStartNewAttempt(
          Boolean(videoCourseProfileId)
            || Boolean(quiz.canReviewFreely)
            || (stillOpen && (hasUnlimitedAttempts || Number(result.attemptNumber || 1) < Number(effectiveLimit)))
        );
      }
    } catch (err) {
      console.error('Submit quiz failed:', err);
      const reason = err?.status === 400
        ? (err.message || 'Máy chủ từ chối dữ liệu bài làm.')
        : err?.status === 401 ? 'Phiên đăng nhập đã hết hạn.'
        : err?.status ? `Máy chủ trả về lỗi ${err.status}.` : 'Không nhận được xác nhận từ máy chủ.';
      alert(`Chưa xác nhận nộp bài. ${reason} Hãy giữ tab này và thử lại. Nếu lỗi tiếp diễn, báo giáo viên mã đề #${quizId}, lượt #${attemptId}.`);
    } finally {
      setSubmitting(false);
    }
  };

  // Statistics
  const answeredCount = useMemo(() => {
    return flattenedQuestions.filter((q) => hasAnswerContent(q.question, answers)).length;
  }, [flattenedQuestions, answers]);

  const flaggedCount = useMemo(() => {
    return Object.values(flagged).filter(Boolean).length;
  }, [flagged]);

  const unansweredCount = flattenedQuestions.length - answeredCount;

  const currentItem = quiz?.items?.[currentItemIndex];
  const currentItemHasChinese = hasChineseContent(currentItem);
  const quizHasChinese = (quiz?.items || []).some(hasChineseContent);

  // Jump to specific item and sub-index from palette
  const scrollPageTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleJumpToQuestion = (target) => {
    setCurrentItemIndex(target.itemIdx);
    setActiveSubIndex(target.subIdx);
    setPassageCollapsed(false);
    scrollPageTop();
  };

  const handlePrevItem = () => {
    setCurrentItemIndex((prev) => Math.max(0, prev - 1));
    setActiveSubIndex(0);
    setPassageCollapsed(false);
    scrollPageTop();
  };

  const handleNextItem = () => {
    setCurrentItemIndex((prev) => Math.min((quiz?.items?.length || 1) - 1, prev + 1));
    setActiveSubIndex(0);
    setPassageCollapsed(false);
    scrollPageTop();
  };

  useEffect(() => {
    handleAutoSubmitRef.current = handleAutoSubmit;
    handleSelectAnswerRef.current = handleSelectAnswer;
  });

  // Keyboard navigation A, B, C, D
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (isSubmitted || showSubmitModal) return;
      if (['input', 'textarea'].includes(e.target.tagName.toLowerCase())) return;

      const key = e.key.toUpperCase();
      if (['A', 'B', 'C', 'D', 'E', 'F'].includes(key) && currentItem?.kind === 'question') {
        const optionExists = currentItem.options?.some((o) => o.key === key);
        if (optionExists) {
          handleSelectAnswerRef.current?.(currentItem.id, key);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentItem, isSubmitted, showSubmitModal]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loading loading={true} fullScreen={false} text="Đang tải dữ liệu bài thi..." />
      </div>
    );
  }

  if (loadError) {
    const backPath = backUrl || ((courseId && classId)
      ? `/lms/courses/${courseId}/classes/${classId}/assignments`
      : '/lms/assignments');

    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <div className="max-w-lg w-full">
          {loadError.type === 'expired' ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-rose-100 dark:border-rose-900/60 p-8 shadow-2xl text-center space-y-5">
              <div className="w-16 h-16 rounded-3xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto text-3xl shadow-xs">
                📖
              </div>
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {loadError.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-sm mx-auto leading-relaxed">
                  {loadError.message}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => navigate(backPath)}
                  className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors"
                >
                  Quay lại danh sách bài tập
                </button>
                <button
                  type="button"
                  onClick={loadQuiz}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-colors shadow-sm flex items-center gap-1.5"
                >
                  <FiBookOpen className="text-sm" /> Xem đề & Tra cứu đáp án
                </button>
              </div>
            </div>
          ) : loadError.type === 'not_open' ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-sky-100 dark:border-sky-900/60 p-8 shadow-2xl text-center space-y-5">
              <div className="w-16 h-16 rounded-3xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center mx-auto text-3xl shadow-xs">
                ⏰
              </div>
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {loadError.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-sm mx-auto leading-relaxed">
                  {loadError.message}
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => navigate(backPath)}
                  className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors"
                >
                  Quay lại danh sách bài tập
                </button>
                <button
                  type="button"
                  onClick={loadQuiz}
                  className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs transition-colors shadow-sm"
                >
                  Thử lại
                </button>
              </div>
            </div>
          ) : loadError.type === 'permission' ? (
            <PermissionDeniedState
              title={loadError.title}
              message={loadError.message}
              redirectPath={backPath}
            />
          ) : loadError.type === 'not_found' || loadError.type === 'empty' ? (
            <EmptyState
              title={loadError.title}
              description={loadError.message}
              actionLabel="Về danh sách bài thi"
              actionTo={backPath}
            />
          ) : (
            <ErrorState
              title={loadError.title}
              message={loadError.message}
              onRetry={loadQuiz}
            />
          )}
        </div>
      </div>
    );
  }

  // POST-SUBMIT COMPLETION SCREEN
  if (isSubmitted && submitResult) {
    const isOverdue = Boolean(submitResult.isOverdueUnsubmitted);
    const isPassed = isOverdue ? false : (submitResult.passed ?? (submitResult.score >= (submitResult.passingScore || 6)));
    const reviewItems = Array.isArray(submitResult.review) ? submitResult.review : [];
    const closesAtValue = quiz.availableUntil || quiz.dueDate;
    const closesAt = closesAtValue ? new Date(closesAtValue) : null;
    const isClosed = Boolean(closesAt && !Number.isNaN(closesAt.getTime()) && closesAt.getTime() <= Date.now());
    const policyAllowsReview = quiz.reviewPolicy === 'after_submit'
      || (quiz.reviewPolicy === 'after_close' && isClosed);
    const showAnswers = Boolean(
      isOverdue
      || submitResult.reviewAvailable === true
      || reviewItems.length > 0
      || policyAllowsReview
    );
    const hasEssayQuestions = flattenedQuestions.some((fq) => isEssayQuestion(fq.question));
    const paperUrl = submitResult.paperUrl || quiz.paperUrl || null;
    const solutionUrl = submitResult.solutionUrl || quiz.solutionUrl || null;

    return (
      <div className="min-h-dvh bg-slate-50 px-3 py-6 pb-16 dark:bg-slate-950 sm:px-6 sm:py-10">
        <div className="max-w-4xl mx-auto space-y-6 sm:space-y-8">
          {/* Result Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-8 shadow-sm sm:shadow-xl text-center space-y-5">
            <div
              className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto text-3xl font-bold ${
                isOverdue
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                  : isPassed
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {isOverdue ? <FiBookOpen className="text-3xl" /> : isPassed ? '✓' : '!'}
            </div>

            <div>
              <span
                className={`text-xs font-bold uppercase tracking-wider ${
                  isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                }`}
              >
                {isOverdue ? 'Chế độ Ôn tập & Tra cứu đề thi (Quá hạn nộp bài)' : 'Kết quả bài thi'}
              </span>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                {quiz.title}
              </h1>
              {!isOverdue && (submitResult.attemptNumber || submitResult.submittedAt) && (
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  {submitResult.attemptNumber && (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      Lần làm #{submitResult.attemptNumber}
                    </span>
                  )}
                  {submitResult.submittedAt && (
                    <span>
                      Nộp lúc {new Date(submitResult.submittedAt).toLocaleString('vi-VN', {
                        timeZone: 'Asia/Ho_Chi_Minh',
                        hour: '2-digit',
                        minute: '2-digit',
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      })}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-center gap-8 py-4 border-y border-slate-100 dark:border-slate-800 max-w-md mx-auto">
              <div>
                <span className="text-xs text-slate-400">Tổng điểm</span>
                <p
                  className={`text-3xl font-black ${
                    isOverdue
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-blue-600 dark:text-blue-400'
                  }`}
                >
                  {submitResult.score}{' '}
                  <span className="text-sm font-medium text-slate-400">
                    / {submitResult.maxScore || 10} {isOverdue ? '(Chưa nộp)' : ''}
                  </span>
                </p>
              </div>
              <div className="w-px h-10 bg-slate-200 dark:bg-slate-800"></div>
              <div>
                <span className="text-xs text-slate-400">Trạng thái</span>
                <p
                  className={`text-lg font-bold ${
                    isOverdue
                      ? 'text-rose-600 dark:text-rose-400'
                      : isPassed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {isOverdue ? 'QUÁ HẠN NỘP BÀI' : isPassed ? 'ĐẠT YÊU CẦU' : 'CHƯA ĐẠT'}
                </p>
              </div>
            </div>

            {isOverdue && (
              <div className="p-4 bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-2xl text-left text-xs space-y-1.5 shadow-2xs">
                <div className="flex items-center gap-2 font-bold text-rose-800 dark:text-rose-300">
                  <FiInfo className="shrink-0 text-base" />
                  <span>Thông tin tra cứu đề & Đáp án chính thức</span>
                </div>
                <p className="text-rose-700 dark:text-rose-400 leading-relaxed text-[11px]">
                  Bài kiểm tra này đã kết thúc thời gian mở làm bài trực tuyến và chưa ghi nhận lượt nộp của bạn. Hệ thống đã mở toàn bộ đề thi, lời giải chi tiết và đáp án chuẩn để bạn tự do tra cứu, đối chiếu và ôn tập củng cố kiến thức bất kỳ lúc nào.
                </p>
              </div>
            )}

            {/* Quick Action: Download Paper or Solution if available */}
            {(paperUrl || solutionUrl) && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {paperUrl && (
                  <a
                    href={paperUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 transition shadow-2xs"
                  >
                    <FiDownload className="text-sm" /> Tải đề bài gốc (PDF/Tệp đính kèm)
                  </a>
                )}
                {solutionUrl && (
                  <a
                    href={solutionUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white transition shadow-2xs"
                  >
                    <FiDownload className="text-sm" /> Tải file Lời giải & Đáp án chính thức
                  </a>
                )}
              </div>
            )}

            {(!isOverdue || Boolean(videoCourseProfileId)) && canStartNewAttempt && (() => {
              const limitVal = submitResult.attemptLimit !== undefined ? submitResult.attemptLimit : quiz.attemptLimit;
              const usedVal = Number(submitResult.attemptNumber || 1);
              const remainingVal = (!requestedAttemptId && limitVal !== null && limitVal !== undefined)
                ? Math.max(0, Number(limitVal) - usedVal)
                : null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    enterAssessmentFullscreen();
                    if (requestedAttemptId) {
                      const nextParams = new URLSearchParams(searchParams);
                      nextParams.delete('attemptId');
                      setSearchParams(nextParams, { replace: true });
                    }
                    loadQuiz({ newAttempt: true });
                  }}
                  className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"
                >
                  {remainingVal !== null ? `Làm lại lượt thi (còn ${remainingVal} lượt)` : 'Làm thêm lượt thi'}
                </button>
              );
            })()}

            {/* Teacher Essay Evaluation Card */}
            {submitResult.essayGrade && (
              <div className="text-left bg-gradient-to-br from-indigo-50/90 via-purple-50/60 to-white dark:from-indigo-950/50 dark:via-purple-950/30 dark:to-slate-900 border border-indigo-200 dark:border-indigo-900/60 rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-100 dark:border-indigo-900/50 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-bold text-lg shadow-xs">
                      ✍️
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-2">
                        Kết quả & Đánh giá Tự luận của Giáo viên
                      </h3>
                      <p className="text-[11px] text-indigo-700 dark:text-indigo-400">
                        {submitResult.essayGrade.graderName ? `Giáo viên chấm: ${submitResult.essayGrade.graderName}` : 'Giáo viên bộ môn'}
                        {submitResult.essayGrade.gradedAt && (
                          <span className="ml-2 font-normal text-slate-500">
                            • Chấm lúc: {new Date(submitResult.essayGrade.gradedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  {typeof submitResult.essayGrade.score === 'number' && (
                    <div className="text-right">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block">Điểm tự luận</span>
                      <span className="px-3.5 py-1 rounded-xl text-sm font-black bg-indigo-600 text-white shadow-xs inline-block">
                        {submitResult.essayGrade.score} đ
                      </span>
                    </div>
                  )}
                </div>

                {submitResult.essayGrade.feedback && (
                  <div className="text-xs text-indigo-950 dark:text-indigo-200 space-y-1.5">
                    <span className="font-bold text-[10px] uppercase tracking-wider text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5">
                      💬 Nhận xét tổng quát toàn bài thi:
                    </span>
                    <div className="p-4 bg-white/95 dark:bg-slate-900/95 rounded-2xl border border-indigo-100 dark:border-indigo-900 text-slate-800 dark:text-slate-100 font-medium leading-relaxed shadow-2xs">
                      <RichMathText value={submitResult.essayGrade.feedback} />
                    </div>
                  </div>
                )}

                {Array.isArray(submitResult.essayGrade.attachments) && submitResult.essayGrade.attachments.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5">
                      📎 Tệp / Ảnh sửa bài giáo viên gửi kèm ({submitResult.essayGrade.attachments.length}):
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {submitResult.essayGrade.attachments.map((att, aIdx) => {
                        const url = att.url || `/api/assignments/submission-assets/${att.assetId}/access`;
                        const isImg = (att.name || '').match(/\.(jpe?g|png|webp|gif)$/i) || att.assetKind === 'image' || url.match(/\.(jpe?g|png|webp|gif)/i);
                        return (
                          <a
                            key={att.assetId || aIdx}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="group flex items-center gap-3 p-2.5 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 hover:border-indigo-400 hover:shadow-md transition shadow-2xs"
                          >
                            {isImg ? (
                              <img
                                src={url}
                                alt={att.name || 'Ảnh sửa bài'}
                                className="w-12 h-12 rounded-xl object-cover border border-slate-100 dark:border-slate-800 shrink-0 group-hover:scale-105 transition-transform"
                                loading="lazy"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center text-xl shrink-0">
                                📄
                              </div>
                            )}
                            <div className="min-w-0 flex-1 text-left">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate group-hover:text-indigo-600 transition-colors">
                                {att.name || `Tệp đính kèm ${aIdx + 1}`}
                              </p>
                              <p className="text-[10px] text-indigo-500 font-medium">Bấm để mở / tải về ↗</p>
                            </div>
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {!submitResult.essayGrade && hasEssayQuestions && !isOverdue && (
              <div className="text-left bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl p-4 space-y-1.5 shadow-2xs">
                <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-300 text-xs">
                  <span>⏳ Phần thi tự luận đang chờ Giáo viên chấm điểm</span>
                </div>
                <p className="text-amber-700 dark:text-amber-400 text-[11px] leading-relaxed">
                  Điểm số hiển thị phía trên là điểm phần câu hỏi trắc nghiệm khách quan. Sau khi giáo viên hoàn tất chấm bài tự luận, nhận xét chi tiết và tệp sửa bài sẽ được cập nhật đầy đủ tại đây!
                </p>
              </div>
            )}

            {quiz.reviewPolicy === 'after_close' && !showAnswers && (
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                🔒 Đáp án chi tiết và giải thích sẽ được hiển thị sau khi đề thi kết thúc hạn nộp.
              </p>
            )}

            {quiz.reviewPolicy === 'never' && (
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                🔒 Đề thi được thiết lập bảo mật: không hiển thị đáp án và lời giải chi tiết.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {showAnswers && (
                <button
                  type="button"
                  onClick={() => reviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
                >
                  <FiBookOpen className="text-sm" />
                  Xem đáp án & lời giải
                </button>
              )}
              <button
                type="button"
                onClick={() => (backUrl
                  ? navigate(backUrl, {
                      state: {
                        assessmentCompleted: true,
                        completedQuizId: String(quizId),
                      },
                    })
                  : courseId && classId
                    ? navigate(`/lms/courses/${courseId}/classes/${classId}/assignments`)
                    : navigate('/lms/assignments'))}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition-colors shadow-sm"
              >
                {backUrl?.includes('tab=history')
                  ? 'Quay lại lịch sử làm bài'
                  : backUrl?.startsWith('/lms/assignments')
                    ? 'Quay lại bài tập & kiểm tra'
                    : backUrl
                      ? 'Tiếp tục khóa học'
                      : 'Quay lại danh sách bài tập'}
              </button>
            </div>
          </div>

          {/* Detailed Question Review (if reviewPolicy allows) */}
          {showAnswers && (
            <div
              ref={reviewSectionRef}
              className="scroll-mt-6 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6 shadow-sm"
            >
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
                  {isOverdue ? (
                    <>
                      <FiBookOpen className="text-rose-500" />
                      Tra cứu Đề thi, Đáp án & Lời giải chi tiết
                    </>
                  ) : (
                    <>
                      <FiCheckCircle className="text-emerald-500" />
                      Đối chiếu đáp án & Lời giải chi tiết
                    </>
                  )}
                </h2>
                {quizHasChinese && (
                  <button
                    type="button"
                    onClick={() => setShowChinese((current) => !current)}
                    className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-blue-300 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {showChinese ? 'Tiếng Việt' : '中文'}
                  </button>
                )}
              </div>

              <div className="space-y-6">
                {flattenedQuestions.map((q, idx) => {
                  const reviewItem = Array.isArray(submitResult.review)
                    ? submitResult.review.find((r) =>
                        String(r.questionId) === String(q.id) ||
                        String(r.questionId) === String(q.question?.id) ||
                        Number(r.position) === (idx + 1)
                      )
                    : null;
                  const studentAns = answers[q.id] ?? answers[q.question?.id] ?? reviewItem?.studentAnswer;
                  const manualGrade = isEssayQuestion(q.question);
                  const essayAnswer = manualGrade ? essayAnswerFor(answers, q.id) : null;
                  const correctAns = reviewItem?.correctAnswer || q.question.correctAnswer || q.question.correctAnswerKey;
                  const isCorrect = isOverdue
                    ? null
                    : manualGrade
                    ? null
                    : (reviewItem && reviewItem.isCorrect !== undefined ? reviewItem.isCorrect : Boolean(studentAns && correctAns && studentAns === correctAns));
                  const explanation = reviewItem?.explanation || q.question.explanation;

                  // Resolve student essay content & attachments from all available sources
                  const essayText = (typeof studentAns === 'object' && studentAns?.text)
                    ? studentAns.text
                    : (essayAnswer?.text || (typeof studentAns === 'string' ? studentAns : ''));

                  const essayAttachments = [
                    ...(essayAnswer?.attachments || []),
                    ...(Array.isArray(studentAns?.attachments) ? studentAns.attachments : []),
                    ...(Array.isArray(submitResult?.essay?.byQuestion?.[q.id]?.attachments) ? submitResult.essay.byQuestion[q.id].attachments : []),
                  ].filter((att, aIdx, self) => self.findIndex((t) => (t.assetId || t.id) === (att.assetId || att.id)) === aIdx);

                  const isEssayGraded = manualGrade && (
                    reviewItem?.isGraded ||
                    reviewItem?.earnedPoints !== undefined ||
                    Boolean(submitResult?.essayGrade?.gradesByQuestion?.[String(q.id)]) ||
                    Boolean(submitResult?.essayGrade?.score !== undefined)
                  );
                  const earnedEssayPoints = reviewItem?.earnedPoints ?? submitResult?.essayGrade?.gradesByQuestion?.[String(q.id)]?.score ?? 0;
                  const essayFeedback = reviewItem?.essayFeedback || submitResult?.essayGrade?.gradesByQuestion?.[String(q.id)]?.feedback || null;
                  const teacherCorrectionAttachments = reviewItem?.teacherAttachments || submitResult?.essayGrade?.gradesByQuestion?.[String(q.id)]?.attachments || [];

                  return (
                    <div
                      key={q.id}
                      className={`p-5 rounded-2xl border transition-all ${
                        isOverdue
                          ? 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40'
                          : manualGrade
                          ? isEssayGraded
                            ? 'border-indigo-200 dark:border-indigo-950/60 bg-indigo-50/15 dark:bg-indigo-950/10'
                            : 'border-amber-200 dark:border-amber-950/60 bg-amber-50/20 dark:bg-amber-950/10'
                          : isCorrect
                          ? 'border-emerald-200 dark:border-emerald-950/60 bg-emerald-50/20 dark:bg-emerald-950/10'
                          : 'border-red-200 dark:border-red-950/60 bg-red-50/20 dark:bg-red-950/10'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-xs text-slate-600 dark:text-slate-300">Câu {idx + 1}</span>
                          {!isOverdue && videoCourseProfileId && Number(attemptId) > 0 && (
                            <QuestionReportButton
                              attemptId={attemptId}
                              questionId={reviewItem?.questionId || q.id}
                              number={idx + 1}
                            />
                          )}
                        </div>
                        {isOverdue ? (
                          manualGrade ? (
                            <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              [Tự luận] Chưa nộp bài ({q.points || 1} đ)
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                              Đáp án chuẩn: {correctAns || '—'} (+{q.points || 1} đ)
                            </span>
                          )
                        ) : manualGrade ? (
                          isEssayGraded ? (
                            <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                              Đã chấm: {earnedEssayPoints}/{q.points || reviewItem?.points || 1} đ
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              Chờ giáo viên chấm
                            </span>
                          )
                        ) : isCorrect ? (
                          <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            ✓ Đúng (+{reviewItem?.earnedPoints ?? q.points ?? 1} đ)
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">
                            ✕ Sai (0 đ)
                          </span>
                        )}
                      </div>

                      <div className="text-sm font-medium text-slate-800 dark:text-slate-100 mb-4 leading-relaxed">
                        <RichMathText value={localizedText(q.question, showChinese)} />
                      </div>

                      {(q.question.imageUrl || reviewItem?.imageUrl) && (
                        <div className="mb-4 max-w-md rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white p-2">
                          <img
                            src={q.question.imageUrl || reviewItem?.imageUrl}
                            alt="Hình minh họa câu hỏi"
                            className="max-h-60 mx-auto object-contain"
                            loading="lazy"
                          />
                        </div>
                      )}

                      {manualGrade && isOverdue && (
                        <div className="mb-4 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                          <FiInfo className="text-base text-slate-500 shrink-0" />
                          <span>Câu hỏi tự luận: Chưa ghi nhận bài làm trực tuyến của bạn. Bạn hãy đối chiếu hướng dẫn giải chi tiết bên dưới nhé.</span>
                        </div>
                      )}

                      {manualGrade && !isOverdue && (
                        <div className="mb-4 space-y-3 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-white/70 dark:bg-slate-950/40 p-4">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                              Bài làm đã nộp của bạn
                            </span>
                            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-200">
                              {essayText || 'Không có nội dung văn bản.'}
                            </p>
                          </div>
                          {essayAttachments.length > 0 && (
                            <div className="space-y-2 pt-1 border-t border-amber-100 dark:border-amber-900/40">
                              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                Ảnh / Tệp bài làm bạn đã đính kèm ({essayAttachments.length}):
                              </span>
                              <div className="flex flex-wrap gap-2.5">
                                {essayAttachments.map((attachment) => {
                                  const url = attachment.url || `/api/assignments/submission-assets/${attachment.assetId}/access`;
                                  const isImg = (attachment.name || '').match(/\.(jpe?g|png|webp|gif)$/i) || attachment.assetKind === 'image' || url.match(/\.(jpe?g|png|webp|gif)/i);
                                  return (
                                    <a
                                      key={attachment.assetId || attachment.id}
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="group relative flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 text-xs font-semibold text-blue-600 hover:border-blue-400 dark:hover:border-blue-600 transition-all shadow-xs"
                                    >
                                      {isImg ? (
                                        <img
                                          src={url}
                                          alt={attachment.name || 'Ảnh bài làm'}
                                          className="w-12 h-12 object-cover rounded-lg border border-slate-100 dark:border-slate-800"
                                          loading="lazy"
                                        />
                                      ) : (
                                        <span className="w-12 h-12 flex items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-600 text-lg">📄</span>
                                      )}
                                      <div className="pr-2 text-left">
                                        <p className="max-w-[150px] truncate font-medium text-slate-700 dark:text-slate-200">{attachment.name || `Tệp ${attachment.assetId}`}</p>
                                        <p className="text-[10px] text-blue-500 group-hover:underline">Xem / Tải ảnh</p>
                                      </div>
                                    </a>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Display teacher feedback & correction files if graded */}
                      {manualGrade && !isOverdue && isEssayGraded && (
                        <div className="space-y-3 mb-4">
                          {essayFeedback && (
                            <div className="p-4 rounded-2xl bg-purple-50/80 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-900/60 text-xs text-purple-950 dark:text-purple-200 space-y-1.5 shadow-xs">
                              <span className="font-bold uppercase tracking-wider text-[10px] text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                                ✍️ Lời nhận xét & Chữa câu này của giáo viên:
                              </span>
                              <div className="text-sm text-purple-900 dark:text-purple-100 font-normal">
                                <RichMathText value={essayFeedback} />
                              </div>
                            </div>
                          )}

                          {Array.isArray(teacherCorrectionAttachments) && teacherCorrectionAttachments.length > 0 && (
                            <div className="p-3.5 rounded-2xl bg-purple-50/40 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/40 space-y-2">
                              <span className="text-[10px] font-bold uppercase tracking-wide text-purple-700 dark:text-purple-300 flex items-center gap-1">
                                📎 Tệp / Ảnh sửa bài của giáo viên ({teacherCorrectionAttachments.length}):
                              </span>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {teacherCorrectionAttachments.map((att, aIdx) => {
                                  const url = att.url || `/api/assignments/submission-assets/${att.assetId}/access`;
                                  const isImg = (att.name || '').match(/\.(jpe?g|png|webp|gif)$/i) || att.assetKind === 'image' || url.match(/\.(jpe?g|png|webp|gif)/i);
                                  return (
                                    <a
                                      key={att.assetId || aIdx}
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="group relative flex items-center gap-2.5 rounded-xl border border-purple-200 dark:border-purple-800 bg-white dark:bg-slate-900 p-2 text-xs font-semibold text-purple-700 hover:border-purple-400 dark:hover:border-purple-500 transition-all shadow-xs"
                                    >
                                      {isImg ? (
                                        <img
                                          src={url}
                                          alt={att.name || 'Ảnh sửa bài'}
                                          className="w-12 h-12 object-cover rounded-lg border border-purple-100 dark:border-purple-900"
                                          loading="lazy"
                                        />
                                      ) : (
                                        <span className="w-12 h-12 flex items-center justify-center rounded-lg bg-purple-50 dark:bg-purple-950 text-purple-600 text-lg">📄</span>
                                      )}
                                      <div className="pr-2 text-left min-w-0 flex-1">
                                        <p className="truncate font-medium text-slate-700 dark:text-slate-200">{att.name || `Tệp sửa bài ${aIdx + 1}`}</p>
                                        <p className="text-[10px] text-purple-500 group-hover:underline">Mở / Tải tệp</p>
                                      </div>
                                    </a>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Display options */}
                      {!manualGrade && (q.question.options || q.question.answers) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
                          {(q.question.options || q.question.answers).map((opt) => {
                            const isChosen = studentAns === opt.key;
                            const isActualCorrect = correctAns === opt.key;
                            return (
                              <div
                                key={opt.key}
                                className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                                  isActualCorrect
                                    ? 'border-emerald-500 bg-emerald-100/60 dark:bg-emerald-950/60 font-bold text-emerald-900 dark:text-emerald-200'
                                    : !isOverdue && isChosen
                                    ? 'border-red-400 bg-red-100/60 dark:bg-red-950/60 text-red-900 dark:text-red-200 line-through'
                                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                <span className={`font-bold ${isActualCorrect ? 'text-emerald-700 dark:text-emerald-300' : ''}`}>
                                  {isActualCorrect ? '✓ ' : ''}{opt.key}.
                                </span>
                                <RichMathText value={localizedOptionText(opt, showChinese)} />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Explanation */}
                      {explanation ? (
                        <div className="p-3.5 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                          <span className="font-bold uppercase tracking-wide text-[10px] text-blue-700 dark:text-blue-300">
                            💡 {manualGrade ? 'Hướng dẫn giải / Đáp án mẫu:' : 'Lời giải chi tiết:'}
                          </span>
                          <div>
                            <RichMathText value={explanation} />
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200">
                          <span className="font-bold">
                            {manualGrade ? 'Chưa có hướng dẫn giải cho câu tự luận này.' : `Đáp án đúng: ${correctAns || '—'}.`}
                          </span>{' '}
                          Giáo viên chưa cập nhật lời giải chi tiết cho câu này.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const progressPercent = Math.round((answeredCount / Math.max(1, flattenedQuestions.length)) * 100);
  const isLastItem = currentItemIndex >= Math.max(0, (quiz?.items?.length || 1) - 1);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 dark:bg-slate-950">
      {/* Sticky Header with Timer, Progress & Submit */}
      <header
        className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            {backUrl && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Bạn có chắc muốn tạm dừng bài thi để quay lại bài giảng video?")) {
                    navigate(backUrl);
                  }
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Quay lại bài giảng video"
                aria-label="Quay lại bài giảng video"
              >
                <FiChevronLeft size={16} />
                <span className="hidden sm:inline">Bài học</span>
              </button>
            )}
            <span className="hidden shrink-0 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-700 dark:bg-blue-950 dark:text-blue-300 sm:inline-flex">
              {quiz.activityScope === 'session'
                ? 'Bài trên lớp'
                : quiz.activityScope === 'homework'
                ? 'Bài tập về nhà'
                : 'Bài kiểm tra'}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100 sm:text-base">
                {quiz.title}
              </h1>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 sm:hidden">
                <span className="tabular-nums font-medium">{answeredCount}/{flattenedQuestions.length} đã làm</span>
                <span>·</span>
                <span className={autosaveStatus === 'saving' ? 'text-blue-600' : 'text-emerald-600 dark:text-emerald-400'}>
                  {autosaveStatus === 'saving' ? 'Đang lưu...' : 'Đã lưu'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {/* Desktop Autosave status indicator */}
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              {autosaveStatus === 'saving' ? (
                <span className="flex items-center gap-1 text-blue-600">
                  <FiSave className="animate-spin" size={12} /> Đang lưu...
                </span>
              ) : autosaveStatus === 'saved' ? (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <FiCheck size={12} /> {lastSavedTime ? `Đã lưu lúc ${lastSavedTime}` : 'Đã lưu'}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-amber-600">
                  <FiSave size={12} /> Đã lưu máy
                </span>
              )}
            </div>

            {/* Countdown Timer */}
            <div
              className={`flex h-9 items-center gap-1 rounded-xl border px-2.5 font-mono text-xs font-bold tabular-nums transition-colors sm:gap-1.5 sm:px-3 sm:text-sm ${
                timeLeft <= 300
                  ? 'border-red-600 bg-red-600 text-white'
                  : 'border-amber-300/90 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
              }`}
            >
              <FiClock size={14} className="shrink-0" />
              <span>{formatTimer(timeLeft)}</span>
            </div>

            {/* Desktop Fullscreen Toggle (hidden on mobile where native browser scroll is better) */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 lg:inline-flex"
              title={isFullscreen ? 'Thoát toàn màn hình' : 'Mở toàn màn hình'}
              aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Mở toàn màn hình'}
            >
              {isFullscreen ? <FiMinimize size={15} /> : <FiMaximize size={15} />}
            </button>

            {/* Submit Button */}
            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              disabled={submitting || essayUploading}
              className="inline-flex h-9 items-center justify-center rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-emerald-700 active:scale-[0.97] disabled:opacity-50"
            >
              {essayUploading ? 'Đang tải...' : 'Nộp bài'}
            </button>
          </div>
        </div>
        {/* Slim progress bar */}
        <div className="h-0.5 w-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full bg-blue-600 transition-[width] duration-300 ease-out dark:bg-sky-400"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      {/* Cheating / Tab Switching Warning Banner */}
      {showViolationBanner && (
        <div className="bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 sm:px-4">
          <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 leading-snug">
              <FiAlertCircle size={15} className="shrink-0" />
              <span>Cảnh báo: Bạn vừa rời màn hình làm bài ({tabViolations} lần). Vui lòng tập trung làm bài!</span>
            </span>
            <button
              type="button"
              onClick={() => setShowViolationBanner(false)}
              className="shrink-0 rounded-lg bg-slate-950/15 px-2.5 py-1 font-bold hover:bg-slate-950/25"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}

      {/* Main Examination Layout — Normal Document Flow for Reliable Mobile Touch Scroll */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-3 pb-24 sm:px-5 sm:py-5 lg:pb-8">
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12 lg:gap-5">
          {/* Left / Center: Question Paper Workspace */}
          <div className="flex flex-col justify-between space-y-5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6 lg:col-span-8 lg:min-h-[480px]">
          {currentItem ? (
            <div className="space-y-4 flex-1">
              {/* Question Item Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 dark:bg-blue-950/80 dark:text-blue-300">
                    {currentItem.kind === 'reading_group'
                      ? 'Nhóm Đọc hiểu'
                      : currentItem.kind === 'fill_blank_group'
                      ? 'Nhóm Điền từ'
                      : `Câu ${currentItemIndex + 1}`}
                  </span>
                  <span className="text-xs font-medium tabular-nums text-slate-400">
                    / {quiz.items.length} mục
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Show exactly one language at a time; Chinese is the default. */}
                  {currentItemHasChinese && (
                    <button
                      type="button"
                      onClick={() => setShowChinese((current) => !current)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600 transition hover:border-blue-300 hover:text-blue-600 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {showChinese ? 'Tiếng Việt' : '中文'}
                    </button>
                  )}

                  {/* Flag button */}
                  {currentItem.kind === 'question' && (
                    <button
                      type="button"
                      onClick={() => handleToggleFlag(currentItem.id)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition active:scale-95 ${
                        flagged[currentItem.id]
                          ? 'border-amber-400 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <FiFlag size={13} className={flagged[currentItem.id] ? 'fill-current' : ''} />
                      <span>{flagged[currentItem.id] ? 'Đã cắm cờ' : 'Cắm cờ'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 1. SINGLE CHOICE OR ESSAY QUESTION VIEW */}
              {currentItem.kind === 'question' && (
                <div className="space-y-4">
                  {/* Statement */}
                  <div className="text-[15px] font-medium leading-relaxed text-slate-900 dark:text-slate-100 sm:text-base">
                    <RichMathText value={localizedText(currentItem, showChinese)} />
                  </div>

                  {/* Optional Image */}
                  {currentItem.imageUrl && (
                    <div className="my-2 overflow-hidden rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800">
                      <img src={currentItem.imageUrl} alt="Hình minh họa" className="mx-auto max-h-72 w-full object-contain" />
                    </div>
                  )}

                  {/* Answer workspace */}
                  {isEssayQuestion(currentItem) ? (
                    <EssayAnswerInput
                      key={currentItem.id}
                      questionId={currentItem.id}
                      value={essayAnswerFor(answers, currentItem.id)}
                      onChange={(value) => handleSelectAnswer(currentItem.id, value)}
                      onUploadingChange={setEssayUploading}
                      onPickerOpen={() => {
                        pickerSuppressUntilRef.current = Date.now() + 180_000;
                      }}
                    />
                  ) : (
                  <div className="grid grid-cols-1 gap-2.5 pt-1 md:grid-cols-2">
                    {(currentItem.options || currentItem.answers || []).map((opt) => {
                      const isSelected = answers[currentItem.id] === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => handleSelectAnswer(currentItem.id, opt.key)}
                          aria-pressed={isSelected}
                          className={`flex min-h-[54px] w-full items-start gap-3 rounded-xl border p-3.5 text-left text-sm transition-[background-color,border-color,box-shadow,transform] duration-150 ease-out active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50/80 font-medium text-blue-950 ring-1 ring-blue-500/30 dark:border-blue-500 dark:bg-blue-950/45 dark:text-blue-50'
                              : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                              isSelected
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {opt.key}
                          </span>
                          <div className="min-w-0 flex-1 leading-relaxed">
                            <RichMathText value={localizedOptionText(opt, showChinese)} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  )}
                </div>
              )}

              {/* 2. READING PASSAGE GROUP VIEW */}
              {currentItem.kind === 'reading_group' && (
                <div className="space-y-5">
                  {/* Shared Passage — natural scroll on mobile + collapsible toggle, bounded scroll on desktop */}
                  <div className="space-y-3 rounded-2xl border border-purple-200/90 bg-purple-50/40 p-4 dark:border-purple-900/50 dark:bg-purple-950/20 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-800 dark:text-purple-300">
                        <FiBookOpen size={14} /> Đoạn văn đọc hiểu
                      </span>
                      <button
                        type="button"
                        onClick={() => setPassageCollapsed((prev) => !prev)}
                        className="rounded-lg border border-purple-200 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-purple-700 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-300 lg:hidden"
                      >
                        {passageCollapsed ? 'Mở đoạn văn' : 'Thu gọn'}
                      </button>
                    </div>
                    {!passageCollapsed && (
                      <>
                        <div className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 sm:text-sm lg:max-h-80 lg:overflow-y-auto lg:pr-2">
                          <RichMathText value={localizedText(currentItem, showChinese, 'passageText', 'passageTextCn')} />
                        </div>
                        {currentItem.passageImageUrl && (
                          <img
                            src={currentItem.passageImageUrl}
                            alt="Hình đoạn văn"
                            className="mx-auto max-h-60 rounded-lg border border-slate-200 dark:border-slate-700"
                          />
                        )}
                      </>
                    )}
                  </div>

                  {/* Sub-questions List */}
                  <div className="space-y-6 divide-y divide-slate-100 dark:divide-slate-800">
                    {(currentItem.questions || currentItem.subQuestions || []).map((subQ, subIdx) => {
                      const subId = subQ.id || subQ._localId || `rq-${currentItemIndex}-${subIdx}`;
                      return (
                        <div key={subId} className="space-y-3 pt-4 first:pt-0">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-blue-600 dark:text-blue-300">
                              Câu {subIdx + 1}:
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleFlag(subId)}
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs transition ${
                                flagged[subId] ? 'bg-amber-50 text-amber-500 dark:bg-amber-950/50' : 'text-slate-400 hover:text-slate-600'
                              }`}
                              title="Đánh dấu"
                              aria-label={`Đánh dấu câu ${subIdx + 1}`}
                            >
                              <FiFlag size={13} className={flagged[subId] ? 'fill-current' : ''} />
                            </button>
                          </div>

                          <div className="text-[15px] font-medium leading-relaxed text-slate-800 dark:text-slate-100 sm:text-sm">
                            <RichMathText value={localizedText(subQ, showChinese)} />
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {(subQ.options || subQ.answers || []).map((opt) => {
                              const isSelected = answers[subId] === opt.key;
                              return (
                                <button
                                  key={opt.key}
                                  type="button"
                                  onClick={() => handleSelectAnswer(subId, opt.key)}
                                  aria-pressed={isSelected}
                                  className={`flex min-h-[48px] w-full items-start gap-2.5 rounded-xl border p-3 text-left text-sm transition-[background-color,border-color,transform] duration-150 active:scale-[0.99] sm:text-xs ${
                                    isSelected
                                      ? 'border-blue-600 bg-blue-50 font-semibold text-blue-950 ring-1 ring-blue-500/30 dark:border-blue-500 dark:bg-blue-950/45 dark:text-blue-100'
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  <span
                                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                      isSelected
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                    }`}
                                  >
                                    {opt.key}
                                  </span>
                                  <div className="min-w-0 flex-1 leading-relaxed">
                                    <RichMathText value={localizedOptionText(opt, showChinese)} />
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. FILL BLANK GROUP VIEW */}
              {currentItem.kind === 'fill_blank_group' && (
                <div className="space-y-5">
                  {/* Shared Cloze Passage / Notes */}
                  <div className="space-y-3 rounded-2xl border border-emerald-200/90 bg-emerald-50/40 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20 sm:p-5">
                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      Đoạn văn điền từ
                    </span>
                    <div className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 sm:text-sm">
                      <RichMathText value={localizedText(currentItem, showChinese, 'passageText', 'passageTextCn')} />
                    </div>

                    {/* Word pool A-F */}
                    <div className="border-t border-emerald-200/70 pt-3 dark:border-emerald-900/50">
                      <span className="mb-2 block text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                        Kho từ chọn:
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {(currentItem.linkedOptions || []).map((opt) => (
                          <div
                            key={opt.key}
                            className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-900 shadow-sm dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
                          >
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                              {opt.key}
                            </span>
                            <span>{localizedOptionText(opt, showChinese)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Blanks inputs */}
                  <div className="space-y-3">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Chọn đáp án cho từng chỗ trống:
                    </span>
                    {(currentItem.questions || currentItem.subItems || []).map((subItem, idx) => {
                      const subId = subItem.id || subItem._localId || `fb-${currentItemIndex}-${idx}`;
                      return (
                        <div
                          key={subId}
                          className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40 sm:flex-row sm:items-center"
                        >
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                              #{idx + 1}
                            </span>
                            <span className="leading-snug">
                              {localizedText(subItem, showChinese) || `Chỗ trống [${idx + 1}]`}
                            </span>
                          </div>

                          <div className="w-full sm:w-auto">
                            <select
                              value={answers[subId] || ''}
                              onChange={(e) => handleSelectAnswer(subId, e.target.value)}
                              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:min-h-[38px] sm:w-auto sm:text-xs"
                            >
                              <option value="">-- Chọn từ --</option>
                              {(currentItem.linkedOptions || []).map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.key}. {localizedOptionText(opt, showChinese)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-20 text-center text-slate-400">Không tìm thấy nội dung câu hỏi.</div>
          )}

          {/* Desktop Bottom Pagination Bar (Mobile uses fixed thumb-friendly bar below) */}
          <div className="hidden items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800 lg:flex">
            <button
              type="button"
              disabled={currentItemIndex === 0}
              onClick={handlePrevItem}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-700 transition hover:bg-slate-50 active:scale-[0.98] disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FiChevronLeft size={15} /> Mục trước
            </button>

            <button
              type="button"
              disabled={isLastItem}
              onClick={handleNextItem}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.98] disabled:opacity-40"
            >
              Mục tiếp <FiChevronRight size={15} />
            </button>
          </div>
        </div>

        {/* Right Sidebar: Desktop-only Sticky Palette Grid */}
        <aside className="hidden space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-[76px] lg:col-span-4 lg:block">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Bảng câu hỏi ({flattenedQuestions.length})
            </h3>
            <span className="text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {answeredCount}/{flattenedQuestions.length} đã làm
            </span>
          </div>

          {/* Progress Bar */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* Filters */}
          <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-950">
            {[
              { key: 'all', label: `Tất cả (${flattenedQuestions.length})` },
              { key: 'unanswered', label: `Chưa làm (${unansweredCount})` },
              { key: 'flagged', label: `Cắm cờ (${flaggedCount})` },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setPaletteFilter(f.key)}
                className={`flex-1 rounded-lg py-1.5 transition-colors ${
                  paletteFilter === f.key
                    ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-800 dark:text-blue-300'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Question Grid */}
          <div className="grid max-h-72 grid-cols-5 gap-2 overflow-y-auto pr-1">
            {flattenedQuestions
              .filter((q) => {
                if (paletteFilter === 'unanswered') return !hasAnswerContent(q.question, answers);
                if (paletteFilter === 'flagged') return Boolean(flagged[q.id]);
                return true;
              })
              .map((q) => {
                const hasAnswer = hasAnswerContent(q.question, answers);
                const isFlagged = Boolean(flagged[q.id]);
                const isCurrent =
                  currentItemIndex === q.itemIdx &&
                  (q.kind === 'single_choice' || activeSubIndex === q.subIdx);

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleJumpToQuestion(q)}
                    className={`relative flex h-10 items-center justify-center rounded-xl text-xs font-bold tabular-nums transition active:scale-95 ${
                      isCurrent
                        ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/40'
                        : hasAnswer
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                    }`}
                  >
                    {q.number}
                    {isFlagged && (
                      <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500" />
                    )}
                  </button>
                );
              })}
          </div>

          {/* Palette Legend */}
          <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-blue-600" /> Đang làm
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded border border-emerald-500 bg-emerald-100 dark:bg-emerald-950" /> Đã trả lời
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-slate-200 dark:bg-slate-800" /> Chưa làm
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-amber-500" /> Đã cắm cờ
            </div>
          </div>
        </aside>
        </div>
      </main>

      {/* Mobile Fixed Thumb Navigation Bar */}
      <nav
        aria-label="Điều hướng câu hỏi"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 px-3 pt-2.5 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 lg:hidden"
        style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto grid max-w-lg grid-cols-3 items-center gap-2">
          <button
            type="button"
            disabled={currentItemIndex === 0}
            onClick={handlePrevItem}
            className="inline-flex h-11 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition active:scale-[0.97] disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <FiChevronLeft size={16} />
            <span>Trước</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMobilePalette(true)}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 transition active:scale-[0.97] dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
            aria-label="Mở bảng danh sách câu hỏi"
          >
            <FiGrid size={14} className="shrink-0 text-blue-600 dark:text-sky-400" />
            <span className="tabular-nums">
              {currentItemIndex + 1}/{quiz.items.length}
            </span>
          </button>

          {isLastItem ? (
            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              disabled={submitting || essayUploading}
              className="inline-flex h-11 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-sm transition active:scale-[0.97] disabled:opacity-50"
            >
              <FiCheckCircle size={15} />
              <span>Nộp bài</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleNextItem}
              className="inline-flex h-11 items-center justify-center gap-1 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white shadow-sm transition active:scale-[0.97]"
            >
              <span>Tiếp</span>
              <FiChevronRight size={16} />
            </button>
          )}
        </div>
      </nav>

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-md w-full p-6 space-y-5 text-center">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950 text-emerald-600 flex items-center justify-center mx-auto text-2xl">
              <FiCheckCircle size={28} />
            </div>

            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Xác nhận nộp bài thi
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Sau khi nộp, bạn sẽ không thể thay đổi đáp án đã chọn.
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Số câu đã hoàn thành:</span>
                <span className="font-bold text-emerald-600">{answeredCount} / {flattenedQuestions.length}</span>
              </div>
              {unansweredCount > 0 && (
                <div className="flex justify-between text-amber-600">
                  <span>Số câu chưa trả lời:</span>
                  <span className="font-bold">{unansweredCount}</span>
                </div>
              )}
              {flaggedCount > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Số câu đã cắm cờ xem lại:</span>
                  <span className="font-bold text-amber-600">{flaggedCount}</span>
                </div>
              )}
            </div>

            {(() => {
              const essayQuestions = flattenedQuestions.filter((q) => isEssayQuestion(q.question));
              const missingEssay = essayQuestions.filter((q) => {
                const essay = essayAnswerFor(answers, q.id);
                return (essay.attachments?.length || 0) === 0 && !essay.text?.trim() && !essay.notes?.trim();
              });
              if (missingEssay.length === 0) return null;
              return (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl text-left text-xs space-y-1.5 shadow-xs">
                  <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                    <FiAlertTriangle className="shrink-0 text-base text-amber-600" />
                    <span>Lưu ý quan trọng: Chưa nộp ảnh tự luận!</span>
                  </div>
                  <p className="text-amber-700 dark:text-amber-400 leading-relaxed text-[11px]">
                    Bạn có <strong>{missingEssay.length} câu tự luận</strong> (Câu {missingEssay.map((q) => q.number).join(', ')}) chưa đính kèm ảnh bài làm hoặc nội dung tự luận. Sau khi nộp bài, bạn sẽ <strong>không thể bổ sung ảnh hoặc sửa bài làm</strong> được nữa!
                  </p>
                </div>
              );
            })()}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                onClick={executeSubmit}
                disabled={submitting || essayUploading}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors shadow-sm disabled:opacity-50"
              >
                {submitting ? 'Đang nộp...' : essayUploading ? 'Đang tải ảnh...' : 'Xác nhận nộp'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Palette Bottom Sheet */}
      {showMobilePalette && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bảng câu hỏi"
          onClick={() => setShowMobilePalette(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4 lg:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82dvh] w-full max-w-md flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-slate-200 dark:bg-slate-700 sm:hidden" />

            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <FiGrid className="text-blue-600 dark:text-sky-400" /> Bảng câu hỏi ({flattenedQuestions.length})
                </h3>
                <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  Đã làm {answeredCount}/{flattenedQuestions.length} · Còn {unansweredCount} câu chưa làm
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMobilePalette(false)}
                aria-label="Đóng bảng câu hỏi"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FiX size={18} />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto px-5 pt-4">
              {/* Filters */}
              <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950">
                {[
                  { key: 'all', label: `Tất cả (${flattenedQuestions.length})` },
                  { key: 'unanswered', label: `Chưa làm (${unansweredCount})` },
                  { key: 'flagged', label: `Cắm cờ (${flaggedCount})` },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setPaletteFilter(f.key)}
                    className={`flex-1 rounded-lg py-1.5 transition-colors ${
                      paletteFilter === f.key
                        ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-800 dark:text-blue-300'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Question Grid (44px touch targets) */}
              <div className="grid grid-cols-5 gap-2 pb-2">
                {flattenedQuestions
                  .filter((q) => {
                    if (paletteFilter === 'unanswered') return !hasAnswerContent(q.question, answers);
                    if (paletteFilter === 'flagged') return Boolean(flagged[q.id]);
                    return true;
                  })
                  .map((q) => {
                    const hasAnswer = hasAnswerContent(q.question, answers);
                    const isFlagged = Boolean(flagged[q.id]);
                    const isCurrent =
                      currentItemIndex === q.itemIdx &&
                      (q.kind === 'single_choice' || activeSubIndex === q.subIdx);

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          handleJumpToQuestion(q);
                          setShowMobilePalette(false);
                        }}
                        className={`relative flex h-11 items-center justify-center rounded-xl text-xs font-bold tabular-nums transition active:scale-95 ${
                          isCurrent
                            ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/40'
                            : hasAnswer
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {q.number}
                        {isFlagged && (
                          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
