import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { forceFreshReload } from "../../utils/chunkRecovery.js";
import { useLoading } from "../../context/LoadingContext.jsx";

/**
 * Suspense & route-guard fallback unified into the single global Lottie overlay.
 * Acquires a hold on LoadingProvider so chained AuthGuard -> Layout Suspense -> Page Suspense
 * transitions stay as ONE uninterrupted Lottie animation without flashing or stacking.
 * If loading exceeds slowThresholdMs (12s), surfaces a reload recovery card inside the overlay.
 */
export default function RouteLoadingFallback({
  text = "",
  slowThresholdMs = 12_000,
}) {
  const { acquireHold, setSlowFooter } = useLoading();
  const [isSlow, setIsSlow] = useState(false);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    const release = acquireHold({ text, kind: "route" });
    return () => release();
  }, [acquireHold, text]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsSlow(true);
    }, slowThresholdMs);

    return () => window.clearTimeout(timer);
  }, [slowThresholdMs]);

  useEffect(() => {
    if (!isSlow) {
      setSlowFooter(null);
      return undefined;
    }

    const handleReload = () => {
      if (reloading) return;
      setReloading(true);
      void forceFreshReload({ clearCooldown: true });
    };

    setSlowFooter(
      <div className="flex max-w-sm flex-col items-center gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/95 p-4 text-center shadow-lg dark:border-amber-900/50 dark:bg-amber-950/90">
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Trang đang tải lâu hơn bình thường do kết nối mạng chậm hoặc hệ thống vừa cập nhật.
        </p>
        <button
          type="button"
          onClick={handleReload}
          disabled={reloading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 active:scale-95 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${reloading ? "animate-spin" : ""}`} />
          {reloading ? "Đang tải lại..." : "Tải lại trang"}
        </button>
      </div>
    );

    return () => setSlowFooter(null);
  }, [isSlow, reloading, setSlowFooter]);

  // Reserve subtle viewport space underneath the fixed global Lottie overlay
  // so the page doesn't collapse vertically while a lazy route mounts.
  return <div className="min-h-[60vh] w-full" aria-hidden="true" />;
}
