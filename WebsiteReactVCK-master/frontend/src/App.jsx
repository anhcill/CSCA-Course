import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { isAssessmentPath, exitAssessmentFullscreen } from "./utils/assessmentDisplay.js";
import { isSwUpdatePending, lazyWithRetry as lazy } from "./utils/chunkRecovery.js";
import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import Unauthorized from "./pages/client/Unauthorized.jsx";
import Forbidden from "./pages/client/Forbidden.jsx";

// Public website pages
import Home from "./pages/client/Home.jsx";
const NotFound = lazy(() => import("./pages/client/NotFound.jsx"));
const Courses = lazy(() => import("./pages/client/Courses.jsx"));
const DetailCourse = lazy(() => import("./features/catalog/pages/CourseDetailPage.jsx"));
const Profile = lazy(() => import("./pages/client/Profile.jsx"));
const Post = lazy(() => import("./pages/client/Post.jsx"));
const PostDetail = lazy(() => import("./pages/client/PostDetail.jsx"));
const About = lazy(() => import("./pages/client/About.jsx"));
const Schedule = lazy(() => import("./pages/client/Schedule.jsx"));
const SelectCourse = lazy(() => import("./pages/client/SelectCourse.jsx"));
const SelectLevel = lazy(() => import("./pages/client/SelectLevel.jsx"));
const PoliceAndLegal = lazy(() => import("./pages/client/PoliceAndLegal.jsx"));
const SsoCallbackPage = lazy(() => import("./features/auth/pages/SsoCallbackPage.jsx"));
const SsoStartPage = lazy(() => import("./features/auth/pages/SsoStartPage.jsx"));
const SsoAuthorizePage = lazy(() => import("./features/auth/pages/SsoAuthorizePage.jsx"));

// Admin pages

// Shared chrome and route policy
import Navbar from "./components/Navbar.jsx";
import Footer from "./components/Footer.jsx";
const StudentLmsLayout = lazy(() => import("./components/layouts/StudentLmsLayout.jsx"));
const TeacherLmsLayout = lazy(() => import("./components/layouts/TeacherLmsLayout.jsx"));
import LmsRouteGuard from "./components/LmsRouteGuard.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import { ThemeProvider } from "./context/ThemeContext";
import { LoadingProvider } from "./context/LoadingContext.jsx";
import { PwaProvider } from "./context/PwaContext.jsx";
import { useAuthContext } from "./context/AuthContext.jsx";
import { TEACHER_ROLES, USER_ROLES, isTeacherRole } from "./constants/roles";
import SessionExpiredModal from "./components/auth/SessionExpiredModal.jsx";
import PwaInstallPrompt from "./components/common/PwaInstallPrompt.jsx";
import FirstTimeWelcomeModal from "./components/welcome/FirstTimeWelcomeModal.jsx";
import ChatbotWidget from "./components/course/ChatbotWidget.jsx";
import OfflineScreen from "./components/common/OfflineScreen.jsx";
import FloatingContactMenu from "./components/common/FloatingContactMenu.jsx";
import AppErrorBoundary from "./components/common/AppErrorBoundary.jsx";
import RouteLoadingFallback from "./components/common/RouteLoadingFallback.jsx";

function GlobalToaster() {
  return (
    <Toaster
      position="top-center"
      reverseOrder={false}
      containerStyle={{
        top: "max(12px, env(safe-area-inset-top))",
        left: 12,
        right: 12,
      }}
      toastOptions={{
        style: {
          maxWidth: "min(420px, calc(100vw - 24px))",
          overflowWrap: "anywhere",
          padding: "12px 14px",
        },
      }}
    />
  );
}

// LMS feature pages
const AdminLayout = lazy(() => import("./pages/admin/AdminLayout.jsx"));
const Dashboard = lazy(() => import("./pages/admin/Dashboard.jsx"));
const AdminUser = lazy(() => import("./pages/admin/AdminUser.jsx"));
const AdminClassesPage = lazy(() => import("./pages/admin/AdminClassesPage.jsx"));
const AdminPermissionsPage = lazy(() => import("./pages/admin/AdminPermissionsPage.jsx"));
const AdminSyncPage = lazy(() => import("./pages/admin/AdminSyncPage.jsx"));
const AdminAuditLogPage = lazy(() => import("./pages/admin/AdminAuditLogPage.jsx"));
const AdminEmailReportsPage = lazy(() => import("./pages/admin/AdminEmailReportsPage.jsx"));
const AdminCalendarPage = lazy(() => import("./features/admin/pages/AdminCalendarPage.jsx"));
const ClassroomPage = lazy(() => import("./features/learning/pages/ClassroomPage.jsx"));
const VideoCourseWorkspacePage = lazy(() => import("./features/learning/pages/VideoCourseWorkspacePage.jsx"));
const StudentDashboardPage = lazy(() => import("./features/learning/pages/StudentDashboardPage.jsx"));
const StudentCourseListPage = lazy(() => import("./features/learning/pages/StudentCourseListPage.jsx"));
const CourseClassListPage = lazy(() => import("./features/learning/pages/CourseClassListPage.jsx"));
const CourseWorkspaceLayout = lazy(() => import("./features/learning/components/CourseWorkspaceLayout.jsx"));
const CourseWorkspaceOverviewPage = lazy(() => import("./features/learning/pages/CourseWorkspaceOverviewPage.jsx"));
const CourseResultsPage = lazy(() => import("./features/learning/pages/CourseResultsPage.jsx"));
const StudentAnalyticsPage = lazy(() => import("./features/learning/pages/StudentAnalyticsPage.jsx"));
const AdminCurriculumPage = lazy(() => import("./features/admin/pages/AdminCurriculumPage.jsx"));
const ClassCalendarPage = lazy(() => import("./features/calendar/pages/ClassCalendarPage.jsx"));
const SessionDetailPage = lazy(() => import("./features/calendar/pages/SessionDetailPage.jsx"));
const LiveClassRoomPage = lazy(() => import("./features/liveClass/pages/LiveClassRoomPage.jsx"));
const AssignmentListPage = lazy(() => import("./features/assignments/pages/AssignmentListPage.jsx"));
const AssignmentSubmitPage = lazy(() => import("./features/assignments/pages/AssignmentSubmitPage.jsx"));
const TeacherGradingPage = lazy(() => import("./features/assignments/pages/TeacherGradingPage.jsx"));
const TeacherHubPage = lazy(() => import("./features/teacher/pages/TeacherHubPage.jsx"));
const TeacherSchedulePage = lazy(() => import("./features/teacher/pages/TeacherSchedulePage.jsx"));
const TeacherAttendancePage = lazy(() => import("./features/teacher/pages/TeacherAttendancePage.jsx"));
const TeacherClassDetailPage = lazy(() => import("./features/teacher/pages/TeacherClassDetailPage.jsx"));
const TeacherClassCurriculumPage = lazy(() => import("./features/teacher/pages/TeacherClassCurriculumPage.jsx"));
const TeacherSessionWorkspacePage = lazy(() => import("./features/teacher/pages/TeacherSessionWorkspacePage.jsx"));
const TeacherStudentProgressPage = lazy(() => import("./features/teacher/pages/TeacherStudentProgressPage.jsx"));
const AttendanceReviewPage = lazy(() => import("./features/teacher/pages/AttendanceReviewPage.jsx"));
const AttendanceReportPage = lazy(() => import("./pages/admin/AttendanceReportPage.jsx"));
const AdminGradesReportPage = lazy(() => import("./pages/admin/AdminGradesReportPage.jsx"));
const AdminTeacherSalaryPage = lazy(() => import("./features/admin/pages/AdminTeacherSalaryPage.jsx"));
const TeacherSalaryPage = lazy(() => import("./features/teacher/pages/TeacherSalaryPage.jsx"));
const QuestionBankPage = lazy(() => import("./features/teacher/pages/QuestionBankPage.jsx"));
const StudentSupportPage = lazy(() => import("./features/teacher/pages/StudentSupportPage.jsx"));
const StudentFilesPage = lazy(() => import("./features/learning/pages/StudentFilesPage.jsx"));
const TeacherFilesPage = lazy(() => import("./features/teacher/pages/TeacherFilesPage.jsx"));
const TeacherQuizPage = lazy(() => import("./features/teacher/pages/TeacherQuizPage.jsx"));
const TeacherCreateStudioPage = lazy(() => import("./features/teacher/pages/TeacherCreateStudioPage.jsx"));
const NotificationCenterPage = lazy(() => import("./features/notifications/pages/NotificationCenterPage.jsx"));
const StudentRecordingsPage = lazy(() => import("./features/learning/pages/StudentRecordingsPage.jsx"));
const AdminRecordingsPage = lazy(() => import("./pages/admin/AdminRecordingsPage.jsx"));
const AdminVideoCoursesPage = lazy(() => import("./pages/admin/AdminVideoCoursesPage.jsx"));
const AdminWelcomeScreenPage = lazy(() => import("./pages/admin/AdminWelcomeScreenPage.jsx"));
const MoliQuizEditorPage = lazy(() => import("./features/quizzes/pages/QuizEditorPage.jsx"));
const MoliQuizPlayerPage = lazy(() => import("./features/quizzes/pages/QuizPlayerPage.jsx"));
const QuizMathGalleryPage = lazy(() => import("./features/quizzes/pages/QuizMathGalleryPage.jsx"));
const StudentVocabularyHubPage = lazy(() => import("./features/learning/pages/StudentVocabularyHubPage.jsx"));
const StudentFormulaHubPage = lazy(() => import("./features/learning/pages/StudentFormulaHubPage.jsx"));
const StudentSettingsPage = lazy(() => import("./features/learning/pages/StudentSettingsPage.jsx"));
const TeacherSettingsPage = lazy(() => import("./features/teacher/pages/TeacherSettingsPage.jsx"));
const AdminFormulaPage = lazy(() => import("./pages/admin/AdminFormulaPage.jsx"));

// Preload vocabulary & formula modules during idle time only inside Student LMS routes
if (typeof window !== "undefined") {
  const initialPath = window.location?.pathname || "";
  const isStudentLmsBoot = (
    initialPath.startsWith("/lms/")
    && !initialPath.startsWith("/lms/teach")
    && !initialPath.startsWith("/lms/teacher")
    && !initialPath.startsWith("/lms/admin")
  );
  if (isStudentLmsBoot) {
    const preloadLearningModules = () => {
      import("./features/learning/pages/StudentVocabularyHubPage.jsx").catch(() => {});
      import("./features/learning/pages/StudentFormulaHubPage.jsx").catch(() => {});
    };
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(preloadLearningModules, { timeout: 1500 });
    } else {
      setTimeout(preloadLearningModules, 800);
    }
  }
}

const isTeacherLmsPath = (p) => (
  p === "/lms/teach" || p.startsWith("/lms/teach/") || p === "/lms/teacher-hub" ||
  p.startsWith("/lms/teacher/") || p.startsWith("/lms/admin/")
);

const isSharedTeacherPath = (pathname, authUser) => (
  (pathname === "/lms/live-schedule" || pathname.startsWith("/lms/live-room/"))
  && authUser?.role === USER_ROLES.TEACHER
);

function CourseClassRedirect() {
  const { courseId } = useParams();
  return <Navigate to={`/lms/courses/${courseId}/classes`} replace />;
}

function LegacyVideoCourseRedirect() {
  const { offeringId, unitId } = useParams();
  const target = unitId
    ? `/video-courses/${offeringId}/units/${unitId}`
    : `/video-courses/${offeringId}`;
  return <Navigate to={target} replace />;
}
function LiveEnrollmentRoute({ children }) {
  const { authUser, loading } = useAuthContext();
  if (loading) return <RouteLoadingFallback />;
  return authUser?.role === USER_ROLES.ADMIN || authUser?.hasActiveLiveEnrollment === true
    ? children
    : <Navigate to="/lms/dashboard" replace />;
}

function AppRoutes({ pathname }) {
  return (
    <AppErrorBoundary resetKey={pathname}>
    <Suspense fallback={<RouteLoadingFallback />}>
    <Routes>
      {/* === Public website === */}
      <Route path="/" element={<Home />} />
      <Route path="/rank" element={<Navigate to={{ pathname: "/", hash: "#bang-xep-hang" }} replace />} />
      <Route path="/courses" element={<Courses />} />
      <Route path="/post" element={<Post />} />
      <Route path="/about" element={<About />} />
      <Route path="/policy-and-legal" element={<PoliceAndLegal />} />
      <Route path="/sso/start" element={<SsoStartPage />} />
      <Route path="/sso/authorize" element={<ProtectedRoute><SsoAuthorizePage /></ProtectedRoute>} />
      <Route path="/sso/callback" element={<SsoCallbackPage />} />
      <Route path="/post/:id" element={<PostDetail />} />
      <Route path="/detail-course/:id" element={<DetailCourse />} />
      <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
      <Route path="/unauthorized" element={<Unauthorized />} />
      <Route path="/forbidden" element={<Forbidden />} />
      <Route path="/select-course" element={<ProtectedRoute><SelectCourse /></ProtectedRoute>} />
      <Route path="/select-level" element={<ProtectedRoute><SelectLevel /></ProtectedRoute>} />
      <Route path="/shedule" element={<ProtectedRoute><Schedule /></ProtectedRoute>} />
      <Route path="/video-courses/:offeringId" element={<ProtectedRoute><VideoCourseWorkspacePage /></ProtectedRoute>} />
      <Route path="/video-courses/:offeringId/units/:unitId" element={<ProtectedRoute><VideoCourseWorkspacePage /></ProtectedRoute>} />
      <Route path="/quizzes/:quizId" element={<ProtectedRoute><MoliQuizPlayerPage /></ProtectedRoute>} />
      <Route path="/assignments/:id/submit" element={<ProtectedRoute><AssignmentSubmitPage /></ProtectedRoute>} />

      {/* === Student LMS === */}
      <Route path="/lms" element={<Navigate to="/lms/dashboard" replace />} />
      <Route path="/lms/my-learning" element={<LiveEnrollmentRoute><StudentCourseListPage /></LiveEnrollmentRoute>} />
      <Route path="/lms/catalog" element={<LiveEnrollmentRoute><Navigate to="/lms/my-learning" replace /></LiveEnrollmentRoute>} />
      <Route path="/lms/dashboard" element={<StudentDashboardPage />} />
      <Route path="/lms/analytics" element={<StudentAnalyticsPage />} />
      <Route path="/lms/live-schedule" element={<ClassCalendarPage />} />
      <Route path="/lms/live-room/:sessionId" element={<LiveClassRoomPage />} />
      <Route path="/lms/calendar" element={<ClassCalendarPage />} />
      <Route path="/lms/live-classes" element={<Navigate to="/lms/live-schedule" replace />} />
      <Route path="/lms/assignments" element={<AssignmentListPage />} />
      <Route path="/lms/vocabulary" element={<StudentVocabularyHubPage />} />
      <Route path="/lms/formulas" element={<StudentFormulaHubPage />} />
      <Route path="/lms/files" element={<StudentFilesPage />} />
      <Route path="/lms/recordings" element={<StudentRecordingsPage />} />
      <Route path="/lms/materials" element={<StudentFilesPage />} />
      <Route path="/lms/notifications" element={<NotificationCenterPage />} />
      <Route path="/lms/discussions" element={<Post />} />
      <Route path="/lms/settings" element={<StudentSettingsPage />} />
      <Route path="/lms/video-courses/:offeringId" element={<LegacyVideoCourseRedirect />} />
      <Route path="/lms/video-courses/:offeringId/units/:unitId" element={<LegacyVideoCourseRedirect />} />
      <Route path="/lms/courses/:courseId" element={<CourseClassListPage />} />
      <Route path="/lms/courses/:courseId/classes" element={<CourseClassListPage />} />
      <Route path="/lms/courses/:courseId/classes/:classId" element={<CourseWorkspaceLayout />}>
        <Route index element={<CourseWorkspaceOverviewPage />} />
        <Route path="overview" element={<CourseWorkspaceOverviewPage />} />
        <Route path="learn" element={<ClassroomPage />} />
        <Route path="calendar" element={<ClassCalendarPage />} />
        <Route path="schedule" element={<Navigate to="calendar" replace />} />
        <Route path="sessions/:sessionId" element={<SessionDetailPage />} />
        <Route path="assignments" element={<AssignmentListPage />} />
        <Route path="assignments/:id/submit" element={<AssignmentSubmitPage />} />
        <Route path="quizzes/:quizId" element={<MoliQuizPlayerPage />} />
        <Route path="materials" element={<StudentFilesPage />} />
        <Route path="files" element={<StudentFilesPage />} />
        <Route path="results" element={<CourseResultsPage />} />
      </Route>
      <Route path="/lms/courses/:courseId/workspace" element={<CourseClassRedirect />} />
      <Route path="/lms/courses/:slug" element={<Navigate to="/lms/my-learning" replace />} />
      <Route path="/lms/learn/:courseId" element={<CourseClassRedirect />} />
      <Route path="/lms/assignment/:id/submit" element={<AssignmentSubmitPage />} />
      <Route path="/lms/assignments/:id/submit" element={<AssignmentSubmitPage />} />
      <Route path="/lms/quizzes/gallery" element={<QuizMathGalleryPage />} />
      <Route path="/lms/quiz/:quizId" element={<MoliQuizPlayerPage />} />
      <Route path="/lms/quizzes/:quizId" element={<MoliQuizPlayerPage />} />
      <Route path="/lms/quizzes/:quizId/moli" element={<MoliQuizPlayerPage />} />
      <Route path="/lms/leaderboard" element={<Navigate to="/lms/my-learning" replace />} />
      <Route path="/lms/certificates" element={<Navigate to="/profile" replace />} />

      {/* === Teacher LMS: canonical routes plus migration aliases === */}
      <Route path="/lms/teach" element={<TeacherHubPage />} />
      <Route path="/lms/teach/salary" element={<TeacherSalaryPage />} />
      <Route path="/lms/teach/classes" element={<TeacherSchedulePage />} />
      <Route path="/lms/teach/classes/:classId" element={<TeacherClassDetailPage />} />
      <Route path="/lms/teach/classes/:classId/curriculum" element={<TeacherClassCurriculumPage />} />
      <Route path="/lms/teach/classes/:classId/sessions/:sessionId" element={<TeacherSessionWorkspacePage />} />
      <Route path="/lms/teach/classes/:classId/attendance" element={<TeacherAttendancePage />} />
      <Route path="/lms/teach/attendance" element={<Navigate to="/lms/teach/student-progress?tab=attendance" replace />} />
      <Route path="/lms/teach/student-progress" element={<TeacherStudentProgressPage />} />
      <Route path="/lms/teach/attendance-review" element={<AttendanceReviewPage />} />
      <Route path="/lms/teach/question-bank" element={<QuestionBankPage />} />
      <Route path="/lms/teach/support" element={<StudentSupportPage />} />
      <Route path="/lms/teach/calendar" element={<ClassCalendarPage />} />
      <Route path="/lms/teacher-hub" element={<Navigate to="/lms/teach" replace />} />
      <Route path="/lms/teacher/schedule" element={<Navigate to="/lms/teach/calendar" replace />} />
      <Route path="/lms/teacher/classes" element={<Navigate to="/lms/teach/classes" replace />} />
      <Route path="/lms/teacher/attendance" element={<Navigate to="/lms/teach/student-progress?tab=attendance" replace />} />
      <Route path="/lms/teacher/classes/:classId/attendance" element={<TeacherAttendancePage />} />
      <Route path="/lms/teacher/curriculum" element={<Navigate to="/lms/teach/classes" replace />} />
      <Route path="/lms/teach/files" element={<TeacherFilesPage />} />
      <Route path="/lms/teacher/files" element={<Navigate to="/lms/teach/files" replace />} />
      <Route path="/lms/teach/settings" element={<TeacherSettingsPage />} />
      <Route path="/lms/teacher/settings" element={<Navigate to="/lms/teach/settings" replace />} />
      <Route path="/lms/teacher/assignments/review" element={<TeacherGradingPage />} />
      <Route path="/lms/teacher/create" element={<TeacherCreateStudioPage />} />
      <Route path="/lms/teach/create" element={<TeacherCreateStudioPage />} />
      <Route path="/lms/teacher/quizzes" element={<TeacherQuizPage />} />
      <Route path="/lms/teacher/quizzes/new" element={<MoliQuizEditorPage />} />
      <Route path="/lms/teacher/quizzes/:quizId/edit" element={<MoliQuizEditorPage />} />
      <Route path="/lms/teach/quizzes/new" element={<MoliQuizEditorPage />} />
      <Route path="/lms/teach/quizzes/:quizId/edit" element={<MoliQuizEditorPage />} />
      <Route path="/lms/admin/curriculum" element={<Navigate to="/admin/curriculum" replace />} />
      <Route path="/lms/admin/courses" element={<Navigate to="/admin/courses" replace />} />
      <Route path="/lms/admin/classes" element={<Navigate to="/admin/classes" replace />} />
      <Route path="/lms/admin/calendar" element={<Navigate to="/admin/calendar" replace />} />
      <Route path="/lms/admin/operations" element={<Navigate to="/admin/sync" replace />} />

      {/* === Admin console === */}
      <Route path="/admin" element={<LmsRouteGuard allowedRoles={[USER_ROLES.ADMIN]}><AdminLayout /></LmsRouteGuard>}>
        <Route index element={<Dashboard />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="courses" element={<Navigate to="/admin/curriculum" replace />} />
        <Route path="courses/:courseId/lessons" element={<Navigate to="/admin/curriculum" replace />} />
        <Route path="lessons/:lessonId/exercises" element={<Navigate to="/admin/curriculum" replace />} />
        <Route path="curriculum" element={<AdminCurriculumPage />} />
        <Route path="video-courses" element={<AdminVideoCoursesPage />} />
        <Route path="video-courses/quizzes/:quizId" element={<MoliQuizEditorPage />} />
        <Route path="files" element={<TeacherFilesPage />} />
        <Route path="quizzes" element={<TeacherQuizPage />} />
        <Route path="quizzes/new" element={<MoliQuizEditorPage />} />
        <Route path="quizzes/:quizId/edit" element={<MoliQuizEditorPage />} />
        <Route path="assignments/review" element={<TeacherGradingPage />} />
        <Route path="attendance-review" element={<AttendanceReviewPage />} />
        <Route path="attendance-report" element={<AttendanceReportPage />} />
        <Route path="grades-report" element={<AdminGradesReportPage />} />
        <Route path="email-reports" element={<AdminEmailReportsPage />} />
        <Route path="salaries" element={<AdminTeacherSalaryPage />} />
        <Route path="teacher-salaries" element={<Navigate to="/admin/salaries" replace />} />
        <Route path="question-bank" element={<QuestionBankPage />} />
        <Route path="student-progress" element={<TeacherStudentProgressPage />} />
        <Route path="support" element={<StudentSupportPage />} />
        <Route path="classes" element={<AdminClassesPage />} />
        <Route path="classes/:classId" element={<TeacherClassDetailPage />} />
        <Route path="classes/:classId/curriculum" element={<TeacherClassCurriculumPage />} />
        <Route path="classes/:classId/sessions/:sessionId" element={<TeacherSessionWorkspacePage />} />
        <Route path="classes/:classId/attendance" element={<TeacherAttendancePage />} />
        <Route path="calendar" element={<AdminCalendarPage />} />
        <Route path="recordings" element={<AdminRecordingsPage />} />
        <Route path="permissions" element={<AdminPermissionsPage />} />
        <Route path="sync" element={<AdminSyncPage />} />
        <Route path="audit-logs" element={<AdminAuditLogPage />} />
        <Route path="welcome-screen" element={<AdminWelcomeScreenPage />} />
        <Route path="formulas" element={<AdminFormulaPage />} />
        <Route path="users" element={<AdminUser />} />
        <Route path="posts" element={<Navigate to="/admin/dashboard" replace />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
    </AppErrorBoundary>
  );
}

function AppContent() {
  const { authUser, sessionExpired, dismissSessionExpired } = useAuthContext();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const prevPathnameRef = useRef(pathname);

  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (isSwUpdatePending()) {
        window.location.assign(`${pathname}${search}${hash}`);
      }
    }
  }, [pathname, search, hash]);

  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const isLiveRoomPage = pathname.startsWith("/lms/live-room/");
  const isVideoCoursePage = pathname.startsWith("/video-courses/");
  const isLmsPage = pathname === "/lms" || pathname.startsWith("/lms/");
  const isTeacherPage = isTeacherLmsPath(pathname) || isSharedTeacherPath(pathname, authUser);
  const isAssessmentPage = isAssessmentPath(pathname);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle("assessment-mode", isAssessmentPage);
    if (!isAssessmentPage) void exitAssessmentFullscreen();
    return () => document.documentElement.classList.remove("assessment-mode");
  }, [isAssessmentPage]);

  const isEligibleForWelcome = Boolean(
    authUser && (authUser.role === USER_ROLES.TEACHER || authUser.role === USER_ROLES.STUDENT)
  );
  const shouldShowWelcome = isEligibleForWelcome && !authUser.hasSeenWelcome;

  if (shouldShowWelcome) {
    return (
      <div className="fixed inset-0 z-[9999] h-screen w-screen overflow-hidden bg-slate-950">
        <GlobalToaster />
        <FirstTimeWelcomeModal />
      </div>
    );
  }

  if (isLiveRoomPage) {
    return (
      <div className="fixed inset-0 z-50 h-screen w-screen overflow-hidden bg-slate-950">
        <GlobalToaster />
        <LmsRouteGuard allowedRoles={[...TEACHER_ROLES, USER_ROLES.STUDENT]}>
          <AppRoutes pathname={pathname} />
        </LmsRouteGuard>
        <SessionExpiredModal
          isOpen={sessionExpired}
          onClose={dismissSessionExpired}
          onLoginAgain={() => {
            dismissSessionExpired();
            navigate("/", { replace: true, state: { openAuthModal: "login" } });
          }}
        />
      </div>
    );
  }

  if (isAssessmentPage) {
    if (isLmsPage && isTeacherRole(authUser?.role) && authUser?.role !== USER_ROLES.ADMIN) {
      return <Navigate to="/lms/teach" replace />;
    }
    const assessmentContent = <AppRoutes pathname={pathname} />;
    return (
      <div className="assessment-shell">
        <GlobalToaster />
        {isLmsPage ? (
          <LmsRouteGuard allowedRoles={[USER_ROLES.STUDENT, USER_ROLES.ADMIN]}>
            {assessmentContent}
          </LmsRouteGuard>
        ) : assessmentContent}
        <div className="relative z-[1100]">
          <SessionExpiredModal
            isOpen={sessionExpired}
            onClose={dismissSessionExpired}
            onLoginAgain={() => {
              dismissSessionExpired();
              navigate("/", { replace: true, state: { openAuthModal: "login" } });
            }}
          />
        </div>
      </div>
    );
  }

  if (isVideoCoursePage) {
    return (
      <div className="moli-doodle-main min-h-screen bg-slate-50 dark:bg-transparent">
        <GlobalToaster />
        <AppRoutes pathname={pathname} />
        <PwaInstallPrompt />
        <SessionExpiredModal
          isOpen={sessionExpired}
          onClose={dismissSessionExpired}
          onLoginAgain={() => {
            dismissSessionExpired();
            navigate("/", { replace: true, state: { openAuthModal: "login" } });
          }}
        />
      </div>
    );
  }

  if (isLmsPage) {
    const Layout = isTeacherPage ? TeacherLmsLayout : StudentLmsLayout;
    const allowedRoles = isTeacherPage ? TEACHER_ROLES : [USER_ROLES.STUDENT, USER_ROLES.ADMIN];

    // Pure teacher (creator) accounts live exclusively in the teaching workspace.
    // Admin accounts can switch freely into Student LMS to inspect the learner UI.
    if (!isTeacherPage && isTeacherRole(authUser?.role) && authUser?.role !== USER_ROLES.ADMIN) {
      return <Navigate to="/lms/teach" replace />;
    }

    return (
      <div className="min-h-screen">
        <GlobalToaster />
        <LmsRouteGuard allowedRoles={allowedRoles}>
          <AppErrorBoundary resetKey={pathname}>
            <Suspense fallback={<RouteLoadingFallback />}>
              <Layout>
                <AppRoutes pathname={pathname} />
              </Layout>
            </Suspense>
          </AppErrorBoundary>
        </LmsRouteGuard>
        <PwaInstallPrompt />
        <SessionExpiredModal
          isOpen={sessionExpired}
          onClose={dismissSessionExpired}
          onLoginAgain={() => {
            dismissSessionExpired();
            navigate("/", { replace: true, state: { openAuthModal: "login" } });
          }}
        />
        {!isTeacherPage && <ChatbotWidget />}
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-slate-50 text-slate-900 dark:bg-transparent dark:text-slate-100">
      {!isAdminPage && <Navbar />}
      <GlobalToaster />
      <main className={`moli-doodle-main flex-grow ${isAdminPage ? "" : "pt-16"}`}>
        <AppRoutes pathname={pathname} />
      </main>
      {!isAdminPage && <Footer />}
      <PwaInstallPrompt />
      <SessionExpiredModal
        isOpen={sessionExpired}
        onClose={dismissSessionExpired}
        onLoginAgain={() => {
          dismissSessionExpired();
          navigate("/", { replace: true, state: { openAuthModal: "login" } });
        }}
      />
      {!isAdminPage && !pathname.includes("/detail-course") && <ChatbotWidget />}
      {pathname === "/" && <FloatingContactMenu avoidChatbot />}
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <LoadingProvider>
        <PwaProvider>
          <div className="moli-dark-doodle-backdrop" aria-hidden="true" />
          <div className="relative z-[1] min-h-screen">
            <AppErrorBoundary fullScreen>
              <AppContent />
            </AppErrorBoundary>
          </div>
          <OfflineScreen />
        </PwaProvider>
      </LoadingProvider>
    </ThemeProvider>
  );
}

export default App;
