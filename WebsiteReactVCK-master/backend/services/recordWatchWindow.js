// Fixed UTC window for all Record profiles. Restarts must not extend it.
export const start = Date.parse("2026-12-19T05:25:00+07:00");
export const end = start + 120 * 60 * 60 * 1000;

export function watchWaiverUntil(now = Date.now()) {
  return now >= start && now < end ? end : null;
}
