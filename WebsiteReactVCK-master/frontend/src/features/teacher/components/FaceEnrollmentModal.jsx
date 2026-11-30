import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuthContext } from "../../../context/AuthContext";
import {
  reviewAdminTeacherFaceEnrollment,
  submitTeacherFaceEnrollment,
} from "../../api/teacherFaceAttendanceClient";

export default function FaceEnrollmentModal({ isOpen, onClose, onCompleted }) {
  const { authUser } = useAuthContext();
  const isAdmin = authUser?.role === "admin";

  const [step, setStep] = useState("camera"); // camera | preview | submitted | approved
  const [cameraError, setCameraError] = useState("");
  const [capturedBlob, setCapturedBlob] = useState(null);
  const [capturedPreview, setCapturedPreview] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [approving, setApproving] = useState(false);

  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const attachVideoRef = useCallback((videoEl) => {
    videoRef.current = videoEl;
    if (videoEl && streamRef.current) {
      if (videoEl.srcObject !== streamRef.current) {
        videoEl.srcObject = streamRef.current;
      }
      videoEl.play().catch(() => {});
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError("");
    setCapturedBlob(null);
    setCapturedPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return "";
    });
    setStep("camera");
    stopCamera();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError("Chưa có quyền Camera. Vui lòng cấp quyền truy cập Camera rồi thử lại.");
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return undefined;
    }
    startCamera();
    return () => stopCamera();
  }, [isOpen, startCamera, stopCamera]);

  useEffect(() => () => {
    if (capturedPreview) URL.revokeObjectURL(capturedPreview);
  }, [capturedPreview]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      toast.error("Camera chưa sẵn sàng, chờ 1 giây.");
      return;
    }
    const canvas = document.createElement("canvas");
    const size = Math.min(video.videoWidth, video.videoHeight, 720);
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const sx = (video.videoWidth - size) / 2;
    const sy = (video.videoHeight - size) / 2;
    ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);

    canvas.toBlob(
      (blob) => {
        if (!blob) return toast.error("Không thể chụp ảnh, vui lòng thử lại.");
        setCapturedBlob(blob);
        setCapturedPreview(URL.createObjectURL(blob));
        stopCamera();
        setStep("preview");
      },
      "image/jpeg",
      0.9,
    );
  };

  const handleSubmit = async () => {
    if (!capturedBlob || !consentAccepted) return;
    try {
      setSubmitting(true);
      await submitTeacherFaceEnrollment({ blob: capturedBlob, consentAccepted: true });
      toast.success("Đã gửi đăng ký khuôn mặt thành công!");
      window.dispatchEvent(new CustomEvent("csca:teacher-face-attendance-updated"));
      onCompleted?.();
      setStep("submitted");
    } catch (error) {
      toast.error(error?.message || "Không thể đăng ký khuôn mặt, vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminQuickApprove = async () => {
    if (!authUser?.id) return;
    try {
      setApproving(true);
      await reviewAdminTeacherFaceEnrollment(authUser.id, { action: "approve", note: "" });
      toast.success("Đã kích hoạt Face ID chấm công!");
      window.dispatchEvent(new CustomEvent("csca:teacher-face-attendance-updated"));
      onCompleted?.();
      setStep("approved");
    } catch (error) {
      toast.error(error?.message || "Không thể duyệt khuôn mặt");
    } finally {
      setApproving(false);
    }
  };

  const handleClose = () => {
    stopCamera();
    onClose?.();
  };

  if (!isOpen) return null;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Đăng ký Face ID chấm công"
      className="fixed inset-0 z-[135] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-sky-400">
              <ScanFace className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-black text-slate-900 dark:text-white">
                Đăng ký Face ID
              </h3>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Chụp 1 ảnh rõ mặt để bật chấm công
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Đóng"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {step === "camera" && (
            <div className="flex flex-col items-center gap-4">
              <div className="text-center space-y-1">
                <p className="text-sm font-black text-slate-900 dark:text-white">
                  Nhìn thẳng vào camera
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Giữ mặt ngay giữa khung hình, nơi đủ sáng và không đeo khẩu trang.
                </p>
              </div>

              {cameraError ? (
                <div className="w-full space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center dark:border-rose-900/60 dark:bg-rose-950/40">
                  <p className="text-xs font-medium text-rose-700 dark:text-rose-300">{cameraError}</p>
                  <button
                    type="button"
                    onClick={startCamera}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Thử mở lại camera
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative h-60 w-60 overflow-hidden rounded-full bg-slate-900 ring-4 ring-indigo-500/75 shadow-lg">
                    <video
                      ref={attachVideoRef}
                      playsInline
                      muted
                      autoPlay
                      className="h-full w-full -scale-x-100 object-cover"
                    />
                    <div className="pointer-events-none absolute inset-3 rounded-full border-2 border-dashed border-white/75" />
                  </div>

                  <button
                    type="button"
                    onClick={handleCapture}
                    className="inline-flex w-full max-w-[240px] items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-xs font-black text-white shadow-md transition hover:bg-indigo-700 active:scale-[0.98]"
                  >
                    <Camera className="h-4 w-4" /> Chụp ảnh khuôn mặt
                  </button>
                </>
              )}
            </div>
          )}

          {step === "preview" && (
            <div className="flex flex-col items-center gap-4">
              <p className="text-sm font-black text-slate-900 dark:text-white">
                Xem lại ảnh khuôn mặt
              </p>

              <img
                src={capturedPreview}
                alt="Ảnh khuôn mặt xem trước"
                className="h-56 w-56 rounded-full object-cover ring-4 ring-emerald-500/70 shadow-lg"
              />

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="h-4 w-4 rounded accent-indigo-600"
                />
                <span>Đồng ý dùng ảnh này để chấm công giảng dạy</span>
              </label>

              <div className="flex w-full items-center gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={startCamera}
                  className="flex-1 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Chụp lại
                </button>
                <button
                  type="button"
                  disabled={submitting || !consentAccepted}
                  onClick={handleSubmit}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {submitting ? "Đang lưu..." : "Gửi đăng ký"}
                </button>
              </div>
            </div>
          )}

          {step === "submitted" && (
            <div className="space-y-4 py-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 ring-8 ring-emerald-50 dark:bg-emerald-950/80 dark:text-emerald-400 dark:ring-emerald-950/40">
                <CheckCircle2 className="h-8 w-8" />
              </div>

              <div className="space-y-1">
                <h4 className="text-base font-black text-slate-900 dark:text-white">
                  Đã gửi đăng ký Face ID
                </h4>
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {isAdmin
                    ? "Bạn có thể kích hoạt ngay để bắt đầu quét khuôn mặt chấm công."
                    : "Ảnh khuôn mặt đã được gửi tới Quản trị viên xác nhận. Sau khi duyệt, bạn có thể quét Face ID chấm công ngay."}
                </p>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                {isAdmin && (
                  <button
                    type="button"
                    disabled={approving}
                    onClick={handleAdminQuickApprove}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {approving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                    Kích hoạt ngay
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  className={`rounded-xl py-2.5 text-xs font-bold ${
                    isAdmin
                      ? "flex-1 border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      : "w-full bg-indigo-600 text-white hover:bg-indigo-700"
                  }`}
                >
                  Xong
                </button>
              </div>
            </div>
          )}

          {step === "approved" && (
            <div className="space-y-4 py-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 ring-8 ring-emerald-50 dark:bg-emerald-950/80 dark:text-emerald-400 dark:ring-emerald-950/40">
                <ShieldCheck className="h-8 w-8" />
              </div>

              <div className="space-y-1">
                <h4 className="text-base font-black text-slate-900 dark:text-white">
                  Face ID đã sẵn sàng!
                </h4>
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Bạn có thể quét khuôn mặt để chấm công Vào/Ra ngay bây giờ.
                </p>
              </div>

              <button
                type="button"
                onClick={handleClose}
                className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white shadow-sm hover:bg-emerald-700"
              >
                Hoàn tất
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
