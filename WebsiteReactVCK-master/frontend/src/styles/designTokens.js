/**
 * CSCA / MOLY COURSE - UNIFIED EDTECH DESIGN TOKENS & SYSTEM
 *
 * Quy chuẩn Design System thống nhất cho toàn bộ website công khai và các màn hình LMS.
 * Thương hiệu: Academic Blue (#1d4ed8) + Slate Canvas (#f8fafc / #020617) + Warm Amber Accent (#d97706).
 */

export const DESIGN_TOKENS = {
  colors: {
    // Brand Primary - Academic Blue
    primary: {
      DEFAULT: '#1d4ed8', // blue-700
      hover: '#1e40af',   // blue-800
      navy: '#0f294a',    // Academic Navy
      light: 'rgba(29, 78, 216, 0.1)',
      border: 'rgba(191, 219, 254, 0.9)',
      glow: 'rgba(29, 78, 216, 0.22)',
    },
    // Restrained Accent - Warm Amber (stars, XP, badges, highlights)
    accent: {
      DEFAULT: '#d97706', // amber-600
      hover: '#b45309',   // amber-700
      light: 'rgba(217, 119, 6, 0.12)',
      border: 'rgba(245, 158, 11, 0.3)',
      text: '#d97706',    // amber-600
    },
    // Semantic States
    success: {
      DEFAULT: '#059669', // emerald-600
      light: 'rgba(16, 185, 129, 0.12)',
      border: 'rgba(16, 185, 129, 0.25)',
      text: '#059669',    // emerald-600
    },
    info: {
      DEFAULT: '#0284c7', // sky-600
      light: 'rgba(14, 165, 233, 0.12)',
      border: 'rgba(14, 165, 233, 0.25)',
      text: '#0284c7',    // sky-600
    },
    warning: {
      DEFAULT: '#d97706', // amber-600
      light: 'rgba(245, 158, 11, 0.12)',
      border: 'rgba(245, 158, 11, 0.25)',
      text: '#d97706',    // amber-600
    },
    danger: {
      DEFAULT: '#dc2626', // red-600
      light: 'rgba(220, 38, 38, 0.12)',
      border: 'rgba(239, 68, 68, 0.25)',
      text: '#dc2626',    // red-600
    },
    // Light Theme Surfaces
    light: {
      bg: '#f8fafc',           // slate-50
      card: '#ffffff',         // white
      cardElevated: '#f1f5f9', // slate-100
      border: 'rgba(226, 232, 240, 0.85)',
      borderHover: 'rgba(148, 163, 184, 0.6)',
      textPrimary: '#0f172a',  // slate-900
      textSecondary: '#475569',// slate-600
      textMuted: '#64748b',    // slate-500
    },
    // Dark Theme Surfaces
    dark: {
      bg: '#020617',           // slate-950
      card: '#0f172a',         // slate-900
      cardElevated: '#1e293b', // slate-800
      border: 'rgba(30, 41, 59, 0.9)',
      borderHover: 'rgba(71, 85, 105, 0.8)',
      textPrimary: '#f8fafc',  // slate-50
      textSecondary: '#cbd5e1',// slate-300
      textMuted: '#94a3b8',    // slate-400
    },
  },

  radius: {
    sm: 'rounded-lg',    // 8px
    md: 'rounded-xl',    // 12px
    lg: 'rounded-2xl',   // 16px
    xl: 'rounded-3xl',   // 24px
    full: 'rounded-full',
  },

  shadows: {
    card: 'shadow-sm shadow-slate-900/5 dark:shadow-black/30',
    elevated: 'shadow-xl shadow-slate-900/10 dark:shadow-black/45',
    primaryGlow: 'shadow-lg shadow-blue-700/20',
    accentGlow: 'shadow-lg shadow-amber-500/20',
  },
};

/**
 * Các class Tailwind tái sử dụng chuẩn hóa UI (Light + Dark mode)
 */
export const UI_CLASSES = {
  // Container bám sát viewport
  container: 'container mx-auto px-4 sm:px-6 lg:px-8 max-w-7xl',

  // Cards
  card: 'bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-sm transition-all duration-200 dark:bg-slate-900 dark:border-slate-800',
  cardHover: 'hover:border-blue-200 hover:shadow-md dark:hover:border-blue-500/30 dark:hover:bg-slate-900/95',
  cardGlowBlue: 'border-blue-200 hover:border-blue-300 bg-gradient-to-br from-blue-50/60 via-white to-white dark:border-blue-500/25 dark:hover:border-blue-500/45 dark:from-blue-500/10 dark:via-slate-900 dark:to-slate-900',
  cardGlowRose: 'border-blue-200 hover:border-blue-300 bg-gradient-to-br from-blue-50/60 via-white to-white dark:border-blue-500/25 dark:hover:border-blue-500/45 dark:from-blue-500/10 dark:via-slate-900 dark:to-slate-900',
  cardGlowAmber: 'border-amber-200 hover:border-amber-300 bg-gradient-to-br from-amber-50/60 via-white to-white dark:border-amber-500/25 dark:hover:border-amber-500/45 dark:from-amber-500/10 dark:via-slate-900 dark:to-slate-900',

  // Buttons
  btnPrimary: 'inline-flex items-center justify-center gap-2 font-bold px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm shadow-sm shadow-blue-700/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed dark:bg-blue-600 dark:hover:bg-blue-500',
  btnAccent: 'inline-flex items-center justify-center gap-2 font-bold px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm shadow-sm shadow-amber-500/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-500/20 transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed',
  btnSecondary: 'inline-flex items-center justify-center gap-2 font-semibold px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-sm border border-slate-200 transition active:scale-[0.98] dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700',
  btnGhost: 'inline-flex items-center justify-center gap-2 font-semibold px-3 py-2 rounded-xl text-slate-600 hover:text-blue-700 hover:bg-blue-50 text-sm transition dark:text-slate-300 dark:hover:text-blue-300 dark:hover:bg-slate-800',
  btnDanger: 'inline-flex items-center justify-center gap-2 font-bold px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-sm border border-red-200 transition active:scale-[0.98] dark:bg-red-500/15 dark:hover:bg-red-500/25 dark:text-red-400 dark:border-red-500/30',

  // Badges / Tags
  badgeBlue: 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  badgeRose: 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30',
  badgeAmber: 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  badgeEmerald: 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30',
  badgeSky: 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-400 dark:border-sky-500/30',
  badgeSlate: 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',

  // Input & Forms
  input: 'w-full rounded-xl bg-white border border-slate-300 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition dark:bg-slate-900 dark:border-slate-700 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-blue-500',

  // Section Headers
  sectionTitle: 'text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight',
  sectionSubtitle: 'text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-1 max-w-2xl',
};
