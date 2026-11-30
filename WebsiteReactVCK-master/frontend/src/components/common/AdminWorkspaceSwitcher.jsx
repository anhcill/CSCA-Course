import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Check,
  ChevronDown,
  GraduationCap,
  Presentation,
  Shield,
} from 'lucide-react';
import { useAuthContext } from '../../context/AuthContext';
import {
  WORKSPACES,
  getActiveWorkspace,
  resolveWorkspaceTargetPath,
} from '../../utils/adminWorkspaceSwitch';

const WORKSPACE_OPTIONS = [
  {
    id: WORKSPACES.ADMIN,
    label: 'Admin',
    fullLabel: 'Quản trị (Admin)',
    description: 'Bảng điều khiển & cấu hình hệ thống',
    icon: Shield,
    activeClass: 'bg-blue-600 text-white shadow-xs dark:bg-sky-600',
    iconColor: 'text-blue-600 dark:text-sky-400',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800/70',
  },
  {
    id: WORKSPACES.TEACHER,
    label: 'Giảng viên',
    fullLabel: 'Giảng viên (Teacher)',
    description: 'Lịch dạy, chấm bài, soạn đề & điểm danh',
    icon: Presentation,
    activeClass: 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-600',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800/70',
  },
  {
    id: WORKSPACES.STUDENT,
    label: 'Học viên',
    fullLabel: 'Học viên (Student)',
    description: 'Xem trước đúng giao diện học tập của học viên',
    icon: GraduationCap,
    activeClass: 'bg-violet-600 text-white shadow-xs dark:bg-violet-600',
    iconColor: 'text-violet-600 dark:text-violet-400',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/70 dark:text-violet-300 dark:border-violet-800/70',
  },
];

/**
 * Admin-only workspace switcher allowing instant 1-click switching between
 * Admin, Teacher, and Student interfaces (with smart equivalent-route mapping).
 */
export default function AdminWorkspaceSwitcher({ className = '' }) {
  const { authUser } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onOutsideClick = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  if (authUser?.role !== 'admin') return null;

  const activeWorkspace = getActiveWorkspace(location.pathname);
  const activeMeta = WORKSPACE_OPTIONS.find((item) => item.id === activeWorkspace) || WORKSPACE_OPTIONS[0];
  const ActiveIcon = activeMeta.icon;

  const handleSwitch = (targetWorkspace) => {
    setMobileOpen(false);
    const targetPath = resolveWorkspaceTargetPath(targetWorkspace, location.pathname);
    if (targetPath !== location.pathname) {
      navigate(targetPath);
    }
  };

  return (
    <div className={`relative flex items-center ${className}`} ref={dropdownRef}>
      {/* Desktop: Crisp 3-way Segmented Pill (md+) */}
      <div
        role="group"
        aria-label="Chuyển đổi giao diện Admin / Giảng viên / Học viên"
        className="hidden md:inline-flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/90 p-0.5 shadow-2xs backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/90"
      >
        {WORKSPACE_OPTIONS.map((item) => {
          const Icon = item.icon;
          const isActive = activeWorkspace === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSwitch(item.id)}
              title={item.description}
              aria-pressed={isActive}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-bold transition-all ${
                isActive
                  ? item.activeClass
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile / Tablet (< md): Compact Dropdown Pill */}
      <div className="md:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen((open) => !open)}
          aria-expanded={mobileOpen}
          aria-haspopup="menu"
          title="Chuyển đổi giao diện"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-extrabold shadow-2xs transition ${activeMeta.badgeClass}`}
        >
          <ActiveIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">{activeMeta.label}</span>
          <ChevronDown className={`h-3 w-3 shrink-0 transition-transform ${mobileOpen ? 'rotate-180' : ''}`} />
        </button>

        {mobileOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full z-[70] mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white/98 p-1.5 shadow-2xl backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/98"
          >
            <p className="px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Chuyển góc nhìn giao diện
            </p>
            <div className="space-y-0.5">
              {WORKSPACE_OPTIONS.map((item) => {
                const Icon = item.icon;
                const isActive = activeWorkspace === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleSwitch(item.id)}
                    className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                      isActive
                        ? 'bg-slate-100/90 dark:bg-slate-800'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex items-start gap-2.5 min-w-0">
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${item.iconColor}`} />
                      <span className="min-w-0">
                        <span className="block text-xs font-extrabold text-slate-900 dark:text-white">
                          {item.fullLabel}
                        </span>
                        <span className="block text-[10.5px] leading-snug text-slate-500 dark:text-slate-400">
                          {item.description}
                        </span>
                      </span>
                    </span>
                    {isActive && <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
