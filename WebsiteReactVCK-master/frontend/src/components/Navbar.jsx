import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FiMenu, FiMoon, FiSun } from 'react-icons/fi';
import { IoClose } from 'react-icons/io5';
import {
  BookOpen,
  BarChart3,
  GraduationCap,
  Home as HomeIcon,
  Presentation,
  UsersRound,
  BookCheck,
  ChevronDown,
  Settings,
  LayoutDashboard,
  Users,
  ShieldCheck,
  ExternalLink,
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
  if (user.role === 'admin') return { label: 'Admin', cls: 'bg-red-500/20 text-red-400 border-red-500/30' };
  if (user.role === 'creator') return { label: 'Giáo Viên', cls: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' };
  return { label: 'Học Viên', cls: 'bg-sky-500/20 text-sky-400 border-sky-500/30' };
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
      toast.error('Liên kết mở Moly Studio không hợp lệ.');
    } catch (err) {
      toast.error(err?.message || 'Không thể kết nối tới Moly Studio.');
    } finally {
      setLaunchingMoly(false);
    }
  };
  const lastScrollY = useRef(0);

  // Auto-hide on scroll
  useEffect(() => {
    let raf = null;
    const update = () => {
      const y = Math.max(window.scrollY, 0);
      if (y <= 20) { setIsNavbarVisible(true); lastScrollY.current = y; raf = null; return; }
      if (Math.abs(y - lastScrollY.current) < 10) { raf = null; return; }
      setIsNavbarVisible(y < lastScrollY.current);
      lastScrollY.current = y;
      raf = null;
    };
    const onScroll = () => { if (raf === null) raf = requestAnimationFrame(update); };
    lastScrollY.current = Math.max(window.scrollY, 0);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf !== null) cancelAnimationFrame(raf); };
  }, []);

  // Close menus on route change
  useEffect(() => {
    setIsMenuOpen(false); setDesktopMenu(null); setShowLangMenu(false); setShowProfileMenu(false); setIsNavbarVisible(true);
  }, [location.pathname]);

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
    const h = (e) => { if (e.matches) setIsMenuOpen(false); };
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
  const mainNavLinks = [
    ...PUBLIC_LINKS,
  ];

  const navItemClass = (active = false) =>
    `relative inline-flex h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-xs font-bold transition-colors ${
      active
        ? 'border-red-600 text-red-600 dark:border-amber-400 dark:text-amber-300'
        : 'border-transparent text-slate-600 hover:border-red-200 hover:text-red-600 dark:text-slate-300 dark:hover:border-amber-700 dark:hover:text-amber-300'
    }`;

  const renderDesktopDropdown = (items, sectionLabel) => (
    <div className="absolute left-1/2 top-full w-80 -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-2 text-slate-800 shadow-2xl shadow-slate-950/15 dark:border-slate-700 dark:bg-slate-900 dark:text-white z-50">
      {sectionLabel && (
        <p className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">{sectionLabel}</p>
      )}
      {items.map(({ label, description, icon: Icon, path }) => (
        path ? (
          <Link key={label} to={path} onClick={() => setDesktopMenu(null)}
            className="flex w-full items-start gap-3 rounded-xl bg-transparent p-3 text-left transition hover:bg-red-50 hover:text-red-700 dark:hover:bg-white/10 dark:hover:text-amber-300">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 ring-1 ring-blue-100 dark:ring-blue-900/40">
              <Icon className="h-4 w-4" />
            </span>
            <span><strong className="block text-sm">{label}</strong><small className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">{description}</small></span>
          </Link>
        ) : (
          <button key={label} type="button" onClick={() => { setDesktopMenu(null); toast(`${label} đang phát triển.`); }}
            className="flex w-full items-start gap-3 rounded-xl bg-transparent p-3 text-left transition hover:bg-red-50 hover:text-red-700 dark:hover:bg-white/10 dark:hover:text-amber-300">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 ring-1 ring-blue-100 dark:ring-blue-900/40">
              <Icon className="h-4 w-4" />
            </span>
            <span><strong className="block text-sm">{label}</strong><small className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">{description}</small></span>
          </button>
        )
      ))}
    </div>
  );

  const roleBadge = getRoleBadge(authUser);
  const studentLmsAccess = hasStudentLmsAccess(authUser);
  const navbarMustStayVisible = isNavbarVisible || isMenuOpen || desktopMenu || showLangMenu || showProfileMenu || isAuthModalOpen;

  return (
    <>
      <header className={`fixed inset-x-0 top-0 z-50 transform-gpu transition-transform duration-300 ease-out ${navbarMustStayVisible ? 'translate-y-0' : '-translate-y-full'}`}>
        <nav className="border-b border-slate-200/80 bg-white/95 text-slate-950 shadow-lg shadow-slate-950/5 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/95 dark:text-white" aria-label="Main navigation">
          <div className="mx-auto max-w-[1536px] px-4 sm:px-6 lg:px-8 divide-y divide-slate-100 dark:divide-slate-800/60">

            {/* ═══ TOP ROW: Logo | Search | Actions ═══ */}
            <div className="flex h-16 items-center justify-between gap-4">
              <div className="flex items-center gap-4 flex-1">
                <Logo />
                <div className="hidden min-w-[280px] max-w-md flex-1 lg:block">
                  <SearchNavbar />
                </div>
              </div>

              {/* Right Actions */}
              <div className="flex items-center gap-2">
                {/* Admin 3-mode workspace switcher (Admin / Giảng viên / Học viên) */}
                <AdminWorkspaceSwitcher />

                {/* Notification - chi user dang nhap */}
                {authUser && <NotificationBell />}

                {/* Theme Toggle */}
                <button type="button" onClick={toggleTheme}
                  className="rounded-xl bg-transparent p-2 text-slate-500 transition hover:bg-red-50 hover:text-red-600 dark:text-slate-300 dark:hover:bg-white/10"
                  title={isDarkMode ? t('lightMode') : t('darkMode')}>
                  {isDarkMode ? <FiSun className="h-5 w-5 text-amber-400" /> : <FiMoon className="h-5 w-5" />}
                </button>

                {/* Language */}
                <div className="relative hidden sm:block">
                  <button type="button" onClick={() => setShowLangMenu(c => !c)}
                    className="flex items-center gap-2 rounded-xl bg-transparent px-2 py-2 text-xs font-bold text-slate-600 transition hover:bg-red-50 hover:text-red-600 dark:text-slate-300 dark:hover:bg-white/10">
                    <img src={i18n.language === 'vi' ? VNFlag : UKFlag} alt="" className="h-3.5 w-5 rounded-sm object-cover" />
                    <span>{i18n.language.toUpperCase()}</span>
                  </button>
                  {showLangMenu && (
                    <div className="absolute right-0 mt-2 w-36 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-white z-50">
                      {[{ code: 'vi', flag: VNFlag, label: 'Tiếng Việt' }, { code: 'en', flag: UKFlag, label: 'English' }].map(lng => (
                        <button key={lng.code} type="button" onClick={() => { i18n.changeLanguage(lng.code); setShowLangMenu(false); }}
                          className="flex w-full items-center gap-3 rounded-xl bg-transparent px-3 py-2 text-left text-xs font-semibold transition hover:bg-red-50 hover:text-red-700 dark:hover:bg-white/10">
                          <img src={lng.flag} alt="" className="h-3.5 w-5 rounded-sm object-cover" /> {lng.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* User / Auth */}
                {authUser ? (
                  <div className="relative">
                    <button type="button" onClick={() => setShowProfileMenu(c => !c)}
                      className="flex items-center gap-2 rounded-full bg-transparent p-0.5 transition hover:opacity-85">
                      <img src={getAvatarUrl(authUser)} onError={handleAvatarError} alt={authUser.username}
                        className="h-9 w-9 rounded-full border-2 border-white object-cover shadow-sm dark:border-slate-700" />
                    </button>
                    {showProfileMenu && (
                      <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-white z-50">
                        {/* User Info Header */}
                        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{authUser.fullName || authUser.username}</p>
                          <p className="text-[11px] text-slate-500 truncate">@{authUser.username}</p>
                          {roleBadge && (
                            <span className={`inline-block mt-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${roleBadge.cls}`}>
                              {roleBadge.label}
                            </span>
                          )}
                        </div>

                        {/* Public profile is available to every authenticated role. */}
                        <Link to="/profile" className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold hover:bg-red-50 hover:text-red-700 dark:hover:bg-white/10">
                          <Settings className="h-3.5 w-3.5" /> {t('profileLink')}
                        </Link>
                        {(studentLmsAccess || isAdmin(authUser)) && (
                          <Link to="/lms/dashboard" className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-black text-white hover:bg-slate-700 dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300">
                            <GraduationCap className="h-3.5 w-3.5" /> {isAdmin(authUser) ? 'Xem LMS học viên' : 'Vào LMS học viên'}
                          </Link>
                        )}
                        {authUser && !isTeacher(authUser) && !isAdmin(authUser) && (
                          <button
                            type="button"
                            disabled={launchingMoly}
                            onClick={handleOpenMolyStudio}
                            className="flex w-full items-center gap-2 rounded-xl px-4 py-2.5 text-left text-xs font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-60 dark:text-sky-300 dark:hover:bg-white/10"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> {launchingMoly ? 'Đang chuyển sang Moly...' : 'Mở Moly Studio'}
                          </button>
                        )}

                        {/* Teacher links - chi creator va admin */}
                        {isTeacher(authUser) && (
                          <>
                            <div className="mx-3 my-1 border-t border-slate-100 dark:border-slate-800" />
                            <p className="px-4 pt-1.5 pb-0.5 text-[10px] font-black uppercase tracking-widest text-slate-400">Giảng Dạy</p>
                            <Link to="/lms/teach" className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-white/10">
                              <Presentation className="h-3.5 w-3.5" /> Teacher Hub
                            </Link>
                          </>
                        )}

                        {/* Admin links - chi admin */}
                        {isAdmin(authUser) && (
                          <>
                            <div className="mx-3 my-1 border-t border-slate-100 dark:border-slate-800" />
                            <p className="px-4 pt-1.5 pb-0.5 text-[10px] font-black uppercase tracking-widest text-red-400">Quản Trị</p>
                            <Link to="/admin" className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-white/10">
                              <ShieldCheck className="h-3.5 w-3.5" /> {t('admin')}
                            </Link>
                          </>
                        )}

                        <div className="mx-3 my-1 border-t border-slate-100 dark:border-slate-800" />
                        <button type="button" onClick={() => { logout(); setShowProfileMenu(false); }}
                          className="flex w-full items-center gap-2 rounded-xl bg-transparent px-4 py-2.5 text-left text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-white/10">
                          <IoClose className="h-3.5 w-3.5" /> {t('logout')}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="hidden items-center gap-1.5 md:flex">
                    <button type="button" onClick={() => openAuthModal('login')}
                      className="rounded-xl bg-transparent px-3 py-2 text-xs font-bold text-slate-600 hover:bg-red-50 hover:text-red-700 dark:text-slate-300 dark:hover:bg-white/10">
                      {t('login')}
                    </button>
                    <button type="button" onClick={() => openAuthModal('register')}
                      className="rounded-xl bg-red-600 px-4 py-2 text-xs font-black text-white shadow-lg shadow-red-950/15 transition hover:bg-red-500">
                      Đăng ký
                    </button>
                  </div>
                )}

                {/* Mobile menu toggle */}
                <button type="button" onClick={() => setIsMenuOpen(c => !c)}
                  className="rounded-xl bg-transparent p-2 text-slate-600 transition hover:bg-red-50 hover:text-red-700 dark:text-slate-300 dark:hover:bg-white/10 xl:hidden">
                  {isMenuOpen ? <IoClose className="h-6 w-6" /> : <FiMenu className="h-6 w-6" />}
                </button>
              </div>
            </div>

            {/* ═══ BOTTOM ROW: Desktop Navigation ═══ */}
            <div className="hidden xl:flex h-11 items-center justify-center gap-1 overflow-visible">
              {/* Public + student main links */}
              {mainNavLinks.map(({ label, path, icon: Icon, badge }) => (
                <Link key={path} to={path} className={navItemClass(location.pathname === path)}>
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                  {badge && (
                    <span className="ml-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-600 dark:bg-amber-400/20 dark:text-amber-300 border border-amber-500/30">
                      {badge}
                    </span>
                  )}
                </Link>
              ))}

              {/* LMS là khu vực riêng, chỉ thêm một lối vào cho học viên đã đăng nhập */}
              {studentLmsAccess && (
                <Link
                  to="/lms/dashboard"
                  className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-black text-white shadow-sm transition hover:bg-slate-700 dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300"
                >
                  <BookOpen className="h-3.5 w-3.5" /> LMS học viên
                </Link>
              )}

              {/* Giang day dropdown - chi teacher/admin */}
              {isTeacher(authUser) && (
                <div className="relative h-11" onMouseEnter={() => setDesktopMenu('teaching')} onMouseLeave={() => setDesktopMenu(null)}>
                  <button type="button" onClick={() => setDesktopMenu(c => c === 'teaching' ? null : 'teaching')}
                    className={navItemClass(desktopMenu === 'teaching')}>
                    <Presentation className="h-3.5 w-3.5" /> Giảng dạy <ChevronDown className="h-3 w-3 opacity-60 ml-0.5" />
                  </button>
                  {desktopMenu === 'teaching' && renderDesktopDropdown(TEACHER_LINKS, 'Giáo Viên')}
                </div>
              )}

              {/* Quan tri dropdown - chi admin */}
              {isAdmin(authUser) && (
                <div className="relative h-11" onMouseEnter={() => setDesktopMenu('admin')} onMouseLeave={() => setDesktopMenu(null)}>
                  <button type="button" onClick={() => setDesktopMenu(c => c === 'admin' ? null : 'admin')}
                    className={navItemClass(desktopMenu === 'admin')}>
                    <ShieldCheck className="h-3.5 w-3.5 text-red-500" /> Quản trị <ChevronDown className="h-3 w-3 opacity-60 ml-0.5" />
                  </button>
                  {desktopMenu === 'admin' && renderDesktopDropdown(ADMIN_LINKS, 'Hệ Thống')}
                </div>
              )}
            </div>

          </div>

          {/* ═══ MOBILE DRAWER ═══ */}
          {isMenuOpen && (
            <div id="mobile-navigation" className="max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-slate-200 bg-white px-4 pb-5 pt-3 text-slate-900 shadow-xl dark:border-white/10 dark:bg-slate-950 dark:text-white xl:hidden">
              <div className="mx-auto max-w-7xl space-y-1">

                {/* Search on mobile */}
                <div className="pb-3 lg:hidden">
                  <SearchNavbar />
                </div>

                {/* Public links */}
                <p className="px-4 pb-1 pt-2 text-[10px] font-black uppercase tracking-widest text-slate-400">Trang Chính</p>
                {PUBLIC_LINKS.map(({ label, path, icon: Icon, badge }) => (
                  <Link key={path} to={path} className="flex items-center justify-between rounded-xl px-4 py-2.5 text-sm font-bold hover:bg-red-50 hover:text-red-700 dark:hover:bg-white/10">
                    <span className="flex items-center gap-3"><Icon className="h-4 w-4" /> {label}</span>
                    {badge && (
                      <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-amber-600 dark:bg-amber-400/20 dark:text-amber-300 border border-amber-500/30">
                        {badge}
                      </span>
                    )}
                  </Link>
                ))}

                {/* Separate LMS entry point for online students */}
                {studentLmsAccess && (
                  <>
                    <p className="px-4 pb-1 pt-4 text-[10px] font-black uppercase tracking-widest text-slate-400">Khu vực học viên</p>
                    <Link to="/lms/dashboard" className="flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm font-black text-white shadow-sm transition hover:bg-slate-800 dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300">
                      <span className="flex items-center gap-3"><GraduationCap className="h-4 w-4" /> Vào LMS học viên</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  </>
                )}
                {authUser && !isTeacher(authUser) && !isAdmin(authUser) && (
                  <button
                    type="button"
                    disabled={launchingMoly}
                    onClick={handleOpenMolyStudio}
                    className="mt-1 flex w-full items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-sm font-bold text-sky-800 transition hover:bg-sky-100 disabled:opacity-60 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-200"
                  >
                    <span className="flex items-center gap-3"><ExternalLink className="h-4 w-4" /> {launchingMoly ? 'Đang chuyển sang Moly...' : 'Mở Moly Studio'}</span>
                    <span aria-hidden="true">→</span>
                  </button>
                )}

                {/* Teacher links - chi teacher/admin */}
                {isTeacher(authUser) && (
                  <>
                    <p className="px-4 pb-1 pt-4 text-[10px] font-black uppercase tracking-widest text-emerald-500">Giảng Dạy</p>
                    {TEACHER_LINKS.map(({ label, icon: Icon, path }) => (
                      <Link key={label} to={path} className="flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-white/10">
                        <Icon className="h-4 w-4" /> {label}
                      </Link>
                    ))}
                  </>
                )}

                {/* Admin links - chi admin */}
                {isAdmin(authUser) && (
                  <>
                    <p className="px-4 pb-1 pt-4 text-[10px] font-black uppercase tracking-widest text-red-400">Quản Trị Hệ Thống</p>
                    {ADMIN_LINKS.map(({ label, icon: Icon, path }) => (
                      <Link key={label} to={path} className="flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-white/10">
                        <Icon className="h-4 w-4" /> {label}
                      </Link>
                    ))}
                  </>
                )}

                {/* Quick Preferences on mobile */}
                <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 px-2 py-3 mt-3">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Giao diện</span>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    {isDarkMode ? <FiSun className="h-4 w-4 text-amber-400" /> : <FiMoon className="h-4 w-4 text-slate-600" />}
                    <span>{isDarkMode ? 'Giao diện tối' : 'Giao diện sáng'}</span>
                  </button>
                </div>
                {/* Auth buttons cho guest */}
                {!authUser && (
                  <div className="grid grid-cols-2 gap-2 pt-4">
                    <button type="button" onClick={() => openAuthModal('login')}
                      className="rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-bold text-red-700 dark:border-red-900 dark:bg-slate-900">
                      {t('login')}
                    </button>
                    <button type="button" onClick={() => openAuthModal('register')}
                      className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white">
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
        onClose={() => { setIsAuthModalOpen(false); setAuthReturnTo(null); }}
        initialMode={authMode}
        returnTo={authReturnTo}
      />
    </>
  );
};

export default Navbar;
