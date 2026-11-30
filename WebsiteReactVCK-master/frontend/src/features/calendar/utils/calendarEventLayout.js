const DEFAULT_DURATION_MS = 90 * 60 * 1000;
const MIN_COLLISION_DURATION_MS = 30 * 60 * 1000;
const OVERFLOW_PILL_HEIGHT = 24;
const OVERFLOW_PILL_GAP = 3;
const MIN_TRIMMED_CARD_HEIGHT = 42;

export const EVENT_PALETTES = {
  blue: {
    key: "blue",
    accentBar: "bg-blue-500 dark:bg-sky-400",
    surface: "bg-blue-50/95 hover:bg-blue-100/95 dark:bg-[#11243f] dark:hover:bg-[#163052]",
    border: "border-blue-200/90 hover:border-blue-400/90 dark:border-sky-500/30 dark:hover:border-sky-400/60",
    time: "text-blue-700 dark:text-sky-300",
    title: "text-slate-900 dark:text-slate-50",
    meta: "text-blue-900/70 dark:text-sky-200/75",
    dot: "bg-blue-500 dark:bg-sky-400",
    pill: "bg-blue-100/90 text-blue-800 border-blue-200 dark:bg-sky-950/80 dark:text-sky-200 dark:border-sky-700/60",
  },
  emerald: {
    key: "emerald",
    accentBar: "bg-emerald-500 dark:bg-emerald-400",
    surface: "bg-emerald-50/95 hover:bg-emerald-100/95 dark:bg-[#0d2924] dark:hover:bg-[#12362f]",
    border: "border-emerald-200/90 hover:border-emerald-400/90 dark:border-emerald-500/30 dark:hover:border-emerald-400/60",
    time: "text-emerald-700 dark:text-emerald-300",
    title: "text-slate-900 dark:text-slate-50",
    meta: "text-emerald-900/70 dark:text-emerald-200/75",
    dot: "bg-emerald-500 dark:bg-emerald-400",
    pill: "bg-emerald-100/90 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-700/60",
  },
  rose: {
    key: "rose",
    accentBar: "bg-rose-500 dark:bg-rose-400",
    surface: "bg-rose-50/95 hover:bg-rose-100/95 dark:bg-[#2d1421] dark:hover:bg-[#3a1a2b]",
    border: "border-rose-200/90 hover:border-rose-400/90 dark:border-rose-500/30 dark:hover:border-rose-400/60",
    time: "text-rose-700 dark:text-rose-300",
    title: "text-slate-900 dark:text-slate-50",
    meta: "text-rose-900/70 dark:text-rose-200/75",
    dot: "bg-rose-500 dark:bg-rose-400",
    pill: "bg-rose-100/90 text-rose-800 border-rose-200 dark:bg-rose-950/80 dark:text-rose-200 dark:border-rose-700/60",
  },
  amber: {
    key: "amber",
    accentBar: "bg-amber-500 dark:bg-amber-400",
    surface: "bg-amber-50/95 hover:bg-amber-100/95 dark:bg-[#2c210e] dark:hover:bg-[#3a2b12]",
    border: "border-amber-200/90 hover:border-amber-400/90 dark:border-amber-500/35 dark:hover:border-amber-400/65",
    time: "text-amber-700 dark:text-amber-300",
    title: "text-slate-900 dark:text-slate-50",
    meta: "text-amber-900/70 dark:text-amber-200/75",
    dot: "bg-amber-500 dark:bg-amber-400",
    pill: "bg-amber-100/90 text-amber-800 border-amber-200 dark:bg-amber-950/80 dark:text-amber-200 dark:border-amber-700/60",
  },
  violet: {
    key: "violet",
    accentBar: "bg-violet-500 dark:bg-violet-400",
    surface: "bg-violet-50/95 hover:bg-violet-100/95 dark:bg-[#22173a] dark:hover:bg-[#2d1f4c]",
    border: "border-violet-200/90 hover:border-violet-400/90 dark:border-violet-500/35 dark:hover:border-violet-400/65",
    time: "text-violet-700 dark:text-violet-300",
    title: "text-slate-900 dark:text-slate-50",
    meta: "text-violet-900/70 dark:text-violet-200/75",
    dot: "bg-violet-500 dark:bg-violet-400",
    pill: "bg-violet-100/90 text-violet-800 border-violet-200 dark:bg-violet-950/80 dark:text-violet-200 dark:border-violet-700/60",
  },
  cyan: {
    key: "cyan",
    accentBar: "bg-cyan-500 dark:bg-cyan-400",
    surface: "bg-cyan-50/95 hover:bg-cyan-100/95 dark:bg-[#0e2833] dark:hover:bg-[#133544]",
    border: "border-cyan-200/90 hover:border-cyan-400/90 dark:border-cyan-500/30 dark:hover:border-cyan-400/60",
    time: "text-cyan-700 dark:text-cyan-300",
    title: "text-slate-900 dark:text-slate-50",
    meta: "text-cyan-900/70 dark:text-cyan-200/75",
    dot: "bg-cyan-500 dark:bg-cyan-400",
    pill: "bg-cyan-100/90 text-cyan-800 border-cyan-200 dark:bg-cyan-950/80 dark:text-cyan-200 dark:border-cyan-700/60",
  },
};

const PALETTE_LIST = [
  EVENT_PALETTES.blue,
  EVENT_PALETTES.emerald,
  EVENT_PALETTES.rose,
  EVENT_PALETTES.violet,
  EVENT_PALETTES.amber,
  EVENT_PALETTES.cyan,
];

const hashString = (value = "") => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
};

/**
 * Deterministic color palette using class/course/title context so different classes
 * overlapping at the same time slot are visually distinguishable at a glance.
 */
export const getSessionPalette = (ev = {}) => {
  const combined = `${ev.class_title || ""} ${ev.course_title || ""} ${ev.title || ""}`.toLowerCase();

  if (
    combined.includes("tiếng trung")
    || combined.includes("hsk")
    || combined.includes("hskk")
    || combined.includes("hán ngữ")
    || combined.includes("từ vựng")
  ) {
    return EVENT_PALETTES.rose;
  }
  if (combined.includes("vật lý") || combined.includes("vật lí") || combined.includes("physics")) {
    return EVENT_PALETTES.emerald;
  }
  if (combined.includes("hóa học") || combined.includes("hóa ") || combined.includes("chemistry")) {
    return EVENT_PALETTES.violet;
  }
  if (combined.includes("toán") || combined.includes("math")) {
    return EVENT_PALETTES.blue;
  }
  if (
    combined.includes("kỹ năng")
    || combined.includes("thảo luận")
    || combined.includes("khảo sát")
    || combined.includes("phản xạ")
  ) {
    return EVENT_PALETTES.amber;
  }

  const seed = String(ev.live_class_id || ev.class_id || ev.class_title || ev.course_id || ev.title || "0");
  return PALETTE_LIST[hashString(seed) % PALETTE_LIST.length];
};

export const formatCompactTime = (dateValue) => {
  if (!dateValue) return "";
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
};

export const formatCompactTimeRange = (ev, { tight = false } = {}) => {
  const start = new Date(ev.start_time || ev.due_date);
  if (Number.isNaN(start.getTime())) return "";
  const end = ev.end_time ? new Date(ev.end_time) : new Date(start.getTime() + DEFAULT_DURATION_MS);
  const sep = tight ? "–" : " – ";
  return `${formatCompactTime(start)}${sep}${formatCompactTime(end)}`;
};

export const getEventInterval = (ev) => {
  const start = new Date(ev.start_time || ev.due_date);
  const startMs = start.getTime();
  const rawEndMs = ev.end_time ? new Date(ev.end_time).getTime() : startMs + DEFAULT_DURATION_MS;
  const endMs = Math.max(rawEndMs, startMs + MIN_COLLISION_DURATION_MS);

  const startHours = start.getHours() + start.getMinutes() / 60;
  const endDate = new Date(endMs);
  const sameDay = endDate.toDateString() === start.toDateString();
  const endHours = sameDay ? endDate.getHours() + endDate.getMinutes() / 60 : 24;

  return {
    startMs,
    endMs,
    durationMs: endMs - startMs,
    startHours,
    endHours: Math.max(startHours + 0.5, endHours),
  };
};

const intervalsOverlap = (a, b) => a.startMs < b.endMs && b.startMs < a.endMs;

/**
 * Computes collision-free calendar geometry for a single day's events.
 *
 * Guarantees:
 * - True interval overlap detection (handles staggered overlaps like 17:00-19:00 vs 18:00-20:00).
 * - Connected collision clustering with leftmost-lane assignment and horizontal expansion.
 * - Caps visible concurrent lanes to `maxVisibleLanes` so narrow columns remain readable,
 *   converting 3rd+ concurrent events into a cleanly reserved `+N ca trùng giờ` overflow badge
 *   with zero visual overlap against visible cards.
 */
export const layoutDayEvents = (
  dayEvents = [],
  {
    minHour = 8,
    maxHour = 24,
    rowHeight = 68,
    minCardHeight = 46,
    maxVisibleLanes = 2,
  } = {},
) => {
  const prepared = [];

  for (const event of dayEvents) {
    const interval = getEventInterval(event);
    if (Number.isNaN(interval.startMs)) continue;
    if (interval.endHours <= minHour || interval.startHours >= maxHour) continue;

    const clampedStartHours = Math.max(minHour, interval.startHours);
    const clampedEndHours = Math.min(maxHour, interval.endHours);
    const topPx = Math.round((clampedStartHours - minHour) * rowHeight) + 2;
    const rawHeight = Math.round((clampedEndHours - clampedStartHours) * rowHeight) - 4;
    const heightPx = Math.max(minCardHeight, rawHeight);

    prepared.push({
      event,
      ...interval,
      topPx,
      heightPx,
      bottomPx: topPx + heightPx,
    });
  }

  // Sort chronologically; longer sessions first so primary anchors stay on the left.
  prepared.sort((a, b) => (
    a.startMs - b.startMs
    || b.durationMs - a.durationMs
    || String(a.event.id ?? "").localeCompare(String(b.event.id ?? ""))
  ));

  // Partition into connected overlapping clusters.
  const clusters = [];
  let currentCluster = [];
  let clusterEndMs = -Infinity;

  for (const item of prepared) {
    if (currentCluster.length === 0 || item.startMs < clusterEndMs) {
      currentCluster.push(item);
      clusterEndMs = Math.max(clusterEndMs, item.endMs);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEndMs = item.endMs;
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const cards = [];
  const overflowBadges = [];
  let conflictClusterCount = 0;

  clusters.forEach((cluster, clusterIdx) => {
    const laneEndMs = [];

    for (const item of cluster) {
      let lane = laneEndMs.findIndex((endTime) => endTime <= item.startMs);
      if (lane === -1) {
        lane = laneEndMs.length;
        laneEndMs.push(item.endMs);
      } else {
        laneEndMs[lane] = item.endMs;
      }
      item.col = lane;
    }

    const totalCols = laneEndMs.length;
    const isConflictCluster = totalCols > 1;
    if (isConflictCluster) conflictClusterCount += 1;

    const clusterEvents = cluster.map((i) => i.event);

    // Case 1: Fits within visible lanes cleanly without needing overflow badges.
    if (totalCols <= maxVisibleLanes) {
      for (const item of cluster) {
        let colSpan = 1;
        for (let nextCol = item.col + 1; nextCol < totalCols; nextCol += 1) {
          const blocked = cluster.some(
            (other) => other.col === nextCol && intervalsOverlap(item, other),
          );
          if (blocked) break;
          colSpan += 1;
        }

        cards.push({
          event: item.event,
          topPx: item.topPx,
          heightPx: item.heightPx,
          leftPct: (item.col / totalCols) * 100,
          widthPct: (colSpan / totalCols) * 100,
          col: item.col,
          colSpan,
          visibleCols: totalCols,
          isOverlap: isConflictCluster,
          clusterEvents,
        });
      }
      return;
    }

    // Case 2: Dense conflict cluster (totalCols > maxVisibleLanes).
    // Keep lanes [0 .. maxVisibleLanes - 1] visible and turn lane >= maxVisibleLanes
    // into non-overlapping interactive "+N ca trùng giờ" badges in the last visible lane.
    const visibleCols = Math.max(1, maxVisibleLanes);
    const overflowLane = visibleCols - 1;
    const visibleItems = cluster.filter((item) => item.col < visibleCols);
    const overflowItems = cluster.filter((item) => item.col >= visibleCols);

    // Group contiguous/overlapping overflow items so each conflict window gets one clean badge.
    const overflowGroups = [];
    let currentGroup = [];
    let groupEndMs = -Infinity;
    for (const item of overflowItems) {
      if (currentGroup.length === 0 || item.startMs < groupEndMs) {
        currentGroup.push(item);
        groupEndMs = Math.max(groupEndMs, item.endMs);
      } else {
        overflowGroups.push(currentGroup);
        currentGroup = [item];
        groupEndMs = item.endMs;
      }
    }
    if (currentGroup.length > 0) overflowGroups.push(currentGroup);

    const hiddenByCollapsedBadge = new Set();
    const trimmedHeights = new Map();

    overflowGroups.forEach((group, groupIdx) => {
      const groupStartMs = Math.min(...group.map((i) => i.startMs));
      const groupEnd = Math.max(...group.map((i) => i.endMs));
      const groupTopPx = Math.min(...group.map((i) => i.topPx));
      const groupBottomPx = Math.max(...group.map((i) => i.bottomPx));

      // Find visible cards in the overflow lane that overlap this overflow window.
      const hostItems = visibleItems.filter(
        (v) => v.col === overflowLane && v.startMs < groupEnd && groupStartMs < v.endMs,
      );

      if (hostItems.length === 1) {
        const host = hostItems[0];
        const availableForHost = host.heightPx - (OVERFLOW_PILL_HEIGHT + OVERFLOW_PILL_GAP);
        if (availableForHost >= MIN_TRIMMED_CARD_HEIGHT) {
          // Trim host card cleanly and place the "+N trùng giờ" pill right beneath it.
          trimmedHeights.set(host, availableForHost);
          overflowBadges.push({
            id: `ovf-${clusterIdx}-${groupIdx}`,
            topPx: host.topPx + availableForHost + OVERFLOW_PILL_GAP,
            heightPx: OVERFLOW_PILL_HEIGHT,
            leftPct: (overflowLane / visibleCols) * 100,
            widthPct: (1 / visibleCols) * 100,
            hiddenCount: group.length,
            hiddenEvents: group.map((i) => i.event),
            clusterEvents,
            isCollapsedSlot: false,
            timeLabel: formatCompactTimeRange(group[0].event, { tight: true }),
          });
          return;
        }
      }

      // If multiple short cards or host is too short to split, collapse that sub-lane slot cleanly.
      const collapsedEvents = [...hostItems, ...group];
      hostItems.forEach((h) => hiddenByCollapsedBadge.add(h));
      const slotTop = Math.min(groupTopPx, ...hostItems.map((h) => h.topPx));
      const slotBottom = Math.max(groupBottomPx, ...hostItems.map((h) => h.bottomPx));

      overflowBadges.push({
        id: `ovf-${clusterIdx}-${groupIdx}`,
        topPx: slotTop,
        heightPx: Math.max(minCardHeight, slotBottom - slotTop),
        leftPct: (overflowLane / visibleCols) * 100,
        widthPct: (1 / visibleCols) * 100,
        hiddenCount: collapsedEvents.length,
        hiddenEvents: collapsedEvents.map((i) => i.event),
        clusterEvents,
        isCollapsedSlot: true,
        timeLabel: formatCompactTimeRange(collapsedEvents[0].event, { tight: true }),
      });
    });

    for (const item of visibleItems) {
      if (hiddenByCollapsedBadge.has(item)) continue;
      const heightPx = trimmedHeights.has(item) ? trimmedHeights.get(item) : item.heightPx;

      // Expand colSpan only if not blocked by another visible item or overflow badge.
      let colSpan = 1;
      for (let nextCol = item.col + 1; nextCol < visibleCols; nextCol += 1) {
        const blockedByVisible = visibleItems.some(
          (other) => !hiddenByCollapsedBadge.has(other) && other.col === nextCol && intervalsOverlap(item, other),
        );
        const blockedByOverflow = nextCol === overflowLane && overflowGroups.some(
          (g) => g.some((ov) => intervalsOverlap(item, ov)),
        );
        if (blockedByVisible || blockedByOverflow) break;
        colSpan += 1;
      }

      cards.push({
        event: item.event,
        topPx: item.topPx,
        heightPx,
        leftPct: (item.col / visibleCols) * 100,
        widthPct: (colSpan / visibleCols) * 100,
        col: item.col,
        colSpan,
        visibleCols,
        isOverlap: true,
        clusterEvents,
      });
    }
  });

  return {
    cards,
    overflowBadges,
    conflictClusterCount,
    hasConflicts: conflictClusterCount > 0,
  };
};

/**
 * Detects which session IDs overlap with another session on the same day.
 * Useful for list/card views such as TeacherSchedulePage.
 */
export const findOverlappingSessionIds = (sessions = []) => {
  const overlapping = new Set();
  const intervals = sessions
    .map((session) => ({ id: session.id, ...getEventInterval(session) }))
    .filter((item) => !Number.isNaN(item.startMs))
    .sort((a, b) => a.startMs - b.startMs);

  for (let i = 0; i < intervals.length; i += 1) {
    for (let j = i + 1; j < intervals.length; j += 1) {
      if (intervals[j].startMs >= intervals[i].endMs) break;
      overlapping.add(intervals[i].id);
      overlapping.add(intervals[j].id);
    }
  }
  return overlapping;
};
