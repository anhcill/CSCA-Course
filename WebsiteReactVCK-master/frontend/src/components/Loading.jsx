import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { LottieSvg } from "lottie-react";
import loadingStudyUrl from "../assets/loading-study.json?url";

/**
 * Loading component toàn hệ thống:
 * - Vị trí: Chính giữa màn hình (Center)
 * - Thiết kế: Lottie animation học tập + dòng chữ trạng thái (tùy chọn)
 * - Chế độ fullScreen: nền mờ trong suốt nhẹ (frosted glass / backdrop-blur)
 * - Chế độ inline (fullScreen=false): nền trong suốt hòa vào khung chứa
 */
const Loading = ({
  loading = true,
  text,
  message,
  fullScreen = true,
  size = "md",
  className = "",
}) => {
  if (!loading) return null;

  const displayText = text !== undefined ? text : message;

  const sizeMap = {
    sm: {
      lottie: "w-24 h-24",
      text: "text-xs",
    },
    md: {
      lottie: "w-44 h-44",
      text: "text-sm",
    },
    lg: {
      lottie: "w-56 h-56",
      text: "text-base",
    },
  };

  const currentSize = sizeMap[size] || sizeMap.md;

  const content = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={`
        ${
          fullScreen
            ? "fixed inset-0 z-[9999] bg-white/[0.55] dark:bg-slate-900/60 backdrop-blur-[4px]"
            : "w-full h-full min-h-[160px] bg-transparent"
        }
        flex flex-col items-center justify-center
        ${className}
      `}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        className="flex flex-col items-center justify-center p-3 select-none"
      >
        {/* Lottie Loading Animation */}
        <div
          className={`relative ${currentSize.lottie} flex items-center justify-center pointer-events-none dark:drop-shadow-[0_0_12px_rgba(255,255,255,0.28)]`}
        >
          <LottieSvg
            src={loadingStudyUrl}
            loop={true}
            autoplay={true}
            className="w-full h-full"
            style={{ width: "100%", height: "100%" }}
          />
        </div>

        {/* Chữ mô tả trạng thái bên dưới (khi trang có truyền text riêng) */}
        {displayText && displayText !== "Đang tải..." && (
          <p
            className={`-mt-1 ${currentSize.text} font-semibold text-slate-700 dark:text-slate-200 tracking-wide text-center max-w-xs drop-shadow-[0_1px_2px_rgba(255,255,255,0.85)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]`}
          >
            {displayText}
          </p>
        )}
      </motion.div>
    </motion.div>
  );

  return <AnimatePresence>{loading && content}</AnimatePresence>;
};

export default React.memo(Loading);
