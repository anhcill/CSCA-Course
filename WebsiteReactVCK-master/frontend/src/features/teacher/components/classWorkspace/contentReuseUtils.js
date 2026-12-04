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

export const buildReusePayload = ({
  sourceClassId,
  mode,
  conflictPolicy,
  syncChapters,
  quizStatusMode,
  quizDateMode,
  rowMappings,
}) => {
  const mappings = [];
  for (const row of rowMappings) {
    if (!row.sources || row.sources.length === 0) continue;
    const sources = row.sources
      .map((s) => {
        const cleanedResources = {};
        let anyEnabled = false;
        for (const meta of RESOURCE_META) {
          const cfg = s.resources?.[meta.key];
          if (cfg?.enabled) {
            anyEnabled = true;
            cleanedResources[meta.key] = {
              enabled: true,
              itemIds: Array.isArray(cfg.itemIds) ? cfg.itemIds : null,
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

  return {
    sourceClassId: Number(sourceClassId),
    operationKey: `reuse-${sourceClassId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mode,
    conflictPolicy,
    syncChapters: Boolean(syncChapters),
    quizOptions: {
      statusMode: quizStatusMode,
      dateMode: quizDateMode,
    },
    assignmentOptions: {
      dateMode: quizDateMode,
    },
    mappings,
  };
};

export const LAST_SOURCE_CLASS_STORAGE_KEY = "csca_last_reuse_source_class_id";
