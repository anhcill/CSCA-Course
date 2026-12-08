export const WORKSPACES = {
  ADMIN: 'admin',
  TEACHER: 'teacher',
  STUDENT: 'student',
};

/**
 * Determines which workspace UI is currently active based on pathname.
 * Returns 'admin' | 'teacher' | 'student' | 'public'.
 */
export function getActiveWorkspace(pathname = '/') {
  const p = String(pathname || '/');
  if (p === '/admin' || p.startsWith('/admin/')) return WORKSPACES.ADMIN;
  if (
    p === '/lms/teach'
    || p.startsWith('/lms/teach/')
    || p === '/lms/teacher-hub'
    || p.startsWith('/lms/teacher/')
  ) {
    return WORKSPACES.TEACHER;
  }
  if (p === '/lms' || p.startsWith('/lms/')) return WORKSPACES.STUDENT;
  return 'public';
}

/**
 * Smart route mapping so an Admin switching between Admin / Teacher / Student
 * lands on the equivalent feature page (e.g. Calendar <-> Calendar, Files <-> Files)
 * instead of always losing context back to the dashboard.
 */
export function resolveWorkspaceTargetPath(targetWorkspace, currentPathname = '/') {
  const p = String(currentPathname || '/');

  const isCalendar = (
    p.startsWith('/admin/calendar')
    || p.startsWith('/lms/teach/calendar')
    || p.startsWith('/lms/teacher/schedule')
    || p.startsWith('/lms/calendar')
    || p.startsWith('/lms/live-schedule')
    || p.includes('/calendar')
  );
  const isFiles = (
    p.startsWith('/admin/files')
    || p.startsWith('/lms/teach/files')
    || p.startsWith('/lms/teacher/files')
    || p.startsWith('/lms/files')
    || p.startsWith('/lms/materials')
  );
  const isAssessments = (
    p.startsWith('/admin/quizzes')
    || p.startsWith('/admin/assignments')
    || p.startsWith('/lms/teacher/create')
    || p.startsWith('/lms/teach/create')
    || p.startsWith('/lms/teacher/quizzes')
    || p.startsWith('/lms/teach/quizzes')
    || p.startsWith('/lms/teacher/assignments')
    || p.startsWith('/lms/assignments')
    || p.startsWith('/lms/quiz')
  );
  const isClasses = (
    p.startsWith('/admin/classes')
    || p.startsWith('/lms/teach/classes')
    || p.startsWith('/lms/teacher/classes')
    || p.startsWith('/lms/my-learning')
    || p.startsWith('/lms/courses')
  );
  const isFormulas = p.startsWith('/admin/formulas') || p.startsWith('/lms/formulas');
  const isRecordings = p.startsWith('/admin/recordings') || p.startsWith('/lms/recordings');
  const isSettings = p.startsWith('/lms/teach/settings') || p.startsWith('/lms/settings');

  if (targetWorkspace === WORKSPACES.ADMIN) {
    if (isCalendar) return '/admin/calendar';
    if (isFiles) return '/admin/files';
    if (isAssessments) return '/admin/quizzes';
    if (isClasses) return '/admin/classes';
    if (isFormulas) return '/admin/formulas';
    if (isRecordings) return '/admin/recordings';
    return '/admin/dashboard';
  }

  if (targetWorkspace === WORKSPACES.TEACHER) {
    if (isCalendar) return '/lms/teach/calendar';
    if (isFiles) return '/lms/teach/files';
    if (isAssessments) return '/lms/teacher/quizzes';
    if (isClasses) return '/lms/teach/classes';
    if (isSettings) return '/lms/teach/settings';
    return '/lms/teach';
  }

  if (targetWorkspace === WORKSPACES.STUDENT) {
    if (isCalendar) return '/lms/calendar';
    if (isFiles) return '/lms/files';
    if (isAssessments) return '/lms/assignments';
    if (isClasses) return '/lms/my-learning';
    if (isFormulas) return '/lms/formulas';
    if (isRecordings) return '/lms/recordings';
    if (isSettings) return '/lms/settings';
    return '/lms/dashboard';
  }

  return '/';
}
