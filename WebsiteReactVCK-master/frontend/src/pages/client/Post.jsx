import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Award,
  Bookmark,
  Clock,
  Flame,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import Meta from '../../components/Meta.jsx';
import { useAuthContext } from '../../context/AuthContext.jsx';
import {
  COMMUNITY_TOPICS,
  getStoredBookmarks,
  getStoredPosts,
  saveStoredPosts,
  toggleStoredBookmark,
} from '../../features/community/communityData';
import {
  addCommentToCommunityPost,
  createCommunityPost,
  deleteCommunityPostApi,
  fetchCommunityPosts,
  toggleBookmarkCommunityPost,
  toggleLikeCommunityPost,
} from '../../features/community/communityApi';
import CommunityPostCard from '../../features/community/components/CommunityPostCard';
import CreatePostCard from '../../features/community/components/CreatePostCard';
import CommunitySidebar from '../../features/community/components/CommunitySidebar';

const SORT_OPTIONS = [
  { id: 'trending', label: 'Sôi nổi nhất', icon: Flame },
  { id: 'latest', label: 'Mới nhất', icon: Clock },
  { id: 'saved', label: 'Đã lưu', icon: Bookmark },
  { id: 'mine', label: 'Bài của tôi', icon: User },
];

const PostCardSkeleton = () => (
  <div className="animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-800" />
        <div className="space-y-2">
          <div className="h-3.5 w-36 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-2.5 w-24 rounded bg-slate-100 dark:bg-slate-800/80" />
        </div>
      </div>
      <div className="h-6 w-24 rounded-full bg-slate-100 dark:bg-slate-800" />
    </div>
    <div className="mt-4 space-y-2.5">
      <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/80" />
      <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800/80" />
    </div>
    <div className="mt-5 flex items-center gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
      <div className="h-7 w-16 rounded-lg bg-slate-100 dark:bg-slate-800" />
      <div className="h-7 w-20 rounded-lg bg-slate-100 dark:bg-slate-800" />
      <div className="h-7 w-16 rounded-lg bg-slate-100 dark:bg-slate-800" />
    </div>
  </div>
);

export default function Post() {
  const location = useLocation();
  const isInLms = location.pathname.startsWith('/lms/');
  const { authUser } = useAuthContext();
  const [posts, setPosts] = useState(() => getStoredPosts());
  const [bookmarks, setBookmarks] = useState(() => getStoredBookmarks());
  const [selectedTopic, setSelectedTopic] = useState('all');
  const [selectedSort, setSelectedSort] = useState('trending');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [loading, setLoading] = useState(false);

  const currentUserId = String(authUser?.id || authUser?._id || '');
  const currentUserName =
    authUser?.studentProfile?.fullName ||
    authUser?.fullName ||
    authUser?.name ||
    authUser?.username ||
    'Học viên CSCA';

  // Load real posts from PostgreSQL Backend API on mount
  useEffect(() => {
    let isMounted = true;
    const loadPosts = async () => {
      setLoading(true);
      try {
        const backendPosts = await fetchCommunityPosts();
        if (isMounted && backendPosts && Array.isArray(backendPosts)) {
          setPosts(backendPosts);
          saveStoredPosts(backendPosts);
        }
      } catch (err) {
        console.warn('Could not load backend posts:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    loadPosts();
    return () => {
      isMounted = false;
    };
  }, []);

  // Synchronize posts back to state and cache
  const handleUpdatePosts = (newPosts) => {
    setPosts(newPosts);
    saveStoredPosts(newPosts);
  };

  const handlePostCreated = async (payload) => {
    try {
      const created = await createCommunityPost(payload);
      if (created) {
        const updated = [created, ...posts];
        handleUpdatePosts(updated);
        toast.success('Đã đăng bài viết thành công lên Cộng đồng!');
        return;
      }
    } catch (err) {
      console.warn('Backend create post error, falling back to local:', err);
    }
    // Fallback if not logged in or offline
    const fallback = {
      id: `post-${Date.now()}`,
      author: {
        id: currentUserId || `anon-${Date.now()}`,
        name: currentUserName,
        username: authUser?.username || 'hocvien',
        role: authUser?.role || 'user',
        avatarUrl:
          authUser?.avatarUrl ||
          `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUserName)}&background=1d4ed8&color=fff`,
      },
      ...payload,
      createdAt: new Date().toISOString(),
      likesCount: 0,
      likedBy: [],
      commentsCount: 0,
      comments: [],
    };
    const updated = [fallback, ...posts];
    handleUpdatePosts(updated);
    toast.success('Đã lưu bài viết của bạn!');
  };

  const handleLikePost = async (postId) => {
    const userId = currentUserId || 'guest';
    const updated = posts.map((post) => {
      if (post.id !== postId) return post;
      const likedBy = Array.isArray(post.likedBy) ? post.likedBy.map(String) : [];
      const alreadyLiked = likedBy.includes(userId);
      const newLikedBy = alreadyLiked
        ? likedBy.filter((id) => id !== userId)
        : [...likedBy, userId];
      const likesCount = Math.max(0, (post.likesCount || 0) + (alreadyLiked ? -1 : 1));
      return { ...post, likedBy: newLikedBy, likesCount };
    });
    handleUpdatePosts(updated);

    try {
      await toggleLikeCommunityPost(postId);
    } catch (err) {
      console.warn('Backend like sync error:', err.message);
    }
  };

  const handleCommentPost = async (postId, text) => {
    const tempComment = {
      id: `c-${Date.now()}`,
      author: {
        id: currentUserId || `user-${Date.now()}`,
        name: currentUserName,
        username: authUser?.username || 'hocvien',
        role: authUser?.role || 'user',
        avatarUrl:
          authUser?.avatarUrl ||
          `https://ui-avatars.com/api/?name=${encodeURIComponent(currentUserName)}&background=1d4ed8&color=fff`,
      },
      content: text,
      createdAt: new Date().toISOString(),
      likesCount: 0,
    };

    let serverComment = null;
    try {
      serverComment = await addCommentToCommunityPost(postId, text);
    } catch (err) {
      console.warn('Backend comment error, using local:', err.message);
    }

    const commentToAdd = serverComment || tempComment;
    const updated = posts.map((post) => {
      if (post.id !== postId) return post;
      const comments = Array.isArray(post.comments)
        ? [...post.comments, commentToAdd]
        : [commentToAdd];
      return { ...post, comments, commentsCount: comments.length };
    });
    handleUpdatePosts(updated);
  };

  const handleDeletePost = async (postId) => {
    if (window.confirm('Bạn có chắc chắn muốn xóa bài viết này không?')) {
      const updated = posts.filter((p) => p.id !== postId);
      handleUpdatePosts(updated);
      try {
        await deleteCommunityPostApi(postId);
      } catch (err) {
        console.warn('Backend delete error:', err.message);
      }
      toast.success('Đã xóa bài viết.');
    }
  };

  const handleToggleBookmark = async (postId) => {
    const updated = toggleStoredBookmark(postId);
    setBookmarks(updated);
    toast.success(
      updated.includes(postId)
        ? 'Đã lưu bài viết vào danh sách của bạn!'
        : 'Đã bỏ lưu bài viết.',
    );
    try {
      await toggleBookmarkCommunityPost(postId);
    } catch (err) {
      console.warn('Backend bookmark error:', err.message);
    }
  };

  const handleTagClick = (tag) => {
    const clean = tag.replace(/^#/, '');
    setSelectedTag((prev) => (prev === clean ? '' : clean));
  };

  const clearFilters = () => {
    setSelectedTopic('all');
    setSelectedSort('trending');
    setSearchQuery('');
    setSelectedTag('');
  };

  // Filter and sort posts
  const filteredPosts = useMemo(() => {
    let result = [...posts];

    if (selectedTopic !== 'all') {
      result = result.filter((p) => p.topic === selectedTopic);
    }

    if (selectedTag) {
      result = result.filter(
        (p) =>
          Array.isArray(p.tags) &&
          p.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase()),
      );
    }

    if (searchQuery.trim()) {
      const needle = searchQuery.trim().toLowerCase();
      result = result.filter((p) => {
        const text = [p.title || '', p.content || '', p.author?.name || '', ...(p.tags || [])]
          .join(' ')
          .toLowerCase();
        return text.includes(needle);
      });
    }

    if (selectedSort === 'saved') {
      result = result.filter((p) => bookmarks.includes(p.id));
    } else if (selectedSort === 'mine') {
      result = result.filter(
        (p) => currentUserId && String(p.author?.id || p.author?._id || '') === currentUserId,
      );
    } else if (selectedSort === 'trending') {
      result.sort((a, b) => {
        if (a.isPinned && !b.isPinned) return -1;
        if (!a.isPinned && b.isPinned) return 1;
        const scoreA =
          (a.likesCount || 0) * 2 + ((a.comments || []).length || a.commentsCount || 0) * 3;
        const scoreB =
          (b.likesCount || 0) * 2 + ((b.comments || []).length || b.commentsCount || 0) * 3;
        return scoreB - scoreA;
      });
    } else if (selectedSort === 'latest') {
      result.sort((a, b) => {
        if (a.isPinned && !b.isPinned) return -1;
        if (!a.isPinned && b.isPinned) return 1;
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      });
    }

    return result;
  }, [posts, selectedTopic, selectedTag, searchQuery, selectedSort, bookmarks, currentUserId]);

  const hasActiveFilter =
    selectedTopic !== 'all' ||
    selectedTag ||
    searchQuery.trim() ||
    selectedSort === 'saved' ||
    selectedSort === 'mine';

  return (
    <div
      className={`${
        isInLms
          ? 'py-2'
          : 'min-h-screen bg-slate-50 py-6 dark:bg-slate-950 sm:py-8'
      } transition-colors duration-200`}
    >
      <Meta
        title="Cộng Đồng Học Tập & Trao Đổi Kiến Thức CSCA | Moly Course"
        description="Mạng xã hội học tập thu nhỏ dành cho học viên và giảng viên CSCA & Tiếng Trung: hỏi đáp bài tập, trao đổi giải đề, tìm bạn học nhóm và chia sẻ tài liệu."
        keywords="Cộng đồng CSCA, hỏi đáp toán CSCA, nhóm học tập, tài liệu luyện thi CSCA, Moly Course"
        url="https://www.molycourse.online/post"
      />

      <div
        className={`mx-auto space-y-5 ${
          isInLms ? 'max-w-full' : 'max-w-7xl px-4 sm:px-6 lg:px-8'
        }`}
      >
        {/* Hero Banner (Public) vs Compact Header (LMS) */}
        {isInLms ? (
          <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                <MessageSquare className="h-3.5 w-3.5" /> Thảo luận học tập
              </span>
              <h1 className="mt-1.5 text-xl font-black tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                Cộng đồng Hỏi đáp & Trao đổi
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                Đặt câu hỏi bài tập, trao đổi giải đề CSCA và chia sẻ tài liệu cùng lớp học.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <MessageSquare className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                {posts.length} chủ đề
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <Users className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                2,400+ học viên
              </span>
            </div>
          </section>
        ) : (
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f294a] via-[#163a6b] to-[#1e40af] p-6 text-white shadow-lg dark:border dark:border-slate-800 dark:from-slate-900 dark:via-[#0f2240] dark:to-blue-950 sm:p-8">
            <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-blue-400/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-20 left-1/3 h-52 w-52 rounded-full border-[20px] border-white/5" />

            <div className="relative max-w-3xl space-y-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-blue-100 backdrop-blur">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" /> Mạng xã hội học tập CSCA
              </span>
              <h1 className="text-2xl font-black leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl">
                Cộng Đồng Trao Đổi & Học Tập
              </h1>
              <p className="max-w-2xl text-xs leading-relaxed text-blue-100/90 sm:text-sm">
                Nơi học viên và giảng viên cùng giải đáp bài tập, chia sẻ chiến thuật làm đề thi CSCA, kết nối nhóm học và đồng hành đến ngày thi.
              </p>

              {/* Quick Community Metrics */}
              <div className="flex flex-wrap gap-2.5 pt-2 text-xs font-semibold text-blue-50">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 backdrop-blur">
                  <Users className="h-3.5 w-3.5 text-sky-300" /> 2,400+ Học viên
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 backdrop-blur">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-300" /> {posts.length} Chủ đề thảo luận
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 backdrop-blur">
                  <Award className="h-3.5 w-3.5 text-amber-300" /> 98% Câu hỏi có giải đáp
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Top Control Bar: Channels + Search */}
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
          {/* Topics bar */}
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0"
            aria-label="Kênh thảo luận"
          >
            {COMMUNITY_TOPICS.map((topic) => {
              const isSelected = selectedTopic === topic.id;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => setSelectedTopic(topic.id)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    isSelected
                      ? 'bg-blue-700 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  {topic.label}
                </button>
              );
            })}
          </div>

          {/* Search bar */}
          <div className="relative w-full shrink-0 lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm câu hỏi, đề bài, tác giả..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs text-slate-900 outline-none transition focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-blue-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label="Xóa từ khóa tìm kiếm"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </section>

        {/* Secondary Bar: Sort switcher, Sync status & Active filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Sort Filter Tabs */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-1 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {SORT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const isSelected = selectedSort === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedSort(opt.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      isSelected
                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {loading && posts.length > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
                <RefreshCw className="h-3 w-3 animate-spin" /> Đang cập nhật bảng tin...
              </span>
            )}
          </div>

          {/* Active Filter Indicators */}
          {hasActiveFilter && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Đang lọc:</span>
              {selectedTag && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  #{selectedTag}
                  <button
                    type="button"
                    onClick={() => setSelectedTag('')}
                    aria-label={`Bỏ lọc thẻ ${selectedTag}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {searchQuery && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-200/80 px-2.5 py-1 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  &ldquo;{searchQuery}&rdquo;
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Xóa từ khóa đang lọc"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 font-bold text-blue-700 hover:underline dark:text-blue-400"
              >
                <RefreshCw className="h-3 w-3" /> Đặt lại
              </button>
            </div>
          )}
        </div>

        {/* Main Layout: 2 Columns (Feed + Sidebar) */}
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          {/* Feed Column (div instead of nested main) */}
          <div className="space-y-4">
            {/* Create Post Widget */}
            <CreatePostCard currentUser={authUser} onPostCreated={handlePostCreated} />

            {/* Posts List / Skeleton / Empty State */}
            {loading && posts.length === 0 ? (
              <div className="space-y-4" aria-label="Đang tải danh sách bài viết">
                <PostCardSkeleton />
                <PostCardSkeleton />
                <PostCardSkeleton />
              </div>
            ) : filteredPosts.length > 0 ? (
              <div className="space-y-4">
                {filteredPosts.map((post) => (
                  <CommunityPostCard
                    key={post.id}
                    post={post}
                    currentUser={authUser}
                    onLike={handleLikePost}
                    onComment={handleCommentPost}
                    onDelete={handleDeletePost}
                    isBookmarked={bookmarks.includes(post.id)}
                    onToggleBookmark={handleToggleBookmark}
                    onTagClick={handleTagClick}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400">
                  <MessageCircle className="h-7 w-7" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Chưa có bài thảo luận phù hợp
                </h3>
                <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                  {hasActiveFilter
                    ? 'Thử thay đổi bộ lọc, tìm từ khóa khác hoặc đặt lại điều kiện tìm kiếm.'
                    : 'Hãy là người đầu tiên đặt câu hỏi hoặc chia sẻ tài liệu cho cộng đồng!'}
                </p>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Xem tất cả bài viết
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right Sidebar Widgets */}
          <CommunitySidebar onTagClick={handleTagClick} selectedTag={selectedTag} />
        </div>
      </div>
    </div>
  );
}
