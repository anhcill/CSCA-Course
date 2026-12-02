import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Camera,
  CheckCircle2,
  GraduationCap,
  MapPin,
  PenLine,
  RefreshCw,
  School,
  Settings,
  User,
} from 'lucide-react';
import { useAuthContext } from '../../context/AuthContext';
import AvatarModal from '../../components/AvatarModal';
import ProfileSettings from '../../components/profile/ProfileSettings';
import CertificateModal from '../../components/profile/CertificateModal';
import Meta from '../../components/Meta.jsx';
import useCUDUser from '../../hooks/useCUDUser';
import { getAvatarUrl, handleAvatarError } from '../../utils/avatar';

const emptyDashboard = {
  summary: { coursesStarted: 0, coursesCompleted: 0, lessonsCompleted: 0, averageProgressPct: 0 },
  learningProgress: [],
  certificates: [],
};

const programLabels = {
  language: 'Học tiếng',
  bachelor: 'Đại học',
  master: 'Thạc sĩ',
  doctorate: 'Tiến sĩ',
  other: 'Khác',
};
const educationLabels = {
  high_school: 'THPT',
  vocational: 'Cao đẳng / nghề',
  undergraduate: 'Đại học',
  graduate: 'Sau đại học',
  other: 'Khác',
};
const termLabels = { spring: 'Mùa xuân', fall: 'Mùa thu' };
const hskkLabels = { beginner: 'Sơ cấp', intermediate: 'Trung cấp', advanced: 'Cao cấp' };

const tabs = [
  { key: 'overview', label: 'Tổng quan', chinese: '概览', icon: User },
  { key: 'courses', label: 'Khóa học', chinese: '课程', icon: BookOpen },
  { key: 'study-plan', label: 'Kế hoạch du học', chinese: '留学计划', icon: GraduationCap },
  { key: 'certificates', label: 'Chứng chỉ', chinese: '成果', icon: Award },
  { key: 'settings', label: 'Cài đặt', chinese: '设置', icon: Settings },
];

const StatCard = ({ icon, value, label, accent }) => (
  <article className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-blue-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/30">
    <div className={`mb-3 inline-flex rounded-xl p-2.5 ${accent}`}>{icon}</div>
    <p className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">{value}</p>
    <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
  </article>
);

const Detail = ({ icon, label, value, wide = false }) => (
  <div
    className={`flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/50 ${
      wide ? 'sm:col-span-2' : ''
    }`}
  >
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400">
      {icon}
    </span>
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
        {value || 'Chưa cập nhật'}
      </p>
    </div>
  </div>
);

const Profile = () => {
  const { authUser } = useAuthContext();
  const { updateUserInfo, saving } = useCUDUser();
  const [activeTab, setActiveTab] = useState('overview');
  const [dashboard, setDashboard] = useState(emptyDashboard);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [selectedCertificate, setSelectedCertificate] = useState(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await axios.get('/api/profile/dashboard');
      setDashboard(response.data.data || emptyDashboard);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể tải hành trình học tập');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const study = useMemo(() => authUser?.studentProfile || {}, [authUser?.studentProfile]);
  const displayName = study.fullName || authUser?.username || 'Học viên CSCA';
  const heroChips = useMemo(
    () =>
      [
        study.targetProgram && programLabels[study.targetProgram],
        study.targetMajor,
        study.intendedIntakeTerm &&
          study.intendedIntakeYear &&
          `${termLabels[study.intendedIntakeTerm]} ${study.intendedIntakeYear}`,
      ].filter(Boolean),
    [study],
  );

  const saveAvatar = async (avatarUrl) => {
    try {
      await updateUserInfo({ avatarUrl });
      setAvatarOpen(false);
      toast.success('Đã cập nhật ảnh đại diện');
    } catch (avatarError) {
      toast.error(avatarError.message);
    }
  };

  if (!authUser) return null;

  return (
    <div className="min-h-screen bg-slate-50 pb-10 pt-4 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100 md:pb-12 md:pt-6">
      <Meta
        title="Hồ sơ du học | CSCA Course"
        description="Quản lý hành trình học HSK, HSKK, CSCA và kế hoạch du học Trung Quốc."
        keywords="hồ sơ du học Trung Quốc, HSK, HSKK, CSCA"
      />

      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Hero Card */}
        <section className="relative overflow-hidden rounded-t-2xl bg-gradient-to-br from-[#0f294a] via-[#163a6b] to-[#1e40af] p-6 text-white shadow-lg dark:from-slate-900 dark:via-[#0f2240] dark:to-blue-950 sm:p-7 md:px-8">
          <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full border-[24px] border-white/10" />
          <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-blue-400/15 blur-3xl" />

          <div className="relative grid items-center gap-5 sm:gap-6 md:grid-cols-[auto_1fr]">
            <div className="relative mx-auto md:mx-0">
              <img
                src={getAvatarUrl(authUser)}
                onError={handleAvatarError}
                alt={`Ảnh đại diện của ${displayName}`}
                className="h-24 w-24 rounded-full border-2 border-white/80 object-cover shadow-lg ring-4 ring-white/15 sm:h-28 sm:w-28 md:h-32 md:w-32"
              />
              <button
                type="button"
                onClick={() => setAvatarOpen(true)}
                className="absolute bottom-0.5 right-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-white text-blue-700 shadow-md transition hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#163a6b]"
                aria-label="Đổi ảnh đại diện"
              >
                <Camera className="h-4 w-4" />
              </button>
            </div>

            <div className="text-center md:text-left">
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-200">
                我的留学之路
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5 md:justify-start">
                <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
                  {displayName}
                </h1>
                {(authUser.studentCode || authUser.teacherCode || authUser.externalStudentId) && (
                  <span className="rounded-lg border border-white/25 bg-white/15 px-2.5 py-0.5 font-mono text-xs font-bold tracking-wide text-white backdrop-blur">
                    {authUser.studentCode || authUser.teacherCode || authUser.externalStudentId}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-blue-100/90 sm:text-sm">
                Hành trình học tập và kế hoạch du học Trung Quốc của bạn
              </p>

              <div className="mt-3.5 flex flex-wrap justify-center gap-1.5 md:justify-start">
                {authUser.classCode && (
                  <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-blue-50 backdrop-blur">
                    Lớp: {authUser.classCode}
                  </span>
                )}
                {authUser.phone && (
                  <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-blue-50 backdrop-blur">
                    SĐT: {authUser.phone}
                  </span>
                )}
                {authUser.position && (
                  <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-blue-50 backdrop-blur">
                    {authUser.position}
                  </span>
                )}
                {authUser.department && (
                  <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-blue-50 backdrop-blur">
                    {authUser.department}
                  </span>
                )}
                {heroChips.length ? (
                  heroChips.map((chip) => (
                    <span
                      key={chip}
                      className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-blue-50 backdrop-blur"
                    >
                      {chip}
                    </span>
                  ))
                ) : (
                  <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs text-blue-100 backdrop-blur">
                    Hoàn thiện kế hoạch du học để bắt đầu hành trình
                  </span>
                )}
              </div>

              <p className="mt-3 text-xs text-blue-100/80">
                Thành viên từ{' '}
                {authUser.createdAt
                  ? new Date(authUser.createdAt).toLocaleDateString('vi-VN')
                  : '—'}{' '}
                · {authUser.emailVerified ? 'Email đã xác minh' : 'Email chưa xác minh'}
              </p>
            </div>
          </div>
        </section>

        {/* Horizontal Underline Tab Bar */}
        <div
          role="tablist"
          aria-label="Các mục hồ sơ"
          className="overflow-x-auto border-x border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex min-w-max px-2 sm:px-4 md:min-w-0">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={`group relative flex flex-1 items-center justify-center gap-2 whitespace-nowrap border-b-2 px-4 py-3.5 text-left text-xs transition focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500/20 sm:text-sm ${
                    active
                      ? 'border-blue-700 font-bold text-blue-700 dark:border-blue-400 dark:text-blue-300'
                      : 'border-transparent font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active
                        ? 'text-blue-700 dark:text-blue-400'
                        : 'text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300'
                    }`}
                  />
                  <span className="flex items-baseline gap-1.5">
                    <span>{tab.label}</span>
                    <small className="hidden text-[11px] font-normal opacity-65 lg:inline">
                      {tab.chinese}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Content Surface */}
        <div className="min-h-[380px] rounded-b-2xl border-x border-b border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6 md:p-8">
          {activeTab === 'overview' && (
            <section aria-labelledby="overview-title">
              <div className="mb-5 flex items-end justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-400">
                    学习概览
                  </p>
                  <h2 id="overview-title" className="mt-0.5 text-xl font-black text-slate-900 dark:text-white">
                    Tổng quan học tập
                  </h2>
                </div>
                {error && (
                  <button
                    type="button"
                    onClick={loadDashboard}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Thử lại
                  </button>
                )}
              </div>

              {loading ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {Array.from({ length: 4 }, (_, index) => (
                    <div
                      key={index}
                      className="h-28 animate-pulse rounded-xl border border-slate-200/80 bg-slate-100 dark:border-slate-800 dark:bg-slate-800/70"
                    />
                  ))}
                </div>
              ) : error ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300">
                  {error}
                </div>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <StatCard
                      icon={<BookOpen className="h-4 w-4" />}
                      value={dashboard.summary.coursesStarted}
                      label="Khóa học đã bắt đầu"
                      accent="bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400"
                    />
                    <StatCard
                      icon={<CheckCircle2 className="h-4 w-4" />}
                      value={dashboard.summary.coursesCompleted}
                      label="Khóa học hoàn thành"
                      accent="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
                    />
                    <StatCard
                      icon={<GraduationCap className="h-4 w-4" />}
                      value={dashboard.summary.lessonsCompleted}
                      label="Bài học hoàn thành"
                      accent="bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400"
                    />
                    <StatCard
                      icon={<Award className="h-4 w-4" />}
                      value={`${dashboard.summary.averageProgressPct}%`}
                      label="Tiến độ trung bình"
                      accent="bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
                    />
                  </div>

                  <div className="mt-6 flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-800/50 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                        Chào mừng trở lại, {displayName}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                        Theo dõi tiến độ học, hoàn thiện kế hoạch du học, quản lý thiết bị tin cậy và lưu giữ chứng chỉ của bạn ngay tại đây.
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('courses')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      >
                        Khóa học của tôi <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('settings')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Settings className="h-3.5 w-3.5" /> Thiết bị & Cài đặt
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {activeTab === 'courses' && (
            <section aria-labelledby="courses-title">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-400">
                    在学课程
                  </p>
                  <h2 id="courses-title" className="mt-0.5 text-xl font-black text-slate-900 dark:text-white">
                    Khóa học đang học
                  </h2>
                </div>
                <Link
                  to="/courses"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  Khám phá khóa học <ArrowRight className="h-4 w-4" />
                </Link>
              </div>

              {!loading && !error && dashboard.learningProgress.length === 0 ? (
                <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                  Bạn chưa có tiến trình học. Hãy chọn khóa HSK, HSKK hoặc CSCA phù hợp để bắt đầu.
                </div>
              ) : (
                <div className="mt-6 grid gap-4 md:grid-cols-2">
                  {dashboard.learningProgress.map((course) => {
                    const pct = Math.min(100, Math.max(0, Number(course.progressPct) || 0));
                    const isCompleted = pct === 100;
                    return (
                      <article
                        key={course.courseId}
                        className="overflow-hidden rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:border-blue-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/30"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-bold text-slate-900 dark:text-white">
                            {course.courseName}
                          </h3>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              isCompleted
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                                : 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                            }`}
                          >
                            {isCompleted ? 'Hoàn thành' : `${pct}%`}
                          </span>
                        </div>

                        <div
                          className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                          role="progressbar"
                          aria-valuenow={pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`Tiến độ ${course.courseName}`}
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isCompleted ? 'bg-emerald-500' : 'bg-blue-600 dark:bg-blue-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-medium">
                            {course.completedLessons}/{course.totalLessons} bài học
                          </span>
                          {course.lastLessonName && (
                            <span className="max-w-[58%] truncate">
                              Gần nhất: {course.lastLessonName}
                            </span>
                          )}
                        </div>

                        {!isCompleted && (
                          <Link
                            to={`/detail-course/${course.courseId}`}
                            className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 transition hover:text-blue-800 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                          >
                            Tiếp tục học <ArrowRight className="h-4 w-4" />
                          </Link>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeTab === 'study-plan' && (
            <section aria-labelledby="study-plan-title">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-400">
                留学计划
              </p>
              <h2 id="study-plan-title" className="mt-0.5 text-xl font-black text-slate-900 dark:text-white">
                Kế hoạch du học Trung Quốc
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Thông tin định hướng do bạn tự khai báo, không phải hồ sơ tuyển sinh chính thức.
              </p>

              <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
                <Detail
                  icon={<GraduationCap className="h-4 w-4" />}
                  label="Bậc học hiện tại"
                  value={educationLabels[study.currentEducationLevel]}
                />
                <Detail
                  icon={<School className="h-4 w-4" />}
                  label="Trường hiện tại"
                  value={study.currentSchool}
                />
                <Detail
                  icon={<Building2 className="h-4 w-4" />}
                  label="Hệ / ngành mục tiêu"
                  value={[programLabels[study.targetProgram], study.targetMajor]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <Detail
                  icon={<MapPin className="h-4 w-4" />}
                  label="Thành phố / kỳ nhập học"
                  value={[
                    study.targetCity,
                    study.intendedIntakeTerm && termLabels[study.intendedIntakeTerm],
                    study.intendedIntakeYear,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <Detail
                  icon={<BookOpen className="h-4 w-4" />}
                  label="Mục tiêu HSK / HSKK"
                  value={[
                    study.hskLevel && `HSK ${study.hskLevel}`,
                    study.hskkLevel && `HSKK ${hskkLabels[study.hskkLevel]}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <Detail
                  icon={<PenLine className="h-4 w-4" />}
                  label="Mục tiêu"
                  value={study.studyGoal}
                  wide
                />
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                Cập nhật kế hoạch <ArrowRight className="h-4 w-4" />
              </button>
            </section>
          )}

          {activeTab === 'certificates' && (
            <section aria-labelledby="certificates-title">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-400">
                学习成果
              </p>
              <h2 id="certificates-title" className="mt-0.5 text-xl font-black text-slate-900 dark:text-white">
                Chứng chỉ hoàn thành
              </h2>

              {dashboard.certificates.length ? (
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  {dashboard.certificates.map((certificate) => (
                    <button
                      key={certificate.courseId}
                      type="button"
                      onClick={() => setSelectedCertificate(certificate)}
                      className="group flex w-full items-center gap-4 rounded-xl border border-slate-200/80 bg-slate-50 p-4 text-left shadow-sm transition hover:border-blue-300 hover:bg-white hover:shadow-md dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-blue-500/40 dark:hover:bg-slate-800"
                    >
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
                        <Award className="h-6 w-6" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-sm font-bold text-slate-900 dark:text-white">
                          {certificate.courseName}
                        </strong>
                        <small className="block text-xs text-slate-500 dark:text-slate-400">
                          Hoàn thành{' '}
                          {new Date(certificate.completedAt).toLocaleDateString('vi-VN')}
                        </small>
                        <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 group-hover:underline dark:text-blue-400">
                          Xem và tải PNG <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                  Hoàn thành một khóa học để mở khóa chứng chỉ đầu tiên của bạn.
                </p>
              )}
            </section>
          )}

          {activeTab === 'settings' && (
            <section aria-labelledby="settings-title">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-400">
                个人设置
              </p>
              <h2 id="settings-title" className="mb-5 mt-0.5 text-xl font-black text-slate-900 dark:text-white">
                Cài đặt hồ sơ & Bảo mật
              </h2>
              <ProfileSettings authUser={authUser} />
            </section>
          )}
        </div>
      </div>

      <AvatarModal
        isOpen={avatarOpen}
        onClose={() => setAvatarOpen(false)}
        onSave={saveAvatar}
        currentAvatarUrl={authUser.avatarUrl}
        saving={saving}
      />
      <CertificateModal
        certificate={selectedCertificate}
        studentName={displayName}
        onClose={() => setSelectedCertificate(null)}
      />
    </div>
  );
};

export default Profile;
