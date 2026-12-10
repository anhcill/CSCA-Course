import { useCallback, useEffect, useMemo, useState } from "react";
import { Calendar, Clock, History, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import {
  fetchAdminCalendar,
  fetchAdminSessionHistory,
  updateAdminCalendarMeetingLinks,
  updateLiveSession,
} from "../../api/lmsClient";
import { LoadingState, ErrorState, EmptyState } from "../../../components/common/StateView";
import AdminCalendarConflictBanner from "../components/calendar/AdminCalendarConflictBanner";
import AdminCalendarFilterBar from "../components/calendar/AdminCalendarFilterBar";
import AdminCalendarSubjectSection from "../components/calendar/AdminCalendarSubjectSection";
import AdminMeetingLinkModal from "../components/calendar/AdminMeetingLinkModal";
import AdminSessionRescheduleModal from "../components/calendar/AdminSessionRescheduleModal";
import SessionChangeHistoryModal from "../../calendar/components/SessionChangeHistoryModal";
import { subscribeToCalendarChanges } from "../../calendar/calendarSync";
import { groupSessionsBySubject } from "../components/calendar/calendarSubjectUtils";

const getVietnamDateMidnightIso = (offsetDays = 0) => {
  const now = new Date(Date.now() + offsetDays * 86400000);
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${dateStr}T00:00:00+07:00`);
};

const calculateTabDateRange = (activeTab, timeRange) => {
  const todayStart = getVietnamDateMidnightIso(0);

  if (activeTab === "past") {
    if (timeRange === "past_7_days") {
      return { from: getVietnamDateMidnightIso(-7).toISOString() };
    }
    if (timeRange === "past_30_days") {
      return { from: getVietnamDateMidnightIso(-30).toISOString() };
    }
    if (timeRange === "last_month") {
      const vnYear = Number(todayStart.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }));
      const vnMonth = Number(todayStart.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh", month: "numeric" }));
      const prevYear = vnMonth === 1 ? vnYear - 1 : vnYear;
      const prevMonth = vnMonth === 1 ? 12 : vnMonth - 1;
      const startStr = `${prevYear}-${String(prevMonth).padStart(2, "0")}-01T00:00:00+07:00`;
      const endDate = new Date(`${vnYear}-${String(vnMonth).padStart(2, "0")}-01T00:00:00+07:00`);
      return {
        from: new Date(startStr).toISOString(),
        to: new Date(endDate.getTime() - 1).toISOString(),
      };
    }
    return {};
  }

  if (timeRange === "today") {
    const tomorrowStart = getVietnamDateMidnightIso(1);
    return {
      from: todayStart.toISOString(),
      to: new Date(tomorrowStart.getTime() - 1).toISOString(),
    };
  }
  if (timeRange === "next_7_days") {
    return {
      from: todayStart.toISOString(),
      to: new Date(getVietnamDateMidnightIso(8).getTime() - 1).toISOString(),
    };
  }
  if (timeRange === "next_30_days") {
    return {
      from: todayStart.toISOString(),
      to: new Date(getVietnamDateMidnightIso(31).getTime() - 1).toISOString(),
    };
  }
  if (timeRange === "this_month") {
    const vnYear = Number(todayStart.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }));
    const vnMonth = Number(todayStart.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh", month: "numeric" }));
    const nextYear = vnMonth === 12 ? vnYear + 1 : vnYear;
    const nextMonth = vnMonth === 12 ? 1 : vnMonth + 1;
    const nextMonthStart = new Date(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+07:00`);
    return {
      from: todayStart.toISOString(),
      to: new Date(nextMonthStart.getTime() - 1).toISOString(),
    };
  }

  return {};
};

const createDefaultFilters = (tab) => ({
  search: "",
  timeRange: tab === "past" ? "past_all" : "upcoming_all",
  classId: "",
  teacherId: "",
  linkFilter: "all",
  status: "",
});

export default function AdminCalendarPage() {
  const [activeTab, setActiveTab] = useState("upcoming");
  const [selectedSubjectKey, setSelectedSubjectKey] = useState("");
  const [selectedClassBySubject, setSelectedClassBySubject] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState({ sessions: [], conflicts: [], classes: [], teachers: [], summary: {} });
  const [filters, setFilters] = useState(() => createDefaultFilters("upcoming"));
  const [selectedSessionForHistory, setSelectedSessionForHistory] = useState(null);
  const [selectedSessionForEdit, setSelectedSessionForEdit] = useState(null);
  const [meetingLinkTarget, setMeetingLinkTarget] = useState(null);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const dateRange = calculateTabDateRange(activeTab, filters.timeRange);
      const res = await fetchAdminCalendar({
        bucket: activeTab,
        ...dateRange,
        classId: filters.classId,
        teacherId: filters.teacherId,
        status: filters.status,
      });
      setData(res?.data || { sessions: [], conflicts: [], classes: [], teachers: [], summary: {} });
    } catch (err) {
      console.error("Failed to load admin calendar:", err);
      setError("Không thể tải lịch điều phối.");
    } finally {
      setLoading(false);
    }
  }, [activeTab, filters.classId, filters.teacherId, filters.status, filters.timeRange]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  useEffect(() => {
    const unsubscribe = subscribeToCalendarChanges(loadCalendar);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") loadCalendar();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loadCalendar]);

  const handleTabChange = (nextTab) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setFilters((prev) => ({
      ...prev,
      timeRange: nextTab === "past" ? "past_all" : "upcoming_all",
      status: "",
    }));
  };

  const handleFilterChange = (key, val) => {
    setFilters((prev) => ({ ...prev, [key]: val }));
  };

  const handleResetFilters = () => {
    setFilters(createDefaultFilters(activeTab));
  };

  const sessions = useMemo(() => data.sessions || [], [data.sessions]);
  const conflicts = data.conflicts || [];
  const summary = data.summary || {};
  const tabCounts = summary.tabCounts || {};

  const visibleSessions = useMemo(() => {
    const keyword = filters.search.trim().toLowerCase();
    return sessions.filter((session) => {
      if (filters.linkFilter === "external") {
        if (!session.meeting_url || session.meeting_provider === "Jitsi") return false;
      } else if (filters.linkFilter === "jitsi") {
        if (session.meeting_provider !== "Jitsi") return false;
      } else if (filters.linkFilter === "missing") {
        if (session.meeting_url) return false;
      }

      if (!keyword) return true;
      const haystack = [
        session.title,
        session.live_class_title,
        session.course_title,
        session.subject_label,
        session.teacher_name,
        ...(session.teacher_names || []),
        session.meeting_url,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [sessions, filters.linkFilter, filters.search]);

  const subjectGroups = useMemo(
    () => groupSessionsBySubject(visibleSessions),
    [visibleSessions],
  );

  const activeSubject = useMemo(() => {
    if (subjectGroups.length === 0) return null;
    if (filters.classId) {
      const matchedByClass = subjectGroups.find((group) =>
        group.classes.some((cls) => String(cls.id) === String(filters.classId)),
      );
      if (matchedByClass) return matchedByClass;
    }
    return subjectGroups.find((group) => group.key === selectedSubjectKey) || subjectGroups[0];
  }, [subjectGroups, selectedSubjectKey, filters.classId]);

  const activeClassId = useMemo(() => {
    if (!activeSubject || activeSubject.classes.length === 0) return "";
    if (filters.classId) {
      const filteredCls = activeSubject.classes.find((cls) => String(cls.id) === String(filters.classId));
      if (filteredCls) return String(filteredCls.id);
    }
    const remembered = selectedClassBySubject[activeSubject.key];
    if (remembered && activeSubject.classes.some((cls) => String(cls.id) === String(remembered))) {
      return String(remembered);
    }
    return String(activeSubject.classes[0].id);
  }, [activeSubject, filters.classId, selectedClassBySubject]);

  const handleSelectSubject = (subjectKey) => {
    setSelectedSubjectKey(subjectKey);
  };

  const handleSelectClassForActiveSubject = (classId) => {
    if (!activeSubject) return;
    setSelectedClassBySubject((prev) => ({
      ...prev,
      [activeSubject.key]: String(classId),
    }));
  };

  const linkStats = useMemo(() => {
    const activeRows = visibleSessions.filter((s) => s.status !== "cancelled");
    const custom = activeRows.filter((s) => s.meeting_url && s.meeting_provider !== "Jitsi").length;
    const jitsi = activeRows.filter((s) => s.meeting_provider === "Jitsi").length;
    const missing = activeRows.filter((s) => !s.meeting_url).length;
    return { custom, jitsi, missing };
  }, [visibleSessions]);

  const hasActiveFilters = Boolean(
    filters.search.trim()
    || filters.classId
    || filters.teacherId
    || filters.status
    || filters.linkFilter !== "all"
    || filters.timeRange !== (activeTab === "past" ? "past_all" : "upcoming_all"),
  );

  const openSessionMeetingModal = (session) => {
    const sameClassActive = sessions.filter(
      (item) => String(item.live_class_id) === String(session.live_class_id)
        && !["cancelled", "completed"].includes(item.status),
    );
    const followingCount = sameClassActive.filter(
      (item) => new Date(item.start_time).getTime() >= new Date(session.start_time).getTime(),
    ).length;
    setMeetingLinkTarget({
      session,
      liveClassId: session.live_class_id,
      classTitle: session.live_class_title,
      defaultScope: "single",
      followingCount,
      upcomingCount: sameClassActive.length,
    });
  };

  const openClassMeetingModal = (cls) => {
    const sameClassActive = (cls.sessions || []).filter(
      (item) => !["cancelled", "completed"].includes(item.status),
    );
    const representative = sameClassActive[0] || cls.sessions?.[0] || null;
    setMeetingLinkTarget({
      session: null,
      liveClassId: cls.id,
      classTitle: cls.title,
      defaultScope: "class_upcoming",
      followingCount: sameClassActive.length,
      upcomingCount: sameClassActive.length || cls.total,
      representativeUrl: representative?.meeting_url || "",
    });
  };

  return (
    <div className="min-w-0 space-y-5 text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
            Lịch học toàn hệ thống
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Tách rõ lịch từng môn theo dòng thời gian, gắn nhanh Google Meet / link học và đồng bộ trực tiếp sang hệ thống nội bộ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadCalendar}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Đang tải..." : "Làm mới"}</span>
          </button>
        </div>
      </div>

      {/* Timeline Tabs: Upcoming (Today -> End) vs Past */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200/90 bg-white p-2 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-2 gap-1.5 sm:inline-flex">
          <button
            type="button"
            onClick={() => handleTabChange("upcoming")}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              activeTab === "upcoming"
                ? "bg-slate-900 text-white shadow-xs dark:bg-blue-600"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Từ hôm nay đến cuối</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
              activeTab === "upcoming"
                ? "bg-white/20 text-white"
                : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}>
              {tabCounts.upcoming ?? (activeTab === "upcoming" ? sessions.length : 0)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange("past")}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              activeTab === "past"
                ? "bg-slate-900 text-white shadow-xs dark:bg-slate-700"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Buổi đã qua</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
              activeTab === "past"
                ? "bg-white/20 text-white"
                : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}>
              {tabCounts.past ?? (activeTab === "past" ? sessions.length : 0)}
            </span>
          </button>
        </div>

        <p className="px-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {activeTab === "upcoming"
            ? "Chỉ hiển thị các buổi từ 00:00 hôm nay đến hết lịch học."
            : "Lưu trữ toàn bộ buổi học trước hôm nay, sắp xếp gần nhất trước."}
        </p>
      </div>

      {/* Slim KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Buổi hiển thị
          </p>
          <p className="mt-1 text-xl font-black text-slate-900 dark:text-white">
            {visibleSessions.length}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-sky-400">
            Môn học tách riêng
          </p>
          <p className="mt-1 text-xl font-black text-blue-600 dark:text-sky-400">
            {subjectGroups.length}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Google Meet / Link riêng
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-black text-emerald-600 dark:text-emerald-400">
              {linkStats.custom}
            </span>
            <span className="text-[11px] font-medium text-slate-400">
              {linkStats.missing > 0 ? `${linkStats.missing} chưa gắn` : `${linkStats.jitsi} Jitsi`}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <p className={`text-[11px] font-bold uppercase tracking-wider ${
            conflicts.length > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-500 dark:text-slate-400"
          }`}>
            Xung đột lịch
          </p>
          <p className={`mt-1 text-xl font-black ${
            conflicts.length > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"
          }`}>
            {conflicts.length}
          </p>
        </div>
      </div>

      {/* Conflict Alert Banner (only when conflicts exist) */}
      <AdminCalendarConflictBanner
        conflicts={conflicts}
        onSelectSession={(sess) => setSelectedSessionForHistory(sess)}
      />

      {/* Clean Filter Bar */}
      <AdminCalendarFilterBar
        activeTab={activeTab}
        filters={filters}
        onChangeFilter={handleFilterChange}
        onResetFilters={handleResetFilters}
        classes={data.classes || []}
        teachers={data.teachers || []}
        hasActiveFilters={hasActiveFilters}
      />

      {/* Subject Tab Bar (1 tab per subject — click to switch instead of stacking endlessly) */}
      {!loading && !error && subjectGroups.length > 0 && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Chọn môn học ({subjectGroups.length} môn)
            </span>
            <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
              Mỗi môn hiển thị trong 1 tab riêng, tách rõ theo từng lớp
            </span>
          </div>
          <div
            role="tablist"
            aria-label="Danh sách môn học"
            className="flex flex-wrap items-center gap-2"
          >
            {subjectGroups.map((group) => {
              const isSelected = activeSubject?.key === group.key;
              const SubjectIcon = group.theme.Icon;
              return (
                <button
                  key={group.key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectSubject(group.key)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    isSelected
                      ? group.theme.tabActive
                      : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800"
                  }`}
                >
                  <SubjectIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>{group.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : "bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {group.classes.length} lớp · {group.stats.total} buổi
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content: Active Subject Tab with Per-Class Sub-Tabs */}
      {loading ? (
        <LoadingState message="Đang tải lịch học theo từng môn..." count={4} />
      ) : error ? (
        <ErrorState title="Lỗi tải lịch" message={error} onRetry={loadCalendar} />
      ) : !activeSubject ? (
        <EmptyState
          icon={Calendar}
          title={activeTab === "upcoming" ? "Không có buổi học nào từ hôm nay đến cuối" : "Không có buổi học đã qua phù hợp"}
          description={
            hasActiveFilters
              ? "Không có buổi học nào khớp với bộ lọc hiện tại. Thử đặt lại bộ lọc."
              : activeTab === "upcoming"
                ? "Các buổi trước hôm nay được lưu tại tab Buổi đã qua."
                : "Chưa có lịch sử buổi học nào trước hôm nay."
          }
        />
      ) : (
        <AdminCalendarSubjectSection
          key={activeSubject.key}
          group={activeSubject}
          activeTab={activeTab}
          selectedClassId={activeClassId}
          onSelectClass={handleSelectClassForActiveSubject}
          onOpenHistory={(sess) => setSelectedSessionForHistory(sess)}
          onReschedule={setSelectedSessionForEdit}
          onConfigureMeetingLink={openSessionMeetingModal}
          onConfigureClassMeetingLink={openClassMeetingModal}
        />
      )}

      {/* Session History Modal */}
      <SessionChangeHistoryModal
        isOpen={Boolean(selectedSessionForHistory)}
        onClose={() => setSelectedSessionForHistory(null)}
        sessionId={selectedSessionForHistory?.id}
        sessionTitle={selectedSessionForHistory?.title}
        loadHistory={fetchAdminSessionHistory}
      />

      {/* Reschedule Session Modal */}
      <AdminSessionRescheduleModal
        session={selectedSessionForEdit}
        onClose={() => setSelectedSessionForEdit(null)}
        onSave={async ({ startTime, endTime, changeReason }) => {
          await updateLiveSession({
            sessionId: selectedSessionForEdit.id,
            startTime,
            endTime,
            changeReason,
            expectedVersion: selectedSessionForEdit.version,
          });
          setSelectedSessionForEdit(null);
          await loadCalendar();
        }}
      />

      {/* Attach / Update Google Meet & Meeting Link Modal */}
      <AdminMeetingLinkModal
        target={meetingLinkTarget}
        onClose={() => setMeetingLinkTarget(null)}
        onSave={async (payload) => {
          const res = await updateAdminCalendarMeetingLinks(payload);
          toast.success(res?.message || "Đã lưu link phòng học.");
          setMeetingLinkTarget(null);
          await loadCalendar();
        }}
      />
    </div>
  );
}
