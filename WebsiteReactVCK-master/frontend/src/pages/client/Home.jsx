import React, { Suspense, useEffect, useState, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Headphones,
  Landmark,
  MessageCircle,
  Plane,
  School,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Loading from '../../components/Loading';
import { useLoading } from '../../context/LoadingContext.jsx';
import Meta from '../../components/Meta.jsx';
import FAQSection, { FAQ_SCHEMA } from '../../components/FAQSection.jsx';
import { fetchLeaderboard } from '../../features/api/lmsClient';
import { lazyWithRetry } from '../../utils/chunkRecovery.js';

const FeedBack = lazyWithRetry(() => import('../../components/FeedBack'));

const commonsImage = (fileName, width = 1600) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=${width}`;

const HOME_IMAGES = {
  tsinghua: commonsImage('Main building of Tsinghua University.JPG'),
  peking: commonsImage('West gate of Peking University (20180418180213).jpg'),
  nanjing: commonsImage('Main building university of Nanking 2018.jpg'),
  tongji: commonsImage('Tongji University Library - Flickr - mripp.jpg'),
  wuhan: commonsImage('Administrative Building of Wuhan University.jpg'),
  wuhanSakura: commonsImage('Sakura Area in Wuhan University.jpg'),
  chineseStudents: commonsImage('Yuyendaxue campus students.jpg'),
  greatWall: 'https://images.unsplash.com/photo-1508804185872-d7badad00f7d?w=1600&q=85',
};

const handleImageError = (event) => {
  const image = event.currentTarget;
  if (image.dataset.fallbackApplied) return;
  image.dataset.fallbackApplied = 'true';
  image.src = HOME_IMAGES.greatWall;
};

const podiumTone = [
  'border-amber-400/40 bg-amber-400/20 text-amber-200',
  'border-slate-300/35 bg-slate-200/15 text-slate-100',
  'border-orange-400/40 bg-orange-400/20 text-orange-200',
];

function HomeLeaderboard() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchLeaderboard({ scope: 'public', period: 'month', limit: 5 })
      .then((response) => {
        if (active) setEntries(response?.data?.leaderboard || []);
      })
      .catch(() => {
        if (active) setEntries([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <section
      id="bang-xep-hang"
      aria-labelledby="leaderboard-title"
      className="scroll-mt-24 bg-gradient-to-br from-[#0f294a] via-[#13325c] to-[#1e3a8a] px-4 py-16 text-white dark:from-slate-950 dark:via-[#0f2240] dark:to-blue-950 sm:px-6 sm:py-20 lg:px-8"
    >
      <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3.5 py-1 text-xs font-bold uppercase tracking-[0.18em] text-amber-300">
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" /> Thành tích tháng này
          </span>
          <h2 id="leaderboard-title" className="mt-4 text-3xl font-black tracking-tight text-white sm:text-4xl">
            Bảng xếp hạng học viên
          </h2>
          <p className="mt-4 max-w-md text-sm leading-6 text-blue-100/85 sm:text-base">
            Điểm được tính từ hoạt động học tập, hoàn thành bài và quiz. Cùng giữ nhịp học đều để lên hạng nhé.
          </p>
        </div>

        <div className="overflow-hidden rounded-3xl border border-white/15 bg-white/[0.06] p-3 shadow-2xl shadow-slate-950/30 backdrop-blur-sm sm:p-4">
          {loading ? (
            <div className="flex min-h-72 items-center justify-center">
              <Loading loading fullScreen={false} size="sm" text="Đang tải bảng xếp hạng..." className="min-h-[140px] [&_p]:!text-blue-100" />
            </div>
          ) : entries.length === 0 ? (
            <div className="flex min-h-72 items-center justify-center text-center text-sm leading-6 text-blue-100/80">
              Chưa có dữ liệu xếp hạng trong tháng này.
            </div>
          ) : (
            <ol className="space-y-2" aria-label="Top học viên tháng này">
              {entries.map((entry, index) => (
                <li
                  key={`${entry.username}-${entry.rank}`}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0a1d37]/50 p-3 transition hover:border-white/20 hover:bg-white/10 sm:px-4"
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-sm font-black ${
                      podiumTone[index] || 'border-white/15 bg-white/10 text-blue-100'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <img
                    src={entry.avatar || '/avatar/default-avatar.jpg'}
                    alt={`Học viên ${entry.username}`}
                    className="h-10 w-10 rounded-full border border-white/20 object-cover"
                    onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-white">{entry.username}</span>
                  <span className="shrink-0 text-right text-sm font-black text-amber-300">
                    {Number(entry.total_xp || 0).toLocaleString('vi-VN')} XP
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}

// ─── Hero slides ────────────────────────────────────────────────────────────────
const heroSlides = [
  {
    title: 'Chinh phục tiếng Trung, mở lối du học Trung Quốc',
    subtitle: 'Lộ trình từ cơ bản đến HSK, HSKK chuyên sâu, kết hợp tư vấn học bổng và hỗ trợ hồ sơ du học trọn vẹn.',
    badge: '95% đạt học bổng',
    icon: Target,
    bgImage: HOME_IMAGES.chineseStudents,
  },
  {
    title: 'Tự tin bước vào kỳ thi HSK với lộ trình chuẩn',
    subtitle: 'Giáo trình hệ thống, lớp học tương tác và bài luyện tập bám sát mục tiêu giúp bạn tiến bộ qua từng giai đoạn.',
    badge: '10,000+ học viên',
    icon: TrendingUp,
    bgImage: HOME_IMAGES.tongji,
  },
  {
    title: 'Biến mục tiêu du học thành kế hoạch khả thi',
    subtitle: 'Từ chọn trường, chuẩn bị năng lực tiếng Trung đến hoàn thiện hồ sơ, Moly Course đồng hành cùng bạn.',
    badge: 'Top 100 Châu Á',
    icon: Award,
    bgImage: HOME_IMAGES.peking,
  },
  {
    title: 'Trường đại học danh tiếng Trung Quốc chờ đón bạn',
    subtitle: 'Môi trường học tập hiện đại, chất lượng quốc tế. Hàng trăm cơ hội học bổng từ các trường danh tiếng đang chờ bạn.',
    badge: 'Tương lai rộng mở',
    icon: School,
    bgImage: HOME_IMAGES.tsinghua,
  },
  {
    title: 'Mùa hoa anh đào tại các đại học Trung Quốc',
    subtitle: 'Không chỉ là học tập, du học còn là trải nghiệm văn hoá và thiên nhiên tuyệt đẹp bốn mùa tại Trung Quốc.',
    badge: 'Trải nghiệm 4 mùa',
    icon: Sparkles,
    bgImage: HOME_IMAGES.wuhanSakura,
  },
  {
    title: 'Vạn Lý Trường Thành — Biểu tượng của ý chí',
    subtitle: 'Giống như hành trình chinh phục HSK, mỗi bước đi đều đưa bạn tiến gần hơn đến ước mơ du học.',
    badge: '300+ hồ sơ thành công',
    icon: Plane,
    bgImage: HOME_IMAGES.greatWall,
  },
];

// ─── Hero Banner ────────────────────────────────────────────────────────────────
const HeroBanner = () => {
  const [current, setCurrent] = useState(0);
  const [previous, setPrevious] = useState(null);
  const [isHovered, setIsHovered] = useState(false);
  const timerRef = useRef(null);
  const transitionRef = useRef(null);
  const currentRef = useRef(0);

  const commitSlide = useCallback((index) => {
    const next = ((index % heroSlides.length) + heroSlides.length) % heroSlides.length;
    if (next === currentRef.current) return;
    setPrevious(currentRef.current);
    currentRef.current = next;
    setCurrent(next);
    if (transitionRef.current) clearTimeout(transitionRef.current);
    transitionRef.current = setTimeout(() => setPrevious(null), 800);
  }, []);

  const startTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      commitSlide(currentRef.current + 1);
    }, 5500);
  }, [commitSlide]);

  useEffect(() => {
    startTimer();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (transitionRef.current) clearTimeout(transitionRef.current);
    };
  }, [startTimer]);

  const go = (dir) => {
    if (timerRef.current) clearInterval(timerRef.current);
    commitSlide(currentRef.current + dir);
    startTimer();
  };

  const goTo = (index) => {
    if (timerRef.current) clearInterval(timerRef.current);
    commitSlide(index);
    startTimer();
  };

  const slide = heroSlides[current];
  const Icon = slide.icon;

  return (
    <section
      className="relative w-full overflow-hidden bg-[#0a1d37]"
      style={{ height: 'clamp(500px, calc(100svh - 64px), 700px)' }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Ảnh nền slides */}
      {[previous, current]
        .filter((index, pos, arr) => index !== null && arr.indexOf(index) === pos)
        .map((index) => {
          const item = heroSlides[index];
          const isActive = index === current;
          return (
            <div
              key={`slide-${index}`}
              className={`absolute inset-0 transition-opacity duration-700 ease-out ${isActive ? 'z-[1] opacity-100' : 'z-0 opacity-0'}`}
            >
              <img
                src={item.bgImage}
                alt={item.title || 'Khóa học Moly Course'}
                className="h-full w-full object-cover"
                loading={index === 0 ? 'eager' : 'lazy'}
                onError={handleImageError}
              />
              {/* Cohesive Academic Navy/Blue scrim overlays */}
              <div className="absolute inset-0 bg-gradient-to-r from-[#0a1d37]/90 via-[#0f294a]/65 to-[#0f294a]/20" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0a1d37]/75 via-transparent to-[#0a1d37]/20" />
            </div>
          );
        })}

      {/* Nội dung chính */}
      <div className="relative z-10 flex h-full items-center">
        <div className="mx-auto w-full max-w-7xl px-4 pb-8 sm:px-6 lg:px-8">
          <div className="flex items-center">
            <div className="max-w-2xl">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 backdrop-blur-md">
                <Icon className="h-4 w-4 text-blue-200" aria-hidden="true" />
                <span className="text-xs font-semibold tracking-wide text-blue-100 sm:text-sm">
                  {slide.badge}
                </span>
              </div>

              <h1 className="mb-4 text-3xl font-black leading-[1.12] tracking-tight text-white sm:text-4xl md:text-5xl lg:text-6xl">
                {slide.title}
              </h1>

              <p className="mb-7 max-w-xl text-base leading-relaxed text-blue-100/90 sm:text-lg md:text-xl">
                {slide.subtitle}
              </p>

              <div className="flex flex-wrap gap-3">
                <Link
                  to="/courses"
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-950/30 transition-all hover:-translate-y-0.5 hover:bg-blue-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-400/40 active:scale-95 sm:px-8 sm:py-4 sm:text-base"
                >
                  Bắt đầu học <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="https://zalo.me/0812352005"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/35 bg-white/10 px-6 py-3.5 text-sm font-semibold text-white backdrop-blur-md transition-all hover:bg-white/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/25 active:scale-95 sm:px-8 sm:py-4 sm:text-base"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" /> Tư vấn qua Zalo
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Nút prev/next */}
      <button
        type="button"
        onClick={() => go(-1)}
        className={`absolute left-4 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#0f294a]/45 backdrop-blur-md transition-all hover:bg-[#0f294a]/75 focus-visible:opacity-100 sm:left-5 sm:h-12 sm:w-12 ${isHovered ? 'opacity-100' : 'opacity-0'}`}
        aria-label="Slide trước"
      >
        <ChevronLeft className="h-5 w-5 text-white" />
      </button>
      <button
        type="button"
        onClick={() => go(1)}
        className={`absolute right-4 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#0f294a]/45 backdrop-blur-md transition-all hover:bg-[#0f294a]/75 focus-visible:opacity-100 sm:right-5 sm:h-12 sm:w-12 ${isHovered ? 'opacity-100' : 'opacity-0'}`}
        aria-label="Slide tiếp theo"
      >
        <ChevronRight className="h-5 w-5 text-white" />
      </button>

      {/* Dots + số slide */}
      <div className="absolute bottom-12 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 sm:gap-3">
        {heroSlides.map((_, index) => (
          <button
            key={index}
            type="button"
            onClick={() => goTo(index)}
            className={`rounded-full transition-all duration-300 ${index === current ? 'h-2.5 w-8 bg-white' : 'h-2.5 w-2.5 bg-white/40 hover:bg-white/75'}`}
            aria-label={`Slide ${index + 1}`}
          />
        ))}
      </div>
      <div className="absolute bottom-12 right-8 z-20 hidden font-mono text-sm text-blue-100/70 sm:block">
        {String(current + 1).padStart(2, '0')} / {String(heroSlides.length).padStart(2, '0')}
      </div>

      {/* Wave divider ở chân banner */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-10">
        <svg viewBox="0 0 1440 60" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" className="block h-12 w-full sm:h-14">
          <path d="M0,24 C480,48 960,48 1440,24 L1440,60 L0,60 Z" className="fill-white dark:fill-slate-950" />
        </svg>
      </div>
    </section>
  );
};

const TrustSection = () => {
  const trustItems = [
    { label: 'Luyện thi HSK chính quy', icon: BookOpenCheck },
    { label: 'Giảng viên giàu kinh nghiệm', icon: GraduationCap },
    { label: 'Hỗ trợ học bổng', icon: Award },
    { label: 'Hỗ trợ hồ sơ du học', icon: Landmark },
    { label: 'Đồng hành từ A–Z', icon: Headphones },
  ];

  return (
    <section id="du-hoc" className="scroll-mt-20 bg-white px-4 pb-20 pt-14 dark:bg-transparent sm:px-6 sm:pt-20 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="text-center">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-700 dark:text-blue-400">
            Nền tảng đáng tin cậy
          </p>
          <h2 className="mt-3 text-3xl font-black tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            Một lộ trình, trọn vẹn sự đồng hành
          </h2>
        </div>
        <div className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-5">
          {trustItems.map(({ label, icon: Icon }, index) => (
            <div
              key={label}
              className={`group rounded-2xl border border-slate-200/80 bg-slate-50 p-5 text-center shadow-sm transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:bg-blue-50/70 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/30 dark:hover:bg-blue-950/30 ${
                index === trustItems.length - 1 ? 'col-span-2 md:col-span-1' : ''
              }`}
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200/80 bg-white text-blue-700 shadow-sm transition duration-200 group-hover:scale-105 group-hover:border-blue-600 group-hover:bg-blue-700 group-hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400 dark:group-hover:border-blue-500 dark:group-hover:bg-blue-600 dark:group-hover:text-white">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-sm font-bold leading-5 text-slate-800 dark:text-slate-100">{label}</h3>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

const FeaturedCourses = () => {
  const featuredCourses = [
    {
      level: 'HSK 1-2',
      title: 'Xây nền tiếng Trung',
      description: 'Phát âm chuẩn, từ vựng cốt lõi và phản xạ giao tiếp dành cho người mới bắt đầu.',
      icon: Sparkles,
      accentBar: 'from-sky-500 to-blue-600',
      iconTone: 'border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300',
    },
    {
      level: 'HSK 3-4',
      title: 'Bứt phá trung cấp',
      description: 'Phát triển đồng đều nghe, đọc, viết và chiến thuật làm bài theo từng dạng đề.',
      icon: BookOpenCheck,
      accentBar: 'from-blue-600 to-blue-700',
      iconTone: 'border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
    },
    {
      level: 'HSK 5-6',
      title: 'Chinh phục cao cấp',
      description: 'Nâng vốn từ, tư duy ngôn ngữ và năng lực xử lý đề chuyên sâu cho mục tiêu cao.',
      icon: Award,
      accentBar: 'from-indigo-600 to-blue-800',
      iconTone: 'border-indigo-200/80 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300',
    },
    {
      level: 'HSKK / CSCA',
      title: 'Sẵn sàng cho bước ngoặt',
      description: 'Luyện nói có phản hồi và chuẩn bị kiến thức cho kỳ thi đầu vào đại học Trung Quốc.',
      icon: GraduationCap,
      accentBar: 'from-emerald-600 to-teal-600',
      iconTone: 'border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    },
  ];

  return (
    <section
      id="khoa-hoc"
      className="scroll-mt-20 border-t border-slate-200/80 bg-slate-50 px-4 py-20 dark:border-slate-800/80 dark:bg-slate-900/35 sm:px-6 sm:py-24 lg:px-8"
    >
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-700 dark:text-blue-400">
              Khóa học nổi bật
            </p>
            <h2 className="mt-3 text-3xl font-black tracking-tight text-slate-900 dark:text-white sm:text-4xl lg:text-5xl">
              Lộ trình phù hợp với từng mục tiêu
            </h2>
            <p className="mt-4 text-base leading-7 text-slate-600 dark:text-slate-300">
              Bắt đầu từ nền tảng, bứt phá điểm số và chuẩn bị vững vàng cho hành trình học tập tại Trung Quốc.
            </p>
          </div>
          <Link
            to="/courses"
            className="inline-flex items-center gap-2 self-start rounded-xl text-sm font-bold text-blue-700 transition hover:gap-3 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 md:self-auto"
          >
            Xem tất cả khóa học <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {featuredCourses.map(({ level, title, description, icon: Icon, accentBar, iconTone }) => (
            <article
              key={level}
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm transition duration-300 hover:-translate-y-1.5 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/5 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/30"
            >
              <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${accentBar}`} />
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-xl border transition duration-300 group-hover:scale-105 ${iconTone}`}
              >
                <Icon className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-blue-700 dark:text-blue-400">
                {level}
              </p>
              <h3 className="mt-2 text-xl font-black tracking-tight text-slate-900 dark:text-white">{title}</h3>
              <p className="mt-3 flex-1 text-sm leading-6 text-slate-600 dark:text-slate-300">{description}</p>
              <Link
                to="/courses"
                aria-label={`Tìm hiểu khóa ${level}`}
                className="mt-6 inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 transition group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-400"
              >
                Tìm hiểu lộ trình <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};

const PartnerStrip = () => {
  const partners = [
    {
      name: 'Đại học Thanh Hoa',
      cn: '清华大学',
      image: HOME_IMAGES.tsinghua,
    },
    {
      name: 'Đại học Bắc Kinh',
      cn: '北京大学',
      image: HOME_IMAGES.peking,
    },
    {
      name: 'Đại học Nam Kinh',
      cn: '南京大学',
      image: HOME_IMAGES.nanjing,
    },
    {
      name: 'Đại học Đồng Tế',
      cn: '同济大学',
      image: HOME_IMAGES.tongji,
    },
    {
      name: 'Đại học Vũ Hán',
      cn: '武汉大学',
      image: HOME_IMAGES.wuhan,
    },
    {
      name: 'HSK · Chinese Test',
      cn: '汉语水平考试',
      image: HOME_IMAGES.chineseStudents,
    },
  ];

  // Duplicate list for seamless infinite scroll
  const scrollItems = [...partners, ...partners];

  return (
    <section
      aria-labelledby="partner-title"
      className="overflow-hidden border-y border-slate-200 bg-slate-50 py-14 dark:border-slate-800 dark:bg-transparent"
    >
      <div className="mx-auto mb-8 max-w-7xl px-4 sm:px-6 lg:px-8">
        <p id="partner-title" className="text-center text-xs font-bold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
          Định hướng học tập và hồ sơ tới các trường đại học hàng đầu
        </p>
      </div>

      {/* Auto-scrolling marquee */}
      <div className="group relative w-full overflow-hidden">
        {/* Fade edges */}
        <div className="pointer-events-none absolute bottom-0 left-0 top-0 z-10 w-16 bg-gradient-to-r from-slate-50 to-transparent dark:from-[#070b14] sm:w-24" />
        <div className="pointer-events-none absolute bottom-0 right-0 top-0 z-10 w-16 bg-gradient-to-l from-slate-50 to-transparent dark:from-[#070b14] sm:w-24" />

        <motion.div
          className="flex w-max gap-4 sm:gap-6"
          animate={{ x: ['0%', '-50%'] }}
          transition={{ x: { duration: 25, repeat: Infinity, ease: 'linear' } }}
          style={{ willChange: 'transform' }}
        >
          {scrollItems.map(({ name, cn, image }, index) => (
            <div
              key={`${name}-${index}`}
              className="group/card relative w-56 flex-shrink-0 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/30 sm:w-64"
            >
              {/* University image */}
              <div className="relative h-36 overflow-hidden sm:h-40">
                <img
                  src={image}
                  alt={name}
                  className="h-full w-full object-cover transition-transform duration-500 group-hover/card:scale-110"
                  loading="lazy"
                  onError={handleImageError}
                />
                {/* Dark overlay gradient at bottom */}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0a1d37]/75 via-[#0a1d37]/15 to-transparent" />
                {/* Chinese name on image */}
                <span className="absolute bottom-2 right-3 text-lg font-bold text-white/85">{cn}</span>
              </div>
              {/* Vietnamese name below */}
              <div className="px-4 py-3 text-center">
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{name}</span>
              </div>
            </div>
          ))}
        </motion.div>
      </div>
    </section>
  );
};

const campusGallery = [
  {
    src: HOME_IMAGES.tsinghua,
    title: 'Khuôn viên Đại học Thanh Hoa',
    tag: 'Tsinghua University',
    season: 'Thu',
  },
  {
    src: HOME_IMAGES.peking,
    title: 'Khuôn viên Đại học Bắc Kinh',
    tag: 'Peking University',
    season: 'Xuân',
  },
  {
    src: HOME_IMAGES.tongji,
    title: 'Thư viện Đại học Đồng Tế',
    tag: 'Tongji University',
    season: 'Đông',
  },
  {
    src: HOME_IMAGES.nanjing,
    title: 'Khuôn viên Đại học Nam Kinh',
    tag: 'Nanjing University',
    season: 'Thu',
  },
  {
    src: HOME_IMAGES.wuhanSakura,
    title: 'Hoa anh đào Đại học Vũ Hán',
    tag: 'Wuhan University',
    season: 'Xuân',
  },
  {
    src: HOME_IMAGES.chineseStudents,
    title: 'Sinh viên học tiếng Trung tại Bắc Kinh',
    tag: 'HSK · Tiếng Trung',
    season: 'Hè',
  },
  {
    src: HOME_IMAGES.greatWall,
    title: 'Tuyết phủ Vạn Lý Trường Thành',
    tag: 'Bắc Kinh',
    season: 'Đông',
  },
  {
    src: HOME_IMAGES.wuhan,
    title: 'Tòa nhà Đại học Vũ Hán',
    tag: 'Wuhan University',
    season: 'Quanh năm',
  },
];

const seasonColors = {
  'Xuân': 'bg-rose-50/90 text-rose-700 dark:bg-rose-950/75 dark:text-rose-200',
  'Hè': 'bg-emerald-50/90 text-emerald-700 dark:bg-emerald-950/75 dark:text-emerald-200',
  'Thu': 'bg-amber-50/90 text-amber-700 dark:bg-amber-950/75 dark:text-amber-200',
  'Đông': 'bg-sky-50/90 text-sky-700 dark:bg-sky-950/75 dark:text-sky-200',
  'Quanh năm': 'bg-slate-100/90 text-slate-700 dark:bg-slate-800/85 dark:text-slate-200',
};

const CampusGallery = () => (
  <section className="bg-white px-4 py-20 dark:bg-transparent sm:px-6 sm:py-24 lg:px-8">
    <div className="mx-auto max-w-7xl">
      {/* Header */}
      <div className="text-center">
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-700 dark:text-blue-400">
          Trải nghiệm du học
        </p>
        <h2 className="mt-3 text-3xl font-black tracking-tight text-slate-900 dark:text-white sm:text-4xl">
          Khám phá Trung Quốc qua bốn mùa
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-slate-600 dark:text-slate-300">
          Từ những khuôn viên đại học danh tiếng đến cảnh sắc thiên nhiên tuyệt đẹp, hành trình du học của bạn sẽ là trải nghiệm không thể nào quên.
        </p>
      </div>

      {/* Gallery grid */}
      <div className="mt-12 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
        {campusGallery.map((item, index) => (
          <motion.div
            key={item.title}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.5, delay: index * 0.07 }}
            className={`group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-900/10 dark:border-slate-800 dark:bg-slate-900 ${index === 0 ? 'md:col-span-2 md:row-span-2' : ''}`}
          >
            <div className={`overflow-hidden ${index === 0 ? 'aspect-square' : 'aspect-[4/3]'}`}>
              <img
                src={item.src}
                alt={item.title}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                onError={handleImageError}
              />
              {/* Overlay gradient */}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0a1d37]/80 via-[#0a1d37]/20 to-transparent opacity-70 transition-opacity duration-300 group-hover:opacity-90" />
            </div>

            {/* Season badge */}
            <div className="absolute right-3 top-3">
              <span
                className={`inline-block rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider backdrop-blur-sm ${
                  seasonColors[item.season] || seasonColors['Quanh năm']
                }`}
              >
                {item.season}
              </span>
            </div>

            {/* Info overlay */}
            <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
              <span className="mb-1 inline-block rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-100 backdrop-blur-sm">
                {item.tag}
              </span>
              <h3 className={`font-bold leading-tight text-white ${index === 0 ? 'text-lg sm:text-xl' : 'text-sm'}`}>
                {item.title}
              </h3>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  </section>
);

const Home = () => {
  const { t } = useTranslation();
  const { registerBootTask } = useLoading();

  // Preload the first hero slide image during the single initial Lottie boot
  // so the hero banner is already decoded and crisp when the loader fades out.
  useEffect(() => {
    const firstHeroSrc = heroSlides[0]?.bgImage;
    if (!firstHeroSrc || typeof Image === 'undefined') return;
    const img = new Image();
    const readyPromise = new Promise((resolve) => {
      img.onload = resolve;
      img.onerror = resolve;
      img.src = firstHeroSrc;
      if (img.complete) {
        if (typeof img.decode === 'function') {
          img.decode().catch(() => {}).finally(resolve);
        } else {
          resolve();
        }
      }
    });
    registerBootTask(readyPromise);
  }, [registerBootTask]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-white">
      <Meta
        title={t('homeMetaTitle')}
        description={t('homeMetaDescription')}
        keywords={t('homeMetaKeywords')}
        url="https://www.molycourse.online/"
        structuredData={FAQ_SCHEMA}
      />
      <HeroBanner />
      <TrustSection />
      <FeaturedCourses />
      <HomeLeaderboard />
      <PartnerStrip />
      <CampusGallery />
      <FAQSection />
      <Suspense fallback={<Loading loading fullScreen={false} size="sm" text="Đang tải phản hồi..." className="py-12" />}>
        <div id="hoc-vien">
          <FeedBack />
        </div>
      </Suspense>
    </div>
  );
};

export default React.memo(Home);
