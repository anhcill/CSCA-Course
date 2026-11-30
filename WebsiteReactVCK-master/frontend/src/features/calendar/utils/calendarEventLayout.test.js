import test from "node:test";
import assert from "node:assert/strict";
import {
  findOverlappingSessionIds,
  getSessionPalette,
  layoutDayEvents,
} from "./calendarEventLayout.js";

const makeSession = (id, startHour, startMin, endHour, endMin, extra = {}) => ({
  id,
  title: `Session ${id}`,
  start_time: new Date(2026, 4, 14, startHour, startMin, 0).toISOString(),
  end_time: new Date(2026, 4, 14, endHour, endMin, 0).toISOString(),
  ...extra,
});

const boxesOverlap = (a, b) => {
  const horizOverlap = a.leftPct < b.leftPct + b.widthPct - 0.01 && b.leftPct < a.leftPct + a.widthPct - 0.01;
  const vertOverlap = a.topPx < b.topPx + b.heightPx - 0.01 && b.topPx < a.topPx + a.heightPx - 0.01;
  return horizOverlap && vertOverlap;
};

const assertZeroVisualCollisions = (layout) => {
  const allBoxes = [
    ...layout.cards.map((c) => ({ label: `card:${c.event.id}`, ...c })),
    ...layout.overflowBadges.map((b) => ({ label: `badge:${b.id}`, ...b })),
  ];
  for (let i = 0; i < allBoxes.length; i += 1) {
    for (let j = i + 1; j < allBoxes.length; j += 1) {
      assert.equal(
        boxesOverlap(allBoxes[i], allBoxes[j]),
        false,
        `Expected no visual overlap between ${allBoxes[i].label} and ${allBoxes[j].label}`,
      );
    }
  }
};

test("non-overlapping events each occupy 100% width", () => {
  const events = [
    makeSession("a", 17, 0, 19, 0),
    makeSession("b", 20, 0, 22, 0),
  ];
  const layout = layoutDayEvents(events, { minHour: 14, maxHour: 24, rowHeight: 68, maxVisibleLanes: 2 });

  assert.equal(layout.cards.length, 2);
  assert.equal(layout.overflowBadges.length, 0);
  assert.equal(layout.hasConflicts, false);
  assert.equal(layout.cards[0].widthPct, 100);
  assert.equal(layout.cards[1].widthPct, 100);
  assertZeroVisualCollisions(layout);
});

test("staggered partial overlap (17:00-19:00 and 18:00-20:00) splits cleanly 50/50 without overlapping", () => {
  const events = [
    makeSession("physics", 17, 0, 19, 0),
    makeSession("chinese", 18, 0, 20, 0),
  ];
  const layout = layoutDayEvents(events, { minHour: 14, maxHour: 24, rowHeight: 68, maxVisibleLanes: 2 });

  assert.equal(layout.cards.length, 2);
  assert.equal(layout.overflowBadges.length, 0);
  assert.equal(layout.hasConflicts, true);
  assert.equal(layout.cards[0].leftPct, 0);
  assert.equal(layout.cards[0].widthPct, 50);
  assert.equal(layout.cards[1].leftPct, 50);
  assert.equal(layout.cards[1].widthPct, 50);
  assertZeroVisualCollisions(layout);
});

test("dense 3-event staggered cluster (17-19 + two 18-20) renders 2 clean lanes plus a non-overlapping +1 badge", () => {
  const events = [
    makeSession("physics", 17, 0, 19, 0),
    makeSession("survey", 18, 0, 20, 0),
    makeSession("class01", 18, 0, 20, 0),
  ];
  const layout = layoutDayEvents(events, { minHour: 14, maxHour: 24, rowHeight: 68, maxVisibleLanes: 2 });

  assert.equal(layout.cards.length, 2);
  assert.equal(layout.overflowBadges.length, 1);
  assert.equal(layout.overflowBadges[0].hiddenCount, 1);
  assert.equal(layout.overflowBadges[0].clusterEvents.length, 3);
  assertZeroVisualCollisions(layout);
});

test("1-day view with maxVisibleLanes=4 shows 4 simultaneous events side-by-side without overflow", () => {
  const events = [
    makeSession("1", 18, 0, 20, 0),
    makeSession("2", 18, 0, 20, 0),
    makeSession("3", 18, 0, 20, 0),
    makeSession("4", 18, 0, 20, 0),
  ];
  const layout = layoutDayEvents(events, { minHour: 14, maxHour: 24, rowHeight: 68, maxVisibleLanes: 4 });

  assert.equal(layout.cards.length, 4);
  assert.equal(layout.overflowBadges.length, 0);
  layout.cards.forEach((card, idx) => {
    assert.equal(card.leftPct, idx * 25);
    assert.equal(card.widthPct, 25);
  });
  assertZeroVisualCollisions(layout);
});

test("mobile 3-day view (maxVisibleLanes=1) avoids narrow slivers and creates clean non-overlapping overflow badge", () => {
  const events = [
    makeSession("a", 17, 0, 19, 0),
    makeSession("b", 17, 0, 19, 0),
  ];
  const layout = layoutDayEvents(events, { minHour: 14, maxHour: 24, rowHeight: 56, maxVisibleLanes: 1 });

  assert.equal(layout.cards.length, 1);
  assert.equal(layout.overflowBadges.length, 1);
  assert.equal(layout.cards[0].widthPct, 100);
  assert.equal(layout.overflowBadges[0].widthPct, 100);
  assertZeroVisualCollisions(layout);
});

test("getSessionPalette distinguishes subjects using class_title even when title is generic", () => {
  const physics = getSessionPalette({ title: "01 – Buổi học", class_title: "Vật Lý CSCA - Lớp 02" });
  const chinese = getSessionPalette({ title: "Khảo sát lần 1", class_title: "Tiếng Trung xã hội" });
  const math = getSessionPalette({ title: "Chương 20", class_title: "Toán CSCA - Lớp 01" });

  assert.equal(physics.key, "emerald");
  assert.equal(chinese.key, "rose");
  assert.equal(math.key, "blue");
});

test("findOverlappingSessionIds flags staggered overlapping sessions", () => {
  const ids = findOverlappingSessionIds([
    makeSession("a", 17, 0, 19, 0),
    makeSession("b", 18, 0, 20, 0),
    makeSession("c", 20, 0, 22, 0),
  ]);
  assert.equal(ids.has("a"), true);
  assert.equal(ids.has("b"), true);
  assert.equal(ids.has("c"), false);
});
