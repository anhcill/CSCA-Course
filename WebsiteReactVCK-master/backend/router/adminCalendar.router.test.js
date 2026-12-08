import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

process.env.DATABASE_URL = "postgresql://unused:unused@127.0.0.1:1/test";
const { pool } = await import("../db/connect.js");
const router = (await import("./adminCalendar.router.js")).default;

const routeFor = (method, path) => router.stack.find(
  (layer) => layer.route?.path === path && layer.route.methods[method],
).route;

const getRoute = routeFor("get", "/");
const patchMeetingLinksRoute = routeFor("patch", "/meeting-links");

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const createCalendarTestDb = async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT, email TEXT, role TEXT);
    CREATE TABLE courses (
      id BIGSERIAL PRIMARY KEY, title TEXT, category TEXT DEFAULT 'CSCA',
      is_management_managed BOOLEAN DEFAULT FALSE
    );
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY, title TEXT, course_id BIGINT, instructor_id BIGINT,
      status TEXT NOT NULL DEFAULT 'active', management_class_source_id TEXT
    );
    CREATE TABLE class_teachers (live_class_id BIGINT, teacher_id BIGINT, status TEXT);
    CREATE TABLE class_schedules (
      id BIGSERIAL PRIMARY KEY, live_class_id BIGINT, management_schedule_source_id TEXT
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY, live_class_id BIGINT, title TEXT,
      start_time TIMESTAMPTZ, end_time TIMESTAMPTZ, meet_url TEXT, passcode TEXT,
      status TEXT DEFAULT 'scheduled', original_start_at TIMESTAMPTZ, original_end_at TIMESTAMPTZ,
      change_reason TEXT, changed_by BIGINT, changed_at TIMESTAMPTZ,
      schedule_id BIGINT, version INTEGER DEFAULT 1, session_kind TEXT DEFAULT 'regular',
      management_session_source_id TEXT, replacement_for_session_id BIGINT,
      is_payable BOOLEAN DEFAULT TRUE, cancel_reason TEXT, cancelled_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE class_enrollments (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT, live_class_id BIGINT,
      status TEXT, learning_mode TEXT DEFAULT 'live', is_internal_test BOOLEAN DEFAULT FALSE
    );
    CREATE TABLE class_session_change_logs (
      id BIGSERIAL PRIMARY KEY, session_id BIGINT, schedule_id BIGINT,
      scope TEXT, before_state JSONB, after_state JSONB, reason TEXT, actor_id BIGINT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE lms_management_calendar_outbox (
      id BIGSERIAL PRIMARY KEY, event_id UUID, event_type TEXT, payload JSONB,
      payload_hash TEXT, correlation_id TEXT, idempotency_key TEXT, status TEXT DEFAULT 'PENDING'
    );
    CREATE TABLE audit_events (
      id BIGSERIAL PRIMARY KEY, actor_id BIGINT, action TEXT, entity_type TEXT,
      entity_id BIGINT, before_state JSONB, after_state JSONB, metadata JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE lms_access_grants (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT, course_id BIGINT,
      access_status TEXT DEFAULT 'active', valid_from TIMESTAMPTZ DEFAULT NOW(),
      valid_until TIMESTAMPTZ
    );
    CREATE TABLE notifications (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT, title TEXT, message TEXT,
      type TEXT, link_url TEXT, dedupe_key TEXT
    );
    CREATE UNIQUE INDEX idx_notifications_user_dedupe
      ON notifications (user_id, dedupe_key)
      WHERE dedupe_key IS NOT NULL;
  `);
  return db;
};

test("admin calendar includes active co-teachers in filters and conflict detection", async (t) => {
  const db = await createCalendarTestDb();
  await db.exec(`
    INSERT INTO users(id, username, email, role) VALUES
      (1, 'Lead A', 'lead-a@example.test', 'creator'),
      (2, 'Shared Teacher', 'shared@example.test', 'creator'),
      (3, 'Lead B', 'lead-b@example.test', 'creator');
    INSERT INTO courses(id, title, category) VALUES (1, 'Khóa học csca tháng 10', 'CSCA');
    INSERT INTO live_classes(id, title, course_id, instructor_id, status) VALUES
      (10, 'Toán tháng 01/2027 Lớp 01', 1, 1, 'active'),
      (11, 'Vật Lý CSCA - Lớp 02', 1, 3, 'active');
    INSERT INTO class_teachers(live_class_id, teacher_id, status) VALUES
      (10, 2, 'active'), (11, 2, 'active');
    INSERT INTO class_sessions(id, live_class_id, title, start_time, end_time, status, version) VALUES
      (100, 10, 'A session', '2027-01-02T09:00:00Z', '2027-01-02T10:00:00Z', 'scheduled', 1),
      (101, 11, 'B session', '2027-01-02T09:30:00Z', '2027-01-02T10:30:00Z', 'scheduled', 1);
  `);
  const oldQuery = pool.query;
  pool.query = (sql, params) => db.query(sql, params);
  t.after(async () => { pool.query = oldQuery; await db.close(); });

  const res = response();
  await getRoute.stack.at(-1).handle({
    user: { id: 99, role: "admin" },
    query: { from: "2027-01-01T00:00:00Z", to: "2027-01-03T00:00:00Z", teacherId: "2" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.sessions.length, 2);
  assert.deepEqual(res.body.data.sessions.map((item) => Number(item.id)), [100, 101]);
  assert.equal(res.body.data.sessions[0].subject_key, "math");
  assert.equal(res.body.data.sessions[1].subject_key, "physics");
  assert.equal(res.body.data.conflicts.length, 1);
  assert.equal(res.body.data.conflicts[0].type, "teacher_conflict");
  assert.ok(res.body.data.teachers.some((teacher) => Number(teacher.id) === 2));
});

test("admin calendar separates upcoming sessions from past sessions and supports direct Google Meet updates", async (t) => {
  const db = await createCalendarTestDb();
  const now = Date.now();
  const pastStart = new Date(now - 3 * 86400000).toISOString();
  const pastEnd = new Date(now - 3 * 86400000 + 2 * 3600000).toISOString();
  const futureStart1 = new Date(now + 2 * 86400000).toISOString();
  const futureEnd1 = new Date(now + 2 * 86400000 + 2 * 3600000).toISOString();
  const futureStart2 = new Date(now + 40 * 86400000).toISOString();
  const futureEnd2 = new Date(now + 40 * 86400000 + 2 * 3600000).toISOString();
  const chineseStart = new Date(now + 3 * 86400000).toISOString();
  const chineseEnd = new Date(now + 3 * 86400000 + 2 * 3600000).toISOString();

  await db.query(`
    INSERT INTO users(id, username, email, role) VALUES
      (1, 'Admin', 'admin@example.test', 'admin'),
      (10, 'GV Toán', 'toan@example.test', 'creator'),
      (11, 'GV Tiếng Trung', 'cn@example.test', 'creator');
  `);
  await db.query(`INSERT INTO courses(id, title, category) VALUES (2, 'Khóa học csca tháng 10', 'CSCA');`);
  await db.query(`
    INSERT INTO live_classes(id, title, course_id, instructor_id, status, management_class_source_id) VALUES
      (20, 'Toán tháng 01/2027 Lớp 02', 2, 10, 'active', 'moly-class-20'),
      (21, 'Tiếng trung xã hội tháng 01/2027', 2, 11, 'active', 'moly-class-21');
  `);
  await db.query(`
    INSERT INTO class_sessions(
      id, live_class_id, title, start_time, end_time, meet_url, status, version, management_session_source_id
    ) VALUES
      (201, 20, 'Buổi đã qua', $1, $2, 'https://meet.jit.si/old', 'ended', 1, 'moly-sess-201'),
      (202, 20, 'Hàm số lượng giác', $3, $4, 'https://meet.jit.si/room-1', 'scheduled', 1, 'moly-sess-202'),
      (203, 20, 'Tổng ôn cuối khóa', $5, $6, 'https://meet.jit.si/room-2', 'scheduled', 1, 'moly-sess-203'),
      (204, 21, 'Đọc hiểu xã hội', $7, $8, 'https://meet.jit.si/room-cn', 'scheduled', 1, 'moly-sess-204');
  `, [pastStart, pastEnd, futureStart1, futureEnd1, futureStart2, futureEnd2, chineseStart, chineseEnd]);

  const oldQuery = pool.query;
  const oldConnect = pool.connect;
  pool.query = (sql, params) => db.query(sql, params);
  pool.connect = async () => ({
    query: (sql, params) => db.query(sql, params),
    release() {},
  });
  t.after(async () => {
    pool.query = oldQuery;
    pool.connect = oldConnect;
    await db.close();
  });

  const upcomingRes = response();
  await getRoute.stack.at(-1).handle({
    user: { id: 1, role: "admin" },
    query: { bucket: "upcoming" },
  }, upcomingRes);
  assert.equal(upcomingRes.statusCode, 200);
  assert.deepEqual(
    upcomingRes.body.data.sessions.map((s) => Number(s.id)),
    [202, 204, 203],
  );
  assert.equal(upcomingRes.body.data.summary.tabCounts.upcoming, 3);
  assert.equal(upcomingRes.body.data.summary.tabCounts.past, 1);

  const pastRes = response();
  await getRoute.stack.at(-1).handle({
    user: { id: 1, role: "admin" },
    query: { bucket: "past" },
  }, pastRes);
  assert.equal(pastRes.statusCode, 200);
  assert.deepEqual(pastRes.body.data.sessions.map((s) => Number(s.id)), [201]);

  const invalidLinkRes = response();
  await patchMeetingLinksRoute.stack.at(-1).handle({
    user: { id: 1, role: "admin" },
    ip: "127.0.0.1",
    body: {
      sessionId: 202,
      scope: "single",
      meetUrl: "http://meet.google.com/abc-defg-hij",
    },
  }, invalidLinkRes);
  assert.equal(invalidLinkRes.statusCode, 422);

  const batchLinkRes = response();
  await patchMeetingLinksRoute.stack.at(-1).handle({
    user: { id: 1, role: "admin" },
    ip: "127.0.0.1",
    body: {
      sessionId: 202,
      liveClassId: 20,
      scope: "class_upcoming",
      meetUrl: "https://meet.google.com/abc-defg-hij",
    },
  }, batchLinkRes);
  assert.equal(batchLinkRes.statusCode, 200);
  assert.equal(batchLinkRes.body.data.updatedCount, 2);
  assert.equal(batchLinkRes.body.data.provider, "Google Meet");

  const updatedSessions = (await db.query(
    `SELECT id, meet_url, version FROM class_sessions WHERE live_class_id = 20 ORDER BY id`,
  )).rows;
  assert.equal(updatedSessions[0].meet_url, "https://meet.jit.si/old");
  assert.equal(updatedSessions[1].meet_url, "https://meet.google.com/abc-defg-hij");
  assert.equal(Number(updatedSessions[1].version), 2);
  assert.equal(updatedSessions[2].meet_url, "https://meet.google.com/abc-defg-hij");
  assert.equal(Number(updatedSessions[2].version), 2);

  const outboxRows = (await db.query(`SELECT event_type, payload FROM lms_management_calendar_outbox`)).rows;
  assert.equal(outboxRows.length, 2);
  assert.equal(outboxRows[0].event_type, "lms.session.upserted");
  assert.equal(outboxRows[0].payload.lmsSession.meetingUrl, "https://meet.google.com/abc-defg-hij");
});
