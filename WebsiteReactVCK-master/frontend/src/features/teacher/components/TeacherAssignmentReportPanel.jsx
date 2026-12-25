import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { FiEdit3, FiFileText } from "react-icons/fi";
import { fetchTeacherAssignmentReport } from "../../api/lmsClient";
import TeacherAssignmentGradingModal from "./TeacherAssignmentGradingModal";
import {
  GradingEmptyState,
  GradingErrorState,
  GradingFilterToolbar,
  GradingMetricsStrip,
  GradingStatusPill,
  GradingSurfaceHeader,
  GradingTableSkeleton,
} from "./UnifiedGradingShared";

export default function TeacherAssignmentReportPanel({
  assignment,
  sidebarOpen = true,
  onToggleSidebar = null,
  initialSubmissionId = null,
  onAssignmentGraded = null,
}) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [tabFilter, setTabFilter] = useState("all"); // "pending_grading" | "all" | "submitted" | "not_started"
  const [search, setSearch] = useState("");
  const [selectedStudent, setSelectedStudent] = useState(null);
  const suggestedFilterRef = useRef(false);
  const deepLinkOpenedRef = useRef(null);

  useEffect(() => {
    setTabFilter("all");
    setSearch("");
    setSelectedStudent(null);
    suggestedFilterRef.current = false;
  }, [assignment?.id]);

  const loadReport = useCallback(async () => {
    if (!assignment?.id) return;
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetchTeacherAssignmentReport(assignment.id);
      if (res?.success && res?.data) {
        setData(res.data);
      } else {
        throw new Error(res?.message || "Không thể tải báo cáo bài tập");
      }
    } catch (err) {
      console.error("Không thể tải báo cáo bài tập tự luận:", err);
      setData(null);
      setLoadError(err?.message || "Không thể tải báo cáo bài tập tự luận này.");
    } finally {
      setLoading(false);
    }
  }, [assignment?.id]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const summary = data?.summary || {
    totalStudents: 0,
    submittedCount: 0,
    unsubmittedCount: 0,
    pendingGradingCount: 0,
    gradedCount: 0,
    submissionRate: 0,
    avgScore: null,
    maxScore: null,
    passedCount: 0,
    distribution: { excellent: 0, good: 0, average: 0, weak: 0 },
  };
  const assignmentMeta = data?.assignment || assignment;
  const students = useMemo(() => data?.students || [], [data?.students]);

  useEffect(() => {
    if (!suggestedFilterRef.current && summary.pendingGradingCount > 0) {
      suggestedFilterRef.current = true;
      setTabFilter("pending_grading");
    }
  }, [summary.pendingGradingCount]);

  useEffect(() => {
    if (!initialSubmissionId || deepLinkOpenedRef.current === initialSubmissionId || !students.length) return;
    const match = students.find((s) => String(s.submissionId || "") === String(initialSubmissionId));
    if (match) {
      deepLinkOpenedRef.current = initialSubmissionId;
      setSelectedStudent(match);
    }
  }, [initialSubmissionId, students]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => {
        if (tabFilter === "pending_grading" && !s.pendingGrading) return false;
        if (tabFilter === "submitted" && s.status !== "submitted") return false;
        if (tabFilter === "not_started" && s.status !== "not_started") return false;
        if (q) {
          const hit =
            (s.fullName || "").toLowerCase().includes(q) ||
            (s.username || "").toLowerCase().includes(q) ||
            (s.email || "").toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ap = a.pendingGrading ? 1 : 0;
        const bp = b.pendingGrading ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return String(a.fullName || a.username || "").localeCompare(String(b.fullName || b.username || ""), "vi");
      });
  }, [students, tabFilter, search]);

  const gradingQueue = useMemo(
    () =>
      students
        .filter((s) => s.status === "submitted" && s.submissionId)
        .sort((a, b) => {
          const ap = a.pendingGrading ? 1 : 0;
          const bp = b.pendingGrading ? 1 : 0;
          if (ap !== bp) return bp - ap;
          return String(a.fullName || a.username || "").localeCompare(String(b.fullName || b.username || ""), "vi");
        }),
    [students],
  );

  const selectedIndex = selectedStudent
    ? gradingQueue.findIndex((s) => String(s.submissionId) === String(selectedStudent.submissionId))
    : -1;

  const nextPendingStudent = useMemo(
    () => gradingQueue.find((s) => s.pendingGrading) || null,
    [gradingQueue],
  );

  const passRate = summary.gradedCount > 0 ? Math.round((summary.passedCount / summary.gradedCount) * 100) : null;
  const distributionItems = [
    { key: "excellent", label: "Xuất sắc", range: "≥ 80%", value: summary.distribution?.excellent || 0, color: "#10b981" },
    { key: "good", label: "Khá", range: "65–79%", value: summary.distribution?.good || 0, color: "#3b82f6" },
    { key: "average", label: "Trung bình", range: "50–64%", value: summary.distribution?.average || 0, color: "#f59e0b" },
    { key: "weak", label: "Cần cố gắng", range: "< 50%", value: summary.distribution?.weak || 0, color: "#f43f5e" },
  ];

  const handleExportCSV = () => {
    if (!students.length) {
      toast.error("Không có dữ liệu học viên để xuất file");
      return;
    }
    const headers = ["STT", "Họ và tên", "Tên đăng nhập", "Email", "Trạng thái", "Điểm", "Điểm tối đa", "Tỷ lệ (%)", "Nộp lúc"];
    const rows = students.map((s, idx) => [
      idx + 1,
      `"${(s.fullName || "").replace(/"/g, '""')}"`,
      `"${(s.username || "").replace(/"/g, '""')}"`,
      `"${(s.email || "").replace(/"/g, '""')}"`,
      `"${s.status === "submitted" ? (s.pendingGrading ? "Chờ chấm" : "Đã chấm") : "Chưa làm"}"`,
      s.score ?? "",
      s.maxScore ?? assignmentMeta?.maxScore ?? 10,
      s.scorePercentage != null ? `${s.scorePercentage}%` : "",
      `"${s.submittedAt ? new Date(s.submittedAt).toLocaleString("vi-VN") : ""}"`,
    ]);
    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const cleanTitle = (assignmentMeta?.title || "bai_tap").replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9-]/g, "_");
    link.href = url;
    link.download = `Bao_cao_tu_luan_${cleanTitle}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("Đã xuất file báo cáo bài tập tự luận!");
  };

  const isRecord = Boolean(assignmentMeta?.isRecord);
  const subtitleParts = [
    assignmentMeta?.courseTitle,
    assignmentMeta?.classTitle,
    assignmentMeta?.sessionTitle,
    assignmentMeta?.dueDate
      ? `Hạn nộp: ${new Date(assignmentMeta.dueDate).toLocaleString("vi-VN", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}`
      : null,
  ].filter(Boolean);

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-white dark:bg-slate-900">
      <GradingSurfaceHeader
        title={assignmentMeta?.title}
        subtitle={subtitleParts.join(" · ")}
        icon={<FiFileText className="h-4 w-4" />}
        iconTone="amber"
        scopeLabel={isRecord ? "Record" : "Live"}
        scopeTone={isRecord ? "violet" : "emerald"}
        secondaryBadge={`Tự luận · ${assignmentMeta?.maxScore || 10}đ`}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={onToggleSidebar}
        onExportCSV={handleExportCSV}
        exportDisabled={loading || !students.length}
        onRefresh={loadReport}
        loading={loading}
      />

      {/* Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-4 dark:bg-slate-950/35 sm:p-5">
        {loading ? (
          <GradingTableSkeleton />
        ) : loadError ? (
          <GradingErrorState message={loadError} onRetry={loadReport} />
        ) : (
          <>
            <GradingMetricsStrip
              submittedCount={summary.submittedCount}
              totalStudents={summary.totalStudents}
              submissionRate={summary.submissionRate}
              unsubmittedCount={summary.unsubmittedCount}
              pendingCount={summary.pendingGradingCount}
              gradedCount={summary.gradedCount}
              avgScore={summary.avgScore}
              maxScore={summary.maxScore}
              passRate={passRate}
              passingThreshold={60}
              passedCount={summary.passedCount}
              gradedResultCount={summary.gradedCount}
              distributionItems={distributionItems}
              metaItems={[
                { label: "Thang điểm", value: `${assignmentMeta?.maxScore || 10}đ` },
                { label: "Đã chấm", value: `${summary.gradedCount}/${summary.submittedCount}` },
              ]}
              activeFilter={tabFilter}
              onSelectFilter={setTabFilter}
            />

            <GradingFilterToolbar
              tabs={[
                { key: "all", label: "Tất cả", count: summary.totalStudents },
                { key: "pending_grading", label: "Cần chấm", count: summary.pendingGradingCount, accent: "amber" },
                { key: "submitted", label: "Đã nộp", count: summary.submittedCount },
                { key: "not_started", label: "Chưa làm", count: summary.unsubmittedCount },
              ]}
              activeTab={tabFilter}
              onTabChange={setTabFilter}
              search={search}
              onSearchChange={setSearch}
              pendingCount={summary.pendingGradingCount}
              onStartNextGrading={nextPendingStudent ? () => setSelectedStudent(nextPendingStudent) : null}
            />

            {filteredStudents.length === 0 ? (
              <GradingEmptyState
                tabFilter={tabFilter}
                search={search}
                totalStudents={summary.totalStudents}
                onResetFilter={() => setTabFilter("all")}
                onClearSearch={() => setSearch("")}
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/85 bg-white dark:border-slate-800/90 dark:bg-slate-900">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200/85 bg-slate-50/95 text-[11px] font-semibold text-slate-500 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-400">
                    <tr>
                      <th className="w-11 px-3 py-2.5 text-center">#</th>
                      <th className="px-3 py-2.5">Học viên</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-center">Trạng thái</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">Điểm số</th>
                      <th className="whitespace-nowrap px-3 py-2.5">Nộp lúc</th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredStudents.map((student, index) => {
                      const isSubmitted = student.status === "submitted";
                      const canGrade = isSubmitted && Boolean(student.submissionId);
                      return (
                        <tr
                          key={student.userId || index}
                          className="transition-[background-color] duration-150 hover:bg-slate-50/90 dark:hover:bg-slate-800/35"
                        >
                          <td className="px-3 py-2.5 text-center font-mono text-[11px] tabular-nums text-slate-400">
                            {index + 1}
                          </td>
                          <td className="min-w-[190px] px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {student.avatarUrl ? (
                                <img
                                  src={student.avatarUrl}
                                  alt={student.fullName}
                                  className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                                />
                              ) : (
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                  {(student.fullName || "H")[0]?.toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                                  {student.fullName}
                                </div>
                                <div className="truncate text-[11px] text-slate-400">
                                  @{student.username}
                                  {student.email ? <span className="hidden 2xl:inline"> · {student.email}</span> : null}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-center">
                            {isSubmitted ? (
                              student.returnRequested ? (
                                <GradingStatusPill variant="pending" label="Yêu cầu nộp lại" />
                              ) : student.pendingGrading ? (
                                <GradingStatusPill variant="pending" label="Chờ chấm" />
                              ) : (
                                <GradingStatusPill variant="submitted" label="Đã chấm" />
                              )
                            ) : (
                              <GradingStatusPill variant="not_started" label="Chưa làm" />
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                            {student.score !== null && student.score !== undefined ? (
                              <div className="inline-flex items-baseline gap-1">
                                <span className="font-mono text-[13px] font-bold text-slate-950 dark:text-white">
                                  {student.score}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  /{student.maxScore ?? assignmentMeta?.maxScore ?? 10}đ
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {student.submittedAt ? (
                              new Date(student.submittedAt).toLocaleString("vi-VN", {
                                day: "2-digit",
                                month: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            {canGrade ? (
                              <button
                                type="button"
                                onClick={() => setSelectedStudent(student)}
                                className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                                  student.pendingGrading
                                    ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
                                    : "border border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
                                }`}
                              >
                                <FiEdit3 className="h-3 w-3 shrink-0" />
                                <span>{student.pendingGrading ? "Chấm bài" : "Xem / Sửa điểm"}</span>
                              </button>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {selectedStudent && (
        <TeacherAssignmentGradingModal
          isOpen={Boolean(selectedStudent)}
          onClose={() => setSelectedStudent(null)}
          assignment={assignmentMeta}
          student={selectedStudent}
          positionLabel={selectedIndex >= 0 ? `${selectedIndex + 1}/${gradingQueue.length}` : ""}
          onPrevious={selectedIndex > 0 ? () => setSelectedStudent(gradingQueue[selectedIndex - 1]) : null}
          onNext={
            selectedIndex >= 0 && selectedIndex < gradingQueue.length - 1
              ? () => setSelectedStudent(gradingQueue[selectedIndex + 1])
              : null
          }
          onGraded={() => {
            loadReport();
            if (onAssignmentGraded) onAssignmentGraded();
          }}
        />
      )}
    </div>
  );
}
