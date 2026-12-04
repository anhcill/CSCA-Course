import { createContext } from "react";

// Shares global loading overlay visibility and workspace mode with <Loading />,
// avoiding circular imports between Loading.jsx and LoadingContext.jsx.
export const LoadingOverlayStateContext = createContext({
  visible: false,
  isWorkspace: null,
});

/**
 * LMS (student & teacher), Admin, Video Course Workspace, Quiz, and Assignment routes
 * use a clean, compact traditional spinner for a fast workspace experience.
 * Public website routes (Home, Courses, Course Detail, Community/Post, About, Profile, SSO)
 * use the smooth study Lottie animation.
 */
export function isWorkspaceLoadingPath(pathname = "") {
  const path = String(pathname || "");
  return (
    path === "/lms" ||
    path.startsWith("/lms/") ||
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path.startsWith("/video-courses/") ||
    path.startsWith("/quizzes/") ||
    path.startsWith("/assignments/")
  );
}
