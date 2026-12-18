import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { quizManagementPath } from '../../teacher/utils/quizManagement';
import toast from 'react-hot-toast';
import {
  FiAlertCircle,
  FiArrowDown,
  FiArrowRight,
  FiArrowUp,
  FiCheckCircle,
  FiChevronDown,
  FiClipboard,
  FiCopy,
  FiEye,
  FiFileText,
  FiInfo,
  FiLayers,
  FiPlus,
  FiSave,
  FiTrash2,
  FiUpload,
} from 'react-icons/fi';
import QuestionEditor from './QuestionEditor.jsx';
import QuizReview from './QuizReview.jsx';
import ReadingPassageGroup from './ReadingPassageGroup.jsx';
import FillBlankGroup from './FillBlankGroup.jsx';
import PdfImportPanel from './pdf-import/PdfImportPanel.jsx';
import BulkTextQuestionModal from './BulkTextQuestionModal.jsx';
import CloneExistingQuizModal from './CloneExistingQuizModal.jsx';
import {
  createTeacherQuiz,
  fetchTeacherClassesLookup,
  fetchTeacherQuizEditor,
  publishTeacherQuiz,
  updateTeacherQuiz,
  updateTeacherQuizItems,
} from '../../api/lmsClient.js';
import { toVietnamDateTimeInput, vietnamDateTimeInputToIso } from '../utils/quizDateTime.js';
import {
  buildDeadlinePresets,
  formatClassSessionOption,
  pickPreferredSessionId,
} from '../../teacher/utils/deadlinePresets.js';

const editorDateFields = ['availableFrom', 'availableUntil', 'dueDate'];

const hydrateQuizForEditor = (quiz) =>
  editorDateFields.reduce(
    (result, field) => ({
      ...result,
      [field]: toVietnamDateTimeInput(quiz?.[field]),
    }),
    { ...quiz },
  );

const buildQuizPayload = (quiz) =>
  editorDateFields.reduce(
    (result, field) => ({
      ...result,
      [field]: vietnamDateTimeInputToIso(quiz?.[field]),
    }),
    { ...quiz },
  );

const createBlankQuiz = ({ classId = '', courseId = '', sessionId = '', scope = 'session' } = {}) => ({
  title: 'Đề thi mới',
  description: '',
  courseId: courseId ? String(courseId) : '',
  liveClassId: classId ? String(classId) : '',
  classSessionId: sessionId ? String(sessionId) : '',
  activityScope: scope === 'homework' ? 'homework' : 'session',
  durationMinutes: 45,
  passingScore: 60,
  attemptLimit: 1,
  attemptScorePolicy: 'best',
  availableFrom: '',
  availableUntil: '',
  dueDate: '',
  reviewPolicy: 'after_submit',
  shuffleQuestions: false,
  status: 'DRAFT',
  items: [],
});

export default function QuizEditorWorkspace({
  quizId: propQuizId = null,
  embedded = false,
  classes: providedClasses = null,
  classesLoading: providedClassesLoading = null,
  initialClassId = '',
  initialSessionId = '',
  initialScope = 'session',
  initialImportOpen = false,
  onSaved,
  onPublished,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [internalQuizId, setInternalQuizId] = useState(
    propQuizId && propQuizId !== 'new' ? String(propQuizId) : null,
  );
  useEffect(() => {
    setInternalQuizId(propQuizId && propQuizId !== 'new' ? String(propQuizId) : null);
  }, [propQuizId]);

  const activeQuizId = internalQuizId;
  const isNew = !activeQuizId;

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [banner, setBanner] = useState(null);
  const [localClassList, setLocalClassList] = useState([]);
  const [localClassesLoading, setLocalClassesLoading] = useState(providedClasses === null);
  const [isPdfImportOpen, setIsPdfImportOpen] = useState(false);
  const [isBulkPasteOpen, setIsBulkPasteOpen] = useState(false);
  const [isCloneModalOpen, setIsCloneModalOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const initialItemsSnapshotRef = useRef('');
  const initialImportTriggeredRef = useRef(false);

  const [quizMeta, setQuizMeta] = useState(() =>
    createBlankQuiz({
      classId: initialClassId,
      sessionId: initialSessionId,
      scope: initialScope,
    }),
  );
  const editorParams = new URLSearchParams(location.search);
  const fromSource = editorParams.get('source') === '1';
  const recordEditor = location.pathname.startsWith('/admin/video-courses/');
  const [activeTab, setActiveTab] = useState(() =>
    !embedded && !isNew && !initialImportOpen && editorParams.get('view') !== 'edit' ? 'review' : 'meta'
  );
  const [editingReview, setEditingReview] = useState(null);
  const reviewing = activeTab === 'review';
  const copyRequired = quizMeta.hasAttempts || quizMeta.status === 'ARCHIVED';
  const reviewPosition = useRef(null);
  useEffect(() => {
    if (!reviewing || loading || reviewPosition.current === null) return;
    const target = document.getElementById('review-item-' + reviewPosition.current);
    if (target) {
      target.scrollIntoView({ block: 'start' });
      reviewPosition.current = null;
    }
  }, [reviewing, loading, editingReview, quizMeta.items]);
  const managementPath = (quizId) => recordEditor
    ? (quizId ? '/admin/video-courses/quizzes/' + quizId : '/admin/video-courses')
    : quizManagementPath(location.pathname, {
    reuseId: editorParams.get('reuseId'),
    quizId, classId: initialClassId, source: fromSource, record: editorParams.get('delivery') === 'record',
  });
  const [selectedItemIndex, setSelectedItemIndex] = useState(0);

  // Sync optional initialImportOpen when switching mode inside TeacherCreateStudioPage
  useEffect(() => {
    if (initialImportOpen && !initialImportTriggeredRef.current && isNew) {
      initialImportTriggeredRef.current = true;
      setActiveTab('questions');
      setIsPdfImportOpen(true);
    } else if (!initialImportOpen) {
      initialImportTriggeredRef.current = false;
    }
  }, [initialImportOpen, isNew]);

  useEffect(() => {
    if (providedClasses !== null) return undefined;
    let isMounted = true;
    setLocalClassesLoading(true);
    fetchTeacherClassesLookup()
      .then((res) => {
        if (!isMounted) return;
        const classes = res?.data || res || [];
        if (Array.isArray(classes)) setLocalClassList(classes);
      })
      .catch((error) => {
        console.warn('Cannot load assigned teacher classes:', error);
        if (isMounted) {
          setLocalClassList([]);
          setBanner({
            type: 'error',
            message: 'Không thể tải danh sách lớp được phân công. Vui lòng tải lại trang.',
          });
        }
      })
      .finally(() => {
        if (isMounted) setLocalClassesLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [providedClasses]);

  const classList = providedClasses ?? localClassList;
  const classesLoading = providedClassesLoading ?? localClassesLoading;

  const availableClasses = useMemo(
    () =>
      classList.filter(
        (item) => item.status === 'active' || String(item.id) === String(quizMeta.liveClassId),
      ),
    [classList, quizMeta.liveClassId],
  );

  // Auto-select single active class or match initialClassId on new quiz
  useEffect(() => {
    if (!isNew || classesLoading || availableClasses.length === 0) return;
    setQuizMeta((prev) => {
      if (prev.liveClassId) {
        const matched = availableClasses.find((item) => String(item.id) === String(prev.liveClassId));
        if (matched && (!prev.courseId || !prev.classSessionId)) {
          return {
            ...prev,
            courseId: prev.courseId || String(matched.courseId || ''),
            classSessionId: prev.classSessionId || pickPreferredSessionId(matched.sessions),
          };
        }
        return prev;
      }
      const preferred = initialClassId
        ? availableClasses.find((item) => String(item.id) === String(initialClassId))
        : availableClasses.length === 1
        ? availableClasses[0]
        : null;
      if (!preferred) return prev;
      return {
        ...prev,
        courseId: String(preferred.courseId || ''),
        liveClassId: String(preferred.id),
        classSessionId:
          initialSessionId && preferred.sessions?.some((s) => String(s.id) === String(initialSessionId))
            ? String(initialSessionId)
            : pickPreferredSessionId(preferred.sessions),
      };
    });
  }, [availableClasses, classesLoading, initialClassId, initialSessionId, isNew]);

  const selectedClass = useMemo(
    () => classList.find((item) => String(item.id) === String(quizMeta.liveClassId)) || null,
    [classList, quizMeta.liveClassId],
  );
  const sessionList = useMemo(() => selectedClass?.sessions || [], [selectedClass]);
  const selectedSession = useMemo(
    () => sessionList.find((s) => String(s.id) === String(quizMeta.classSessionId)) || null,
    [quizMeta.classSessionId, sessionList],
  );
  const deadlinePresets = useMemo(
    () => buildDeadlinePresets(selectedSession),
    [selectedSession],
  );

  // Load real quiz editor data when editing an existing quiz
  useEffect(() => {
    if (isNew || !activeQuizId) return undefined;
    let isMounted = true;
    setLoading(true);
    setLoadError('');
    fetchTeacherQuizEditor(activeQuizId)
      .then((res) => {
        if (!isMounted) return;
        const data = res?.data || res;
        if (data && (data.title || data.items)) {
          const hydrated = hydrateQuizForEditor(data);
          initialItemsSnapshotRef.current = JSON.stringify(hydrated.items || []);
          setQuizMeta(hydrated);
          if (hydrated.availableFrom || hydrated.availableUntil) {
            setShowAdvanced(true);
          }
          setBanner({
            type: 'info',
            message: hydrated.hasAttempts
              ? 'Đề đã có lượt làm. Bạn chỉ có thể xem câu hỏi, sửa tiêu đề và mô tả, tăng số lượt hoặc gia hạn thời gian.'
              : `Đã tải đề #${activeQuizId}.`,
          });
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setLoadError(err?.message || `Không thể tải đề #${activeQuizId} từ máy chủ LMS.`);
        setBanner({
          type: 'error',
          message: err?.message || `Không thể tải đề #${activeQuizId}. Đã khóa lưu để tránh ghi đè dữ liệu.`,
        });
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [activeQuizId, isNew]);

  const handleImportedItems = (importedItems) => {
    if (!importedItems || !importedItems.length) return;
    const nextStartIndex = quizMeta.items.length;
    setQuizMeta((prev) => ({
      ...prev,
      items: [...prev.items, ...importedItems],
    }));
    setActiveTab('questions');
    setSelectedItemIndex(nextStartIndex);
    setBanner({
      type: 'success',
      message: `Đã nhập thành công ${importedItems.length} mục vào đề. Kiểm tra lại và bấm Xuất bản khi sẵn sàng.`,
    });
  };

  const handleAddItem = (kind) => {
    let newItem;
    if (kind === 'question' || kind === 'essay') {
      const isEssay = kind === 'essay';
      newItem = {
        id: `q-${Date.now()}`,
        kind: 'question',
        questionType: isEssay ? 'essay' : 'single_choice',
        questionText: '',
        questionTextCn: '',
        questionTextEn: '',
        answers: [
          { text: 'Lựa chọn A', textCn: '', textEn: '', imageUrl: '' },
          { text: 'Lựa chọn B', textCn: '', textEn: '', imageUrl: '' },
          { text: 'Lựa chọn C', textCn: '', textEn: '', imageUrl: '' },
          { text: 'Lựa chọn D', textCn: '', textEn: '', imageUrl: '' },
        ],
        correctAnswer: isEssay ? null : 'A',
        explanation: '',
        explanationCn: '',
        points: 1,
        difficulty: 'medium',
      };
    } else if (kind === 'reading_group') {
      newItem = {
        id: `rg-${Date.now()}`,
        kind: 'reading_group',
        passageText: '### Đoạn văn đọc hiểu mới...',
        passageImageUrl: '',
        questions: [
          {
            id: `sq-${Date.now()}-1`,
            subQuestionNumber: 1,
            questionText: 'Câu hỏi đọc hiểu 1...',
            questionTextCn: '',
            answers: [
              { text: 'Lựa chọn A', textCn: '', imageUrl: '' },
              { text: 'Lựa chọn B', textCn: '', imageUrl: '' },
            ],
            correctAnswer: 'A',
            points: 1,
            difficulty: 'medium',
            explanation: '',
          },
        ],
      };
    } else {
      newItem = {
        id: `fbg-${Date.now()}`,
        kind: 'fill_blank_group',
        clozeMode: 'sentences',
        passageText: 'Nước đá ___ tan thành nước lỏng.',
        passageImageUrl: '',
        linkedOptions: [
          { key: 'A', text: 'nhiệt độ', textCn: '温度' },
          { key: 'B', text: 'thể tích', textCn: '体积' },
        ],
        questions: [
          {
            id: `fbi-${Date.now()}-1`,
            subQuestionNumber: 1,
            questionText: 'Nước đá ___ tan thành nước lỏng.',
            correctAnswerKey: 'A',
            points: 1,
            difficulty: 'medium',
            explanation: '',
          },
        ],
      };
    }

    const nextIdx = quizMeta.items.length;
    setQuizMeta((prev) => ({
      ...prev,
      items: [...prev.items, newItem],
    }));
    setSelectedItemIndex(nextIdx);
    setActiveTab('questions');
  };

  const handleRemoveItem = (index) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa mục này?')) return;
    setQuizMeta((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index),
    }));
    if (selectedItemIndex >= index && selectedItemIndex > 0) {
      setSelectedItemIndex(selectedItemIndex - 1);
    }
  };

  const handleMoveItem = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= quizMeta.items.length) return;
    setQuizMeta((prev) => {
      const items = [...prev.items];
      const temp = items[index];
      items[index] = items[targetIndex];
      items[targetIndex] = temp;
      return { ...prev, items };
    });
    setSelectedItemIndex(targetIndex);
  };

  const handleUpdateCurrentItem = useCallback(
    (updatedData) => {
      setQuizMeta((prev) => {
        const items = [...prev.items];
        items[selectedItemIndex] = {
          ...items[selectedItemIndex],
          ...updatedData,
        };
        return { ...prev, items };
      });
      setBanner({
        type: 'success',
        message: 'Đã cập nhật nội dung câu hỏi vào bản soạn thảo.',
      });
    },
    [selectedItemIndex],
  );

  const reportValidationError = (message, targetTab = null) => {
    setBanner({ type: 'error', message });
    toast.error(message);
    if (targetTab) setActiveTab(targetTab);
    return false;
  };

  const validateQuiz = ({ requireTarget = false } = {}) => {
    if (loadError) {
      return reportValidationError('Không thể lưu vì dữ liệu đề chưa tải thành công.');
    }
    if (!quizMeta.title.trim()) {
      return reportValidationError('Vui lòng nhập tiêu đề đề thi.', 'meta');
    }
    if (!Number.isInteger(Number(quizMeta.durationMinutes)) || Number(quizMeta.durationMinutes) < 1 || Number(quizMeta.durationMinutes) > 240) {
      return reportValidationError('Thời lượng làm bài phải từ 1 đến 240 phút.', 'meta');
    }
    if (!Number.isFinite(Number(quizMeta.passingScore)) || Number(quizMeta.passingScore) < 0 || Number(quizMeta.passingScore) > 100) {
      return reportValidationError('Điểm đạt phải nằm trong khoảng 0 đến 100%.', 'meta');
    }
    if (!Number.isInteger(Number(quizMeta.attemptLimit)) || Number(quizMeta.attemptLimit) < 1 || Number(quizMeta.attemptLimit) > 5) {
      return reportValidationError('Số lượt làm tối đa phải từ 1 đến 5.', 'meta');
    }
    if (requireTarget && (!quizMeta.courseId || !quizMeta.liveClassId || !quizMeta.classSessionId)) {
      return reportValidationError('Vui lòng chọn lớp học và buổi học áp dụng trước khi xuất bản.', 'meta');
    }
    if (quizMeta.availableFrom && quizMeta.availableUntil) {
      const availableFrom = vietnamDateTimeInputToIso(quizMeta.availableFrom);
      const availableUntil = vietnamDateTimeInputToIso(quizMeta.availableUntil);
      if (!availableFrom || !availableUntil || new Date(availableFrom) > new Date(availableUntil)) {
        return reportValidationError('Thời gian đóng đề phải sau thời gian bắt đầu mở đề.', 'meta');
      }
    }
    if (requireTarget && quizMeta.activityScope === 'homework') {
      const dueDate = vietnamDateTimeInputToIso(quizMeta.dueDate);
      if (!dueDate || new Date(dueDate).getTime() <= Date.now()) {
        return reportValidationError('Bài tập về nhà cần có hạn nộp ở tương lai.', 'meta');
      }
    }
    if (quizMeta.items.length === 0) {
      return reportValidationError('Đề thi cần ít nhất 1 câu hỏi hoặc nhóm bài tập.', 'questions');
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!validateQuiz()) return;

    let metadataSaved = false;
    try {
      setSaving(true);
      setBanner(null);
      const payload = buildQuizPayload(quizMeta);

      if (isNew) {
        const res = await createTeacherQuiz(payload);
        const saved = res?.data || res;
        const newId = saved?.id;
        toast.success('Đã lưu bản nháp đề thi!');
        setBanner({ type: 'success', message: 'Đã tạo mới và lưu bản nháp thành công!' });
        if (newId) {
          if (embedded) {
            setInternalQuizId(String(newId));
          } else {
            navigate(managementPath(newId), { replace: true });
          }
        }
        onSaved?.(saved);
      } else {
        const response = await updateTeacherQuiz(activeQuizId, payload);
        metadataSaved = true;
        const currentItemsSnapshot = JSON.stringify(quizMeta.items || []);
        const itemsChanged = currentItemsSnapshot !== initialItemsSnapshotRef.current;
        if (quizMeta.items?.length && (!quizMeta.hasAttempts || itemsChanged)) {
          await updateTeacherQuizItems(activeQuizId, quizMeta.items);
          initialItemsSnapshotRef.current = currentItemsSnapshot;
        }
        const savedQuiz = response?.data || response;
        if (savedQuiz?.id) {
          setQuizMeta((current) => ({
            ...current,
            ...hydrateQuizForEditor(savedQuiz),
            hasAttempts: current.hasAttempts ?? Boolean(savedQuiz.hasAttempts),
            items: current.items,
          }));
        }
        toast.success(`Đã lưu thay đổi đề #${activeQuizId}`);
        setBanner({ type: 'success', message: `Đã đồng bộ thay đổi đề #${activeQuizId}.` });
        onSaved?.(savedQuiz);
      }
    } catch (err) {
      const msg = metadataSaved
        ? 'Cấu hình đã lưu, nhưng nội dung câu hỏi chưa đồng bộ được.'
        : (err?.message || 'Không thể lưu thay đổi lên máy chủ.');
      toast.error(msg);
      setBanner({ type: 'error', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!validateQuiz({ requireTarget: true })) return;

    try {
      setSaving(true);
      const payload = buildQuizPayload(quizMeta);
      let response;
      if (!isNew && activeQuizId) {
        await updateTeacherQuiz(activeQuizId, payload);
        if (quizMeta.items?.length) await updateTeacherQuizItems(activeQuizId, quizMeta.items);
        response = await publishTeacherQuiz(activeQuizId);
      } else {
        response = await createTeacherQuiz({ ...payload, status: 'PUBLISHED' });
      }
      const publishedQuiz = response?.data || response;
      if (publishedQuiz?.id) {
        setInternalQuizId(String(publishedQuiz.id));
      }
      setQuizMeta((prev) => ({
        ...prev,
        ...(publishedQuiz?.id ? hydrateQuizForEditor(publishedQuiz) : {}),
        items: prev.items,
        status: 'PUBLISHED',
      }));
      toast.success('Đã xuất bản đề thi thành công!');
      setBanner({
        type: 'success',
        message: `Đã xuất bản “${publishedQuiz?.title || quizMeta.title}” cho học viên làm bài.`,
      });
      onPublished?.(publishedQuiz);
    } catch (err) {
      const msg = err?.message || 'Không thể xuất bản đề. Hãy kiểm tra lớp, buổi học và câu hỏi.';
      toast.error(msg);
      setBanner({ type: 'error', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const currentItem = quizMeta.items[selectedItemIndex];
  const saveReviewItem = async (index, updated) => {
    if (saving || loading || loadError) return;
    if (!updated && !window.confirm('Xóa mục này khỏi đề và lưu ngay?')) return;
    const items = updated
      ? quizMeta.items.map((item, i) => i === index ? updated : item)
      : quizMeta.items.filter((_, i) => i !== index);
    try {
      setSaving(true);
      if (copyRequired) {
        const response = await createTeacherQuiz({
          ...buildQuizPayload(quizMeta), items, status: 'DRAFT',
          title: (quizMeta.title || '').slice(0, 180) + ' (Bản sửa)',
        });
        const draft = response.data;
        if (!draft?.id) throw new Error('Không nhận được mã bản nháp.');
        const hydrated = hydrateQuizForEditor(draft);
        initialItemsSnapshotRef.current = JSON.stringify(hydrated.items);
        setQuizMeta(hydrated);
        navigate(quizManagementPath(location.pathname, {
          classId: draft.liveClassId, quizId: draft.id, record: !draft.liveClassId, reuseId: editorParams.get('reuseId'),
        }));
        toast.success(editorParams.get('reuseId')
          ? 'Đã lưu bản sửa. Quay lại tab lấy học liệu để xác nhận sao chép sang lớp mới.'
          : 'Đã lưu vào bản nháp mới. Đề gốc vẫn giữ nguyên.');
        onSaved?.(draft, { originalId: activeQuizId, draftId: draft.id });
      } else {
        const response = await updateTeacherQuizItems(activeQuizId, items);
        const savedItems = response.data?.items || items;
        initialItemsSnapshotRef.current = JSON.stringify(savedItems);
        setQuizMeta(prev => ({ ...prev, items: savedItems }));
        toast.success(updated ? 'Đã lưu câu hỏi' : 'Đã xóa khỏi đề');
        onSaved?.(response.data);
      }
      reviewPosition.current = Math.min(index, items.length - 1);
      setSelectedItemIndex(reviewPosition.current);
      setEditingReview(null);
    } catch (error) {
      toast.error(error.message || 'Không thể lưu câu hỏi. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };
  const questionCount = quizMeta.items.reduce(
    (total, item) => total + (item.kind === 'question' ? 1 : Array.isArray(item.questions) ? item.questions.length : 0),
    0,
  );
  const maxScore = quizMeta.items.reduce((total, item) => {
    if (item.kind === 'question') return total + (Number(item.points) || 0);
    return total + (item.questions || []).reduce((sum, question) => sum + (Number(question.points) || 0), 0);
  }, 0);
  const targetReady = recordEditor || Boolean(quizMeta.courseId && quizMeta.liveClassId && quizMeta.classSessionId);
  const scheduleReady = quizMeta.activityScope !== 'homework' || Boolean(quizMeta.dueDate);

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      {!embedded && (
        <a
          href="/lms/quizzes/gallery"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          <FiEye size={13} />
          <span className="hidden sm:inline">Mẫu công thức</span>
        </a>
      )}
      {isNew && (
        <button
          type="button"
          onClick={() => setIsCloneModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <FiCopy size={13} />
          <span className="hidden sm:inline">Nhân bản đề cũ</span>
        </button>
      )}
      {!quizMeta.hasAttempts && <>
      <button
        type="button"
        onClick={() => setIsBulkPasteOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300"
      >
        <FiClipboard size={13} />
        Dán Word/Text
      </button>
      <button
        type="button"
        onClick={() => setIsPdfImportOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 transition hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-300"
      >
        <FiUpload size={13} />
        Import PDF/DOCX
      </button>
      </>}
      <button
        type="button"
        onClick={handleSaveDraft}
        disabled={saving || loading || Boolean(loadError)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
      >
        <FiSave size={13} />
        {saving ? 'Đang lưu...' : isNew ? 'Lưu nháp' : 'Lưu thay đổi'}
      </button>
      {(!recordEditor || (quizMeta.status !== 'PUBLISHED' && quizMeta.liveClassId)) && <button
        type="button"
        onClick={handlePublish}
        disabled={saving || loading || Boolean(loadError)}
        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-1.5 text-xs font-black text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-50"
      >
        <FiCheckCircle size={13} />
        {quizMeta.status === 'PUBLISHED' ? 'Cập nhật đã xuất bản' : 'Xuất bản ngay'}
      </button>}
    </div>
  );

  return (
    <div className={embedded ? 'space-y-4' : 'min-h-screen bg-transparent pb-14'}>
      {/* Standalone Top Header (only when opened as dedicated /edit or /new route) */}
      {!embedded && (
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/92 px-4 py-3 shadow-xs backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/95 sm:px-6">
          <div className="mx-auto flex max-w-screen-2xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (editingReview === null || window.confirm('Bỏ thay đổi chưa lưu và quay lại danh sách?')) navigate(managementPath());
                }}
                disabled={saving}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                title="Quay lại danh sách bài tập của lớp"
              >
                ←
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                    {fromSource ? 'Đề gốc · Lớp nguồn' : reviewing ? 'Xem tổng quan' : 'Soạn Quiz chi tiết'}
                  </span>
                  <span className="text-xs text-slate-400">
                    {isNew ? 'Tạo mới' : `#${activeQuizId}`}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      quizMeta.status === 'PUBLISHED'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {quizMeta.status === 'PUBLISHED' ? 'Đã xuất bản' : quizMeta.status === 'ARCHIVED' ? 'Đã lưu trữ' : 'Bản nháp'}
                  </span>
                </div>
                <h1 className="truncate text-base font-black text-slate-950 dark:text-white mt-0.5">
                  {quizMeta.title || 'Đề thi mới'}
                </h1>
              </div>
            </div>
            {reviewing ? (
              <button type="button" disabled={saving || loading || !!loadError || editingReview !== null}
                onClick={() => setActiveTab('meta')}
                className="shrink-0 rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">
                Sửa đề
              </button>
            ) : actionButtons}
          </div>
        </header>
      )}

      <div className={embedded ? 'space-y-4' : 'mx-auto max-w-screen-2xl px-4 sm:px-6 pt-5 space-y-4'}>
        {reviewing && !loadError && (loading ? <p className="text-slate-500">Đang tải đề…</p> :
          <QuizReview quiz={quizMeta} count={questionCount} score={maxScore}
            editing={editingReview} saving={saving} copyRequired={copyRequired}
            setEditing={(index) => {
              reviewPosition.current = index ?? editingReview;
              setEditingReview(index);
            }}
            onChange={saveReviewItem} />
        )}
        {/* Feedback Banner */}
        {banner && (!reviewing || loadError) && (
          <div
            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-medium ${
              banner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                : banner.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                : 'border-blue-200 bg-blue-50 text-blue-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {banner.type === 'success' ? (
                <FiCheckCircle size={14} className="shrink-0 text-emerald-600" />
              ) : banner.type === 'error' ? (
                <FiAlertCircle size={14} className="shrink-0 text-rose-600" />
              ) : (
                <FiInfo size={14} className="shrink-0 text-blue-600" />
              )}
              <span>{banner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {/* Unified Step Bar + Inline Readiness Pills */}
        {!reviewing && (
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {!embedded && !isNew && (
              <button type="button" disabled={saving} onClick={() => {
                reviewPosition.current = selectedItemIndex;
                setActiveTab('review');
              }} className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                Xem tổng quan
              </button>
            )}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setActiveTab('meta')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  activeTab === 'meta'
                    ? 'bg-white text-blue-700 shadow-2xs dark:bg-slate-800 dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                1. Thông tin & Lớp học
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('questions')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  activeTab === 'questions'
                    ? 'bg-white text-blue-700 shadow-2xs dark:bg-slate-800 dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                2. Câu hỏi & Nhóm bài tập ({questionCount})
              </button>
            </div>

            {/* Compact Status Pills (replaces bulky 4 KPI cards) */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <span
                className={`rounded-full px-2.5 py-0.5 ${
                  targetReady && scheduleReady
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                }`}
              >
                {recordEditor ? 'Đã gắn với bài học' : targetReady && scheduleReady ? '✓ Đủ lớp & lịch' : '○ Chọn lớp & buổi'}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {questionCount} câu · {Math.round(maxScore * 100) / 100}đ
              </span>
            </div>
          </div>

          {embedded && actionButtons}
        </div>
        )}

        {/* TAB 1: CLEAN 2-COLUMN METADATA & CLASS TARGETS */}
        {activeTab === 'meta' && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)] items-start">
            {/* Card trái: Tiêu đề, Hình thức, Mô tả */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <h2 className="text-sm font-black text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
                Thông tin đề kiểm tra
              </h2>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Tiêu đề đề thi <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={quizMeta.title}
                  onChange={(e) => setQuizMeta({ ...quizMeta, title: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  placeholder="Ví dụ: Đề khảo sát tuần 4 — Hàm số & Đồ thị"
                />
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Hình thức làm bài
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setQuizMeta({ ...quizMeta, activityScope: 'session' })}
                    className={`rounded-xl border p-3 text-left transition ${
                      quizMeta.activityScope === 'session'
                        ? 'border-blue-500 bg-blue-50/90 text-blue-950 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-100'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60'
                    }`}
                  >
                    <b className="block text-xs">Làm trong buổi học</b>
                    <span className="mt-0.5 block text-[10px] opacity-75">Mở theo khung giờ buổi học đã chọn.</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuizMeta({ ...quizMeta, activityScope: 'homework' })}
                    className={`rounded-xl border p-3 text-left transition ${
                      quizMeta.activityScope === 'homework'
                        ? 'border-emerald-500 bg-emerald-50/90 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60'
                    }`}
                  >
                    <b className="block text-xs">Bài tập về nhà (BTVN)</b>
                    <span className="mt-0.5 block text-[10px] opacity-75">Mở ngay sau xuất bản và có hạn nộp.</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Hướng dẫn học viên <span className="font-normal text-slate-400">(tùy chọn)</span>
                </label>
                <textarea
                  value={quizMeta.description}
                  onChange={(e) => setQuizMeta({ ...quizMeta, description: e.target.value })}
                  rows={3}
                  className="w-full resize-none rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  placeholder="Lưu ý làm bài, thời gian mở, quy định nộp ảnh tự luận..."
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {!quizMeta.hasAttempts && <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('questions');
                      setIsBulkPasteOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300 transition"
                  >
                    <FiClipboard size={13} /> Dán Word / Text
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('questions');
                      setIsPdfImportOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-700 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-300 transition"
                  >
                    <FiUpload size={13} /> Import PDF / DOCX
                  </button>
                </div>}
                <button
                  type="button"
                  onClick={() => setActiveTab('questions')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white hover:bg-blue-700 transition shadow-xs"
                >
                  <span>Tiếp tục soạn câu hỏi ({questionCount})</span>
                  <FiArrowRight size={13} />
                </button>
              </div>
            </section>

            {/* Card phải: Lớp học, Buổi học, Hạn nộp & Cài đặt nâng cao */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <h2 className="text-sm font-black text-slate-900 dark:text-white">
                  Lớp áp dụng & Thời gian
                </h2>
                {selectedClass?.courseTitle && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300 truncate max-w-[180px]">
                    {selectedClass.courseTitle}
                  </span>
                )}
              </div>

              {recordEditor ? <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                Đề đang gắn với bài học trong khóa video. Lưu thay đổi sẽ cập nhật đề này ở tất cả nơi dùng chung.
              </p> : <>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Lớp học áp dụng <span className="text-rose-500">*</span>
                </label>
                <select
                  value={quizMeta.liveClassId || ''}
                  disabled={recordEditor || classesLoading}
                  onChange={(e) => {
                    const nextClass = classList.find((item) => String(item.id) === e.target.value);
                    setQuizMeta({
                      ...quizMeta,
                      courseId: nextClass?.courseId ? String(nextClass.courseId) : '',
                      liveClassId: e.target.value,
                      classSessionId: nextClass ? pickPreferredSessionId(nextClass.sessions) : '',
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">
                    {classesLoading ? 'Đang tải lớp được phân công...' : '-- Chọn lớp học --'}
                  </option>
                  {availableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title || c.name || `Lớp #${c.id}`}{c.courseTitle ? ` · ${c.courseTitle}` : ''}
                    </option>
                  ))}
                </select>
                {!classesLoading && availableClasses.length === 0 && (
                  <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                    Tài khoản này chưa được phân công lớp học đang hoạt động.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Buổi học theo ngày <span className="text-rose-500">*</span>
                </label>
                <select
                  value={quizMeta.classSessionId || ''}
                  onChange={(e) => setQuizMeta({ ...quizMeta, classSessionId: e.target.value })}
                  disabled={recordEditor || !quizMeta.liveClassId}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">{quizMeta.liveClassId ? '-- Chọn buổi học --' : '-- Chọn lớp trước --'}</option>
                  {sessionList.map((session) => (
                    <option key={session.id} value={session.id}>
                      {formatClassSessionOption(session)}
                    </option>
                  ))}
                </select>
              </div>
              </>}

              {quizMeta.activityScope === 'homework' && (
                <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20 space-y-2">
                  <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    Hạn nộp bài tập về nhà <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={quizMeta.dueDate || ''}
                    onChange={(e) => setQuizMeta({ ...quizMeta, dueDate: e.target.value })}
                    className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-500 dark:border-emerald-800 dark:bg-slate-950 dark:text-white"
                  />
                  {deadlinePresets.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">Chọn nhanh:</span>
                      {deadlinePresets.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setQuizMeta({ ...quizMeta, dueDate: preset.value })}
                          className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                            quizMeta.dueDate === preset.value
                              ? 'bg-emerald-600 text-white'
                              : 'border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Compact Duration */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Thời lượng làm bài:
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="1"
                    max="240"
                    value={quizMeta.durationMinutes}
                    onChange={(e) => setQuizMeta({ ...quizMeta, durationMinutes: Number(e.target.value) })}
                    className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-mono text-xs font-black text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <span className="text-xs font-semibold text-slate-500">phút</span>
                  <div className="hidden sm:flex items-center gap-1 ml-1">
                    {[15, 30, 45, 60].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setQuizMeta({ ...quizMeta, durationMinutes: m })}
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          Number(quizMeta.durationMinutes) === m
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {m}p
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Collapsible Advanced Settings */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-slate-800/50 transition"
                >
                  <span>
                    Cài đặt nâng cao{" "}
                    <span className="font-normal text-slate-400">
                      (Đạt {quizMeta.passingScore}% · {quizMeta.attemptLimit} lượt)
                    </span>
                  </span>
                  <FiChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
                </button>

                {showAdvanced && (
                  <div className="border-t border-slate-200/80 dark:border-slate-800 p-3.5 space-y-3 text-xs">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                          Điểm đạt (%)
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={quizMeta.passingScore}
                          onChange={(e) => setQuizMeta({ ...quizMeta, passingScore: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                          Số lượt tối đa
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="5"
                          value={quizMeta.attemptLimit}
                          onChange={(e) => setQuizMeta({ ...quizMeta, attemptLimit: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                          Chọn điểm
                        </label>
                        <select
                          value={quizMeta.attemptScorePolicy || 'best'}
                          onChange={(e) => setQuizMeta({ ...quizMeta, attemptScorePolicy: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                          <option value="best">Cao nhất</option>
                          <option value="latest">Mới nhất</option>
                          <option value="first">Đầu tiên</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                        Chính sách xem lại đáp án
                      </label>
                      <select
                        value={quizMeta.reviewPolicy}
                        onChange={(e) => setQuizMeta({ ...quizMeta, reviewPolicy: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      >
                        <option value="after_submit">Ngay sau khi học sinh nộp bài</option>
                        <option value="after_close">Chỉ sau khi đề thi đóng hạn</option>
                        <option value="never">Không hiển thị đáp án chi tiết</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                          Mở đề lúc (tùy chọn)
                        </label>
                        <input
                          type="datetime-local"
                          value={quizMeta.availableFrom || ''}
                          onChange={(e) => setQuizMeta({ ...quizMeta, availableFrom: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                          Đóng đề lúc (tùy chọn)
                        </label>
                        <input
                          type="datetime-local"
                          value={quizMeta.availableUntil || ''}
                          onChange={(e) => setQuizMeta({ ...quizMeta, availableUntil: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={quizMeta.shuffleQuestions}
                        onChange={(e) => setQuizMeta({ ...quizMeta, shuffleQuestions: e.target.checked })}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      <span>Xáo trộn thứ tự câu hỏi khi học sinh làm bài</span>
                    </label>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: QUESTIONS & GROUPS BUILDER */}
        {activeTab === 'questions' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Sidebar: Questions list */}
            <div className="lg:col-span-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-xs font-black text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                  Cấu trúc đề ({quizMeta.items.length})
                </h3>
                {quizMeta.hasAttempts ? <span className="text-xs font-bold text-amber-600 dark:text-amber-300">Chỉ xem · Đã có lượt làm</span> : (
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => handleAddItem('question')}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300"
                  >
                    <FiPlus size={11} /> Câu đơn
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddItem('essay')}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-700 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300"
                  >
                    <FiFileText size={11} /> Tự luận
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddItem('reading_group')}
                    className="inline-flex items-center gap-1 rounded-lg bg-purple-50 px-2 py-1 text-[11px] font-bold text-purple-700 hover:bg-purple-100 dark:bg-purple-950/40 dark:text-purple-300"
                  >
                    <FiLayers size={11} /> Đọc hiểu
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddItem('fill_blank_group')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <FiFileText size={11} /> Điền từ
                  </button>
                </div>
                )}
              </div>

              <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
                {quizMeta.items.map((item, idx) => {
                  const isSelected = selectedItemIndex === idx;
                  const itemKind = item.kind || 'question';
                  const badgeColor =
                    itemKind === 'question'
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : itemKind === 'reading_group'
                      ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300'
                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300';

                  const itemLabel =
                    itemKind === 'question'
                      ? item.questionType === 'essay' || item.questionType === 'translation'
                        ? 'Tự luận'
                        : 'Trắc nghiệm'
                      : itemKind === 'reading_group'
                      ? 'Đọc hiểu'
                      : 'Điền từ';

                  const previewSummary =
                    itemKind === 'question'
                      ? item.questionText || item.questionTextCn || 'Chưa nhập đề bài'
                      : item.passageText || 'Chưa nhập đoạn văn';

                  return (
                    <div
                      key={item.id || idx}
                      onClick={() => setSelectedItemIndex(idx)}
                      className={`flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-3 text-xs transition-all ${
                        isSelected
                          ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 shadow-2xs'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-start gap-2 overflow-hidden flex-1">
                        <span className="font-bold text-slate-500">#{idx + 1}</span>
                        <div className="truncate flex-1">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${badgeColor}`}>
                              {itemLabel}
                            </span>
                            {item.subQuestions?.length > 0 && (
                              <span className="text-[10px] text-slate-400">({item.subQuestions.length} câu)</span>
                            )}
                            {item.questions?.length > 0 && (
                              <span className="text-[10px] text-slate-400">({item.questions.length} câu)</span>
                            )}
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 truncate text-[11px]">{previewSummary}</p>
                        </div>
                      </div>

                      {!quizMeta.hasAttempts && <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveItem(idx, -1);
                          }}
                          disabled={idx === 0}
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-20"
                          title="Lên trên"
                        >
                          <FiArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveItem(idx, 1);
                          }}
                          disabled={idx === quizMeta.items.length - 1}
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-20"
                          title="Xuống dưới"
                        >
                          <FiArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveItem(idx);
                          }}
                          className="p-1 text-slate-400 hover:text-rose-600"
                          title="Xóa mục này"
                        >
                          <FiTrash2 size={12} />
                        </button>
                      </div>}
                    </div>
                  );
                })}

                {quizMeta.items.length === 0 && (
                  <div className="py-6 text-center text-xs text-slate-400">
                    Chưa có câu hỏi nào. Dùng các nút bên trên hoặc ở khung bên phải để thêm.
                  </div>
                )}
              </div>
            </div>

            {/* Right Editor Area */}
            <fieldset disabled={quizMeta.hasAttempts} className="min-w-0 lg:col-span-8">
              {currentItem ? (
                <>
                  {currentItem.kind === 'question' && (
                    <QuestionEditor
                      key={currentItem.id || selectedItemIndex}
                      questionNumber={selectedItemIndex + 1}
                      initialData={currentItem}
                      onSave={handleUpdateCurrentItem}
                      onDelete={() => handleRemoveItem(selectedItemIndex)}
                    />
                  )}
                  {currentItem.kind === 'reading_group' && (
                    <ReadingPassageGroup
                      key={currentItem.id || selectedItemIndex}
                      startNumber={selectedItemIndex + 1}
                      initialData={currentItem}
                      onSave={handleUpdateCurrentItem}
                      onDelete={() => handleRemoveItem(selectedItemIndex)}
                    />
                  )}
                  {currentItem.kind === 'fill_blank_group' && (
                    <FillBlankGroup
                      key={currentItem.id || selectedItemIndex}
                      startNumber={selectedItemIndex + 1}
                      initialData={currentItem}
                      onSave={handleUpdateCurrentItem}
                      onDelete={() => handleRemoveItem(selectedItemIndex)}
                    />
                  )}
                </>
              ) : (
                <div className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-5">
                  <div className="text-center space-y-1">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      Bắt đầu thêm câu hỏi (Không cần biết LaTeX)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Dán trực tiếp đề từ Word/ChatGPT, import file PDF/DOCX, hoặc thêm câu và chụp ảnh màn hình dán vào (Ctrl+V).
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setIsBulkPasteOpen(true)}
                      className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-left hover:border-indigo-400 hover:bg-indigo-50 dark:border-indigo-900/60 dark:bg-indigo-950/30 transition"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
                        <FiClipboard size={16} />
                      </span>
                      <div>
                        <b className="block text-xs font-black text-slate-900 dark:text-white">Dán đề từ Word / Text</b>
                        <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                          Copy nhiều câu cùng lúc, tự tách A/B/C/D và đáp án đúng.
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPdfImportOpen(true)}
                      className="flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-left hover:border-sky-400 hover:bg-sky-50 dark:border-sky-900/60 dark:bg-sky-950/30 transition"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
                        <FiUpload size={16} />
                      </span>
                      <div>
                        <b className="block text-xs font-black text-slate-900 dark:text-white">Import file PDF / DOCX</b>
                        <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                          Tự động tách câu hỏi, công thức và đoạn đọc hiểu từ tệp.
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddItem('question')}
                      className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-4 text-left hover:border-blue-400 hover:bg-blue-50 dark:border-blue-900/60 dark:bg-blue-950/30 transition"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                        <FiPlus size={16} />
                      </span>
                      <div>
                        <b className="block text-xs font-black text-slate-900 dark:text-white">Thêm câu + Dán ảnh OCR (Ctrl+V)</b>
                        <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                          Chụp ảnh câu Toán/Trung dán vào là AI tự chuyển công thức giùm.
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddItem('reading_group')}
                      className="flex items-start gap-3 rounded-2xl border border-purple-200 bg-purple-50/60 p-4 text-left hover:border-purple-400 hover:bg-purple-50 dark:border-purple-900/60 dark:bg-purple-950/30 transition"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-600 text-white">
                        <FiLayers size={16} />
                      </span>
                      <div>
                        <b className="block text-xs font-black text-slate-900 dark:text-white">+ Nhóm Đọc hiểu / Điền từ</b>
                        <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                          Đoạn văn chung với nhiều câu hỏi con cho đề Tiếng Trung/Anh.
                        </span>
                      </div>
                    </button>
                  </div>
                  {isNew && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => setIsCloneModalOpen(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400 transition"
                      >
                        <FiCopy size={13} />
                        <span>Hoặc nhân bản nhanh từ đề đã tạo trước đó →</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </fieldset>
          </div>
        )}
      </div>

      {isPdfImportOpen && (
        <PdfImportPanel
          isOpen={isPdfImportOpen}
          onClose={() => setIsPdfImportOpen(false)}
          onImportItems={handleImportedItems}
        />
      )}

      {isBulkPasteOpen && (
        <BulkTextQuestionModal
          isOpen={isBulkPasteOpen}
          onClose={() => setIsBulkPasteOpen(false)}
          onImportItems={handleImportedItems}
        />
      )}

      {isCloneModalOpen && (
        <CloneExistingQuizModal
          isOpen={isCloneModalOpen}
          onClose={() => setIsCloneModalOpen(false)}
          onCloneQuiz={(cloned) => {
            setQuizMeta((prev) => ({
              ...prev,
              ...cloned,
            }));
            setSelectedItemIndex(0);
            setActiveTab('questions');
            setBanner({
              type: 'success',
              message: `Đã nhân bản “${cloned.title}” (${cloned.items.length} mục). Kiểm tra lớp & buổi ở Tab 1 rồi bấm Xuất bản.`,
            });
          }}
        />
      )}
    </div>
  );
}
