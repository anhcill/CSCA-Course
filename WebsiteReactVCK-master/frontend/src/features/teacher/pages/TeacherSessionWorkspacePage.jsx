import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  ArrowLeft, Bell, BookOpen, Binary, CalendarDays, Check, CheckCircle2, ClipboardList, Clock, Copy,
  Download, FileSpreadsheet, FileText, Files, FolderOpen, GraduationCap, Languages, Library, Link2, Play, RefreshCw, Search, Trash2, Trophy, UploadCloud, UserCheck, Video, X,
} from "lucide-react";
import {
  attachTeacherFile, batchImportSessionVocabulary, createClassAnnouncement, createSessionVocabulary, deleteClassFile,
  detachTeacherFile,
  deleteSessionVocabulary, fetchAttendanceRoster, fetchClassAnnouncements, fetchClassChapters, fetchClassDetails, fetchClassFiles,
  fetchLiveClassSessions, fetchReusableTeacherFiles, fetchSessionFormulas, fetchSessionVocabulary, getLiveSessionAccess, markAttendance,
  publishTeacherQuiz, suggestSessionVocabulary,
  updateSessionVocabulary, uploadClassFile, createSessionFormulaApi, deleteFormulaApi,
} from "../../api/lmsClient";
import Loading from "../../../components/Loading.jsx";
import { EmptyState, ErrorState } from "../../../components/common/StateView";
import { useAuthContext } from "../../../context/AuthContext";
import CreateAssignmentModal from "../components/CreateAssignmentModal";
import FileUploadProgressBox from "../../../components/common/FileUploadProgressBox.jsx";
import { closeReservedMeeting, getMeetingWindowState, openReservedMeeting, reserveMeetingWindow } from "../../liveClass/utils/meetingLaunch";
import { classCalendarIcsUrl, googleCalendarEventUrl } from "../../calendar/calendarLinks";
import { getAvatarUrl, handleAvatarError } from "../../../utils/avatar";
import TeacherSessionVocabularyTab from "../components/TeacherSessionVocabularyTab";
import TeacherSessionFormulaTab from "../components/TeacherSessionFormulaTab";
import TeacherSessionCheckInBar from "../components/TeacherSessionCheckInBar";
import SessionContentReuseDrawer from "../components/classWorkspace/SessionContentReuseDrawer";

const primaryTabs = [
  { id: "overview", label: "Tổng quan", icon: CalendarDays },
  { id: "students", label: "Điểm danh", icon: UserCheck },
  { id: "lesson", label: "Giáo án buổi", icon: BookOpen },
  { id: "tasks", label: "Bài tập & Điểm", icon: ClipboardList },
  { id: "resources", label: "Tài liệu & Thông báo", icon: FileText },
];

const VALID_LEAF_TABS = new Set([
  "overview",
  "students",
  "content",
  "vocabulary",
  "formulas",
  "tasks",
  "results",
  "files",
  "announcements",
]);

const GROUP_DEFAULT_LEAF = {
  overview: "overview",
  students: "students",
  lesson: "content",
  tasks: "tasks",
  resources: "files",
};

const LEAF_TO_GROUP = {
  overview: "overview",
  students: "students",
  content: "lesson",
  vocabulary: "lesson",
  formulas: "lesson",
  tasks: "tasks",
  results: "tasks",
  files: "resources",
  announcements: "resources",
};

const formatDateTime = (value) => value ? new Date(value).toLocaleString("vi-VN", {
  weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
}) : "Chưa xác định";

const formatBytes = (bytes) => {
  const b = Number(bytes) || 0;
  if (!b) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
};

const kindForFile = (mime, name = "") => {
  const val = (String(mime || "") + " " + String(name || "")).toLowerCase();
  if (val.includes("pdf")) return "pdf";
  if (val.includes("word") || val.includes("doc")) return "doc";
  if (val.includes("sheet") || val.includes("excel") || val.includes("xls") || val.includes("csv")) return "sheet";
  if (val.includes("presentation") || val.includes("powerpoint") || val.includes("ppt")) return "slide";
  if (val.includes("image") || val.includes("png") || val.includes("jpg") || val.includes("jpeg")) return "image";
  return "other";
};

const kindConfig = {
  pdf: { label: "PDF", icon: FileText, badge: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-900/50" },
  doc: { label: "Word", icon: FileText, badge: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-sky-400 dark:border-blue-900/50" },
  sheet: { label: "Excel", icon: FileSpreadsheet, badge: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-900/50" },
  slide: { label: "Slide", icon: FileText, badge: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-900/50" },
  image: { label: "Ảnh", icon: Files, badge: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400 dark:border-purple-900/50" },
  other: { label: "Tài liệu", icon: Files, badge: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-400 dark:border-teal-900/50" },
};

export default function TeacherSessionWorkspacePage() {
  const { classId, sessionId } = useParams();
  const location = useLocation();
  const { authUser } = useAuthContext();
  const isAdmin = authUser?.role === "admin";
  const isAdminView = location.pathname.startsWith("/admin/classes/");
  const classBasePath = isAdminView
    ? `/admin/classes/${classId}` : `/lms/teach/classes/${classId}`;
  const assessmentBasePath = isAdminView ? "/admin" : "/lms/teacher";
  const gradingPath = isAdminView ? "/admin/assignments/review" : "/lms/teacher/assignments/review";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab = VALID_LEAF_TABS.has(rawTab)
    ? rawTab
    : (GROUP_DEFAULT_LEAF[rawTab] || "overview");
  const activeGroup = LEAF_TO_GROUP[activeTab] || "overview";
  const [classData, setClassData] = useState(null);
  const [session, setSession] = useState(null);
  const [files, setFiles] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isCreateHomeworkOpen, setIsCreateHomeworkOpen] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [uploadFile, setUploadFile] = useState(null);
  const [isReuseOpen, setIsReuseOpen] = useState(false);
  const [isContentReuseDrawerOpen, setIsContentReuseDrawerOpen] = useState(false);
  const [canManageCurriculum, setCanManageCurriculum] = useState(false);
  const [reusableFiles, setReusableFiles] = useState([]);
  const [reuseLoading, setReuseLoading] = useState(false);
  const [reuseSearch, setReuseSearch] = useState("");
  const [attachingFileId, setAttachingFileId] = useState(null);
  const [currentVocabSession, setCurrentVocabSession] = useState(null);
  const [currentFormulaSession, setCurrentFormulaSession] = useState(null);
  const [attendanceRoster, setAttendanceRoster] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState({});
  const [attendancePolicy, setAttendancePolicy] = useState(null);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [studentSearch, setStudentSearch] = useState("");
  const [studentStatusFilter, setStudentStatusFilter] = useState("all");

  const sessionVocabs = currentVocabSession?.vocabularies || [];
  const sessionFormulas = currentFormulaSession?.formulas || [];

  const loadAttendance = useCallback(async () => {
    if (!sessionId) return;
    setLoadingAttendance(true);
    try {
      const res = await fetchAttendanceRoster(sessionId);
      if (res?.success && res.data) {
        const roster = res.data.students || [];
        setAttendanceRoster(roster);
        setAttendancePolicy(res.data.attendancePolicy || null);
        setAttendanceRecords(
          Object.fromEntries(
            roster.map((st) => [
              st.id,
              {
                userId: st.id,
                status: st.attendance_status || "present",
                note: st.attendance_note || "",
              },
            ])
          )
        );
      }
    } catch {
      // ignore
    } finally {
      setLoadingAttendance(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (activeTab === "students") {
      loadAttendance();
    }
  }, [activeTab, loadAttendance]);

  const handleAttendanceStatusChange = (userId, status) => {
    setAttendanceRecords((prev) => ({
      ...prev,
      [userId]: {
        userId,
        status,
        note: prev[userId]?.note || "",
      },
    }));
  };

  const handleAttendanceNoteChange = (userId, note) => {
    setAttendanceRecords((prev) => ({
      ...prev,
      [userId]: {
        userId,
        status: prev[userId]?.status || "present",
        note,
      },
    }));
  };

  const handleMarkAllAttendance = (status) => {
    setAttendanceRecords((prev) => {
      const next = { ...prev };
      attendanceRoster.forEach((st) => {
        next[st.id] = {
          userId: st.id,
          status,
          note: prev[st.id]?.note || "",
        };
      });
      return next;
    });
    toast.success(`Đã đánh dấu tất cả học viên: ${status === "present" ? "Có mặt" : "Vắng"}`);
  };

  const handleSyncSelfCheckIn = () => {
    const selfCheckedCount = attendanceRoster.filter((st) => st.attendance_source === "student").length;
    if (selfCheckedCount === 0) {
      toast("Chưa có học viên nào tự báo có mặt cho buổi này.", { icon: "ℹ️" });
      return;
    }
    setAttendanceRecords((prev) => {
      const next = { ...prev };
      attendanceRoster.forEach((st) => {
        next[st.id] = {
          userId: st.id,
          status: st.attendance_source === "student" ? "present" : "absent",
          note: prev[st.id]?.note || "",
        };
      });
      return next;
    });
    toast.success(`Đã đồng bộ ${selfCheckedCount}/${attendanceRoster.length} học viên tự check-in Có mặt.`);
  };

  const handleSaveAttendance = async () => {
    setSavingAttendance(true);
    try {
      const attendanceList = Object.values(attendanceRecords).map((r) => ({
        userId: r.userId,
        status: r.status,
        note: r.note || "",
      }));
      const res = await markAttendance({ sessionId, attendanceList });
      if (!res?.success) throw new Error(res?.message || "Không thể lưu điểm danh.");
      toast.success("Đã lưu điểm danh buổi học thành công!");
      await loadAttendance();
    } catch (err) {
      toast.error(err.message || "Lưu điểm danh thất bại.");
    } finally {
      setSavingAttendance(false);
    }
  };

  const sessionAttendanceStats = useMemo(() => {
    const total = attendanceRoster.length;
    let present = 0;
    let absent = 0;
    let excused = 0;
    attendanceRoster.forEach((st) => {
      const rec = attendanceRecords[st.id];
      const status = rec?.status || st.attendance_status || "present";
      if (status === "present") present += 1;
      else if (status === "absent") absent += 1;
      else if (status === "excused") excused += 1;
    });
    const rate = total > 0 ? Math.round((present / total) * 100) : 100;
    return { total, present, absent, excused, rate };
  }, [attendanceRoster, attendanceRecords]);

  const selfCheckedInCount = useMemo(
    () => attendanceRoster.filter((st) => st.attendance_source === "student").length,
    [attendanceRoster],
  );

  const filteredAttendanceStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return attendanceRoster.filter((st) => {
      const rec = attendanceRecords[st.id] || { status: st.attendance_status || "present" };
      if (studentStatusFilter === "self_checked" && st.attendance_source !== "student") return false;
      if (["present", "absent", "excused"].includes(studentStatusFilter) && rec.status !== studentStatusFilter) return false;
      if (!q) return true;
      const name = (st.name || st.username || st.email || "").toLowerCase();
      const email = (st.email || "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }, [attendanceRoster, attendanceRecords, studentSearch, studentStatusFilter]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [detailResponse, sessionsResponse] = await Promise.all([
        fetchClassDetails(classId),
        fetchLiveClassSessions(classId),
      ]);
      const foundSession = sessionsResponse?.success && Array.isArray(sessionsResponse.data)
        ? sessionsResponse.data.find((item) => String(item.id) === String(sessionId))
        : null;
      if (!detailResponse?.data || !foundSession) throw new Error("Không tìm thấy không gian buổi học.");

      const [filesResult, announcementsResult, vocabularyResult, formulaResult, chaptersResult] = await Promise.allSettled([
        fetchClassFiles(classId, { sessionId }),
        fetchClassAnnouncements({ classId, sessionId }),
        fetchSessionVocabulary(sessionId),
        fetchSessionFormulas(sessionId),
        fetchClassChapters(classId),
      ]);
      const filesResponse = filesResult.status === "fulfilled" ? filesResult.value : null;
      const announcementsResponse = announcementsResult.status === "fulfilled" ? announcementsResult.value : null;
      const vocabularyResponse = vocabularyResult.status === "fulfilled" ? vocabularyResult.value : null;
      const formulaResponse = formulaResult.status === "fulfilled" ? formulaResult.value : null;
      const chaptersResponse = chaptersResult.status === "fulfilled" ? chaptersResult.value : null;

      setClassData(detailResponse.data);
      setSession(foundSession);
      setCanManageCurriculum(Boolean(chaptersResponse?.canManageCurriculum));
      setFiles(Array.isArray(filesResponse?.data) ? filesResponse.data : []);
      setAnnouncements(Array.isArray(announcementsResponse?.data) ? announcementsResponse.data : []);
      setCurrentVocabSession(vocabularyResponse?.data?.session ? {
        ...vocabularyResponse.data.session,
        vocabularies: vocabularyResponse.data.vocabularies || [],
      } : null);
      setCurrentFormulaSession(formulaResponse?.data?.session ? {
        ...formulaResponse.data.session,
        formulas: formulaResponse.data.formulas || [],
      } : null);
    } catch (requestError) {
      setClassData(null);
      setSession(null);
      setError(requestError.message || "Không thể tải không gian buổi học.");
    } finally {
      setLoading(false);
    }
  }, [classId, sessionId]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleJoin = async () => {
    if (!session) return;
    const meetingWindow = reserveMeetingWindow();
    try {
      const result = await getLiveSessionAccess(session.id);
      if (!result?.success || !result?.data?.meetUrl) throw new Error(result?.message || "Phòng dạy chưa sẵn sàng");
      openReservedMeeting(meetingWindow, result.data.meetUrl, {
        sessionId: session.id,
        provider: result.data.provider,
        navigate,
      });
      toast.success(`Đang mở phòng dạy ${result.data.provider || "trực tuyến"}...`);
    } catch (requestError) {
      closeReservedMeeting(meetingWindow);
      toast.error(requestError.message || "Không thể mở phòng dạy.");
    }
  };

  const executeUploadFile = async (file) => {
    if (!file) return;
    if (file.size > 400 * 1024 * 1024) {
      setUploadFile(file);
      setUploadProgress({
        status: "error",
        percent: 0,
        stage: "error",
        message: "Kích thước tệp vượt quá giới hạn",
        errorMessage: "Kích thước tài liệu không được vượt quá 400MB theo quy định.",
      });
      return;
    }

    setUploadFile(file);
    setIsUploading(true);
    setUploadProgress({
      status: "uploading",
      percent: 5,
      stage: "init",
      message: "Đang khởi tạo liên kết tải lên an toàn...",
      loaded: 0,
      total: file.size,
      errorMessage: "",
    });

    try {
      await uploadClassFile(classId, file, {
        sessionId,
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

      setUploadProgress({
        status: "success",
        percent: 100,
        stage: "done",
        message: `Đã thêm "${file.name}" vào buổi học thành công!`,
        loaded: file.size,
        total: file.size,
      });
      toast.success(`Đã thêm "${file.name}" vào buổi học.`);
      await loadData();

      setTimeout(() => {
        setUploadProgress(null);
        setUploadFile(null);
      }, 1500);
    } catch (requestError) {
      const errText = requestError.message || "Không thể tải tài liệu. Vui lòng thử lại.";
      setUploadProgress({
        status: "error",
        percent: 0,
        stage: "error",
        message: "Đã xảy ra lỗi khi tải tài liệu",
        errorMessage: errText,
        loaded: 0,
        total: file.size,
      });
      toast.error(errText);
    } finally {
      setIsUploading(false);
    }
  };

  const handleUpload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) executeUploadFile(file);
  };

  const handleDeleteFile = async (file) => {
    if (!window.confirm("Xóa tài liệu khỏi buổi học này?")) return;
    try {
      if (file.placementId) await detachTeacherFile(file.placementId);
      else await deleteClassFile(file.id);
      setFiles((current) => current.filter((item) => item.instanceId !== file.instanceId));
      toast.success(file.placementId ? "Đã gỡ tài liệu khỏi buổi học." : "Đã xóa tài liệu.");
    } catch (requestError) {
      toast.error(requestError.message || "Không thể xóa tài liệu.");
    }
  };

  const loadReusableFiles = useCallback(async (search = "") => {
    setReuseLoading(true);
    try {
      const response = await fetchReusableTeacherFiles({ classId, sessionId, search });
      setReusableFiles(Array.isArray(response?.data) ? response.data : []);
    } catch (requestError) {
      setReusableFiles([]);
      toast.error(requestError.message || "Không thể tải kho tài liệu dùng lại.");
    } finally {
      setReuseLoading(false);
    }
  }, [classId, sessionId]);

  const openReuseLibrary = async () => {
    setReuseSearch("");
    setIsReuseOpen(true);
    await loadReusableFiles();
  };

  const handleAttachReusableFile = async (file) => {
    setAttachingFileId(file.id);
    try {
      await attachTeacherFile(file.id, { classId, sessionId });
      toast.success(`Đã dùng lại "${file.name}" trong buổi học này.`);
      await Promise.all([loadData(), loadReusableFiles(reuseSearch)]);
    } catch (requestError) {
      toast.error(requestError.message || "Không thể dùng lại tài liệu này.");
    } finally {
      setAttachingFileId(null);
    }
  };

  const handleCreateAnnouncement = async (values) => {
    try {
      await createClassAnnouncement({ classId, sessionId, ...values });
      toast.success(values.scheduledAt ? "Đã lên lịch gửi thông báo." : "Đã gửi thông báo cho học viên.");
      await loadData();
    } catch (requestError) {
      toast.error(requestError.message || "Không thể gửi thông báo.");
      throw requestError;
    }
  };

  const tasks = useMemo(() => (classData?.assignments || []).filter((task) => String(task.sessionId || task.class_session_id || "") === String(sessionId)), [classData?.assignments, sessionId]);
  const students = classData?.students || [];

  if (loading) return <Loading loading text="Đang mở không gian buổi dạy..." fullScreen={false} className="min-h-[55vh] py-16" />;
  if (error || !session || !classData) return <div className="mx-auto max-w-xl py-12"><ErrorState title="Chưa thể mở buổi dạy" message={error} onRetry={loadData} /></div>;

  const classInfo = classData.classInfo || {};
  const meetingWindow = getMeetingWindowState(session);
  const canJoin = isAdmin || meetingWindow.isOpen;
  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12 transition-colors duration-200">
      <Link
        to={classBasePath}
        className="inline-flex items-center gap-2 rounded-xl border border-white/85 bg-white/80 px-3.5 py-1.5 text-xs font-bold text-[#17365f] shadow-2xs backdrop-blur-md transition hover:bg-white hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Quay lại lớp và lịch dạy
      </Link>

      {/* Hero Banner: Oriental Scholar Glassmorphic Theme (Matching SessionDetailPage) */}
      <section className="relative overflow-hidden rounded-3xl border border-white/85 bg-white/90 p-5 sm:p-6 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-md transition dark:border-slate-800 dark:bg-slate-900/90">
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-sky-200/35 blur-3xl dark:bg-sky-500/10" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-40 w-40 rounded-full bg-amber-100/40 blur-3xl dark:bg-amber-500/10" />

        <div className="relative flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 border border-sky-200/80 px-3 py-1 text-xs font-bold text-sky-700 shadow-2xs dark:bg-sky-950/60 dark:border-sky-800/60 dark:text-sky-300">
                <Video className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" /> Không gian buổi dạy
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 text-xs font-bold text-emerald-700 shadow-2xs dark:bg-emerald-950/60 dark:border-emerald-800/60 dark:text-emerald-300">
                Lớp: {classInfo.title || "Lớp học"}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-[#102f63] dark:text-white">
              {session.title}
            </h1>

            <p className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#244866] dark:text-slate-300">
              <Clock className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
              {formatDateTime(session.start_time)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canJoin ? (
              <button
                type="button"
                onClick={handleJoin}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-600/25 transition hover:brightness-105 active:scale-95 animate-pulse"
              >
                <Play className="h-4 w-4 fill-current" /> {isAdmin ? "Mở link phòng học" : "Vào phòng dạy"}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs font-bold text-[#487291] shadow-2xs dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300">
                {meetingWindow.isClosed ? "Phòng đã đóng sau giờ học" : "Phòng mở trước giờ dạy 15 phút"}
              </span>
            )}

            <a
              href={googleCalendarEventUrl({ title: session.title, startTime: session.start_time, endTime: session.end_time, details: "Buổi dạy CSCA Academy" })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/90 bg-white/80 px-3.5 py-2 text-xs font-bold text-[#17365f] shadow-2xs transition hover:bg-white hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <CalendarDays className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" /> Google Calendar
            </a>
            <a
              href={classCalendarIcsUrl(classId)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/90 bg-white/80 px-3.5 py-2 text-xs font-bold text-[#17365f] shadow-2xs transition hover:bg-white hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" /> Tải .ics
            </a>
            <button
              type="button"
              onClick={() => setSearchParams({ tab: "students" })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/90 bg-white/80 px-3.5 py-2 text-xs font-bold text-[#17365f] shadow-2xs transition hover:bg-white hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> Điểm danh buổi này
            </button>
            {(isAdmin || canManageCurriculum) && (
              <button
                type="button"
                onClick={() => setIsContentReuseDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-indigo-500/20 transition hover:from-indigo-700 hover:to-blue-700"
                title="Lấy Quiz, Slide, Từ vựng, Công thức từ bất kỳ lớp cũ nào vào buổi học này"
              >
                <Copy className="h-3.5 w-3.5" /> Lấy từ lớp cũ
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Teacher facial check-in / check-out bar (AWS Rekognition) */}
      {!isAdminView && (
        <TeacherSessionCheckInBar sessionId={sessionId} sessionTitle={session?.title} />
      )}

      {/* Compact 5-Tab Navigation Bar */}
      <div className="space-y-2">
        <nav
          className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/85 bg-white/85 p-1.5 shadow-2xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90"
          aria-label="Chức năng của buổi dạy"
        >
          {primaryTabs.map((tab) => {
            const Icon = tab.icon;
            const count =
              tab.id === "students"
                ? students.length
                : tab.id === "lesson"
                  ? sessionVocabs.length + sessionFormulas.length
                  : tab.id === "tasks"
                    ? tasks.length
                    : tab.id === "resources"
                      ? files.length + announcements.length
                      : null;
            const isSelected = activeGroup === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  const nextLeaf = GROUP_DEFAULT_LEAF[tab.id] || "overview";
                  setSearchParams(nextLeaf === "overview" ? {} : { tab: nextLeaf });
                }}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all duration-200 ${
                  isSelected
                    ? "bg-[#102f63] text-white shadow-md shadow-[#102f63]/25 ring-1 ring-[#102f63]/20 dark:bg-blue-600 dark:shadow-blue-500/25 dark:ring-blue-500/30"
                    : "text-[#244866] hover:bg-white/90 hover:text-[#102f63] dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {count !== null && count > 0 && (
                  <span
                    className={`ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-[#487291] dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Clean contextual sub-pills for grouped tabs */}
        {activeGroup === "lesson" && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            {[
              { id: "content", label: "Nội dung buổi học", icon: BookOpen },
              { id: "vocabulary", label: `Từ vựng (${sessionVocabs.length})`, icon: Languages },
              { id: "formulas", label: `Công thức (${sessionFormulas.length})`, icon: Binary },
            ].map((sub) => {
              const SubIcon = sub.icon;
              const active = activeTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSearchParams({ tab: sub.id })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-blue-950/60 dark:text-sky-300"
                      : "border-white/80 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <SubIcon className="h-3.5 w-3.5" /> {sub.label}
                </button>
              );
            })}
          </div>
        )}

        {activeGroup === "tasks" && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            {[
              { id: "tasks", label: `Bài tập & Quiz (${tasks.length})`, icon: ClipboardList },
              { id: "results", label: "Bảng điểm buổi học", icon: Trophy },
            ].map((sub) => {
              const SubIcon = sub.icon;
              const active = activeTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSearchParams({ tab: sub.id })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-blue-950/60 dark:text-sky-300"
                      : "border-white/80 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <SubIcon className="h-3.5 w-3.5" /> {sub.label}
                </button>
              );
            })}
          </div>
        )}

        {activeGroup === "resources" && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            {[
              { id: "files", label: `Tài liệu buổi (${files.length})`, icon: FileText },
              { id: "announcements", label: `Thông báo (${announcements.length})`, icon: Bell },
            ].map((sub) => {
              const SubIcon = sub.icon;
              const active = activeTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSearchParams({ tab: sub.id })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-blue-950/60 dark:text-sky-300"
                      : "border-white/80 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <SubIcon className="h-3.5 w-3.5" /> {sub.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-4">
        {activeTab === "overview" && (
          <TeacherOverviewTab
            session={session}
            tasks={tasks}
            files={files}
            announcements={announcements}
            classId={classId}
            sessionId={sessionId}
            classBasePath={classBasePath}
            gradingPath={gradingPath}
            setSearchParams={setSearchParams}
            navigate={navigate}
            setIsCreateHomeworkOpen={setIsCreateHomeworkOpen}
          />
        )}
        {activeTab === "students" && (
          <section className="rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h2 className="text-base font-black text-[#102f63] dark:text-white flex items-center gap-2">
                  <UserCheck className="h-5 w-5 text-blue-600 dark:text-sky-400" />
                  Điểm Danh Học Viên Buổi Này ({attendanceRoster.length})
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Ghi nhận chuyên cần trực tiếp cho học viên trong không gian buổi học này.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  to={`${classBasePath}?tab=attendance_grades`}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition"
                >
                  Xem bảng điểm cả lớp
                </Link>
                <button
                  type="button"
                  onClick={handleSaveAttendance}
                  disabled={savingAttendance || loadingAttendance || attendanceRoster.length === 0}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-1.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 transition active:scale-95 disabled:opacity-50"
                >
                  {savingAttendance ? "Đang lưu..." : "Lưu điểm danh"}
                </button>
              </div>
            </div>

            {/* Quick KPI stats */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="rounded-2xl border border-slate-200/70 dark:border-slate-800 bg-white/70 dark:bg-slate-800/60 p-2.5 text-center shadow-2xs">
                <p className="text-lg font-black text-[#102f63] dark:text-white leading-tight">
                  {sessionAttendanceStats.total}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-bold mt-0.5">Sĩ số</p>
              </div>
              <div className="rounded-2xl border border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/40 p-2.5 text-center shadow-2xs">
                <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 leading-tight">
                  {sessionAttendanceStats.present}
                </p>
                <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold mt-0.5">Có mặt</p>
              </div>
              <div className="rounded-2xl border border-rose-200/70 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/40 p-2.5 text-center shadow-2xs">
                <p className="text-lg font-black text-rose-600 dark:text-rose-400 leading-tight">
                  {sessionAttendanceStats.absent}
                </p>
                <p className="text-[10px] text-rose-700 dark:text-rose-300 font-bold mt-0.5">Vắng</p>
              </div>
              <div className="rounded-2xl border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/40 p-2.5 text-center shadow-2xs">
                <p className="text-lg font-black text-amber-600 dark:text-amber-400 leading-tight">
                  {sessionAttendanceStats.excused}
                </p>
                <p className="text-[10px] text-amber-700 dark:text-amber-300 font-bold mt-0.5">Có phép</p>
              </div>
              <div className="rounded-2xl border border-blue-200/70 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/40 p-2.5 text-center shadow-2xs col-span-2 sm:col-span-1">
                <p className="text-lg font-black text-blue-600 dark:text-sky-400 leading-tight">
                  {sessionAttendanceStats.rate}%
                </p>
                <p className="text-[10px] text-blue-700 dark:text-sky-300 font-bold mt-0.5">Chuyên cần</p>
              </div>
            </div>

            {/* Policy notice when locked / outside attendance day */}
            {attendancePolicy && attendancePolicy.canMarkAttendance === false && attendancePolicy.reason && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                {attendancePolicy.reason}
              </div>
            )}

            {/* Quick Actions, Filter Pills & Search */}
            <div className="flex flex-col gap-2.5 pt-1">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Tìm học viên..."
                    className="w-full rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500 shadow-2xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={attendancePolicy?.canMarkAttendance === false}
                    onClick={() => handleMarkAllAttendance("present")}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 hover:bg-emerald-100 transition disabled:opacity-50"
                  >
                    <Check className="inline h-3 w-3 mr-0.5" /> Tất cả Có mặt
                  </button>
                  <button
                    type="button"
                    disabled={attendancePolicy?.canMarkAttendance === false}
                    onClick={handleSyncSelfCheckIn}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 hover:bg-sky-100 transition disabled:opacity-50"
                    title="Đánh dấu Có mặt cho học viên đã tự bấm báo có mặt"
                  >
                    <CheckCircle2 className="inline h-3 w-3 mr-0.5" /> Đồng bộ tự check-in ({selfCheckedInCount})
                  </button>
                  <button
                    type="button"
                    disabled={attendancePolicy?.canMarkAttendance === false}
                    onClick={() => handleMarkAllAttendance("absent")}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300 hover:bg-rose-100 transition disabled:opacity-50"
                  >
                    <X className="inline h-3 w-3 mr-0.5" /> Tất cả Vắng
                  </button>
                  <button
                    type="button"
                    onClick={loadAttendance}
                    disabled={loadingAttendance}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 transition"
                    title="Tải lại"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingAttendance ? "animate-spin" : ""}`} />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {[
                  { id: "all", label: `Tất cả (${attendanceRoster.length})` },
                  ...(selfCheckedInCount > 0 ? [{ id: "self_checked", label: `Tự check-in (${selfCheckedInCount})` }] : []),
                  { id: "absent", label: `Vắng (${sessionAttendanceStats.absent})` },
                  { id: "excused", label: `Có phép (${sessionAttendanceStats.excused})` },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStudentStatusFilter(pill.id)}
                    className={`rounded-lg px-2.5 py-1 font-bold transition ${
                      studentStatusFilter === pill.id
                        ? "bg-[#102f63] text-white dark:bg-sky-600"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Attendance Table */}
            {loadingAttendance ? (
              <div className="py-8">
                <Loading loading text="Đang tải danh sách điểm danh..." fullScreen={false} />
              </div>
            ) : filteredAttendanceStudents.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">Không có học viên nào.</p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200/80 dark:border-slate-700 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3 w-10 text-center">STT</th>
                      <th className="py-2.5 px-3 min-w-[180px]">Học Viên</th>
                      <th className="py-2.5 px-3 w-64 text-center">Trạng Thái</th>
                      <th className="py-2.5 px-3 min-w-[160px]">Ghi Chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAttendanceStudents.map((st, idx) => {
                      const record = attendanceRecords[st.id] || { status: "present", note: "" };
                      const displayName = st.name || st.username || st.email || "Học viên";
                      return (
                        <tr key={st.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition">
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-400">{idx + 1}</td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              <img
                                src={getAvatarUrl(st)}
                                onError={handleAvatarError}
                                alt={displayName}
                                className="w-7 h-7 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="font-bold text-[#102f63] dark:text-white truncate text-xs">{displayName}</p>
                                <p className="text-[10px] text-slate-400 font-mono truncate">{st.email}</p>
                                {st.attendance_source === "student" && (
                                  <span className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                    <Check className="h-2.5 w-2.5" /> HV tự báo có mặt
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleAttendanceStatusChange(st.id, "present")}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                  record.status === "present"
                                    ? "bg-emerald-600 text-white shadow-2xs"
                                    : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                                }`}
                              >
                                <Check className="inline h-2.5 w-2.5 mr-0.5" /> Có mặt
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAttendanceStatusChange(st.id, "absent")}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                  record.status === "absent"
                                    ? "bg-rose-600 text-white shadow-2xs"
                                    : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                                }`}
                              >
                                <X className="inline h-2.5 w-2.5 mr-0.5" /> Vắng
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAttendanceStatusChange(st.id, "excused")}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                  record.status === "excused"
                                    ? "bg-amber-500 text-white shadow-2xs"
                                    : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100"
                                }`}
                              >
                                <Clock className="inline h-2.5 w-2.5 mr-0.5" /> Phép
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={record.note || ""}
                              onChange={(e) => handleAttendanceNoteChange(st.id, e.target.value)}
                              placeholder="Ghi chú buổi này..."
                              className="w-full rounded-lg border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-blue-500"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Bottom Summary & Save Bar */}
            {attendanceRoster.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/90 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-800/60">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Có mặt: <strong className="font-black text-emerald-600 dark:text-emerald-400">{sessionAttendanceStats.present}</strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Vắng: <strong className="font-black text-rose-600 dark:text-rose-400">{sessionAttendanceStats.absent}</strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Có phép: <strong className="font-black text-amber-600 dark:text-amber-400">{sessionAttendanceStats.excused}</strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Tỉ lệ: <strong className="font-black text-blue-600 dark:text-sky-400">{sessionAttendanceStats.rate}%</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSaveAttendance}
                  disabled={savingAttendance || loadingAttendance || attendancePolicy?.canMarkAttendance === false}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-bold text-white shadow-md shadow-blue-500/20 transition active:scale-95 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {savingAttendance ? "Đang lưu điểm danh..." : "Lưu & chốt điểm danh"}
                </button>
              </div>
            )}
          </section>
        )}
        {activeTab === "content" && (
          <section className="rounded-3xl border border-white/80 bg-white/92 p-6 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-sky-300 shadow-2xs">
                <BookOpen className="h-4 w-4" />
              </span>
              <h2 className="text-base font-black text-[#102f63] dark:text-white">Nội Dung Giảng Dạy Buổi Này</h2>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-wrap">
              {session.description || "Chuẩn bị nội dung, slide và hoạt động học tập cho buổi này tại đây."}
            </p>
            <div className="pt-2">
              <Link
                to={`${classBasePath}/curriculum`}
                className="inline-flex items-center gap-2 rounded-2xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-blue-500/20 transition hover:bg-blue-700"
              >
                <BookOpen className="h-4 w-4" /> Xem chi tiết giáo trình khóa học
              </Link>
            </div>
          </section>
        )}
        {activeTab === "vocabulary" && (
          <TeacherSessionVocabularyTab
            session={session}
            vocabularies={sessionVocabs}
            onAddWord={async (word) => {
              const response = await createSessionVocabulary(sessionId, word);
              setCurrentVocabSession((current) => ({
                ...(current || {}),
                vocabularies: [response.data, ...(current?.vocabularies || [])],
              }));
              return response.data;
            }}
            onUpdateWord={async (wordId, word) => {
              const response = await updateSessionVocabulary(wordId, word);
              setCurrentVocabSession((current) => current ? {
                ...current,
                vocabularies: current.vocabularies.map((item) => (
                  String(item.id) === String(wordId) ? response.data : item
                )),
              } : current);
              return response.data;
            }}
            onDeleteWord={async (wordId) => {
              await deleteSessionVocabulary(wordId);
              setCurrentVocabSession((current) => current ? {
                ...current,
                vocabularies: current.vocabularies.filter((word) => String(word.id) !== String(wordId)),
              } : current);
            }}
            onBatchImport={async (words) => {
              const response = await batchImportSessionVocabulary(sessionId, words);
              setCurrentVocabSession((current) => ({
                ...(current || {}),
                vocabularies: [...(response.data?.vocabularies || []), ...(current?.vocabularies || [])],
              }));
              return response.data;
            }}
            onSuggestVocabulary={(options) => suggestSessionVocabulary(sessionId, options)}
          />
        )}
        {activeTab === "formulas" && (
          <TeacherSessionFormulaTab
            session={session}
            formulas={sessionFormulas}
            onAddFormula={async (formula) => {
              const response = await createSessionFormulaApi(sessionId, formula);
              setCurrentFormulaSession((current) => ({
                ...(current || { sessionId: String(sessionId) }),
                formulas: [response.data, ...(current?.formulas || [])],
              }));
              return response.data;
            }}
            onDeleteFormula={async (formulaId) => {
              try {
                await deleteFormulaApi(formulaId);
                setCurrentFormulaSession((current) => current ? {
                  ...current,
                  formulas: current.formulas.filter((formula) => String(formula.id) !== String(formulaId)),
                } : current);
                toast.success("Đã xóa công thức.");
              } catch (requestError) {
                toast.error(requestError.message || "Không thể xóa công thức.");
              }
            }}
          />
        )}
        {activeTab === "tasks" && (
          <TeacherSessionTasks
            tasks={tasks}
            classId={classId}
            sessionId={sessionId}
            assessmentBasePath={assessmentBasePath}
            onCreateHomework={() => setIsCreateHomeworkOpen(true)}
            onCreateSessionQuiz={() => navigate(
              assessmentBasePath === "/admin"
                ? `/admin/quizzes?classId=${classId}&sessionId=${sessionId}&scope=session&new=1`
                : `/lms/teacher/create?type=quiz&classId=${classId}&sessionId=${sessionId}&scope=session`
            )}
            onOpenGrading={(assignmentId) => navigate(`${gradingPath}?classId=${classId}&sessionId=${sessionId}&assignmentId=${assignmentId}`)}
            onPublishQuiz={async (quizId) => {
              try {
                await publishTeacherQuiz(quizId);
                toast.success("Đã công bố Quiz thành công — học viên đã có thể nhìn thấy bài!");
                await loadData();
              } catch (err) {
                toast.error(err?.message || "Không thể công bố Quiz.");
              }
            }}
            onOpenQuizEditor={(quizId) => navigate(`${assessmentBasePath}/quizzes?classId=${classId}&sessionId=${sessionId}&quizId=${quizId}`)}
          />
        )}
        {activeTab === "files" && (
          <TeacherSessionFiles
            files={files}
            isUploading={isUploading}
            onUpload={handleUpload}
            onReuse={openReuseLibrary}
            onDelete={handleDeleteFile}
            uploadFile={uploadFile}
            uploadProgress={uploadProgress}
            onRetryUpload={() => executeUploadFile(uploadFile)}
            onCancelUpload={() => {
              setUploadProgress(null);
              setUploadFile(null);
            }}
          />
        )}
        {activeTab === "announcements" && <TeacherSessionAnnouncements announcements={announcements} onCreate={handleCreateAnnouncement} />}
        {activeTab === "results" && <TeacherSessionResults tasks={tasks} />}
        {isCreateHomeworkOpen && <CreateAssignmentModal isOpen classId={classId} sessionId={sessionId} sessionTitle={session.title} homeworkOnly onClose={() => setIsCreateHomeworkOpen(false)} onCreated={loadData} />}
        {isReuseOpen && (
          <ReusableFileModal
            files={reusableFiles}
            loading={reuseLoading}
            search={reuseSearch}
            attachingFileId={attachingFileId}
            onSearchChange={setReuseSearch}
            onSearch={() => loadReusableFiles(reuseSearch)}
            onAttach={handleAttachReusableFile}
            onClose={() => setIsReuseOpen(false)}
          />
        )}
        {isContentReuseDrawerOpen && (
          <SessionContentReuseDrawer
            classId={classId}
            sessionId={sessionId}
            sessionTitle={session.title}
            onClose={() => setIsContentReuseDrawerOpen(false)}
            onImported={loadData}
          />
        )}
      </div>
    </div>
  );
}

function TeacherOverviewTab({
  session,
  tasks,
  files,
  announcements,
  classId,
  sessionId,
  gradingPath,
  setSearchParams,
  navigate,
  setIsCreateHomeworkOpen,
}) {
  return (
    <div className="space-y-4">
      {/* 2. Main content grid */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Left column (2 cols): Tasks + Content */}
        <div className="space-y-4 lg:col-span-2">
          {/* Card: Bài tập & Quiz của buổi */}
          <div className="rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-black text-[#102f63] dark:text-white">Bài tập & Quiz của buổi</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Theo dõi nộp bài và chấm điểm của học viên</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateHomeworkOpen(true)}
                  className="rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm shadow-blue-500/20 transition hover:from-blue-700 hover:to-indigo-700"
                >
                  + Giao bài tập
                </button>
                <button
                  type="button"
                  onClick={() => setSearchParams({ tab: "tasks" })}
                  className="text-xs font-bold text-blue-600 hover:underline dark:text-sky-400"
                >
                  Tất cả ({tasks.length}) →
                </button>
              </div>
            </div>

            {tasks.length === 0 ? (
              <p className="py-6 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
                Chưa có bài tập hoặc quiz nào cho buổi học này. Bấm &quot;+ Giao bài tập&quot; để tạo bài mới.
              </p>
            ) : (
              <div className="mt-3.5 space-y-2.5">
                {tasks.slice(0, 4).map((task) => (
                  <article
                    key={`${task.type}-${task.id}`}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-white/80 bg-white/85 p-3.5 shadow-2xs backdrop-blur-md transition hover:bg-white dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800/90 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                          task.type === "quiz"
                            ? "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300"
                            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        }`}>
                          {task.type === "quiz" ? "QUIZ" : "BÀI TẬP"}
                        </span>
                        <h3 className="truncate text-xs font-bold text-[#102f63] dark:text-white">{task.title}</h3>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Đã nộp: {task.submittedCount || 0}/{task.totalCount || 0}
                        {Number(task.pendingGradingCount) > 0 && (
                          <span className="ml-2 font-bold text-rose-600 dark:text-rose-400">
                            · Cần chấm: {task.pendingGradingCount}
                          </span>
                        )}
                      </p>
                    </div>

                    {task.type === "quiz" ? (
                      <span className="shrink-0 text-xs font-bold text-violet-600 dark:text-violet-400">Tự động chấm</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigate(`${gradingPath}?classId=${classId}&sessionId=${sessionId}&assignmentId=${task.id}`)}
                        className="shrink-0 rounded-xl border border-emerald-300/80 bg-emerald-50/60 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                      >
                        Chấm bài
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>

          {/* Card: Nội dung buổi học */}
          <div className="rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h2 className="text-sm font-black text-[#102f63] dark:text-white">Nội dung buổi dạy</h2>
              </div>
              <button
                type="button"
                onClick={() => setSearchParams({ tab: "content" })}
                className="text-xs font-bold text-blue-600 hover:underline dark:text-sky-400"
              >
                Chỉnh sửa →
              </button>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {session.description || "Chưa có ghi chú nội dung cho buổi học này. Giáo viên có thể thêm mô tả và tài liệu bài giảng."}
            </p>
          </div>
        </div>

        {/* Right column (1 col): Announcements + Files */}
        <div className="space-y-4">
          {/* Card: Thông báo */}
          <div className="rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <h2 className="text-sm font-black text-[#102f63] dark:text-white">Thông báo ({announcements.length})</h2>
              <button
                type="button"
                onClick={() => setSearchParams({ tab: "announcements" })}
                className="text-xs font-bold text-blue-600 hover:underline dark:text-sky-400"
              >
                Gửi mới →
              </button>
            </div>
            {announcements.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-400">Chưa có thông báo nào trong buổi này.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {announcements.slice(0, 3).map((item) => (
                  <div key={item.id} className="rounded-2xl border border-white/80 bg-white/85 p-3 shadow-2xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-800/60">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-xs font-bold text-[#102f63] dark:text-white">{item.title}</h3>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {item.status === "scheduled" ? "Hẹn giờ" : item.created_at ? new Date(item.created_at).toLocaleDateString("vi-VN") : ""}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">{item.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Card: Tài liệu */}
          <div className="rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <h2 className="text-sm font-black text-[#102f63] dark:text-white">Tài liệu học tập ({files.length})</h2>
              <button
                type="button"
                onClick={() => setSearchParams({ tab: "files" })}
                className="text-xs font-bold text-blue-600 hover:underline dark:text-sky-400"
              >
                Tải lên →
              </button>
            </div>
            {files.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-400">Chưa có tài liệu nào được đính kèm.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {files.slice(0, 3).map((file) => {
                  const k = kindForFile(file.mimeType || file.mime_type, file.name);
                  const cfg = kindConfig[k] || kindConfig.other;
                  const Icon = cfg.icon;
                  return (
                    <div key={file.instanceId || file.id} className="flex items-center justify-between gap-2 rounded-2xl border border-white/80 bg-white/85 p-2.5 shadow-2xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-800/60">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[11px] font-bold ${cfg.badge}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#102f63] dark:text-white">{file.name}</p>
                          <p className="text-[10px] text-slate-400">{formatBytes(file.size_bytes)}</p>
                        </div>
                      </div>
                      {(file.downloadUrl || file.viewUrl || file.file_url) && (
                        <a
                          href={file.downloadUrl || file.viewUrl || file.file_url}
                          target="_blank"
                          rel="noreferrer"
                          download
                          className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          title="Tải về"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TeacherSessionTasks({ tasks, onCreateHomework, onCreateSessionQuiz, onOpenGrading, onPublishQuiz, onOpenQuizEditor }) {
  const inSessionQuizzes = tasks.filter((task) => task.type === "quiz" && task.activityScope !== "homework");
  const homeworks = tasks.filter((task) => task.type !== "quiz" || task.activityScope === "homework");
  return (
    <section className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-3xl border border-violet-200/80 bg-gradient-to-br from-violet-50/90 via-purple-50/40 to-white/95 p-5 shadow-[0_12px_35px_rgba(109,40,217,0.06)] backdrop-blur-xl dark:border-violet-900/60 dark:bg-none dark:bg-violet-950/20 sm:p-6">
          <span className="rounded-full bg-violet-600 px-2.5 py-1 text-[10px] font-black text-white shadow-2xs">TRONG BUỔI HỌC</span>
          <h2 className="mt-3 text-base font-black text-[#102f63] dark:text-white">Quiz trắc nghiệm tại lớp</h2>
          <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Học viên làm ngay trong không gian buổi học. Hệ thống chấm tự động.</p>
          <button type="button" onClick={onCreateSessionQuiz} className="mt-4 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-violet-500/20 transition hover:bg-violet-500">Tạo Quiz buổi học</button>
        </article>
        <article className="rounded-3xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-teal-50/40 to-white/95 p-5 shadow-[0_12px_35px_rgba(5,150,105,0.06)] backdrop-blur-xl dark:border-emerald-900/60 dark:bg-none dark:bg-emerald-950/20 sm:p-6">
          <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-black text-white shadow-2xs">BÀI TẬP VỀ NHÀ</span>
          <h2 className="mt-3 text-base font-black text-[#102f63] dark:text-white">Giao file tự luận hoặc Quiz về nhà</h2>
          <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Có hạn nộp; bài file đi vào Cổng chấm tổng, Quiz được chấm tự động.</p>
          <button type="button" onClick={onCreateHomework} className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-emerald-500/20 transition hover:bg-emerald-500">Giao bài tập về nhà</button>
        </article>
      </div>
      <TaskGroup title="Quiz làm trong buổi" tasks={inSessionQuizzes} empty="Chưa có Quiz cho buổi học này." onPublishQuiz={onPublishQuiz} onOpenQuizEditor={onOpenQuizEditor} />
      <TaskGroup title="Bài tập về nhà của buổi" tasks={homeworks} empty="Chưa giao bài tập về nhà." onOpenGrading={onOpenGrading} onPublishQuiz={onPublishQuiz} onOpenQuizEditor={onOpenQuizEditor} />
    </section>
  );
}

function TaskGroup({ title, tasks, empty, onOpenGrading, onPublishQuiz, onOpenQuizEditor }) {
  const [publishingId, setPublishingId] = useState(null);
  const now = Date.now();
  return (
    <section className="rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
        <h2 className="text-base font-black text-[#102f63] dark:text-white">{title}</h2>
        <span className="rounded-full border border-sky-200/80 bg-sky-50 px-2.5 py-1 text-[10px] font-bold text-sky-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">{tasks.length}</span>
      </div>
      {tasks.length ? (
        <div className="space-y-2.5">
          {tasks.map((task) => {
            const isQuiz = task.type === "quiz";
            const quizStatus = String(task.status || "PUBLISHED").toUpperCase();
            const isDraftQuiz = isQuiz && quizStatus === "DRAFT";
            const isScheduledQuiz = isQuiz && quizStatus === "PUBLISHED" && task.availableFrom && new Date(task.availableFrom).getTime() > now;
            return (
              <article key={`${task.type}-${task.id}`} className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-2xs backdrop-blur-md sm:flex-row sm:items-center ${isDraftQuiz ? "border-amber-300/90 bg-amber-50/50 dark:border-amber-800/80 dark:bg-amber-950/20" : "border-white/80 bg-white/85 dark:border-slate-800 dark:bg-slate-800/60"}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${isQuiz ? "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"}`}>
                      {isQuiz ? "QUIZ TỰ CHẤM" : "NỘP FILE / TỰ LUẬN"}
                    </span>
                    {isDraftQuiz && (
                      <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[10px] font-black text-amber-800 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                        NHÁP — HV chưa thấy
                      </span>
                    )}
                    {isScheduledQuiz && (
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                        Sắp mở · {new Date(task.availableFrom).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
                      </span>
                    )}
                    {isQuiz && !isDraftQuiz && !isScheduledQuiz && (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Đã công bố
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 text-sm font-black text-[#102f63] dark:text-white">{task.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Đã nộp: {task.submittedCount || 0}/{task.totalCount || 0}
                    {task.pendingGradingCount ? ` · Cần chấm: ${task.pendingGradingCount}` : ""}
                    {task.dueDate ? ` · Hạn: ${new Date(task.dueDate).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}
                  </p>
                </div>
                {isQuiz ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isDraftQuiz && onPublishQuiz && (
                      <button
                        type="button"
                        disabled={publishingId === task.id}
                        onClick={async () => {
                          setPublishingId(task.id);
                          try {
                            await onPublishQuiz(task.id);
                          } finally {
                            setPublishingId(null);
                          }
                        }}
                        className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {publishingId === task.id ? "Đang công bố..." : "Công bố ngay"}
                      </button>
                    )}
                    {onOpenQuizEditor && (
                      <button
                        type="button"
                        onClick={() => onOpenQuizEditor(task.id)}
                        className="rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs font-bold text-violet-700 transition hover:bg-violet-50 dark:border-violet-800 dark:bg-slate-900 dark:text-violet-300"
                      >
                        Chỉnh đề / lịch
                      </button>
                    )}
                  </div>
                ) : (
                  <button type="button" onClick={() => onOpenGrading?.(task.id)} className="rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-700 shadow-2xs transition hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300">
                    Mở Cổng chấm
                  </button>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="py-5 text-center text-xs text-slate-500">{empty}</p>
      )}
    </section>
  );
}

function TeacherSessionFiles({
  files,
  isUploading,
  onUpload,
  onReuse,
  onDelete,
  uploadFile,
  uploadProgress,
  onRetryUpload,
  onCancelUpload,
}) {
  return (
    <section className="space-y-4">
      {/* Header banner with frosted glass */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 ring-1 ring-emerald-200 dark:ring-emerald-800/50 shadow-2xs">
            <FolderOpen className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-black text-[#102f63] dark:text-white">
              Tài liệu học tập của buổi
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Tài liệu tải lên sẽ hiển thị ngay cho học viên trong buổi học này ({files.length} tệp).
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onReuse}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-700 shadow-sm transition hover:bg-blue-600 hover:text-white"
          >
            <Library className="h-4 w-4" />
            Chọn từ kho
          </button>
          <label className={`inline-flex shrink-0 items-center justify-center gap-2 cursor-pointer rounded-2xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-500/20 transition active:scale-95 ${isUploading ? "pointer-events-none opacity-50" : ""}`}>
            <UploadCloud className="h-4 w-4" />
            <span>{isUploading ? "Đang tải lên..." : "Tải tài liệu mới"}</span>
            <input type="file" className="hidden" disabled={isUploading} onChange={onUpload} />
          </label>
        </div>
      </div>

      {/* Ô thông báo tiến độ & cảnh báo lỗi chi tiết */}
      {uploadProgress && (
        <FileUploadProgressBox
          file={uploadFile}
          progress={uploadProgress}
          onRetry={onRetryUpload}
          onCancel={onCancelUpload}
        />
      )}

      {files.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {files.map((file) => {
            const kind = kindForFile(file.mimeType || file.mime_type, file.name);
            const kindInfo = kindConfig[kind] || kindConfig.other;
            const IconComponent = kindInfo.icon;
            const downloadUrl = file.downloadUrl || file.download_url;

            return (
              <article
                key={file.instanceId || file.id}
                className="group relative flex flex-col justify-between gap-3 rounded-2xl border border-white/80 bg-white/88 p-4.5 shadow-2xs backdrop-blur-md transition-all hover:border-emerald-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-700/60"
              >
                <div className="flex items-start gap-3">
                  <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${kindInfo.badge}`}>
                    <IconComponent className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3
                      className="truncate text-sm font-bold text-[#102f63] dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition"
                      title={file.name}
                    >
                      {file.name}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-bold uppercase tracking-wider text-[10px] text-slate-600 dark:text-slate-300">
                        {kindInfo.label}
                      </span>
                      {(file.sizeBytes || file.size_bytes) && (
                        <span>{formatBytes(file.sizeBytes || file.size_bytes)}</span>
                      )}
                      {file.uploadedAt && (
                        <span>• {new Date(file.uploadedAt).toLocaleDateString("vi-VN")}</span>
                      )}
                      {file.isReused && (
                        <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                          Dùng lại từ kho
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800/80 pt-3">
                  {downloadUrl ? (
                    <a
                      href={downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-600 hover:text-white dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-600 transition"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Mở / Tải file</span>
                    </a>
                  ) : <span />}

                  <button
                    type="button"
                    onClick={() => onDelete(file)}
                    className="inline-flex items-center gap-1 rounded-xl p-1.5 text-xs font-medium text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition"
                    title="Xóa tài liệu khỏi buổi học"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span className="text-[11px]">{file.placementId ? "Gỡ" : "Xóa"}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={FileText}
          title="Chưa có tài liệu cho buổi học này"
          description="Tải lên slide bài giảng, đề thi hoặc tài liệu đính kèm để học viên xem trong buổi này."
        />
      )}
    </section>
  );
}

function ReusableFileModal({
  files,
  loading,
  search,
  attachingFileId,
  onSearchChange,
  onSearch,
  onAttach,
  onClose,
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#102f63]/45 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-600 text-white">
              <Library className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-black text-[#102f63] dark:text-white">Chọn tài liệu đã có</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">File chỉ được lưu một lần; buổi học này dùng chung liên kết an toàn.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200" aria-label="Đóng kho tài liệu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSearch();
          }}
          className="flex gap-2 border-b border-slate-100 p-4 dark:border-slate-800"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Tìm theo tên tài liệu..."
              className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <button type="submit" className="rounded-xl bg-[#102f63] px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-700">
            Tìm kiếm
          </button>
        </form>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loading ? (
            <p className="py-10 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">Đang tải kho tài liệu...</p>
          ) : files.length === 0 ? (
            <div className="py-10 text-center">
              <Library className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-bold text-slate-700 dark:text-slate-200">Không còn tài liệu phù hợp để gắn</p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">Kho chỉ hiển thị tài liệu cùng khóa học mà bạn có quyền sử dụng.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {files.map((file) => {
                const kind = kindForFile(file.mimeType, file.name);
                const config = kindConfig[kind] || kindConfig.other;
                const Icon = config.icon;
                const attaching = String(attachingFileId || "") === String(file.id);
                return (
                  <article key={file.id} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-3.5 transition hover:border-blue-300 hover:bg-blue-50/30 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-slate-700 dark:hover:bg-slate-800">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${config.badge}`}>
                        <Icon className="h-4.5 w-4.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[#102f63] dark:text-white" title={file.name}>{file.name}</p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {file.sourceClassTitle || file.courseTitle || "Kho tài liệu chung"}
                          {file.sourceSessionTitle ? ` · ${file.sourceSessionTitle}` : ""}
                          {file.reuseCount ? ` · đã dùng lại ${file.reuseCount} lần` : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(attachingFileId)}
                      onClick={() => onAttach(file)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {attaching ? "Đang gắn..." : "Dùng tài liệu"}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TeacherSessionResults({ tasks }) {
  return tasks.length ? (
    <section className="overflow-x-auto rounded-3xl border border-white/80 bg-white/92 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90">
      <table className="w-full text-left text-xs">
        <thead className="bg-sky-50/50 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800">
          <tr>
            <th className="p-4 font-black">Nhiệm vụ</th>
            <th className="p-4 text-center font-black">Đã nộp</th>
            <th className="p-4 text-center font-black">Điểm TB</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {tasks.map((task) => (
            <tr key={`${task.type}-${task.id}`} className="hover:bg-white/60 transition">
              <td className="p-4 font-bold text-[#102f63] dark:text-white">{task.title}</td>
              <td className="p-4 text-center">{task.submittedCount || 0}/{task.totalCount || 0}</td>
              <td className="p-4 text-center font-black text-blue-600">{task.avgScore ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  ) : (
    <EmptyState icon={GraduationCap} title="Chưa có kết quả" description="Kết quả của các nhiệm vụ trong buổi học sẽ tổng hợp tại đây." />
  );
}

function TeacherSessionAnnouncements({ announcements, onCreate }) {
  const [form, setForm] = useState({ title: "", message: "", linkUrl: "", attachmentUrl: "", scheduledAt: "" });
  const [saving, setSaving] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim() || !form.message.trim()) return toast.error("Nhập tiêu đề và nội dung thông báo.");
    setSaving(true);
    try {
      await onCreate({ ...form, title: form.title.trim(), message: form.message.trim(), scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined });
      setForm({ title: "", message: "", linkUrl: "", attachmentUrl: "", scheduledAt: "" });
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="space-y-5">
      <form onSubmit={submit} className="rounded-3xl border border-white/80 bg-white/92 p-5 shadow-[0_12px_35px_rgba(49,91,125,0.08)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-sky-300 shadow-2xs">
            <Bell className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-black text-[#102f63] dark:text-white">Gửi thông báo cho buổi học</h2>
            <p className="mt-0.5 text-xs text-slate-500">Gửi ngay hoặc hẹn giờ; có thể đính kèm liên kết/tài liệu đã tải lên.</p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="rounded-2xl border border-slate-200 bg-white/90 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-900" placeholder="Tiêu đề thông báo" />
          <input type="datetime-local" value={form.scheduledAt} onChange={(event) => setForm({ ...form, scheduledAt: event.target.value })} className="rounded-2xl border border-slate-200 bg-white/90 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-900" />
        </div>
        <textarea value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} className="mt-3 min-h-28 w-full rounded-2xl border border-slate-200 bg-white/90 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-900" placeholder="Nội dung học viên sẽ nhận" />
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input value={form.linkUrl} onChange={(event) => setForm({ ...form, linkUrl: event.target.value })} className="rounded-2xl border border-slate-200 bg-white/90 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-900" placeholder="Liên kết cần mở (không bắt buộc)" />
          <input value={form.attachmentUrl} onChange={(event) => setForm({ ...form, attachmentUrl: event.target.value })} className="rounded-2xl border border-slate-200 bg-white/90 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-900" placeholder="Liên kết tài liệu đính kèm (không bắt buộc)" />
        </div>
        <button disabled={saving} className="mt-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 transition hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50">
          {saving ? "Đang lưu..." : form.scheduledAt ? "Lên lịch gửi" : "Gửi ngay"}
        </button>
      </form>
      <div className="space-y-3">
        {announcements.length ? (
          announcements.map((item) => (
            <article key={item.id} className="rounded-2xl border border-white/80 bg-white/85 p-5 shadow-2xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900">
              <div className="flex justify-between gap-3">
                <h3 className="text-sm font-black text-[#102f63] dark:text-white">{item.title}</h3>
                <span className="text-[10px] font-bold text-slate-500">{item.status === "scheduled" ? `Hẹn ${new Date(item.scheduledAt).toLocaleString("vi-VN")}` : item.status === "sent" ? "Đã gửi" : item.status}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-300">{item.message}</p>
            </article>
          ))
        ) : (
          <EmptyState icon={Bell} title="Chưa có thông báo" description="Thông báo gửi cho buổi này sẽ được lưu tại đây." />
        )}
      </div>
    </section>
  );
}
