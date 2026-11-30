import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { Lock, ShieldCheck, Unlock } from "lucide-react";
import { useAuthContext } from "../../../context/AuthContext";
import {
  fetchAdminTeacherSalaries,
  fetchTeacherSalarySummary,
  updateTeacherSalaryVisibility,
} from "../../api/lmsClient";
import Loading from "../../../components/Loading.jsx";
import { ErrorState, PermissionDeniedState } from "../../../components/common/StateView";
import TeacherSalarySection from "../components/TeacherSalarySection.jsx";

export default function TeacherSalaryPage() {
  const { authUser } = useAuthContext();
  const isAdmin = authUser?.role === "admin";
  const isTeacher = authUser?.role === "creator" || isAdmin;
  const [salaryData, setSalaryData] = useState(null);
  const [teachersList, setTeachersList] = useState([]);
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [togglingVisibility, setTogglingVisibility] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lockedMessage, setLockedMessage] = useState("");
  const [error, setError] = useState(null);

  const loadTeachersList = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await fetchAdminTeacherSalaries();
      const list = Array.isArray(res?.data?.teachers) ? res.data.teachers : [];
      setTeachersList(list);
      if (list.length > 0) {
        const withClasses = list.find((t) => Number(t.assignedClassesCount || t.totalClasses || t.classesCount || 0) > 0);
        if (withClasses) {
          setSelectedTeacherId((current) => current || String(withClasses.id));
        }
      }
    } catch (err) {
      console.warn("Could not load teachers list for admin salary preview:", err);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadTeachersList();
  }, [loadTeachersList]);

  const loadSalary = useCallback(async (teacherIdOverride) => {
    setLoading(true);
    setError(null);
    setLockedMessage("");
    try {
      const targetTid = teacherIdOverride !== undefined ? teacherIdOverride : selectedTeacherId;
      const response = await fetchTeacherSalarySummary(targetTid ? { teacherId: targetTid } : {});
      setSalaryData(response?.data || null);
    } catch (err) {
      if (err?.errorCode === "SALARY_LOCKED" || err?.status === 403) {
        setSalaryData(null);
        setLockedMessage(
          err?.message || "Bảng lương hiện đang tạm khóa và sẽ được quản trị viên mở vào dịp tổng kết cuối kỳ.",
        );
      } else {
        console.error("Failed to fetch teacher salary summary:", err);
        setError(err?.message || "Không thể tải bảng lương giảng viên");
      }
    } finally {
      setLoading(false);
    }
  }, [selectedTeacherId]);

  useEffect(() => {
    if (isTeacher) {
      loadSalary();
    }
  }, [isTeacher, selectedTeacherId, loadSalary]);

  useEffect(() => {
    if (!isTeacher) return undefined;
    const onAttendanceUpdated = () => {
      const targetTid = selectedTeacherId;
      fetchTeacherSalarySummary(targetTid ? { teacherId: targetTid } : {})
        .then((response) => {
          if (response?.data) setSalaryData(response.data);
        })
        .catch(() => {});
    };
    window.addEventListener("csca:teacher-face-attendance-updated", onAttendanceUpdated);
    return () => window.removeEventListener("csca:teacher-face-attendance-updated", onAttendanceUpdated);
  }, [isTeacher, selectedTeacherId]);

  const selectedTeacher = teachersList.find((t) => String(t.id) === String(selectedTeacherId)) || null;
  const inspectedTeacher = salaryData?.teacher || selectedTeacher;
  const canToggleSelectedVisibility = isAdmin && inspectedTeacher && inspectedTeacher.role !== "admin";

  const handleToggleVisibility = async () => {
    if (!canToggleSelectedVisibility || togglingVisibility) return;
    const nextVisible = !inspectedTeacher.salaryVisibleToTeacher;
    setTogglingVisibility(true);
    try {
      const res = await updateTeacherSalaryVisibility(inspectedTeacher.id, nextVisible);
      toast.success(res?.message || (nextVisible ? "Đã mở bảng lương cho GV xem" : "Đã tạm khóa bảng lương GV"));
      await Promise.all([loadTeachersList(), loadSalary(inspectedTeacher.id)]);
    } catch (err) {
      toast.error(err?.message || "Không thể cập nhật trạng thái mở/khóa bảng lương");
    } finally {
      setTogglingVisibility(false);
    }
  };

  if (!isTeacher) {
    return (
      <PermissionDeniedState
        title="Không có quyền truy cập"
        message="Khu vực bảng lương chỉ dành cho Giảng viên và Quản trị viên."
      />
    );
  }

  return (
    <div className="min-h-full px-3 pb-12 pt-1 sm:px-5 lg:px-6 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="mx-auto max-w-[1440px] space-y-3.5">
        {/* Floating Hero Title */}
        <div className="pt-0.5 pb-1">
          <h1 className="font-['Dancing_Script',cursive] text-4xl font-extrabold tracking-tight text-[#102f63] dark:text-sky-200 drop-shadow-xs sm:text-5xl">
            Bảng Lương Giảng Viên
          </h1>
          <p className="mt-1 text-xs font-semibold italic text-slate-800 dark:text-slate-200 sm:text-sm">
            “Tận tâm truyền thụ tri thức, xứng đáng với mọi cống hiến.”
          </p>
          <p className="mt-0.5 font-['Ma_Shan_Zheng',cursive] text-sm tracking-wider text-slate-600 dark:text-slate-400 sm:text-base">
            —— 学而不厌，诲人不倦。
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200/80 bg-sky-50/90 dark:border-sky-800/80 dark:bg-sky-950/50 p-3 text-xs text-sky-900 dark:text-sky-200 shadow-sm backdrop-blur-md">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="font-semibold">
                Chế độ Quản trị viên: Bảng lương mặc định tạm khóa với GV cho tới khi Admin mở cho từng người
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="admin-teacher-select" className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Chọn GV:
              </label>
              <select
                id="admin-teacher-select"
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="h-8 rounded-xl border border-sky-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="">-- Tài khoản của tôi --</option>
                {teachersList.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName || t.username} ({t.role === "admin" ? "Admin" : t.salaryVisibleToTeacher ? "Đang mở" : "Đang khóa"})
                  </option>
                ))}
              </select>

              {canToggleSelectedVisibility && (
                <button
                  type="button"
                  disabled={togglingVisibility}
                  onClick={handleToggleVisibility}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold transition disabled:opacity-60 ${
                    inspectedTeacher.salaryVisibleToTeacher
                      ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700/80 dark:bg-emerald-950/70 dark:text-emerald-300"
                      : "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700/80 dark:bg-amber-950/70 dark:text-amber-300"
                  }`}
                >
                  {inspectedTeacher.salaryVisibleToTeacher ? (
                    <>
                      <Unlock className="h-3.5 w-3.5" />
                      <span>GV đang xem · Khóa lại</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      <span>Đang khóa · Mở cho GV này</span>
                    </>
                  )}
                </button>
              )}

              <Link
                to="/admin/salaries"
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 font-bold text-white shadow-xs transition hover:bg-blue-700"
              >
                Bảng lương Admin →
              </Link>
            </div>
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-white/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 p-12 shadow-[0_6px_25px_rgba(32,78,120,0.06)] dark:shadow-none backdrop-blur-md">
            <Loading
              loading={true}
              text="Đang tính toán bảng lương giảng viên..."
              fullScreen={false}
              className="py-12"
            />
          </div>
        ) : lockedMessage ? (
          <div className="mx-auto max-w-xl rounded-3xl border border-amber-200/80 bg-white/95 p-8 text-center shadow-[0_12px_35px_rgba(32,78,120,0.08)] dark:border-amber-900/50 dark:bg-slate-900/95">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-400">
              <Lock className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-lg font-black text-slate-900 dark:text-white">
              Bảng lương đang tạm khóa
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {lockedMessage}
            </p>
            <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
              Khi quản trị viên mở quyền xem tổng kết cuối kỳ cho tài khoản của bạn, toàn bộ chi tiết buổi dạy và thù lao sẽ tự động hiển thị tại đây.
            </p>
            <Link
              to="/lms/teach"
              className="mt-5 inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700"
            >
              Quay về Tổng quan giảng dạy
            </Link>
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-white/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 p-8 shadow-[0_6px_25px_rgba(32,78,120,0.06)] dark:shadow-none backdrop-blur-md">
            <ErrorState
              title="Chưa thể tải dữ liệu bảng lương"
              message={error}
              onRetry={() => loadSalary()}
            />
          </div>
        ) : (
          <TeacherSalarySection
            salaryData={salaryData}
            onRefresh={() => loadSalary()}
            refreshing={loading}
          />
        )}
      </div>
    </div>
  );
}
