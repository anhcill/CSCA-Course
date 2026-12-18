import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  LogIn,
  LogOut,
  ReceiptText,
  RefreshCw,
  ScanFace,
  ShieldCheck,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuthContext } from "../../../context/AuthContext";
import {
  fetchTeacherTodaySmartAttendance,
  reviewAdminTeacherFaceEnrollment,
} from "../../api/teacherFaceAttendanceClient";
import AttendanceReceiptModal from "./AttendanceReceiptModal.jsx";
import FaceEnrollmentModal from "./FaceEnrollmentModal.jsx";

const AwsFaceLivenessModal = lazy(() => import("./AwsFaceLivenessModal.jsx"));

const fmtTime = (value) => {
  if (!value) return "--:--";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "--:--"
    : d.toLocaleTimeString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
};

const fmtExactTime = (value) => {
  if (!value) return "--:--:--";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "--:--:--"
    : d.toLocaleTimeString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
};

export default function TeacherHeaderAttendanceButton({ isDarkMode, variant = "header" }) {
  const { authUser } = useAuthContext();
  const isAdmin = authUser?.role === "admin";
  const isDock = variant === "dock";

  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [approvingSelf, setApprovingSelf] = useState(false);
  const [enrollModalOpen, setEnrollModalOpen] = useState(false);
  const [activeModal, setActiveModal] = useState(null);
  const [receiptState, setReceiptState] = useState(null);
  const containerRef = useRef(null);

  const loadToday = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchTeacherTodaySmartAttendance();
      setData(res?.data || null);
    } catch {
      // ignore background header fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadToday();
    const onAttendanceUpdated = () => loadToday();
    window.addEventListener("csca:teacher-face-attendance-updated", onAttendanceUpdated);
    return () => window.removeEventListener("csca:teacher-face-attendance-updated", onAttendanceUpdated);
  }, [loadToday]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onEscape);
    };
  }, []);

  const enrollment = data?.enrollment || null;
  const enrollmentStatus = enrollment?.status || "not_enrolled";
  const enrollmentApproved = enrollmentStatus === "approved";
  const canAttend = enrollmentApproved;

  const recommended = data?.recommended || null;
  const sessions = data?.sessions || [];
  const summary = data?.summary || { totalTodaySessions: 0, completedTodayCount: 0 };

  const isCheckInReady = canAttend && recommended?.actionType === "check_in";
  const isCheckOutReady = canAttend && recommended?.actionType === "check_out";
  const isAllDone = canAttend && recommended?.actionType === "completed_today" && summary.totalTodaySessions > 0;

  const triggerAttendance = (session, type) => {
    setOpen(false);
    setActiveModal({ session, type, adminTestMode: false });
  };

  const handleAdminSelfApprove = async () => {
    if (!authUser?.id) return;
    try {
      setApprovingSelf(true);
      await reviewAdminTeacherFaceEnrollment(authUser.id, { action: "approve", note: "" });
      toast.success("Đã kích hoạt Face ID chấm công!");
      await loadToday();
      window.dispatchEvent(new CustomEvent("csca:teacher-face-attendance-updated"));
    } catch (error) {
      toast.error(error?.message || "Không thể kích hoạt Face ID");
    } finally {
      setApprovingSelf(false);
    }
  };

  const triggerClass = isCheckInReady
    ? "border-indigo-400/70 bg-indigo-600 text-white shadow-md shadow-indigo-600/30 hover:bg-indigo-500"
    : isCheckOutReady
      ? "border-emerald-400/70 bg-emerald-600 text-white shadow-md shadow-emerald-600/30 hover:bg-emerald-500"
      : !isDarkMode
        ? "border-white/85 bg-[#e4f4ff]/85 text-[#17365f] shadow-[0_5px_18px_rgba(32,91,135,0.18)] backdrop-blur-md hover:bg-white hover:text-blue-700"
        : "border-slate-700 bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white shadow-sm";

  const triggerLabel = isCheckInReady
    ? "Chấm Vào"
    : isCheckOutReady
      ? "Chấm Ra"
      : isAllDone
        ? "Đã chấm"
        : "Chấm công";

  const dockLabel = isCheckInReady
    ? "Chấm Vào"
    : isCheckOutReady
      ? "Chấm Ra"
      : "Face ID";

  const dockCircleClass = isCheckInReady
    ? "bg-gradient-to-br from-indigo-500 via-blue-600 to-indigo-700 text-white ring-2 ring-indigo-300/60 shadow-[0_8px_22px_rgba(79,70,229,0.48)]"
    : isCheckOutReady
      ? "bg-gradient-to-br from-emerald-500 via-teal-600 to-emerald-700 text-white ring-2 ring-emerald-300/60 shadow-[0_8px_22px_rgba(16,185,129,0.48)]"
      : isAllDone
        ? "bg-gradient-to-br from-emerald-600 to-teal-700 text-white ring-2 ring-emerald-300/50 shadow-[0_8px_20px_rgba(16,185,129,0.35)]"
        : !isDarkMode
          ? "bg-gradient-to-br from-blue-600 via-indigo-600 to-blue-700 text-white ring-2 ring-white/90 shadow-[0_8px_22px_rgba(37,99,235,0.38)]"
          : "bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-700 text-white ring-2 ring-slate-800 shadow-[0_8px_24px_rgba(56,189,248,0.35)]";

  const popoverClass = isDock
    ? "fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[60] max-h-[calc(100dvh-7.5rem)] overflow-hidden rounded-3xl border border-[#c4def0] bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
    : "fixed inset-x-3 top-[4.5rem] z-[60] max-h-[calc(100dvh-5.5rem)] overflow-hidden rounded-2xl border border-[#c4def0] bg-white/95 shadow-2xl backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(20.5rem,calc(100vw-2rem))]";

  return (
    <>
      <div ref={containerRef} className={isDock ? "relative flex flex-col items-center justify-start" : "relative"}>
        {isDock ? (
          <button
            type="button"
            onClick={() => {
              const next = !open;
              setOpen(next);
              if (next) loadToday();
            }}
            aria-expanded={open}
            aria-label="Chấm công Face ID"
            title="Chấm công Face ID"
            className="group flex flex-col items-center focus:outline-none"
          >
            <span
              className={`relative -mt-[26px] flex h-[52px] w-[52px] items-center justify-center rounded-full transition-transform duration-200 active:scale-95 ${dockCircleClass} ${
                open ? "scale-105" : ""
              }`}
            >
              {isAllDone ? (
                <ShieldCheck className="h-6 w-6" />
              ) : (
                <ScanFace className="h-6 w-6" />
              )}
              {(isCheckInReady || isCheckOutReady) && (
                <span className="absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white dark:bg-slate-900">
                  <span
                    className={`h-2.5 w-2.5 rounded-full animate-ping absolute ${
                      isCheckOutReady ? "bg-emerald-400" : "bg-indigo-400"
                    }`}
                  />
                  <span
                    className={`relative h-2 w-2 rounded-full ${
                      isCheckOutReady ? "bg-emerald-500" : "bg-indigo-500"
                    }`}
                  />
                </span>
              )}
            </span>
            <span
              className={`mt-2 truncate text-[10px] font-black leading-none ${
                isCheckInReady
                  ? "text-indigo-600 dark:text-sky-400"
                  : isCheckOutReady || isAllDone
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-[#17365f] dark:text-sky-300"
              }`}
            >
              {dockLabel}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              const next = !open;
              setOpen(next);
              if (next) loadToday();
            }}
            aria-expanded={open}
            title="Chấm công Face ID"
            className={`relative inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition ${triggerClass}`}
          >
            {isAllDone ? (
              <ShieldCheck className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
            ) : (
              <ScanFace className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">{triggerLabel}</span>
            {(isCheckInReady || isCheckOutReady) && (
              <span className="flex h-2 w-2 rounded-full bg-white animate-pulse" />
            )}
          </button>
        )}

        {open && isDock && (
          <button
            type="button"
            aria-label="Đóng bảng chấm công"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[55] bg-slate-950/40 backdrop-blur-[1px]"
          />
        )}

        {open && (
          <div className={popoverClass}>
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <ScanFace className="h-4 w-4 shrink-0 text-indigo-600 dark:text-sky-400" />
                <span className="truncate text-xs font-black text-slate-900 dark:text-white">
                  Chấm công · Face ID
                </span>
              </div>
              <button
                type="button"
                onClick={loadToday}
                disabled={loading}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-sky-400"
                title="Làm mới"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>

            <div className="max-h-[calc(100dvh-10rem)] overflow-y-auto p-3 space-y-2.5 text-xs sm:max-h-[70vh]">
              {/* Inline Face ID Registration CTA — right on main screen */}
              {!enrollmentApproved ? (
                enrollmentStatus === "pending_approval" ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-2.5 dark:border-amber-800/70 dark:bg-amber-950/40 space-y-2">
                    <p className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      Ảnh khuôn mặt đang chờ Admin xác nhận
                    </p>
                    <div className="flex items-center gap-2">
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={approvingSelf}
                          onClick={handleAdminSelfApprove}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {approvingSelf ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                          Kích hoạt ngay
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          setEnrollModalOpen(true);
                        }}
                        className="text-[11px] font-bold text-amber-900 underline hover:text-amber-700 dark:text-amber-200"
                      >
                        Chụp lại
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setEnrollModalOpen(true);
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
                  >
                    <Camera className="h-4 w-4" />
                    {enrollmentStatus === "rejected" || enrollmentStatus === "unlocked"
                      ? "Chụp lại khuôn mặt ngay"
                      : "Đăng ký Face ID ngay"}
                  </button>
                )
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/40">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" /> Face ID đã sẵn sàng
                  </span>
                  <Link
                    to="/lms/teach/settings#face-enrollment"
                    onClick={() => setOpen(false)}
                    className="text-[11px] font-bold text-emerald-700 underline hover:text-emerald-800 dark:text-emerald-300"
                  >
                    Ảnh mẫu
                  </Link>
                </div>
              )}

              {/* Recommended active session */}
              {recommended?.session && canAttend && (
                <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/80 p-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-900 dark:text-white truncate">
                      {recommended.session.title}
                    </p>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-indigo-700 dark:text-sky-300">
                      {fmtTime(recommended.session.startTime)}–{fmtTime(recommended.session.endTime)}
                    </span>
                  </div>

                  {isCheckInReady && (
                    <button
                      type="button"
                      onClick={() => triggerAttendance(recommended.session, "check_in")}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-black text-white shadow-sm hover:bg-indigo-700"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      Quét mặt · Chấm Vào
                    </button>
                  )}

                  {isCheckOutReady && (
                    <button
                      type="button"
                      onClick={() => triggerAttendance(recommended.session, "check_out")}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-black text-white shadow-sm hover:bg-emerald-700"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Quét mặt · Chấm Ra
                    </button>
                  )}

                  {recommended.actionType === "upcoming" && (
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700 dark:text-sky-300">
                      <Clock className="h-3.5 w-3.5" />
                      Mở từ {fmtTime(recommended.opensAt)}
                    </p>
                  )}
                </div>
              )}

              {/* Today's sessions */}
              {sessions.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="h-3 w-3" /> Hôm nay ({sessions.length})
                    </span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      {summary.completedTodayCount}/{summary.totalTodaySessions}
                    </span>
                  </p>
                  {sessions.map((sess) => {
                    const att = sess.attendance;
                    const canIn = canAttend && sess.policies?.checkIn?.canCheckIn;
                    const canOut = canAttend && sess.policies?.checkOut?.canCheckOut;
                    return (
                      <div
                        key={sess.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-800 dark:text-slate-100">
                            {sess.title}
                          </p>
                          <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {fmtTime(sess.startTime)}–{fmtTime(sess.endTime)}
                            {att?.checkInAt ? ` · Vào ${fmtExactTime(att.checkInAt)}` : ""}
                            {att?.checkOutAt ? ` · Ra ${fmtExactTime(att.checkOutAt)}` : ""}
                          </p>
                        </div>
                        {att?.payrollEligible ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              setReceiptState({
                                mode: "check_out",
                                record: att,
                                session: sess,
                                deviceLabel: "Quét khuôn mặt 3D",
                                latencyMs: null,
                              });
                            }}
                            title="Xem biên lai chấm công"
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Phiếu
                          </button>
                        ) : canOut ? (
                          <button
                            type="button"
                            onClick={() => triggerAttendance(sess, "check_out")}
                            className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                          >
                            Ra
                          </button>
                        ) : canIn ? (
                          <button
                            type="button"
                            onClick={() => triggerAttendance(sess, "check_in")}
                            className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
                          >
                            Vào
                          </button>
                        ) : att?.checkInAt ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              setReceiptState({
                                mode: att?.checkOutAt ? "check_out" : "check_in",
                                record: att,
                                session: sess,
                                deviceLabel: "Quét khuôn mặt 3D",
                                latencyMs: null,
                              });
                            }}
                            title="Xem phiếu chấm công"
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-sky-300"
                          >
                            <ReceiptText className="h-3 w-3" /> Phiếu
                          </button>
                        ) : (
                          <Link
                            to={`/lms/teach/classes/${sess.liveClassId}/sessions/${sess.id}`}
                            onClick={() => setOpen(false)}
                            className="shrink-0 text-[10px] font-bold text-indigo-600 hover:underline dark:text-sky-400"
                          >
                            Mở
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-slate-200 py-3 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  Hôm nay không có ca dạy
                </p>
              )}

              {isAdmin && (
                <div className="border-t border-slate-100 pt-2 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                  <Link
                    to="/admin/salaries"
                    onClick={() => setOpen(false)}
                    className="font-semibold text-indigo-600 hover:underline dark:text-sky-400"
                  >
                    Bảng lương & Duyệt mặt →
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setActiveModal({ session: null, type: "admin_test", adminTestMode: true });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2 py-1 font-bold text-violet-700 hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-300"
                  >
                    <FlaskConical className="h-3 w-3" /> Quét thử
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <FaceEnrollmentModal
        isOpen={enrollModalOpen}
        onClose={() => setEnrollModalOpen(false)}
        onCompleted={loadToday}
      />

      {activeModal && (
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
            isOpen={Boolean(activeModal)}
            adminTestMode={Boolean(activeModal.adminTestMode)}
            defaultCompareTeacherId={authUser?.id ? String(authUser.id) : ""}
            sessionId={activeModal.session?.id || 0}
            sessionTitle={activeModal.session?.title}
            sessionMeta={
              activeModal.session
                ? {
                    classCode: activeModal.session.classCode,
                    classTitle: activeModal.session.classTitle,
                    startTime: activeModal.session.startTime,
                    endTime: activeModal.session.endTime,
                    lateMinutes: activeModal.session.policies?.checkIn?.lateMinutes || 0,
                    earlyLeaveMinutes: activeModal.session.policies?.checkOut?.earlyLeaveMinutes || 0,
                  }
                : null
            }
            type={activeModal.type}
            onClose={() => setActiveModal(null)}
            onSuccess={(resultData) => {
              if (!activeModal.adminTestMode) {
                const completedSession = activeModal.session || null;
                const completedType = activeModal.type === "check_out" ? "check_out" : "check_in";
                setActiveModal(null);
                setReceiptState({
                  mode: completedType,
                  record: resultData || null,
                  session: completedSession,
                  deviceLabel: "Quét khuôn mặt 3D",
                  latencyMs: null,
                });
                loadToday();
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
