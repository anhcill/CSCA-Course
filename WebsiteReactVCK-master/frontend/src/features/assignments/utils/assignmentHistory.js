export function hasCompletedHistory(item) {
  if (!item) return false;
  const raw = item.raw || item;
  const normalizedStatus = String(item.normalizedStatus || "").toLowerCase();
  const attemptCount = Number(item.attemptCount ?? raw.attempt_count ?? 0);
  const submissionStatus = String(raw.submission_status || "").toLowerCase();
  const hasSubmittedAt = Boolean(raw.submitted_at);
  const hasSubmissionId = Boolean(raw.submission_id);

  if (item.isQuiz) {
    return (
      attemptCount > 0
      || hasSubmittedAt
      || normalizedStatus === "completed"
      || normalizedStatus === "grading"
      || submissionStatus === "submitted"
      || submissionStatus === "in_progress"
    );
  }

  return (
    hasSubmittedAt
    || hasSubmissionId
    || normalizedStatus === "completed"
    || normalizedStatus === "grading"
    || submissionStatus === "submitted"
  );
}

export function getHistorySortTimestamp(item) {
  const raw = item?.raw || item || {};
  const candidates = [
    raw.submitted_at,
    raw.graded_at,
    raw.updated_at,
    item?.createdTimestamp,
    raw.created_at,
    raw.due_date,
  ];
  for (const value of candidates) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return value;
    }
    if (value) {
      const ts = new Date(value).getTime();
      if (!Number.isNaN(ts) && ts > 0) return ts;
    }
  }
  return 0;
}

export function sortHistoryItems(items = []) {
  return [...items].sort((a, b) => getHistorySortTimestamp(b) - getHistorySortTimestamp(a));
}

export function formatScoreCompact(score, maxScore) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return null;
  }
  const formatNum = (val) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return "0";
    return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
  };
  if (maxScore === null || maxScore === undefined || Number.isNaN(Number(maxScore))) {
    return formatNum(score);
  }
  return `${formatNum(score)} / ${formatNum(maxScore)}`;
}

export function formatAttemptDuration(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) {
    return null;
  }
  const total = Math.max(0, Math.round(Number(seconds)));
  if (total < 60) return `${total} giây`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remSeconds = total % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours} giờ ${minutes} phút` : `${hours} giờ`;
  }
  return remSeconds > 0 ? `${minutes} phút ${remSeconds} giây` : `${minutes} phút`;
}

export function getScorePolicyLabel(policy) {
  if (policy === "latest") return "Lấy lần gần nhất";
  if (policy === "first") return "Lấy lần đầu tiên";
  return "Lấy điểm cao nhất";
}

export function formatHistoryDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}
