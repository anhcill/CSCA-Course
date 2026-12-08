import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Link2, RefreshCw, Trash2, Video, X } from "lucide-react";
import toast from "react-hot-toast";
import {
  detectMeetingProviderClient,
  normalizeMeetingUrlInput,
} from "./calendarSubjectUtils";

const formatSessionStamp = (start, end) => {
  if (!start) return "";
  const s = new Date(start);
  const e = end ? new Date(end) : null;
  const datePart = s.toLocaleDateString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  });
  const startPart = s.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  });
  const endPart = e
    ? e.toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh",
    })
    : "";
  return `${startPart}${endPart ? ` – ${endPart}` : ""} · ${datePart}`;
};

export default function AdminMeetingLinkModal({
  target,
  onClose,
  onSave,
}) {
  const [meetUrl, setMeetUrl] = useState("");
  const [passcode, setPasscode] = useState("");
  const [scope, setScope] = useState("single");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const session = target?.session || null;
  const liveClassId = target?.liveClassId || session?.live_class_id || null;
  const classTitle = target?.classTitle || session?.live_class_title || "";
  const defaultScope = target?.defaultScope || (session ? "single" : "class_upcoming");
  const followingCount = Number(target?.followingCount || 0);
  const upcomingCount = Number(target?.upcomingCount || 0);

  useEffect(() => {
    if (!target) return;
    setMeetUrl(session?.meeting_url ?? target?.representativeUrl ?? "");
    setPasscode("");
    setScope(defaultScope);
    setCopied(false);
  }, [target, session?.id, session?.meeting_url, target?.representativeUrl, defaultScope]);

  const normalizedUrl = useMemo(() => normalizeMeetingUrlInput(meetUrl), [meetUrl]);
  const detectedProvider = useMemo(() => detectMeetingProviderClient(normalizedUrl), [normalizedUrl]);

  if (!target) return null;

  const handleCopy = async () => {
    if (!normalizedUrl) return;
    try {
      await navigator.clipboard.writeText(normalizedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Không thể sao chép link");
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!normalizedUrl) {
      toast.error("Dán link Google Meet, Zoom, Jitsi hoặc link phòng học để lưu.");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        sessionId: session?.id || null,
        liveClassId,
        scope,
        meetUrl: normalizedUrl,
        ...(passcode.trim() ? { passcode: passcode.trim() } : {}),
      });
    } catch (error) {
      toast.error(error?.message || "Không thể lưu link phòng học.");
    } finally {
      setSaving(false);
    }
  };

  const handleClearLink = async () => {
    setSaving(true);
    try {
      await onSave({
        sessionId: session?.id || null,
        liveClassId,
        scope,
        meetUrl: "",
        passcode: null,
      });
    } catch (error) {
      toast.error(error?.message || "Không thể gỡ link phòng học.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label="Gắn link phòng học trực tuyến"
        className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70">
              <Video className="h-3.5 w-3.5" /> Gắn link học trực tuyến
            </span>
            <h2 className="mt-2 truncate text-base font-black text-slate-900 dark:text-white">
              {session ? session.title : `Gắn link cho cả lớp`}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              {classTitle}
              {session ? ` · ${formatSessionStamp(session.start_time, session.end_time)}` : ""}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="admin-meet-url" className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Link Google Meet / Zoom / Phòng học
              </label>
              {detectedProvider && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Check className="h-3 w-3" /> {detectedProvider}
                </span>
              )}
            </div>
            <div className="relative mt-1.5 flex items-center gap-1.5">
              <div className="relative flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-meet-url"
                  type="text"
                  required
                  autoFocus
                  value={meetUrl}
                  onChange={(e) => setMeetUrl(e.target.value)}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs font-medium text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              {normalizedUrl && (
                <>
                  <button
                    type="button"
                    onClick={handleCopy}
                    title="Sao chép link"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition"
                  >
                    {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                  </button>
                  <a
                    href={normalizedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Mở thử phòng học"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Hỗ trợ Google Meet, Google Calendar, Zoom, Microsoft Teams, VooV Meeting, Webex, ClassIn, Jitsi. Tự đồng bộ sang InternalManagement.
            </p>
          </div>

          {/* Scope selector */}
          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Phạm vi áp dụng
            </span>
            <div className="grid gap-2">
              {session && (
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                  scope === "single"
                    ? "border-blue-500 bg-blue-50/70 dark:border-sky-500 dark:bg-blue-950/35"
                    : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800/50"
                }`}>
                  <input
                    type="radio"
                    name="meeting-link-scope"
                    value="single"
                    checked={scope === "single"}
                    onChange={() => setScope("single")}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div className="min-w-0 text-xs">
                    <p className="font-bold text-slate-900 dark:text-white">Chỉ buổi học này</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Cập nhật riêng buổi đang chọn, giữ nguyên các buổi khác.
                    </p>
                  </div>
                </label>
              )}

              {session && (
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                  scope === "class_following"
                    ? "border-blue-500 bg-blue-50/70 dark:border-sky-500 dark:bg-blue-950/35"
                    : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800/50"
                }`}>
                  <input
                    type="radio"
                    name="meeting-link-scope"
                    value="class_following"
                    checked={scope === "class_following"}
                    onChange={() => setScope("class_following")}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div className="min-w-0 text-xs">
                    <div className="flex items-center gap-2">
                      <p className="font-bold text-slate-900 dark:text-white">Từ buổi này đến hết khóa</p>
                      {followingCount > 0 && (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-900/60 dark:text-sky-300">
                          {followingCount} buổi
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Gắn cùng 1 link Google Meet / Zoom cho buổi này và toàn bộ buổi sau của lớp.
                    </p>
                  </div>
                </label>
              )}

              <label className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                scope === "class_upcoming"
                  ? "border-blue-500 bg-blue-50/70 dark:border-sky-500 dark:bg-blue-950/35"
                  : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800/50"
              }`}>
                <input
                  type="radio"
                  name="meeting-link-scope"
                  value="class_upcoming"
                  checked={scope === "class_upcoming"}
                  onChange={() => setScope("class_upcoming")}
                  className="mt-0.5 accent-blue-600"
                />
                <div className="min-w-0 text-xs">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-slate-900 dark:text-white">Tất cả buổi từ hôm nay đến cuối của lớp</p>
                    {upcomingCount > 0 && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                        {upcomingCount} buổi
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Cập nhật đồng loạt cho toàn bộ buổi sắp tới của lớp {classTitle}.
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* Optional passcode */}
          <div>
            <label htmlFor="admin-meet-passcode" className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Mật mã phòng <span className="font-normal text-slate-400">(không bắt buộc)</span>
            </label>
            <input
              id="admin-meet-passcode"
              type="text"
              maxLength={50}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={session?.has_passcode ? "Để trống nếu giữ nguyên mật mã cũ" : "Nhập nếu phòng Zoom/VooV có mật mã"}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80">
          {session?.meeting_url ? (
            <button
              type="button"
              disabled={saving}
              onClick={handleClearLink}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-400 dark:hover:bg-rose-950/40 transition"
            >
              <Trash2 className="h-3.5 w-3.5" /> Gỡ link
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 transition"
            >
              {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
              <span>{saving ? "Đang lưu & đồng bộ..." : "Lưu link học"}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
