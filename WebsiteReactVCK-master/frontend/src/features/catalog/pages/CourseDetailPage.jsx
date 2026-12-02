import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import toast from "react-hot-toast";
import {
  PlayCircle,
  BookOpen,
  Clock,
  ShieldCheck,
  Award,
  Target,
  ClipboardList,
  Layers,
  GraduationCap,
  Star,
  Users,
  Play,
  ChevronDown,
  ChevronRight,
  MessageCircle,
  CheckCircle2,
  Lock,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import {
  fetchCourseDetail,
  fetchCoursesCatalog,
  fetchVideoCourseCatalog,
  fetchVideoCourseOverview,
  fetchVideoCourseAccess,
  fetchCourseRatings,
} from "../../api/lmsClient";
import { ErrorState } from "../../../components/common/StateView";
import { getClassCoverImage } from "../../../utils/classWallpapers";
import { getAvatarUrl, handleAvatarError } from "../../../utils/avatar";
import { useAuthContext } from "../../../context/AuthContext";

function CourseDetailLoading() {
  return (
    <div
      className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100 md:py-10"
      role="status"
      aria-live="polite"
      aria-label="Đang tải thông tin chi tiết khóa học"
    >
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="h-4 w-48 animate-pulse rounded-full bg-slate-200 motion-reduce:animate-none dark:bg-slate-800" />

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            {/* Hero Skeleton */}
            <div className="animate-pulse space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm motion-reduce:animate-none dark:border-slate-800 dark:bg-slate-900 md:p-8">
              <div className="flex gap-3">
                <div className="h-6 w-20 rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="h-6 w-28 rounded-full bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="h-10 w-4/5 max-w-xl rounded-xl bg-slate-200 dark:bg-slate-800" />
              <div className="space-y-2.5">
                <div className="h-4 w-full rounded-full bg-slate-200/80 dark:bg-slate-800" />
                <div className="h-4 w-3/4 rounded-full bg-slate-200/80 dark:bg-slate-800" />
              </div>
              <div className="flex items-center gap-4 border-t border-slate-100 pt-5 dark:border-slate-800">
                <div className="h-11 w-11 rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-2">
                  <div className="h-3 w-28 rounded-full bg-slate-200/80 dark:bg-slate-800" />
                  <div className="h-4 w-36 rounded-full bg-slate-200 dark:bg-slate-800" />
                </div>
              </div>
            </div>

            {/* Curriculum Skeleton */}
            <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-8">
              <div className="mb-6 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400">
                    <Layers className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-bold text-slate-900 dark:text-white">Nội Dung Khóa Học</h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Đang chuẩn bị danh sách chương và bài học...
                    </p>
                  </div>
                </div>
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600 motion-reduce:animate-none dark:border-slate-700 dark:border-t-blue-400" />
              </div>
              <div className="animate-pulse space-y-3 motion-reduce:animate-none">
                {["w-full", "w-11/12", "w-10/12", "w-full", "w-9/12"].map((width, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50 px-5 py-4 dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <div className="h-6 w-6 shrink-0 rounded-lg bg-slate-200 dark:bg-slate-700" />
                    <div className={`h-4 ${width} rounded-full bg-slate-200 dark:bg-slate-700`} />
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Right Sticky Enrollment Skeleton */}
          <aside className="hidden animate-pulse rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm motion-reduce:animate-none dark:border-slate-800 dark:bg-slate-900 lg:col-span-4 lg:block">
            <div className="aspect-video rounded-2xl bg-slate-200 dark:bg-slate-800" />
            <div className="mt-5 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800/70" />
            <div className="mt-4 h-12 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="mt-5 space-y-3 border-t border-slate-100 pt-5 dark:border-slate-800">
              <div className="h-4 w-3/4 rounded-full bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-full rounded-full bg-slate-200/80 dark:bg-slate-800" />
              <div className="h-4 w-5/6 rounded-full bg-slate-200/80 dark:bg-slate-800" />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

export default function CourseDetailPage() {
  const { id, slug } = useParams();
  const courseRef = id || slug;
  const navigate = useNavigate();
  const { authUser } = useAuthContext();

  const [courseData, setCourseData] = useState(null);
  const [learningAccess, setLearningAccess] = useState({ canLearn: false, accessType: null });
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [activeSection, setActiveSection] = useState(null);
  const [relatedCourses, setRelatedCourses] = useState([]);
  const [videoOffering, setVideoOffering] = useState(null);
  const [ratingsData, setRatingsData] = useState({
    summary: { avgScore: 0, count: 0, distribution: {} },
    ratings: [],
  });

  const loadCourseDetails = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    setLearningAccess({ canLearn: false, accessType: null });
    try {
      const res = await fetchCourseDetail(courseRef);
      if (res.success && res.data) {
        let resolvedCourseData = res.data;

        try {
          const offeringRes = await fetchVideoCourseCatalog();
          const matchedOffering = (offeringRes?.data || []).find(
            (item) => String(item.id) === String(res.data.course.id),
          );
          setVideoOffering(matchedOffering || null);
          if (matchedOffering?.offeringId) {
            const overviewRes = await fetchVideoCourseOverview(matchedOffering.offeringId);
            if (overviewRes?.success && overviewRes.data) {
              const overview = overviewRes.data;
              const overviewSections = (overview.sections || []).map((section) => ({
                id: section.id,
                title: section.title,
                description: section.description || "",
              }));
              const overviewLessons = (overview.sections || []).flatMap((section) =>
                (section.lessons || []).map((lesson) => ({
                  id: lesson.id,
                  section_id: section.id,
                  title: lesson.title,
                  duration_seconds: Number(lesson.durationSeconds || 0),
                  is_public_preview: Boolean(lesson.isPreview),
                  is_preview: Boolean(lesson.isPreview),
                  start_time: lesson.startTime || null,
                  status: lesson.status,
                })),
              );
              resolvedCourseData = {
                ...res.data,
                course: {
                  ...res.data.course,
                  price: overview.course.price,
                  is_free: overview.course.isFree,
                  thumbnail_url: overview.course.thumbnailUrl || res.data.course.thumbnail_url,
                  instructor_name: overview.course.instructorName,
                  instructor_avatar_url: overview.course.instructorAvatarUrl,
                },
                sections: overviewSections,
                lessons: overviewLessons,
              };
              setVideoOffering((current) => ({
                ...(current || matchedOffering),
                previewUnitsCount: overview.previewUnitsCount,
                totalLessons: overview.totalUnits,
              }));
            }
            if (authUser) {
              try {
                const accessRes = await fetchVideoCourseAccess(matchedOffering.offeringId);
                if (accessRes?.success && accessRes.data) setLearningAccess(accessRes.data);
              } catch (accessErr) {
                console.error("Error checking video course access:", accessErr);
              }
            }
          }
        } catch (offeringErr) {
          console.error("Error loading video course offering:", offeringErr);
          setVideoOffering(null);
        }

        setCourseData(resolvedCourseData);
        if (resolvedCourseData.sections?.length > 0) {
          setActiveSection(resolvedCourseData.sections[0].id);
        }

        // Ratings are public; access is resolved by the profile-specific endpoint above.
        if (res.data.course?.id) {
          try {
            const ratingsRes = await fetchCourseRatings(res.data.course.id);
            if (ratingsRes.success && ratingsRes.data) setRatingsData(ratingsRes.data);
          } catch (ratingsErr) {
            console.error("Error loading course ratings:", ratingsErr);
          }
        }

        // Fetch related courses in same category
        try {
          const catalogRes = await fetchCoursesCatalog();
          if (catalogRes.success && catalogRes.data) {
            const filtered = catalogRes.data.filter(
              (c) =>
                String(c.id) !== String(res.data.course.id) &&
                c.category === res.data.course.category,
            );
            if (filtered.length === 0) {
              const anyOther = catalogRes.data.filter(
                (c) => String(c.id) !== String(res.data.course.id),
              );
              setRelatedCourses(anyOther.slice(0, 3));
            } else {
              setRelatedCourses(filtered.slice(0, 3));
            }
          }
        } catch (catErr) {
          console.error("Error loading related courses:", catErr);
        }
      } else {
        setErrorMessage(res.message || "Không tìm thấy khóa học yêu cầu.");
      }
    } catch (err) {
      console.error("Error loading course details:", err);
      setErrorMessage(err.message || "Lỗi kết nối máy chủ. Vui lòng thử lại!");
    } finally {
      setLoading(false);
    }
  }, [courseRef, authUser]);

  useEffect(() => {
    loadCourseDetails();
  }, [loadCourseDetails]);

  const handleOpenVideoCourse = ({ previewOnly = false, unitId = null } = {}) => {
    if (!videoOffering?.offeringId) {
      toast.error("Khóa học chưa có bài giảng video để mở.");
      return;
    }
    const previewCount = Number(videoOffering.previewUnitsCount || 0);
    if (previewOnly && !unitId && previewCount === 0) {
      toast("Khóa học chưa mở bài học thử. Bạn có thể nhắn Zalo để được tư vấn.");
      return;
    }
    const baseUrl = `/video-courses/${encodeURIComponent(videoOffering.offeringId)}`;
    if (unitId) {
      navigate(`${baseUrl}/units/${encodeURIComponent(unitId)}`);
      return;
    }
    navigate(baseUrl);
  };

  if (loading) {
    return <CourseDetailLoading />;
  }

  if (errorMessage || !courseData || !courseData.course) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-white">
        <div className="w-full max-w-md">
          <ErrorState
            title="Khóa Học Không Tồn Tại"
            message={
              errorMessage ||
              "Khóa học bạn đang tìm kiếm có thể đã bị thay đổi địa chỉ hoặc tạm ẩn khỏi hệ thống."
            }
            onRetry={loadCourseDetails}
            secondaryAction={
              <Link
                to="/courses"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Khám Phá Khóa Học</span>
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const { course, sections = [], lessons = [] } = courseData;

  // Calculate total course duration
  const totalSeconds = lessons.reduce((acc, l) => acc + (l.duration_seconds || 0), 0);
  const totalHours = Math.floor(totalSeconds / 3600);
  const totalMins = Math.floor((totalSeconds % 3600) / 60);
  const formattedDuration =
    totalSeconds > 0
      ? totalHours > 0
        ? `${totalHours} giờ ${totalMins} phút`
        : `${totalMins} phút`
      : "Cập nhật theo từng buổi";

  // Learning outcomes
  const outcomes = [
    "Học theo đúng lộ trình chương và buổi đã được giảng viên xây dựng",
    "Xem lại nội dung Record thuận tiện theo tiến độ cá nhân",
    "Ôn tập có hệ thống với tài liệu, bài luyện và nội dung đi kèm từng buổi",
    "Theo dõi đầy đủ tiến độ học tập ngay trong không gian khóa học",
  ];

  const prerequisites =
    course.level === "beginner"
      ? [
          "Không yêu cầu kiến thức nền tảng hay chứng chỉ tiếng Trung trước đó.",
          "Chuẩn bị máy tính hoặc điện thoại có kết nối Internet để tham gia học.",
          "Tinh thần quyết tâm, tự giác và kiên trì rèn luyện hàng ngày.",
        ]
      : [
          `Đã hoàn thành cấp độ ${
            course.category === "CSCA" ? "tiếng Trung cơ bản" : "dưới"
          } hoặc có trình độ tương đương.`,
          "Có khả năng tự học tốt và hoàn thành đầy đủ bài tập được giao.",
          "Sử dụng tai nghe và mic hoạt động ổn định cho các bài học nói/HSKK.",
        ];

  const levelDisplay =
    {
      beginner: "Sơ Cấp",
      intermediate: "Trung Cấp",
      advanced: "Cao Cấp",
    }[course.level] ||
    course.level ||
    "Cơ Bản";

  const previewUnitCount = Math.max(
    Number(videoOffering?.previewUnitsCount || 0),
    lessons.filter((lesson) => lesson.is_public_preview || lesson.is_preview).length,
  );
  const canOpenFullCourse = Boolean(learningAccess.canLearn);
  const instructorName = course.instructor_name || "Đội ngũ Moly Course";
  const instructorInitials =
    instructorName
      .split(/\s+/)
      .filter(Boolean)
      .slice(-2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "MC";

  const avgRatingScore = Number(ratingsData.summary.avgScore || course.ratings_avg || 0);
  const totalRatingCount = Number(ratingsData.summary.count || course.ratings_count || 0);

  // Reusable Enrollment Card (rendered as JSX variable to prevent remounting on state updates)
  const enrollmentCard = (
    <div className="space-y-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-md dark:border-slate-800 dark:bg-slate-900">
      {/* Thumbnail / Video Preview */}
      <div className="group relative aspect-video overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 dark:border-slate-800">
        <img
          src={getClassCoverImage(course, course.slug || course.id)}
          alt={course.title}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/40">
          <button
            type="button"
            onClick={() => handleOpenVideoCourse({ previewOnly: !canOpenFullCourse })}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-700 text-white shadow-lg transition duration-300 hover:bg-blue-600 group-hover:scale-110"
            title={canOpenFullCourse ? "Vào học" : "Mở bài học thử"}
            aria-label={canOpenFullCourse ? "Vào học" : "Mở bài học thử"}
          >
            <Play className="ml-0.5 h-6 w-6 fill-white" />
          </button>
        </div>
        <span className="absolute bottom-3 right-3 rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
          {canOpenFullCourse
            ? "Vào học ngay"
            : previewUnitCount > 0
              ? `${previewUnitCount} bài học thử`
              : "Xem nội dung"}
        </span>
      </div>

      {/* Pricing Section */}
      {!canOpenFullCourse && (
        <div className="space-y-1 rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-3.5 dark:border-blue-500/20 dark:bg-blue-500/10">
          <span className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Học phí khóa Record
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-blue-800 dark:text-blue-300">
              {course.is_free
                ? "Miễn Phí"
                : Number(course.price) > 0
                  ? `${Number(course.price).toLocaleString("vi-VN")} đ`
                  : "Đang cập nhật"}
            </span>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="space-y-3">
        {canOpenFullCourse ? (
          <button
            type="button"
            onClick={() => handleOpenVideoCourse()}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 active:scale-[0.99] dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <span>Vào Học Ngay</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleOpenVideoCourse({ previewOnly: true })}
            disabled={previewUnitCount === 0}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none dark:bg-blue-600 dark:hover:bg-blue-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
          >
            <PlayCircle className="h-4 w-4" />
            <span>{previewUnitCount > 0 ? "Học Thử Miễn Phí" : "Chưa Mở Bài Học Thử"}</span>
          </button>
        )}

        {!canOpenFullCourse && (
          <a
            href="https://zalo.me/0812352005"
            target="_blank"
            rel="noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-blue-200 bg-white py-3 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 dark:border-blue-500/30 dark:bg-slate-950/40 dark:text-blue-300 dark:hover:bg-blue-500/15"
          >
            <MessageCircle className="h-4 w-4" />
            <span>Liên Hệ Mua Qua Zalo</span>
          </a>
        )}

        {authUser?.hasActiveLiveEnrollment === true && (
          <Link
            to="/lms/my-learning"
            className="flex w-full items-center justify-center gap-1.5 pt-1 text-xs font-semibold text-slate-500 transition hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"
          >
            <span>Khóa học của tôi</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      {/* Course Inclusions Checklist */}
      <div className="space-y-3.5 border-t border-slate-100 pt-5 dark:border-slate-800">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Khóa học này bao gồm
        </h4>
        <div className="grid grid-cols-1 gap-3 text-xs text-slate-700 dark:text-slate-300 md:text-sm">
          <div className="flex items-center gap-3">
            <PlayCircle className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
            <span>{lessons.length} bài giảng video chất lượng cao</span>
          </div>
          <div className="flex items-center gap-3">
            <BookOpen className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
            <span>{sections.length} chương nội dung bài bản chuẩn khung</span>
          </div>
          <div className="flex items-center gap-3">
            <Clock className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
            <span>Tổng thời lượng: {formattedDuration}</span>
          </div>
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
            <span>Học thuận tiện trên máy tính và điện thoại</span>
          </div>
          <div className="flex items-center gap-3">
            <Award className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
            <span>Cấp chứng nhận hoàn thành khóa học</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-6">
        {/* Top Clean Breadcrumb */}
        <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <Link
            to="/courses"
            className="inline-flex items-center gap-1.5 transition hover:text-blue-700 dark:hover:text-blue-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Khóa học</span>
          </Link>
          {course.category && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {course.category}
              </span>
            </>
          )}
        </nav>

        {/* Rock-solid 2-column Responsive Grid */}
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left Main Content Column (lg:col-span-8) */}
          <div className="space-y-8 lg:col-span-8">
            {/* Hero Banner Card - Academic Navy */}
            <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0f294a] via-[#163a6b] to-[#1e40af] p-6 text-white shadow-md dark:from-slate-900 dark:via-[#0f2240] dark:to-blue-950 md:p-8">
              <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-blue-400/15 blur-3xl" />

              <div className="relative z-10 space-y-5">
                <div className="flex flex-wrap items-center gap-2.5">
                  {course.category && (
                    <span className="rounded-full border border-white/20 bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
                      {course.category}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-blue-100">
                    <GraduationCap className="h-3.5 w-3.5" />
                    <span>Trình độ: {levelDisplay}</span>
                  </span>
                </div>

                <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-white md:text-4xl">
                  {course.title}
                </h1>

                {course.description && (
                  <p className="text-sm leading-relaxed text-blue-100/90 md:text-base">
                    {course.description}
                  </p>
                )}

                {/* Instructor & Stats Row */}
                <div className="flex flex-wrap items-center gap-4 border-t border-white/15 pt-5 text-sm">
                  {/* Teacher Info */}
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white/30 bg-blue-800 text-sm font-bold text-white">
                      {course.instructor_avatar_url ? (
                        <img
                          src={course.instructor_avatar_url}
                          alt={instructorName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span>{instructorInitials}</span>
                      )}
                    </div>
                    <div>
                      <div className="text-xs text-blue-200/80">Giảng viên hướng dẫn</div>
                      <div className="flex items-center gap-1.5 font-bold text-white">
                        <span>{instructorName}</span>
                        <CheckCircle2
                          className="h-4 w-4 text-emerald-400"
                          aria-label="Giảng viên đã xác minh"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Rating Pill */}
                  <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 backdrop-blur-sm">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                    {totalRatingCount > 0 ? (
                      <>
                        <span className="font-bold text-white">{avgRatingScore.toFixed(1)}</span>
                        <span className="text-xs text-blue-100/80">
                          ({totalRatingCount} đánh giá)
                        </span>
                      </>
                    ) : (
                      <span className="text-xs font-medium text-blue-100/90">Chưa có đánh giá</span>
                    )}
                  </div>

                  {/* Enrolled Count Pill */}
                  {Number(course.enrolled_count || 0) > 0 && (
                    <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs backdrop-blur-sm">
                      <Users className="h-4 w-4 text-blue-200" />
                      <span className="font-bold text-white">
                        {Number(course.enrolled_count || 0).toLocaleString("vi-VN")}
                      </span>
                      <span className="text-blue-100/80">học viên</span>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Mobile Enrollment Card */}
            <div className="block lg:hidden">{enrollmentCard}</div>

            {/* Curriculum Accordion Section */}
            <section className="space-y-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-8">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-400">
                    <Layers className="h-5 w-5" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    Nội Dung Khóa Học
                  </h2>
                </div>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Tổng: <strong className="text-slate-900 dark:text-white">{sections.length}</strong>{" "}
                  chương ·{" "}
                  <strong className="text-slate-900 dark:text-white">{lessons.length}</strong> bài
                  giảng
                </span>
              </div>

              {sections.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  Khóa học đang được ban chuyên môn hoàn thiện các chương bài giảng.
                </div>
              ) : (
                <div className="space-y-3">
                  {sections.map((section, idx) => {
                    const sectionLessons = lessons.filter(
                      (l) => String(l.section_id) === String(section.id),
                    );
                    const isOpen = activeSection === section.id;
                    const sectionSeconds = sectionLessons.reduce(
                      (sum, l) => sum + (l.duration_seconds || 0),
                      0,
                    );
                    const sectionMins = Math.floor(sectionSeconds / 60);

                    return (
                      <div
                        key={section.id}
                        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                      >
                        <button
                          type="button"
                          onClick={() => setActiveSection(isOpen ? null : section.id)}
                          aria-expanded={isOpen}
                          className="flex w-full items-center justify-between px-5 py-4 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                        >
                          <div className="flex items-center gap-3 pr-4">
                            <span className="shrink-0 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                              Chương {idx + 1}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {section.title}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              {sectionLessons.length} bài
                              {sectionMins > 0 ? ` (${sectionMins}p)` : ""}
                            </span>
                            <ChevronDown
                              className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
                                isOpen ? "rotate-180 text-blue-600 dark:text-blue-400" : ""
                              }`}
                            />
                          </div>
                        </button>

                        {isOpen && (
                          <div className="divide-y divide-slate-100 border-t border-slate-100 px-5 pb-3 pt-1 dark:divide-slate-800/60 dark:border-slate-800/60">
                            {sectionLessons.length === 0 ? (
                              <p className="py-3 text-xs text-slate-500 dark:text-slate-400">
                                Bài học đang được cập nhật...
                              </p>
                            ) : (
                              sectionLessons.map((lesson) => {
                                const canPlayLesson = canOpenFullCourse || lesson.is_preview;
                                return (
                                  <div
                                    key={lesson.id}
                                    className="flex items-center justify-between gap-3 py-3 text-sm"
                                  >
                                    <div className="flex min-w-0 items-center gap-3">
                                      {canPlayLesson ? (
                                        <PlayCircle className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                                      ) : (
                                        <Lock className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                                      )}

                                      {canOpenFullCourse ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenVideoCourse({ unitId: lesson.id })
                                          }
                                          className="truncate text-left font-medium text-slate-700 transition hover:text-blue-700 dark:text-slate-200 dark:hover:text-blue-400"
                                        >
                                          {lesson.title}
                                        </button>
                                      ) : (
                                        <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                                          {lesson.title}
                                        </span>
                                      )}

                                      {lesson.is_preview && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenVideoCourse({
                                              previewOnly: true,
                                              unitId: lesson.id,
                                            })
                                          }
                                          className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400 dark:hover:bg-emerald-500/25"
                                        >
                                          Học thử
                                        </button>
                                      )}
                                    </div>
                                    <span className="shrink-0 pl-2 font-mono text-xs text-slate-400 dark:text-slate-500">
                                      {lesson.duration_seconds > 0
                                        ? `${Math.max(1, Math.floor(lesson.duration_seconds / 60))} phút`
                                        : lesson.start_time
                                          ? new Date(lesson.start_time).toLocaleDateString("vi-VN")
                                          : ""}
                                    </span>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* What you will learn Section */}
            <section className="space-y-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-8">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-400">
                  <Target className="h-5 w-5" />
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Bạn Sẽ Đạt Được Gì Sau Khóa Học?
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {outcomes.map((outcome, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {outcome}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Prerequisites Section */}
            <section className="space-y-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-8">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <ClipboardList className="h-5 w-5" />
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Yêu Cầu Đầu Vào
                </h2>
              </div>
              <ul className="list-disc space-y-2.5 pl-6 text-sm text-slate-700 dark:text-slate-300">
                {prerequisites.map((reqText, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {reqText}
                  </li>
                ))}
              </ul>
            </section>

            {/* Instructor Bio Section */}
            <section className="space-y-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:p-8">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-400">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Giảng Viên Hướng Dẫn
                </h2>
              </div>
              <div className="flex flex-col items-start gap-6 sm:flex-row">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-blue-200 bg-blue-700 text-2xl font-bold text-white dark:border-blue-500/40">
                  {course.instructor_avatar_url ? (
                    <img
                      src={course.instructor_avatar_url}
                      alt={instructorName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span>{instructorInitials}</span>
                  )}
                </div>
                <div className="space-y-2">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {instructorName}
                  </h3>
                  <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                    Giảng viên phụ trách khóa học
                  </p>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Thông tin chuyên môn và nội dung giảng dạy được cập nhật theo hồ sơ giảng viên
                    phụ trách khóa học.
                  </p>
                </div>
              </div>
            </section>

            {/* Reviews Section */}
            <section className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-200/80 bg-amber-50 text-amber-600 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-400">
                  <Star className="h-5 w-5 fill-amber-400 text-amber-500" />
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Đánh Giá Từ Học Viên
                </h2>
              </div>

              {/* Rating Breakdown */}
              <div className="grid grid-cols-1 items-center gap-6 rounded-3xl border border-slate-200/80 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 md:grid-cols-3 md:text-left">
                <div className="space-y-1.5">
                  <div className="text-5xl font-extrabold text-slate-900 dark:text-white">
                    {avgRatingScore.toFixed(1)}
                  </div>
                  <div className="flex items-center justify-center gap-1 md:justify-start">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`h-4 w-4 ${
                          i < Math.round(avgRatingScore || 5)
                            ? "fill-amber-400 text-amber-400"
                            : "text-slate-300 dark:text-slate-600"
                        }`}
                      />
                    ))}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {totalRatingCount} đánh giá xếp hạng
                  </div>
                </div>

                <div className="space-y-2.5 text-xs text-slate-500 dark:text-slate-400 md:col-span-2">
                  {[5, 4, 3].map((starLevel) => {
                    const ratio =
                      ((ratingsData.summary.distribution?.[starLevel] || 0) /
                        Math.max(ratingsData.summary.count || 0, 1)) *
                      100;
                    return (
                      <div key={starLevel} className="flex items-center gap-3">
                        <span className="w-10 font-medium">{starLevel} sao</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-amber-400"
                            style={{ width: `${ratio}%` }}
                          />
                        </div>
                        <span className="w-9 text-right font-medium">{Math.round(ratio)}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Testimonials List */}
              <div className="space-y-4">
                {ratingsData.ratings.length === 0 ? (
                  <p className="rounded-2xl border border-slate-200/80 bg-white p-6 text-center text-sm text-slate-500 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                    Khóa học chưa có đánh giá nào.
                  </p>
                ) : (
                  ratingsData.ratings.map((rev) => (
                    <div
                      key={rev.id}
                      className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 overflow-hidden rounded-full border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
                            <img
                              src={getAvatarUrl({
                                avatarUrl: rev.avatar_url,
                                username: rev.username,
                              })}
                              onError={handleAvatarError}
                              alt={rev.username || "Học viên"}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div>
                            <h5 className="text-sm font-bold text-slate-900 dark:text-white">
                              {rev.username || "Học viên CSCA"}
                            </h5>
                            <div className="mt-0.5 flex items-center gap-0.5">
                              {Array.from({ length: Number(rev.score) || 0 }).map((_, i) => (
                                <Star
                                  key={i}
                                  className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs text-slate-400 dark:text-slate-500">
                          {rev.created_at
                            ? new Date(rev.created_at).toLocaleDateString("vi-VN")
                            : ""}
                        </span>
                      </div>
                      <p className="pl-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                        {rev.review || "Học viên chưa để lại nhận xét."}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Related Courses Section */}
            {relatedCourses.length > 0 && (
              <section className="space-y-5">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Khóa Học Cùng Nhóm Đề Xuất
                </h2>
                <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                  {relatedCourses.map((relCourse) => (
                    <div
                      key={relCourse.id}
                      onClick={() => navigate(`/detail-course/${relCourse.id}`)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          navigate(`/detail-course/${relCourse.id}`);
                        }
                      }}
                      className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/40"
                    >
                      <div className="relative h-36 overflow-hidden bg-slate-100 dark:bg-slate-800">
                        <img
                          src={getClassCoverImage(relCourse, relCourse.slug || relCourse.id)}
                          alt={relCourse.title}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      </div>
                      <div className="flex flex-1 flex-col justify-between space-y-3 p-4">
                        <div>
                          <span className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                            {relCourse.category}
                          </span>
                          <h3 className="mt-2 line-clamp-2 text-sm font-bold text-slate-900 transition group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-400">
                            {relCourse.title}
                          </h3>
                        </div>
                        <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                          <span className="capitalize text-slate-500 dark:text-slate-400">
                            Cấp độ: {relCourse.level}
                          </span>
                          <span className="font-bold text-blue-700 dark:text-blue-400">
                            {relCourse.is_free
                              ? "Miễn Phí"
                              : Number(relCourse.price) > 0
                                ? `${Number(relCourse.price).toLocaleString("vi-VN")} đ`
                                : "Liên hệ"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right Sticky Enrollment Column (lg:col-span-4) */}
          <aside className="hidden lg:sticky lg:top-20 lg:col-span-4 lg:block">
            {enrollmentCard}
          </aside>
        </div>
      </div>
    </div>
  );
}
