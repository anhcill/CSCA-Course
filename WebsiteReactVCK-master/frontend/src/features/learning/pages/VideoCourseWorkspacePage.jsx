import { RecordReports } from "../components/RecordReports";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, Link, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import toast from "react-hot-toast";
import {
  BookOpen,
  ChevronRight,
  Lock,
  Play,
  Sparkles,
} from "lucide-react";
import { enterAssessmentFullscreen } from "../../../utils/assessmentDisplay.js";
import { useAuthContext } from "../../../context/AuthContext";
import { useTheme } from "../../../context/ThemeContext";
import {
  fetchVideoCourseWorkspace,
  confirmRecordReading,
  saveVideoCourseUnitNote,
  deleteVideoCourseUnitNote,
} from "../../api/lmsClient";
import { fetchMyTrustedDevices } from "../../api/accountSecurityClient";
import { LoadingState, ErrorState } from "../../../components/common/StateView";
import BunnyStreamPlayer from "../components/BunnyStreamPlayer";
import { formatTimeMMSS } from "../utils/videoTime";
import DocumentPreviewModal from "../components/DocumentPreviewModal";
import VideoWorkspaceHeader from "../components/videoWorkspace/VideoWorkspaceHeader";
import MolyPracticeBanner from "../components/videoWorkspace/MolyPracticeBanner";
import UnitControlBar from "../components/videoWorkspace/UnitControlBar";
import VideoWorkspaceTabs from "../components/videoWorkspace/VideoWorkspaceTabs";
import CurriculumSidebar, {
  MobileCurriculumDrawer,
} from "../components/videoWorkspace/CurriculumSidebar";
import TheoryTabPanel from "../components/videoWorkspace/TheoryTabPanel";
import FilesTabPanel from "../components/videoWorkspace/FilesTabPanel";
import UnitSurvey from "../components/videoWorkspace/UnitSurvey";
import ExercisesTabPanel from "../components/videoWorkspace/ExercisesTabPanel";
import VocabularyTabPanel from "../components/videoWorkspace/VocabularyTabPanel";
import FormulasTabPanel from "../components/videoWorkspace/FormulasTabPanel";
import NotesTabPanel from "../components/videoWorkspace/NotesTabPanel";
import TrustedDevicesModal from "../components/videoWorkspace/TrustedDevicesModal";
import {
  getSlideFiles,
  hasTheoryContent,
  isVideoRequirementCompleted,
  pickSmartDefaultTab,
  recomputeSequentialLocks,
} from "../components/videoWorkspace/workspaceUtils";

export default function VideoCourseWorkspacePage() {
  const { offeringId, unitId: paramUnitId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const handledAssessmentCompletionRef = useRef(false);
  const playerContainerRef = useRef(null);
  const lastInitializedUnitIdRef = useRef(null);
  const { authUser } = useAuthContext();
  const { isDarkMode, toggleTheme } = useTheme();

  const [workspaceData, setWorkspaceData] = useState(null);
  const [activeUnitId, setActiveUnitId] = useState(paramUnitId || null);
  const [activeTab, setActiveTab] = useState("theory");
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [mobileCurriculumOpen, setMobileCurriculumOpen] = useState(false);

  // Video Player & Watch Progress state
  const [currentProgressSeconds, setCurrentProgressSeconds] = useState(0);
  const [unitWatchPercent, setUnitWatchPercent] = useState(0);
  const [seekRequest, setSeekRequest] = useState(null);
  const [playerRefreshTrigger, setPlayerRefreshTrigger] = useState(0);
  const [playerLiveState, setPlayerLiveState] = useState({
    currentTime: 0,
    watchedSeconds: 0,
    unitDurationSeconds: 0,
    completionPercent: 0,
    partCompletionPercent: 0,
    selectedPartIndex: 0,
    partCount: 1,
    isCompleted: false,
    saveStatus: "saved",
    tokenLoading: false,
    hasError: false,
  });

  // Document preview modal state
  const [previewFile, setPreviewFile] = useState(null);
  const [showInlineSlidePreview, setShowInlineSlidePreview] = useState(true);

  // Vocabulary & Formula interactive filters
  const [vocabSearch, setVocabSearch] = useState("");
  const [vocabFlashcardMode, setVocabFlashcardMode] = useState(false);
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [formulaSubjectFilter, setFormulaSubjectFilter] = useState("ALL");

  // Notes state
  const [notes, setNotes] = useState([]);
  const [newNoteText, setNewNoteText] = useState("");
  const [noteSubmitting, setNoteSubmitting] = useState(false);

  // Trusted devices modal
  const [trustedModalOpen, setTrustedModalOpen] = useState(false);
  const [deviceList, setDeviceList] = useState([]);
  const [deviceLoading, setDeviceLoading] = useState(false);

  // Load workspace data
  const loadWorkspace = useCallback(async (unitTarget) => {
    setLoading(true);
    setErrorMessage("");
    setErrorCode("");
    try {
      const res = await fetchVideoCourseWorkspace(offeringId, { unitId: unitTarget });
      if (res?.success && res.data) {
        const previewOnly = Boolean(res.data.capabilities?.isPublicPreviewAccess);
        const canSkipSequentialLocks =
          authUser?.role === "admin"
          || authUser?.role === "creator"
          || Boolean(res.data.capabilities?.isAdminPreview)
          || Boolean(res.data.capabilities?.canReviewFreely);
        const normalizedUnits = recomputeSequentialLocks(
          res.data.units || [],
          previewOnly,
          canSkipSequentialLocks,
        );
        const au = res.data.activeUnit;
        const activeMeta = au ? normalizedUnits.find((u) => String(u.id) === String(au.id)) : null;

        setWorkspaceData({
          ...res.data,
          units: normalizedUnits,
          activeUnit: au ? {
            ...au,
            isLocked: Boolean(activeMeta?.isLocked ?? au.isLocked),
            lockReason: activeMeta?.lockReason ?? au.lockReason ?? null,
            requiredPrevUnitId: activeMeta?.requiredPrevUnitId ?? au.requiredPrevUnitId ?? null,
            requiredPrevUnitTitle: activeMeta?.requiredPrevUnitTitle ?? au.requiredPrevUnitTitle ?? null,
            requiredPrevUnitNumber: activeMeta?.requiredPrevUnitNumber ?? au.requiredPrevUnitNumber ?? null,
          } : null,
        });

        if (au?.id) {
          const initLastPos = Number(au.watchProgress?.lastPositionSeconds || 0);
          const initPercent = Number(au.watchProgress?.completionPercent || 0);
          const initWatched = Number(au.watchProgress?.watchedSeconds || 0);
          const initDuration = Number(au.watchProgress?.durationSeconds || activeMeta?.videoDurationSeconds || 0);

          setActiveUnitId(au.id);
          setCurrentProgressSeconds(initLastPos);
          setUnitWatchPercent(initPercent);
          setPlayerLiveState({
            currentTime: initLastPos,
            watchedSeconds: initWatched,
            unitDurationSeconds: initDuration,
            completionPercent: initPercent,
            partCompletionPercent: initPercent,
            selectedPartIndex: 0,
            partCount: (au.videos || []).length || (au.video ? 1 : 0),
            isCompleted: Boolean(au.watchProgress?.isVideoCompleted ?? au.watchProgress?.isCompleted),
            saveStatus: "saved",
            tokenLoading: false,
            hasError: false,
          });
          setNotes((au.notes || []).map((n) => ({
            id: String(n.id),
            timestampSeconds: Number(n.timestampSeconds || 0),
            timestamp: formatTimeMMSS(n.timestampSeconds || 0),
            content: n.content,
          })));

          // Reset per-unit local state and select smart default tab whenever unit changes
          if (String(au.id) !== String(lastInitializedUnitIdRef.current)) {
            lastInitializedUnitIdRef.current = au.id;
            setVocabSearch("");
            setVocabFlashcardMode(false);
            setFlashcardIndex(0);
            setFlashcardFlipped(false);
            setFormulaSubjectFilter("ALL");
            setNewNoteText("");
            setSeekRequest(null);
            setPreviewFile(null);
            setShowInlineSlidePreview(true);
            setActiveTab(pickSmartDefaultTab(au, getSlideFiles(au)));
          }
        }
        return;
      }
      throw new Error(res?.message || "Không thể tải workspace khóa học video.");
    } catch (err) {
      setWorkspaceData(null);
      setNotes([]);
      setErrorMessage(err?.message || "Không thể tải không gian khóa học video.");
      setErrorCode(err?.errorCode || "");
    } finally {
      setLoading(false);
    }
  }, [authUser?.role, offeringId]);

  useEffect(() => {
    loadWorkspace(paramUnitId);
  }, [loadWorkspace, paramUnitId]);

  // Keep lessons sequential while eliminating duplicate API fetches on unit switch
  const handleSelectUnit = useCallback((unit) => {
    if (!unit) return;
    setMobileCurriculumOpen(false);
    if (String(unit.id) === String(activeUnitId)) return;

    const canSkipSequentialLocks =
      authUser?.role === "admin"
      || authUser?.role === "creator"
      || Boolean(workspaceData?.capabilities?.isAdminPreview)
      || Boolean(workspaceData?.capabilities?.canReviewFreely);

    if (!canSkipSequentialLocks && unit.isLocked) {
      toast.error(
        unit.lockReason
        || "Hoàn thành yêu cầu của bài trước để tiếp tục.",
        { duration: 8000 },
      );

      // If only the quiz remains, guide the learner directly to it.
      const currentMeta = (workspaceData?.units || []).find((u) => String(u.id) === String(activeUnitId));
      if (
        currentMeta
        && String(unit.requiredPrevUnitId) === String(currentMeta.id)
        && (currentMeta.isVideoCompleted || currentMeta.watchWaiverUntil)
        && !currentMeta.isQuizCompleted
      ) {
        setActiveTab("exercises");
      }
      return;
    }

    // Navigate only: paramUnitId change triggers loadWorkspace cleanly once.
    setActiveUnitId(unit.id);
    navigate(`/video-courses/${offeringId}/units/${unit.id}`, { replace: true });
  }, [
    activeUnitId,
    authUser?.role,
    navigate,
    offeringId,
    workspaceData?.capabilities?.canReviewFreely,
    workspaceData?.capabilities?.isAdminPreview,
    workspaceData?.units,
  ]);

  // Sync detected real video duration from player metadata into sidebar
  const handleDurationDetected = useCallback((targetUnitId, detectedSeconds) => {
    const cleanSec = Math.round(Number(detectedSeconds || 0));
    if (!targetUnitId || cleanSec <= 0) return;

    setWorkspaceData((prev) => {
      if (!prev) return prev;
      let changed = false;
      const nextUnits = (prev.units || []).map((u) => {
        if (String(u.id) !== String(targetUnitId)) return u;
        if (Number(u.videoDurationSeconds || 0) === cleanSec) return u;
        changed = true;
        return {
          ...u,
          videoDurationSeconds: cleanSec,
          durationMinutes: Math.max(1, Math.round(cleanSec / 60)),
        };
      });
      if (!changed) return prev;
      return {
        ...prev,
        units: recomputeSequentialLocks(
          nextUnits,
          Boolean(prev.capabilities?.isPublicPreviewAccess),
          authUser?.role === "admin"
            || authUser?.role === "creator"
            || Boolean(prev.capabilities?.isAdminPreview)
            || Boolean(prev.capabilities?.canReviewFreely),
        ),
      };
    });
  }, [authUser?.role]);

  // Sync live player state (currentTime, saveStatus, tokenLoading, etc.) for UnitControlBar
  const handlePlayerStateChange = useCallback((nextState) => {
    setPlayerLiveState(nextState);
    if (Number.isFinite(Number(nextState?.currentTime))) {
      setCurrentProgressSeconds(Number(nextState.currentTime));
    }
  }, []);

  // Sync live progress updates from BunnyStreamPlayer into workspace state (pure updater, no side-effect setState)
  const handlePlayerProgressChange = useCallback(({
    unitId: reportedUnitId,
    currentTimeSeconds,
    watchedSeconds,
    durationSeconds,
    completionPercent,
    isCompleted: videoReachedTarget,
  }) => {
    const targetId = reportedUnitId || activeUnitId;
    setCurrentProgressSeconds(currentTimeSeconds);
    setUnitWatchPercent(Number(completionPercent || 0));

    setWorkspaceData((prev) => {
      if (!prev) return prev;
      const rawUpdated = (prev.units || []).map((u) => {
        if (String(u.id) !== String(targetId)) return u;
        const mergedPercent = Math.min(100, Math.max(0, Number(completionPercent || 0)));
        const mergedWatched = Math.max(0, Number(watchedSeconds || 0));
        const mergedDuration = Number(durationSeconds || u.videoDurationSeconds || 0);
        const videoDone = Boolean(videoReachedTarget);
        const quizDone = Number(u.quizCount || 0) === 0 || Number(u.completedQuizCount || 0) >= Number(u.quizCount || 0);

        return {
          ...u,
          progressPercent: mergedPercent,
          watchedSeconds: mergedWatched,
          videoDurationSeconds: mergedDuration,
          durationMinutes: mergedDuration > 0 ? Math.max(1, Math.round(mergedDuration / 60)) : u.durationMinutes,
          isVideoCompleted: videoDone,
          isQuizCompleted: quizDone,
          isCompleted: videoDone && quizDone && !u.pendingActivity,
          lastPositionSeconds: currentTimeSeconds,
        };
      });

      const updatedUnits = recomputeSequentialLocks(
        rawUpdated,
        Boolean(prev.capabilities?.isPublicPreviewAccess),
        authUser?.role === "admin"
          || authUser?.role === "creator"
          || Boolean(prev.capabilities?.isAdminPreview)
          || Boolean(prev.capabilities?.canReviewFreely),
      );
      const completedCount = updatedUnits.filter((u) => u.isCompleted).length;
      const activeMeta = updatedUnits.find((u) => String(u.id) === String(activeUnitId));

      return {
        ...prev,
        units: updatedUnits,
        activeUnit: prev.activeUnit ? {
          ...prev.activeUnit,
          isLocked: Boolean(activeMeta?.isLocked),
          lockReason: activeMeta?.lockReason || null,
          requiredPrevUnitId: activeMeta?.requiredPrevUnitId || null,
          requiredPrevUnitTitle: activeMeta?.requiredPrevUnitTitle || null,
          requiredPrevUnitNumber: activeMeta?.requiredPrevUnitNumber || null,
        } : prev.activeUnit,
        progress: {
          completedUnits: completedCount,
          totalUnits: updatedUnits.length,
          overallPercent: updatedUnits.length > 0
            ? Math.round(
                updatedUnits.reduce(
                  (sum, unit) => sum + Math.min(100, Math.max(0, Number(unit.progressPercent || 0))),
                  0,
                ) / updatedUnits.length,
              )
            : 0,
        },
      };
    });
  }, [activeUnitId, authUser?.role]);

  // Seek video player to specific timestamp without switching to a nonexistent tab
  const handleJumpToTimestamp = useCallback((seconds) => {
    const sec = Math.max(0, Math.floor(Number(seconds) || 0));
    setSeekRequest({ seconds: sec, nonce: Date.now() });
    playerContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    toast.success(`Đã chuyển video tới mốc ${formatTimeMMSS(sec)}`);
  }, []);

  // Quick note from control bar button
  const handleQuickNoteAtTime = useCallback((seconds) => {
    const sec = Math.max(0, Math.floor(Number(seconds) || 0));
    setCurrentProgressSeconds(sec);
    setActiveTab("notes");
    toast.success(`Đang ghi chú tại mốc ${formatTimeMMSS(sec)}`);
  }, []);

  // Unit navigation & derived completion state
  const currentIndex = useMemo(() => {
    if (!workspaceData?.units) return -1;
    return workspaceData.units.findIndex((u) => String(u.id) === String(activeUnitId));
  }, [workspaceData?.units, activeUnitId]);

  const activeUnitMeta = currentIndex >= 0 ? workspaceData?.units[currentIndex] : null;
  const activeVideoCompleted = isVideoRequirementCompleted(activeUnitMeta);
  const waiverEnd = workspaceData?.units?.find((u) => u.watchWaiverUntil)?.watchWaiverUntil;
  useEffect(() => {
    if (!waiverEnd) return;
    const timer = window.setTimeout(() => loadWorkspace(paramUnitId), Math.max(1000, waiverEnd - Date.now() + 1000));
    return () => window.clearTimeout(timer);
  }, [waiverEnd, loadWorkspace, paramUnitId]);

  // Derived purely from activeUnitMeta / watchProgress (no mutable duplicate state)
  const isCompletedUnit = useMemo(() => {
    if (activeUnitMeta) return Boolean(activeUnitMeta.isCompleted);
    return Boolean(workspaceData?.activeUnit?.watchProgress?.isCompleted);
  }, [activeUnitMeta, workspaceData?.activeUnit?.watchProgress?.isCompleted]);

  const prevUnit = currentIndex > 0 ? workspaceData?.units[currentIndex - 1] : null;
  const nextUnit = currentIndex >= 0 && currentIndex < (workspaceData?.units?.length || 0) - 1
    ? workspaceData?.units[currentIndex + 1]
    : null;

  // Auto-advance after completing a required quiz/assignment
  useEffect(() => {
    if (!location.state?.assessmentCompleted || handledAssessmentCompletionRef.current || loading || !workspaceData) return;

    handledAssessmentCompletionRef.current = true;
    if (activeUnitMeta?.isCompleted && nextUnit && !nextUnit.isLocked) {
      toast.success("Đã hoàn thành bài học. Đang mở bài tiếp theo...");
      navigate(`/video-courses/${offeringId}/units/${nextUnit.id}`, {
        replace: true,
        state: null,
      });
      return;
    }

    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: null,
    });
  }, [
    activeUnitMeta?.isCompleted,
    loading,
    location.pathname,
    location.search,
    location.state,
    navigate,
    nextUnit,
    offeringId,
    workspaceData,
  ]);

  // Filter units by search
  const filteredUnits = useMemo(() => {
    const list = workspaceData?.units || [];
    if (!searchTerm.trim()) return list;
    const term = searchTerm.toLowerCase();
    return list.filter(
      (u) => u.title.toLowerCase().includes(term) || (u.sectionTitle || "").toLowerCase().includes(term),
    );
  }, [workspaceData?.units, searchTerm]);

  // Filtered vocabulary
  const filteredVocabulary = useMemo(() => {
    const list = workspaceData?.activeUnit?.vocabulary || [];
    if (!vocabSearch.trim()) return list;
    const q = vocabSearch.toLowerCase();
    return list.filter(
      (v) =>
        (v.term || "").toLowerCase().includes(q)
        || (v.pinyin || "").toLowerCase().includes(q)
        || (v.meaning || "").toLowerCase().includes(q)
        || (v.sinoVietnamese || "").toLowerCase().includes(q),
    );
  }, [workspaceData?.activeUnit?.vocabulary, vocabSearch]);

  // Filtered formulas
  const filteredFormulas = useMemo(() => {
    const list = workspaceData?.activeUnit?.formulas || [];
    if (formulaSubjectFilter === "ALL") return list;
    return list.filter((f) => String(f.subject || "").toUpperCase() === formulaSubjectFilter);
  }, [workspaceData?.activeUnit?.formulas, formulaSubjectFilter]);

  // Keep hooks unconditional so loading-to-content renders preserve hook order
  const slideFiles = useMemo(() => getSlideFiles(workspaceData?.activeUnit), [workspaceData?.activeUnit]);

  // Notes API handlers
  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNoteText.trim() || noteSubmitting) return;
    const sec = Math.floor(currentProgressSeconds || 0);
    const timeFormatted = formatTimeMMSS(sec);
    const text = newNoteText.trim();

    setNoteSubmitting(true);
    try {
      const res = await saveVideoCourseUnitNote(offeringId, activeUnitId, {
        timestampSeconds: sec,
        content: text,
        unitType: workspaceData?.activeUnit?.type || "lesson",
      });
      if (res?.success && res.data) {
        setNotes((prev) => [
          {
            id: String(res.data.id),
            timestampSeconds: Number(res.data.timestampSeconds || sec),
            timestamp: formatTimeMMSS(res.data.timestampSeconds || sec),
            content: res.data.content,
          },
          ...prev,
        ]);
      } else {
        throw new Error(res?.message || "Không thể lưu ghi chú");
      }
      setNewNoteText("");
      toast.success(`Đã lưu ghi chú tại mốc ${timeFormatted}!`);
    } catch (error) {
      toast.error(error?.message || "Không thể lưu ghi chú. Vui lòng thử lại.");
    } finally {
      setNoteSubmitting(false);
    }
  };

  const handleDeleteNote = async (id) => {
    try {
      await deleteVideoCourseUnitNote(offeringId, activeUnitId, id);
      setNotes((prev) => prev.filter((n) => String(n.id) !== String(id)));
      toast.success("Đã xóa ghi chú.");
    } catch (error) {
      toast.error(error?.message || "Không thể xóa ghi chú.");
    }
  };

  const openFileUrl = (url, title = "tài liệu") => {
    if (url && (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/api/"))) {
      toast.loading(`Đang mở ${title}...`, { duration: 1500, id: "open-file" });
      if (url.includes("download=1")) {
        const link = document.createElement("a");
        link.href = url;
        link.download = "";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }
      window.open(url, "_blank");
      return;
    }
    toast.error("Tài liệu chưa có đường dẫn xem hợp lệ.");
  };

  const handleStartQuiz = (quiz) => {
    const profileId = workspaceData?.videoCourseProfileId || offeringId;
    const params = new URLSearchParams({ backUrl: window.location.pathname + window.location.search });
    if (profileId) {
      params.set("videoCourseProfileId", profileId);
    }
    enterAssessmentFullscreen();
    navigate(`/quizzes/${quiz.id}?${params.toString()}`);
  };

  const handleStartAssignment = (assignment) => {
    const profileId = workspaceData?.videoCourseProfileId || offeringId;
    const params = new URLSearchParams({ backUrl: window.location.pathname + window.location.search });
    if (profileId) {
      params.set("videoCourseProfileId", profileId);
    }
    enterAssessmentFullscreen();
    navigate(`/assignments/${assignment.id}/submit?${params.toString()}`);
  };

  // Open Trusted Devices modal
  const handleOpenDevicesModal = async () => {
    setTrustedModalOpen(true);
    setDeviceLoading(true);
    try {
      const res = await fetchMyTrustedDevices();
      if (res?.data?.devices) {
        setDeviceList(res.data.devices);
      }
    } catch (error) {
      setDeviceList([]);
      toast.error(error?.message || "Không thể tải danh sách thiết bị.");
    } finally {
      setDeviceLoading(false);
    }
  };

  if (loading && !workspaceData) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <LoadingState message="Đang chuẩn bị không gian học của bạn..." />
      </div>
    );
  }

  if (errorMessage && !workspaceData) {
    const isRevokedError = errorCode === "VIDEO_COURSE_ACCESS_REVOKED";
    const isDeviceLimitError = [
      "DEVICE_LIMIT_REACHED",
      "ACCOUNT_LOCKED_DEVICE_LIMIT",
    ].includes(errorCode);
    const isAccessError = isRevokedError || [
      "VIDEO_COURSE_ACCESS_REQUIRED",
      "LMS_ACCESS_INACTIVE",
      "ENTITLEMENT_INACTIVE",
      "RECORD_MEMBERSHIP_REQUIRED",
    ].includes(errorCode);
    const title = isRevokedError
      ? "Quyền học khóa học đã bị thu hồi"
      : isDeviceLimitError
        ? "Vượt giới hạn thiết bị tin cậy"
        : isAccessError
          ? "Bạn chưa được cấp quyền học khóa này"
          : "Không thể mở không gian học video";
    const message = isRevokedError
      ? "Quyền truy cập khóa học video này đã bị thu hồi hoặc hoàn tiền. Nếu bạn cần kiểm tra lại giao dịch, hãy liên hệ Moly CSCA hoặc Zalo hỗ trợ."
      : isDeviceLimitError
        ? errorMessage
        : isAccessError
          ? "Khóa học này chưa được mở cho tài khoản của bạn. Nhắn Zalo 0812352005 để admin hỗ trợ bạn nhé."
          : errorMessage;

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="w-full max-w-3xl">
          <ErrorState
            title={title}
            message={message}
            onRetry={isAccessError || isDeviceLimitError ? undefined : () => loadWorkspace(activeUnitId)}
          />
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            {isDeviceLimitError && (
              <Link
                to="/profile"
                className="inline-flex items-center rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800"
              >
                Kiểm tra thiết bị &amp; Hồ sơ
              </Link>
            )}
            {(isAccessError || isDeviceLimitError) && (
              <a
                href="https://zalo.me/0812352005"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
              >
                Liên hệ Zalo 0812352005
              </a>
            )}
            {(isAccessError || isDeviceLimitError) && (
              <Link
                to="/lms/dashboard"
                className="inline-flex items-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Về LMS học viên
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const {
    course,
    sourceClass,
    units = [],
    activeUnit,
    progress = {},
    capabilities = {
      canPlayVideo: true,
      canJoinLive: false,
      canCheckIn: false,
      showCalendar: false,
      canSubmitAssignments: true,
    },
  } = workspaceData;

  const isPublicPreviewAccess = Boolean(capabilities.isPublicPreviewAccess);
  const activeQuizCount = Number(activeUnitMeta?.quizCount ?? activeUnit?.quizzes?.length ?? 0);
  const activeCompletedQuizCount = Number(
    activeUnitMeta?.completedQuizCount
    ?? (activeUnit?.quizzes || []).filter((q) => q.isCompleted).length
    ?? 0,
  );
  const activeQuizCompleted = activeQuizCount === 0 || Boolean(activeUnitMeta?.isQuizCompleted) || activeCompletedQuizCount >= activeQuizCount;
  const hasPendingQuiz = activeQuizCount > 0 && !activeQuizCompleted;
  const exercisesCount = (activeUnit?.quizzes?.length || 0) + (activeUnit?.assignments?.length || 0) + Number(Boolean(activeUnit?.survey));
  const videoRequirements = activeUnitMeta?.videoRequirements || [];
  const requirements = capabilities.isAdminPreview ? [] : videoRequirements;
  const showPlayer = Boolean(activeUnit?.video || activeUnit?.videos?.length) && !requirements.length;
  const firstTask = Boolean(activeUnit) && !showPlayer && !requirements.length && !activeUnit.isLocked;
  const theoryAvailable = hasTheoryContent(activeUnit, slideFiles);
  const surveyOnly = firstTask && activeUnit?.survey && exercisesCount === 1 && !theoryAvailable
    && !activeUnit.files?.length && !activeUnit.formulas?.length && !activeUnit.vocabulary?.length;
  const firstUnlockedIncomplete = units.find((u) => !u.isLocked && !u.isCompleted) || units[0];

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased transition-colors duration-200 dark:bg-slate-950 dark:text-slate-100">
      {isPublicPreviewAccess && (
        <div className="border-b border-sky-200 bg-sky-50/90 px-4 py-2 text-center text-xs font-semibold text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>
              Bạn đang xem buổi học thử miễn phí. Muốn học toàn bộ khóa, hãy nhắn Zalo 0812352005 để được hỗ trợ nhé.
            </span>
          </span>
        </div>
      )}

      {/* 1. STICKY WORKSPACE HEADER */}
      <VideoWorkspaceHeader
        needsVideoQuiz={videoRequirements.length > 0}
        watchWaived={Boolean(activeUnitMeta?.watchWaiverUntil)}
        showPlayer={showPlayer}
        courseTitle={course?.title}
        progress={progress}
        totalUnits={units.length}
        unitWatchPercent={unitWatchPercent}
        activeVideoCompleted={activeVideoCompleted}
        activeQuizCount={activeQuizCount}
        activeCompletedQuizCount={activeCompletedQuizCount}
        activeQuizCompleted={activeQuizCompleted}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
        onOpenDevicesModal={handleOpenDevicesModal}
        onOpenMobileCurriculum={() => setMobileCurriculumOpen(true)}
      />

      {/* 2. MAIN WORKSPACE LAYOUT */}
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6">
        <MolyPracticeBanner />

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
          {/* LEFT 8/12: Video Player, Compact Control Bar & 6-Tab Content Card */}
          <main
            className={`min-w-0 space-y-4 transition-opacity duration-200 lg:col-span-8 ${
              loading ? "opacity-75" : "opacity-100"
            }`}
          >
            {/* 2A. MEDIA PLAYER OR SEQUENTIAL LOCK GATE */}
            <div ref={playerContainerRef}>
              {activeUnit?.isLocked ? (
                <div className="space-y-5 rounded-2xl border border-blue-900/40 bg-gradient-to-br from-[#0f294a] via-[#163a6b] to-[#1e40af] p-6 text-center text-white shadow-lg dark:border-slate-800 dark:from-slate-950 dark:via-[#0f2240] dark:to-blue-950 sm:p-10">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-amber-300 shadow-sm">
                    <Lock className="h-7 w-7" />
                  </div>
                  <div className="mx-auto max-w-xl space-y-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-100">
                      Điều kiện để tiếp tục bài kế tiếp
                    </span>
                    <h3 className="text-lg font-bold text-white sm:text-2xl">
                      {activeUnit?.title || "Buổi học này đang tạm khóa"}
                    </h3>
                    <p className="text-xs leading-relaxed text-blue-100/90 sm:text-sm">
                      {activeUnit?.lockReason
                        || "Hoàn thành yêu cầu của bài trước để tiếp tục."}
                    </p>
                  </div>

                  {firstUnlockedIncomplete && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => handleSelectUnit(firstUnlockedIncomplete)}
                        className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-bold text-blue-900 shadow-sm transition hover:bg-blue-50 sm:text-sm"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        <span>
                          Quay về {firstUnlockedIncomplete.sessionNumber ? `Buổi ${firstUnlockedIncomplete.sessionNumber}` : "bài đang học"}:{" "}
                          {firstUnlockedIncomplete.title}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : requirements.length ? (
                <section className="space-y-4 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5 dark:border-indigo-900 dark:bg-indigo-950/30 sm:p-7">
                  <p className="text-xs font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">Kiểm tra đầu vào</p>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">{activeUnit?.title}</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">Cần hoàn thành để xem video</p>
                  {requirements.map(q => (
                    <div key={q.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-sm dark:bg-slate-900">
                      <div><h3 className="font-semibold text-slate-900 dark:text-white">{q.title}</h3>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{q.mode === "pass" ? `Đạt ít nhất ${q.passingScore}%` : "Nộp bài để mở video"}</p></div>
                      <button type="button" onClick={() => handleStartQuiz(q)} className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white">Làm bài kiểm tra</button>
                    </div>
                  ))}
                </section>
              ) : firstTask ? (
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div>
                    <p className="text-xs font-bold uppercase text-blue-600 dark:text-blue-300">{isCompletedUnit ? "Đã hoàn thành" : activeUnit?.survey && exercisesCount === 1 ? "Khảo sát" : exercisesCount ? "Bài thực hành" : "Học liệu"}</p>
                    <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{activeUnit?.title}</h2>
                  </div>
                  <div className="flex gap-2 text-sm font-semibold">
                    {/^https?:\/\//i.test(activeUnit?.learningUrl || "") && (
                      <a className="rounded-xl bg-blue-700 px-4 py-2 text-white" href={activeUnit.learningUrl} target="_blank" rel="noreferrer">Mở học liệu</a>
                    )}
                    {activeUnitMeta?.readingOnly && !isCompletedUnit && !capabilities.isPublicPreviewAccess && !capabilities.isAdminPreview && (
                      <button type="button" className="rounded-xl bg-emerald-700 px-4 py-2 text-white" onClick={async () => {
                        try {
                          await confirmRecordReading(offeringId, activeUnit.id);
                          await loadWorkspace(activeUnit.id);
                        } catch (error) { toast.error(error.message); }
                      }}>Đánh dấu đã học</button>
                    )}
                    {prevUnit && <button type="button" className="rounded-xl border border-slate-300 px-3 py-2 dark:text-white" onClick={() => handleSelectUnit(prevUnit)}>Bài trước</button>}
                    {nextUnit && !nextUnit.isLocked && <button type="button" className="rounded-xl bg-blue-700 px-4 py-2 text-white" onClick={() => handleSelectUnit(nextUnit)}>Bài tiếp theo</button>}
                  </div>
                </section>
              ) : showPlayer && capabilities.canPlayVideo !== false ? (
                <BunnyStreamPlayer
                  key={activeUnit?.id}
                  videoCourseProfileId={workspaceData.videoCourseProfileId}
                  video={activeUnit?.video}
                  videos={activeUnit?.videos || []}
                  unitId={activeUnit?.id}
                  unitTitle={activeUnit?.title}
                  courseId={course?.id}
                  liveClassId={sourceClass?.id}
                  initialProgress={activeUnit?.watchProgress}
                  userEmail={authUser?.email || authUser?.username || "student@molycourse.online"}
                  prevUnit={prevUnit}
                  nextUnit={nextUnit}
                  seekRequest={seekRequest}
                  refreshTrigger={playerRefreshTrigger}
                  showBuiltInFooter={false}
                  onSelectUnit={handleSelectUnit}
                  onProgressChange={handlePlayerProgressChange}
                  onDurationDetected={handleDurationDetected}
                  onQuickNoteAtTime={handleQuickNoteAtTime}
                  onPlayerStateChange={handlePlayerStateChange}
                />
              ) : null}
            </div>

            {/* Mobile Quick Curriculum Switcher */}
            <div className="lg:hidden">
              <button
                type="button"
                onClick={() => setMobileCurriculumOpen(true)}
                className="flex w-full items-center justify-between rounded-2xl border border-blue-200/80 bg-white p-3 text-left shadow-sm transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    <BookOpen className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                      Lộ trình bài giảng · Nhấn đổi bài
                    </p>
                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {activeUnit?.sectionTitle || (activeUnit?.sessionNumber ? `Buổi ${activeUnit.sessionNumber}` : "Bài hiện tại")}:{" "}
                      {activeUnit?.title}
                    </p>
                  </div>
                </div>
                <span className="ml-2 flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 font-mono text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  {currentIndex + 1}/{units.length}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>

            {/* 2B. UNIFIED COMPACT LESSON CONTROL & PROGRESS BAR */}
            {showPlayer && <UnitControlBar
              activeUnit={activeUnit}
              activeUnitMeta={activeUnitMeta}
              isCompletedUnit={isCompletedUnit}
              activeVideoCompleted={activeVideoCompleted}
              unitWatchPercent={unitWatchPercent}
              currentTime={playerLiveState.currentTime}
              watchedSeconds={playerLiveState.watchedSeconds}
              unitDurationSeconds={playerLiveState.unitDurationSeconds}
              partCount={playerLiveState.partCount}
              selectedPartIndex={playerLiveState.selectedPartIndex}
              partCompletionPercent={playerLiveState.partCompletionPercent}
              saveStatus={playerLiveState.saveStatus}
              tokenLoading={playerLiveState.tokenLoading}
              canPlayVideo={capabilities.canPlayVideo !== false}
              prevUnit={prevUnit}
              nextUnit={nextUnit}
              onSelectUnit={handleSelectUnit}
              onQuickNoteAtTime={handleQuickNoteAtTime}
              onRefreshPlayer={() => setPlayerRefreshTrigger((n) => n + 1)}
              onOpenExercisesTab={() => setActiveTab("exercises")}
            />}

            {activeUnit?.survey && !activeUnit.isLocked && !requirements.length && (
              <UnitSurvey key={activeUnit.survey.id} survey={activeUnit.survey} offeringId={offeringId}
                unitId={activeUnit.id} onSaved={() => loadWorkspace(activeUnit.id)} preview={capabilities.isAdminPreview} />
            )}

            {/* 2C. SCIENTIFIC 6-TAB LEARNING WORKSPACE CARD */}
            {!activeUnit?.isLocked && !requirements.length && !surveyOnly && (
              <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <VideoWorkspaceTabs
                  activeTab={activeTab}
                  onSelectTab={setActiveTab}
                  hasTheory={theoryAvailable}
                  filesCount={(activeUnit?.files || []).length}
                  exercisesCount={exercisesCount - Number(Boolean(activeUnit?.survey))}
                  hasPendingQuiz={hasPendingQuiz}
                  vocabularyCount={(activeUnit?.vocabulary || []).length}
                  formulasCount={(activeUnit?.formulas || []).length}
                  notesCount={notes.length}
                />

                <div className="min-h-[340px]">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={`${activeUnitId || "unit"}-${activeTab}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: "easeOut" }}
                    >
                      {activeTab === "theory" && (
                        <TheoryTabPanel
                          activeUnit={activeUnit}
                          showPlayer={showPlayer}
        courseTitle={course?.title}
                          slideFiles={slideFiles}
                          showInlineSlidePreview={showInlineSlidePreview}
                          onToggleInlineSlidePreview={() => setShowInlineSlidePreview((s) => !s)}
                          onOpenFileUrl={openFileUrl}
                          onPreviewFile={setPreviewFile}
                        />
                      )}

                      {activeTab === "files" && (
                        <FilesTabPanel
                          files={activeUnit?.files || []}
                          allowFileDownload={Boolean(capabilities.allowFileDownload)}
                          onPreviewFile={setPreviewFile}
                          onOpenFileUrl={openFileUrl}
                        />
                      )}

                      {activeTab === "exercises" && (
                        <ExercisesTabPanel
                          videoRequirements={videoRequirements}
                          watchWaived={Boolean(activeUnitMeta?.watchWaiverUntil)}
                          hasVideo={Boolean(activeUnitMeta?.hasVideo)}
                          quizzes={activeUnit?.quizzes || []}
                          assignments={activeUnit?.assignments || []}
                          canSubmitAssignments={capabilities.canSubmitAssignments !== false}
                          onStartQuiz={handleStartQuiz}
                          onStartAssignment={handleStartAssignment}
                        />
                      )}

                      {activeTab === "vocabulary" && (
                        <VocabularyTabPanel
                          filteredVocabulary={filteredVocabulary}
                          vocabSearch={vocabSearch}
                          onVocabSearchChange={setVocabSearch}
                          vocabFlashcardMode={vocabFlashcardMode}
                          onToggleFlashcardMode={() => {
                            setVocabFlashcardMode((m) => !m);
                            setFlashcardIndex(0);
                            setFlashcardFlipped(false);
                          }}
                          flashcardIndex={flashcardIndex}
                          onFlashcardIndexChange={setFlashcardIndex}
                          flashcardFlipped={flashcardFlipped}
                          onToggleFlashcardFlipped={() => setFlashcardFlipped((f) => !f)}
                          onResetFlashcardFlipped={() => setFlashcardFlipped(false)}
                        />
                      )}

                      {activeTab === "formulas" && (
                        <FormulasTabPanel
                          filteredFormulas={filteredFormulas}
                          formulaSubjectFilter={formulaSubjectFilter}
                          onSubjectFilterChange={setFormulaSubjectFilter}
                        />
                      )}

                      {activeTab === "reports" && (
                <RecordReports
                  key={offeringId + ":" + activeUnit.id}
                  profileId={workspaceData.videoCourseProfileId}
                  context={{
                    offeringId,
                    unitId: activeUnitMeta?.sourceClassSessionId || activeUnit.id,
                    unitType: activeUnitMeta?.type || activeUnit.type,
                  }}
                />
              )}
              {activeTab === "notes" && (
                        <NotesTabPanel
                          notes={notes}
                          newNoteText={newNoteText}
                          noteSubmitting={noteSubmitting}
                          currentProgressSeconds={currentProgressSeconds}
                          onNewNoteTextChange={setNewNoteText}
                          onAddNote={handleAddNote}
                          onDeleteNote={handleDeleteNote}
                          onJumpToTimestamp={handleJumpToTimestamp}
                        />
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            )}
          </main>

          {/* RIGHT 4/12: Sticky Dense Curriculum Sidebar */}
          <CurriculumSidebar
            units={filteredUnits}
            totalUnits={units.length}
            completedUnits={progress.completedUnits || 0}
            activeUnitId={activeUnitId}
            searchTerm={searchTerm}
            onSearchTermChange={setSearchTerm}
            canReviewFreely={Boolean(capabilities.canReviewFreely)}
            onSelectUnit={handleSelectUnit}
          />
        </div>
      </div>

      {/* 3. FULL DOCUMENT / SLIDE PREVIEW MODAL */}
      {previewFile && (
        <DocumentPreviewModal
          file={previewFile}
          showPlayer={showPlayer}
        courseTitle={course?.title}
          unitTitle={activeUnit?.title}
          onClose={() => setPreviewFile(null)}
          onDownload={previewFile.downloadUrl ? () => openFileUrl(previewFile.downloadUrl, previewFile.fileName) : undefined}
        />
      )}

      {/* 4. TRUSTED DEVICES MODAL */}
      <TrustedDevicesModal
        isOpen={trustedModalOpen}
        onClose={() => setTrustedModalOpen(false)}
        deviceList={deviceList}
        deviceLoading={deviceLoading}
      />

      {/* 5. MOBILE CURRICULUM DRAWER */}
      <MobileCurriculumDrawer
        isOpen={mobileCurriculumOpen}
        onClose={() => setMobileCurriculumOpen(false)}
        units={filteredUnits}
        totalUnits={units.length}
        completedUnits={progress.completedUnits || 0}
        activeUnitId={activeUnitId}
        searchTerm={searchTerm}
        onSearchTermChange={setSearchTerm}
        canReviewFreely={Boolean(capabilities.canReviewFreely)}
        onSelectUnit={handleSelectUnit}
      />
    </div>
  );
}
