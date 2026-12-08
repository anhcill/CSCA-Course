import test from "node:test";
import assert from "node:assert/strict";
import { buildDeadlinePresets, formatClassSessionOption, pickPreferredSessionId } from "./deadlinePresets.js";

test("pickPreferredSessionId picks the nearest non-cancelled session not yet ended", () => {
  const now = new Date("2026-12-08T10:00:00.000Z");
  const picked = pickPreferredSessionId(
    [
      { id: "1", startTime: "2026-12-01T10:00:00Z", endTime: "2026-12-01T12:00:00Z", status: "completed" },
      { id: "2", startTime: "2026-12-09T10:00:00Z", endTime: "2026-12-09T12:00:00Z", status: "cancelled" },
      { id: "3", startTime: "2026-12-10T10:00:00Z", endTime: "2026-12-10T12:00:00Z", status: "scheduled" },
      { id: "4", startTime: "2026-12-12T10:00:00Z", endTime: "2026-12-12T12:00:00Z", status: "scheduled" },
    ],
    now,
  );
  assert.equal(picked, "3");
});

test("pickPreferredSessionId falls back to latest valid session when all sessions passed", () => {
  const now = new Date("2026-12-20T10:00:00.000Z");
  const picked = pickPreferredSessionId(
    [
      { id: "10", startTime: "2026-12-01T10:00:00Z", endTime: "2026-12-01T12:00:00Z", status: "completed" },
      { id: "11", startTime: "2026-12-05T10:00:00Z", endTime: "2026-12-05T12:00:00Z", status: "completed" },
    ],
    now,
  );
  assert.equal(picked, "11");
});

test("buildDeadlinePresets emits Vietnam datetime-local presets including future session", () => {
  const now = new Date("2026-12-08T03:00:00.000Z"); // 10:00 VN
  const presets = buildDeadlinePresets({ startTime: "2026-12-11T12:30:00.000Z" }, now);
  assert.equal(presets[0].id, "before_session");
  assert.equal(presets[0].value, "2026-12-11T19:30");
  assert.equal(presets.find((p) => p.id === "tonight")?.value, "2026-12-08T23:59");
  assert.equal(presets.find((p) => p.id === "tomorrow")?.value, "2026-12-09T23:59");
  assert.equal(presets.find((p) => p.id === "plus3")?.value, "2026-12-11T23:59");
});

test("formatClassSessionOption returns non-empty label with or without startTime", () => {
  assert.equal(formatClassSessionOption({ title: "Buổi 1" }), "Buổi 1");
  const formatted = formatClassSessionOption({ title: "Hàm số", startTime: "2026-12-10T12:00:00.000Z" });
  assert.ok(formatted.includes("Hàm số"));
});
