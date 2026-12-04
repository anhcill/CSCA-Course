/* eslint-disable react-refresh/only-export-components */
import React, { useContext, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { LottieSvg } from "lottie-react";
import loadingStudyUrl from "../assets/loading-study.json?url";
import {
  LoadingOverlayStateContext,
  isWorkspaceLoadingPath,
} from "../context/loadingOverlayState.js";

let cachedStudyLottieData = null;
let studyLottiePromise = null;

/**
 * Fetches and parses the study Lottie JSON once, then keeps it in memory
 * so every subsequent public <Loading /> mount renders immediately on frame 0
 * with zero network re-fetch or flicker.
 */
export function preloadStudyLottie() {
  if (cachedStudyLottieData) {
    return Promise.resolve(cachedStudyLottieData);
  }
  if (typeof window === "undefined") {
    return Promise.resolve(null);
  }
  if (!studyLottiePromise) {
    studyLottiePromise = fetch(loadingStudyUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch lottie (${res.status})`);
        return res.json();
      })
      .then((json) => {
        cachedStudyLottieData = json;
        return json;
      })
      .catch(() => null);
  }
  return studyLottiePromise;
}

// Warm up Lottie JSON immediately only on public website routes.
if (
  typeof window !== "undefined" &&
  !isWorkspaceLoadingPath(window.location?.pathname)
) {
  void preloadStudyLottie();
}

const LOTTIE_SIZE_MAP = {
  sm: "w-24 h-24",
  md: "w-44 h-44",
  lg: "w-56 h-56",
};

const SPINNER_SIZE_MAP = {
  sm: "h-6 w-6 border-2",
  md: "h-9 w-9 border-[3px]",
  lg: "h-11 w-11 border-[3px]",
};

/**
 * Loading component toàn hệ thống:
 * - Trang chủ & các trang công khai: animation Lottie nguyên bản mượt mà
 * - Khu vực LMS (học viên, giảng viên) & Admin: vòng xoay truyền thống đơn giản, gọn gàng
 * - Chế độ inline (fullScreen=false): tự ẩn nếu overlay toàn màn hình đang bật
 *   để tránh 2 loading chồng lên nhau.
 */
const Loading = ({
  loading = true,
  text,
  message,
  fullScreen = true,
  size = "md",
  className = "",
  backdropVariant = "frosted",
  animateInitial = true,
  footer = null,
  variant = "auto",
}) => {
  const overlayState = useContext(LoadingOverlayStateContext);
  const isGlobalOverlayVisible = Boolean(overlayState?.visible);
  const [lottieSrc] = useState(() => cachedStudyLottieData || loadingStudyUrl);

  const isWorkspaceRoute =
    typeof overlayState?.isWorkspace === "boolean"
      ? overlayState.isWorkspace
      : typeof window !== "undefined" && isWorkspaceLoadingPath(window.location?.pathname);

  const resolvedVariant =
    variant === "auto"
      ? isWorkspaceRoute
        ? "simple"
        : "lottie"
      : variant;

  const isSimple = resolvedVariant === "simple";
  const ariaLabel = (text !== undefined ? text : message) || "Đang tải";

  // Avoid rendering a duplicate inline loader underneath an active global overlay.
  if (!fullScreen && isGlobalOverlayVisible) {
    return loading ? (
      <div
        className={`w-full h-full ${isSimple ? "min-h-[120px]" : "min-h-[160px]"} bg-transparent ${className}`}
        aria-hidden="true"
      />
    ) : null;
  }

  const backdropClass = fullScreen
    ? isSimple
      ? "fixed inset-0 z-[9999] bg-white/[0.72] dark:bg-slate-950/[0.78] backdrop-blur-[3px]"
      : backdropVariant === "boot"
      ? "fixed inset-0 z-[9999] bg-[#f8fafc]/[0.96] dark:bg-slate-950/[0.96] backdrop-blur-md"
      : "fixed inset-0 z-[9999] bg-white/[0.72] dark:bg-slate-950/[0.76] backdrop-blur-[6px]"
    : `w-full h-full ${isSimple ? "min-h-[120px]" : "min-h-[160px]"} bg-transparent`;

  const fadeDuration = isSimple ? 0.18 : 0.4;

  return (
    <AnimatePresence initial={animateInitial}>
      {loading && (
        <motion.div
          key={isSimple ? "moly-simple-loading" : "moly-lottie-loading"}
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: fadeDuration, ease: [0.22, 1, 0.36, 1] }}
          className={`${backdropClass} flex flex-col items-center justify-center ${className}`}
        >
          {isSimple ? (
            <div className="flex flex-col items-center justify-center p-2 select-none">
              <div
                className={`${SPINNER_SIZE_MAP[size] || SPINNER_SIZE_MAP.md} animate-spin rounded-full border-slate-200/90 border-t-blue-600 dark:border-slate-700/80 dark:border-t-sky-400 motion-reduce:animate-none`}
              />
              {footer && <div className="mt-4">{footer}</div>}
            </div>
          ) : (
            <motion.div
              initial={{ opacity: animateInitial ? 0 : 1, scale: animateInitial ? 0.96 : 1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col items-center justify-center p-3 select-none"
            >
              <div
                className={`relative ${LOTTIE_SIZE_MAP[size] || LOTTIE_SIZE_MAP.md} flex items-center justify-center pointer-events-none dark:drop-shadow-[0_0_14px_rgba(255,255,255,0.24)]`}
              >
                <LottieSvg
                  src={lottieSrc}
                  loop={true}
                  autoplay={true}
                  className="w-full h-full"
                  style={{ width: "100%", height: "100%" }}
                />
              </div>

              {footer && <div className="mt-4">{footer}</div>}
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default React.memo(Loading);
