import crypto from "crypto";
import { recordAuditEvent } from "./audit.service.js";
import { broadcastToClass, createNotification } from "./notification.service.js";
import {
  notifyAssignmentPublished,
  notifyHomeworkQuizPublished,
} from "./assignmentDeadlineNotification.service.js";
import {
  getEffectiveFrontendUrl,
  isDeliverableEmail,
  isRealDeliverySuccess,
  runWithConcurrency,
  sendHomeworkAssignedEmail,
  sendNotificationEmail,
} from "./brevoEmail.service.js";

export const RESOURCE_TYPES = Object.freeze([
  "quizzes",
  "assignments",
  "vocabularies",
  "formulas",
  "files",
  "theory",
  "videos",
]);

export const CONFLICT_POLICIES = Object.freeze([
  "append_skip_duplicates",
  "append_all",
  "replace_selected_types",
]);

export const QUIZ_STATUS_MODES = Object.freeze(["draft", "published", "keep"]);
export const DATE_MODES = Object.freeze(["clear", "shift_by_session", "relative_to_session", "custom", "keep"]);
export const OPEN_ANCHORS = Object.freeze(["now", "session_start", "session_end"]);
export const REVIEW_POLICIES = Object.freeze(["after_submit", "after_close", "never"]);
export const SCORE_POLICIES = Object.freeze(["best", "latest", "first"]);
export const ACTIVITY_SCOPES = Object.freeze(["homework", "session"]);

export class ContentReuseError extends Error {
  constructor(status, errorCode, message, details = null) {
    super(message);
    this.name = "ContentReuseError";
    this.status = status;
    this.errorCode = errorCode;
    this.details = details;
  }
}

const STOP_WORDS = new Set([
  "va", "cua", "cac", "voi", "cho", "tu", "den", "tai", "la",
  "mot", "nhung", "no", "ve", "trong", "phan", "bai", "co", "ban",
]);

const CONTINUATION_RE = /(\(\s*tiep(?:\s*theo)?\s*\)|\btiep\s*theo\b|\bphan\s*2\b)/gi;

export const normalizeVietnameseText = (raw = "") => String(raw || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d")
  .replace(/Đ/g, "d")
  .toLowerCase();

export const parseNormalizedSessionTitle = (raw = "") => {
  const ascii = normalizeVietnameseText(raw);
  const isContinuation = CONTINUATION_RE.test(ascii);
  const cleaned = ascii
    .replace(/\b(?:chuong|buoi|ch|lesson|session)\s*\.?\s*(?:[ivxlcdm]+|\d+)\s*[:.\-–—]?\s*/gi, " ")
    .replace(CONTINUATION_RE, " ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const allTokens = cleaned.split(" ").filter((t) => t.length >= 2);
  const meaningfulTokens = allTokens.filter((t) => !STOP_WORDS.has(t));
  const tokens = meaningfulTokens.length > 0 ? meaningfulTokens : allTokens;

  return {
    cleaned,
    tokens,
    tokenSet: new Set(tokens),
    isContinuation,
  };
};

export const computeTitleMatchScore = (sourceTitle, targetTitle) => {
  const src = parseNormalizedSessionTitle(sourceTitle);
  const tgt = parseNormalizedSessionTitle(targetTitle);
  if (!src.cleaned || !tgt.cleaned) return 0;
  if (src.cleaned === tgt.cleaned) return 1.0;

  // Bigram overlap boosts exact Vietnamese 2-syllable mathematical concepts ("ham so", "dao ham", "gioi han", "thong ke")
  const buildBigrams = (arr) => {
    const out = new Set();
    for (let i = 0; i < arr.length - 1; i += 1) {
      out.add(`${arr[i]} ${arr[i + 1]}`);
    }
    return out;
  };

  let tokenOverlap = 0;
  for (const tok of src.tokenSet) {
    if (tgt.tokenSet.has(tok)) tokenOverlap += 1;
  }
  if (tokenOverlap === 0) return 0;

  const unionSize = new Set([...src.tokenSet, ...tgt.tokenSet]).size;
  const jaccard = unionSize > 0 ? tokenOverlap / unionSize : 0;
  const srcContainment = src.tokenSet.size > 0 ? tokenOverlap / src.tokenSet.size : 0;
  const tgtContainment = tgt.tokenSet.size > 0 ? tokenOverlap / tgt.tokenSet.size : 0;
  const maxContainment = Math.max(srcContainment, tgtContainment);

  const srcBigrams = buildBigrams(src.tokens);
  const tgtBigrams = buildBigrams(tgt.tokens);
  let bigramOverlap = 0;
  for (const bg of srcBigrams) {
    if (tgtBigrams.has(bg)) bigramOverlap += 1;
  }
  const bigramRatio = Math.min(srcBigrams.size, tgtBigrams.size) > 0
    ? bigramOverlap / Math.min(srcBigrams.size, tgtBigrams.size)
    : 0;

  // Blend Jaccard (precision+recall), containment (handles "Thống kê" inside "Thống kê; Cấu trúc đề..."), and bigram match
  let score = (jaccard * 0.45) + (maxContainment * 0.35) + (bigramRatio * 0.20);

  // Guard against overly short coincidental single-word overlaps (e.g. only "duong" matching between "Đường thẳng" and "Đường conic")
  if (tokenOverlap === 1 && Math.min(src.tokenSet.size, tgt.tokenSet.size) >= 2 && bigramOverlap === 0) {
    score *= 0.45;
  }

  // Slight penalty when source has extra qualifying topic that target does not ("Ứng dụng của đạo hàm" vs "Đạo hàm")
  if (src.cleaned.includes("ung dung") && !tgt.cleaned.includes("ung dung")) {
    score *= 0.72;
  }

  return Math.min(1, Number(score.toFixed(4)));
};

export const suggestSessionMappings = (sourceSessions = [], targetSessions = []) => {
  const usableSources = sourceSessions.filter((s) => {
    const total = Number(s.counts?.total || 0);
    return total > 0;
  });

  if (!usableSources.length || !targetSessions.length) {
    return targetSessions.map((t) => ({
      targetSessionId: Number(t.id),
      sourceSessionIds: [],
      confidence: "none",
      reason: "Chưa tìm thấy buổi nguồn phù hợp có học liệu",
    }));
  }

  // Detect whether target itself has continuation sessions
  const targetParsed = new Map(targetSessions.map((t) => [Number(t.id), parseNormalizedSessionTitle(t.title)]));
  const sourceParsed = new Map(usableSources.map((s) => [Number(s.id), parseNormalizedSessionTitle(s.title)]));

  const suggestions = targetSessions.map((target) => {
    const tInfo = targetParsed.get(Number(target.id));
    const scored = usableSources.map((source) => {
      const sInfo = sourceParsed.get(Number(source.id));
      let score = computeTitleMatchScore(source.title, target.title);
      if (sInfo.isContinuation !== tInfo.isContinuation) {
        score = Math.max(0, Number((score - 0.03).toFixed(4)));
      }
      return { source, sInfo, score };
    }).sort((a, b) => b.score - a.score || Number(a.source.id) - Number(b.source.id));

    const best = scored[0];
    if (!best || best.score < 0.42) {
      return {
        targetSessionId: Number(target.id),
        sourceSessionIds: [],
        confidence: "none",
        score: best ? best.score : 0,
        reason: "Không khớp chủ đề tự động",
      };
    }

    const pickedIds = [Number(best.source.id)];
    let reason = best.score >= 0.72 ? "Khớp chủ đề cao" : "Gợi ý theo từ khóa tiêu đề";

    // If target is NOT a continuation and no other target session is a continuation of the same topic,
    // automatically pull in matching "(tiếp)" source sessions so N->1 merges work out of the box!
    if (!tInfo.isContinuation) {
      const hasMatchingTargetContinuation = targetSessions.some((other) => {
        if (Number(other.id) === Number(target.id)) return false;
        const oInfo = targetParsed.get(Number(other.id));
        return oInfo.isContinuation && computeTitleMatchScore(other.title, target.title) >= 0.7;
      });
      if (!hasMatchingTargetContinuation) {
        const continuations = scored.slice(1).filter((cand) => {
          if (!cand.sInfo.isContinuation || cand.score < 0.42) return false;
          if (cand.sInfo.cleaned === best.sInfo.cleaned) return true;
          const union = new Set([...cand.sInfo.tokenSet, ...best.sInfo.tokenSet]);
          let overlap = 0;
          for (const tok of cand.sInfo.tokenSet) {
            if (best.sInfo.tokenSet.has(tok)) overlap += 1;
          }
          return union.size > 0 && (overlap / union.size) >= 0.75;
        });
        for (const cont of continuations) {
          pickedIds.push(Number(cont.source.id));
        }
        if (continuations.length > 0) {
          reason = `Tự động gộp ${pickedIds.length} buổi liên tiếp cùng chủ đề`;
        }
      }
    }

    return {
      targetSessionId: Number(target.id),
      sourceSessionIds: pickedIds,
      confidence: best.score >= 0.72 ? "high" : "medium",
      score: best.score,
      reason,
    };
  });

  // Flag 1->N fan-out hints when multiple target sessions share the same source session
  const sourceUsageCount = new Map();
  for (const s of suggestions) {
    for (const sid of s.sourceSessionIds) {
      sourceUsageCount.set(sid, (sourceUsageCount.get(sid) || 0) + 1);
    }
  }
  for (const s of suggestions) {
    const shared = s.sourceSessionIds.some((sid) => (sourceUsageCount.get(sid) || 0) > 1);
    if (shared) {
      s.isSharedSource = true;
      s.reason = `${s.reason} (nhiều buổi mới dùng chung nguồn — nên chọn lọc mục con nếu muốn tách)`;
    }
  }

  return suggestions;
};

const normalizeKey = (value = "") => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");

const toPositiveInt = (value) => {
  const num = Number(value);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
};

const toPositiveIntArrayOrNull = (value) => {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", "itemIds phải là mảng ID hợp lệ hoặc null.");
  }
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const id = toPositiveInt(item);
    if (!id) throw new ContentReuseError(422, "VALIDATION_ERROR", `ID mục học liệu không hợp lệ: ${item}`);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
};

const toStringArrayOrNull = (value) => {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", "topics phải là mảng chuỗi hoặc null.");
  }
  return [...new Set(value.map((v) => String(v || "").trim()).filter(Boolean))];
};

const shiftDateByDelta = (value, deltaMs) => {
  if (!value) return null;
  const ts = new Date(value).getTime();
  if (!Number.isFinite(ts)) return null;
  return new Date(ts + deltaMs);
};

const parseOptionalDate = (value, fieldLabel) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", `Thời gian không hợp lệ ở trường ${fieldLabel}.`);
  }
  return parsed;
};

const parseOptionalBoundedInt = (value, { min, max, label }) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", `${label} phải là số nguyên từ ${min} đến ${max}.`);
  }
  return parsed;
};

const parseOptionalBoundedNumber = (value, { min, max, label }) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", `${label} phải nằm trong khoảng ${min} đến ${max}.`);
  }
  return parsed;
};

const parseOptionalTimeHHMM = (value, fallback = "23:59") => {
  if (value === null || value === undefined || value === "") return fallback;
  const str = String(value).trim();
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(str)) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", "Giờ đóng đề (dueTimeVn) phải theo định dạng HH:mm.");
  }
  return str;
};

const buildVnDateAfterDays = (baseDate, addDays, timeHHMM = "23:59") => {
  const base = baseDate ? new Date(baseDate) : new Date();
  if (Number.isNaN(base.getTime())) return null;
  const vnParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(base);
  const byType = Object.fromEntries(vnParts.map((p) => [p.type, p.value]));
  const utcDay = new Date(Date.UTC(Number(byType.year), Number(byType.month) - 1, Number(byType.day)));
  utcDay.setUTCDate(utcDay.getUTCDate() + Number(addDays || 0));
  const y = utcDay.getUTCFullYear();
  const m = String(utcDay.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utcDay.getUTCDate()).padStart(2, "0");
  return new Date(`${y}-${m}-${d}T${timeHHMM}:00+07:00`);
};

const formatVnDateTime = (value) => {
  if (!value) return "Chưa đặt";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Chưa đặt";
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const resolveQuizStatus = (sourceStatus, statusMode) => {
  if (statusMode === "draft") return "DRAFT";
  if (statusMode === "published") return "PUBLISHED";
  const normalized = String(sourceStatus || "DRAFT").toUpperCase();
  return ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(normalized) ? normalized : "DRAFT";
};

export const resolveQuizConfiguration = (sourceQuiz, sourceSession, targetSession, quizOptions = {}) => {
  const override = quizOptions.quizOverrides?.[String(sourceQuiz.id)] || null;

  const title = (override?.title && String(override.title).trim())
    ? String(override.title).trim().slice(0, 255)
    : sourceQuiz.title;

  const status = override?.status
    ? resolveQuizStatus(sourceQuiz.status, override.status)
    : resolveQuizStatus(sourceQuiz.status, quizOptions.statusMode || "draft");

  const activityScope = override?.activityScope
    ?? quizOptions.activityScope
    ?? sourceQuiz.activity_scope
    ?? "homework";

  const attemptLimit = override?.attemptLimit
    ?? quizOptions.attemptLimit
    ?? Number(sourceQuiz.attempt_limit || 1);

  const attemptScorePolicy = override?.attemptScorePolicy
    ?? quizOptions.attemptScorePolicy
    ?? sourceQuiz.attempt_score_policy
    ?? "best";

  const durationMinutes = override?.durationMinutes
    ?? quizOptions.durationMinutes
    ?? Number(sourceQuiz.duration_minutes || 30);

  const passingScore = override?.passingScore
    ?? quizOptions.passingScore
    ?? Number(sourceQuiz.passing_score ?? 60);

  const reviewPolicy = override?.reviewPolicy
    ?? quizOptions.reviewPolicy
    ?? sourceQuiz.review_policy
    ?? "after_submit";

  const shuffleQuestions = override?.shuffleQuestions !== undefined && override?.shuffleQuestions !== null
    ? Boolean(override.shuffleQuestions)
    : (quizOptions.shuffleQuestions !== undefined && quizOptions.shuffleQuestions !== null
      ? Boolean(quizOptions.shuffleQuestions)
      : Boolean(sourceQuiz.shuffle_questions));

  // Resolve global schedule first, then overlay any explicit per-quiz date overrides
  // so editing only one field (e.g. availableUntil) in "Chỉnh riêng" preserves the global availableFrom.
  let availableFrom = null;
  let availableUntil = null;
  let dueDate = null;

  const dateMode = quizOptions.dateMode || "clear";
  if (dateMode === "clear") {
    availableFrom = null;
    availableUntil = null;
    dueDate = null;
  } else if (dateMode === "keep") {
    availableFrom = sourceQuiz.available_from ? new Date(sourceQuiz.available_from) : null;
    availableUntil = sourceQuiz.available_until ? new Date(sourceQuiz.available_until) : null;
    dueDate = sourceQuiz.due_date ? new Date(sourceQuiz.due_date) : null;
  } else if (dateMode === "custom") {
    availableFrom = quizOptions.availableFrom ? new Date(quizOptions.availableFrom) : null;
    availableUntil = quizOptions.availableUntil ? new Date(quizOptions.availableUntil) : null;
    dueDate = quizOptions.dueDate ? new Date(quizOptions.dueDate) : null;
    if (dueDate && !availableUntil) availableUntil = new Date(dueDate.getTime());
    if (availableUntil && !dueDate && activityScope === "homework") dueDate = new Date(availableUntil.getTime());
  } else if (dateMode === "relative_to_session") {
    const openAnchor = quizOptions.openAnchor || "session_end";
    const dueAfterDays = Number(quizOptions.dueAfterDays ?? 5);
    const dueTimeVn = quizOptions.dueTimeVn || "23:59";
    const tgtStart = targetSession?.start_time ? new Date(targetSession.start_time) : new Date();
    const tgtEnd = targetSession?.end_time ? new Date(targetSession.end_time) : tgtStart;

    if (openAnchor === "now") availableFrom = new Date();
    else if (openAnchor === "session_start") availableFrom = tgtStart;
    else availableFrom = tgtEnd;

    let computedClose = buildVnDateAfterDays(tgtStart, dueAfterDays, dueTimeVn);
    if (computedClose && availableFrom && computedClose.getTime() <= availableFrom.getTime()) {
      computedClose = buildVnDateAfterDays(availableFrom, Math.max(1, dueAfterDays), dueTimeVn);
    }
    availableUntil = computedClose;
    dueDate = activityScope === "homework" ? computedClose : null;
  } else if (dateMode === "shift_by_session") {
    const srcStart = sourceSession?.start_time ? new Date(sourceSession.start_time).getTime() : NaN;
    const tgtStart = targetSession?.start_time ? new Date(targetSession.start_time).getTime() : NaN;
    if (Number.isFinite(srcStart) && Number.isFinite(tgtStart)) {
      const deltaMs = tgtStart - srcStart;
      dueDate = shiftDateByDelta(sourceQuiz.due_date, deltaMs);
      availableFrom = shiftDateByDelta(sourceQuiz.available_from, deltaMs);
      availableUntil = shiftDateByDelta(sourceQuiz.available_until, deltaMs);
      if (availableFrom && availableUntil && availableUntil.getTime() <= availableFrom.getTime()) {
        availableUntil = null;
      }
    }
  }

  if (override) {
    if (override.availableFrom !== undefined) {
      availableFrom = override.availableFrom ? new Date(override.availableFrom) : null;
    }
    if (override.availableUntil !== undefined) {
      availableUntil = override.availableUntil ? new Date(override.availableUntil) : null;
      if (override.dueDate === undefined && activityScope === "homework") {
        dueDate = availableUntil ? new Date(availableUntil.getTime()) : null;
      }
    }
    if (override.dueDate !== undefined) {
      dueDate = override.dueDate ? new Date(override.dueDate) : null;
      if (override.availableUntil === undefined && dueDate && !availableUntil) {
        availableUntil = new Date(dueDate.getTime());
      }
    }
    if (dueDate && !availableUntil) availableUntil = new Date(dueDate.getTime());
    if (availableUntil && !dueDate && activityScope === "homework") dueDate = new Date(availableUntil.getTime());
  }

  // Validate schedule invariants (matching quizAuthoring.router.js & DB CHECK constraints)
  let scheduleError = null;
  if (availableFrom && availableUntil && availableUntil.getTime() <= availableFrom.getTime()) {
    scheduleError = `Quiz "${title}": Thời gian đóng đề phải sau thời gian mở đề.`;
  } else if (availableUntil && dueDate && availableUntil.getTime() > dueDate.getTime()) {
    scheduleError = `Quiz "${title}": Thời gian đóng đề không thể sau hạn nộp.`;
  }

  return {
    title,
    status,
    activityScope,
    attemptLimit,
    attemptScorePolicy,
    durationMinutes,
    passingScore,
    reviewPolicy,
    shuffleQuestions,
    availableFrom,
    availableUntil,
    dueDate,
    scheduleError,
  };
};

const computeAssignmentDueDate = (sourceAssignment, sourceSession, targetSession, assignmentOptions = {}) => {
  const dateMode = assignmentOptions.dateMode || "clear";
  if (dateMode === "clear") return null;
  if (dateMode === "keep") return sourceAssignment.due_date || null;
  if (dateMode === "custom") return assignmentOptions.dueDate ? new Date(assignmentOptions.dueDate) : null;
  if (dateMode === "relative_to_session") {
    const tgtStart = targetSession?.start_time ? new Date(targetSession.start_time) : new Date();
    return buildVnDateAfterDays(tgtStart, Number(assignmentOptions.dueAfterDays ?? 5), assignmentOptions.dueTimeVn || "23:59");
  }
  const srcStart = sourceSession?.start_time ? new Date(sourceSession.start_time).getTime() : NaN;
  const tgtStart = targetSession?.start_time ? new Date(targetSession.start_time).getTime() : NaN;
  if (!Number.isFinite(srcStart) || !Number.isFinite(tgtStart)) return null;
  return shiftDateByDelta(sourceAssignment.due_date, tgtStart - srcStart);
};

const normalizeQuizOverrideEntry = (raw = {}, sourceQuizId) => {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  if (raw.title !== undefined && raw.title !== null && String(raw.title).trim()) {
    out.title = String(raw.title).trim().slice(0, 255);
  }
  if (raw.status !== undefined && raw.status !== null && raw.status !== "") {
    const st = String(raw.status).toLowerCase();
    if (!QUIZ_STATUS_MODES.includes(st)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", `Trạng thái không hợp lệ ở quiz #${sourceQuizId}.`);
    }
    out.status = st;
  }
  if (raw.attemptLimit !== undefined && raw.attemptLimit !== null && raw.attemptLimit !== "") {
    out.attemptLimit = parseOptionalBoundedInt(raw.attemptLimit, { min: 1, max: 5, label: `Số lượt làm quiz #${sourceQuizId}` });
  }
  if (raw.attemptScorePolicy !== undefined && raw.attemptScorePolicy !== null && raw.attemptScorePolicy !== "") {
    if (!SCORE_POLICIES.includes(raw.attemptScorePolicy)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", `Chính sách tính điểm không hợp lệ ở quiz #${sourceQuizId}.`);
    }
    out.attemptScorePolicy = raw.attemptScorePolicy;
  }
  if (raw.durationMinutes !== undefined && raw.durationMinutes !== null && raw.durationMinutes !== "") {
    out.durationMinutes = parseOptionalBoundedInt(raw.durationMinutes, { min: 1, max: 600, label: `Thời lượng quiz #${sourceQuizId}` });
  }
  if (raw.passingScore !== undefined && raw.passingScore !== null && raw.passingScore !== "") {
    out.passingScore = parseOptionalBoundedNumber(raw.passingScore, { min: 0, max: 100, label: `Điểm đạt quiz #${sourceQuizId}` });
  }
  if (raw.reviewPolicy !== undefined && raw.reviewPolicy !== null && raw.reviewPolicy !== "") {
    if (!REVIEW_POLICIES.includes(raw.reviewPolicy)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", `Chính sách xem đáp án không hợp lệ ở quiz #${sourceQuizId}.`);
    }
    out.reviewPolicy = raw.reviewPolicy;
  }
  if (raw.activityScope !== undefined && raw.activityScope !== null && raw.activityScope !== "") {
    if (!ACTIVITY_SCOPES.includes(raw.activityScope)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", `Phạm vi bài không hợp lệ ở quiz #${sourceQuizId}.`);
    }
    out.activityScope = raw.activityScope;
  }
  if (raw.shuffleQuestions !== undefined && raw.shuffleQuestions !== null) {
    out.shuffleQuestions = Boolean(raw.shuffleQuestions);
  }
  if (raw.availableFrom !== undefined) {
    out.availableFrom = parseOptionalDate(raw.availableFrom, `giờ mở quiz #${sourceQuizId}`)?.toISOString() || null;
  }
  if (raw.availableUntil !== undefined) {
    out.availableUntil = parseOptionalDate(raw.availableUntil, `giờ đóng quiz #${sourceQuizId}`)?.toISOString() || null;
  }
  if (raw.dueDate !== undefined) {
    out.dueDate = parseOptionalDate(raw.dueDate, `hạn nộp quiz #${sourceQuizId}`)?.toISOString() || null;
  }
  return Object.keys(out).length > 0 ? out : null;
};

const normalizeResourceFilter = (rawConfig) => {
  if (rawConfig === true) return { enabled: true, itemIds: null, topics: null };
  if (!rawConfig || rawConfig === false) return { enabled: false, itemIds: null, topics: null };
  if (typeof rawConfig !== "object") {
    throw new ContentReuseError(422, "VALIDATION_ERROR", "Cấu hình bộ lọc học liệu không hợp lệ.");
  }
  return {
    enabled: Boolean(rawConfig.enabled),
    itemIds: toPositiveIntArrayOrNull(rawConfig.itemIds),
    topics: toStringArrayOrNull(rawConfig.topics),
  };
};

export const normalizeReuseRequestPayload = (raw = {}) => {
  const sourceClassId = toPositiveInt(raw.sourceClassId);
  if (!sourceClassId) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", "Vui lòng chọn lớp nguồn hợp lệ (sourceClassId).");
  }

  const conflictPolicy = CONFLICT_POLICIES.includes(raw.conflictPolicy)
    ? raw.conflictPolicy
    : "append_skip_duplicates";

  const mode = ["full_class", "partial_sessions", "single_session"].includes(raw.mode)
    ? raw.mode
    : "full_class";

  const rawQuizOpts = raw.quizOptions && typeof raw.quizOptions === "object" ? raw.quizOptions : {};
  const quizStatusMode = QUIZ_STATUS_MODES.includes(rawQuizOpts.statusMode)
    ? rawQuizOpts.statusMode
    : "draft";
  const quizDateMode = DATE_MODES.includes(rawQuizOpts.dateMode)
    ? rawQuizOpts.dateMode
    : "clear";

  const openAnchor = OPEN_ANCHORS.includes(rawQuizOpts.openAnchor)
    ? rawQuizOpts.openAnchor
    : "session_end";
  const dueAfterDays = parseOptionalBoundedInt(rawQuizOpts.dueAfterDays, { min: 1, max: 60, label: "Số ngày hạn nộp" }) ?? 5;
  const dueTimeVn = parseOptionalTimeHHMM(rawQuizOpts.dueTimeVn, "23:59");
  const customAvailableFrom = parseOptionalDate(rawQuizOpts.availableFrom, "Giờ mở đề")?.toISOString() || null;
  const customAvailableUntil = parseOptionalDate(rawQuizOpts.availableUntil, "Giờ đóng đề")?.toISOString() || null;
  const customDueDate = parseOptionalDate(rawQuizOpts.dueDate, "Hạn nộp")?.toISOString() || null;

  const attemptLimit = parseOptionalBoundedInt(rawQuizOpts.attemptLimit, { min: 1, max: 5, label: "Số lượt làm Quiz" });
  const durationMinutes = parseOptionalBoundedInt(rawQuizOpts.durationMinutes, { min: 1, max: 600, label: "Thời lượng làm Quiz (phút)" });
  const passingScore = parseOptionalBoundedNumber(rawQuizOpts.passingScore, { min: 0, max: 100, label: "Điểm đạt (%)" });

  let attemptScorePolicy = null;
  if (rawQuizOpts.attemptScorePolicy !== undefined && rawQuizOpts.attemptScorePolicy !== null && rawQuizOpts.attemptScorePolicy !== "") {
    if (!SCORE_POLICIES.includes(rawQuizOpts.attemptScorePolicy)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", "Chính sách tính điểm Quiz không hợp lệ.");
    }
    attemptScorePolicy = rawQuizOpts.attemptScorePolicy;
  }

  let reviewPolicy = null;
  if (rawQuizOpts.reviewPolicy !== undefined && rawQuizOpts.reviewPolicy !== null && rawQuizOpts.reviewPolicy !== "") {
    if (!REVIEW_POLICIES.includes(rawQuizOpts.reviewPolicy)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", "Chính sách xem đáp án Quiz không hợp lệ.");
    }
    reviewPolicy = rawQuizOpts.reviewPolicy;
  }

  let activityScope = null;
  if (rawQuizOpts.activityScope !== undefined && rawQuizOpts.activityScope !== null && rawQuizOpts.activityScope !== "") {
    if (!ACTIVITY_SCOPES.includes(rawQuizOpts.activityScope)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", "Loại Quiz (homework/session) không hợp lệ.");
    }
    activityScope = rawQuizOpts.activityScope;
  }

  const shuffleQuestions = rawQuizOpts.shuffleQuestions === true || rawQuizOpts.shuffleQuestions === false
    ? rawQuizOpts.shuffleQuestions
    : null;

  const notifyStudents = rawQuizOpts.notifyStudents !== false;
  const notifyTeachers = rawQuizOpts.notifyTeachers !== false;

  const quizOverrides = {};
  if (rawQuizOpts.quizOverrides && typeof rawQuizOpts.quizOverrides === "object") {
    for (const [k, v] of Object.entries(rawQuizOpts.quizOverrides)) {
      const qid = toPositiveInt(k);
      if (!qid) continue;
      const cleaned = normalizeQuizOverrideEntry(v, qid);
      if (cleaned) quizOverrides[String(qid)] = cleaned;
    }
  }

  const rawAssignOpts = raw.assignmentOptions && typeof raw.assignmentOptions === "object" ? raw.assignmentOptions : {};
  const assignmentDateMode = DATE_MODES.includes(rawAssignOpts.dateMode)
    ? rawAssignOpts.dateMode
    : quizDateMode;
  const assignmentOptions = {
    dateMode: assignmentDateMode,
    dueDate: parseOptionalDate(rawAssignOpts.dueDate, "Hạn nộp bài tập")?.toISOString() || customDueDate || customAvailableUntil,
    dueAfterDays: parseOptionalBoundedInt(rawAssignOpts.dueAfterDays, { min: 1, max: 60, label: "Số ngày hạn nộp bài tập" }) ?? dueAfterDays,
    dueTimeVn: parseOptionalTimeHHMM(rawAssignOpts.dueTimeVn, dueTimeVn),
  };

  const quizOptions = {
    statusMode: quizStatusMode,
    dateMode: quizDateMode,
    openAnchor,
    dueAfterDays,
    dueTimeVn,
    availableFrom: customAvailableFrom,
    availableUntil: customAvailableUntil,
    dueDate: customDueDate,
    attemptLimit,
    attemptScorePolicy,
    durationMinutes,
    passingScore,
    reviewPolicy,
    activityScope,
    shuffleQuestions,
    notifyStudents,
    notifyTeachers,
    quizOverrides,
  };

  const syncChapters = Boolean(raw.syncChapters);
  const rawMappings = Array.isArray(raw.mappings) ? raw.mappings : [];
  if (rawMappings.length === 0) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", "Cần chọn ít nhất 1 cặp ghép buổi học để sao chép.");
  }

  const seenTargets = new Set();
  const mappings = [];
  for (const entry of rawMappings) {
    const targetSessionId = toPositiveInt(entry?.targetSessionId);
    if (!targetSessionId) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", "Thiếu targetSessionId hợp lệ trong danh sách ghép buổi.");
    }
    if (seenTargets.has(targetSessionId)) {
      throw new ContentReuseError(422, "VALIDATION_ERROR", `Buổi đích #${targetSessionId} bị lặp trong danh sách ghép.`);
    }
    seenTargets.add(targetSessionId);

    const rawSources = Array.isArray(entry?.sources) ? entry.sources : [];
    const seenSources = new Set();
    const sources = [];
    for (const src of rawSources) {
      const sourceSessionId = toPositiveInt(src?.sourceSessionId);
      if (!sourceSessionId) {
        throw new ContentReuseError(422, "VALIDATION_ERROR", "Thiếu sourceSessionId hợp lệ.");
      }
      if (sourceSessionId === targetSessionId) {
        throw new ContentReuseError(422, "VALIDATION_ERROR", `Không thể sao chép buổi #${targetSessionId} vào chính nó.`);
      }
      if (seenSources.has(sourceSessionId)) continue;
      seenSources.add(sourceSessionId);

      const resources = {};
      for (const type of RESOURCE_TYPES) {
        resources[type] = normalizeResourceFilter(src?.resources?.[type]);
      }
      const anyEnabled = RESOURCE_TYPES.some((type) => resources[type].enabled);
      if (anyEnabled || syncChapters) {
        sources.push({ sourceSessionId, resources });
      }
    }

    if (sources.length > 0) {
      mappings.push({ targetSessionId, sources });
    }
  }

  if (mappings.length === 0) {
    throw new ContentReuseError(422, "VALIDATION_ERROR", "Chưa có loại học liệu nào được bật trong các buổi đã chọn.");
  }

  const operationKey = typeof raw.operationKey === "string" && raw.operationKey.trim()
    ? raw.operationKey.trim().slice(0, 160)
    : `reuse-${sourceClassId}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

  return {
    sourceClassId,
    operationKey,
    mode,
    conflictPolicy,
    syncChapters,
    quizOptions,
    assignmentOptions,
    mappings,
  };
};

// ───────────────────────────────────────────────────────────────
// Permission helpers
// ───────────────────────────────────────────────────────────────
export const canUserReuseIntoClass = async (db, classId, user) => {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "creator") return false;
  const res = await db.query(
    `SELECT 1
     FROM class_teachers
     WHERE live_class_id = $1 AND teacher_id = $2
       AND status = 'active' AND can_manage_curriculum = TRUE
     LIMIT 1`,
    [classId, user.id],
  );
  return res.rows.length > 0;
};

export const canUserReadSourceClass = async (db, sourceClassId, user) => {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "creator") return false;
  const res = await db.query(
    `SELECT 1
     FROM live_classes lc
     WHERE lc.id = $1
       AND (
         lc.instructor_id = $2
         OR EXISTS (
           SELECT 1 FROM class_teachers ct
           WHERE ct.live_class_id = lc.id AND ct.teacher_id = $2 AND ct.status = 'active'
         )
       )
     LIMIT 1`,
    [sourceClassId, user.id],
  );
  return res.rows.length > 0;
};

// ───────────────────────────────────────────────────────────────
// 1. List Reusable Source Classes
// ───────────────────────────────────────────────────────────────
export const listReusableSourceClasses = async (db, { targetClassId, user, search = "" }) => {
  const targetRes = await db.query(
    `SELECT id, title, course_id, status FROM live_classes WHERE id = $1`,
    [targetClassId],
  );
  const targetClass = targetRes.rows[0];
  if (!targetClass) {
    throw new ContentReuseError(404, "NOT_FOUND", "Không tìm thấy lớp học đích.");
  }

  const isAdmin = user?.role === "admin";
  const searchPattern = search && String(search).trim() ? `%${String(search).trim()}%` : null;

  const result = await db.query(
    `SELECT
       lc.id,
       lc.title,
       lc.course_id,
       COALESCE(c.title, c.name) AS course_title,
       lc.status,
       lc.teacher_display_name,
       lc.created_at,
       (SELECT COUNT(*)::int FROM class_sessions cs WHERE cs.live_class_id = lc.id) AS session_count,
       (SELECT MIN(cs.start_time) FROM class_sessions cs WHERE cs.live_class_id = lc.id) AS first_session_at,
       (SELECT MAX(cs.start_time) FROM class_sessions cs WHERE cs.live_class_id = lc.id) AS last_session_at,
       (SELECT COUNT(*)::int FROM quizzes q WHERE q.live_class_id = lc.id AND q.class_session_id IS NOT NULL) AS quiz_count,
       (SELECT COUNT(*)::int FROM assignments a WHERE a.live_class_id = lc.id AND a.class_session_id IS NOT NULL) AS assignment_count,
       (SELECT COUNT(*)::int FROM session_vocabularies v
        JOIN class_sessions cs ON cs.id = v.session_id
        WHERE cs.live_class_id = lc.id) AS vocabulary_count,
       (SELECT COUNT(*)::int FROM session_formulas f
        JOIN class_sessions cs ON cs.id = f.session_id
        WHERE cs.live_class_id = lc.id) AS formula_count,
       (SELECT COUNT(DISTINCT file_id)::int FROM (
          SELECT lf.id AS file_id
          FROM lms_learning_files lf
          JOIN class_sessions cs ON cs.id = lf.class_session_id
          WHERE cs.live_class_id = lc.id AND lf.deleted_at IS NULL AND lf.status = 'ready'
          UNION
          SELECT fp.file_id
          FROM lms_learning_file_placements fp
          JOIN lms_learning_files lf ON lf.id = fp.file_id
          JOIN class_sessions cs ON cs.id = fp.class_session_id
          WHERE cs.live_class_id = lc.id AND fp.deleted_at IS NULL AND lf.deleted_at IS NULL AND lf.status = 'ready'
       ) all_files) AS file_count,
       (SELECT COUNT(*)::int FROM learning_unit_theory t
        JOIN class_sessions cs ON cs.id = t.class_session_id
        WHERE cs.live_class_id = lc.id) AS theory_count,
       (SELECT COUNT(*)::int FROM class_session_videos sv
        JOIN class_sessions cs ON cs.id = sv.class_session_id
        WHERE cs.live_class_id = lc.id) AS video_count
     FROM live_classes lc
     LEFT JOIN courses c ON c.id = lc.course_id
     WHERE lc.status <> 'cancelled'
       AND ($1::boolean OR lc.instructor_id = $2 OR EXISTS (
             SELECT 1 FROM class_teachers ct
             WHERE ct.live_class_id = lc.id AND ct.teacher_id = $2 AND ct.status = 'active'
           ))
       AND ($3::text IS NULL OR lc.title ILIKE $3 OR COALESCE(c.title, c.name, '') ILIKE $3)
     ORDER BY
       (lc.id = $4) ASC,
       (lc.course_id IS NOT DISTINCT FROM $5) DESC,
       (
         (SELECT COUNT(*) FROM quizzes q WHERE q.live_class_id = lc.id AND q.class_session_id IS NOT NULL)
         + (SELECT COUNT(*) FROM session_vocabularies v JOIN class_sessions cs ON cs.id = v.session_id WHERE cs.live_class_id = lc.id)
       ) DESC,
       lc.created_at DESC,
       lc.id DESC`,
    [isAdmin, user?.id || null, searchPattern, targetClassId, targetClass.course_id],
  );

  return {
    targetClass: {
      id: Number(targetClass.id),
      title: targetClass.title,
      courseId: targetClass.course_id ? Number(targetClass.course_id) : null,
      status: targetClass.status,
    },
    sources: result.rows.map((row) => ({
      id: Number(row.id),
      title: row.title,
      courseId: row.course_id ? Number(row.course_id) : null,
      courseTitle: row.course_title || null,
      status: row.status,
      teacherDisplayName: row.teacher_display_name || null,
      isSameClass: Number(row.id) === Number(targetClassId),
      isSameCourse: Boolean(targetClass.course_id && row.course_id && String(row.course_id) === String(targetClass.course_id)),
      firstSessionAt: row.first_session_at || null,
      lastSessionAt: row.last_session_at || null,
      counts: {
        sessions: Number(row.session_count || 0),
        quizzes: Number(row.quiz_count || 0),
        assignments: Number(row.assignment_count || 0),
        vocabularies: Number(row.vocabulary_count || 0),
        formulas: Number(row.formula_count || 0),
        files: Number(row.file_count || 0),
        theory: Number(row.theory_count || 0),
        videos: Number(row.video_count || 0),
      },
    })),
  };
};

// ───────────────────────────────────────────────────────────────
// Internal helpers: load full session resources for a class
// ───────────────────────────────────────────────────────────────
const loadSessionFilesMap = async (db, sessionIds) => {
  const map = new Map();
  if (!sessionIds.length) return map;

  const res = await db.query(
    `SELECT * FROM (
       SELECT
         lf.class_session_id AS session_id,
         lf.id AS file_id,
         lf.original_name,
         lf.mime_type,
         lf.size_bytes,
         lf.visibility,
         0 AS sort_order,
         'direct' AS source_kind,
         lf.created_at
       FROM lms_learning_files lf
       WHERE lf.class_session_id = ANY($1::bigint[])
         AND lf.deleted_at IS NULL
         AND lf.status = 'ready'
       UNION ALL
       SELECT
         fp.class_session_id AS session_id,
         lf.id AS file_id,
         lf.original_name,
         lf.mime_type,
         lf.size_bytes,
         fp.visibility,
         fp.sort_order,
         'placement' AS source_kind,
         fp.created_at
       FROM lms_learning_file_placements fp
       JOIN lms_learning_files lf ON lf.id = fp.file_id
       WHERE fp.class_session_id = ANY($1::bigint[])
         AND fp.deleted_at IS NULL
         AND lf.deleted_at IS NULL
         AND lf.status = 'ready'
     ) combined
     ORDER BY session_id ASC, sort_order ASC, created_at ASC, file_id ASC`,
    [sessionIds],
  );

  for (const row of res.rows) {
    const sid = Number(row.session_id);
    const list = map.get(sid) || [];
    if (!list.some((item) => Number(item.file_id) === Number(row.file_id))) {
      list.push(row);
      map.set(sid, list);
    }
  }
  return map;
};

// ───────────────────────────────────────────────────────────────
// 2. Get Source Class Blueprint + Suggested Mappings
// ───────────────────────────────────────────────────────────────
export const getSourceClassBlueprint = async (db, { targetClassId, sourceClassId }) => {
  const srcClassRes = await db.query("SELECT id, title, course_id, status, teacher_display_name FROM live_classes WHERE id = $1", [sourceClassId]);
  const tgtClassRes = await db.query("SELECT id, title, course_id, status, teacher_display_name FROM live_classes WHERE id = $1", [targetClassId]);
  const sourceClass = srcClassRes.rows[0];
  const targetClass = tgtClassRes.rows[0];
  if (!sourceClass) throw new ContentReuseError(404, "NOT_FOUND", "Không tìm thấy lớp học nguồn.");
  if (!targetClass) throw new ContentReuseError(404, "NOT_FOUND", "Không tìm thấy lớp học đích.");

  const srcChaptersRes = await db.query(
    `SELECT id, title, description, objectives, position, is_system_default
     FROM class_chapters WHERE live_class_id = $1 ORDER BY position ASC, id ASC`,
    [sourceClassId],
  );
  const tgtChaptersRes = await db.query(
    `SELECT id, title, description, objectives, position, is_system_default
     FROM class_chapters WHERE live_class_id = $1 ORDER BY position ASC, id ASC`,
    [targetClassId],
  );
  const srcSessionsRes = await db.query(
    `SELECT cs.id, cs.title, cs.start_time, cs.end_time, cs.status, cs.session_kind,
            cs.chapter_id, cc.title AS chapter_title, cc.position AS chapter_position,
            cc.is_system_default AS chapter_is_default
     FROM class_sessions cs
     LEFT JOIN class_chapters cc ON cc.id = cs.chapter_id
     WHERE cs.live_class_id = $1
     ORDER BY cs.start_time ASC, cs.id ASC`,
    [sourceClassId],
  );
  const tgtSessionsRes = await db.query(
    `SELECT cs.id, cs.title, cs.start_time, cs.end_time, cs.status, cs.session_kind,
            cs.chapter_id, cc.title AS chapter_title, cc.position AS chapter_position,
            cc.is_system_default AS chapter_is_default
     FROM class_sessions cs
     LEFT JOIN class_chapters cc ON cc.id = cs.chapter_id
     WHERE cs.live_class_id = $1
     ORDER BY cs.start_time ASC, cs.id ASC`,
    [targetClassId],
  );

  const srcSessionIds = srcSessionsRes.rows.map((r) => Number(r.id));
  const tgtSessionIds = tgtSessionsRes.rows.map((r) => Number(r.id));

  let srcQuizzesRes = { rows: [] };
  let srcAssignmentsRes = { rows: [] };
  let srcVocabsRes = { rows: [] };
  let srcFormulasRes = { rows: [] };
  let srcFilesMap = new Map();
  let srcTheoryRes = { rows: [] };
  let srcVideosRes = { rows: [] };

  if (srcSessionIds.length > 0) {
    srcQuizzesRes = await db.query(
      `SELECT q.id, q.class_session_id, q.title, q.status, q.activity_scope,
              q.duration_minutes, q.passing_score, q.attempt_limit, q.attempt_score_policy,
              q.review_policy, q.shuffle_questions,
              q.due_date, q.available_from, q.available_until,
              q.paper_file_id, q.solution_file_id,
              (SELECT COUNT(*)::int FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS question_count,
              (SELECT COUNT(*)::int FROM quiz_question_groups qg WHERE qg.quiz_id = q.id) AS group_count
       FROM quizzes q
       WHERE q.class_session_id = ANY($1::bigint[])
       ORDER BY q.created_at ASC, q.id ASC`,
      [srcSessionIds],
    );
    srcAssignmentsRes = await db.query(
      `SELECT a.id, a.class_session_id, a.title, a.assignment_type, a.max_score, a.due_date,
              EXISTS (SELECT 1 FROM assignment_rubrics ar WHERE ar.assignment_id = a.id) AS has_rubric
       FROM assignments a
       WHERE a.class_session_id = ANY($1::bigint[])
       ORDER BY a.created_at ASC, a.id ASC`,
      [srcSessionIds],
    );
    srcVocabsRes = await db.query(
      `SELECT id, session_id, term, pinyin, meaning, topic, order_index
       FROM session_vocabularies
       WHERE session_id = ANY($1::bigint[])
       ORDER BY order_index ASC, id ASC`,
      [srcSessionIds],
    );
    srcFormulasRes = await db.query(
      `SELECT id, session_id, subject, chapter_name, name_vi, name_zh, latex_expression, order_index
       FROM session_formulas
       WHERE session_id = ANY($1::bigint[])
       ORDER BY order_index ASC, id ASC`,
      [srcSessionIds],
    );
    srcFilesMap = await loadSessionFilesMap(db, srcSessionIds);
    srcTheoryRes = await db.query(
      `SELECT id, class_session_id, title, summary,
              (COALESCE(LENGTH(TRIM(content_html)), 0) > 0) AS has_content_html,
              COALESCE(jsonb_array_length(key_takeaways), 0)::int AS key_takeaway_count
       FROM learning_unit_theory
       WHERE class_session_id = ANY($1::bigint[])`,
      [srcSessionIds],
    );
    srcVideosRes = await db.query(
      `SELECT id, class_session_id, video_asset_id, title, video_type, is_published, sort_order
       FROM class_session_videos
       WHERE class_session_id = ANY($1::bigint[])
       ORDER BY sort_order ASC, id ASC`,
      [srcSessionIds],
    );
  }

  let tgtCountsRes = { rows: [] };
  let tgtFilesMap = new Map();
  if (tgtSessionIds.length > 0) {
    tgtCountsRes = await db.query(
      `SELECT
         cs.id AS session_id,
         (SELECT COUNT(*)::int FROM quizzes q WHERE q.class_session_id = cs.id) AS quizzes,
         (SELECT COUNT(*)::int FROM quiz_attempts qa
          JOIN quizzes q ON q.id = qa.quiz_id
          WHERE q.class_session_id = cs.id) AS quiz_attempts,
         (SELECT COUNT(*)::int FROM assignments a WHERE a.class_session_id = cs.id) AS assignments,
         (SELECT COUNT(*)::int FROM assignment_submissions asub
          JOIN assignments a ON a.id = asub.assignment_id
          WHERE a.class_session_id = cs.id) AS assignment_submissions,
         (SELECT COUNT(*)::int FROM session_vocabularies v WHERE v.session_id = cs.id) AS vocabularies,
         (SELECT COUNT(*)::int FROM session_formulas f WHERE f.session_id = cs.id) AS formulas,
         (SELECT COUNT(*)::int FROM learning_unit_theory t WHERE t.class_session_id = cs.id) AS theory,
         (SELECT COUNT(*)::int FROM class_session_videos sv WHERE sv.class_session_id = cs.id) AS videos
       FROM class_sessions cs
       WHERE cs.id = ANY($1::bigint[])`,
      [tgtSessionIds],
    );
    tgtFilesMap = await loadSessionFilesMap(db, tgtSessionIds);
  }

  const groupBy = (rows, keyField) => {
    const m = new Map();
    for (const r of rows) {
      const k = Number(r[keyField]);
      const arr = m.get(k) || [];
      arr.push(r);
      m.set(k, arr);
    }
    return m;
  };

  const quizzesBySrc = groupBy(srcQuizzesRes.rows, "class_session_id");
  const assignmentsBySrc = groupBy(srcAssignmentsRes.rows, "class_session_id");
  const vocabsBySrc = groupBy(srcVocabsRes.rows, "session_id");
  const formulasBySrc = groupBy(srcFormulasRes.rows, "session_id");
  const theoryBySrc = new Map(srcTheoryRes.rows.map((r) => [Number(r.class_session_id), r]));
  const videosBySrc = groupBy(srcVideosRes.rows, "class_session_id");

  const sourceSessions = srcSessionsRes.rows.map((row, index) => {
    const sid = Number(row.id);
    const quizzes = (quizzesBySrc.get(sid) || []).map((q) => ({
      id: Number(q.id),
      title: q.title,
      status: q.status,
      activityScope: q.activity_scope || "homework",
      durationMinutes: Number(q.duration_minutes || 0),
      passingScore: Number(q.passing_score || 0),
      attemptLimit: Number(q.attempt_limit || 1),
      attemptScorePolicy: q.attempt_score_policy || "best",
      reviewPolicy: q.review_policy || "after_submit",
      shuffleQuestions: Boolean(q.shuffle_questions),
      questionCount: Number(q.question_count || 0),
      groupCount: Number(q.group_count || 0),
      availableFrom: q.available_from || null,
      availableUntil: q.available_until || null,
      dueDate: q.due_date || null,
      hasPaperFile: Boolean(q.paper_file_id),
      hasSolutionFile: Boolean(q.solution_file_id),
    }));
    const assignments = (assignmentsBySrc.get(sid) || []).map((a) => ({
      id: Number(a.id),
      title: a.title,
      assignmentType: a.assignment_type,
      maxScore: Number(a.max_score || 0),
      dueDate: a.due_date || null,
      hasRubric: Boolean(a.has_rubric),
    }));
    const vocabsRaw = vocabsBySrc.get(sid) || [];
    const topicCounts = new Map();
    for (const v of vocabsRaw) {
      const t = String(v.topic || "").trim() || "Chung";
      topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
    }
    const vocabTopics = [...topicCounts.entries()].map(([topic, count]) => ({ topic, count }));
    const vocabItems = vocabsRaw.map((v) => ({
      id: Number(v.id),
      term: v.term,
      pinyin: v.pinyin || "",
      meaning: v.meaning,
      topic: String(v.topic || "").trim() || "Chung",
    }));
    const formulas = (formulasBySrc.get(sid) || []).map((f) => ({
      id: Number(f.id),
      subject: f.subject,
      chapterName: f.chapter_name,
      nameVi: f.name_vi,
      nameZh: f.name_zh || "",
      latexExpression: f.latex_expression,
    }));
    const files = (srcFilesMap.get(sid) || []).map((f) => ({
      fileId: Number(f.file_id),
      name: f.original_name,
      mimeType: f.mime_type,
      sizeBytes: Number(f.size_bytes || 0),
      visibility: f.visibility,
      sourceKind: f.source_kind,
    }));
    const theoryRow = theoryBySrc.get(sid) || null;
    const theory = theoryRow ? {
      id: Number(theoryRow.id),
      title: theoryRow.title || row.title || "Lý thuyết buổi học",
      summary: theoryRow.summary || "",
      hasContentHtml: Boolean(theoryRow.has_content_html),
      keyTakeawayCount: Number(theoryRow.key_takeaway_count || 0),
    } : null;
    const videos = (videosBySrc.get(sid) || []).map((v) => ({
      id: Number(v.id),
      videoAssetId: Number(v.video_asset_id),
      title: v.title || `Video #${v.id}`,
      videoType: v.video_type,
      isPublished: Boolean(v.is_published),
    }));

    const counts = {
      quizzes: quizzes.length,
      assignments: assignments.length,
      vocabularies: vocabItems.length,
      formulas: formulas.length,
      files: files.length,
      theory: theory ? 1 : 0,
      videos: videos.length,
      total: quizzes.length + assignments.length + vocabItems.length + formulas.length + files.length + (theory ? 1 : 0) + videos.length,
    };

    return {
      id: sid,
      order: index + 1,
      title: row.title,
      startTime: row.start_time,
      endTime: row.end_time,
      status: row.status,
      sessionKind: row.session_kind || "regular",
      chapterId: row.chapter_id ? Number(row.chapter_id) : null,
      chapterTitle: row.chapter_title || null,
      chapterPosition: row.chapter_position !== null && row.chapter_position !== undefined ? Number(row.chapter_position) : null,
      chapterIsDefault: Boolean(row.chapter_is_default),
      counts,
      items: {
        quizzes,
        assignments,
        vocabularies: {
          total: vocabItems.length,
          topics: vocabTopics,
          items: vocabItems,
        },
        formulas,
        files,
        theory,
        videos,
      },
    };
  });

  const tgtCountsMap = new Map(tgtCountsRes.rows.map((r) => [Number(r.session_id), r]));
  const targetSessions = tgtSessionsRes.rows.map((row, index) => {
    const sid = Number(row.id);
    const c = tgtCountsMap.get(sid) || {};
    const existingFiles = (tgtFilesMap.get(sid) || []).length;
    return {
      id: sid,
      order: index + 1,
      title: row.title,
      startTime: row.start_time,
      endTime: row.end_time,
      status: row.status,
      sessionKind: row.session_kind || "regular",
      chapterId: row.chapter_id ? Number(row.chapter_id) : null,
      chapterTitle: row.chapter_title || null,
      chapterIsDefault: Boolean(row.chapter_is_default),
      existingCounts: {
        quizzes: Number(c.quizzes || 0),
        assignments: Number(c.assignments || 0),
        vocabularies: Number(c.vocabularies || 0),
        formulas: Number(c.formulas || 0),
        files: existingFiles,
        theory: Number(c.theory || 0),
        videos: Number(c.videos || 0),
      },
      hasStudentQuizAttempts: Number(c.quiz_attempts || 0) > 0,
      hasStudentAssignmentSubmissions: Number(c.assignment_submissions || 0) > 0,
    };
  });

  const nonDefaultTargetChapters = tgtChaptersRes.rows.filter((c) => !c.is_system_default);
  const suggestedMappings = suggestSessionMappings(sourceSessions, targetSessions);

  // Audience counts on target class (students + teachers) so UI shows how many people will get emails when publishing quizzes
  let activeStudentCount = 0;
  let activeTeacherCount = 0;
  const enrollTblRes = await db.query("SELECT to_regclass('public.class_enrollments') AS tbl");
  if (enrollTblRes.rows[0]?.tbl) {
    const stuCntRes = await db.query(
      `SELECT COUNT(DISTINCT user_id)::int AS cnt FROM class_enrollments WHERE live_class_id = $1 AND status = 'active'`,
      [targetClassId],
    );
    activeStudentCount = Number(stuCntRes.rows[0]?.cnt || 0);
  }
  const teaCntRes = await db.query(
    `SELECT COUNT(DISTINCT uid)::int AS cnt FROM (
       SELECT instructor_id AS uid FROM live_classes WHERE id = $1 AND instructor_id IS NOT NULL
       UNION
       SELECT teacher_id AS uid FROM class_teachers WHERE live_class_id = $1 AND status = 'active'
     ) t`,
    [targetClassId],
  );
  activeTeacherCount = Number(teaCntRes.rows[0]?.cnt || 0);

  return {
    sourceClass: {
      id: Number(sourceClass.id),
      title: sourceClass.title,
      courseId: sourceClass.course_id ? Number(sourceClass.course_id) : null,
      status: sourceClass.status,
      teacherDisplayName: sourceClass.teacher_display_name || null,
    },
    targetClass: {
      id: Number(targetClass.id),
      title: targetClass.title,
      courseId: targetClass.course_id ? Number(targetClass.course_id) : null,
      status: targetClass.status,
      teacherDisplayName: targetClass.teacher_display_name || null,
      chapterCount: tgtChaptersRes.rows.length,
      hasOnlyDefaultChapter: nonDefaultTargetChapters.length === 0,
      activeStudentCount,
      activeTeacherCount,
    },
    sourceChapters: srcChaptersRes.rows.map((c) => ({
      id: Number(c.id),
      title: c.title,
      position: Number(c.position),
      isSystemDefault: Boolean(c.is_system_default),
    })),
    targetChapters: tgtChaptersRes.rows.map((c) => ({
      id: Number(c.id),
      title: c.title,
      position: Number(c.position),
      isSystemDefault: Boolean(c.is_system_default),
    })),
    sourceSessions,
    targetSessions,
    suggestedMappings,
  };
};

// ───────────────────────────────────────────────────────────────
// Shared Planner: loads full source/target snapshots and computes
// exact create/skip/replace plan so Preview === Execute!
// ───────────────────────────────────────────────────────────────
const loadExecutionPlan = async (client, targetClassId, rawPayload) => {
  const payload = normalizeReuseRequestPayload(rawPayload);

  const srcClassRes = await client.query("SELECT id, title, course_id, instructor_id FROM live_classes WHERE id = $1", [payload.sourceClassId]);
  const tgtClassRes = await client.query("SELECT id, title, course_id, instructor_id FROM live_classes WHERE id = $1", [targetClassId]);
  const sourceClass = srcClassRes.rows[0];
  const targetClass = tgtClassRes.rows[0];
  if (!sourceClass) throw new ContentReuseError(404, "NOT_FOUND", "Không tìm thấy lớp nguồn.");
  if (!targetClass) throw new ContentReuseError(404, "NOT_FOUND", "Không tìm thấy lớp đích.");

  const targetSessionIds = payload.mappings.map((m) => m.targetSessionId);
  const sourceSessionIds = [
    ...new Set(payload.mappings.flatMap((m) => m.sources.map((s) => s.sourceSessionId))),
  ];

  const tgtSessRes = await client.query(
    `SELECT id, live_class_id, title, start_time, end_time, chapter_id
     FROM class_sessions WHERE id = ANY($1::bigint[]) AND live_class_id = $2`,
    [targetSessionIds, targetClassId],
  );
  const srcSessRes = await client.query(
    `SELECT cs.id, cs.live_class_id, cs.title, cs.start_time, cs.end_time,
            cs.chapter_id, cc.title AS chapter_title, cc.description AS chapter_description,
            cc.objectives AS chapter_objectives, cc.is_system_default AS chapter_is_default
     FROM class_sessions cs
     LEFT JOIN class_chapters cc ON cc.id = cs.chapter_id
     WHERE cs.id = ANY($1::bigint[]) AND cs.live_class_id = $2`,
    [sourceSessionIds, payload.sourceClassId],
  );

  const targetSessionMap = new Map(tgtSessRes.rows.map((r) => [Number(r.id), r]));
  const sourceSessionMap = new Map(srcSessRes.rows.map((r) => [Number(r.id), r]));

  for (const tid of targetSessionIds) {
    if (!targetSessionMap.has(tid)) {
      throw new ContentReuseError(422, "INVALID_TARGET_SESSION", `Buổi đích #${tid} không thuộc lớp đích #${targetClassId}.`);
    }
  }
  for (const sid of sourceSessionIds) {
    if (!sourceSessionMap.has(sid)) {
      throw new ContentReuseError(422, "INVALID_SOURCE_SESSION", `Buổi nguồn #${sid} không thuộc lớp nguồn #${payload.sourceClassId}.`);
    }
  }

  // Load source full records sequentially (safe on single transactional pg.Client)
  const srcQuizzesRes = await client.query(
    `SELECT q.*,
            (SELECT COUNT(*)::int FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS question_count
     FROM quizzes q
     WHERE q.class_session_id = ANY($1::bigint[])
     ORDER BY q.created_at ASC, q.id ASC`,
    [sourceSessionIds],
  );
  const srcAssignmentsRes = await client.query(
    `SELECT * FROM assignments
     WHERE class_session_id = ANY($1::bigint[])
     ORDER BY created_at ASC, id ASC`,
    [sourceSessionIds],
  );
  const srcVocabsRes = await client.query(
    `SELECT * FROM session_vocabularies
     WHERE session_id = ANY($1::bigint[])
     ORDER BY order_index ASC, id ASC`,
    [sourceSessionIds],
  );
  const srcFormulasRes = await client.query(
    `SELECT * FROM session_formulas
     WHERE session_id = ANY($1::bigint[])
     ORDER BY order_index ASC, id ASC`,
    [sourceSessionIds],
  );
  const srcFilesMap = await loadSessionFilesMap(client, sourceSessionIds);
  const srcTheoryRes = await client.query(
    `SELECT * FROM learning_unit_theory
     WHERE class_session_id = ANY($1::bigint[])`,
    [sourceSessionIds],
  );
  const srcVideosRes = await client.query(
    `SELECT * FROM class_session_videos
     WHERE class_session_id = ANY($1::bigint[])
     ORDER BY sort_order ASC, id ASC`,
    [sourceSessionIds],
  );

  // Load existing target state sequentially for conflict/duplicate/safety detection
  const tgtQuizzesRes = await client.query(
    `SELECT q.id, q.class_session_id, q.title, q.status,
            (SELECT COUNT(*)::int FROM quiz_attempts qa WHERE qa.quiz_id = q.id) AS attempt_count
     FROM quizzes q
     WHERE q.class_session_id = ANY($1::bigint[])`,
    [targetSessionIds],
  );
  const tgtAssignmentsRes = await client.query(
    `SELECT a.id, a.class_session_id, a.title,
            (SELECT COUNT(*)::int FROM assignment_submissions asub WHERE asub.assignment_id = a.id) AS submission_count
     FROM assignments a
     WHERE a.class_session_id = ANY($1::bigint[])`,
    [targetSessionIds],
  );
  const tgtVocabsRes = await client.query(
    `SELECT id, session_id, term, topic, order_index
     FROM session_vocabularies
     WHERE session_id = ANY($1::bigint[])`,
    [targetSessionIds],
  );
  const tgtFormulasRes = await client.query(
    `SELECT id, session_id, name_vi, latex_expression, order_index
     FROM session_formulas
     WHERE session_id = ANY($1::bigint[])`,
    [targetSessionIds],
  );
  const tgtFilesMap = await loadSessionFilesMap(client, targetSessionIds);
  const tgtTheoryRes = await client.query(
    `SELECT * FROM learning_unit_theory
     WHERE class_session_id = ANY($1::bigint[])`,
    [targetSessionIds],
  );
  const tgtVideosRes = await client.query(
    `SELECT id, class_session_id, video_asset_id, video_type, sort_order
     FROM class_session_videos
     WHERE class_session_id = ANY($1::bigint[])`,
    [targetSessionIds],
  );
  const tgtChaptersRes = await client.query(
    `SELECT id, title, position, is_system_default
     FROM class_chapters WHERE live_class_id = $1 ORDER BY position ASC, id ASC`,
    [targetClassId],
  );

  const groupRows = (rows, field) => {
    const m = new Map();
    for (const r of rows) {
      const k = Number(r[field]);
      const arr = m.get(k) || [];
      arr.push(r);
      m.set(k, arr);
    }
    return m;
  };

  const srcData = {
    quizzes: groupRows(srcQuizzesRes.rows, "class_session_id"),
    assignments: groupRows(srcAssignmentsRes.rows, "class_session_id"),
    vocabularies: groupRows(srcVocabsRes.rows, "session_id"),
    formulas: groupRows(srcFormulasRes.rows, "session_id"),
    files: srcFilesMap,
    theory: new Map(srcTheoryRes.rows.map((r) => [Number(r.class_session_id), r])),
    videos: groupRows(srcVideosRes.rows, "class_session_id"),
  };

  const tgtData = {
    quizzes: groupRows(tgtQuizzesRes.rows, "class_session_id"),
    assignments: groupRows(tgtAssignmentsRes.rows, "class_session_id"),
    vocabularies: groupRows(tgtVocabsRes.rows, "session_id"),
    formulas: groupRows(tgtFormulasRes.rows, "session_id"),
    files: tgtFilesMap,
    theory: new Map(tgtTheoryRes.rows.map((r) => [Number(r.class_session_id), r])),
    videos: groupRows(tgtVideosRes.rows, "class_session_id"),
    chapters: tgtChaptersRes.rows,
  };

  const warnings = [];
  const blockingErrors = [];
  const totals = {
    mappedTargetSessions: payload.mappings.length,
    quizzes: { create: 0, skip: 0, replace: 0, questions: 0, published: 0, draft: 0, skippedDraft: 0 },
    assignments: { create: 0, skip: 0, replace: 0 },
    vocabularies: { create: 0, skip: 0, replace: 0 },
    formulas: { create: 0, skip: 0, replace: 0 },
    files: { create: 0, skip: 0, replace: 0 },
    theory: { create: 0, update: 0, skip: 0 },
    videos: { create: 0, skip: 0, replace: 0 },
    chapters: { create: 0, assign: 0 },
  };

  // Detect shared source across multiple targets without itemIds filtering (friendly warning)
  const sourceTargetsMap = new Map();
  for (const m of payload.mappings) {
    for (const s of m.sources) {
      const arr = sourceTargetsMap.get(s.sourceSessionId) || [];
      arr.push({ targetSessionId: m.targetSessionId, resources: s.resources });
      sourceTargetsMap.set(s.sourceSessionId, arr);
    }
  }
  for (const [sid, entries] of sourceTargetsMap.entries()) {
    if (entries.length > 1) {
      const anyUnfilteredQuiz = entries.filter((e) => e.resources.quizzes.enabled && e.resources.quizzes.itemIds === null).length > 1;
      if (anyUnfilteredQuiz) {
        const srcTitle = sourceSessionMap.get(sid)?.title || `#${sid}`;
        warnings.push({
          code: "SHARED_SOURCE_FULL_QUIZZES",
          sourceSessionId: sid,
          message: `Buổi nguồn "${srcTitle}" đang được gán cho ${entries.length} buổi mới và đều lấy toàn bộ Quiz. Nếu bạn muốn tách đề sang từng buổi, hãy mở mục con để chọn riêng từng Quiz.`,
        });
      }
    }
  }

  const existingChapterTitles = new Set(
    tgtData.chapters.filter((c) => !c.is_system_default).map((c) => normalizeKey(c.title)),
  );
  const plannedNewChapterTitles = new Set();

  const sessionPlans = [];

  for (const mapping of payload.mappings) {
    const targetSession = targetSessionMap.get(mapping.targetSessionId);
    const tid = mapping.targetSessionId;
    const isReplace = payload.conflictPolicy === "replace_selected_types";
    const skipDuplicates = payload.conflictPolicy === "append_skip_duplicates";

    // Determine which resource types are enabled across ANY source for this target session
    const enabledTypes = new Set();
    for (const src of mapping.sources) {
      for (const type of RESOURCE_TYPES) {
        if (src.resources[type]?.enabled) enabledTypes.add(type);
      }
    }

    // Check safety locks for replace_selected_types
    const existingTargetQuizzes = tgtData.quizzes.get(tid) || [];
    const existingTargetAssignments = tgtData.assignments.get(tid) || [];
    if (isReplace && enabledTypes.has("quizzes")) {
      const protectedQuizzes = existingTargetQuizzes.filter((q) => Number(q.attempt_count || 0) > 0);
      if (protectedQuizzes.length > 0) {
        blockingErrors.push({
          code: "REPLACE_BLOCKED_QUIZ_ATTEMPTS",
          targetSessionId: tid,
          message: `Không thể thay thế Quiz ở buổi "${targetSession.title}" vì đã có học viên làm bài (${protectedQuizzes.map((q) => q.title).join(", ")}). Hãy chuyển sang chế độ "Bổ sung & bỏ qua trùng".`,
        });
      }
    }
    if (isReplace && enabledTypes.has("assignments")) {
      const protectedAssignments = existingTargetAssignments.filter((a) => Number(a.submission_count || 0) > 0);
      if (protectedAssignments.length > 0) {
        blockingErrors.push({
          code: "REPLACE_BLOCKED_ASSIGNMENT_SUBMISSIONS",
          targetSessionId: tid,
          message: `Không thể thay thế Bài tập ở buổi "${targetSession.title}" vì đã có học viên nộp bài (${protectedAssignments.map((a) => a.title).join(", ")}).`,
        });
      }
    }

    const plan = {
      targetSession,
      importedSources: [],
      enabledTypes: [...enabledTypes],
      quizzesToCreate: [],
      quizzesSkipped: 0,
      quizzesSkippedDraft: 0,
      quizzesToReplace: isReplace && enabledTypes.has("quizzes") ? existingTargetQuizzes.length : 0,
      assignmentsToCreate: [],
      assignmentsSkipped: 0,
      assignmentsToReplace: isReplace && enabledTypes.has("assignments") ? existingTargetAssignments.length : 0,
      vocabulariesToCreate: [],
      vocabulariesSkipped: 0,
      vocabulariesToReplace: isReplace && enabledTypes.has("vocabularies") ? (tgtData.vocabularies.get(tid) || []).length : 0,
      formulasToCreate: [],
      formulasSkipped: 0,
      formulasToReplace: isReplace && enabledTypes.has("formulas") ? (tgtData.formulas.get(tid) || []).length : 0,
      filesToAttach: [],
      filesSkipped: 0,
      filesToReplace: isReplace && enabledTypes.has("files") ? (tgtData.files.get(tid) || []).length : 0,
      theoriesToMerge: [],
      theoryAction: "none", // none | insert | update | skip
      videosToCreate: [],
      videosSkipped: 0,
      videosToReplace: isReplace && enabledTypes.has("videos") ? (tgtData.videos.get(tid) || []).length : 0,
      chapterSync: null,
    };

    // Track pre-existing target quizzes/assignments separately from distinct source items
    // in the same import batch so merging 2+ old sessions (or 1 old session with 2 same-title
    // quizzes) NEVER silently drops the 2nd selected quiz/assignment!
    const preExistingTargetQuizzesByTitle = new Map();
    if (!isReplace) {
      for (const existingQuiz of existingTargetQuizzes) {
        const key = normalizeKey(existingQuiz.title);
        const list = preExistingTargetQuizzesByTitle.get(key) || [];
        list.push(existingQuiz);
        preExistingTargetQuizzesByTitle.set(key, list);
      }
    }
    const seenSourceQuizIds = new Set();

    const preExistingTargetAssignmentTitles = new Set(
      isReplace ? [] : existingTargetAssignments.map((a) => normalizeKey(a.title)),
    );
    const seenSourceAssignmentIds = new Set();

    const existingVocabKeys = new Set(
      isReplace ? [] : (tgtData.vocabularies.get(tid) || []).map((v) => `${normalizeKey(v.term)}||${normalizeKey(v.topic)}`),
    );
    const existingFormulaKeys = new Set(
      isReplace ? [] : (tgtData.formulas.get(tid) || []).map((f) => `${normalizeKey(f.name_vi)}||${String(f.latex_expression || "").trim()}`),
    );
    const existingFileIds = new Set(
      isReplace ? [] : (tgtData.files.get(tid) || []).map((f) => Number(f.file_id)),
    );
    const existingVideoAssetIds = new Set(
      isReplace ? [] : (tgtData.videos.get(tid) || []).map((v) => Number(v.video_asset_id)),
    );

    // Collect items across all mapped sources (handles both 1->1 and N->1 seamlessly!)
    for (const srcEntry of mapping.sources) {
      const sid = srcEntry.sourceSessionId;
      const sourceSession = sourceSessionMap.get(sid);
      const resCfg = srcEntry.resources;
      const items = {};
      plan.importedSources.push({ sourceSessionId: sid, title: sourceSession.title, items });
      const note = (type, id, title) => {
        (items[type] ??= []).push({ id: Number(id), title: title || `#${id}` });
      };

      if (resCfg.quizzes?.enabled) {
        const all = srcData.quizzes.get(sid) || [];
        const idSet = resCfg.quizzes.itemIds ? new Set(resCfg.quizzes.itemIds) : null;
        for (const q of all) {
          const sourceQuizId = Number(q.id);
          if (idSet && !idSet.has(sourceQuizId)) continue;
          if (seenSourceQuizIds.has(sourceQuizId)) continue;
          const resolved = resolveQuizConfiguration(q, sourceSession, targetSession, payload.quizOptions);
          const key = normalizeKey(resolved.title);
          const preExistingMatches = preExistingTargetQuizzesByTitle.get(key) || [];
          if (skipDuplicates && preExistingMatches.length > 0) {
            plan.quizzesSkipped += 1;
            const hasDraftMatch = preExistingMatches.some((item) => String(item.status || "").toUpperCase() === "DRAFT");
            if (hasDraftMatch) {
              plan.quizzesSkippedDraft += 1;
              warnings.push({
                code: "EXISTING_TARGET_QUIZ_IS_DRAFT",
                targetSessionId: tid,
                sourceQuizId,
                message: `Quiz "${resolved.title}" đã tồn tại ở buổi "${targetSession.title}" dưới dạng Nháp (DRAFT) nên bị bỏ qua — học viên sẽ chưa thấy cho tới khi bạn Công bố Quiz đó hoặc chọn chế độ "Thay thế các loại đã chọn".`,
              });
            }
            continue;
          }
          if (resolved.scheduleError) {
            blockingErrors.push({
              code: "INVALID_QUIZ_SCHEDULE",
              targetSessionId: tid,
              sourceQuizId,
              message: resolved.scheduleError,
            });
          }
          if (resolved.status === "PUBLISHED") {
            const closeTs = (resolved.availableUntil || resolved.dueDate)?.getTime() || null;
            if (closeTs && closeTs <= Date.now()) {
              warnings.push({
                code: "QUIZ_SCHEDULE_IN_PAST",
                targetSessionId: tid,
                sourceQuizId,
                message: `Quiz "${resolved.title}" đang có hạn đóng (${formatVnDateTime(closeTs)}) nằm trong quá khứ — hãy chọn chế độ đặt lịch mới để học viên làm được bài.`,
              });
            } else if (!closeTs && resolved.activityScope === "homework") {
              warnings.push({
                code: "QUIZ_NO_DEADLINE",
                targetSessionId: tid,
                sourceQuizId,
                message: `Quiz "${resolved.title}" được công bố nhưng chưa đặt hạn nộp (nên đặt lịch đóng để hệ thống tự gửi nhắc hạn 12h và báo cáo kết quả cho giảng viên).`,
              });
            }
          }
          seenSourceQuizIds.add(sourceQuizId);
          plan.quizzesToCreate.push({ quiz: q, sourceSession, resolved });
          note("quizzes", q.id, resolved.title);
        }
      }

      if (resCfg.assignments?.enabled) {
        const all = srcData.assignments.get(sid) || [];
        const idSet = resCfg.assignments.itemIds ? new Set(resCfg.assignments.itemIds) : null;
        for (const a of all) {
          const sourceAssignmentId = Number(a.id);
          if (idSet && !idSet.has(sourceAssignmentId)) continue;
          if (seenSourceAssignmentIds.has(sourceAssignmentId)) continue;
          const key = normalizeKey(a.title);
          if (skipDuplicates && preExistingTargetAssignmentTitles.has(key)) {
            plan.assignmentsSkipped += 1;
            continue;
          }
          seenSourceAssignmentIds.add(sourceAssignmentId);
          plan.assignmentsToCreate.push({ assignment: a, sourceSession });
          note("assignments", a.id, a.title);
        }
      }

      if (resCfg.vocabularies?.enabled) {
        const all = srcData.vocabularies.get(sid) || [];
        const idSet = resCfg.vocabularies.itemIds ? new Set(resCfg.vocabularies.itemIds) : null;
        const topicSet = resCfg.vocabularies.topics && resCfg.vocabularies.topics.length > 0
          ? new Set(resCfg.vocabularies.topics.map((t) => normalizeKey(t)))
          : null;
        for (const v of all) {
          if (idSet && !idSet.has(Number(v.id))) continue;
          if (topicSet) {
            const vTopic = normalizeKey(v.topic || "Chung");
            if (!topicSet.has(vTopic)) continue;
          }
          const key = `${normalizeKey(v.term)}||${normalizeKey(v.topic)}`;
          if (skipDuplicates && existingVocabKeys.has(key)) {
            plan.vocabulariesSkipped += 1;
            continue;
          }
          existingVocabKeys.add(key);
          plan.vocabulariesToCreate.push(v);
          note("vocabularies", v.id, v.term);
        }
      }

      if (resCfg.formulas?.enabled) {
        const all = srcData.formulas.get(sid) || [];
        const idSet = resCfg.formulas.itemIds ? new Set(resCfg.formulas.itemIds) : null;
        for (const f of all) {
          if (idSet && !idSet.has(Number(f.id))) continue;
          const key = `${normalizeKey(f.name_vi)}||${String(f.latex_expression || "").trim()}`;
          if (skipDuplicates && existingFormulaKeys.has(key)) {
            plan.formulasSkipped += 1;
            continue;
          }
          existingFormulaKeys.add(key);
          plan.formulasToCreate.push(f);
          note("formulas", f.id, f.name_vi || f.name_zh);
        }
      }

      if (resCfg.files?.enabled) {
        const all = srcData.files.get(sid) || [];
        const idSet = resCfg.files.itemIds ? new Set(resCfg.files.itemIds) : null;
        for (const f of all) {
          const fid = Number(f.file_id);
          if (idSet && !idSet.has(fid)) continue;
          if (existingFileIds.has(fid)) {
            plan.filesSkipped += 1;
            continue;
          }
          existingFileIds.add(fid);
          plan.filesToAttach.push(f);
          note("files", f.file_id, f.original_name);
        }
      }

      if (resCfg.theory?.enabled) {
        const th = srcData.theory.get(sid);
        const idSet = resCfg.theory.itemIds ? new Set(resCfg.theory.itemIds) : null;
        if (th && (!idSet || idSet.has(Number(th.id)))) {
          plan.theoriesToMerge.push(th);
          note("theory", th.id, th.title || sourceSession.title);
        }
      }

      if (resCfg.videos?.enabled) {
        const all = srcData.videos.get(sid) || [];
        const idSet = resCfg.videos.itemIds ? new Set(resCfg.videos.itemIds) : null;
        for (const v of all) {
          if (idSet && !idSet.has(Number(v.id))) continue;
          const assetId = Number(v.video_asset_id);
          if (skipDuplicates && existingVideoAssetIds.has(assetId)) {
            plan.videosSkipped += 1;
            continue;
          }
          existingVideoAssetIds.add(assetId);
          plan.videosToCreate.push(v);
          note("videos", v.id, v.title);
        }
      }
    }

    // Theory action resolution
    if (plan.theoriesToMerge.length > 0) {
      const existingTheory = tgtData.theory.get(tid);
      if (!existingTheory) {
        plan.theoryAction = "insert";
        totals.theory.create += 1;
      } else if (skipDuplicates) {
        plan.theoryAction = "skip";
        for (const source of plan.importedSources) delete source.items.theory;
        totals.theory.skip += 1;
      } else {
        plan.theoryAction = isReplace ? "replace" : "append";
        totals.theory.update += 1;
      }
    }

    // Optional chapter sync resolution
    if (payload.syncChapters) {
      const firstSrc = sourceSessionMap.get(mapping.sources[0].sourceSessionId);
      const desiredChapterTitle = (firstSrc && !firstSrc.chapter_is_default && firstSrc.chapter_title)
        ? firstSrc.chapter_title.trim()
        : String(targetSession.title || "").trim();
      if (desiredChapterTitle) {
        const key = normalizeKey(desiredChapterTitle);
        const needsCreate = !existingChapterTitles.has(key) && !plannedNewChapterTitles.has(key);
        if (needsCreate) {
          plannedNewChapterTitles.add(key);
          totals.chapters.create += 1;
        }
        totals.chapters.assign += 1;
        plan.chapterSync = {
          title: desiredChapterTitle,
          description: firstSrc?.chapter_description || "",
          objectives: firstSrc?.chapter_objectives || "",
        };
      }
    }

    totals.quizzes.create += plan.quizzesToCreate.length;
    totals.quizzes.skip += plan.quizzesSkipped;
    totals.quizzes.skippedDraft += plan.quizzesSkippedDraft;
    totals.quizzes.replace += plan.quizzesToReplace;
    totals.quizzes.published += plan.quizzesToCreate.filter((item) => item.resolved.status === "PUBLISHED").length;
    totals.quizzes.draft += plan.quizzesToCreate.filter((item) => item.resolved.status === "DRAFT").length;
    totals.quizzes.questions += plan.quizzesToCreate.reduce((acc, item) => acc + Number(item.quiz.question_count || 0), 0);

    totals.assignments.create += plan.assignmentsToCreate.length;
    totals.assignments.skip += plan.assignmentsSkipped;
    totals.assignments.replace += plan.assignmentsToReplace;

    totals.vocabularies.create += plan.vocabulariesToCreate.length;
    totals.vocabularies.skip += plan.vocabulariesSkipped;
    totals.vocabularies.replace += plan.vocabulariesToReplace;

    totals.formulas.create += plan.formulasToCreate.length;
    totals.formulas.skip += plan.formulasSkipped;
    totals.formulas.replace += plan.formulasToReplace;

    totals.files.create += plan.filesToAttach.length;
    totals.files.skip += plan.filesSkipped;
    totals.files.replace += plan.filesToReplace;

    totals.videos.create += plan.videosToCreate.length;
    totals.videos.skip += plan.videosSkipped;
    totals.videos.replace += plan.videosToReplace;

    sessionPlans.push(plan);
  }

  return {
    payload,
    sourceClass,
    targetClass,
    sessionPlans,
    tgtData,
    totals,
    warnings,
    blockingErrors,
  };
};

// ───────────────────────────────────────────────────────────────
// 3. Dry-Run Preview
// ───────────────────────────────────────────────────────────────
export const previewContentReuse = async (db, { targetClassId, payload }) => {
  const plan = await loadExecutionPlan(db, targetClassId, payload);

  let studentCount = 0;
  let teacherCount = 0;
  const enrollTblRes = await db.query("SELECT to_regclass('public.class_enrollments') AS tbl");
  if (enrollTblRes.rows[0]?.tbl) {
    const stuRes = await db.query(
      `SELECT COUNT(DISTINCT user_id)::int AS cnt FROM class_enrollments WHERE live_class_id = $1 AND status = 'active'`,
      [targetClassId],
    );
    studentCount = Number(stuRes.rows[0]?.cnt || 0);
  }
  const teaRes = await db.query(
    `SELECT COUNT(DISTINCT uid)::int AS cnt FROM (
       SELECT instructor_id AS uid FROM live_classes WHERE id = $1 AND instructor_id IS NOT NULL
       UNION
       SELECT teacher_id AS uid FROM class_teachers WHERE live_class_id = $1 AND status = 'active'
     ) t`,
    [targetClassId],
  );
  teacherCount = Number(teaRes.rows[0]?.cnt || 0);

  const publishedQuizzesCount = plan.sessionPlans.reduce(
    (sum, sp) => sum + sp.quizzesToCreate.filter((item) => item.resolved.status === "PUBLISHED").length,
    0,
  );

  return {
    canExecute: plan.blockingErrors.length === 0,
    sourceClass: { id: Number(plan.sourceClass.id), title: plan.sourceClass.title },
    targetClass: { id: Number(plan.targetClass.id), title: plan.targetClass.title },
    conflictPolicy: plan.payload.conflictPolicy,
    quizOptions: plan.payload.quizOptions,
    syncChapters: plan.payload.syncChapters,
    totals: {
      ...plan.totals,
      quizzes: {
        ...plan.totals.quizzes,
        published: publishedQuizzesCount,
      },
    },
    estimatedNotifications: {
      publishedQuizzes: publishedQuizzesCount,
      willNotifyStudents: Boolean(plan.payload.quizOptions.notifyStudents && (publishedQuizzesCount > 0 || plan.totals.assignments.create > 0)),
      willNotifyTeachers: Boolean(plan.payload.quizOptions.notifyTeachers && publishedQuizzesCount > 0),
      studentCount,
      teacherCount,
    },
    warnings: plan.warnings,
    blockingErrors: plan.blockingErrors,
    sessions: plan.sessionPlans.map((sp) => ({
      targetSessionId: Number(sp.targetSession.id),
      targetSessionTitle: sp.targetSession.title,
      quizzes: {
        create: sp.quizzesToCreate.length,
        skip: sp.quizzesSkipped,
        replace: sp.quizzesToReplace,
        items: sp.quizzesToCreate.map(({ quiz, resolved }) => ({
          sourceQuizId: Number(quiz.id),
          title: resolved.title,
          status: resolved.status,
          activityScope: resolved.activityScope,
          attemptLimit: resolved.attemptLimit,
          attemptScorePolicy: resolved.attemptScorePolicy,
          durationMinutes: resolved.durationMinutes,
          passingScore: resolved.passingScore,
          reviewPolicy: resolved.reviewPolicy,
          shuffleQuestions: resolved.shuffleQuestions,
          availableFrom: resolved.availableFrom?.toISOString() || null,
          availableUntil: resolved.availableUntil?.toISOString() || null,
          dueDate: resolved.dueDate?.toISOString() || null,
          questionCount: Number(quiz.question_count || 0),
        })),
      },
      assignments: { create: sp.assignmentsToCreate.length, skip: sp.assignmentsSkipped, replace: sp.assignmentsToReplace },
      vocabularies: { create: sp.vocabulariesToCreate.length, skip: sp.vocabulariesSkipped, replace: sp.vocabulariesToReplace },
      formulas: { create: sp.formulasToCreate.length, skip: sp.formulasSkipped, replace: sp.formulasToReplace },
      files: { create: sp.filesToAttach.length, skip: sp.filesSkipped, replace: sp.filesToReplace },
      theory: { action: sp.theoryAction },
      videos: { create: sp.videosToCreate.length, skip: sp.videosSkipped, replace: sp.videosToReplace },
      chapterTitle: sp.chapterSync?.title || null,
    })),
  };
};

// ───────────────────────────────────────────────────────────────
// Helper: merge multiple learning_unit_theory rows for N -> 1
// ───────────────────────────────────────────────────────────────
const mergeTheories = (theories, existing = null, mode = "insert") => {
  const list = mode === "append" && existing ? [existing, ...theories] : theories;
  const titles = [...new Set(list.map((t) => String(t.title || "").trim()).filter(Boolean))];
  const htmlParts = list.map((t) => String(t.content_html || "").trim()).filter(Boolean);
  const summaryParts = list.map((t) => String(t.summary || "").trim()).filter(Boolean);
  const transcriptParts = list.map((t) => String(t.transcript || "").trim()).filter(Boolean);
  const keyTakeaways = [];
  const seenTakeaway = new Set();
  for (const t of list) {
    const arr = Array.isArray(t.key_takeaways) ? t.key_takeaways : [];
    for (const item of arr) {
      const k = typeof item === "string" ? item.trim() : JSON.stringify(item);
      if (k && !seenTakeaway.has(k)) {
        seenTakeaway.add(k);
        keyTakeaways.push(item);
      }
    }
  }
  const timestamps = [];
  for (const t of list) {
    if (Array.isArray(t.timestamps_json)) timestamps.push(...t.timestamps_json);
  }

  return {
    title: titles.join(" + ").slice(0, 255) || null,
    content_html: htmlParts.join("\n<hr />\n") || null,
    summary: summaryParts.join("\n\n") || null,
    key_takeaways: keyTakeaways,
    transcript: transcriptParts.join("\n\n") || null,
    timestamps_json: timestamps,
  };
};

// ───────────────────────────────────────────────────────────────
// 4. Execute Content Reuse (Single Transaction + Idempotent + Undoable)
// ───────────────────────────────────────────────────────────────
export const executeContentReuse = async (client, { targetClassId, payload, actorId = null }) => {
  const normalized = normalizeReuseRequestPayload(payload);

  // Idempotency check
  const existingJobRes = await client.query(
    `SELECT id, operation_key, summary_json, status, created_at
     FROM class_content_import_jobs
     WHERE operation_key = $1`,
    [normalized.operationKey],
  );
  if (existingJobRes.rows[0]) {
    return {
      idempotent: true,
      jobId: Number(existingJobRes.rows[0].id),
      operationKey: existingJobRes.rows[0].operation_key,
      status: existingJobRes.rows[0].status,
      summary: existingJobRes.rows[0].summary_json,
      createdAt: existingJobRes.rows[0].created_at,
    };
  }

  const plan = await loadExecutionPlan(client, targetClassId, normalized);
  if (plan.blockingErrors.length > 0) {
    throw new ContentReuseError(
      409,
      plan.blockingErrors[0].code,
      plan.blockingErrors[0].message,
      { blockingErrors: plan.blockingErrors },
    );
  }

  const manifest = {
    sessionImports: Object.fromEntries(plan.sessionPlans.map(sp => [
      sp.targetSession.id, sp.importedSources.filter(source => Object.keys(source.items).length),
    ])),
    quizIds: [],
    assignmentIds: [],
    vocabIds: [],
    formulaIds: [],
    insertedPlacementIds: [],
    restoredPlacementIds: [],
    insertedTheoryIds: [],
    updatedTheories: [],
    videoIds: [],
    createdChapterIds: [],
    previousSessionChapters: [],
    replaceUsed: normalized.conflictPolicy === "replace_selected_types",
  };
  const createdQuizzes = [];
  const createdAssignments = [];

  const targetCourseId = plan.targetClass.course_id || null;
  const targetInstructorId = actorId || plan.targetClass.instructor_id || null;

  // Build chapter lookup for syncChapters
  const chapterByNormalizedTitle = new Map();
  let maxChapterPosition = 0;
  for (const ch of plan.tgtData.chapters) {
    if (Number(ch.position) > maxChapterPosition) maxChapterPosition = Number(ch.position);
    if (!ch.is_system_default) {
      chapterByNormalizedTitle.set(normalizeKey(ch.title), Number(ch.id));
    }
  }

  for (const sp of plan.sessionPlans) {
    const tid = Number(sp.targetSession.id);
    const isReplace = normalized.conflictPolicy === "replace_selected_types";
    const enabledSet = new Set(sp.enabledTypes);

    // ── A. Optional Replace Phase (safe — already guarded against student attempts/submissions) ──
    if (isReplace) {
      if (enabledSet.has("quizzes")) {
        await client.query(
          `DELETE FROM quizzes
           WHERE class_session_id = $1 AND live_class_id = $2`,
          [tid, targetClassId],
        );
      }
      if (enabledSet.has("assignments")) {
        await client.query(
          `DELETE FROM assignments
           WHERE class_session_id = $1 AND live_class_id = $2`,
          [tid, targetClassId],
        );
      }
      if (enabledSet.has("vocabularies")) {
        await client.query(
          `DELETE FROM session_vocabularies
           WHERE session_id = $1 AND class_id = $2`,
          [tid, targetClassId],
        );
      }
      if (enabledSet.has("formulas")) {
        await client.query(
          `DELETE FROM session_formulas
           WHERE session_id = $1 AND class_id = $2`,
          [tid, targetClassId],
        );
      }
      if (enabledSet.has("files")) {
        await client.query(
          `UPDATE lms_learning_file_placements
           SET deleted_at = NOW(), updated_at = NOW()
           WHERE class_session_id = $1 AND live_class_id = $2 AND deleted_at IS NULL`,
          [tid, targetClassId],
        );
      }
      if (enabledSet.has("videos")) {
        await client.query(
          `DELETE FROM class_session_videos
           WHERE class_session_id = $1`,
          [tid],
        );
      }
    }

    // ── B. Deep-Clone Quizzes (+ question_groups + questions) ──
    for (const { quiz: q, resolved } of sp.quizzesToCreate) {
      const newQuizRes = await client.query(
        `INSERT INTO quizzes (
           title, course_id, lesson_id, duration_minutes, passing_score,
           description, status, shuffle_questions, instructor_id,
           paper_file_id, solution_file_id, live_class_id, class_session_id,
           activity_scope, due_date, attempt_limit, available_from, available_until,
           review_policy, attempt_score_policy, recording_curriculum_unit_override_id
         )
         VALUES (
           $1, $2, NULL, $3, $4,
           $5, $6, $7, $8,
           $9, $10, $11, $12,
           $13, $14, $15, $16, $17,
           $18, $19, NULL
         )
         RETURNING id`,
        [
          resolved.title,
          targetCourseId,
          resolved.durationMinutes,
          resolved.passingScore,
          q.description ?? null,
          resolved.status,
          Boolean(resolved.shuffleQuestions),
          targetInstructorId,
          q.paper_file_id ?? null,
          q.solution_file_id ?? null,
          targetClassId,
          tid,
          resolved.activityScope,
          resolved.dueDate,
          resolved.attemptLimit,
          resolved.availableFrom,
          resolved.availableUntil,
          resolved.reviewPolicy,
          resolved.attemptScorePolicy,
        ],
      );
      const newQuizId = Number(newQuizRes.rows[0].id);
      manifest.quizIds.push(newQuizId);
      createdQuizzes.push({
        id: newQuizId,
        title: resolved.title,
        description: q.description ?? "",
        status: resolved.status,
        activityScope: resolved.activityScope,
        durationMinutes: resolved.durationMinutes,
        passingScore: resolved.passingScore,
        attemptLimit: resolved.attemptLimit,
        attemptScorePolicy: resolved.attemptScorePolicy,
        reviewPolicy: resolved.reviewPolicy,
        availableFrom: resolved.availableFrom?.toISOString() || null,
        availableUntil: resolved.availableUntil?.toISOString() || null,
        dueDate: resolved.dueDate?.toISOString() || null,
        questionCount: Number(q.question_count || 0),
        courseId: targetCourseId ? Number(targetCourseId) : null,
        liveClassId: Number(targetClassId),
        classSessionId: tid,
        sessionTitle: sp.targetSession.title,
      });

      // Clone question groups and maintain old -> new group_id mapping
      const groupsRes = await client.query(
        `SELECT * FROM quiz_question_groups WHERE quiz_id = $1 ORDER BY sort_order ASC, id ASC`,
        [q.id],
      );
      const groupIdMap = new Map();
      for (const grp of groupsRes.rows) {
        const newGrpRes = await client.query(
          `INSERT INTO quiz_question_groups (
             quiz_id, group_type, passage_text, passage_text_cn, passage_text_en,
             passage_image_url, linked_options, cloze_mode, sort_order
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
           RETURNING id`,
          [
            newQuizId,
            grp.group_type,
            grp.passage_text,
            grp.passage_text_cn ?? null,
            grp.passage_text_en ?? null,
            grp.passage_image_url ?? null,
            JSON.stringify(Array.isArray(grp.linked_options) ? grp.linked_options : []),
            grp.cloze_mode ?? null,
            grp.sort_order,
          ],
        );
        groupIdMap.set(Number(grp.id), Number(newGrpRes.rows[0].id));
      }

      // Clone questions
      const questionsRes = await client.query(
        `SELECT * FROM quiz_questions WHERE quiz_id = $1 ORDER BY sort_order ASC, id ASC`,
        [q.id],
      );
      for (const qq of questionsRes.rows) {
        const mappedGroupId = qq.group_id ? (groupIdMap.get(Number(qq.group_id)) || null) : null;
        await client.query(
          `INSERT INTO quiz_questions (
             quiz_id, question_text, question_type, options_json, correct_answer,
             explanation, points, sort_order, group_id, item_order,
             question_text_cn, question_text_en, explanation_cn, explanation_en,
             image_url, explanation_image_url, sub_question_number, ocr_metadata
           )
           VALUES (
             $1, $2, $3, $4::jsonb, $5,
             $6, $7, $8, $9, $10,
             $11, $12, $13, $14,
             $15, $16, $17, $18::jsonb
           )`,
          [
            newQuizId,
            qq.question_text,
            qq.question_type,
            qq.options_json === null || qq.options_json === undefined ? null : JSON.stringify(qq.options_json),
            qq.correct_answer ?? null,
            qq.explanation ?? null,
            qq.points,
            qq.sort_order,
            mappedGroupId,
            qq.item_order ?? null,
            qq.question_text_cn ?? null,
            qq.question_text_en ?? null,
            qq.explanation_cn ?? null,
            qq.explanation_en ?? null,
            qq.image_url ?? null,
            qq.explanation_image_url ?? null,
            qq.sub_question_number ?? null,
            JSON.stringify(qq.ocr_metadata && typeof qq.ocr_metadata === "object" && !Array.isArray(qq.ocr_metadata) ? qq.ocr_metadata : {}),
          ],
        );
      }
    }

    // ── C. Deep-Clone Assignments (+ assignment_rubrics) ──
    for (const { assignment: a, sourceSession } of sp.assignmentsToCreate) {
      const dueDate = computeAssignmentDueDate(
        a,
        sourceSession,
        sp.targetSession,
        normalized.assignmentOptions,
      );
      const newAssignRes = await client.query(
        `INSERT INTO assignments (
           title, course_id, live_class_id, instructor_id, description,
           max_score, due_date, attachment_url, assignment_type, class_session_id, lesson_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL)
         RETURNING id`,
        [
          a.title,
          targetCourseId,
          targetClassId,
          targetInstructorId,
          a.description ?? null,
          a.max_score,
          dueDate,
          a.attachment_url ?? null,
          a.assignment_type || "homework",
          tid,
        ],
      );
      const newAssignId = Number(newAssignRes.rows[0].id);
      manifest.assignmentIds.push(newAssignId);
      createdAssignments.push({
        id: newAssignId,
        title: a.title,
        dueDate: dueDate ? new Date(dueDate).toISOString() : null,
        classSessionId: tid,
      });

      const rubricRes = await client.query(
        `SELECT criteria_json, version FROM assignment_rubrics WHERE assignment_id = $1`,
        [a.id],
      );
      if (rubricRes.rows[0]) {
        await client.query(
          `INSERT INTO assignment_rubrics (assignment_id, criteria_json, version, created_by)
           VALUES ($1, $2::jsonb, $3, $4)`,
          [
            newAssignId,
            JSON.stringify(rubricRes.rows[0].criteria_json),
            rubricRes.rows[0].version || 1,
            actorId,
          ],
        );
      }
    }

    // ── D. Clone Vocabularies ──
    if (sp.vocabulariesToCreate.length > 0) {
      const maxOrdRes = await client.query(
        `SELECT COALESCE(MAX(order_index), -1)::int AS max_ord FROM session_vocabularies WHERE session_id = $1`,
        [tid],
      );
      let nextOrder = Number(maxOrdRes.rows[0]?.max_ord ?? -1) + 1;
      for (const v of sp.vocabulariesToCreate) {
        const ins = await client.query(
          `INSERT INTO session_vocabularies (
             session_id, class_id, term, pinyin, sino_vietnamese, meaning,
             part_of_speech, example_sentence, example_meaning, audio_url,
             order_index, created_by, updated_by, topic, lesson_id
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $13, NULL)
           RETURNING id`,
          [
            tid,
            targetClassId,
            v.term,
            v.pinyin ?? null,
            v.sino_vietnamese ?? null,
            v.meaning,
            v.part_of_speech ?? null,
            v.example_sentence ?? null,
            v.example_meaning ?? null,
            v.audio_url ?? null,
            nextOrder++,
            actorId,
            v.topic ?? "",
          ],
        );
        manifest.vocabIds.push(Number(ins.rows[0].id));
      }
    }

    // ── E. Clone Formulas ──
    if (sp.formulasToCreate.length > 0) {
      const maxOrdRes = await client.query(
        `SELECT COALESCE(MAX(order_index), -1)::int AS max_ord FROM session_formulas WHERE session_id = $1`,
        [tid],
      );
      let nextOrder = Number(maxOrdRes.rows[0]?.max_ord ?? -1) + 1;
      for (const f of sp.formulasToCreate) {
        const ins = await client.query(
          `INSERT INTO session_formulas (
             session_id, class_id, subject, chapter_name, name_vi, name_zh,
             pinyin, latex_expression, description, variables_explanation,
             conditions, example_problem, example_solution, order_index,
             created_by, updated_by, lesson_id
           )
           VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10::jsonb,
             $11, $12, $13, $14,
             $15, $15, NULL
           )
           RETURNING id`,
          [
            tid,
            targetClassId,
            f.subject,
            f.chapter_name,
            f.name_vi,
            f.name_zh ?? null,
            f.pinyin ?? null,
            f.latex_expression,
            f.description ?? null,
            JSON.stringify(Array.isArray(f.variables_explanation) ? f.variables_explanation : []),
            f.conditions ?? null,
            f.example_problem ?? null,
            f.example_solution ?? null,
            nextOrder++,
            actorId,
          ],
        );
        manifest.formulaIds.push(Number(ins.rows[0].id));
      }
    }

    // ── F. Attach Slides / Files via lms_learning_file_placements (Zero-Duplication!) ──
    if (sp.filesToAttach.length > 0) {
      const maxOrdRes = await client.query(
        `SELECT COALESCE(MAX(sort_order), -1)::int AS max_ord
         FROM lms_learning_file_placements
         WHERE live_class_id = $1 AND class_session_id = $2`,
        [targetClassId, tid],
      );
      let nextSort = Number(maxOrdRes.rows[0]?.max_ord ?? -1) + 1;
      for (const f of sp.filesToAttach) {
        const fid = Number(f.file_id);
        const existingPlc = await client.query(
          `SELECT id, deleted_at FROM lms_learning_file_placements
           WHERE file_id = $1 AND live_class_id = $2 AND class_session_id = $3`,
          [fid, targetClassId, tid],
        );
        if (existingPlc.rows[0]) {
          await client.query(
            `UPDATE lms_learning_file_placements
             SET deleted_at = NULL, visibility = $1, sort_order = $2, attached_by = $3, updated_at = NOW()
             WHERE id = $4`,
            [f.visibility || "CLASS_ONLY", nextSort++, actorId, existingPlc.rows[0].id],
          );
          manifest.restoredPlacementIds.push(Number(existingPlc.rows[0].id));
        } else {
          const ins = await client.query(
            `INSERT INTO lms_learning_file_placements (
               file_id, live_class_id, class_session_id, attached_by, visibility, sort_order
             )
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [fid, targetClassId, tid, actorId, f.visibility || "CLASS_ONLY", nextSort++],
          );
          manifest.insertedPlacementIds.push(Number(ins.rows[0].id));
        }
      }
    }

    // ── G. Clone / Merge Theory ──
    if (sp.theoryAction === "insert") {
      const merged = mergeTheories(sp.theoriesToMerge, null, "insert");
      const ins = await client.query(
        `INSERT INTO learning_unit_theory (
           class_session_id, lesson_id, title, content_html, summary,
           key_takeaways, transcript, timestamps_json
         )
         VALUES ($1, NULL, $2, $3, $4, $5::jsonb, $6, $7::jsonb)
         RETURNING id`,
        [
          tid,
          merged.title,
          merged.content_html,
          merged.summary,
          JSON.stringify(merged.key_takeaways),
          merged.transcript,
          JSON.stringify(merged.timestamps_json),
        ],
      );
      manifest.insertedTheoryIds.push(Number(ins.rows[0].id));
    } else if (sp.theoryAction === "replace" || sp.theoryAction === "append") {
      const prev = plan.tgtData.theory.get(tid);
      const merged = mergeTheories(sp.theoriesToMerge, prev, sp.theoryAction);
      manifest.updatedTheories.push({
        id: Number(prev.id),
        previous: {
          title: prev.title,
          content_html: prev.content_html,
          summary: prev.summary,
          key_takeaways: prev.key_takeaways,
          transcript: prev.transcript,
          timestamps_json: prev.timestamps_json,
        },
      });
      await client.query(
        `UPDATE learning_unit_theory
         SET title = $1, content_html = $2, summary = $3,
             key_takeaways = $4::jsonb, transcript = $5, timestamps_json = $6::jsonb,
             updated_at = NOW()
         WHERE id = $7`,
        [
          merged.title,
          merged.content_html,
          merged.summary,
          JSON.stringify(merged.key_takeaways),
          merged.transcript,
          JSON.stringify(merged.timestamps_json),
          prev.id,
        ],
      );
    }

    // ── H. Clone Session Videos (guard uq_class_session_videos_primary_session!) ──
    if (sp.videosToCreate.length > 0) {
      const curVideosRes = await client.query(
        `SELECT video_type, sort_order FROM class_session_videos WHERE class_session_id = $1`,
        [tid],
      );
      let hasPrimary = curVideosRes.rows.some((r) => r.video_type === "primary");
      let nextSort = curVideosRes.rows.reduce((m, r) => Math.max(m, Number(r.sort_order || 0)), -1) + 1;

      for (const v of sp.videosToCreate) {
        let nextType = v.video_type === "primary" ? "primary" : "supplemental";
        if (nextType === "primary" && hasPrimary) {
          nextType = "supplemental";
        }
        if (nextType === "primary") hasPrimary = true;

        const ins = await client.query(
          `INSERT INTO class_session_videos (
             class_session_id, lesson_id, video_asset_id, title, video_type,
             sort_order, is_published, published_at, available_at
           )
           VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, NULL)
           RETURNING id`,
          [
            tid,
            v.video_asset_id,
            v.title ?? null,
            nextType,
            nextSort++,
            Boolean(v.is_published),
            v.is_published ? new Date() : null,
          ],
        );
        manifest.videoIds.push(Number(ins.rows[0].id));
      }
    }

    // ── I. Optional Chapter Sync ──
    if (sp.chapterSync) {
      const normTitle = normalizeKey(sp.chapterSync.title);
      let chapterId = chapterByNormalizedTitle.get(normTitle);
      if (!chapterId) {
        maxChapterPosition += 1;
        const chIns = await client.query(
          `INSERT INTO class_chapters (
             live_class_id, title, description, objectives, position,
             is_system_default, created_by, updated_by
           )
           VALUES ($1, $2, $3, $4, $5, FALSE, $6, $6)
           RETURNING id`,
          [
            targetClassId,
            sp.chapterSync.title,
            sp.chapterSync.description || "",
            sp.chapterSync.objectives || "",
            maxChapterPosition,
            actorId,
          ],
        );
        chapterId = Number(chIns.rows[0].id);
        chapterByNormalizedTitle.set(normTitle, chapterId);
        manifest.createdChapterIds.push(chapterId);
      }

      if (Number(sp.targetSession.chapter_id) !== chapterId) {
        manifest.previousSessionChapters.push({
          sessionId: tid,
          previousChapterId: sp.targetSession.chapter_id ? Number(sp.targetSession.chapter_id) : null,
        });
        await client.query(
          `UPDATE class_sessions
           SET chapter_id = $1, version = version + 1, updated_at = NOW()
           WHERE id = $2`,
          [chapterId, tid],
        );
      }
    }
  }

  const jobRes = await client.query(
    `INSERT INTO class_content_import_jobs (
       operation_key, source_live_class_id, target_live_class_id, actor_id,
       mode, conflict_policy, request_payload, summary_json, created_manifest, status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, 'completed')
     RETURNING id, operation_key, status, summary_json, created_at`,
    [
      normalized.operationKey,
      normalized.sourceClassId,
      targetClassId,
      actorId,
      normalized.mode,
      normalized.conflictPolicy,
      JSON.stringify(normalized),
      JSON.stringify(plan.totals),
      JSON.stringify(manifest),
    ],
  );
  const job = jobRes.rows[0];

  const hasAuditRes = await client.query("SELECT to_regclass('public.audit_events') AS tbl");
  if (hasAuditRes.rows[0]?.tbl) {
    await recordAuditEvent({
      db: client,
      actorId,
      action: "class_content_reuse.execute",
      entityType: "live_class",
      entityId: targetClassId,
      afterState: {
        jobId: Number(job.id),
        sourceClassId: normalized.sourceClassId,
        mode: normalized.mode,
        conflictPolicy: normalized.conflictPolicy,
        summary: plan.totals,
      },
      metadata: {
        operationKey: normalized.operationKey,
        mappedTargetSessions: normalized.mappings.length,
      },
    });
  }

  return {
    idempotent: false,
    jobId: Number(job.id),
    operationKey: job.operation_key,
    status: job.status,
    summary: job.summary_json,
    warnings: plan.warnings,
    createdAt: job.created_at,
    _createdQuizzes: createdQuizzes,
    _createdAssignments: createdAssignments,
    _quizOptions: normalized.quizOptions,
  };
};

// ───────────────────────────────────────────────────────────────
// 4B. Post-Commit Notifications & Emails (Students + Teachers)
// Matches normal quiz publishing + adds teacher notification/email
// ───────────────────────────────────────────────────────────────
const escapeHtml = (value = "") => String(value || "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

export const deliverReusedContentNotifications = async (db, {
  targetClassId,
  jobId,
  actorId = null,
  createdQuizzes = [],
  createdAssignments = [],
  quizOptions = {},
  broadcastToClassFn = broadcastToClass,
  createNotificationFn = createNotification,
  homeworkQuizNotifierFn = notifyHomeworkQuizPublished,
  assignmentNotifierFn = notifyAssignmentPublished,
  homeworkEmailSenderFn = sendHomeworkAssignedEmail,
  notificationEmailSenderFn = sendNotificationEmail,
} = {}) => {
  const publishedQuizzes = (createdQuizzes || []).filter((q) => q.status === "PUBLISHED");
  const notifyStudents = quizOptions?.notifyStudents !== false;
  const notifyTeachers = quizOptions?.notifyTeachers !== false;

  const stats = {
    publishedQuizCount: publishedQuizzes.length,
    studentInAppCount: 0,
    studentEmailCount: 0,
    teacherInAppCount: 0,
    teacherEmailCount: 0,
    assignmentNotifiedCount: 0,
  };

  if (publishedQuizzes.length === 0 && (createdAssignments || []).length === 0) {
    return stats;
  }

  const classMetaRes = await db.query(
    `SELECT lc.id, lc.title AS class_title, lc.course_id, lc.instructor_id,
            lc.teacher_display_name,
            COALESCE(c.title, c.name) AS course_title,
            u.username AS instructor_username
     FROM live_classes lc
     LEFT JOIN courses c ON c.id = lc.course_id
     LEFT JOIN users u ON u.id = lc.instructor_id
     WHERE lc.id = $1`,
    [targetClassId],
  );
  const classMeta = classMetaRes.rows[0] || { id: targetClassId, class_title: `Lớp #${targetClassId}` };
  const frontendUrl = getEffectiveFrontendUrl();
  const instructorName = classMeta.teacher_display_name || classMeta.instructor_username || null;

  const loadEligibleClassStudents = async () => {
    const enrollTblRes = await db.query("SELECT to_regclass('public.class_enrollments') AS tbl");
    if (!enrollTblRes.rows[0]?.tbl) return [];
    const stuRes = await db.query(
      `SELECT DISTINCT u.id AS user_id, u.email,
              COALESCE(NULLIF(sp.full_name, ''), u.username, u.email) AS display_name,
              u.username
       FROM class_enrollments ce
       JOIN live_classes lc ON lc.id = ce.live_class_id
       LEFT JOIN courses c ON c.id = lc.course_id
       JOIN users u ON u.id = ce.user_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       WHERE ce.live_class_id = $1
         AND ce.status = 'active'
         AND COALESCE(ce.is_internal_test, FALSE) = FALSE
         AND COALESCE(u.is_internal_test_account, FALSE) = FALSE
         AND COALESCE(u.is_locked, FALSE) = FALSE
         AND u.email IS NOT NULL AND TRIM(u.email) <> ''
         AND (
           COALESCE(c.is_management_managed, FALSE) = FALSE
           OR EXISTS (
             SELECT 1 FROM lms_access_grants g
             WHERE g.user_id = u.id AND g.course_id = lc.course_id
               AND g.access_status = 'active' AND g.valid_from <= NOW()
               AND (g.valid_until IS NULL OR g.valid_until > NOW())
           )
         )`,
      [targetClassId],
    );
    return stuRes.rows.filter((s) => isDeliverableEmail(s.email));
  };

  // ── 1. Student Notifications & Emails for Published Quizzes ──
  if (notifyStudents && publishedQuizzes.length > 0) {
    for (const q of publishedQuizzes) {
      const deadlineText = q.dueDate || q.availableUntil
        ? formatVnDateTime(q.dueDate || q.availableUntil)
        : "";
      const created = await broadcastToClassFn({
        liveClassId: targetClassId,
        title: `Quiz mới: ${q.title}`,
        message: q.activityScope === "homework"
          ? `Bạn có bài tập về nhà mới${deadlineText ? `. Hạn nộp: ${deadlineText}.` : "."}`
          : `Bài kiểm tra tại buổi học đã sẵn sàng${deadlineText ? `. Đóng lúc: ${deadlineText}.` : "."}`,
        eventType: "quiz.published",
        linkUrl: `/lms/quiz/${q.id}`,
        data: {
          quizId: q.id,
          courseId: q.courseId,
          liveClassId: targetClassId,
          classSessionId: q.classSessionId,
          activityScope: q.activityScope,
        },
        actorId,
        dedupePrefix: `quiz:${q.id}:published`,
      }).catch((err) => {
        console.error("[classContentReuse] broadcastToClass warning:", err?.message || err);
        return [];
      });
      stats.studentInAppCount += Array.isArray(created) ? created.length : 0;
    }

    // Student Emails: 1..3 quizzes -> exact per-quiz Brevo homework card; >3 -> 1 clean consolidated digest email per student
    if (publishedQuizzes.length <= 3) {
      for (const q of publishedQuizzes) {
        if (q.activityScope === "homework") {
          const emailRes = await homeworkQuizNotifierFn({
            quizId: q.id,
            actorId,
            db,
            emailSender: homeworkEmailSenderFn,
            triggerSource: "reuse",
            category: "content_reuse",
            reasonLabel: "Tái sử dụng và công bố Quiz về nhà từ lớp cũ",
          }).catch((err) => {
            console.error("[classContentReuse] homeworkQuizNotifier warning:", err?.message || err);
            return { emailed: 0 };
          });
          stats.studentEmailCount += Number(emailRes?.emailed || 0);
        } else {
          // Session quiz published via reuse: email eligible enrolled students too
          const students = await loadEligibleClassStudents();
          const actionUrl = `${frontendUrl}/lms/quiz/${q.id}`;
          await runWithConcurrency(students, 5, async (stu) => {
            try {
              const delivery = await homeworkEmailSenderFn(
                {
                  email: stu.email,
                  username: stu.display_name || stu.username || stu.email,
                  homeworkKind: "quiz",
                  assignmentType: "quiz",
                  title: q.title,
                  description: q.description || "",
                  dueDate: q.dueDate || q.availableUntil || null,
                  classTitle: classMeta.class_title,
                  courseTitle: classMeta.course_title || null,
                  sessionTitle: q.sessionTitle || null,
                  instructorName,
                  durationMinutes: q.durationMinutes,
                  attemptLimit: q.attemptLimit,
                  passingScore: q.passingScore,
                  actionUrl,
                },
                {
                  category: "content_reuse",
                  eventType: "quiz.reused_published",
                  triggerSource: "reuse",
                  recipientUserId: stu.user_id,
                  recipientRole: "student",
                  liveClassId: targetClassId,
                  classTitle: classMeta.class_title,
                  courseId: classMeta.course_id || null,
                  courseTitle: classMeta.course_title || null,
                  classSessionId: q.classSessionId || null,
                  sessionTitle: q.sessionTitle || null,
                  entityType: "quiz",
                  entityId: q.id,
                  entityTitle: q.title,
                  actionUrl,
                  actorUserId: actorId,
                  reasonLabel: "Tái sử dụng và công bố Quiz buổi học từ lớp cũ",
                  metadata: { jobId },
                },
              );
              if (isRealDeliverySuccess(delivery)) stats.studentEmailCount += 1;
            } catch (err) {
              console.error(`[classContentReuse] session quiz email failed for ${stu.email}:`, err?.message || err);
            }
          });
        }
      }
    } else {
      // Consolidated digest email per active eligible student when > 3 quizzes are published in one batch
      const students = await loadEligibleClassStudents();
      const listHtml = publishedQuizzes
        .map((q) => {
          const closeText = q.dueDate || q.availableUntil ? formatVnDateTime(q.dueDate || q.availableUntil) : "Không giới hạn";
          return `<li><strong>${escapeHtml(q.title)}</strong> (${escapeHtml(q.sessionTitle || "")}) — ${q.durationMinutes} phút · tối đa ${q.attemptLimit} lượt · Hạn: <strong>${escapeHtml(closeText)}</strong> — <a href="${frontendUrl}/lms/quiz/${q.id}">Mở làm bài</a></li>`;
        })
        .join("");
      const digestHtml = `Lớp <strong>${escapeHtml(classMeta.class_title)}</strong> vừa mở <strong>${publishedQuizzes.length} bài Quiz mới</strong>:<ul style="margin:12px 0;padding-left:18px;line-height:1.8;">${listHtml}</ul>`;
      const digestPlain = `Lớp ${classMeta.class_title} vừa mở ${publishedQuizzes.length} bài Quiz mới: ${publishedQuizzes.map((q) => q.title).join(", ")}.`;
      const actionUrl = `${frontendUrl}/lms/assignments`;
      await runWithConcurrency(students, 5, async (stu) => {
        try {
          const delivery = await notificationEmailSenderFn(
            {
              email: stu.email,
              username: stu.display_name || stu.username || stu.email,
              title: `${publishedQuizzes.length} Quiz mới - Lớp ${classMeta.class_title}`,
              message: digestPlain,
              htmlBody: digestHtml,
              actionUrl,
              actionText: "Xem danh sách Quiz ngay →",
            },
            {
              category: "content_reuse",
              eventType: "quiz.reused_digest",
              triggerSource: "reuse",
              recipientUserId: stu.user_id,
              recipientRole: "student",
              liveClassId: targetClassId,
              classTitle: classMeta.class_title,
              courseId: classMeta.course_id || null,
              courseTitle: classMeta.course_title || null,
              entityType: "content_reuse_job",
              entityId: jobId || null,
              entityTitle: `${publishedQuizzes.length} Quiz tái sử dụng`,
              actionUrl,
              actorUserId: actorId,
              reasonLabel: `Tổng hợp ${publishedQuizzes.length} bài Quiz mới được tái sử dụng cho lớp`,
              metadata: { jobId, quizIds: publishedQuizzes.map((q) => q.id) },
            },
          );
          if (isRealDeliverySuccess(delivery)) stats.studentEmailCount += 1;
        } catch (err) {
          console.error(`[classContentReuse] student digest email failed for ${stu.email}:`, err?.message || err);
        }
      });
    }
  }

  // ── 2. Student Notifications & Emails for Newly Cloned Assignments ──
  if (notifyStudents && (createdAssignments || []).length > 0) {
    for (const a of createdAssignments) {
      const delivered = await assignmentNotifierFn({
        assignmentId: a.id,
        actorId,
        db,
        emailSender: homeworkEmailSenderFn,
        notificationCreator: createNotificationFn,
      }).catch((err) => {
        console.error("[classContentReuse] assignmentNotifier warning:", err?.message || err);
        return 0;
      });
      stats.assignmentNotifiedCount += Number(delivered || 0);
    }
  }

  // ── 3. Teacher In-App Notification + Email for Target Class Teachers ──
  if (notifyTeachers && publishedQuizzes.length > 0) {
    const teacherRes = await db.query(
      `WITH candidate_teachers AS (
         SELECT instructor_id AS user_id FROM live_classes WHERE id = $1 AND instructor_id IS NOT NULL
         UNION
         SELECT teacher_id AS user_id FROM class_teachers WHERE live_class_id = $1 AND status = 'active'
       )
       SELECT DISTINCT u.id AS user_id, u.email,
              COALESCE(NULLIF(u.management_display_name, ''), u.username, u.email) AS display_name,
              u.username
       FROM candidate_teachers ct
       JOIN users u ON u.id = ct.user_id
       WHERE COALESCE(u.is_locked, FALSE) = FALSE
         AND COALESCE(u.is_internal_test_account, FALSE) = FALSE
         AND u.email IS NOT NULL AND TRIM(u.email) <> ''`,
      [targetClassId],
    );

    const seenEmails = new Set();
    const teachers = [];
    for (const t of teacherRes.rows) {
      const normEmail = String(t.email || "").trim().toLowerCase();
      if (!isDeliverableEmail(normEmail) || seenEmails.has(normEmail)) continue;
      seenEmails.add(normEmail);
      teachers.push(t);
    }

    const teacherLink = `/lms/teacher/quizzes?classId=${targetClassId}`;
    const teacherActionUrl = `${frontendUrl}${teacherLink}`;
    const quizRowsHtml = publishedQuizzes
      .map((q) => {
        const openTxt = q.availableFrom ? formatVnDateTime(q.availableFrom) : "Mở ngay";
        const closeTxt = q.dueDate || q.availableUntil ? formatVnDateTime(q.dueDate || q.availableUntil) : "Chưa đặt hạn";
        return `<li><strong>${escapeHtml(q.title)}</strong> (${escapeHtml(q.sessionTitle || "")})<br/><span style="color:#64748b;font-size:12px;">${q.questionCount} câu · ${q.durationMinutes} phút · Tối đa ${q.attemptLimit} lượt · Mở: ${escapeHtml(openTxt)} · Đóng/Hạn: <strong>${escapeHtml(closeTxt)}</strong></span></li>`;
      })
      .join("");
    const teacherTitle = publishedQuizzes.length === 1
      ? `Quiz mới đã công bố: ${publishedQuizzes[0].title} (${classMeta.class_title})`
      : `${publishedQuizzes.length} Quiz mới đã công bố cho lớp ${classMeta.class_title}`;
    const teacherPlainMessage = publishedQuizzes.length === 1
      ? `Quiz "${publishedQuizzes[0].title}" đã được công bố cho lớp ${classMeta.class_title} (${publishedQuizzes[0].attemptLimit} lượt làm).`
      : `${publishedQuizzes.length} bài Quiz đã được nhập và công bố cho lớp ${classMeta.class_title}: ${publishedQuizzes.map((q) => q.title).join(", ")}.`;
    const teacherHtmlMessage = `Hệ thống vừa nhập và công bố <strong>${publishedQuizzes.length} bài Quiz</strong> cho lớp <strong>${escapeHtml(classMeta.class_title)}</strong>:<ul style="margin:12px 0;padding-left:18px;line-height:1.8;">${quizRowsHtml}</ul><p style="font-size:12px;color:#64748b;margin-top:8px;">Báo cáo kết quả tổng hợp sẽ tự động gửi về email sau khi đề đóng (với các Quiz đã đặt hạn đóng).</p>`;

    await runWithConcurrency(teachers, 5, async (teacher) => {
      const notif = await createNotificationFn({
        userId: teacher.user_id,
        title: teacherTitle,
        message: teacherPlainMessage,
        eventType: "quiz.published",
        linkUrl: teacherLink,
        data: {
          liveClassId: targetClassId,
          jobId,
          quizIds: publishedQuizzes.map((q) => q.id),
        },
        actorId,
        dedupeKey: `content_reuse:${jobId}:teacher:${teacher.user_id}`,
      }).catch(() => null);
      if (notif && !notif._deduped) stats.teacherInAppCount += 1;

      try {
        const delivery = await notificationEmailSenderFn(
          {
            email: teacher.email,
            username: teacher.display_name || teacher.username || teacher.email,
            title: teacherTitle,
            message: teacherPlainMessage,
            htmlBody: teacherHtmlMessage,
            actionUrl: teacherActionUrl,
            actionText: "Mở quản lý Quiz của lớp →",
          },
          {
            category: "content_reuse",
            eventType: "quiz.reused_teacher_notice",
            triggerSource: "reuse",
            recipientUserId: teacher.user_id,
            recipientRole: "teacher",
            liveClassId: targetClassId,
            classTitle: classMeta.class_title,
            courseId: classMeta.course_id || null,
            courseTitle: classMeta.course_title || null,
            entityType: "content_reuse_job",
            entityId: jobId || null,
            entityTitle: publishedQuizzes.length === 1
              ? publishedQuizzes[0].title
              : `${publishedQuizzes.length} Quiz tái sử dụng`,
            actionUrl: teacherActionUrl,
            actorUserId: actorId,
            reasonLabel: "Thông báo giảng viên phụ trách về Quiz vừa nhập từ lớp cũ",
            metadata: { jobId, quizIds: publishedQuizzes.map((q) => q.id) },
          },
        );
        if (isRealDeliverySuccess(delivery)) stats.teacherEmailCount += 1;
      } catch (err) {
        console.error(`[classContentReuse] teacher email failed for ${teacher.email}:`, err?.message || err);
      }
    });
  }

  return stats;
};

// ───────────────────────────────────────────────────────────────
// 5. History & Safe Undo
// ───────────────────────────────────────────────────────────────
export const listContentReuseHistory = async (db, { targetClassId, limit = 20 }) => {
  const res = await db.query(
    `SELECT
       j.id, j.operation_key, j.source_live_class_id, j.target_live_class_id,
       j.actor_id, j.mode, j.conflict_policy, j.summary_json, j.status,
       j.created_at, j.undone_at, j.undone_by,
       j.created_manifest,
       src.title AS source_class_title,
       u.username AS actor_name,
       u.email AS actor_email
     FROM class_content_import_jobs j
     LEFT JOIN live_classes src ON src.id = j.source_live_class_id
     LEFT JOIN users u ON u.id = j.actor_id
     WHERE j.target_live_class_id = $1
     ORDER BY j.created_at DESC, j.id DESC
     LIMIT $2`,
    [targetClassId, Math.min(Math.max(1, Number(limit) || 20), 50)],
  );

  return res.rows.map((r) => ({
    id: Number(r.id),
    operationKey: r.operation_key,
    sourceClassId: r.source_live_class_id ? Number(r.source_live_class_id) : null,
    sourceClassTitle: r.source_class_title || null,
    targetClassId: Number(r.target_live_class_id),
    actorId: r.actor_id ? Number(r.actor_id) : null,
    actorName: r.actor_name || r.actor_email || null,
    mode: r.mode,
    conflictPolicy: r.conflict_policy,
    summary: r.summary_json || {},
    status: r.status,
    canUndo: r.status === "completed" && !r.created_manifest?.replaceUsed,
    replaceUsed: Boolean(r.created_manifest?.replaceUsed),
    createdAt: r.created_at,
    undoneAt: r.undone_at || null,
  }));
};

export const undoContentReuseJob = async (client, { targetClassId, jobId, actorId = null }) => {
  const jobRes = await client.query(
    `SELECT * FROM class_content_import_jobs
     WHERE id = $1 AND target_live_class_id = $2
     FOR UPDATE`,
    [jobId, targetClassId],
  );
  const job = jobRes.rows[0];
  if (!job) throw new ContentReuseError(404, "NOT_FOUND", "Không tìm thấy lịch sử nhập học liệu này.");
  if (job.status === "undone") {
    throw new ContentReuseError(409, "ALREADY_UNDONE", "Lần nhập học liệu này đã được hoàn tác trước đó.");
  }

  const manifest = job.created_manifest || {};
  if (manifest.replaceUsed) {
    throw new ContentReuseError(
      409,
      "UNDO_NOT_SUPPORTED_FOR_REPLACE",
      "Không thể hoàn tác tự động lần nhập ở chế độ Thay thế vì dữ liệu cũ đã bị ghi đè.",
    );
  }

  const quizIds = (manifest.quizIds || []).map(Number).filter(Boolean);
  const assignmentIds = (manifest.assignmentIds || []).map(Number).filter(Boolean);

  // Guard: never undo if students already interacted with copied quizzes or assignments
  if (quizIds.length > 0) {
    const attemptRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM quiz_attempts WHERE quiz_id = ANY($1::bigint[])`,
      [quizIds],
    );
    if (Number(attemptRes.rows[0]?.cnt || 0) > 0) {
      throw new ContentReuseError(
        409,
        "UNDO_BLOCKED_STUDENT_ATTEMPTS",
        "Không thể hoàn tác vì đã có học viên làm bài trên Quiz vừa nhập.",
      );
    }
  }
  if (assignmentIds.length > 0) {
    const subRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM assignment_submissions WHERE assignment_id = ANY($1::bigint[])`,
      [assignmentIds],
    );
    if (Number(subRes.rows[0]?.cnt || 0) > 0) {
      throw new ContentReuseError(
        409,
        "UNDO_BLOCKED_STUDENT_SUBMISSIONS",
        "Không thể hoàn tác vì đã có học viên nộp bài trên Bài tập vừa nhập.",
      );
    }
  }

  if (quizIds.length > 0) {
    await client.query(`DELETE FROM quizzes WHERE id = ANY($1::bigint[])`, [quizIds]);
  }
  if (assignmentIds.length > 0) {
    await client.query(`DELETE FROM assignments WHERE id = ANY($1::bigint[])`, [assignmentIds]);
  }

  const vocabIds = (manifest.vocabIds || []).map(Number).filter(Boolean);
  if (vocabIds.length > 0) {
    await client.query(`DELETE FROM session_vocabularies WHERE id = ANY($1::bigint[])`, [vocabIds]);
  }

  const formulaIds = (manifest.formulaIds || []).map(Number).filter(Boolean);
  if (formulaIds.length > 0) {
    await client.query(`DELETE FROM session_formulas WHERE id = ANY($1::bigint[])`, [formulaIds]);
  }

  const insertedPlacementIds = (manifest.insertedPlacementIds || []).map(Number).filter(Boolean);
  if (insertedPlacementIds.length > 0) {
    await client.query(`DELETE FROM lms_learning_file_placements WHERE id = ANY($1::bigint[])`, [insertedPlacementIds]);
  }
  const restoredPlacementIds = (manifest.restoredPlacementIds || []).map(Number).filter(Boolean);
  if (restoredPlacementIds.length > 0) {
    await client.query(
      `UPDATE lms_learning_file_placements SET deleted_at = NOW(), updated_at = NOW()
       WHERE id = ANY($1::bigint[])`,
      [restoredPlacementIds],
    );
  }

  const insertedTheoryIds = (manifest.insertedTheoryIds || []).map(Number).filter(Boolean);
  if (insertedTheoryIds.length > 0) {
    await client.query(`DELETE FROM learning_unit_theory WHERE id = ANY($1::bigint[])`, [insertedTheoryIds]);
  }
  for (const item of manifest.updatedTheories || []) {
    if (!item?.id || !item?.previous) continue;
    await client.query(
      `UPDATE learning_unit_theory
       SET title = $1, content_html = $2, summary = $3,
           key_takeaways = $4::jsonb, transcript = $5, timestamps_json = $6::jsonb,
           updated_at = NOW()
       WHERE id = $7`,
      [
        item.previous.title ?? null,
        item.previous.content_html ?? null,
        item.previous.summary ?? null,
        JSON.stringify(Array.isArray(item.previous.key_takeaways) ? item.previous.key_takeaways : []),
        item.previous.transcript ?? null,
        JSON.stringify(Array.isArray(item.previous.timestamps_json) ? item.previous.timestamps_json : []),
        item.id,
      ],
    );
  }

  const videoIds = (manifest.videoIds || []).map(Number).filter(Boolean);
  if (videoIds.length > 0) {
    await client.query(`DELETE FROM class_session_videos WHERE id = ANY($1::bigint[])`, [videoIds]);
  }

  // Restore session chapter assignments first, then delete empty created chapters
  for (const entry of manifest.previousSessionChapters || []) {
    if (!entry?.sessionId || !entry?.previousChapterId) continue;
    await client.query(
      `UPDATE class_sessions SET chapter_id = $1, version = version + 1, updated_at = NOW()
       WHERE id = $2 AND live_class_id = $3`,
      [entry.previousChapterId, entry.sessionId, targetClassId],
    );
  }
  const createdChapterIds = (manifest.createdChapterIds || []).map(Number).filter(Boolean);
  if (createdChapterIds.length > 0) {
    await client.query(
      `DELETE FROM class_chapters cc
       WHERE cc.id = ANY($1::bigint[])
         AND cc.live_class_id = $2
         AND cc.is_system_default = FALSE
         AND NOT EXISTS (SELECT 1 FROM class_sessions cs WHERE cs.chapter_id = cc.id)`,
      [createdChapterIds, targetClassId],
    );
  }

  await client.query(
    `UPDATE class_content_import_jobs
     SET status = 'undone', undone_at = NOW(), undone_by = $1, updated_at = NOW()
     WHERE id = $2`,
    [actorId, jobId],
  );

  const hasAuditRes = await client.query("SELECT to_regclass('public.audit_events') AS tbl");
  if (hasAuditRes.rows[0]?.tbl) {
    await recordAuditEvent({
      db: client,
      actorId,
      action: "class_content_reuse.undo",
      entityType: "live_class",
      entityId: targetClassId,
      afterState: { jobId: Number(jobId), undone: true },
      metadata: { operationKey: job.operation_key },
    });
  }

  return {
    jobId: Number(jobId),
    status: "undone",
  };
};
