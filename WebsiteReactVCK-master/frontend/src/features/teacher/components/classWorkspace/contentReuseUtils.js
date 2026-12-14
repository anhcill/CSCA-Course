export const RESOURCE_META = [
  {
    key: "quizzes",
    label: "Quiz / BTVN",
    shortLabel: "Quiz",
    activeClass: "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/60 dark:text-violet-200",
    dotClass: "bg-violet-500",
    defaultEnabled: true,
  },
  {
    key: "files",
    label: "Slide / Tài liệu",
    shortLabel: "Slide",
    activeClass: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200",
    dotClass: "bg-sky-500",
    defaultEnabled: true,
  },
  {
    key: "vocabularies",
    label: "Từ vựng",
    shortLabel: "Từ vựng",
    activeClass: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200",
    dotClass: "bg-emerald-500",
    defaultEnabled: true,
  },
  {
    key: "formulas",
    label: "Công thức",
    shortLabel: "Công thức",
    activeClass: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200",
    dotClass: "bg-amber-500",
    defaultEnabled: true,
  },
  {
    key: "assignments",
    label: "Bài tập tự luận",
    shortLabel: "Bài tập",
    activeClass: "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200",
    dotClass: "bg-indigo-500",
    defaultEnabled: true,
  },
  {
    key: "theory",
    label: "Lý thuyết buổi",
    shortLabel: "Lý thuyết",
    activeClass: "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200",
    dotClass: "bg-teal-500",
    defaultEnabled: true,
  },
  {
    key: "videos",
    label: "Video đính kèm",
    shortLabel: "Video",
    activeClass: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200",
    dotClass: "bg-rose-500",
    defaultEnabled: false,
  },
];

export const RESOURCE_PRESETS = [
  {
    id: "all_core",
    label: "Đầy đủ (trừ Video)",
    flags: { quizzes: true, files: true, vocabularies: true, formulas: true, assignments: true, theory: true, videos: false },
  },
  {
    id: "quiz_slide",
    label: "Chỉ Quiz + Slide",
    flags: { quizzes: true, files: true, vocabularies: false, formulas: false, assignments: false, theory: false, videos: false },
  },
  {
    id: "quiz_only",
    label: "Chỉ Quiz / Bài tập",
    flags: { quizzes: true, files: false, vocabularies: false, formulas: false, assignments: true, theory: false, videos: false },
  },
  {
    id: "vocab_formula",
    label: "Chỉ Từ vựng + Công thức",
    flags: { quizzes: false, files: false, vocabularies: true, formulas: true, assignments: false, theory: false, videos: false },
  },
  {
    id: "none",
    label: "Bỏ chọn hết",
    flags: { quizzes: false, files: false, vocabularies: false, formulas: false, assignments: false, theory: false, videos: false },
  },
];

export const createDefaultQuizConfig = ({ singleSession = false } = {}) => ({
  statusMode: singleSession ? "published" : "draft", // draft | published | keep
  dateMode: singleSession ? "custom" : "relative_to_session", // custom | relative_to_session | shift_by_session | clear | keep
  openAnchor: "session_end", // now | session_start | session_end
  dueAfterDays: 5,
  dueTimeVn: "23:59",
  availableFrom: "",
  availableUntil: "",
  dueDate: "",
  separateDueDate: false,
  attemptLimit: "", // "" = keep source, or "1".."5"
  attemptScorePolicy: "", // "" = keep source, or best | latest | first
  durationMinutes: "", // "" = keep source
  passingScore: "", // "" = keep source
  reviewPolicy: "", // "" = keep source, or after_submit | after_close | never
  activityScope: "", // "" = keep source, or homework | session
  shuffleQuestions: "", // "" = keep source, or "true" | "false"
  notifyStudents: true,
  notifyTeachers: true,
});

export const toLocalDateTimeInputValue = (value) => {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const localInputToIso = (value) => {
  if (!value || !String(value).trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export const createDefaultResourceFlags = () => Object.fromEntries(
  RESOURCE_META.map((m) => [m.key, m.defaultEnabled]),
);

export const createSourceResourceState = (defaultFlags) => {
  const out = {};
  for (const meta of RESOURCE_META) {
    out[meta.key] = {
      enabled: Boolean(defaultFlags?.[meta.key]),
      itemIds: null, // null = all items
      topics: null,  // vocabularies only: null = all topics
    };
  }
  return out;
};

export const formatShortDate = (value) => {
  if (!value) return "Chưa có lịch";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Chưa có lịch";
  return d.toLocaleString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const formatFileSize = (bytes) => {
  const b = Number(bytes || 0);
  if (!b) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
};

export const getSelectedCountForResource = (sourceSession, resourceKey, cfg) => {
  if (!sourceSession || !cfg?.enabled) return 0;
  const items = sourceSession.items || {};
  if (resourceKey === "theory") {
    return items.theory ? 1 : 0;
  }
  if (resourceKey === "vocabularies") {
    const all = items.vocabularies?.items || [];
    if (Array.isArray(cfg.itemIds)) return cfg.itemIds.length;
    if (Array.isArray(cfg.topics) && cfg.topics.length > 0) {
      const topicSet = new Set(cfg.topics.map((t) => String(t || "").trim().toLowerCase()));
      return all.filter((v) => topicSet.has(String(v.topic || "Chung").trim().toLowerCase())).length;
    }
    return all.length;
  }
  const list = items[resourceKey] || [];
  if (Array.isArray(cfg.itemIds)) return cfg.itemIds.length;
  return list.length;
};

export const getTotalAvailableForResource = (sourceSession, resourceKey) => {
  if (!sourceSession) return 0;
  return Number(sourceSession.counts?.[resourceKey] || 0);
};

const serializeQuizOverrides = (overrides = {}) => {
  const out = {};
  for (const [qid, raw] of Object.entries(overrides || {})) {
    if (!raw || typeof raw !== "object") continue;
    const entry = {};
    if (raw.title && String(raw.title).trim()) entry.title = String(raw.title).trim();
    if (raw.status) entry.status = raw.status;
    if (raw.attemptLimit !== "" && raw.attemptLimit !== undefined && raw.attemptLimit !== null) {
      entry.attemptLimit = Number(raw.attemptLimit);
    }
    if (raw.durationMinutes !== "" && raw.durationMinutes !== undefined && raw.durationMinutes !== null) {
      entry.durationMinutes = Number(raw.durationMinutes);
    }
    if (raw.passingScore !== "" && raw.passingScore !== undefined && raw.passingScore !== null) {
      entry.passingScore = Number(raw.passingScore);
    }
    if (raw.availableFrom) entry.availableFrom = localInputToIso(raw.availableFrom);
    if (raw.availableUntil) {
      entry.availableUntil = localInputToIso(raw.availableUntil);
      if (!raw.dueDate) entry.dueDate = entry.availableUntil;
    }
    if (raw.dueDate) entry.dueDate = localInputToIso(raw.dueDate);
    if (Object.keys(entry).length > 0) out[String(qid)] = entry;
  }
  return out;
};

// Keep the original selection key in the picker. Only the copy request uses the draft ID.
export function applyQuizRevisions(blueprint, revisions) {
  if (!blueprint || !revisions.size) return blueprint;
  const sourceSessions = blueprint.sourceSessions.map(session => {
    const quizzes = session.items?.quizzes || [];
    const byId = new Map(quizzes.map(q => [q.id, q]));
    const hidden = new Set();
    const visible = quizzes.map(q => {
      const revisionId = revisions.get(q.id);
      if (!revisionId) return q;
      const draft = byId.get(revisionId);
      hidden.add(revisionId);
      return {
        ...q, ...draft, id: q.id, title: q.title, status: q.status, revisionId,
      };
    }).filter(q => !hidden.has(q.id));
    if (!hidden.size) return session;
    return {
      ...session, items: { ...session.items, quizzes: visible },
      counts: { ...session.counts, quizzes: visible.length },
    };
  });
  return { ...blueprint, sourceSessions };
}

export const buildReusePayload = ({
  sourceSessions = [],
  sourceClassId,
  mode,
  conflictPolicy,
  syncChapters,
  quizConfig,
  quizOverrides = {},
  rowMappings,
}) => {
  const mappings = [];
  const sessions = new Map(sourceSessions.map(session => [Number(session.id), session]));
  const overrides = { ...quizOverrides };
  for (const row of rowMappings) {
    if (!row.sources || row.sources.length === 0) continue;
    const sources = row.sources
      .map((s) => {
        const cleanedResources = {};
        let anyEnabled = false;
        for (const meta of RESOURCE_META) {
          const cfg = s.resources?.[meta.key];
          if (cfg?.enabled) {
            let itemIds = Array.isArray(cfg.itemIds) ? cfg.itemIds : null;
            if (meta.key === "quizzes") {
              const quizzes = sessions.get(Number(s.sourceSessionId))?.items?.quizzes || [];
              if (quizzes.some(q => q.revisionId)) {
                const selected = itemIds && new Set(itemIds.map(Number));
                itemIds = quizzes.filter(q => !selected || selected.has(q.id)).map(q => {
                  if (!q.revisionId) return q.id;
                  const original = quizOverrides[q.id] || {};
                  const mode = original.status || quizConfig?.statusMode;
                  overrides[q.revisionId] = {
                    ...original,
                    title: original.title?.trim() || q.title,
                    ...(mode === "keep" && q.status === "PUBLISHED" ? { status: "published" } : {}),
                  };
                  delete overrides[q.id];
                  return q.revisionId;
                });
                if (!itemIds.length) {
                  cleanedResources[meta.key] = { enabled: false };
                  continue;
                }
              }
            }
            anyEnabled = true;
            cleanedResources[meta.key] = {
              enabled: true,
              itemIds,
              ...(meta.key === "vocabularies" && Array.isArray(cfg.topics) && cfg.topics.length > 0
                ? { topics: cfg.topics }
                : {}),
            };
          } else {
            cleanedResources[meta.key] = { enabled: false };
          }
        }
        return (anyEnabled || syncChapters)
          ? { sourceSessionId: Number(s.sourceSessionId), resources: cleanedResources }
          : null;
      })
      .filter(Boolean);

    if (sources.length > 0) {
      mappings.push({
        targetSessionId: Number(row.targetSessionId),
        sources,
      });
    }
  }

  const q = quizConfig || createDefaultQuizConfig();
  const customAvailableFrom = q.dateMode === "custom" ? localInputToIso(q.availableFrom) : null;
  const customAvailableUntil = q.dateMode === "custom" ? localInputToIso(q.availableUntil) : null;
  const customDueDate = q.dateMode === "custom"
    ? (q.separateDueDate ? localInputToIso(q.dueDate) : customAvailableUntil)
    : null;

  return {
    sourceClassId: Number(sourceClassId),
    operationKey: `reuse-${sourceClassId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mode,
    conflictPolicy,
    syncChapters: Boolean(syncChapters),
    quizOptions: {
      statusMode: q.statusMode || "draft",
      dateMode: q.dateMode || "clear",
      openAnchor: q.openAnchor || "session_end",
      dueAfterDays: Number(q.dueAfterDays) > 0 ? Number(q.dueAfterDays) : 5,
      dueTimeVn: q.dueTimeVn || "23:59",
      availableFrom: customAvailableFrom,
      availableUntil: customAvailableUntil,
      dueDate: customDueDate,
      attemptLimit: q.attemptLimit ? Number(q.attemptLimit) : null,
      attemptScorePolicy: q.attemptScorePolicy || null,
      durationMinutes: q.durationMinutes ? Number(q.durationMinutes) : null,
      passingScore: q.passingScore !== "" && q.passingScore !== null && q.passingScore !== undefined ? Number(q.passingScore) : null,
      reviewPolicy: q.reviewPolicy || null,
      activityScope: q.activityScope || null,
      shuffleQuestions: q.shuffleQuestions === "true" ? true : (q.shuffleQuestions === "false" ? false : null),
      notifyStudents: q.notifyStudents !== false,
      notifyTeachers: q.notifyTeachers !== false,
      quizOverrides: serializeQuizOverrides(overrides),
    },
    assignmentOptions: {
      dateMode: q.dateMode || "clear",
      dueDate: customDueDate || customAvailableUntil,
      dueAfterDays: Number(q.dueAfterDays) > 0 ? Number(q.dueAfterDays) : 5,
      dueTimeVn: q.dueTimeVn || "23:59",
    },
    mappings,
  };
};

export const LAST_SOURCE_CLASS_STORAGE_KEY = "csca_last_reuse_source_class_id";
