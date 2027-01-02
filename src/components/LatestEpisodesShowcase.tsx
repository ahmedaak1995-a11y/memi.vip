import {useRef} from 'react';
import {Check, ChevronLeft, ChevronRight, Play} from 'lucide-react';
import type {MediaItem} from '../types.ts';
import type {CatalogIndex} from '../lib/catalogOrganizer.ts';

interface LatestEpisodesShowcaseProps {
  title: string;
  episodes: MediaItem[];
  catalogIndex: CatalogIndex;
  watchedSet: Set<string>;
  onSelect: (item: MediaItem) => void;
  onSeeAll: () => void;
}

/**
 * Clean single-row 16:9 "أحدث الحلقات" shelf matching all 3 attached mockups:
 * - Crimson "جديد" badge in top-left corner
 * - Centered translucent circular play trigger
 * - Glowing electric-crimson border on first/active or focused card
 * - Zero duplicate stacked grids
 */
export function LatestEpisodesShowcase({
  title,
  episodes,
  watchedSet,
  onSelect,
  onSeeAll,
}: LatestEpisodesShowcaseProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const items = episodes.slice(0, 18);

  if (items.length === 0) return null;

  const scrollByAmount = (direction: 'next' | 'prev') => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(300, el.clientWidth * 0.78);
    el.scrollBy({left: direction === 'next' ? -distance : distance, behavior: 'smooth'});
  };

  return (
    <section className="max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-10 xl:px-12 space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="text-[17px] sm:text-[21px] lg:text-[24px] font-extrabold text-white tracking-tight arabic-safe-title whitespace-nowrap">
            {title || 'أحدث الحلقات'}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden lg:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollByAmount('prev')}
              aria-label="السابق"
              className="tv-focusable btn-cinema-icon-disc w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount('next')}
              aria-label="التالي"
              className="tv-focusable btn-cinema-icon-disc w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={onSeeAll}
            className="tv-focusable inline-flex items-center gap-1 text-xs sm:text-[13px] font-bold text-[#ff6b86] hover:text-[#ff99ac] transition-colors cursor-pointer px-1.5 py-1 rounded-lg"
          >
            <span>عرض الكل</span>
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        data-tv-row="true"
        className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-2 snap-x snap-mandatory scroll-smooth"
      >
        {items.map((ep, idx) => {
          const isLead = idx === 0;
          const isWatched = watchedSet.has(ep.url);
          const imgSrc = ep.widePoster || ep.poster;

          return (
            <button
              key={ep.id || `${ep.url}-${idx}`}
              type="button"
              onClick={() => onSelect(ep)}
              className="tv-focusable mimi-tv-focus-card group snap-start shrink-0 w-[228px] sm:w-[272px] lg:w-[300px] [[data-device=tv]_&]:w-[320px] text-right cursor-pointer rounded-2xl focus-visible:outline-none"
            >
              <div
                className={`relative aspect-[16/9] rounded-2xl overflow-hidden bg-[#131118] transition-all duration-300 ${
                  isLead
                    ? 'border-[1.5px] border-[#FF2442]/85 shadow-[0_12px_28px_-10px_rgba(255,36,66,0.55)]'
                    : 'border border-white/[0.08] group-hover:border-[#FF2442]/80 group-hover:shadow-[0_12px_28px_-10px_rgba(255,36,66,0.42)]'
                }`}
              >
                {imgSrc && (
                  <>
                    <img
                      src={imgSrc}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      loading={idx < 4 ? 'eager' : 'lazy'}
                      decoding="async"
                      className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-45 brightness-75"
                    />
                    <img
                      src={imgSrc}
                      alt={ep.title}
                      referrerPolicy="no-referrer"
                      loading={idx < 4 ? 'eager' : 'lazy'}
                      decoding="async"
                      className="relative w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </>
                )}

                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A090C]/90 via-[#0A090C]/12 to-transparent" />

                <span className="absolute top-2.5 left-2.5 inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#FF2442] text-white text-[10.5px] font-extrabold shadow-[0_4px_12px_rgba(255,36,66,0.55)]">
                  جديد
                </span>

                {isWatched && (
                  <span
                    title="تمت المشاهدة"
                    className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-[#0A090C]/85 border border-white/20 text-[#FF2442] flex items-center justify-center"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}

                <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#0E0D12]/72 border border-white/25 backdrop-blur-md text-white flex items-center justify-center shadow-[0_8px_20px_rgba(0,0,0,0.65)] transition-transform duration-200 group-hover:scale-110 group-hover:bg-[#FF2442] group-hover:border-[#ff8fa3]">
                    <Play className="w-4 h-4 fill-current mr-0.5" />
                  </span>
                </span>

                <div className="hidden lg:block absolute inset-x-0 bottom-0 p-3 pt-7 text-right">
                  <p className="text-[12.5px] font-bold text-white leading-[1.48] break-words arabic-safe-title drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
                    {ep.episodeNumber ? `الحلقة ${ep.episodeNumber} • ` : ''}
                    {ep.title}
                  </p>
                </div>
              </div>

              <p className="lg:hidden mt-2 text-[12px] sm:text-[12.5px] font-semibold text-zinc-100 group-hover:text-white leading-[1.48] pb-0.5 break-words arabic-safe-title">
                {ep.episodeNumber ? `الحلقة ${ep.episodeNumber} • ` : ''}
                {ep.title}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
