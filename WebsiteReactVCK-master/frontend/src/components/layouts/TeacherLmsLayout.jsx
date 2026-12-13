import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FilePlus2,
  FileQuestion,
  FolderOpen,
  Globe,
  GraduationCap,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  Presentation,
  Settings,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import NotificationBell from '../../features/notifications/components/NotificationBell';
import TeacherHeaderAttendanceButton from '../../features/teacher/components/TeacherHeaderAttendanceButton.jsx';
import AdminWorkspaceSwitcher from '../common/AdminWorkspaceSwitcher.jsx';
import { useAuthContext } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import useLogout from '../../hooks/useLogout';
import { getAvatarUrl, handleAvatarError } from '../../utils/avatar';
import { PermissionDeniedState } from '../common/StateView';
import { DEFAULT_LMS_WALLPAPER, LMS_WALLPAPERS, normalizeLmsWallpaper, saveUserLmsWallpaper } from '../../utils/classWallpapers';
import { fetchMyLmsPermissions } from '../../features/api/lmsClient';

const TEACHER_NAV = [
  { label: 'Tổng quan', path: '/lms/teach', icon: Presentation, end: true, permission: 'lms.student.view' },
  { label: 'Lịch dạy', path: '/lms/teach/calendar', icon: CalendarDays, permission: 'lms.schedule.manage' },
  { label: 'Tạo Quiz & BTVN', path: '/lms/teacher/create', icon: FilePlus2, permission: 'lms.quiz.manage' },
  {
    label: 'Kiểm tra & Chấm bài',
    path: '/lms/teacher/quizzes?tab=manage',
    icon: ClipboardCheck,
    permission: 'lms.quiz.manage',
    children: [
      { label: 'Đăng đề & Tạo Quiz', path: '/lms/teacher/quizzes?tab=manage', icon: FileQuestion },
      { label: 'Chấm & Check bài KT', path: '/lms/teacher/quizzes?tab=grading', icon: ClipboardCheck },
      { label: 'Bài tập nộp', path: '/lms/teacher/assignments/review', icon: BookOpen },
    ],
  },
  {
    label: 'Điểm & chuyên cần',
    path: '/lms/teach/student-progress',
    icon: BarChart3,
    permission: 'lms.student.view',
    children: [
      { label: 'Điểm danh', path: '/lms/teach/student-progress?tab=attendance', icon: Users },
      { label: 'Điểm & chuyên cần', path: '/lms/teach/student-progress?tab=overview', icon: BarChart3 },
      { label: 'Cảnh báo chuyên cần', path: '/lms/teach/student-progress?tab=alerts', icon: AlertTriangle },
    ],
  },
  { label: 'Bảng lương', path: '/lms/teach/salary', icon: Wallet, requiresSalaryUnlock: true },
  { label: 'Tài liệu học tập', path: '/lms/teach/files', icon: FolderOpen, permission: 'lms.file.manage' },
  { label: 'Ngân hàng câu hỏi', path: '/lms/teach/question-bank', icon: Layers, permission: 'lms.quiz.manage' },
  { label: 'Hỗ trợ học viên', path: '/lms/teach/support', icon: MessageSquare, permission: 'lms.support.manage' },
];

const MOBILE_BOTTOM_NAV_LEFT = [
  {
    id: 'overview',
    label: 'Tổng quan',
    path: '/lms/teach',
    icon: Presentation,
    permission: 'lms.student.view',
    isActive: (pathname) => pathname === '/lms/teach',
  },
  {
    id: 'schedule',
    label: 'Lịch dạy',
    path: '/lms/teach/calendar',
    icon: CalendarDays,
    permission: 'lms.schedule.manage',
    isActive: (pathname) => pathname.startsWith('/lms/teach/calendar') || pathname === '/lms/teach/classes',
  },
];

const MOBILE_BOTTOM_NAV_RIGHT = [
  {
    id: 'grading',
    label: 'Chấm bài',
    path: '/lms/teacher/assignments/review',
    icon: ClipboardCheck,
    permission: 'lms.assignment.grade',
    isActive: (pathname) => (
      pathname.startsWith('/lms/teacher/assignments/review')
      || pathname.startsWith('/lms/teacher/quizzes')
      || pathname.startsWith('/lms/teach/quizzes')
    ),
  },
];

const getTeacherRouteAccess = (pathname) => {
  if (pathname.startsWith('/lms/teacher/create') || pathname.startsWith('/lms/teach/create')) {
    return { label: 'tạo Quiz và BTVN', path: '/lms/teacher/create', permission: 'lms.quiz.manage' };
  }
  if (pathname.startsWith('/lms/teacher/assignments/review')) {
    return { label: 'chấm bài tập', permission: 'lms.assignment.grade' };
  }
  if (pathname.startsWith('/lms/teacher/quizzes') || pathname.startsWith('/lms/teach/quizzes')) {
    return { label: 'đăng đề và Quiz', permission: 'lms.quiz.manage' };
  }
  if (pathname.startsWith('/lms/teach/attendance-review')) {
    return { label: 'duyệt sửa điểm danh', permission: 'lms.attendance.amend.review' };
  }
  if (
    pathname.startsWith('/lms/teacher/attendance')
    || /^\/lms\/teach\/classes\/[^/]+\/attendance(?:\/|$)/.test(pathname)
    || /^\/lms\/teacher\/classes\/[^/]+\/attendance(?:\/|$)/.test(pathname)
  ) {
    return { label: 'điểm danh', permission: 'lms.attendance.manage' };
  }
  if (
    /^\/lms\/teach\/classes(?:\/|$)/.test(pathname)
    || /^\/lms\/teacher\/classes(?:\/|$)/.test(pathname)
  ) {
    return { label: 'lớp học & giáo trình', permission: 'lms.student.view' };
  }
  return null;
};

function Brand({ collapsed = false }) {
  return (
    <Link
      to="/lms/teach"
      className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'justify-center' : ''}`}
      aria-label="CSCA Giảng Viên - Bàn làm việc"
      title={collapsed ? "CSCA LMS - 学 贵 得 师" : undefined}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/20">
        <GraduationCap className="h-5 w-5" />
      </span>
      {!collapsed && (
        <span className="leading-none overflow-hidden">
          <span className="block text-[15px] font-black tracking-tight text-[#102f63] dark:text-white">CSCA LMS</span>
          <span className="mt-1 block font-['Ma_Shan_Zheng',cursive] text-[11px] tracking-[0.16em] text-slate-500 dark:text-slate-400">学 贵 得 师</span>
        </span>
      )}
    </Link>
  );
}

function TeacherNavItem({ item, onNavigate, collapsed = false }) {
  const Icon = item.icon;
  const location = useLocation();
  const hasChildren = Array.isArray(item.children) && item.children.length > 0;

  const [itemBasePath] = item.path.split('?');
  const isParentActive =
    (item.end ? location.pathname === itemBasePath : location.pathname.startsWith(itemBasePath)) ||
    (itemBasePath === '/lms/teacher/quizzes' && (
      location.pathname.startsWith('/lms/teacher/quizzes') ||
      location.pathname.startsWith('/lms/teach/quizzes') ||
      location.pathname.startsWith('/lms/teacher/assignments/review')
    )) ||
    (itemBasePath === '/lms/teach/student-progress' && location.pathname.startsWith('/lms/teach/attendance'));

  const [isOpen, setIsOpen] = useState(isParentActive);

  useEffect(() => {
    if (isParentActive) {
      setIsOpen(true);
    }
  }, [isParentActive]);

  if (!hasChildren) {
    return (
      <NavLink
        to={item.path}
        end={item.end}
        onClick={onNavigate}
        title={collapsed ? item.label : undefined}
        className={({ isActive }) => `group relative flex items-center rounded-xl text-[13px] font-semibold transition ${
          collapsed
            ? 'justify-center px-0 py-2'
            : 'gap-2.5 px-2.5 py-2'
        } ${
          isActive
            ? 'bg-[#dff1ff] text-blue-700 dark:bg-sky-950/60 dark:text-sky-300 shadow-2xs'
            : 'text-[#17365f] dark:text-slate-300 hover:bg-blue-50/80 hover:text-blue-700 dark:hover:bg-slate-800/60'
        }`}
      >
        {({ isActive }) => (
          <>
            <Icon className={`h-4 w-4 shrink-0 transition ${isActive ? 'text-blue-600 dark:text-sky-400' : 'text-[#17365f] dark:text-slate-400 group-hover:text-blue-600'}`} />
            {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
          </>
        )}
      </NavLink>
    );
  }

  return (
    <div className="space-y-0.5">
      <div className="relative flex items-center">
        <NavLink
          to={item.path}
          end={item.end}
          onClick={onNavigate}
          title={collapsed ? item.label : undefined}
          className={`group relative flex flex-1 items-center rounded-xl text-[13px] font-semibold transition ${
            collapsed
              ? 'justify-center px-0 py-2'
              : 'gap-2.5 px-2.5 py-2 pr-7'
          } ${
            isParentActive
              ? 'bg-[#dff1ff] text-blue-700 dark:bg-sky-950/60 dark:text-sky-300 shadow-2xs'
              : 'text-[#17365f] dark:text-slate-300 hover:bg-blue-50/80 hover:text-blue-700 dark:hover:bg-slate-800/60'
          }`}
        >
          <Icon className={`h-4 w-4 shrink-0 transition ${isParentActive ? 'text-blue-600 dark:text-sky-400' : 'text-[#17365f] dark:text-slate-400 group-hover:text-blue-600'}`} />
          {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
        </NavLink>

        {!collapsed && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsOpen((prev) => !prev);
            }}
            className="absolute right-1.5 p-1 text-[#17365f]/70 dark:text-slate-400 hover:text-blue-700 dark:hover:text-sky-300 rounded-lg hover:bg-blue-100/50 dark:hover:bg-slate-800 transition"
            aria-label={isOpen ? 'Thu gọn mục con' : 'Mở rộng mục con'}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {!collapsed && isOpen && (
        <div className="ml-3 pl-3 border-l-2 border-sky-200/80 dark:border-slate-800 space-y-1 py-1">
          {item.children.map((sub) => {
            const [subPath, subQuery] = sub.path.split('?');
            const currentTab = new URLSearchParams(location.search).get('tab');
            const targetTab = subQuery ? new URLSearchParams(subQuery).get('tab') : null;
            const isSubActive = location.pathname === subPath && (
              targetTab
                ? (currentTab === targetTab || (targetTab === 'manage' && !currentTab && subPath === '/lms/teacher/quizzes'))
                : (!currentTab || currentTab === 'overview')
            );
            const SubIcon = sub.icon;

            return (
              <Link
                key={sub.path}
                to={sub.path}
                onClick={onNavigate}
                className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
                  isSubActive
                    ? 'bg-blue-100/90 text-blue-800 dark:bg-sky-950/80 dark:text-sky-200 font-bold shadow-2xs'
                    : 'text-[#244866] dark:text-slate-400 hover:bg-blue-50/70 hover:text-blue-700 dark:hover:bg-slate-800/60 dark:hover:text-slate-200 font-medium'
                }`}
              >
                {SubIcon && (
                  <SubIcon className={`h-3.5 w-3.5 shrink-0 transition ${isSubActive ? 'text-blue-600 dark:text-sky-400' : 'text-slate-400 group-hover:text-blue-600'}`} />
                )}
                <span className="truncate">{sub.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TeacherSidebarContent({ onNavigate, isAdmin = false, canViewSalary = false, permissions = new Set(), collapsed = false, onToggleCollapse }) {
  const navigation = TEACHER_NAV.filter((item) => {
    if (item.requiresSalaryUnlock && !isAdmin && !canViewSalary) return false;
    return (
      isAdmin ||
      !item.permission ||
      permissions.has(item.permission) ||
      (item.path === '/lms/teacher/create' && permissions.has('lms.assignment.manage')) ||
      (item.path === '/lms/teach/student-progress' && permissions.has('lms.attendance.manage'))
    );
  });
  return (
    <div className={`flex h-full min-h-0 flex-col overflow-hidden transition-[padding] duration-300 ${collapsed ? 'px-2 py-3.5' : 'px-3 py-3.5'}`}>
      {/* Brand Header */}
      <div className={`shrink-0 flex items-center ${collapsed ? 'flex-col gap-2 px-0' : 'justify-between px-1'}`}>
        <Brand collapsed={collapsed} />
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-[#eef7fd] text-[#102f63] hover:bg-blue-100 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition"
            title={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
            aria-label={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* Compact single-line Role Pill */}
      {collapsed ? (
        <div
          className="mt-2.5 mb-2 flex shrink-0 items-center justify-center rounded-xl border border-sky-100 bg-[#eef7fd] dark:border-slate-800 dark:bg-slate-800/80 py-1.5 px-1 shadow-2xs"
          title={isAdmin ? "Quản trị viên (ADMIN)" : "Giảng viên (TEACHER)"}
        >
          <span className="h-2 w-2 rounded-full bg-blue-600 animate-pulse" />
        </div>
      ) : (
        <div className="mt-2.5 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-sky-100 bg-[#eef7fd] dark:border-slate-800 dark:bg-slate-800/80 px-2.5 py-1.5 shadow-2xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600 animate-pulse" />
            <span className="truncate whitespace-nowrap text-[11px] font-extrabold text-[#102f63] dark:text-slate-200">
              {isAdmin ? 'Quản trị viên' : 'Giảng viên'}
            </span>
          </div>
          <span className="shrink-0 rounded-md border border-blue-500/20 bg-blue-500/10 px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase text-blue-700 dark:text-sky-400">
            {isAdmin ? 'ADMIN' : 'TEACHER'}
          </span>
        </div>
      )}

      <div className="mb-1.5 h-px shrink-0 bg-slate-100 dark:bg-slate-800" />

      {/* Navigation List */}
      <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Điều hướng LMS giảng viên">
        {navigation.map((item) => (
          <TeacherNavItem key={item.path} item={item} onNavigate={onNavigate} collapsed={collapsed} />
        ))}
      </nav>

      {/* Compact Side-by-Side Footer */}
      <div className="mt-2 shrink-0 border-t border-slate-200/80 dark:border-slate-800 pt-2">
        {collapsed ? (
          <div className="space-y-1">
            <Link
              to="/"
              onClick={onNavigate}
              title="Trang chủ CSCA"
              className="flex items-center justify-center rounded-xl py-1.5 text-[#17365f] dark:text-slate-400 transition hover:bg-blue-50/80 hover:text-blue-700 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Globe className="h-4 w-4 shrink-0" />
            </Link>
            <NavLink
              to="/lms/teach/settings"
              onClick={onNavigate}
              title="Cài đặt giảng viên"
              className={({ isActive }) => `flex items-center justify-center rounded-xl py-1.5 transition ${
                isActive
                  ? 'bg-[#dff1ff] text-blue-700 dark:bg-sky-950/60 dark:text-sky-300'
                  : 'text-[#17365f] dark:text-slate-400 hover:bg-blue-50/80 hover:text-blue-700 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" />
            </NavLink>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <Link
              to="/"
              onClick={onNavigate}
              title="Về trang chủ CSCA"
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200/70 bg-slate-50/80 px-2 py-1.5 text-[11.5px] font-semibold text-[#17365f] transition hover:bg-blue-50 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Trang chủ</span>
            </Link>
            <NavLink
              to="/lms/teach/settings"
              onClick={onNavigate}
              title="Cài đặt giảng viên"
              className={({ isActive }) => `flex items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11.5px] font-semibold transition ${
                isActive
                  ? 'border-blue-200 bg-[#dff1ff] text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                  : 'border-slate-200/70 bg-slate-50/80 text-[#17365f] hover:bg-blue-50 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <Settings className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Cài đặt</span>
            </NavLink>
          </div>
        )}
      </div>
    </div>
  );
}

export default function TeacherLmsLayout({ children }) {
  const location = useLocation();
  const { authUser } = useAuthContext();
  const { isDarkMode, toggleTheme } = useTheme();
  const { logout } = useLogout();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [permissions, setPermissions] = useState(new Set());
  const [permissionsReady, setPermissionsReady] = useState(authUser?.role === 'admin');
  const profileMenuRef = useRef(null);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('csca_teacher_sidebar_collapsed');
      return saved === 'true';
    }
    return false;
  });

  const toggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('csca_teacher_sidebar_collapsed', String(next));
      return next;
    });
  };

  // Synchronize wallpaper with student aesthetic
  const [currentWallpaper, setCurrentWallpaper] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedWallpaper = localStorage.getItem('csca_lms_wallpaper');
      const wallpaper = normalizeLmsWallpaper(savedWallpaper);
      if (wallpaper !== savedWallpaper) localStorage.setItem('csca_lms_wallpaper', wallpaper);
      return wallpaper;
    }
    return DEFAULT_LMS_WALLPAPER;
  });

  useEffect(() => {
    const handleWallpaperChange = (event) => {
      const newWp = normalizeLmsWallpaper(event?.detail || localStorage.getItem('csca_lms_wallpaper'));
      localStorage.setItem('csca_lms_wallpaper', newWp);
      setCurrentWallpaper(newWp);
    };
    window.addEventListener('csca_wallpaper_changed', handleWallpaperChange);
    return () => window.removeEventListener('csca_wallpaper_changed', handleWallpaperChange);
  }, []);

  const cycleWallpaper = () => {
    const currentIndex = LMS_WALLPAPERS.findIndex((w) => w.url === currentWallpaper || w.cloudinaryUrl === currentWallpaper);
    const nextIndex = (currentIndex + 1) % LMS_WALLPAPERS.length;
    const nextWp = LMS_WALLPAPERS[nextIndex].cloudinaryUrl || LMS_WALLPAPERS[nextIndex].url;
    setCurrentWallpaper(nextWp);
    saveUserLmsWallpaper(nextWp);
  };

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => { setProfileMenuOpen(false); }, [location.pathname]);
  useEffect(() => {
    const closeOnOutsideClick = (event) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, []);
  const closeMobile = () => setMobileOpen(false);

  const isAuthorizedTeacher = authUser?.role === 'creator' || authUser?.role === 'admin';
  const isAdmin = authUser?.role === 'admin';
  const currentNavItem = [...TEACHER_NAV]
    .sort((left, right) => right.path.length - left.path.length)
    .find((item) => item.end ? location.pathname === item.path : location.pathname.startsWith(item.path));
  const currentAccessItem = getTeacherRouteAccess(location.pathname) || currentNavItem;
  const deniedByMatrix = !isAdmin && permissionsReady && currentAccessItem?.permission &&
    !permissions.has(currentAccessItem.permission) &&
    !(currentAccessItem.path === '/lms/teacher/create' && permissions.has('lms.assignment.manage')) &&
    !(currentAccessItem.path === '/lms/teach/student-progress' && permissions.has('lms.attendance.manage'));
  useEffect(() => {
    let active = true;
    if (isAdmin) {
      setPermissionsReady(true);
      return () => { active = false; };
    }
    setPermissionsReady(false);
    fetchMyLmsPermissions()
      .then((response) => {
        if (!active) return;
        setPermissions(new Set(Array.isArray(response?.data) ? response.data : []));
        setPermissionsReady(true);
      })
      .catch(() => {
        if (!active) return;
        setPermissions(new Set());
        setPermissionsReady(true);
      });
    return () => { active = false; };
  }, [isAdmin]);
  if (!isAuthorizedTeacher) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-transparent p-6 flex items-center justify-center">
        <div className="max-w-md w-full">
          <PermissionDeniedState title="Quyền Giảng Viên Yêu Cầu" message="Chỉ tài khoản có vai trò Giảng Viên hoặc Quản Trị Viên mới có quyền truy cập." redirectPath="/lms/my-learning" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`teacher-lms min-h-screen overflow-x-clip text-slate-900 transition-colors ${
        !isDarkMode ? 'teacher-lms--dashboard bg-[#dff1ff]' : 'bg-transparent text-slate-100'
      }`}
      style={!isDarkMode ? {
        backgroundImage: `url('${currentWallpaper}')`,
        backgroundPosition: 'center center',
        backgroundRepeat: 'no-repeat',
        backgroundSize: 'cover',
        backgroundAttachment: 'fixed',
      } : undefined}
    >
      {/* Floating Sidebar Card - Exactly matching Student LMS */}
      <aside className={`fixed bottom-4 left-4 top-4 z-50 hidden overflow-hidden rounded-3xl border border-white/80 bg-white/92 dark:bg-slate-900/90 dark:border-slate-800 shadow-[0_16px_50px_rgba(32,78,120,0.15)] backdrop-blur-xl transition-[width] duration-300 ease-in-out lg:flex lg:flex-col ${
        isSidebarCollapsed ? 'w-[74px]' : 'w-[230px]'
      }`}>
        <TeacherSidebarContent
          onNavigate={closeMobile}
          isAdmin={isAdmin}
          canViewSalary={Boolean(authUser?.canViewSalary)}
          permissions={permissions}
          collapsed={isSidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapse}
        />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-sm lg:hidden"
            onClick={closeMobile}
            aria-label="Đóng menu giảng viên"
          />
          <div className="fixed inset-y-3 left-3 z-[60] w-[min(18rem,88vw)] overflow-hidden rounded-3xl border border-white/80 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95 shadow-2xl lg:hidden">
            <TeacherSidebarContent onNavigate={closeMobile} isAdmin={isAdmin} canViewSalary={Boolean(authUser?.canViewSalary)} permissions={permissions} collapsed={false} />
          </div>
        </>
      )}

      {/* Main Content Area */}
      <main className={`min-h-screen min-w-0 pt-16 pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-0 transition-[padding] duration-300 ease-in-out ${
        isSidebarCollapsed ? 'lg:pl-[98px]' : 'lg:pl-[260px]'
      }`}>
        <header className={`teacher-lms-header fixed right-0 top-0 z-30 flex h-16 items-center justify-between gap-2 px-3 sm:px-6 transition-[left,background-color] duration-300 ease-in-out ${
          isSidebarCollapsed ? 'left-0 lg:left-[98px]' : 'left-0 lg:left-[260px]'
        } ${
          isDarkMode
            ? 'border-b border-slate-800/80 bg-slate-950/82 shadow-sm backdrop-blur-xl'
            : 'border-b border-white/60 bg-[#dff1ff]/80 backdrop-blur-xl'
        }`}>
          <div className="flex items-center gap-2">
            <Link
              to="/lms/teach"
              className="flex items-center gap-2 rounded-xl border border-white/85 bg-white/85 px-2.5 py-1.5 shadow-sm backdrop-blur lg:hidden dark:border-slate-700 dark:bg-slate-800/90"
              aria-label="CSCA LMS - Tổng quan giảng dạy"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white shadow-xs">
                <BookOpen className="h-4 w-4" />
              </span>
              <span className="text-xs font-black tracking-tight text-[#102f63] dark:text-white">CSCA LMS</span>
            </Link>
            {!permissionsReady && (
              <span className="hidden text-xs font-semibold text-slate-500 sm:inline">Đang đồng bộ quyền truy cập...</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
          <AdminWorkspaceSwitcher />
          <div className="hidden lg:block">
            <TeacherHeaderAttendanceButton isDarkMode={isDarkMode} variant="header" />
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className={`rounded-xl border p-2 transition ${
              !isDarkMode
                ? "border-white/85 bg-[#e4f4ff]/85 text-[#17365f] shadow-[0_5px_18px_rgba(32,91,135,0.18)] backdrop-blur-md hover:bg-white hover:text-blue-700"
                : "border-slate-700 bg-slate-800 text-amber-400 hover:bg-slate-700 shadow-sm"
            }`}
            title={isDarkMode ? "Giao diện sáng" : "Giao diện tối"}
            aria-label={isDarkMode ? "Giao diện sáng" : "Giao diện tối"}
          >
            {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={cycleWallpaper}
            className="teacher-wallpaper-button hidden sm:inline-flex rounded-xl border border-white/85 bg-[#e4f4ff]/85 p-2 text-[#17365f] shadow-[0_5px_18px_rgba(32,91,135,0.18)] backdrop-blur-md transition hover:bg-white hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            title="Đổi ảnh nền"
            aria-label="Đổi ảnh nền"
          >
            <Palette className="h-4 w-4" />
          </button>
          <NotificationBell variant="bare" />
          <div ref={profileMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((open) => !open)}
              className="teacher-profile-trigger relative flex items-center gap-2 overflow-hidden rounded-xl border border-white/90 bg-[#d9efff]/85 px-2 py-1.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_7px_22px_rgba(24,75,118,0.18)] backdrop-blur-xl transition before:pointer-events-none before:absolute before:inset-x-2 before:top-0 before:h-px before:bg-gradient-to-r before:from-transparent before:via-white dark:before:via-white/10 before:to-transparent hover:bg-[#e8f6ff] dark:hover:bg-slate-800 dark:border-slate-700 dark:bg-slate-900/85"
              aria-expanded={profileMenuOpen}
            >
              <img src={getAvatarUrl(authUser)} onError={handleAvatarError} alt="" className="h-8 w-8 rounded-full border-2 border-white object-cover shadow-sm" />
              <span className="hidden min-w-0 text-left sm:block">
                <span className="block truncate text-xs font-black text-[#102f63] dark:text-white">{authUser?.fullName || authUser?.username}</span>
                <span className="block text-[10px] text-slate-500 dark:text-sky-400">{isAdmin ? 'Quản trị viên' : 'Giảng viên'}</span>
              </span>
              <ChevronDown className="hidden sm:block h-4 w-4 text-[#17365f] dark:text-slate-400" />
            </button>
            {profileMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-2xl border border-[#c4def0] bg-[#eef8ff]/95 p-2 shadow-2xl backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95">
                {isAdmin && (
                  <>
                    <Link to="/admin/dashboard" className="block rounded-xl px-3 py-2 text-xs font-bold text-blue-700 hover:bg-white/80 dark:text-sky-300 dark:hover:bg-slate-800">Bảng điều khiển Admin</Link>
                    <Link to="/lms/dashboard" className="block rounded-xl px-3 py-2 text-xs font-bold text-violet-700 hover:bg-white/80 dark:text-violet-300 dark:hover:bg-slate-800">Xem giao diện Học viên</Link>
                  </>
                )}
                <Link to="/profile" className="block rounded-xl px-3 py-2 text-xs font-bold text-[#17365f] hover:bg-white/80 dark:text-slate-200 dark:hover:bg-slate-800">Hồ sơ cá nhân</Link>
                <button type="button" onClick={logout} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30">
                  <LogOut className="h-4 w-4" /> Đăng xuất
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
        {!permissionsReady ? (
          <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-5 py-10 text-sm font-semibold text-slate-500 dark:text-slate-400">
            Đang đồng bộ quyền truy cập...
          </div>
        ) : deniedByMatrix ? (
          <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-xl items-center px-5 py-10">
            <PermissionDeniedState
              title="Chức năng chưa được cấp quyền"
              message={`Vai trò Giảng viên hiện chưa có quyền ${currentAccessItem.label.toLowerCase()}. Quản trị viên có thể bật quyền trong ma trận phân quyền LMS.`}
              redirectPath="/lms/teach"
            />
          </div>
        ) : children}
      </main>

      {/* Mobile PWA Bottom Navigation Bar (< lg) with curved concave center dock for Face ID / Fingerprint */}
      <nav
        aria-label="Điều hướng nhanh di động"
        className="teacher-mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 lg:hidden"
      >
        {/* Curved Concave Backdrop (filter kept on backdrop only so fixed sheets inside nav stay viewport-fixed) */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 bottom-[env(safe-area-inset-bottom)] flex items-stretch"
          style={{
            filter: isDarkMode
              ? 'drop-shadow(0 -8px 24px rgba(0, 0, 0, 0.55))'
              : 'drop-shadow(0 -8px 22px rgba(20, 60, 100, 0.14))',
          }}
        >
          <div
            className={`flex-1 border-t ${
              isDarkMode
                ? 'border-slate-800 bg-slate-900/95'
                : 'border-sky-200/90 bg-[#e6f4fd]/95'
            }`}
          />
          <svg
            viewBox="0 0 108 64"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="-mx-[1px] h-full w-[110px] shrink-0 block"
          >
            <path
              d="M 0 0 C 12 0, 16 1, 20 8 C 25 22, 36 33, 54 33 C 72 33, 83 22, 88 8 C 92 1, 96 0, 108 0 L 108 64 L 0 64 Z"
              fill={isDarkMode ? 'rgba(15, 23, 42, 0.95)' : 'rgba(230, 244, 253, 0.95)'}
            />
            <path
              d="M 0 0.5 C 12 0.5, 16 1.2, 20 8 C 25 22, 36 33, 54 33 C 72 33, 83 22, 88 8 C 92 1.2, 96 0.5, 108 0.5"
              fill="none"
              stroke={isDarkMode ? '#1e293b' : 'rgba(186, 230, 253, 0.95)'}
              strokeWidth="1.2"
            />
          </svg>
          <div
            className={`flex-1 border-t ${
              isDarkMode
                ? 'border-slate-800 bg-slate-900/95'
                : 'border-sky-200/90 bg-[#e6f4fd]/95'
            }`}
          />
        </div>

        {/* Interactive 5-Slot Dock Row */}
        <div className="relative z-10 mx-auto grid h-16 max-w-md grid-cols-5 items-center px-1.5">
          {MOBILE_BOTTOM_NAV_LEFT.map((item) => {
            const allowed = isAdmin || !item.permission || permissions.has(item.permission);
            if (!allowed) return <div key={item.id} />;
            const Icon = item.icon;
            const active = !mobileOpen && item.isActive(location.pathname);
            return (
              <Link
                key={item.id}
                to={item.path}
                onClick={closeMobile}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-bold transition ${
                  active
                    ? 'bg-blue-600/12 text-blue-700 dark:bg-sky-500/20 dark:text-sky-300 font-black'
                    : 'text-[#17365f]/80 hover:text-blue-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-blue-600 dark:text-sky-400' : ''}`} />
                <span className="truncate max-w-full px-1">{item.label}</span>
              </Link>
            );
          })}

          {/* Center Recessed Face ID / Fingerprint Dock Button */}
          <div className="flex items-start justify-center self-stretch pt-0">
            <TeacherHeaderAttendanceButton isDarkMode={isDarkMode} variant="dock" />
          </div>

          {MOBILE_BOTTOM_NAV_RIGHT.map((item) => {
            const allowed = isAdmin || !item.permission || permissions.has(item.permission);
            if (!allowed) return <div key={item.id} />;
            const Icon = item.icon;
            const active = !mobileOpen && item.isActive(location.pathname);
            return (
              <Link
                key={item.id}
                to={item.path}
                onClick={closeMobile}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-bold transition ${
                  active
                    ? 'bg-blue-600/12 text-blue-700 dark:bg-sky-500/20 dark:text-sky-300 font-black'
                    : 'text-[#17365f]/80 hover:text-blue-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-blue-600 dark:text-sky-400' : ''}`} />
                <span className="truncate max-w-full px-1">{item.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-expanded={mobileOpen}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-bold transition ${
              mobileOpen
                ? 'bg-blue-600/12 text-blue-700 dark:bg-sky-500/20 dark:text-sky-300 font-black'
                : 'text-[#17365f]/80 hover:text-blue-700 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {mobileOpen ? <X className="h-4.5 w-4.5 shrink-0 text-blue-600 dark:text-sky-400" /> : <Menu className="h-4.5 w-4.5 shrink-0" />}
            <span>Menu</span>
          </button>
        </div>

        {/* iOS Home Indicator Safe Area Strip */}
        <div
          className={`h-[env(safe-area-inset-bottom)] ${
            isDarkMode ? 'bg-slate-900/95' : 'bg-[#e6f4fd]/95'
          }`}
        />
      </nav>
    </div>
  );
}
