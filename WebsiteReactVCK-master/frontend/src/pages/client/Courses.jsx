// --- START OF FILE Courses.jsx ---
import { useEffect, useState, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  GraduationCap,
  BookOpen,
  Trophy,
  Play,
  Video,
  ArrowRight,
  ShieldCheck,
  Lock,
  Search,
  X,
  Clock,
  Star,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import useGetCourse from '../../hooks/useGetCourse';
import useGetProgress from '../../hooks/useGetProgress';
import { useTranslation } from 'react-i18next';
import { useAuthContext } from '../../context/AuthContext';
import CourseRatingForm from '../../components/course/CourseRatingForm';
import CourseSeoGuide from '../../components/course/CourseSeoGuide.jsx';
import Meta from '../../components/Meta.jsx';
import Loading from '../../components/Loading';
import { useLoadingHold } from '../../context/LoadingContext.jsx';
import { getClassCoverImage } from '../../utils/classWallpapers';
import { fetchVideoCourseCatalog } from '../../features/api/lmsClient';

const CATEGORIES = [
  { id: 'ALL', label: 'Tất cả', icon: Layers },
  { id: 'CSCA', label: 'CSCA · Dự bị & Đầu vào', icon: GraduationCap },
  { id: 'CHINESE', label: 'Tiếng Trung · HSK & HSKK', icon: Trophy },
];

const COURSES_STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      "itemListElement": [
        {
          "@type": "ListItem",
          "position": 1,
          "name": "Trang chủ",
          "item": "https://www.molycourse.online/"
        },
        {
          "@type": "ListItem",
          "position": 2,
          "name": "Khóa học",
          "item": "https://www.molycourse.online/courses"
        }
      ]
    },
    {
      "@type": "ItemList",
      "name": "Danh sách khóa học Moly Course",
      "description": "Lộ trình ôn thi CSCA, chứng chỉ tiếng Trung HSK, HSKK chuẩn hóa",
      "itemListElement": [
        {
          "@type": "Course",
          "position": 1,
          "name": "Luyện Thi CSCA Dự Bị & Chuẩn Đầu Vào",
          "description": "Chuyên đề ôn luyện thi CSCA (Toán học & Khoa học), hệ thống ngân hàng đề thi thử bám sát đề thi thực tế.",
          "provider": {
            "@type": "Organization",
            "name": "Moly Course",
            "sameAs": "https://www.molycourse.online"
          }
        },
        {
          "@type": "Course",
          "position": 2,
          "name": "Tiếng Trung HSK 1–2 · Xây Nền Tảng",
          "description": "Phát âm Pinyin, chữ Hán và giao tiếp cơ bản dành cho người mới bắt đầu từ số 0.",
          "provider": {
            "@type": "Organization",
            "name": "Moly Course",
            "sameAs": "https://www.molycourse.online"
          }
        },
        {
          "@type": "Course",
          "position": 3,
          "name": "Tiếng Trung HSK 3–4 · Trung Cấp",
          "description": "Mở rộng từ vựng, ngữ pháp ứng dụng và phản xạ hội thoại theo tình huống thực tế.",
          "provider": {
            "@type": "Organization",
            "name": "Moly Course",
            "sameAs": "https://www.molycourse.online"
          }
        },
        {
          "@type": "Course",
          "position": 4,
          "name": "Luyện Thi Khẩu Ngữ HSKK Sơ - Trung - Cao Cấp",
          "description": "Khóa học luyện thi HSKK phát âm chuẩn, ngữ điệu tự nhiên và kỹ năng trả lời lưu loát.",
          "provider": {
            "@type": "Organization",
            "name": "Moly Course",
            "sameAs": "https://www.molycourse.online"
          }
        }
      ]
    }
  ]
};

const Courses = () => {
  const { t } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const { courses, loading, error: coursesError } = useGetCourse();
  const { progress } = useGetProgress();
  const { authUser } = useAuthContext();

  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [ratingFormVisible, setRatingFormVisible] = useState(false);
  const [selectedCourseForRating, setSelectedCourseForRating] = useState(null);
  const [courseRatings, setCourseRatings] = useState({});
  const [videoOfferings, setVideoOfferings] = useState([]);
  const [videoCatalogError, setVideoCatalogError] = useState('');
  const [videoCatalogLoading, setVideoCatalogLoading] = useState(true);

  // Merge initial catalog loading into the single global Lottie overlay so
  // entering /courses never flashes a second loader right after route load.
  useLoadingHold(loading || videoCatalogLoading, 'Đang tải danh sách khóa học...');

  useEffect(() => {
    let cancelled = false;
    fetchVideoCourseCatalog()
      .then((response) => {
        if (cancelled) return;
        setVideoOfferings(Array.isArray(response?.data) ? response.data : []);
        setVideoCatalogError('');
      })
      .catch((catalogError) => {
        if (cancelled) return;
        setVideoOfferings([]);
        setVideoCatalogError(catalogError?.message || 'Không thể tải danh sách khóa video');
      })
      .finally(() => {
        if (!cancelled) setVideoCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const videoOfferingByCourseId = useMemo(() => {
    const map = new Map();
    videoOfferings.forEach((offering) => {
      const courseId = String(offering?.id || '');
      if (courseId && !map.has(courseId)) map.set(courseId, offering);
    });
    return map;
  }, [videoOfferings]);

  const filterProgress = authUser ? progress?.filter((item) => {
    return item.userId === authUser?._id;
  }) : [];

  const closeRatingForm = () => {
    setRatingFormVisible(false);
    setSelectedCourseForRating(null);
  };

  const fetchCourseRating = useCallback(async (courseId) => {
    try {
      const response = await fetch(`/api/rating/course/${courseId}`);
      if (!response.ok) return;
      const data = await response.json();
      setCourseRatings(prevRatings => ({
        ...prevRatings,
        [courseId]: {
          averageRating: data.averageRating,
          totalRatings: data.totalRatings,
        },
      }));
    } catch (error) {
      console.error('Lỗi fetch đánh giá khóa học:', error);
    }
  }, []);

  useEffect(() => {
    if (courses && courses.length > 0) {
      courses.filter((course) => !course.isDemo).forEach(course => {
        fetchCourseRating(course._id || course.id);
      });
    }
  }, [courses, fetchCourseRating]);

  const handleRatingSubmit = useCallback(async () => {
    closeRatingForm();
    toast.success(t('ratingSubmitted'));
    if (selectedCourseForRating) {
      fetchCourseRating(selectedCourseForRating._id || selectedCourseForRating.id);
    }
  }, [fetchCourseRating, selectedCourseForRating, t]);

  const visibleVideoCourses = useMemo(() => (
    (courses || []).filter((course) => videoOfferingByCourseId.has(String(course._id || course.id)))
  ), [courses, videoOfferingByCourseId]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredVideoCourses = useMemo(() => {
    if (!normalizedQuery) return visibleVideoCourses;
    return visibleVideoCourses.filter((course) => {
      const courseId = String(course._id || course.id);
      const offering = videoOfferingByCourseId.get(courseId);
      const searchable = [
        course.nameCourse,
        course.title,
        course.name,
        course.description,
        course.authorName,
        offering?.instructorName,
        course.category,
        course.level,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return searchable.includes(normalizedQuery);
    });
  }, [visibleVideoCourses, normalizedQuery, videoOfferingByCourseId]);

  // Trang catalog chỉ hiển thị sản phẩm Record đã có profile video hoạt động.
  const { cscaCourses, chineseCourses, otherCourses } = useMemo(() => {
    const csca = [];
    const chinese = [];
    const other = [];

    filteredVideoCourses.forEach((c) => {
      const cat = (c.category || '').toUpperCase();
      const name = (c.nameCourse || c.title || c.name || '').toUpperCase();

      if (cat.includes('CSCA') || name.includes('CSCA')) {
        csca.push(c);
      } else if (
        cat.includes('HSK') ||
        cat.includes('TIẾNG TRUNG') ||
        name.includes('HSK') ||
        name.includes('TIẾNG TRUNG') ||
        name.includes('HÁN NGỮ')
      ) {
        chinese.push(c);
      } else {
        other.push(c);
      }
    });

    return { cscaCourses: csca, chineseCourses: chinese, otherCourses: other };
  }, [filteredVideoCourses]);

  // Đếm tổng số khóa theo danh mục gốc (trên toàn bộ visibleVideoCourses) khi không tìm kiếm,
  // hoặc phản ánh chính xác số khóa khớp tìm kiếm.
  const tabCounts = useMemo(() => {
    let cscaTotal = 0;
    let chineseTotal = 0;

    filteredVideoCourses.forEach((c) => {
      const cat = (c.category || '').toUpperCase();
      const name = (c.nameCourse || c.title || c.name || '').toUpperCase();
      if (cat.includes('CSCA') || name.includes('CSCA')) {
        cscaTotal += 1;
      } else if (
        cat.includes('HSK') ||
        cat.includes('TIẾNG TRUNG') ||
        name.includes('HSK') ||
        name.includes('TIẾNG TRUNG') ||
        name.includes('HÁN NGỮ')
      ) {
        chineseTotal += 1;
      }
    });

    return {
      ALL: normalizedQuery ? filteredVideoCourses.length : visibleVideoCourses.length,
      CSCA: cscaTotal,
      CHINESE: chineseTotal,
    };
  }, [filteredVideoCourses, normalizedQuery, visibleVideoCourses.length]);

  const hasAnyVisibleSectionCourses =
    (selectedCategory === 'ALL' && filteredVideoCourses.length > 0) ||
    (selectedCategory === 'CSCA' && cscaCourses.length > 0) ||
    (selectedCategory === 'CHINESE' && chineseCourses.length > 0);

  // Chỉ những khóa có profile video thực từ API mới được mở workspace video.
  const renderCourseCard = (course) => {
    const courseId = course._id || course.id;
    const courseRatingData = courseRatings[courseId] || {};
    const averageRating = courseRatingData.averageRating || 0;
    const totalRatings = courseRatingData.totalRatings || 0;
    const name = course.nameCourse || course.title || course.name;
    const catUpper = (course.category || '').toUpperCase();
    const nameUpper = (name || '').toUpperCase();
    const isCsca = catUpper.includes('CSCA') || nameUpper.includes('CSCA');
    const isChinese =
      !isCsca &&
      (catUpper.includes('HSK') ||
        catUpper.includes('TIẾNG TRUNG') ||
        nameUpper.includes('HSK') ||
        nameUpper.includes('TIẾNG TRUNG') ||
        nameUpper.includes('HÁN NGỮ'));
    const videoOffering = videoOfferingByCourseId.get(String(courseId));
    const isVideoCourse = Boolean(videoOffering);
    const targetUrl = `/detail-course/${courseId}`;
    const userProgress = filterProgress?.find((item) => String(item.courseId) === String(courseId));
    const progressPercent = Math.min(100, Math.max(0, Math.round(userProgress?.progressPercentage || 0)));
    const isCompleted = progressPercent >= 100;
    const lessonsTotal = course.lessonsCount || videoOffering?.totalLessons;

    return (
      <div
        key={courseId}
        className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-blue-300 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/40"
      >
        <Link to={targetUrl} className="block flex-1 text-left focus:outline-none">
          <div className="relative aspect-video overflow-hidden bg-slate-900">
            <img
              src={
                course.imageCourse ||
                course.thumbnail_url ||
                videoOffering?.thumbnailUrl ||
                getClassCoverImage(course, course.slug || course.id)
              }
              alt={name}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />

            {/* Top Badges: tối đa 1 badge danh mục bên trái + trạng thái tiến độ bên phải khi đã học */}
            <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2">
              <span
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold tracking-wide shadow-sm backdrop-blur-md ${
                  isCsca
                    ? 'bg-blue-700/90 text-white'
                    : isChinese
                      ? 'bg-slate-900/85 text-white'
                      : 'bg-slate-800/85 text-white'
                }`}
              >
                {isCsca ? 'CSCA' : isChinese ? 'Tiếng Trung' : 'Khóa học'}
              </span>

              {authUser && isVideoCourse && progressPercent > 0 && (
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold shadow-sm backdrop-blur-md ${
                    isCompleted
                      ? 'bg-emerald-600/95 text-white'
                      : 'bg-slate-900/85 text-white'
                  }`}
                >
                  {isCompleted ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Hoàn thành</span>
                    </>
                  ) : (
                    <span>Đang học · {progressPercent}%</span>
                  )}
                </span>
              )}
            </div>

            {/* Subtle Hover Play Pill */}
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/40 opacity-0 backdrop-blur-[1px] transition-opacity duration-200 group-hover:opacity-100">
              <span className="inline-flex items-center gap-2 rounded-full bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-lg transition-transform duration-200 group-hover:scale-105">
                <Play className="h-3.5 w-3.5 fill-white" />
                {authUser && progressPercent > 0 ? 'Tiếp tục học' : 'Xem chi tiết'}
              </span>
            </div>
          </div>

          <div className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {course.authorName || videoOffering?.instructorName || 'Moly Course'}
              </p>
              {isVideoCourse && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <ShieldCheck className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                  <span>{videoOffering?.deviceLimit || 2} thiết bị</span>
                </span>
              )}
            </div>

            <h2 className="line-clamp-2 text-base font-bold leading-snug text-slate-900 transition-colors group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-400 sm:text-[17px]">
              {name}
            </h2>

            {course.description && (
              <p className="line-clamp-2 min-h-[36px] text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {course.description}
              </p>
            )}

            {(Boolean(lessonsTotal) || Boolean(course.duration) || Boolean(course.level)) && (
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] font-medium">
                {Boolean(lessonsTotal) && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <BookOpen className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                    <span>{lessonsTotal} bài học</span>
                  </span>
                )}
                {Boolean(course.duration) && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <Clock className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                    <span>{course.duration}</span>
                  </span>
                )}
                {Boolean(course.level) && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <GraduationCap className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                    <span>{course.level}</span>
                  </span>
                )}
              </div>
            )}

            {authUser && isVideoCourse && (
              <div className="space-y-1.5 pt-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span>Tiến độ học</span>
                  <span
                    className={`font-bold ${
                      isCompleted
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-blue-700 dark:text-blue-400'
                    }`}
                  >
                    {progressPercent}%
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isCompleted ? 'bg-emerald-500' : 'bg-blue-600 dark:bg-blue-500'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </Link>

        {/* Card Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            onClick={() => {
              if (isVideoCourse) {
                setSelectedCourseForRating(course);
                setRatingFormVisible(true);
              } else {
                toast('Đánh giá sẽ mở khi khóa học chính thức phát hành.');
              }
            }}
          >
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
            <span>{averageRating > 0 ? averageRating.toFixed(1) : '5.0'}</span>
            <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
              ({totalRatings})
            </span>
          </button>

          <Link
            to={targetUrl}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 active:scale-[0.98] dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            {authUser && progressPercent > 0 ? (
              <>
                <Play className="h-3.5 w-3.5 fill-white" />
                <span>Xem chi tiết</span>
              </>
            ) : (
              <>
                <span>Xem chi tiết</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </Link>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <Meta
        title={t('coursesMetaTitle')}
        description={t('coursesMetaDescription')}
        keywords={t('coursesMetaKeywords')}
        url="https://www.molycourse.online/courses"
        structuredData={COURSES_STRUCTURED_DATA}
      />

      {loading || videoCatalogLoading ? (
        <Loading
          loading={true}
          text="Đang tải danh sách khóa học..."
          fullScreen={false}
          className="min-h-[60vh] py-16"
        />
      ) : (
        <div className="container mx-auto max-w-7xl space-y-5 px-4 pb-20 pt-4 sm:pt-5">
          {/* Compact Animated Header Banner - Academic Navy */}
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="relative overflow-hidden rounded-2xl border border-blue-400/20 bg-gradient-to-br from-[#0d2240] via-[#143563] to-[#1d4ed8] px-5 py-5 text-white shadow-[0_12px_32px_rgba(15,41,74,0.18)] dark:border-slate-800 dark:from-slate-900 dark:via-[#0f2240] dark:to-blue-950 sm:rounded-3xl sm:px-7 sm:py-6"
          >
            {/* Subtle top glass specular edge */}
            <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-sky-300/45 to-transparent" />

            {/* Soft slow-drifting ambient glow orbs */}
            <motion.div
              aria-hidden="true"
              animate={
                prefersReducedMotion
                  ? undefined
                  : { x: [0, 18, 0], y: [0, -10, 0], opacity: [0.22, 0.36, 0.22] }
              }
              transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
              className="pointer-events-none absolute -right-12 -top-14 h-48 w-48 rounded-full bg-sky-400/25 blur-3xl"
            />
            <motion.div
              aria-hidden="true"
              animate={
                prefersReducedMotion
                  ? undefined
                  : { x: [0, -14, 0], y: [0, 8, 0], opacity: [0.14, 0.26, 0.14] }
              }
              transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
              className="pointer-events-none absolute -bottom-16 left-1/3 h-40 w-56 rounded-full bg-indigo-400/20 blur-3xl"
            />

            <div className="relative z-10 flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0 max-w-2xl">
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.05 }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-sky-100 backdrop-blur-md"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-300 animate-pulse" />
                  <Video className="h-3 w-3" />
                  <span>Khóa học Video</span>
                </motion.div>

                <motion.h1
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.1 }}
                  className="mt-2 text-xl font-black tracking-tight text-white sm:text-2xl md:text-[26px] leading-tight"
                >
                  Kho Khóa Học &amp; Nội Dung Học Tập
                </motion.h1>

                <motion.p
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.15 }}
                  className="mt-1 text-xs leading-relaxed text-blue-100/85 sm:text-[13px]"
                >
                  Lộ trình chuẩn luyện thi CSCA dự bị &amp; Tiếng Trung HSK 1–6, HSKK.
                </motion.p>
              </div>

              {/* Compact Right-aligned Stat Pills */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.18 }}
                className="flex flex-wrap items-center gap-2 shrink-0 text-xs font-semibold text-blue-50"
              >
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:bg-white/15">
                  {videoOfferings.length > 0 ? (
                    <BookOpen className="h-3.5 w-3.5 text-sky-300" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-sky-300" />
                  )}
                  <span>
                    {visibleVideoCourses.length > 0
                      ? `${visibleVideoCourses.length} khóa đang mở`
                      : 'Đang cập nhật'}
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:bg-white/15">
                  <GraduationCap className="h-3.5 w-3.5 text-sky-300" />
                  <span>Lộ trình chuẩn</span>
                </div>
              </motion.div>
            </div>

            {(coursesError || videoCatalogError) && (
              <div className="relative z-10 mt-3 rounded-xl border border-red-300/30 bg-red-500/20 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-sm">
                {coursesError || videoCatalogError}
              </div>
            )}
          </motion.section>

          {/* Toolbar: Category Tabs + Search Input */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {CATEGORIES.map((tab) => {
                const Icon = tab.icon;
                const active = selectedCategory === tab.id;
                const count = tabCounts[tab.id] ?? 0;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedCategory(tab.id)}
                    className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all sm:px-4 sm:py-2.5 ${
                      active
                        ? 'bg-blue-700 text-white shadow-sm dark:bg-blue-600'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="whitespace-nowrap">{tab.label}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <div className="relative w-full lg:w-80">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm khóa học, giảng viên..."
                aria-label="Tìm kiếm khóa học"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-9 text-xs font-medium text-slate-900 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white dark:placeholder-slate-400 dark:focus:border-blue-500 dark:focus:bg-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Các mục khóa học */}
          <div className="space-y-12">
            {normalizedQuery && !hasAnyVisibleSectionCourses ? (
              <div className="rounded-2xl border border-slate-200/80 bg-white px-6 py-14 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <Search className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
                  Không tìm thấy khóa học phù hợp
                </h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Không có khóa học nào khớp với từ khóa &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('ALL');
                  }}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  Đặt lại bộ lọc
                </button>
              </div>
            ) : (
              <>
                {/* 1. MỤC CSCA */}
                {(selectedCategory === 'ALL' || selectedCategory === 'CSCA') && (
                  <section className="space-y-5">
                    <div className="flex flex-col justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-400">
                          <GraduationCap className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2.5">
                            <h2 className="text-lg font-bold text-slate-900 dark:text-white sm:text-xl">
                              Mục Khóa Học CSCA
                            </h2>
                            <span className="rounded-full border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
                              {cscaCourses.length} khóa học
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Toán học, Vật lí, Hóa học và Dự bị Đại học chuyên sâu chuẩn kỳ thi CSCA.
                          </p>
                        </div>
                      </div>
                    </div>

                    {cscaCourses.length > 0 ? (
                      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {cscaCourses.map(renderCourseCard)}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 px-6 py-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                        Chưa có khóa học nào trong mục này.
                      </div>
                    )}
                  </section>
                )}

                {/* 2. MỤC TIẾNG TRUNG (HSK & HSKK) */}
                {(selectedCategory === 'ALL' || selectedCategory === 'CHINESE') && (
                  <section className="space-y-5">
                    <div className="flex flex-col justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          <Trophy className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2.5">
                            <h2 className="text-lg font-bold text-slate-900 dark:text-white sm:text-xl">
                              Mục Khóa Học Tiếng Trung
                            </h2>
                            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {chineseCourses.length} khóa học
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Giáo trình từ HSK 1 đến HSK 6 và luyện phản xạ khẩu ngữ HSKK với giáo viên.
                          </p>
                        </div>
                      </div>
                    </div>

                    {chineseCourses.length > 0 ? (
                      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {chineseCourses.map(renderCourseCard)}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 px-6 py-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                        Chưa có khóa học nào trong mục này.
                      </div>
                    )}
                  </section>
                )}

                {/* 3. MỤC KHÓA HỌC KHÁC (nếu có) */}
                {selectedCategory === 'ALL' && otherCourses.length > 0 && (
                  <section className="space-y-5">
                    <div className="flex items-center gap-3.5 border-b border-slate-200 pb-4 dark:border-slate-800">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <BookOpen className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2.5">
                          <h2 className="text-lg font-bold text-slate-900 dark:text-white sm:text-xl">
                            Khóa Học Mở Rộng
                          </h2>
                          <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {otherCourses.length} khóa học
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Các khóa kỹ năng và tài liệu bổ trợ.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {otherCourses.map(renderCourseCard)}
                    </div>
                  </section>
                )}
              </>
            )}

            <CourseSeoGuide />
          </div>
        </div>
      )}

      {ratingFormVisible && selectedCourseForRating && (
        <CourseRatingForm
          courseName={selectedCourseForRating.nameCourse || selectedCourseForRating.title}
          instructorName="Moly Course"
          courseId={selectedCourseForRating._id || selectedCourseForRating.id}
          onClose={closeRatingForm}
          onSubmit={handleRatingSubmit}
        />
      )}
    </div>
  );
};

export default Courses;
// --- END OF FILE Courses.jsx ---
