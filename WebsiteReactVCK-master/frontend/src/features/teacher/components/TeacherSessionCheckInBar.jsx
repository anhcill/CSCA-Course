import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Camera,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  LogIn,
  LogOut,
  ReceiptText,
  ScanFace,
  ShieldCheck,
} from "lucide-react";
import { useAuthContext } from "../../../context/AuthContext";
import { fetchTeacherSessionFaceState } from "../../api/teacherFaceAttendanceClient";
import AttendanceReceiptModal from "./AttendanceReceiptModal.jsx";
import FaceEnrollmentModal from "./FaceEnrollmentModal.jsx";

const AwsFaceLivenessModal = lazy(() => import("./AwsFaceLivenessModal.jsx"));

const formatTime = (value) => {
  if (!value) return "--:--";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "--:--"
    : d.toLocaleTimeString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
};

const formatDuration = (minutes) => {
  if (minutes === null || minutes === undefined || !Number.isFinite(Number(minutes))) return null;
  const total = Math.max(0, Math.round(Number(minutes)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h}h${m > 0 ? ` ${m}p` : ""}` : `${m}p`;
};

export default function TeacherSessionCheckInBar({ sessionId, sessionTitle }) {
  const { authUser } = useAuthContext();
  const isAdmin = authUser?.role === "admin";

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [enrollModalOpen, setEnrollModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState(null);
  const [receiptState, setReceiptState] = useState(null);

  const loadState = useCallback(async () => {
    if (!sessionId) return;
    try {
      setLoading(true);
      const res = await fetchTeacherSessionFaceState(sessionId);
      setState(res?.data || null);
    } catch {
      setState(null);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadState();
    const onAttendanceUpdated = () => loadState();
    window.addEventListener("csca:teacher-face-attendance-updated", onAttendanceUpdated);
    return () => window.removeEventListener("csca:teacher-face-attendance-updated", onAttendanceUpdated);
  }, [loadState]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-white/80 bg-white/90 px-4 py-2.5 text-xs text-slate-500 shadow-2xs dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
        Đang tải chấm công...
      </div>
    );
  }

  if (!state) return null;

  const { enrollment, attendance, policies } = state;
  const enrollmentStatus = enrollment?.status || "not_enrolled";
  const enrollmentApproved = enrollmentStatus === "approved";
  const canAttend = enrollmentApproved;

  const sessionInfo = {
    id: sessionId,
    title: sessionTitle || state?.session?.title,
    classCode: state?.session?.classCode,
    classTitle: state?.session?.classTitle,
    startTime: state?.session?.startTime,
    endTime: state?.session?.endTime,
    liveClassId: state?.session?.liveClassId,
  };

  const handleAction = (type) => {
    setModalConfig({ type, adminTestMode: false });
  };

  return (
    <>
      <section className="rounded-2xl border border-white/85 bg-white/95 p-3.5 sm:px-4 shadow-[0_8px_28px_rgba(32,78,120,0.07)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Left: Compact Status Pills */}
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-black text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-800 dark:text-sky-300">
              <ScanFace className="h-3.5 w-3.5" />
              Face ID
            </span>

            {!canAttend ? (
              enrollmentStatus === "pending_approval" ? (
                <Link
                  to={isAdmin ? "/admin/salaries" : "/lms/teach/settings#face-enrollment"}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300"
                >
                  <Clock className="h-3.5 w-3.5" />
                  Đang chờ Admin xác nhận khuôn mặt
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => setEnrollModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Đăng ký Face ID ngay
                </button>
              )
            ) : (
              <>
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/90 px-2.5 py-1 dark:border-slate-700/80 dark:bg-slate-800/70">
                  <LogIn className="h-3.5 w-3.5 text-indigo-600 dark:text-sky-400" />
                  <span className="text-slate-500 dark:text-slate-400">Vào</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white">
                    {attendance?.checkInAt ? formatTime(attendance.checkInAt) : "--:--"}
                  </span>
                  {attendance?.checkInStatus === "late" && (
                    <span className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      +{attendance.lateMinutes}p
                    </span>
                  )}
                </div>

                <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/90 px-2.5 py-1 dark:border-slate-700/80 dark:bg-slate-800/70">
                  <LogOut className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-slate-500 dark:text-slate-400">Ra</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white">
                    {attendance?.checkOutAt ? formatTime(attendance.checkOutAt) : "--:--"}
                  </span>
                  {attendance?.checkOutStatus === "early_leave" && (
                    <span className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      -{attendance.earlyLeaveMinutes}p
                    </span>
                  )}
                </div>

                {attendance?.actualDurationMinutes !== null && attendance?.actualDurationMinutes !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-950/60 dark:border-sky-800 dark:text-sky-300">
                    <Clock className="h-3 w-3" /> Thực tế {formatDuration(attendance.actualDurationMinutes)}
                  </span>
                )}

                {attendance?.payrollEligible ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" /> Đủ công
                  </span>
                ) : attendance?.checkInAt && !attendance?.checkOutAt ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300">
                    <Clock className="h-3.5 w-3.5" /> Chưa chấm Ra
                  </span>
                ) : null}
              </>
            )}
          </div>

          {/* Right: Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canAttend && (
              !attendance?.checkInAt || attendance?.checkInStatus === "rejected" ? (
                <button
                  type="button"
                  disabled={!policies?.checkIn?.canCheckIn}
                  onClick={() => handleAction("check_in")}
                  title={policies?.checkIn?.reason || "Quét mặt chấm công Vào"}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {policies?.checkIn?.canCheckIn
                    ? "Chấm Vào"
                    : policies?.checkIn?.opensAt
                      ? `Mở ${formatTime(policies.checkIn.opensAt)}`
                      : "Chấm Vào"}
                </button>
              ) : !attendance?.checkOutAt || attendance?.checkOutStatus === "rejected" ? (
                <button
                  type="button"
                  disabled={!policies?.checkOut?.canCheckOut}
                  onClick={() => handleAction("check_out")}
                  title={policies?.checkOut?.reason || "Quét mặt chấm công Ra"}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Chấm Ra
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setReceiptState({
                      mode: "check_out",
                      record: attendance,
                      session: sessionInfo,
                      deviceLabel: "Quét khuôn mặt 3D",
                      latencyMs: null,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Đã xong · Xem phiếu
                </button>
              )
            )}

            {canAttend && attendance?.checkInAt && !attendance?.checkOutAt && (
              <button
                type="button"
                onClick={() =>
                  setReceiptState({
                    mode: "check_in",
                    record: attendance,
                    session: sessionInfo,
                    deviceLabel: "Quét khuôn mặt 3D",
                    latencyMs: null,
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ReceiptText className="h-3.5 w-3.5" /> Phiếu Vào
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => setModalConfig({ type: "admin_test", adminTestMode: true })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-violet-700"
              >
                <FlaskConical className="h-3.5 w-3.5" /> Quét thử
              </button>
            )}
          </div>
        </div>
      </section>

      <FaceEnrollmentModal
        isOpen={enrollModalOpen}
        onClose={() => setEnrollModalOpen(false)}
        onCompleted={loadState}
      />

      {modalConfig && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs">
              <div className="flex items-center gap-2 rounded-2xl bg-white px-5 py-4 text-xs font-bold text-slate-700 shadow-xl dark:bg-slate-900 dark:text-slate-100">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                Đang mở camera...
              </div>
            </div>
          }
        >
          <AwsFaceLivenessModal
            isOpen={Boolean(modalConfig)}
            adminTestMode={Boolean(modalConfig.adminTestMode)}
            defaultCompareTeacherId={authUser?.id ? String(authUser.id) : ""}
            sessionId={sessionId}
            sessionTitle={sessionTitle || state?.session?.title}
            sessionMeta={{
              classCode: state?.session?.classCode,
              classTitle: state?.session?.classTitle,
              startTime: state?.session?.startTime,
              endTime: state?.session?.endTime,
              lateMinutes: policies?.checkIn?.lateMinutes || 0,
              earlyLeaveMinutes: policies?.checkOut?.earlyLeaveMinutes || 0,
            }}
            type={modalConfig.type}
            onClose={() => setModalConfig(null)}
            onSuccess={(resultData) => {
              if (!modalConfig.adminTestMode) {
                const completedType = modalConfig.type === "check_out" ? "check_out" : "check_in";
                setModalConfig(null);
                setReceiptState({
                  mode: completedType,
                  record: resultData || null,
                  session: sessionInfo,
                  deviceLabel: "Quét khuôn mặt 3D",
                  latencyMs: null,
                });
                loadState();
              }
            }}
          />
        </Suspense>
      )}

      <AttendanceReceiptModal
        isOpen={Boolean(receiptState)}
        mode={receiptState?.mode || "check_in"}
        record={receiptState?.record || null}
        session={receiptState?.session || null}
        teacherName={authUser?.fullName || authUser?.username || ""}
        deviceLabel={receiptState?.deviceLabel || "Quét khuôn mặt 3D"}
        biometricKind="face_id"
        latencyMs={receiptState?.latencyMs ?? null}
        onClose={() => setReceiptState(null)}
      />
    </>
  );
}
