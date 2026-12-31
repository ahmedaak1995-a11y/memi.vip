import {useRef} from 'react';
import {AnimatePresence, motion, useScroll, useSpring, useTransform} from 'motion/react';
import {Check, ChevronLeft, ChevronRight, Info, Play, Plus, Star} from 'lucide-react';
import type {MediaItem, WatchHistoryItem} from '../types.ts';
import {
  getEditionLabel,
  getOriginLabel,
  resolveItemOrigin,
  type CatalogIndex,
} from '../lib/catalogOrganizer.ts';
import {formatEpisodeCount} from '../lib/formatters.ts';

interface FeaturedShowcaseProps {
  featured: MediaItem[];
  activeIdx: number;
  rotateMs: number;
  loading: boolean;
  error: string | null;
  siteName: string;
  catalogIndex: CatalogIndex;
  favorites: MediaItem[];
  continueItems?: WatchHistoryItem[];
  onRetry: () => void;
  onSelectIndex: (idx: number) => void;
  onPlay: (item: MediaItem) => void;
  onDetails?: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
}

/**
 * Hero Showcase matching all 3 attached MEMI.VIP mockups verbatim:
 * - Mobile (< md): Full-bleed edge-to-edge hero with title, gold star rating, genres, crimson "شاهد الآن" & dark frosted "+ قائمتي"
 * - Tablet (md..lg): Split hero — featured cinema card + "تابع المشاهدة" Continue Watching side panel
 * - TV & Desktop (>= lg): Expansive edge-to-edge hero with 4K UHD · HDR · 2026 tags & focused crimson glow CTAs
 */
export function FeaturedShowcase({
  featured,
  activeIdx,
  rotateMs,
  loading,
  error,
  siteName,
  catalogIndex,
  favorites,
  continueItems = [],
  onRetry,
  onSelectIndex,
  onPlay,
  onDetails,
  onToggleFavorite,
}: FeaturedShowcaseProps) {
  const stageRef = useRef<HTMLElement>(null);
  const {scrollYProgress} = useScroll({
    target: stageRef,
    offset: ['start start', 'end start'],
  });
  const smoothScroll = useSpring(scrollYProgress, {stiffness: 120, damping: 28, mass: 0.4});
  const backdropY = useTransform(smoothScroll, [0, 1], [0, 38]);
  const backdropScale = useTransform(smoothScroll, [0, 1], [1, 1.06]);

  const safeIdx =
    featured.length > 0 ? ((activeIdx % featured.length) + featured.length) % featured.length : 0;
  const current = featured[safeIdx];
  const isFav = Boolean(current && favorites.some((f) => f.url === current.url));
  const originLabel = current ? getOriginLabel(resolveItemOrigin(current, catalogIndex)) : '';
  const editionLabel = current ? getEditionLabel(current) : '';
  const typeLabel = current
    ? current.type === 'movie'
      ? 'فيلم'
      : current.type === 'series'
        ? formatEpisodeCount(current.episodeCount, current.seasonCount) || 'مسلسل'
        : current.episodeNumber
          ? `الحلقة ${current.episodeNumber}`
          : 'حلقة جديدة'
    : '';

  const currentYear = current?.releaseYear || current?.globalRating?.year || new Date().getFullYear();
  const currentRating =
    current?.globalRating?.imdbRating ||
    current?.globalRating?.tvmazeRating ||
    (current as (MediaItem & {sourceRating?: number}) | undefined)?.sourceRating ||
    undefined;
  const currentGenres =
    current?.genres && current.genres.length > 0
      ? current.genres.slice(0, 3)
      : current?.globalRating?.genres?.slice(0, 3) || [];

  const metadataItems = [
    currentGenres.length > 0 ? currentGenres.join(' · ') : `مختارات ${siteName}`,
    typeLabel,
    originLabel,
    editionLabel,
    current?.duration,
  ].filter(Boolean);

  if (loading && !current) {
    return (
      <section className="px-0 md:px-5 lg:px-0 pt-0 md:pt-2 lg:pt-0">
        <div className="h-[300px] min-[390px]:h-[325px] sm:h-[360px] md:h-[360px] lg:h-[76vh] lg:max-h-[700px] lg:min-h-[540px] md:rounded-3xl lg:rounded-none bg-[#131118] animate-pulse border border-white/[0.06] lg:border-0" />
      </section>
    );
  }

  if (error && !current) {
    return (
      <section className="px-4 sm:px-5 lg:px-10 py-6">
        <div className="rounded-2xl sm:rounded-3xl noir-surface p-8 sm:p-12 text-center space-y-4">
          <p className="text-sm sm:text-base text-zinc-200 font-semibold">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="tv-focusable btn-cinema-primary min-h-[42px] px-7 rounded-full text-sm cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      </section>
    );
  }

  if (!current) return null;

  const posterSrc = current.widePoster || current.poster;
  const maxDots = Math.min(featured.length, 6);
  const tabletSideLead = continueItems[0];

  return (
    <section
      ref={stageRef}
      aria-label="أبرز المختارات"
      className="relative w-full px-0 md:px-5 lg:px-0 pt-0 md:pt-3 lg:pt-0"
    >
      <div className={tabletSideLead ? 'md:grid md:grid-cols-[minmax(0,1fr)_240px] md:gap-4 lg:block' : ''}>
        {/* Main Hero Canvas — compact proportional height on mobile */}
        <div
          className="relative w-full overflow-hidden rounded-none md:rounded-[26px] lg:rounded-none h-[300px] min-[390px]:h-[325px] sm:h-[360px] md:h-[360px] lg:h-[78vh] lg:min-h-[540px] lg:max-h-[720px] [[data-device=tv]_&]:h-[76vh] [[data-device=tv]_&]:max-h-[700px] md:border md:border-white/[0.1] lg:border-0 md:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)] lg:shadow-none bg-[#0A090C]"
        >
          {/* Full-bleed Parallax Cinema Backdrop */}
          <AnimatePresence mode="wait">
            <motion.div
              key={current.id || current.url}
              initial={{opacity: 0, scale: 1.04}}
              animate={{opacity: 1, scale: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.65, ease: [0.22, 1, 0.36, 1]}}
              style={{y: backdropY, scale: backdropScale}}
              className="absolute inset-0 will-change-transform"
            >
              {posterSrc && (
                <img
                  src={posterSrc}
                  alt={current.title}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  decoding="sync"
                  className="w-full h-full object-cover object-[50%_18%] md:object-[32%_20%] lg:object-[28%_18%]"
                />
              )}
            </motion.div>
          </AnimatePresence>

          {/* Obsidian + subtle crimson cinema scrims */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(270deg, rgba(10,9,12,0.92) 0%, rgba(10,9,12,0.72) 40%, rgba(10,9,12,0.24) 70%, rgba(10,9,12,0.12) 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(10,9,12,0.58) 0%, rgba(10,9,12,0.08) 28%, rgba(10,9,12,0.45) 68%, rgba(10,9,12,0.99) 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-45"
            style={{
              background:
                'radial-gradient(50% 56% at 8% 28%, rgba(255,36,66,0.28), transparent 72%)',
            }}
          />

          {/* Editorial Content Block (Right side in RTL) */}
          <div className="relative z-10 h-full max-w-[1680px] mx-auto px-3.5 sm:px-6 md:px-7 lg:px-12 xl:px-14 flex flex-col justify-end lg:justify-center pb-5 sm:pb-7 lg:pb-16 lg:pt-20">
            <AnimatePresence mode="wait">
              <motion.div
                key={`meta-${current.id || current.url}`}
                initial={{opacity: 0, y: 14}}
                animate={{opacity: 1, y: 0}}
                exit={{opacity: 0, y: -8}}
                transition={{duration: 0.4, ease: [0.16, 1, 0.3, 1]}}
                className="max-w-full sm:max-w-[540px] md:max-w-[480px] lg:max-w-[660px] space-y-2 sm:space-y-3 lg:space-y-4 text-right"
              >
                {/* Compact Quality & Rating Strip */}
                <div className="flex flex-wrap items-center justify-start gap-1.5 sm:gap-2 text-[10px] sm:text-xs font-extrabold">
                  <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded bg-[#F5B700]/20 border border-[#F5B700]/45 text-[#F5B700] font-mono-nums">
                    4K UHD
                  </span>
                  <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded bg-white/[0.1] border border-white/[0.15] text-zinc-100 font-mono-nums">
                    HDR
                  </span>
                  <span className="inline-flex items-center text-zinc-200 font-mono-nums px-0.5">
                    {currentYear}
                  </span>
                  {typeof currentRating === 'number' && currentRating > 0 && (
                    <span
                      dir="ltr"
                      className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded bg-[#0E0D12]/80 border border-[#F5B700]/45 text-[#F5B700] font-mono-nums"
                    >
                      <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-[#F5B700]" />
                      <span>{currentRating.toFixed(1)}</span>
                    </span>
                  )}
                </div>

                {/* Full Zero-Clipping Headline scaled cleanly for every screen */}
                <h1 className="text-[19px] min-[390px]:text-[21px] sm:text-[28px] md:text-[30px] lg:text-[48px] xl:text-[56px] font-extrabold text-white tracking-tight leading-[1.35] pb-0.5 arabic-safe-title drop-shadow-[0_6px_24px_rgba(0,0,0,0.88)] break-words">
                  {current.title}
                </h1>

                {/* Clean Dot-Separated Metadata Line */}
                <p className="text-[11px] sm:text-[13px] lg:text-[15px] font-medium text-zinc-200/90 leading-[1.6] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {metadataItems.map((part, idx) => (
                    <span key={`${part}-${idx}`} className="inline-flex items-center gap-1.5 sm:gap-2">
                      {idx > 0 && (
                        <span className="w-1 h-1 rounded-full bg-[#FF2442] shrink-0" aria-hidden="true" />
                      )}
                      <span>{part}</span>
                    </span>
                  ))}
                </p>

                {/* Primary Crimson #FF2442 CTA + Dark Frosted "+ قائمتي" / Details */}
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-0.5 sm:pt-1">
                  <button
                    type="button"
                    onClick={() => onPlay(current)}
                    className="tv-focusable mimi-cta-primary mimi-play-nudge flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[38px] sm:min-h-[44px] lg:min-h-[48px] px-4 sm:px-7 rounded-xl sm:rounded-full text-[12.5px] sm:text-[14px] lg:text-[15px] cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" />
                    <span>شاهد الآن</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(current)}
                    aria-pressed={isFav}
                    className="tv-focusable flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[38px] sm:min-h-[44px] lg:min-h-[48px] px-4 sm:px-6 rounded-xl sm:rounded-full text-[12.5px] sm:text-[13.5px] lg:text-[14.5px] font-bold text-white/95 hover:text-white transition-colors cursor-pointer bg-[#0E0D12]/72 hover:bg-[#1B1722] border border-white/[0.18] backdrop-blur-md whitespace-nowrap"
                  >
                    {isFav ? (
                      <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FF2442]" />
                    ) : (
                      <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
                    )}
                    <span>{isFav ? 'في قائمتي' : 'قائمتي'}</span>
                  </button>

                  {onDetails && (
                    <button
                      type="button"
                      onClick={() => onDetails(current)}
                      className="hidden md:inline-flex tv-focusable items-center justify-center gap-1.5 min-h-[44px] lg:min-h-[48px] px-4 rounded-xl sm:rounded-full text-[13px] font-bold text-zinc-200 hover:text-white bg-[#0E0D12]/60 hover:bg-[#1B1722] border border-white/[0.14] backdrop-blur-md cursor-pointer whitespace-nowrap"
                    >
                      <Info className="w-4 h-4" />
                      <span>تفاصيل</span>
                    </button>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

        {/* Desktop / TV subtle prev/next edge controls */}
        {featured.length > 1 && (
          <div className="hidden lg:flex items-center gap-2 absolute bottom-8 left-12 z-20">
            <button
              type="button"
              onClick={() => onSelectIndex((safeIdx - 1 + featured.length) % featured.length)}
              aria-label="العمل السابق"
              className="tv-focusable btn-cinema-icon-disc w-10 h-10 rounded-full flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onSelectIndex((safeIdx + 1) % featured.length)}
              aria-label="العمل التالي"
              className="tv-focusable btn-cinema-icon-disc w-10 h-10 rounded-full flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Desktop / TV centered pagination dots along bottom of full-bleed hero */}
        {maxDots > 1 && (
          <div className="hidden lg:flex items-center justify-center gap-2 absolute bottom-8 left-1/2 -translate-x-1/2 z-20">
            {featured.slice(0, maxDots).map((item, idx) => {
              const active = idx === safeIdx % maxDots;
              return (
                <button
                  key={item.id || idx}
                  type="button"
                  onClick={() => onSelectIndex(idx)}
                  aria-label={`عرض ${item.title}`}
                  aria-current={active ? 'true' : undefined}
                  className={`relative h-1.5 rounded-full transition-all duration-300 cursor-pointer overflow-hidden ${
                    active
                      ? 'w-8 bg-[#FF2442]/35 shadow-[0_0_12px_rgba(255,36,66,0.6)]'
                      : 'w-2 bg-white/30 hover:bg-white/60'
                  }`}
                >
                  {active && (
                    <motion.span
                      key={`progress-${safeIdx}`}
                      initial={{scaleX: 0}}
                      animate={{scaleX: 1}}
                      transition={{duration: rotateMs / 1000, ease: 'linear'}}
                      className="absolute inset-0 bg-[#FF2442] origin-right rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tablet-only "تابع المشاهدة" Split Hero Side Panel (matches attached tablet mockup) */}
      {tabletSideLead && (
        <aside className="hidden md:flex lg:hidden flex-col rounded-[26px] bg-[#0E0D12]/90 border border-white/[0.08] p-3.5 h-[360px] overflow-hidden">
          <h3 className="text-sm font-extrabold text-white mb-2.5 px-1">تابع المشاهدة</h3>
          <div className="flex-1 flex flex-col gap-2.5 overflow-y-auto no-scrollbar">
            {continueItems.slice(0, 3).map((item) => {
              const pct =
                item.durationSeconds > 0
                  ? Math.min(100, Math.round((item.progressSeconds / item.durationSeconds) * 100))
                  : 0;
              return (
                <button
                  key={item.url}
                  type="button"
                  onClick={() =>
                    onPlay({
                      id: item.url,
                      title: item.title,
                      url: item.url,
                      poster: item.poster,
                      type: item.type,
                      episodeNumber: item.episodeNumber,
                    })
                  }
                  className="group flex flex-col text-right rounded-xl overflow-hidden bg-[#131118] border border-white/[0.07] hover:border-[#FF2442]/60 transition-colors cursor-pointer shrink-0"
                >
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-black">
                    {item.poster && (
                      <img
                        src={item.poster}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-[50%_20%] group-hover:scale-105 transition-transform duration-300"
                      />
                    )}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A090C]/85 via-transparent to-transparent" />
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="w-8 h-8 rounded-full bg-[#0E0D12]/75 border border-white/25 text-white flex items-center justify-center group-hover:bg-[#FF2442]">
                        <Play className="w-3.5 h-3.5 fill-current mr-0.5" />
                      </span>
                    </span>
                    {pct > 0 && (
                      <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/15">
                        <div className="h-full bg-[#FF2442]" style={{width: `${pct}%`}} />
                      </div>
                    )}
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="text-[11.5px] font-bold text-white line-clamp-2 leading-[1.42] break-words">
                      {item.title}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>
      )}
      </div>

      {/* Mobile & Tablet centered crimson pagination dots below hero */}
      {maxDots > 1 && (
        <div className="flex lg:hidden items-center justify-center gap-2 mt-3">
          {featured.slice(0, maxDots).map((item, idx) => {
            const active = idx === safeIdx % maxDots;
            return (
              <button
                key={item.id || idx}
                type="button"
                onClick={() => onSelectIndex(idx)}
                aria-label={`عرض ${item.title}`}
                aria-current={active ? 'true' : undefined}
                className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                  active
                    ? 'w-6 bg-[#FF2442] shadow-[0_0_10px_rgba(255,36,66,0.7)]'
                    : 'w-1.5 bg-white/25 hover:bg-white/50'
                }`}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
