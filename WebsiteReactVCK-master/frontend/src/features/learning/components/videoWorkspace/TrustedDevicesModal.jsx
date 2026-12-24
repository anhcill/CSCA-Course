import { useEffect } from "react";
import { Laptop, Lock, ShieldCheck, Smartphone, X } from "lucide-react";

export default function TrustedDevicesModal({
  isOpen = false,
  onClose,
  deviceList = [],
  deviceLoading = false,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trusted-devices-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h3
                id="trusted-devices-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Thiết bị tin cậy
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Giới hạn tối đa 2 thiết bị / trình duyệt xem khóa học Video
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Đóng cửa sổ thiết bị tin cậy"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Explanation Notice */}
        <div className="space-y-1 rounded-xl border border-blue-200/80 bg-blue-50/70 p-3.5 text-xs text-slate-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-slate-300">
          <p className="flex items-center gap-1.5 font-bold text-blue-800 dark:text-blue-300">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>Chính sách bảo mật khóa học video</span>
          </p>
          <p className="leading-relaxed">
            Trình duyệt này đã được ghi nhớ; khi đăng xuất rồi đăng nhập lại trên cùng trình duyệt sẽ{" "}
            <strong>không chiếm thêm thiết bị</strong>. Học viên chỉ xem danh sách thiết bị; liên hệ Admin nếu cần đổi máy mới.
          </p>
        </div>

        {/* Devices list */}
        <div className="space-y-2.5 pt-1">
          {deviceLoading ? (
            <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
              Đang tải danh sách thiết bị...
            </p>
          ) : deviceList.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
              Chưa có thiết bị nào được lưu.
            </p>
          ) : (
            deviceList.map((dev) => {
              const isMobile =
                dev.deviceName?.toLowerCase().includes("mobile")
                || dev.deviceName?.toLowerCase().includes("android")
                || dev.deviceName?.toLowerCase().includes("iphone");

              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {isMobile ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {dev.deviceName || "Trình duyệt Web"}
                        </p>
                        {dev.isCurrent && (
                          <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                            Hiện tại
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        IP: {dev.lastIp || "127.0.0.1"} · Đăng nhập:{" "}
                        {new Date(dev.lastLoginAt || Date.now()).toLocaleDateString("vi-VN")}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      dev.isRecordDevice
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {dev.isRecordDevice ? "Slot Video" : "Đăng nhập LMS"}
                  </span>
                </div>
              );
            })
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
}
