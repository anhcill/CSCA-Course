import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import {
  CalendarDays,
  Filter,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  X,
} from "lucide-react";
import { useAuthContext } from "../../../context/AuthContext";
import { isTeacherRole } from "../../../constants/roles";
import { fetchMyLiveSchedule, fetchAssignments, getLiveSessionAccess } from "../../api/lmsClient";
import Loading from "../../../components/Loading.jsx";
import { ErrorState } from "../../../components/common/StateView";

import ScheduleControlBar from "../components/ScheduleControlBar";
import ScheduleWeeklyTimetable from "../components/ScheduleWeeklyTimetable";
import ScheduleMiniCalendar from "../components/ScheduleMiniCalendar";
import ScheduleUpcomingEvents from "../components/ScheduleUpcomingEvents";
import ScheduleTodayList from "../components/ScheduleTodayList";

import CalendarDayView from "../components/CalendarDayView";
import CalendarMonthView from "../components/CalendarMonthView";
import CalendarListView from "../components/CalendarListView";
import SessionDetailModal from "../components/SessionDetailModal";
import AssignmentSubmissionsModal from "../components/AssignmentSubmissionsModal";
import CreateScheduleModal from "../components/CreateScheduleModal";
import { subscribeToCalendarChanges } from "../calendarSync";
import { closeReservedMeeting, getMeetingWindowState, openReservedMeeting, reserveMeetingWindow } from "../../liveClass/utils/meetingLaunch";
import { findOverlappingSessionIds } from "../utils/calendarEventLayout.js";

function getSessionUiState(session) {
  const now = Date.now();
  const start = new Date(session.start_time).getTime();
  const end = new Date(session.end_time).getTime();
  if (session.status === "live" || (now >= start && now <= end)) return "live";
  if (now > end) return "completed";
  if (start - now <= 15 * 60 * 1000) return "open";
  return "upcoming";
}

export default function ClassCalendarPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { courseId, classId } = useParams();
  const outletContext = useOutletContext();
  const { authUser } = useAuthContext();
  const isAdmin = authUser?.role === "admin";
  const isAdminStudentPreview = isAdmin
    && !location.pathname.startsWith("/lms/teach")
    && !location.pathname.startsWith("/lms/teacher")
    && !location.pathname.startsWith("/admin");
  const isTeacher = !isAdminStudentPreview && isTeacherRole(authUser?.role);
  const canManageFixedSchedule = isAdmin && !isAdminStudentPreview;

  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState("week"); // "day" | "week" | "month" | "list"
  const [sessions, setSessions] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedCalendarClassId, setSelectedCalendarClassId] = useState(() => (classId ? String(classId) : "all"));
  const [showSideRail, setShowSideRail] = useState(() => (
    typeof window !== "undefined" ? window.innerWidth >= 1536 : false
  ));

  const [selectedEvent, setSelectedEvent] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const didPositionInitialCalendar = useRef(false);

  useEffect(() => {
    didPositionInitialCalendar.current = false;
    setSelectedCalendarClassId(classId ? String(classId) : "all");
  }, [classId, courseId]);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setErrorMessage("");
    }
    try {
      const [scheduleRes, assignmentsRes] = await Promise.all([
        fetchMyLiveSchedule({ courseId, classId }),
        fetchAssignments({ courseId, classId }).catch((err) => {
          console.warn("fetchAssignments warning:", err);
          return { data: [] };
        }),
      ]);

      if (!scheduleRes?.success) throw new Error(scheduleRes?.message || "Không thể tải lịch học");
      const nextSessions = scheduleRes?.success && Array.isArray(scheduleRes.data) ? scheduleRes.data : [];
      setSessions(nextSessions);

      const nextAssignments = Array.isArray(assignmentsRes?.data) ? assignmentsRes.data : [];
      setAssignments(nextAssignments);

      if (!didPositionInitialCalendar.current) {
        didPositionInitialCalendar.current = true;
      }
    } catch (err) {
      console.error("Unable to load calendar", err);
      if (!silent) setErrorMessage("Không thể tải lịch. Vui lòng thử lại sau.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [courseId, classId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") loadData({ silent: true });
    }, 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [loadData]);

  useEffect(() => {
    const unsubscribe = subscribeToCalendarChanges(loadData);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") loadData();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loadData]);

  const allEvents = useMemo(() => {
    const sessionEvents = sessions.map((s) => ({
      ...s,
      eventType: "SESSION",
      uiState: getSessionUiState(s),
    }));

    const combinedAssignments = [
      ...(Array.isArray(assignments) ? assignments : []),
      ...(Array.isArray(outletContext?.assignments) ? outletContext.assignments : []),
    ];

    const seenKeys = new Set();
    const assignmentEvents = [];

    combinedAssignments.forEach((a) => {
      const uniqueKey = `${a.type || "assignment"}-${a.id}`;
      if (!seenKeys.has(uniqueKey) && a.due_date) {
        seenKeys.add(uniqueKey);
        assignmentEvents.push({
          id: a.id,
          title: a.title,
          due_date: a.due_date,
          eventType: a.type === "quiz" ? "QUIZ_DUE" : "ASSIGNMENT_DUE",
          status: a.status,
          max_score: a.max_score,
          course_id: a.course_id,
          course_title: a.course_title,
          live_class_id: a.live_class_id,
          class_title: a.class_title,
          description: a.description,
          total_students: a.total_students,
          submitted_count: a.submitted_count,
          graded_count: a.graded_count,
        });
      }
    });

    return [...sessionEvents, ...assignmentEvents];
  }, [sessions, assignments, outletContext]);

  const calendarClasses = useMemo(() => {
    const map = new Map();
    for (const evt of allEvents) {
      const id = evt.live_class_id ?? evt.class_id;
      const title = evt.class_title ?? evt.live_class_title;
      if (id && !map.has(String(id))) {
        map.set(String(id), title || `Lớp #${id}`);
      }
    }
    return [...map.entries()].map(([id, title]) => ({ id, title }));
  }, [allEvents]);

  useEffect(() => {
    if (
      !classId
      && selectedCalendarClassId !== "all"
      && calendarClasses.length > 0
      && !calendarClasses.some((cls) => cls.id === selectedCalendarClassId)
    ) {
      setSelectedCalendarClassId("all");
    }
  }, [classId, selectedCalendarClassId, calendarClasses]);

  const visibleEvents = useMemo(() => {
    if (classId || selectedCalendarClassId === "all") return allEvents;
    return allEvents.filter((evt) => String(evt.live_class_id ?? evt.class_id ?? "") === String(selectedCalendarClassId));
  }, [allEvents, classId, selectedCalendarClassId]);

  const activeFilterClass = useMemo(
    () => calendarClasses.find((cls) => cls.id === selectedCalendarClassId) || null,
    [calendarClasses, selectedCalendarClassId],
  );

  // Quick week stats for the header
  const weekSummary = useMemo(() => {
    const d = new Date(currentDate);
    const day = d.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(d);
    monday.setDate(d.getDate() + diffToMonday);
    monday.setHours(0, 0, 0, 0);
    const weekStart = monday.getTime();
    const weekEnd = weekStart + 7 * 24 * 60 * 60 * 1000;

    const weekSessions = [];
    let weekDeadlines = 0;
    for (const ev of visibleEvents) {
      const time = new Date(ev.start_time || ev.due_date).getTime();
      if (time < weekStart || time >= weekEnd) continue;
      if (ev.eventType === "SESSION") weekSessions.push(ev);
      else weekDeadlines += 1;
    }
    const overlappingIds = findOverlappingSessionIds(weekSessions);
    return {
      sessionsCount: weekSessions.length,
      deadlinesCount: weekDeadlines,
      overlappingCount: overlappingIds.size,
    };
  }, [visibleEvents, currentDate]);

  const handleJoinSession = async (session) => {
    const meetingWindowState = getMeetingWindowState(session);
    if (!isAdmin && meetingWindowState.isClosed) return toast("Buổi học này đã kết thúc.");
    if (!isAdmin && meetingWindowState.isTooEarly) {
      return toast("Phòng học mở trước giờ học 15 phút. Bạn quay lại sau nhé!", { icon: "⏰" });
    }

    const meetingWindow = reserveMeetingWindow();
    try {
      const result = await getLiveSessionAccess(session.id);
      if (!result?.success || !result?.data?.meetUrl) {
        throw new Error(result?.message || "Phòng học chưa sẵn sàng");
      }
      openReservedMeeting(meetingWindow, result.data.meetUrl, {
        sessionId: session.id,
        provider: result.data.provider,
        navigate,
      });
      toast.success(`Đang mở phòng học ${result.data.provider || "trực tuyến"}...`);
    } catch (err) {
      closeReservedMeeting(meetingWindow);
      toast.error(err.message || "Không thể truy cập phòng học.");
    }
  };

  const handlePrev = () => {
    const d = new Date(currentDate);
    if (viewMode === "day") d.setDate(d.getDate() - 1);
    else if (viewMode === "week") d.setDate(d.getDate() - 7);
    else if (viewMode === "month") d.setMonth(d.getMonth() - 1);
    else d.setDate(d.getDate() - 7);
    setCurrentDate(d);
  };

  const handleNext = () => {
    const d = new Date(currentDate);
    if (viewMode === "day") d.setDate(d.getDate() + 1);
    else if (viewMode === "week") d.setDate(d.getDate() + 7);
    else if (viewMode === "month") d.setMonth(d.getMonth() + 1);
    else d.setDate(d.getDate() + 7);
    setCurrentDate(d);
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const handleJumpToDay = (date) => {
    setCurrentDate(date);
    setViewMode("day");
  };

  if (loading) {
    return (
      <Loading
        loading={true}
        text={isTeacher ? "Đang tải lịch dạy..." : "Đang tải lịch học..."}
        fullScreen={false}
        className="min-h-[50vh] py-16"
      />
    );
  }

  if (errorMessage) {
    return (
      <div className="py-12">
        <ErrorState
          title={isTeacher ? "Chưa thể tải lịch dạy" : "Chưa thể tải lịch học"}
          message={errorMessage}
          onRetry={loadData}
        />
      </div>
    );
  }

  const basePath = courseId && classId ? `/lms/courses/${courseId}/classes/${classId}` : "";
  const selectedEventBasePath = selectedEvent?.course_id && selectedEvent?.live_class_id
    ? `/lms/courses/${selectedEvent.course_id}/classes/${selectedEvent.live_class_id}`
    : basePath;

  return (
    <div className="min-h-full w-full overflow-x-clip p-3 sm:p-4 xl:px-5 xl:py-4 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-[1600px] min-w-0 space-y-3">
        {/* Compact Unified Workspace Header */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/20 dark:bg-sky-600">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-white">
                  {isTeacher ? "Lịch giảng dạy" : "Lịch học của tôi"}
                </h1>
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                  Tuần này: {weekSummary.sessionsCount} buổi
                  {weekSummary.deadlinesCount > 0 ? ` · ${weekSummary.deadlinesCount} hạn nộp` : ""}
                </span>
                {weekSummary.overlappingCount > 0 && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300"
                    title="Các buổi trùng khung giờ đã được tự động tách cột song song hoặc gom nhóm rõ ràng"
                  >
                    <Layers className="h-3 w-3" />
                    <span>{weekSummary.overlappingCount} ca trùng khung giờ</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Action Controls: Class Filter + Side Rail Toggle + Add Session */}
          <div className="flex flex-wrap items-center gap-2">
            {!classId && calendarClasses.length > 1 && (
              <div className="flex min-w-0 flex-1 sm:flex-initial items-center gap-1.5">
                <div className="relative flex min-w-0 flex-1 sm:flex-initial items-center">
                  <Filter className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <select
                    id="calendar-class-filter"
                    aria-label="Lọc theo lớp học"
                    value={selectedCalendarClassId}
                    onChange={(e) => setSelectedCalendarClassId(e.target.value)}
                    className="min-w-0 max-w-full w-full sm:w-auto sm:max-w-[240px] rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-7 text-xs font-bold text-slate-700 shadow-2xs outline-none transition focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="all">Tất cả lớp ({calendarClasses.length})</option>
                    {calendarClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.title}
                      </option>
                    ))}
                  </select>
                </div>
                {activeFilterClass && (
                  <button
                    type="button"
                    onClick={() => setSelectedCalendarClassId("all")}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-2 text-[11px] font-bold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                    title="Hiện tất cả các lớp"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span className="hidden xs:inline">Bỏ lọc</span>
                  </button>
                )}
              </div>
            )}

            {/* Toggle side rail on desktop so 7-day timetable always has maximum width when needed */}
            <button
              type="button"
              onClick={() => setShowSideRail((prev) => !prev)}
              className="hidden xl:inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              title={showSideRail ? "Thu gọn cột phụ để mở rộng lịch tuần" : "Hiện cột phụ bên phải"}
            >
              {showSideRail ? (
                <>
                  <PanelRightClose className="h-3.5 w-3.5 text-slate-500" />
                  <span>Mở rộng lịch</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="h-3.5 w-3.5 text-slate-500" />
                  <span>Cột phụ</span>
                </>
              )}
            </button>

            {(canManageFixedSchedule || isTeacher) && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <Plus className="h-4 w-4" />
                <span>Thêm buổi</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Workspace: Full-Width Priority by default on laptop, optional side rail on xl+/2xl */}
        <div
          className={`grid grid-cols-1 gap-4 ${
            showSideRail ? "xl:grid-cols-[minmax(0,1fr)_300px]" : ""
          }`}
        >
          {/* Primary Calendar Column */}
          <div className="space-y-3 min-w-0">
            <ScheduleControlBar
              currentDate={currentDate}
              onPrev={handlePrev}
              onNext={handleNext}
              onToday={handleToday}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
            />

            {viewMode === "day" && (
              <CalendarDayView
                currentDate={currentDate}
                events={visibleEvents}
                onSelectEvent={setSelectedEvent}
                onJoinSession={handleJoinSession}
                isTeacher={isTeacher}
              />
            )}

            {viewMode === "week" && (
              <ScheduleWeeklyTimetable
                currentDate={currentDate}
                onDateChange={setCurrentDate}
                onSelectDay={handleJumpToDay}
                events={visibleEvents}
                onSelectEvent={setSelectedEvent}
                onJoinSession={handleJoinSession}
                isTeacher={isTeacher}
              />
            )}

            {viewMode === "month" && (
              <CalendarMonthView
                currentDate={currentDate}
                events={visibleEvents}
                onSelectEvent={setSelectedEvent}
                onSelectDate={handleJumpToDay}
              />
            )}

            {viewMode === "list" && (
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-3 sm:p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <CalendarListView
                  events={visibleEvents}
                  onSelectEvent={setSelectedEvent}
                  onJoinSession={handleJoinSession}
                  isTeacher={isTeacher}
                />
              </div>
            )}
          </div>

          {/* Auxiliary Widgets: Side rail when open, or clean 3-column Bento row below */}
          <div
            className={
              showSideRail
                ? "space-y-4 min-w-0"
                : "grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 min-w-0"
            }
          >
            <div className={showSideRail ? "hidden xl:block" : "hidden lg:block"}>
              <ScheduleMiniCalendar
                currentDate={currentDate}
                onDateChange={setCurrentDate}
                events={visibleEvents}
              />
            </div>

            <ScheduleTodayList
              currentDate={currentDate}
              events={visibleEvents}
              onJoinSession={handleJoinSession}
              isTeacher={isTeacher}
              isAdmin={isAdmin}
            />

            <ScheduleUpcomingEvents
              events={visibleEvents}
              onSelectEvent={setSelectedEvent}
              isTeacher={isTeacher}
            />
          </div>
        </div>
      </div>

      {selectedEvent && selectedEvent.eventType === "SESSION" && (
        <SessionDetailModal
          session={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onJoin={handleJoinSession}
          isTeacher={isTeacher}
          isAdmin={isAdmin}
          basePath={selectedEventBasePath}
        />
      )}

      {selectedEvent && (selectedEvent.eventType === "ASSIGNMENT_DUE" || selectedEvent.eventType === "QUIZ_DUE") && (
        <AssignmentSubmissionsModal
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          isTeacher={isTeacher}
        />
      )}

      {showCreateModal && (
        <CreateScheduleModal
          classId={classId}
          canManageFixedSchedule={canManageFixedSchedule}
          onClose={() => setShowCreateModal(false)}
          onSuccess={loadData}
        />
      )}
    </div>
  );
}
