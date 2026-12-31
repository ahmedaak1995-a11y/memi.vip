import {useRef} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {MediaItem} from '../types.ts';
import {MediaCard} from './MediaCard.tsx';
import {
  getEditionLabel,
  getOriginLabel,
  resolveItemOrigin,
  type CatalogIndex,
} from '../lib/catalogOrganizer.ts';

interface CarouselRowProps {
  title: string;
  subtitle?: string;
  items: MediaItem[];
  onSelect: (item: MediaItem) => void;
  onSeeAll?: () => void;
  seeAllLabel?: string;
  cardSize?: 'default' | 'compact' | 'wide';
  watchedSet?: Set<string>;
  onToggleWatched?: (item: MediaItem) => void;
  numbered?: boolean;
  hideBadge?: boolean;
  sectionId?: string;
  progressMap?: Record<string, number>;
  catalogIndex?: CatalogIndex;
  fixedOriginLabel?: string;
  countLabel?: string;
}

export function CarouselRow({
  title,
  items,
  onSelect,
  onSeeAll,
  seeAllLabel = 'عرض الكل',
  cardSize = 'default',
  watchedSet,
  onToggleWatched,
  numbered = false,
  hideBadge = false,
  sectionId,
  progressMap,
  catalogIndex,
  fixedOriginLabel,
  countLabel,
}: CarouselRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  if (!items || items.length === 0) return null;

  const isWide = !numbered && cardSize === 'wide';

  const scrollByAmount = (direction: 'next' | 'prev') => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(300, el.clientWidth * 0.78);
    el.scrollBy({
      left: direction === 'next' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  return (
    <section id={sectionId} className="space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="text-[17px] sm:text-[21px] lg:text-[24px] font-extrabold text-white tracking-tight arabic-safe-title whitespace-nowrap">
            {title}
          </h2>
          {countLabel && (
            <span className="text-xs font-mono-nums text-[#ff8fa3]/85 shrink-0">{countLabel}</span>
          )}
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
          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="tv-focusable inline-flex items-center gap-1 text-xs sm:text-[13px] font-bold text-[#ff6b86] hover:text-[#ff99ac] transition-colors cursor-pointer px-1.5 py-1 rounded-lg"
            >
              <span>{seeAllLabel}</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={scrollerRef}
        data-tv-row="true"
        className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-2 snap-x snap-mandatory scroll-smooth"
      >
        {items.map((item, idx) => {
          const originLabel =
            fixedOriginLabel ||
            (catalogIndex ? getOriginLabel(resolveItemOrigin(item, catalogIndex)) : undefined);
          return (
            <div
              key={item.id || `${item.url}-${idx}`}
              className={`snap-start shrink-0 ${
                isWide
                  ? 'w-[228px] sm:w-[272px] lg:w-[300px] [[data-device=tv]_&]:w-[320px]'
                  : 'w-[140px] sm:w-[164px] lg:w-[184px] [[data-device=tv]_&]:w-[200px]'
              }`}
            >
              <MediaCard
                item={item}
                onSelect={onSelect}
                size={isWide ? 'wide' : 'default'}
                index={idx}
                isWatched={watchedSet?.has(item.url)}
                onToggleWatched={onToggleWatched}
                hideBadge={hideBadge}
                rank={numbered ? idx + 1 : undefined}
                progressPct={progressMap?.[item.url]}
                originLabel={originLabel}
                editionLabel={getEditionLabel(item)}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
