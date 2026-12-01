import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiActivity,
  FiCalendar,
  FiCpu,
  FiDollarSign,
  FiRefreshCw,
  FiShield,
  FiTrendingUp,
  FiX,
} from "react-icons/fi";
import toast from "react-hot-toast";
import { fetchAdminAwsAttendanceCostReport } from "../../api/teacherFaceAttendanceClient";
import Loading from "../../../components/Loading.jsx";

const formatUsd = (val) => `$${Number(val || 0).toFixed(4)}`;
const formatVnd = (val) => `${Math.round(Number(val || 0)).toLocaleString("vi-VN")} ₫`;

const getVnDateRanges = () => {
  const vnMs = Date.now() + 7 * 3600 * 1000;
  const d = new Date(vnMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const dow = d.getUTCDay();
  const fmt = (dt) => dt.toISOString().slice(0, 10);
  const today = fmt(new Date(Date.UTC(y, m, day)));
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  return {
    today,
    weekStart: fmt(new Date(Date.UTC(y, m, day + mondayOffset))),
    weekEnd: fmt(new Date(Date.UTC(y, m, day + mondayOffset + 6))),
    monthStart: fmt(new Date(Date.UTC(y, m, 1))),
    monthEnd: fmt(new Date(Date.UTC(y, m + 1, 0))),
  };
};

export default function AdminAwsAttendanceCostPanel({ teachers = [] }) {
  const ranges = useMemo(() => getVnDateRanges(), []);
  const [preset, setPreset] = useState("month");
  const [from, setFrom] = useState(ranges.monthStart);
  const [to, setTo] = useState(ranges.monthEnd);
  const [teacherId, setTeacherId] = useState("");
  const [usdRate, setUsdRate] = useState(25500);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  // Interactive cost estimator state
  const [estTeachers, setEstTeachers] = useState(Math.max(5, teachers.length || 5));
  const [estSessionsPerTeacher, setEstSessionsPerTeacher] = useState(16);
  const [estAwsRatioPct, setEstAwsRatioPct] = useState(40);
  const [estAdminTestsPerMonth, setEstAdminTestsPerMonth] = useState(10);

  const applyPreset = (next) => {
    const r = getVnDateRanges();
    setPreset(next);
    if (next === "today") {
      setFrom(r.today);
      setTo(r.today);
    } else if (next === "week") {
      setFrom(r.weekStart);
      setTo(r.weekEnd);
    } else if (next === "month") {
      setFrom(r.monthStart);
      setTo(r.monthEnd);
    } else {
      setFrom("");
      setTo("");
    }
  };

  const loadReport = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchAdminAwsAttendanceCostReport({ from, to, teacherId });
      setData(res?.data || null);
    } catch (error) {
      toast.error(error?.message || "Không thể tải báo cáo chi phí AWS chấm công");
    } finally {
      setLoading(false);
    }
  }, [from, to, teacherId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  useEffect(() => {
    const onUpdate = () => loadReport();
    window.addEventListener("csca:teacher-face-attendance-updated", onUpdate);
    return () => window.removeEventListener("csca:teacher-face-attendance-updated", onUpdate);
  }, [loadReport]);

  const pricing = useMemo(
    () =>
      data?.pricing || {
        region: "ap-northeast-1",
        regionLabel: "Asia Pacific (Tokyo)",
        livenessPerCheckUsd: 0.0195,
        compareFacesPerCallUsd: 0.0013,
        detectFacesPerCallUsd: 0.0013,
        perScanAwsUsd: 0.0208,
        perSessionAwsUsd: 0.0416,
      },
    [data?.pricing],
  );
  const summary = data?.summary || {
    totalEvents: 0,
    realCheckEvents: 0,
    adminTestEvents: 0,
    enrollmentEvents: 0,
    webauthnFreeEvents: 0,
    livenessChecks: 0,
    compareFacesCalls: 0,
    detectFacesCalls: 0,
    totalAwsApiCalls: 0,
    totalCostUsd: 0,
    realCheckCostUsd: 0,
    adminTestCostUsd: 0,
    enrollmentCostUsd: 0,
    savedByWebAuthnUsd: 0,
    projectedMonthlyCostUsd: 0,
  };

  const rate = Number(usdRate) > 0 ? Number(usdRate) : 25500;
  const estimate = useMemo(() => {
    const totalSessionsMonth = Math.max(0, Number(estTeachers) || 0) * Math.max(0, Number(estSessionsPerTeacher) || 0);
    const awsSessionsMonth = totalSessionsMonth * (Math.min(100, Math.max(0, Number(estAwsRatioPct) || 0)) / 100);
    const sessionCostUsd = awsSessionsMonth * pricing.perSessionAwsUsd;
    const testCostUsd = Math.max(0, Number(estAdminTestsPerMonth) || 0) * pricing.perScanAwsUsd;
    const monthlyUsd = sessionCostUsd + testCostUsd;
    return {
      totalSessionsMonth,
      monthlyUsd,
      dailyUsd: monthlyUsd / 30,
      weeklyUsd: (monthlyUsd / 30) * 7,
      yearlyUsd: monthlyUsd * 12,
      savedWebAuthnMonthUsd: (totalSessionsMonth - awsSessionsMonth) * pricing.perSessionAwsUsd,
    };
  }, [estTeachers, estSessionsPerTeacher, estAwsRatioPct, estAdminTestsPerMonth, pricing]);

  return (
    <div className="space-y-4">
      {/* AWS Region & Official Pricing Strip */}
      <div className="flex flex-col gap-3 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/90 via-white to-sky-50/90 p-4 lg:flex-row lg:items-center lg:justify-between dark:border-indigo-900/60 dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[10px] font-black text-white">
              <FiCpu className="h-3 w-3" /> AWS Rekognition · {pricing.region}
            </span>
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {pricing.regionLabel}
            </span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              {data?.aws?.configured ? "Đã kết nối key AWS trên Railway" : "Chưa bật key AWS"}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Đơn giá chuẩn AWS ({pricing.region}):{" "}
            <strong>Face Liveness {formatUsd(pricing.livenessPerCheckUsd)}/lượt</strong> ·{" "}
            <strong>CompareFaces / DetectFaces {formatUsd(pricing.compareFacesPerCallUsd)}/ảnh</strong> →{" "}
            <strong>1 lượt quét AWS = {formatUsd(pricing.perScanAwsUsd)} (~{formatVnd(pricing.perScanAwsUsd * rate)})</strong> ·{" "}
            <strong>1 buổi Vào+Ra = {formatUsd(pricing.perSessionAwsUsd)} (~{formatVnd(pricing.perSessionAwsUsd * rate)})</strong> ·{" "}
            <strong className="text-emerald-700 dark:text-emerald-400">Face ID máy (WebAuthn) = 0 ₫</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Tỷ giá 1 USD =</label>
          <input
            type="number"
            min={15000}
            max={40000}
            step={100}
            value={usdRate}
            onChange={(e) => setUsdRate(Number(e.target.value) || 25500)}
            className="w-24 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-xs font-bold text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <span className="text-xs font-bold text-slate-500">₫</span>
        </div>
      </div>

      {/* Period & Filter Bar */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white/95 p-3 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "today", label: "Hôm nay" },
            { id: "week", label: "Tuần này" },
            { id: "month", label: "Tháng này" },
            { id: "all", label: "Tất cả" },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                preset === p.id
                  ? "bg-blue-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              {p.label}
            </button>
          ))}

          <div className="ml-1 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800/80">
            <FiCalendar className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setPreset("custom");
                setFrom(e.target.value);
              }}
              className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setPreset("custom");
                setTo(e.target.value);
              }}
              className="bg-transparent text-xs font-medium text-slate-700 outline-none dark:text-slate-200"
            />
            {(from || to) && (
              <button type="button" onClick={() => applyPreset("all")} className="text-slate-400 hover:text-slate-700">
                <FiX className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={teacherId}
            onChange={(e) => setTeacherId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="">Tất cả người dùng</option>
            {teachers.map((t) => (
              <option key={t.id} value={String(t.id)}>
                {t.fullName || t.username}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={loadReport}
            disabled={loading}
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            title="Làm mới chi phí"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white py-14 dark:border-slate-800 dark:bg-slate-900">
          <Loading loading={true} text="Đang tổng hợp chi phí AWS chấm công..." fullScreen={false} />
        </div>
      ) : (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-blue-200/80 bg-white p-4 shadow-xs dark:border-blue-900/50 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng chi phí AWS kỳ này</span>
                <FiDollarSign className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-black text-blue-700 dark:text-sky-300">
                {formatVnd(summary.totalCostUsd * rate)}
              </p>
              <p className="mt-1 font-mono text-xs text-slate-500">
                {formatUsd(summary.totalCostUsd)} · Thật: {formatUsd(summary.realCheckCostUsd)} · Test: {formatUsd(summary.adminTestCostUsd)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Lượt gọi AWS API</span>
                <FiActivity className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-black text-slate-900 dark:text-white">
                {summary.totalAwsApiCalls} <span className="text-xs font-semibold text-slate-400">calls</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Liveness: <strong>{summary.livenessChecks}</strong> · Compare: <strong>{summary.compareFacesCalls}</strong> · Detect: <strong>{summary.detectFacesCalls}</strong>
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 shadow-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Tiết kiệm nhờ Face ID máy</span>
                <FiShield className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-black text-emerald-700 dark:text-emerald-300">
                {formatVnd(summary.savedByWebAuthnUsd * rate)}
              </p>
              <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-400/80">
                {summary.webauthnFreeEvents} lượt dùng WebAuthn miễn phí ({formatUsd(summary.savedByWebAuthnUsd)})
              </p>
            </div>

            <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs dark:border-amber-900/50 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Ước tính tốc độ 30 ngày</span>
                <FiTrendingUp className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-black text-amber-700 dark:text-amber-300">
                {formatVnd(summary.projectedMonthlyCostUsd * rate)}
              </p>
              <p className="mt-1 font-mono text-xs text-slate-500">
                ~{formatUsd(summary.projectedMonthlyCostUsd)} / tháng (theo tần suất kỳ này)
              </p>
            </div>
          </div>

          {/* Interactive Monthly Cost Calculator */}
          <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white/95 p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                  Máy tính dự toán chi phí chấm công AWS
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Kéo chỉnh quy mô giáo viên và tỷ lệ dùng AWS 3D vs Face ID máy (WebAuthn 0 ₫) để dự trù ngân sách.
                </p>
              </div>
              <span className="rounded-xl bg-blue-50 px-3 py-1 font-mono text-xs font-black text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                Dự toán tháng: {formatVnd(estimate.monthlyUsd * rate)} ({formatUsd(estimate.monthlyUsd)})
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="font-bold text-slate-600 dark:text-slate-300">Số giáo viên hoạt động</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={estTeachers}
                  onChange={(e) => setEstTeachers(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono font-bold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-bold text-slate-600 dark:text-slate-300">Số buổi dạy / GV / tháng</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={estSessionsPerTeacher}
                  onChange={(e) => setEstSessionsPerTeacher(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono font-bold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-bold text-slate-600 dark:text-slate-300">Tỷ lệ dùng AWS 3D: {estAwsRatioPct}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={estAwsRatioPct}
                  onChange={(e) => setEstAwsRatioPct(Number(e.target.value))}
                  className="mt-2 w-full accent-blue-600"
                />
                <span className="block text-[10px] text-slate-400">
                  Còn lại {100 - estAwsRatioPct}% dùng Face ID thiết bị (0 ₫)
                </span>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-bold text-slate-600 dark:text-slate-300">Lượt Admin Test / tháng</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={estAdminTestsPerMonth}
                  onChange={(e) => setEstAdminTestsPerMonth(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono font-bold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-2xl bg-slate-50 p-3 sm:grid-cols-5 dark:bg-slate-800/70">
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">Tổng buổi / tháng</p>
                <p className="font-mono text-sm font-black text-slate-900 dark:text-white">{estimate.totalSessionsMonth} buổi</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">1 ngày</p>
                <p className="font-mono text-sm font-black text-slate-900 dark:text-white">{formatVnd(estimate.dailyUsd * rate)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">1 tuần</p>
                <p className="font-mono text-sm font-black text-slate-900 dark:text-white">{formatVnd(estimate.weeklyUsd * rate)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">1 tháng</p>
                <p className="font-mono text-sm font-black text-blue-700 dark:text-sky-300">{formatVnd(estimate.monthlyUsd * rate)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">1 năm (tiết kiệm WebAuthn)</p>
                <p className="font-mono text-sm font-black text-emerald-700 dark:text-emerald-400">
                  {formatVnd(estimate.yearlyUsd * rate)}
                </p>
                <p className="text-[10px] text-emerald-600">Tiết kiệm {formatVnd(estimate.savedWebAuthnMonthUsd * 12 * rate)}/năm</p>
              </div>
            </div>
          </div>

          {/* Two Breakdown Tables: By Day & By Person */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* By Day */}
            <div className="overflow-hidden rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
              <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                  Chi phí AWS theo từng ngày ({data?.byDay?.length || 0} ngày có phát sinh)
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
                  <thead className="bg-slate-50/90 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 pl-4">Ngày</th>
                      <th className="px-3 py-2 text-center">Thật / Test</th>
                      <th className="px-3 py-2 text-center">Liveness / Cmp</th>
                      <th className="px-3 py-2 pr-4 text-right">Chi phí</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(data?.byDay || []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-slate-400">
                          Chưa phát sinh lượt chấm công AWS nào trong kỳ chọn.
                        </td>
                      </tr>
                    ) : (
                      (data?.byDay || []).map((d) => (
                        <tr key={d.date} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2 pl-4 font-mono font-bold text-slate-800 dark:text-slate-100">{d.date}</td>
                          <td className="px-3 py-2 text-center font-mono">
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">{d.realScans}</span>
                            <span className="text-slate-400"> / </span>
                            <span className="font-bold text-violet-600 dark:text-violet-400">{d.testScans}</span>
                          </td>
                          <td className="px-3 py-2 text-center font-mono text-slate-600 dark:text-slate-300">
                            {d.livenessChecks} / {d.compareFacesCalls}
                          </td>
                          <td className="px-3 py-2 pr-4 text-right font-mono">
                            <p className="font-black text-blue-700 dark:text-sky-300">{formatVnd(d.costUsd * rate)}</p>
                            <p className="text-[10px] text-slate-400">{formatUsd(d.costUsd)}</p>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* By Person */}
            <div className="overflow-hidden rounded-2xl sm:rounded-3xl border border-white/85 bg-white/95 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
              <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                  Chi phí AWS theo từng người ({data?.byPerson?.length || 0} người)
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 text-left text-xs dark:divide-slate-800">
                  <thead className="bg-slate-50/90 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 pl-4">Người dùng / GV</th>
                      <th className="px-3 py-2 text-center">Chấm thật</th>
                      <th className="px-3 py-2 text-center">Admin Test</th>
                      <th className="px-3 py-2 pr-4 text-right">Tổng chi phí</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(data?.byPerson || []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-slate-400">
                          Chưa có dữ liệu chi phí theo từng người.
                        </td>
                      </tr>
                    ) : (
                      (data?.byPerson || []).map((p, idx) => (
                        <tr key={`${p.userId || idx}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2 pl-4">
                            <p className="font-bold text-slate-900 dark:text-white">{p.name}</p>
                            <p className="font-mono text-[10px] text-slate-400">
                              Liveness: {p.livenessChecks} · Compare: {p.compareFacesCalls} · WebAuthn: {p.webauthnScans}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-center font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {p.realScans}
                          </td>
                          <td className="px-3 py-2 text-center font-mono font-bold text-violet-600 dark:text-violet-400">
                            {p.testScans}
                          </td>
                          <td className="px-3 py-2 pr-4 text-right font-mono">
                            <p className="font-black text-blue-700 dark:text-sky-300">{formatVnd(p.costUsd * rate)}</p>
                            <p className="text-[10px] text-slate-400">{formatUsd(p.costUsd)}</p>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
