import { Atom, BookOpen, Calculator, FlaskConical, Languages, MessageSquare } from "lucide-react";

const SUBJECT_THEMES = {
  math: {
    label: "Toán học",
    shortLabel: "Toán",
    order: 1,
    Icon: Calculator,
    accentBorder: "border-l-blue-500 dark:border-l-blue-400",
    headerBg: "bg-blue-50/70 dark:bg-blue-950/25",
    iconBox: "bg-blue-600 text-white dark:bg-blue-500",
    pill: "bg-blue-100/80 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-sky-300 dark:border-blue-800/70",
    tabActive: "border-blue-500 bg-blue-600 text-white shadow-sm shadow-blue-600/20 dark:border-blue-400 dark:bg-blue-600 dark:text-white",
    classTabActive: "border-blue-500 bg-blue-50 text-blue-800 ring-1 ring-blue-500/20 dark:border-sky-400 dark:bg-blue-950/70 dark:text-sky-200 dark:ring-sky-400/25",
    classPill: "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/50 dark:text-sky-300 dark:border-blue-800/60",
    dot: "bg-blue-500",
  },
  physics: {
    label: "Vật lý",
    shortLabel: "Vật lý",
    order: 2,
    Icon: Atom,
    accentBorder: "border-l-cyan-500 dark:border-l-cyan-400",
    headerBg: "bg-cyan-50/70 dark:bg-cyan-950/25",
    iconBox: "bg-cyan-600 text-white dark:bg-cyan-500",
    pill: "bg-cyan-100/80 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/70",
    tabActive: "border-cyan-500 bg-cyan-600 text-white shadow-sm shadow-cyan-600/20 dark:border-cyan-400 dark:bg-cyan-600 dark:text-white",
    classTabActive: "border-cyan-500 bg-cyan-50 text-cyan-900 ring-1 ring-cyan-500/20 dark:border-cyan-400 dark:bg-cyan-950/70 dark:text-cyan-200 dark:ring-cyan-400/25",
    classPill: "bg-cyan-50 text-cyan-700 border-cyan-200/80 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800/60",
    dot: "bg-cyan-500",
  },
  chemistry: {
    label: "Hóa học",
    shortLabel: "Hóa học",
    order: 3,
    Icon: FlaskConical,
    accentBorder: "border-l-emerald-500 dark:border-l-emerald-400",
    headerBg: "bg-emerald-50/70 dark:bg-emerald-950/25",
    iconBox: "bg-emerald-600 text-white dark:bg-emerald-500",
    pill: "bg-emerald-100/80 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70",
    tabActive: "border-emerald-500 bg-emerald-600 text-white shadow-sm shadow-emerald-600/20 dark:border-emerald-400 dark:bg-emerald-600 dark:text-white",
    classTabActive: "border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500/20 dark:border-emerald-400 dark:bg-emerald-950/70 dark:text-emerald-200 dark:ring-emerald-400/25",
    classPill: "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
    dot: "bg-emerald-500",
  },
  chinese_social: {
    label: "Tiếng Trung Xã hội",
    shortLabel: "TT Xã hội",
    order: 4,
    Icon: Languages,
    accentBorder: "border-l-amber-500 dark:border-l-amber-400",
    headerBg: "bg-amber-50/70 dark:bg-amber-950/20",
    iconBox: "bg-amber-600 text-white dark:bg-amber-500",
    pill: "bg-amber-100/80 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70",
    tabActive: "border-amber-500 bg-amber-600 text-white shadow-sm shadow-amber-600/20 dark:border-amber-400 dark:bg-amber-600 dark:text-white",
    classTabActive: "border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-500/20 dark:border-amber-400 dark:bg-amber-950/70 dark:text-amber-200 dark:ring-amber-400/25",
    classPill: "bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
    dot: "bg-amber-500",
  },
  chinese_science: {
    label: "Tiếng Trung Tự nhiên",
    shortLabel: "TT Tự nhiên",
    order: 5,
    Icon: Languages,
    accentBorder: "border-l-rose-500 dark:border-l-rose-400",
    headerBg: "bg-rose-50/70 dark:bg-rose-950/20",
    iconBox: "bg-rose-600 text-white dark:bg-rose-500",
    pill: "bg-rose-100/80 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70",
    tabActive: "border-rose-500 bg-rose-600 text-white shadow-sm shadow-rose-600/20 dark:border-rose-400 dark:bg-rose-600 dark:text-white",
    classTabActive: "border-rose-500 bg-rose-50 text-rose-900 ring-1 ring-rose-500/20 dark:border-rose-400 dark:bg-rose-950/70 dark:text-rose-200 dark:ring-rose-400/25",
    classPill: "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60",
    dot: "bg-rose-500",
  },
  chinese_general: {
    label: "Tiếng Trung",
    shortLabel: "Tiếng Trung",
    order: 6,
    Icon: Languages,
    accentBorder: "border-l-violet-500 dark:border-l-violet-400",
    headerBg: "bg-violet-50/70 dark:bg-violet-950/25",
    iconBox: "bg-violet-600 text-white dark:bg-violet-500",
    pill: "bg-violet-100/80 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/70",
    tabActive: "border-violet-500 bg-violet-600 text-white shadow-sm shadow-violet-600/20 dark:border-violet-400 dark:bg-violet-600 dark:text-white",
    classTabActive: "border-violet-500 bg-violet-50 text-violet-900 ring-1 ring-violet-500/20 dark:border-violet-400 dark:bg-violet-950/70 dark:text-violet-200 dark:ring-violet-400/25",
    classPill: "bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/60",
    dot: "bg-violet-500",
  },
  interview: {
    label: "Phỏng vấn",
    shortLabel: "Phỏng vấn",
    order: 7,
    Icon: MessageSquare,
    accentBorder: "border-l-teal-500 dark:border-l-teal-400",
    headerBg: "bg-teal-50/70 dark:bg-teal-950/25",
    iconBox: "bg-teal-600 text-white dark:bg-teal-500",
    pill: "bg-teal-100/80 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/70",
    tabActive: "border-teal-500 bg-teal-600 text-white shadow-sm shadow-teal-600/20 dark:border-teal-400 dark:bg-teal-600 dark:text-white",
    classTabActive: "border-teal-500 bg-teal-50 text-teal-900 ring-1 ring-teal-500/20 dark:border-teal-400 dark:bg-teal-950/70 dark:text-teal-200 dark:ring-teal-400/25",
    classPill: "bg-teal-50 text-teal-700 border-teal-200/80 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/60",
    dot: "bg-teal-500",
  },
};

const DEFAULT_THEME = {
  label: "Môn học khác",
  shortLabel: "Khác",
  order: 99,
  Icon: BookOpen,
  accentBorder: "border-l-slate-400 dark:border-l-slate-500",
  headerBg: "bg-slate-50/80 dark:bg-slate-800/40",
  iconBox: "bg-slate-700 text-white dark:bg-slate-600",
  pill: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  tabActive: "border-slate-700 bg-slate-800 text-white shadow-sm dark:border-slate-500 dark:bg-slate-700 dark:text-white",
  classTabActive: "border-slate-500 bg-slate-100 text-slate-900 ring-1 ring-slate-400/25 dark:border-slate-400 dark:bg-slate-800 dark:text-white dark:ring-slate-400/25",
  classPill: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  dot: "bg-slate-400",
};

const normalize = (value = "") => String(value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/gi, "d")
  .toLowerCase()
  .replace(/\s+/g, " ")
  .trim();

const CLIENT_SUBJECT_RULES = [
  ["chinese_social", /tieng\s*trung\s*(xa\s*hoi|nhan\s*van)|\bttxh\b|xa\s*hoi/],
  ["chinese_science", /tieng\s*trung\s*tu\s*nhien|\btttn\b|tu\s*nhien/],
  ["math", /\btoan\b|\bmath(?:ematics)?\b|\bdai\s*so\b|\bgiai\s*tich\b/],
  ["physics", /\bvat\s*l[yi]\b|\bphysics\b|^ly\b/],
  ["chemistry", /^hoa\b|\bhoa\s*hoc\b|\bmon\s*hoa\b|\bhoa\b.*\b(csca|lop|thang)\b|\bchemistry\b/],
  ["chinese_general", /tieng\s*trung|\bhskk?\b|\bchinese\b/],
  ["interview", /phong\s*van|\binterview\b/],
];

export const resolveSessionSubject = (item) => {
  if (item?.subject_key) {
    const baseTheme = SUBJECT_THEMES[item.subject_key] || DEFAULT_THEME;
    return {
      key: item.subject_key,
      label: item.subject_label || baseTheme.label,
      shortLabel: item.subject_short_label || baseTheme.shortLabel,
      order: Number(item.subject_order ?? baseTheme.order),
      theme: baseTheme,
    };
  }

  const text = normalize(item?.live_class_title || item?.title || item?.course_title || "");
  const matched = CLIENT_SUBJECT_RULES.find(([, pattern]) => pattern.test(text));
  if (matched) {
    const key = matched[0];
    const theme = SUBJECT_THEMES[key] || DEFAULT_THEME;
    return { key, label: theme.label, shortLabel: theme.shortLabel, order: theme.order, theme };
  }

  return {
    key: "other",
    label: item?.course_title || DEFAULT_THEME.label,
    shortLabel: item?.course_title || DEFAULT_THEME.shortLabel,
    order: 99,
    theme: DEFAULT_THEME,
  };
};

export const groupSessionsBySubject = (sessions = []) => {
  const groupsMap = new Map();

  for (const session of sessions) {
    const subject = resolveSessionSubject(session);
    if (!groupsMap.has(subject.key)) {
      groupsMap.set(subject.key, {
        ...subject,
        sessions: [],
        classesMap: new Map(),
      });
    }
    const group = groupsMap.get(subject.key);
    group.sessions.push(session);

    const classKey = String(session.live_class_id);
    if (!group.classesMap.has(classKey)) {
      group.classesMap.set(classKey, {
        id: session.live_class_id,
        title: session.live_class_title,
        courseTitle: session.course_title,
        teacherName: session.teacher_name,
        sessions: [],
      });
    }
    group.classesMap.get(classKey).sessions.push(session);
  }

  return Array.from(groupsMap.values())
    .map((group) => {
      const classes = Array.from(group.classesMap.values())
        .map((cls) => {
          const activeClassSessions = cls.sessions.filter((s) => s.status !== "cancelled");
          const latestSessionMs = activeClassSessions.reduce((latest, s) => {
            const ms = new Date(s?.start_time || s?.startTime || 0).getTime();
            return Number.isFinite(ms) ? Math.max(latest, ms) : latest;
          }, 0);
          return {
            ...cls,
            latestSessionMs,
            total: cls.sessions.length,
            withMeet: cls.sessions.filter((s) => s.meeting_provider === "Google Meet").length,
            customLink: activeClassSessions.filter((s) => s.meeting_url && s.meeting_provider !== "Jitsi").length,
            missingLink: activeClassSessions.filter((s) => !s.meeting_url).length,
          };
        })
        .sort((a, b) => {
          if (b.latestSessionMs !== a.latestSessionMs) return b.latestSessionMs - a.latestSessionMs;
          const idDiff = Number(b.id) - Number(a.id);
          if (Number.isFinite(idDiff) && idDiff !== 0) return idDiff;
          return String(a.title || "").localeCompare(String(b.title || ""), "vi", { numeric: true });
        });
      const activeSessions = group.sessions.filter((s) => s.status !== "cancelled");
      return {
        key: group.key,
        label: group.label,
        shortLabel: group.shortLabel,
        order: group.order,
        theme: group.theme,
        sessions: group.sessions,
        classes,
        stats: {
          total: group.sessions.length,
          live: group.sessions.filter((s) => s.status === "live").length,
          missingLink: activeSessions.filter((s) => !s.meeting_url).length,
          customLink: activeSessions.filter((s) => s.meeting_url && s.meeting_provider !== "Jitsi").length,
          jitsiLink: activeSessions.filter((s) => s.meeting_provider === "Jitsi").length,
          rescheduled: group.sessions.filter((s) => s.status === "rescheduled" || Boolean(s.change_reason)).length,
        },
      };
    })
    .sort((a, b) => (a.order - b.order) || a.label.localeCompare(b.label, "vi"));
};

export const normalizeMeetingUrlInput = (rawValue = "") => {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) return "";
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(trimmed) && !/^[a-z]+:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
};

export const detectMeetingProviderClient = (url = "") => {
  const normalized = normalizeMeetingUrlInput(url);
  if (!normalized) return null;
  try {
    const hostname = new URL(normalized).hostname.toLowerCase();
    if (hostname === "meet.google.com") return "Google Meet";
    if (hostname === "calendar.app.google" || hostname === "calendar.google.com") return "Google Calendar";
    if (hostname === "zoom.us" || hostname.endsWith(".zoom.us")) return "Zoom";
    if (hostname === "teams.microsoft.com" || hostname === "teams.live.com") return "Microsoft Teams";
    if (hostname === "meeting.tencent.com" || hostname === "voovmeeting.com" || hostname.endsWith(".voovmeeting.com")) return "VooV Meeting";
    if (hostname.endsWith(".webex.com")) return "Webex";
    if (hostname.endsWith(".classin.com") || hostname.endsWith(".eeo.cn")) return "ClassIn";
    if (hostname === "meet.jit.si" || hostname.includes("jitsi")) return "Jitsi";
  } catch {
    return null;
  }
  return null;
};

export const formatCompactMeetingUrl = (url = "") => {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const shortPath = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
    const text = `${parsed.hostname}${shortPath}`;
    return text.length > 36 ? `${text.slice(0, 33)}…` : text;
  } catch {
    return url.length > 36 ? `${url.slice(0, 33)}…` : url;
  }
};

export const getVietnamDateKey = (instant) => {
  if (!instant) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(instant));
};

export const getRelativeDayBadge = (startInstant, now = new Date()) => {
  if (!startInstant) return null;
  const sessionKey = getVietnamDateKey(startInstant);
  const todayKey = getVietnamDateKey(now);
  const tomorrowKey = getVietnamDateKey(new Date(now.getTime() + 86400000));
  if (sessionKey === todayKey) return "Hôm nay";
  if (sessionKey === tomorrowKey) return "Ngày mai";
  return null;
};
