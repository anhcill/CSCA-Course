import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  BarChart3,
  GraduationCap,
  Home as HomeIcon,
  LogOut,
  Menu,
  Moon,
  Presentation,
  Sun,
  UsersRound,
  BookCheck,
  ChevronDown,
  Settings,
  LayoutDashboard,
  Users,
  ShieldCheck,
  ExternalLink,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import '../i18n';
import Logo from './Logo';
import VNFlag from '../assets/VN.png';
import UKFlag from '../assets/UK.png';
import AuthModal from './auth/AuthModal';
import { useAuthContext } from '../context/AuthContext';
import useLogout from '../hooks/useLogout';
import SearchNavbar from './SearchNavbar';
import { getAvatarUrl, handleAvatarError } from '../utils/avatar';
import NotificationBell from '../features/notifications/components/NotificationBell';
import AdminWorkspaceSwitcher from './common/AdminWorkspaceSwitcher';
import { hasStudentLmsAccess } from '../utils/lmsAccess';
import { getSafeAuthReturnPath } from '../utils/lmsNavigation';
import { intentMolySso } from '../features/api/ssoClient';

/* ══════════════════════════════════════════════════════════════
   ROLE-BASED NAVIGATION CONFIG
   Roles: admin | creator (giao vien) | student (default)
   ══════════════════════════════════════════════════════════════ */

// Ai cung thay (ke ca guest)
const PUBLIC_LINKS = [
  { label: 'Trang chủ', path: '/', icon: HomeIcon },
  { label: 'Khóa học', path: '/courses', icon: GraduationCap },
  { label: 'Cộng đồng', path: '/post', icon: UsersRound },
];

// Chi creator (giao vien) va admin moi thay
const TEACHER_LINKS = [
  { label: 'Giảng dạy', description: 'Tổng quan các lớp phụ trách', icon: Presentation, path: '/lms/teach' },
  { label: 'Điểm & chuyên cần', description: 'Theo dõi học viên theo từng buổi', icon: BarChart3, path: '/lms/teach/student-progress' },
  { label: 'Giáo trình lớp', description: 'Xem nội dung theo lớp được phân công', icon: BookCheck, path: '/lms/teach/classes' },
];

// Chi admin moi thay
const ADMIN_LINKS = [
  { label: 'Quản trị', description: 'Bảng điều khiển hệ thống', icon: LayoutDashboard, path: '/admin' },
  { label: 'Người dùng', description: 'Tài khoản và quyền truy cập', icon: Users, path: '/admin/users' },
  { label: 'Khóa học', description: 'Quản lý khóa học toàn trường', icon: BookOpen, path: '/admin/courses' },
];

/* ── Helpers ──────────────────────────────────────────────────── */
function isTeacher(user) {
  return user && (user.role === 'creator' || user.role === 'admin');
}
function isAdmin(user) {
  return user && user.role === 'admin';
}
function getRoleBadge(user) {
  if (!user) return null;
  if (user.role === 'admin') {
    return {
      label: 'Admin',
      cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30',
    };
  }
  if (user.role === 'creator') {
    return {
      label: 'Giáo Viên',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    };
  }
  return {
    label: 'Học Viên',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  };
}

const Navbar = () => {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const { isDarkMode, toggleTheme } = useTheme();
  const { authUser } = useAuthContext();
  const { logout } = useLogout();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [desktopMenu, setDesktopMenu] = useState(null);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authReturnTo, setAuthReturnTo] = useState(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isNavbarVisible, setIsNavbarVisible] = useState(true);
  const [launchingMoly, setLaunchingMoly] = useState(false);

  const lastScrollY = useRef(0);
  const langMenuRef = useRef(null);
  const profileMenuRef = useRef(null);

  const handleOpenMolyStudio = async () => {
    if (launchingMoly) return;
    setLaunchingMoly(true);
    try {
      const result = await intentMolySso({ targetPath: '/khoa-hoc' });
      const parsed = new URL(result?.destinationStartUrl || '');
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        window.location.assign(parsed.toString());
        return;
      }
      toast.error('Liên kết mở Moly CSCA không hợp lệ.');
    } catch (err) {
      toast.error(err?.message || 'Không thể kết nối tới Moly CSCA.');
    } finally {
      setLaunchingMoly(false);
    }
  };

  // Auto-hide on scroll
  useEffect(() => {
    let raf = null;
    const update = () => {
      const y = Math.max(window.scrollY, 0);
      if (y <= 20) {
        setIsNavbarVisible(true);
        lastScrollY.current = y;
        raf = null;
        return;
      }
      if (Math.abs(y - lastScrollY.current) < 10) {
        raf = null;
        return;
      }
      setIsNavbarVisible(y < lastScrollY.current);
      lastScrollY.current = y;
      raf = null;
    };
    const onScroll = () => {
      if (raf === null) raf = requestAnimationFrame(update);
    };
    lastScrollY.current = Math.max(window.scrollY, 0);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, []);

  // Close menus on route change
  useEffect(() => {
    setIsMenuOpen(false);
    setDesktopMenu(null);
    setShowLangMenu(false);
    setShowProfileMenu(false);
    setIsNavbarVisible(true);
  }, [location.pathname]);

  // Close dropdown menus when clicking outside
  useEffect(() => {
    const handlePointerDown = (event) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target)) {
        setShowLangMenu(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  // Auth-required screens can send the guest back here with a login intent.
  // Consume the intent once so refreshes do not reopen the modal forever.
  useEffect(() => {
    const requestedMode = location.state?.openAuthModal;
    if (!requestedMode) return;

    setAuthMode(requestedMode);
    setAuthReturnTo(getSafeAuthReturnPath(location.state?.returnTo));
    setIsAuthModalOpen(true);
    window.history.replaceState({}, '', `${location.pathname}${location.search}${location.hash}`);
  }, [location]);

  // Close mobile menu on desktop
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const h = (e) => {
      if (e.matches) setIsMenuOpen(false);
    };
    if (mq.matches) setIsMenuOpen(false);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);

  const openAuthModal = (mode) => {
    setAuthMode(mode);
    setAuthReturnTo(null);
    setIsAuthModalOpen(true);
  };

  /* ── Build nav links by role ────────────────────────────────── */
  const mainNavLinks = [...PUBLIC_LINKS];

  const isNavPathActive = (path) => {
    if (path === '/') return location.pathname === '/';
    if (path === '/courses') {
      return location.pathname === '/courses' || location.pathname.startsWith('/detail-course');
    }
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  const navItemClass = (active = false) =>
    `inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[13px] transition-colors ${
      active
        ? 'bg-blue-50/90 font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
        : 'font-semibold text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
    }`;

  const renderDesktopDropdown = (items, sectionLabel) => (
    <div className="absolute left-0 top-full pt-2 z-50">
      <div className="w-72 rounded-2xl border border-slate-200/90 bg-white p-2 text-slate-800 shadow-xl shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
        {sectionLabel && (
          <p className="px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
            {sectionLabel}
          </p>
        )}
        {items.map(({ label, description, icon: Icon, path }) =>
          path ? (
            <Link
              key={label}
              to={path}
              onClick={() => setDesktopMenu(null)}
              className="flex w-full items-start gap-3 rounded-xl bg-transparent p-2.5 text-left transition hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100 dark:bg-blue-500/15 dark:text-blue-400 dark:ring-blue-500/30">
                <Icon className="h-4 w-4" />
              </span>
              <span>
                <strong className="block text-sm font-bold">{label}</strong>
                <small className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
                  {description}
                </small>
              </span>
            </Link>
          ) : (
            <button
              key={label}
              type="button"
              onClick={() => {
                setDesktopMenu(null);
                toast(`${label} đang phát triển.`);
              }}
              className="flex w-full items-start gap-3 rounded-xl bg-transparent p-2.5 text-left transition hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100 dark:bg-blue-500/15 dark:text-blue-400 dark:ring-blue-500/30">
                <Icon className="h-4 w-4" />
              </span>
              <span>
                <strong className="block text-sm font-bold">{label}</strong>
                <small className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
                  {description}
                </small>
              </span>
            </button>
          )
        )}
      </div>
    </div>
  );

  const roleBadge = getRoleBadge(authUser);
  const studentLmsAccess = hasStudentLmsAccess(authUser);
  const navbarMustStayVisible =
    isNavbarVisible || isMenuOpen || desktopMenu || showLangMenu || showProfileMenu || isAuthModalOpen;

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-50 transform-gpu transition-transform duration-300 ease-out ${
          navbarMustStayVisible ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <nav
          className="border-b border-slate-200/80 bg-white/95 text-slate-900 shadow-sm shadow-slate-900/[0.03] backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-950/95 dark:text-white"
          aria-label="Main navigation"
        >
          <div className="mx-auto flex h-16 max-w-[1536px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            {/* ═══ LEFT: Logo + Desktop Primary Links ═══ */}
            <div className="flex min-w-0 items-center gap-3 xl:gap-5">
              <Logo />

              <span className="hidden h-6 w-px bg-slate-200 dark:bg-slate-800 xl:block" aria-hidden="true" />

              {/* Compact single-row desktop nav */}
              <div className="hidden items-center gap-1 xl:flex">
                {mainNavLinks.map(({ label, path, icon: Icon, badge }) => (
                  <Link key={path} to={path} className={navItemClass(isNavPathActive(path))}>
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                    {badge && (
                      <span className="ml-1 rounded-md border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-700 dark:bg-amber-400/20 dark:text-amber-300">
                        {badge}
                      </span>
                    )}
                  </Link>
                ))}

                {/* Giang day dropdown - chi teacher/admin */}
                {isTeacher(authUser) && (
                  <div
                    className="relative"
                    onMouseEnter={() => setDesktopMenu('teaching')}
                    onMouseLeave={() => setDesktopMenu(null)}
                  >
                    <button
                      type="button"
                      onClick={() => setDesktopMenu((c) => (c === 'teaching' ? null : 'teaching'))}
                      className={navItemClass(desktopMenu === 'teaching')}
                    >
                      <Presentation className="h-4 w-4 shrink-0" />
                      <span>Giảng dạy</span>
                      <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                    </button>
                    {desktopMenu === 'teaching' && renderDesktopDropdown(TEACHER_LINKS, 'Giáo Viên')}
                  </div>
                )}

                {/* Quan tri dropdown - chi admin */}
                {isAdmin(authUser) && (
                  <div
                    className="relative"
                    onMouseEnter={() => setDesktopMenu('admin')}
                    onMouseLeave={() => setDesktopMenu(null)}
                  >
                    <button
                      type="button"
                      onClick={() => setDesktopMenu((c) => (c === 'admin' ? null : 'admin'))}
                      className={navItemClass(desktopMenu === 'admin')}
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                      <span>Quản trị</span>
                      <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                    </button>
                    {desktopMenu === 'admin' && renderDesktopDropdown(ADMIN_LINKS, 'Hệ Thống')}
                  </div>
                )}
              </div>
            </div>

            {/* ═══ MIDDLE / RIGHT: Compact Search | LMS CTA | Controls | Auth ═══ */}
            <div className="flex items-center gap-2">
              {/* Compact search on lg+ */}
              <div className="hidden w-52 shrink lg:block xl:w-56 2xl:w-72">
                <SearchNavbar />
              </div>

              {/* LMS học viên pill CTA - chỉ cho học viên có quyền truy cập */}
              {studentLmsAccess && (
                <Link
                  to="/lms/dashboard"
                  className="hidden h-9 shrink-0 items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-bold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 dark:bg-blue-600 dark:hover:bg-blue-500 xl:inline-flex"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>LMS học viên</span>
                </Link>
              )}

              {/* Admin 3-mode workspace switcher (Admin / Giảng viên / Học viên) */}
              <AdminWorkspaceSwitcher />

              {/* Notification - chi user dang nhap */}
              {authUser && <NotificationBell />}

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-transparent text-slate-600 transition hover:bg-blue-50 hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-300"
                title={isDarkMode ? t('lightMode') : t('darkMode')}
                aria-label={isDarkMode ? t('lightMode') : t('darkMode')}
              >
                {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
              </button>

              {/* Language Switcher */}
              <div className="relative hidden sm:block" ref={langMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowLangMenu((c) => !c)}
                  className="flex h-9 items-center gap-1.5 rounded-xl bg-transparent px-2.5 text-xs font-bold text-slate-600 transition hover:bg-blue-50 hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-300"
                >
                  <img
                    src={i18n.language === 'vi' ? VNFlag : UKFlag}
                    alt=""
                    className="h-3.5 w-5 rounded-sm object-cover"
                  />
                  <span>{i18n.language.toUpperCase()}</span>
                </button>
                {showLangMenu && (
                  <div className="absolute right-0 mt-2 w-36 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900 dark:text-white z-50">
                    {[
                      { code: 'vi', flag: VNFlag, label: 'Tiếng Việt' },
                      { code: 'en', flag: UKFlag, label: 'English' },
                    ].map((lng) => {
                      const activeLang = i18n.language === lng.code;
                      return (
                        <button
                          key={lng.code}
                          type="button"
                          onClick={() => {
                            i18n.changeLanguage(lng.code);
                            setShowLangMenu(false);
                          }}
                          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                            activeLang
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                              : 'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <img src={lng.flag} alt="" className="h-3.5 w-5 rounded-sm object-cover" />
                          <span>{lng.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* User / Auth */}
              {authUser ? (
                <div className="relative" ref={profileMenuRef}>
                  <button
                    type="button"
                    onClick={() => setShowProfileMenu((c) => !c)}
                    className="flex items-center gap-2 rounded-full bg-transparent p-0.5 transition hover:opacity-90 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20"
                  >
                    <img
                      src={getAvatarUrl(authUser)}
                      onError={handleAvatarError}
                      alt={authUser.username}
                      className="h-9 w-9 rounded-full border-2 border-white object-cover shadow-sm ring-1 ring-slate-200 dark:border-slate-800 dark:ring-slate-700"
                    />
                  </button>
                  {showProfileMenu && (
                    <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900 dark:text-white z-50">
                      {/* User Info Header */}
                      <div className="border-b border-slate-100 px-3.5 py-3 dark:border-slate-800">
                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {authUser.fullName || authUser.username}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          @{authUser.username}
                        </p>
                        {roleBadge && (
                          <span
                            className={`mt-1.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${roleBadge.cls}`}
                          >
                            {roleBadge.label}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 space-y-0.5">
                        {/* Public profile is available to every authenticated role. */}
                        <Link
                          to="/profile"
                          className="flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-blue-300"
                        >
                          <Settings className="h-3.5 w-3.5" /> {t('profileLink')}
                        </Link>
                        {(studentLmsAccess || isAdmin(authUser)) && (
                          <Link
                            to="/lms/dashboard"
                            className="flex items-center gap-2.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                          >
                            <GraduationCap className="h-3.5 w-3.5" />{' '}
                            {isAdmin(authUser) ? 'Xem LMS học viên' : 'Vào LMS học viên'}
                          </Link>
                        )}
                        {authUser && !isTeacher(authUser) && !isAdmin(authUser) && (
                          <button
                            type="button"
                            disabled={launchingMoly}
                            onClick={handleOpenMolyStudio}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-left text-xs font-bold text-sky-700 transition hover:bg-sky-50 disabled:opacity-60 dark:text-sky-300 dark:hover:bg-sky-500/15"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />{' '}
                            {launchingMoly ? 'Đang chuyển sang Moly CSCA...' : 'Mở Moly CSCA'}
                          </button>
                        )}
                      </div>

                      {/* Teacher links - chi creator va admin */}
                      {isTeacher(authUser) && (
                        <>
                          <div className="mx-2 my-1.5 border-t border-slate-100 dark:border-slate-800" />
                          <p className="px-3.5 pb-0.5 pt-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
                            Giảng Dạy
                          </p>
                          <Link
                            to="/lms/teach"
                            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                          >
                            <Presentation className="h-3.5 w-3.5" /> Teacher Hub
                          </Link>
                        </>
                      )}

                      {/* Admin links - chi admin */}
                      {isAdmin(authUser) && (
                        <>
                          <div className="mx-2 my-1.5 border-t border-slate-100 dark:border-slate-800" />
                          <p className="px-3.5 pb-0.5 pt-1 text-[10px] font-extrabold uppercase tracking-widest text-blue-600 dark:text-blue-400">
                            Quản Trị
                          </p>
                          <Link
                            to="/admin"
                            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/15"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" /> {t('admin')}
                          </Link>
                        </>
                      )}

                      <div className="mx-2 my-1.5 border-t border-slate-100 dark:border-slate-800" />
                      <button
                        type="button"
                        onClick={() => {
                          logout();
                          setShowProfileMenu(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-transparent px-3.5 py-2 text-left text-xs font-semibold text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/15"
                      >
                        <LogOut className="h-3.5 w-3.5" /> {t('logout')}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="hidden items-center gap-1.5 md:flex">
                  <button
                    type="button"
                    onClick={() => openAuthModal('login')}
                    className="h-9 rounded-xl bg-transparent px-3.5 text-xs font-bold text-slate-700 transition hover:bg-blue-50 hover:text-blue-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-blue-300"
                  >
                    {t('login')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuthModal('register')}
                    className="h-9 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 dark:bg-blue-600 dark:hover:bg-blue-500"
                  >
                    Đăng ký
                  </button>
                </div>
              )}

              {/* Mobile menu toggle */}
              <button
                type="button"
                onClick={() => setIsMenuOpen((c) => !c)}
                aria-label={isMenuOpen ? 'Đóng menu' : 'Mở menu'}
                aria-expanded={isMenuOpen}
                aria-controls="mobile-navigation"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-transparent text-slate-600 transition hover:bg-blue-50 hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-300 xl:hidden"
              >
                {isMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {/* ═══ MOBILE DRAWER ═══ */}
          {isMenuOpen && (
            <div
              id="mobile-navigation"
              className="max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-slate-200 bg-white px-4 pb-5 pt-3 text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-950 dark:text-white xl:hidden"
            >
              <div className="mx-auto max-w-7xl space-y-1">
                {/* Search on mobile */}
                <div className="pb-3 lg:hidden">
                  <SearchNavbar />
                </div>

                {/* Public links */}
                <p className="px-3 pb-1 pt-1 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-400">
                  Trang Chính
                </p>
                {PUBLIC_LINKS.map(({ label, path, icon: Icon, badge }) => {
                  const active = isNavPathActive(path);
                  return (
                    <Link
                      key={path}
                      to={path}
                      className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm transition ${
                        active
                          ? 'bg-blue-50 font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                          : 'font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4" /> {label}
                      </span>
                      {badge && (
                        <span className="rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-amber-700 dark:bg-amber-400/20 dark:text-amber-300">
                          {badge}
                        </span>
                      )}
                    </Link>
                  );
                })}

                {/* Separate LMS entry point for online students */}
                {studentLmsAccess && (
                  <>
                    <p className="px-3 pb-1 pt-4 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-400">
                      Khu vực học viên
                    </p>
                    <Link
                      to="/lms/dashboard"
                      className="flex items-center justify-between gap-3 rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                    >
                      <span className="flex items-center gap-3">
                        <GraduationCap className="h-4 w-4" /> Vào LMS học viên
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </>
                )}

                {authUser && !isTeacher(authUser) && !isAdmin(authUser) && (
                  <button
                    type="button"
                    disabled={launchingMoly}
                    onClick={handleOpenMolyStudio}
                    className="mt-1.5 flex w-full items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-sm font-bold text-sky-800 transition hover:bg-sky-100 disabled:opacity-60 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-200"
                  >
                    <span className="flex items-center gap-3">
                      <ExternalLink className="h-4 w-4" />{' '}
                      {launchingMoly ? 'Đang chuyển sang Moly CSCA...' : 'Mở Moly CSCA'}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                {/* Teacher links - chi teacher/admin */}
                {isTeacher(authUser) && (
                  <>
                    <p className="px-3 pb-1 pt-4 text-[10px] font-extrabold uppercase tracking-[0.18em] text-emerald-600 dark:text-emerald-400">
                      Giảng Dạy
                    </p>
                    {TEACHER_LINKS.map(({ label, icon: Icon, path }) => (
                      <Link
                        key={label}
                        to={path}
                        className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                      >
                        <Icon className="h-4 w-4" /> {label}
                      </Link>
                    ))}
                  </>
                )}

                {/* Admin links - chi admin */}
                {isAdmin(authUser) && (
                  <>
                    <p className="px-3 pb-1 pt-4 text-[10px] font-extrabold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                      Quản Trị Hệ Thống
                    </p>
                    {ADMIN_LINKS.map(({ label, icon: Icon, path }) => (
                      <Link
                        key={label}
                        to={path}
                        className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/15"
                      >
                        <Icon className="h-4 w-4" /> {label}
                      </Link>
                    ))}
                  </>
                )}

                {/* Quick Preferences on mobile */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-2 py-3 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Tùy chọn</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => i18n.changeLanguage(i18n.language === 'vi' ? 'en' : 'vi')}
                      className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:hidden"
                    >
                      <img
                        src={i18n.language === 'vi' ? VNFlag : UKFlag}
                        alt=""
                        className="h-3.5 w-5 rounded-sm object-cover"
                      />
                      <span>{i18n.language.toUpperCase()}</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleTheme}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {isDarkMode ? (
                        <Sun className="h-4 w-4 text-amber-400" />
                      ) : (
                        <Moon className="h-4 w-4 text-slate-600" />
                      )}
                      <span>{isDarkMode ? 'Giao diện tối' : 'Giao diện sáng'}</span>
                    </button>
                  </div>
                </div>

                {/* Auth buttons cho guest */}
                {!authUser && (
                  <div className="grid grid-cols-2 gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => openAuthModal('login')}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {t('login')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openAuthModal('register')}
                      className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                    >
                      Đăng ký
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </nav>
      </header>

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => {
          setIsAuthModalOpen(false);
          setAuthReturnTo(null);
        }}
        initialMode={authMode}
        returnTo={authReturnTo}
      />
    </>
  );
};

export default Navbar;
