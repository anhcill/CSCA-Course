const SUBJECT_RULES = [
  {
    key: "chinese_social",
    label: "Tiếng Trung Xã hội",
    shortLabel: "TT Xã hội",
    order: 4,
    pattern: /tieng\s*trung\s*(xa\s*hoi|nhan\s*van)|\bttxh\b|xa\s*hoi/,
  },
  {
    key: "chinese_science",
    label: "Tiếng Trung Tự nhiên",
    shortLabel: "TT Tự nhiên",
    order: 5,
    pattern: /tieng\s*trung\s*tu\s*nhien|\btttn\b|tu\s*nhien/,
  },
  {
    key: "math",
    label: "Toán học",
    shortLabel: "Toán",
    order: 1,
    pattern: /\btoan\b|\bmath(?:ematics)?\b|\bdai\s*so\b|\bgiai\s*tich\b/,
  },
  {
    key: "physics",
    label: "Vật lý",
    shortLabel: "Vật lý",
    order: 2,
    pattern: /\bvat\s*l[yi]\b|\bphysics\b/,
  },
  {
    key: "chemistry",
    label: "Hóa học",
    shortLabel: "Hóa học",
    order: 3,
    pattern: /\bhoa\s*hoc\b|\bmon\s*hoa\b|\bhoa\b.*\b(csca|lop|thang)\b|\bchemistry\b/,
  },
  {
    key: "chinese_general",
    label: "Tiếng Trung",
    shortLabel: "Tiếng Trung",
    order: 6,
    pattern: /tieng\s*trung|\bhskk?\b|\bchinese\b/,
  },
  {
    key: "interview",
    label: "Phỏng vấn",
    shortLabel: "Phỏng vấn",
    order: 7,
    pattern: /phong\s*van|\binterview\b/,
  },
];

export const normalizeSubjectText = (value = "") => String(value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/gi, "d")
  .toLowerCase()
  .replace(/\s+/g, " ")
  .trim();

const matchSubjectRule = (rawText) => {
  const normalized = normalizeSubjectText(rawText);
  if (!normalized) return null;
  return SUBJECT_RULES.find((rule) => rule.pattern.test(normalized)) || null;
};

/**
 * Classifies a live class/session into a clear CSCA subject bucket.
 * Class title is inspected first because multiple subjects often share one cohort course.
 */
export const resolveSubjectMeta = ({
  liveClassTitle = "",
  courseTitle = "",
  courseCategory = "",
  courseId = null,
} = {}) => {
  const matched =
    matchSubjectRule(liveClassTitle) ||
    matchSubjectRule(courseTitle) ||
    matchSubjectRule(courseCategory);

  if (matched) {
    return {
      key: matched.key,
      label: matched.label,
      shortLabel: matched.shortLabel,
      order: matched.order,
    };
  }

  const fallbackLabel = String(courseTitle || courseCategory || "").trim() || "Môn học khác";
  return {
    key: courseId ? `course_${courseId}` : `other_${normalizeSubjectText(fallbackLabel) || "misc"}`,
    label: fallbackLabel,
    shortLabel: fallbackLabel,
    order: 99,
  };
};
