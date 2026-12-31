import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {Heart, MessageSquare, Send, Star, ThumbsUp} from 'lucide-react';
import type {MediaComment, MediaRatingSummary} from '../types.ts';

interface CommunitySectionProps {
  targetKey: string;
  targetTitle?: string;
  targetKind: 'episode' | 'season' | 'movie' | 'series';
  heading?: string;
}

function formatArabicDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export function CommunitySection({
  targetKey,
  targetTitle,
  targetKind,
  heading = 'التقييمات والتعليقات',
}: CommunitySectionProps) {
  const [summary, setSummary] = useState<MediaRatingSummary>({
    targetKey,
    averageRating: 0,
    totalRatings: 0,
    likesCount: 0,
    commentsCount: 0,
    comments: [],
  });
  const [loading, setLoading] = useState(true);
  const [authorName, setAuthorName] = useState('');
  const [commentText, setCommentText] = useState('');
  const [selectedRating, setSelectedRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [likedTarget, setLikedTarget] = useState(false);
  const [likedComments, setLikedComments] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    if (!targetKey) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/community?target=${encodeURIComponent(targetKey)}`);
      const data = (await res.json()) as {ok?: boolean; summary?: MediaRatingSummary};
      if (data?.ok && data.summary) {
        setSummary(data.summary);
      }
    } catch {
      // Leave current state cleanly
    } finally {
      setLoading(false);
    }
  }, [targetKey]);

  useEffect(() => {
    setLikedTarget(false);
    setFeedback(null);
    void loadSummary();
  }, [loadSummary]);

  const handleLikeTarget = async () => {
    if (likedTarget) return;
    setLikedTarget(true);
    try {
      const res = await fetch('/api/community/like', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({targetKey}),
      });
      const data = (await res.json()) as {ok?: boolean; summary?: MediaRatingSummary};
      if (data?.ok && data.summary) setSummary(data.summary);
    } catch {
      setLikedTarget(false);
    }
  };

  const handleQuickRate = async (stars: number) => {
    setSelectedRating(stars);
    try {
      const res = await fetch('/api/community/rate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({targetKey, rating: stars}),
      });
      const data = (await res.json()) as {ok?: boolean; summary?: MediaRatingSummary};
      if (data?.ok && data.summary) {
        setSummary(data.summary);
        setFeedback(`شكراً! تم تسجيل تقييمك (${stars}/5)`);
        window.setTimeout(() => setFeedback(null), 2600);
      }
    } catch {
      // Ignore network hiccup
    }
  };

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault();
    const clean = commentText.trim();
    if (clean.length < 2 || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/community/comment', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          targetKey,
          targetTitle,
          targetKind,
          authorName: authorName.trim() || undefined,
          text: clean,
          rating: selectedRating,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        summary?: MediaRatingSummary;
        error?: string;
      };
      if (data?.ok && data.summary) {
        setSummary(data.summary);
        setCommentText('');
        setFeedback('تم نشر تعليقك وحفظه بنجاح');
        window.setTimeout(() => setFeedback(null), 3000);
      } else {
        setFeedback(data?.error || 'تعذر نشر التعليق، حاول مجدداً');
      }
    } catch {
      setFeedback('تعذر الاتصال بالخادم حالياً');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLikeComment = async (comment: MediaComment) => {
    if (likedComments[comment.id]) return;
    setLikedComments((prev) => ({...prev, [comment.id]: true}));
    try {
      const res = await fetch(`/api/community/comments/${encodeURIComponent(comment.id)}/like`, {
        method: 'POST',
      });
      const data = (await res.json()) as {ok?: boolean; comment?: MediaComment};
      if (data?.ok && data.comment) {
        setSummary((prev) => ({
          ...prev,
          comments: prev.comments.map((c) => (c.id === comment.id ? data.comment! : c)),
        }));
      }
    } catch {
      // Keep UI responsive
    }
  };

  return (
    <section
      aria-label={heading}
      className="rounded-2xl bg-[#11161d] border border-white/[0.08] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#ff1f4b]/15 border border-[#ff1f4b]/30 flex items-center justify-center text-[#ff4d6d]">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">{heading}</h3>
            <p className="text-[11px] sm:text-xs text-neutral-400">
              شارك تقييمك وتعليقك مباشرة بدون الحاجة لتسجيل الدخول
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-500/10 border border-amber-400/25 px-3 py-1.5 text-xs font-bold text-amber-300">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            <span className="font-mono-nums">{summary.averageRating > 0 ? summary.averageRating : '—'}</span>
            <span className="text-amber-200/70 font-normal">({summary.totalRatings})</span>
          </div>

          <button
            type="button"
            onClick={handleLikeTarget}
            className={`tv-focusable inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-bold border transition-all cursor-pointer ${
              likedTarget
                ? 'bg-[#ff1f4b]/25 border-[#ff1f4b]/60 text-white'
                : 'bg-white/[0.04] border-white/10 text-neutral-200 hover:border-[#ff1f4b]/45 hover:bg-[#ff1f4b]/10'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${likedTarget ? 'fill-[#ff1f4b] text-[#ff1f4b]' : ''}`} />
            <span>أعجبني</span>
            <span className="font-mono-nums text-[11px] opacity-85">{summary.likesCount}</span>
          </button>
        </div>
      </div>

      {/* Quick Star Rating Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.025] border border-white/[0.06] px-4 py-3">
        <span className="text-xs sm:text-sm font-semibold text-neutral-200">
          قيّم هذا {targetKind === 'season' ? 'الموسم' : targetKind === 'movie' ? 'الفيلم' : 'العمل'}:
        </span>
        <div className="flex items-center gap-1.5" dir="ltr">
          {[1, 2, 3, 4, 5].map((star) => {
            const active = star <= (hoverRating || selectedRating);
            return (
              <button
                key={star}
                type="button"
                onMouseEnter={() => setHoverRating(star)}
                onMouseLeave={() => setHoverRating(0)}
                onClick={() => void handleQuickRate(star)}
                aria-label={`تقييم ${star} من 5`}
                className="tv-focusable p-1 rounded-lg transition-transform hover:scale-110 cursor-pointer"
              >
                <Star
                  className={`w-5 h-5 transition-colors ${
                    active ? 'fill-amber-400 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]' : 'text-neutral-600'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Guest Comment Form */}
      <form onSubmit={handleSubmitComment} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            maxLength={48}
            placeholder="اسمك (اختياري)"
            className="sm:col-span-1 rounded-2xl bg-[#060305] border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:border-[#ff1f4b]/70 focus:outline-none"
          />
          <input
            type="text"
            required
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            maxLength={600}
            placeholder="اكتب رأيك أو تعليقك هنا..."
            className="sm:col-span-2 rounded-2xl bg-[#060305] border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:border-[#ff1f4b]/70 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-emerald-300 min-h-[18px]">{feedback || ''}</span>
          <button
            type="submit"
            disabled={submitting || commentText.trim().length < 2}
            className="tv-focusable inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-[#ff1f4b] to-[#be123c] px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-[0_8px_24px_-6px_rgba(255,31,75,0.65)] hover:brightness-110 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'جاري النشر...' : 'نشر التعليق'}</span>
          </button>
        </div>
      </form>

      {/* Comments List */}
      <div className="space-y-2.5">
        {loading ? (
          <div className="h-16 rounded-2xl bg-white/[0.03] animate-pulse" />
        ) : summary.comments.length === 0 ? (
          <p className="text-center text-xs sm:text-sm text-neutral-500 py-6">
            كن أول من يضيف تعليقاً وتقييماً هنا.
          </p>
        ) : (
          summary.comments.map((comment) => (
            <div
              key={comment.id}
              className="rounded-2xl bg-white/[0.03] border border-white/[0.06] px-4 py-3 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs sm:text-sm font-bold text-white">{comment.authorName}</span>
                  {comment.rating ? (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-300">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {comment.rating}
                    </span>
                  ) : null}
                  <span className="text-[11px] text-neutral-500">{formatArabicDate(comment.createdAt)}</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-200 leading-relaxed break-words">
                  {comment.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLikeComment(comment)}
                className={`tv-focusable shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer ${
                  likedComments[comment.id]
                    ? 'bg-[#ff1f4b]/20 border-[#ff1f4b]/50 text-rose-200'
                    : 'bg-white/[0.03] border-white/10 text-neutral-400 hover:text-white'
                }`}
              >
                <ThumbsUp className="w-3 h-3" />
                <span className="font-mono-nums">{comment.likes}</span>
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
