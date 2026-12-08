import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACES,
  getActiveWorkspace,
  resolveWorkspaceTargetPath,
} from './adminWorkspaceSwitch.js';

test('getActiveWorkspace detects admin, teacher, student, and public paths', () => {
  assert.equal(getActiveWorkspace('/admin/calendar'), WORKSPACES.ADMIN);
  assert.equal(getActiveWorkspace('/lms/teach/calendar'), WORKSPACES.TEACHER);
  assert.equal(getActiveWorkspace('/lms/teacher/quizzes'), WORKSPACES.TEACHER);
  assert.equal(getActiveWorkspace('/lms/teacher/create'), WORKSPACES.TEACHER);
  assert.equal(getActiveWorkspace('/lms/teach/create'), WORKSPACES.TEACHER);
  assert.equal(getActiveWorkspace('/lms/calendar'), WORKSPACES.STUDENT);
  assert.equal(getActiveWorkspace('/lms/dashboard'), WORKSPACES.STUDENT);
  assert.equal(getActiveWorkspace('/'), 'public');
});

test('resolveWorkspaceTargetPath maps equivalent calendar pages across all 3 workspaces', () => {
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.TEACHER, '/lms/calendar'), '/lms/teach/calendar');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.ADMIN, '/lms/calendar'), '/admin/calendar');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.STUDENT, '/lms/teach/calendar'), '/lms/calendar');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.STUDENT, '/admin/calendar'), '/lms/calendar');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.TEACHER, '/admin/calendar'), '/lms/teach/calendar');
});

test('resolveWorkspaceTargetPath maps files, quizzes, classes, and falls back to workspace home', () => {
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.STUDENT, '/lms/teach/files'), '/lms/files');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.ADMIN, '/lms/files'), '/admin/files');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.STUDENT, '/admin/quizzes'), '/lms/assignments');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.ADMIN, '/lms/teacher/create'), '/admin/quizzes');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.STUDENT, '/lms/teacher/create'), '/lms/assignments');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.TEACHER, '/lms/my-learning'), '/lms/teach/classes');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.STUDENT, '/admin/users'), '/lms/dashboard');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.TEACHER, '/'), '/lms/teach');
  assert.equal(resolveWorkspaceTargetPath(WORKSPACES.ADMIN, '/'), '/admin/dashboard');
});
