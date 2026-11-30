import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  bulkUpdateTeacherSalaryVisibility,
  canTeacherViewOwnSalary,
  getAllTeachersSalaryOverview,
  getTeacherSalaryDetail,
  updateTeacherSalaryVisibility,
} from "./salary.service.js";

test("teacher salary is locked by default and only designated teachers unlocked by admin can view", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());

  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL,
      avatar_url TEXT,
      role VARCHAR(30) NOT NULL DEFAULT 'user',
      hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      salary_visible_to_teacher BOOLEAN NOT NULL DEFAULT FALSE,
      salary_visibility_updated_at TIMESTAMPTZ,
      salary_visibility_updated_by BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE student_profiles (
      user_id BIGINT PRIMARY KEY,
      full_name VARCHAR(255)
    );
    CREATE TABLE courses (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255),
      name VARCHAR(255)
    );
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255),
      course_id BIGINT,
      instructor_id BIGINT,
      hourly_rate_override NUMERIC(12,2),
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT,
      teacher_id BIGINT,
      teaching_role VARCHAR(30) DEFAULT 'lead',
      hourly_rate_override NUMERIC(12,2),
      status VARCHAR(30) DEFAULT 'active'
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT,
      title VARCHAR(255),
      start_time TIMESTAMPTZ,
      end_time TIMESTAMPTZ,
      duration_hours NUMERIC(4,2),
      status VARCHAR(30) DEFAULT 'ended',
      is_payable BOOLEAN DEFAULT TRUE
    );
    CREATE TABLE audit_logs (
      id BIGSERIAL PRIMARY KEY,
      actor_id BIGINT,
      action VARCHAR(100),
      entity_type VARCHAR(100),
      entity_id BIGINT,
      details JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  const admin = (await db.query("INSERT INTO users (username, email, role) VALUES ('boss', 'boss@csca.vn', 'admin') RETURNING id")).rows[0];
  const teacherA = (await db.query("INSERT INTO users (username, email, role, hourly_rate) VALUES ('gv_a', 'a@csca.vn', 'creator', 250000) RETURNING id")).rows[0];
  const teacherB = (await db.query("INSERT INTO users (username, email, role, hourly_rate) VALUES ('gv_b', 'b@csca.vn', 'creator', 300000) RETURNING id")).rows[0];

  // 1. Default state: Admin can always view; all teachers are locked
  assert.equal(await canTeacherViewOwnSalary(admin.id, db), true);
  assert.equal(await canTeacherViewOwnSalary(teacherA.id, db), false);
  assert.equal(await canTeacherViewOwnSalary(teacherB.id, db), false);

  let overview = await getAllTeachersSalaryOverview(db);
  assert.equal(overview.kpis.salaryVisibleCount, 0);
  assert.equal(overview.kpis.nonAdminTeachersCount, 2);

  // 2. Admin designates only teacherA to view salary
  await updateTeacherSalaryVisibility({ teacherId: teacherA.id, visible: true, actorId: admin.id, db });
  assert.equal(await canTeacherViewOwnSalary(teacherA.id, db), true);
  assert.equal(await canTeacherViewOwnSalary(teacherB.id, db), false);

  const detailA = await getTeacherSalaryDetail(teacherA.id, db);
  assert.equal(detailA.teacher.salaryVisibleToTeacher, true);

  overview = await getAllTeachersSalaryOverview(db);
  assert.equal(overview.kpis.salaryVisibleCount, 1);

  // 3. Admin bulk-locks everyone again after end-of-term summary
  const bulkRes = await bulkUpdateTeacherSalaryVisibility({ visible: false, actorId: admin.id, db });
  assert.equal(bulkRes.updatedCount, 2);
  assert.equal(await canTeacherViewOwnSalary(teacherA.id, db), false);
  assert.equal(await canTeacherViewOwnSalary(teacherB.id, db), false);
  assert.equal(await canTeacherViewOwnSalary(admin.id, db), true);
});
