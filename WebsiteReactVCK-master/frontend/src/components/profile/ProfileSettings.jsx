import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  GraduationCap,
  Laptop,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import toast from 'react-hot-toast';
import useCUDUser from '../../hooks/useCUDUser';
import PwaInstallCard from '../common/PwaInstallCard.jsx';
import { fetchMyTrustedDevices } from '../../features/api/accountSecurityClient';

const accountDefaults = (user) => ({
  username: user?.username || '',
  gender: user?.gender || 'other',
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});

const studyDefaults = (profile) => ({
  fullName: profile?.fullName || '',
  currentEducationLevel: profile?.currentEducationLevel || '',
  currentSchool: profile?.currentSchool || '',
  targetProgram: profile?.targetProgram || '',
  intendedIntakeYear: profile?.intendedIntakeYear || '',
  intendedIntakeTerm: profile?.intendedIntakeTerm || '',
  targetMajor: profile?.targetMajor || '',
  targetCity: profile?.targetCity || '',
  hskLevel: profile?.hskLevel || '',
  hskkLevel: profile?.hskkLevel || '',
  studyGoal: profile?.studyGoal || '',
});

const isMobileDevice = (device) => {
  const source = `${device?.deviceName || ''} ${device?.userAgent || ''}`;
  return /mobile|android|iphone|ipad|ipod|ios/i.test(source);
};

const formatDeviceTime = (value) => {
  if (!value) return 'Chưa ghi nhận';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Chưa ghi nhận';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-blue-400 dark:focus:bg-slate-900';
const labelClass = 'block text-sm font-semibold text-slate-700 dark:text-slate-200';

const ProfileSettings = ({ authUser }) => {
  const { updateUserInfo, updateStudentProfile, saving } = useCUDUser();
  const [account, setAccount] = useState(() => accountDefaults(authUser));
  const [study, setStudy] = useState(() => studyDefaults(authUser?.studentProfile));

  const [trustedDevices, setTrustedDevices] = useState([]);
  const [deviceMeta, setDeviceMeta] = useState({ limit: 4, used: 0, recordLimit: 2, recordUsed: 0 });
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [devicesError, setDevicesError] = useState('');

  useEffect(() => setAccount(accountDefaults(authUser)), [authUser]);
  useEffect(() => setStudy(studyDefaults(authUser?.studentProfile)), [authUser?.studentProfile]);

  const loadTrustedDevices = useCallback(async () => {
    setDevicesLoading(true);
    setDevicesError('');
    try {
      const response = await fetchMyTrustedDevices();
      const payload = response?.data || response || {};
      const devices = Array.isArray(payload.devices) ? payload.devices : [];
      const limit = payload.limit === null ? null : Number(payload.limit) || 4;
      const used = typeof payload.used === 'number' ? payload.used : devices.length;
      const recordLimit = payload.recordLimit === null ? null : Number(payload.recordLimit) || 2;
      const recordUsed = typeof payload.recordUsed === 'number'
        ? payload.recordUsed
        : devices.filter((device) => device.isRecordDevice).length;
      setTrustedDevices(devices);
      setDeviceMeta({ limit, used, recordLimit, recordUsed });
    } catch (error) {
      setDevicesError(error?.message || 'Không thể tải danh sách thiết bị tin cậy.');
    } finally {
      setDevicesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrustedDevices();
  }, [loadTrustedDevices]);

  const saveAccount = async (event) => {
    event.preventDefault();
    if (account.newPassword && account.newPassword !== account.confirmPassword) {
      toast.error('Mật khẩu xác nhận không khớp');
      return;
    }
    const changes = {};
    if (account.username.trim() !== authUser.username) changes.username = account.username.trim();
    if (account.gender !== authUser.gender) changes.gender = account.gender;
    if (account.newPassword) {
      changes.currentPassword = account.currentPassword;
      changes.newPassword = account.newPassword;
    }
    if (!Object.keys(changes).length) {
      toast.error('Chưa có thay đổi nào');
      return;
    }
    try {
      await updateUserInfo(changes);
      toast.success('Đã cập nhật tài khoản');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const saveStudyProfile = async (event) => {
    event.preventDefault();
    try {
      await updateStudentProfile(study);
      toast.success('Đã lưu kế hoạch du học');
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <div className="space-y-6">
      <PwaInstallCard variant="profile" />

      {/* Trusted Devices Panel */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Thiết bị tin cậy
                </h2>
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  {deviceMeta.limit === null
                    ? `${trustedDevices.length} thiết bị (Không giới hạn)`
                    : `${trustedDevices.length}/${deviceMeta.limit} thiết bị LMS`}
                </span>
                {deviceMeta.recordLimit !== null && (
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                    {deviceMeta.recordUsed}/{deviceMeta.recordLimit} thiết bị Video
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                Quản lý các thiết bị đã đăng nhập LMS và các thiết bị được cấp quyền xem bài giảng Video.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadTrustedDevices}
            disabled={devicesLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${devicesLoading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>

        <div className="mt-5">
          {devicesLoading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="h-24 animate-pulse rounded-xl border border-slate-200/80 bg-slate-100 dark:border-slate-800 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : devicesError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300 sm:text-sm">
              {devicesError}
            </div>
          ) : trustedDevices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
              Chưa có thiết bị tin cậy nào được ghi nhận cho tài khoản này.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {trustedDevices.map((device) => {
                const mobile = isMobileDevice(device);
                const DeviceIcon = mobile ? Smartphone : Laptop;
                return (
                  <div
                    key={device.id}
                    className={`flex items-start gap-3.5 rounded-xl border p-4 transition ${
                      device.isCurrent
                        ? 'border-blue-200 bg-blue-50/40 dark:border-blue-500/30 dark:bg-blue-500/10'
                        : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/50'
                    }`}
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        device.isCurrent
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                          : 'bg-white text-slate-600 shadow-sm dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <DeviceIcon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {device.deviceName || 'Thiết bị không xác định'}
                        </p>
                        {device.isCurrent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30">
                            <CheckCircle2 className="h-3 w-3" /> Thiết bị hiện tại
                          </span>
                        )}
                        {device.isRecordDevice && (
                          <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30">
                            Slot Video
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <p>
                          Địa chỉ IP:{' '}
                          <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                            {device.lastIp || device.firstIp || '—'}
                          </span>
                        </p>
                        <p>
                          Đăng nhập gần nhất:{' '}
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {formatDeviceTime(device.lastLoginAt || device.lastSeenAt)}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <p className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
            <strong className="font-semibold text-slate-800 dark:text-slate-100">
              Chính sách bảo mật thiết bị:
            </strong>{' '}
            Mỗi tài khoản học viên được phép đăng nhập LMS trên tối đa {deviceMeta.limit || 4} thiết bị và xem khóa học Video/Record trên tối đa {deviceMeta.recordLimit || 2} thiết bị tin cậy để bảo vệ bản quyền khóa học. Nếu bạn thay đổi máy tính hoặc điện thoại mới và đạt giới hạn, vui lòng liên hệ Quản trị viên để được hỗ trợ đặt lại danh sách thiết bị.
          </p>
        </div>
      </section>

      {/* Study Plan Form */}
      <form
        onSubmit={saveStudyProfile}
        className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-7"
      >
        <div className="mb-6 flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400">
            <GraduationCap className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Kế hoạch du học Trung Quốc
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
              Thông tin định hướng do bạn tự khai báo và có thể cập nhật bất cứ lúc nào.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className={labelClass}>
            Họ và tên
            <input
              className={fieldClass}
              value={study.fullName}
              maxLength={120}
              onChange={(e) => setStudy({ ...study, fullName: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            Bậc học hiện tại
            <select
              className={fieldClass}
              value={study.currentEducationLevel}
              onChange={(e) => setStudy({ ...study, currentEducationLevel: e.target.value })}
            >
              <option value="">Chưa chọn</option>
              <option value="high_school">THPT</option>
              <option value="vocational">Cao đẳng / nghề</option>
              <option value="undergraduate">Đại học</option>
              <option value="graduate">Sau đại học</option>
              <option value="other">Khác</option>
            </select>
          </label>
          <label className={labelClass}>
            Trường hiện tại
            <input
              className={fieldClass}
              value={study.currentSchool}
              maxLength={160}
              onChange={(e) => setStudy({ ...study, currentSchool: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            Hệ dự định
            <select
              className={fieldClass}
              value={study.targetProgram}
              onChange={(e) => setStudy({ ...study, targetProgram: e.target.value })}
            >
              <option value="">Chưa chọn</option>
              <option value="language">Học tiếng</option>
              <option value="bachelor">Đại học</option>
              <option value="master">Thạc sĩ</option>
              <option value="doctorate">Tiến sĩ</option>
              <option value="other">Khác</option>
            </select>
          </label>
          <label className={labelClass}>
            Ngành mục tiêu
            <input
              className={fieldClass}
              value={study.targetMajor}
              maxLength={120}
              onChange={(e) => setStudy({ ...study, targetMajor: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            Thành phố mục tiêu
            <input
              className={fieldClass}
              value={study.targetCity}
              maxLength={100}
              onChange={(e) => setStudy({ ...study, targetCity: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            Kỳ nhập học
            <select
              className={fieldClass}
              value={study.intendedIntakeTerm}
              onChange={(e) => setStudy({ ...study, intendedIntakeTerm: e.target.value })}
            >
              <option value="">Chưa chọn</option>
              <option value="spring">Mùa xuân</option>
              <option value="fall">Mùa thu</option>
            </select>
          </label>
          <label className={labelClass}>
            Năm nhập học
            <input
              type="number"
              min="2026"
              max="2040"
              className={fieldClass}
              value={study.intendedIntakeYear}
              onChange={(e) => setStudy({ ...study, intendedIntakeYear: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            HSK mục tiêu
            <select
              className={fieldClass}
              value={study.hskLevel}
              onChange={(e) => setStudy({ ...study, hskLevel: e.target.value })}
            >
              <option value="">Chưa chọn</option>
              {Array.from({ length: 9 }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  HSK {index + 1}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            HSKK mục tiêu
            <select
              className={fieldClass}
              value={study.hskkLevel}
              onChange={(e) => setStudy({ ...study, hskkLevel: e.target.value })}
            >
              <option value="">Chưa chọn</option>
              <option value="beginner">Sơ cấp</option>
              <option value="intermediate">Trung cấp</option>
              <option value="advanced">Cao cấp</option>
            </select>
          </label>
          <label className={`${labelClass} md:col-span-2`}>
            Mục tiêu du học
            <textarea
              rows="4"
              maxLength={500}
              className={fieldClass}
              value={study.studyGoal}
              onChange={(e) => setStudy({ ...study, studyGoal: e.target.value })}
            />
            <span className="mt-1 block text-right text-xs font-normal text-slate-500 dark:text-slate-400">
              {study.studyGoal.length}/500
            </span>
          </label>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60"
          >
            <Save className="h-4 w-4" /> Lưu kế hoạch
          </button>
        </div>
      </form>

      {/* Account & Security Form */}
      <form
        onSubmit={saveAccount}
        className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-7"
      >
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400">
            <Lock className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Tài khoản và bảo mật
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
              Cập nhật thông tin đăng nhập và mật khẩu bảo vệ tài khoản học tập của bạn.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <label className={labelClass}>
            Tên đăng nhập
            <input
              className={fieldClass}
              value={account.username}
              onChange={(e) => setAccount({ ...account, username: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            Email
            <input
              disabled
              className={`${fieldClass} cursor-not-allowed opacity-70`}
              value={authUser.email}
            />
          </label>
          <label className={labelClass}>
            Giới tính
            <select
              className={fieldClass}
              value={account.gender}
              onChange={(e) => setAccount({ ...account, gender: e.target.value })}
            >
              <option value="male">Nam</option>
              <option value="female">Nữ</option>
              <option value="other">Khác</option>
            </select>
          </label>
        </div>

        {authUser.hasPassword ? (
          <div className="mt-6 grid gap-4 border-t border-slate-200/80 pt-6 dark:border-slate-800 md:grid-cols-3">
            <label className={labelClass}>
              Mật khẩu hiện tại
              <input
                type="password"
                className={fieldClass}
                value={account.currentPassword}
                onChange={(e) => setAccount({ ...account, currentPassword: e.target.value })}
              />
            </label>
            <label className={labelClass}>
              Mật khẩu mới
              <input
                type="password"
                className={fieldClass}
                value={account.newPassword}
                onChange={(e) => setAccount({ ...account, newPassword: e.target.value })}
              />
            </label>
            <label className={labelClass}>
              Xác nhận mật khẩu
              <input
                type="password"
                className={fieldClass}
                value={account.confirmPassword}
                onChange={(e) => setAccount({ ...account, confirmPassword: e.target.value })}
              />
            </label>
          </div>
        ) : (
          <div className="mt-6 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3.5 text-sm text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200">
            <ShieldCheck className="h-5 w-5 shrink-0 text-blue-700 dark:text-blue-400" />
            <span>Tài khoản này đăng nhập và được bảo vệ bằng Google.</span>
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60"
          >
            <Lock className="h-4 w-4" /> Lưu tài khoản
          </button>
        </div>
      </form>
    </div>
  );
};

export default ProfileSettings;
