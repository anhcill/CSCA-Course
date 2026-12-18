import katex from "katex";
import "katex/dist/katex.min.css";
import { formatTimeMMSS } from "../../utils/videoTime";

export const REQUIRED_WATCH_PERCENT = 50;

export const renderKaTeX = (latex, displayMode = true) => {
  if (!latex || typeof latex !== "string") return "";
  const cleaned = latex.trim();
  try {
    return katex.renderToString(cleaned, {
      displayMode,
      throwOnError: false,
      strict: "ignore",
      output: "html",
    });
  } catch {
    return cleaned
      .replace(/\\text\{([^}]+)\}/g, "$1")
      .replace(/\\[a-zA-Z]+/g, " ")
      .trim();
  }
};

export const sanitizeTheoryHtml = (html) => {
  if (!html || typeof html !== "string") return "";
  if (typeof DOMParser === "undefined") return "";

  const documentNode = new DOMParser().parseFromString(html, "text/html");
  const allowedTags = new Set([
    "a", "b", "blockquote", "br", "code", "div", "em", "h1", "h2", "h3", "h4", "h5", "h6",
    "hr", "i", "li", "ol", "p", "pre", "span", "strong", "sub", "sup", "table", "tbody", "td",
    "th", "thead", "tr", "u", "ul",
  ]);
  const allowedAttributes = new Set(["colspan", "href", "rel", "rowspan", "target", "title", "class"]);

  documentNode.body.querySelectorAll("*").forEach((node) => {
    if (!allowedTags.has(node.tagName.toLowerCase())) {
      node.replaceWith(...node.childNodes);
      return;
    }
    [...node.attributes].forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (
        !allowedAttributes.has(name)
        || (name === "href" && !value.startsWith("https://") && !value.startsWith("http://") && !value.startsWith("/api/"))
      ) {
        node.removeAttribute(attribute.name);
      }
    });
    if (node.tagName.toLowerCase() === "a") {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
  return documentNode.body.innerHTML;
};

export const isVideoRequirementCompleted = (unit) => {
  if (typeof unit?.isVideoCompleted === "boolean") return unit.isVideoCompleted;
  return Boolean(unit?.hasVideo) && Number(unit?.progressPercent || 0) >= REQUIRED_WATCH_PERCENT;
};

export const formatVideoDurationLabel = (unit) => {
  const sec = Number(unit?.videoDurationSeconds || 0);
  if (sec > 0) {
    const mins = Math.max(1, Math.round(sec / 60));
    return `${formatTimeMMSS(sec)} (${mins}p)`;
  }
  const minsFallback = Number(unit?.durationMinutes || 0);
  if (minsFallback > 0 && minsFallback !== 120) {
    return `${minsFallback} phút`;
  }
  if (unit?.hasVideo) return "Video HD";
  if (unit?.hasSurvey) return "Khảo sát";
  if (unit?.quizCount || unit?.assignmentCount) return "Bài thực hành";
  return "Học liệu";
};

export const formatFileSizeLabel = (sizeBytes) => {
  const num = Number(sizeBytes || 0);
  if (num <= 0) return "Tài liệu";
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(0)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
};

export const getSlideFiles = (activeUnit) => {
  return (activeUnit?.files || []).filter((f) =>
    /\.(pdf|ppt|pptx|doc|docx)$/i.test(f.fileName || ""),
  );
};

export const hasTheoryContent = (activeUnit, slideFiles = []) => {
  const theory = activeUnit?.theory;
  return Boolean(
    theory?.summary
    || theory?.contentHtml
    || (Array.isArray(theory?.keyTakeaways) && theory.keyTakeaways.length > 0)
    || theory?.transcript
    || slideFiles.length > 0,
  );
};

export const pickSmartDefaultTab = (activeUnit, slideFiles = []) => {
  if (!activeUnit) return "theory";
  const resolvedSlides = slideFiles.length > 0 ? slideFiles : getSlideFiles(activeUnit);
  if (!activeUnit.video && !activeUnit.videos?.length && (activeUnit.quizzes?.length || activeUnit.assignments?.length)) return "exercises";
  if (hasTheoryContent(activeUnit, resolvedSlides)) return "theory";
  if ((activeUnit.files || []).length > 0) return "files";
  if ((activeUnit.quizzes || []).length + (activeUnit.assignments || []).length > 0) return "exercises";
  if ((activeUnit.vocabulary || []).length > 0) return "vocabulary";
  if ((activeUnit.formulas || []).length > 0) return "formulas";
  return "notes";
};

export const recomputeSequentialLocks = (rawUnits = [], previewOnly = false, canSkipSequentialLocks = false) => {
  if (canSkipSequentialLocks) {
    return rawUnits.map((unit) => ({
      ...unit,
      isLocked: false,
      lockReason: null,
      requiredPrevUnitId: null,
      requiredPrevUnitTitle: null,
      requiredPrevUnitNumber: null,
    }));
  }
  if (previewOnly) {
    return rawUnits.map((unit) => ({
      ...unit,
      isLocked: !unit.isPublicPreview,
      lockReason: unit.isPublicPreview
        ? null
        : "Buổi này dành cho học viên của khóa. Nhắn Zalo 0812352005 để admin hỗ trợ bạn nhé.",
      requiredPrevUnitId: null,
      requiredPrevUnitTitle: null,
      requiredPrevUnitNumber: null,
    }));
  }

  const result = [];
  for (let idx = 0; idx < rawUnits.length; idx += 1) {
    const unit = rawUnits[idx];
    const quizCount = Number(unit.quizCount || 0);
    const completedQuizCount = Number(unit.completedQuizCount || 0);
    const isVideoCompleted = isVideoRequirementCompleted(unit);
    const isQuizCompleted = quizCount === 0 || completedQuizCount >= quizCount;
    const isCompleted = unit.hasVideo ? isVideoCompleted && isQuizCompleted && !unit.pendingActivity : unit.isCompleted;

    if (idx === 0) {
      result.push({
        ...unit,
        isVideoCompleted,
        isQuizCompleted,
        isCompleted,
        isLocked: false,
        lockReason: null,
        requiredPrevUnitId: null,
        requiredPrevUnitTitle: null,
        requiredPrevUnitNumber: null,
      });
      continue;
    }

    const prev = result[idx - 1];
    const prevLabel = prev.sessionNumber ? `Buổi ${prev.sessionNumber}` : `Bài ${idx}`;
    let isLocked = false;
    let lockReason = null;

    if (prev.isLocked) {
      isLocked = true;
      lockReason = "Hoàn thành các bài trước để tiếp tục.";
    } else if (prev.pendingActivity) {
      isLocked = true;
      lockReason = prev.pendingActivity + " ở " + prevLabel + " để tiếp tục.";
    } else if (!prev.watchWaiverUntil && !prev.isVideoCompleted && !prev.isQuizCompleted) {
      isLocked = true;
      lockReason = `Bạn đã xem ${Math.round(prev.progressPercent || 0)}% video. Xem thêm đến ${REQUIRED_WATCH_PERCENT}% và hoàn thành ${prev.completedQuizCount || 0}/${prev.quizCount || 0} bài trắc nghiệm của ${prevLabel} để tiếp tục nhé.`;
    } else if (!prev.watchWaiverUntil && !prev.isVideoCompleted) {
      isLocked = true;
      lockReason = `Bạn đã xem ${Math.round(prev.progressPercent || 0)}% video của ${prevLabel}. Xem thêm đến ${REQUIRED_WATCH_PERCENT}% là có thể tiếp tục bài kế tiếp nhé.`;
    } else if (!prev.isQuizCompleted) {
      isLocked = true;
      lockReason = `Cần hoàn thành ${prev.completedQuizCount || 0}/${prev.quizCount || 0} bài trắc nghiệm của ${prevLabel} để mở khóa buổi tiếp theo.`;
    }

    result.push({
      ...unit,
      isVideoCompleted,
      isQuizCompleted,
      isCompleted,
      isLocked,
      lockReason,
      requiredPrevUnitId: isLocked ? prev.id : null,
      requiredPrevUnitTitle: isLocked ? prev.title : null,
      requiredPrevUnitNumber: isLocked ? (prev.sessionNumber || idx) : null,
    });
  }
  return result;
};
