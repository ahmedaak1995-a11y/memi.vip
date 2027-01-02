import {useState} from 'react';
import {Check, Film, Play, Star} from 'lucide-react';
import type {MediaItem} from '../types.ts';
import {formatEpisodeCount} from '../lib/formatters.ts';

interface MediaCardProps {
  item: MediaItem;
  onSelect: (item: MediaItem) => void;
  size?: 'default' | 'compact' | 'wide';
  index?: number;
  isWatched?: boolean;
  onToggleWatched?: (item: MediaItem) => void;
  hideBadge?: boolean;
  rank?: number;
  progressPct?: number;
  originLabel?: string;
  editionLabel?: string;
}

export function MediaCard({
  item,
  onSelect,
  size = 'default',
  isWatched = false,
  hideBadge = false,
  rank,
  progressPct,
  originLabel,
  editionLabel,
}: MediaCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const isWide = size === 'wide';
  const imgSrc = isWide ? item.widePoster || item.poster : item.poster;

  const cleanBadge =
    !hideBadge && item.badge && !/^\d+\s*حلقة$/i.test(item.badge) ? item.badge : undefined;
  const globalScore =
    item.globalRating?.imdbRating ||
    item.globalRating?.tvmazeRating ||
    (typeof item.imdbRating === 'number' && Number.isFinite(item.imdbRating) ? item.imdbRating : undefined);
  const globalSource = item.globalRating?.imdbRating
    ? 'IMDb'
    : item.globalRating?.tvmazeRating
      ? 'TVMaze'
      : '';
  const rawRating = (item as MediaItem & {rating?: number | string; sourceRating?: number}).sourceRating
    ?? (item as MediaItem & {rating?: number | string}).rating;
  const ratingText =
    typeof globalScore === 'number' && Number.isFinite(globalScore) && globalScore > 0
      ? globalScore.toFixed(1)
      : typeof rawRating === 'number' && Number.isFinite(rawRating) && rawRating > 0
        ? rawRating.toFixed(1)
        : typeof rawRating === 'string' && rawRating.trim()
          ? rawRating.trim()
          : '';

  const displayYear =
    item.releaseYear ||
    item.globalRating?.year ||
    (() => {
      const m = item.title.match(/\b(20[0-2]\d|19[7-9]\d)\b/);
      return m ? parseInt(m[1], 10) : undefined;
    })();

  const primaryGenre = item.genres && item.genres.length > 0 ? item.genres[0] : undefined;

  const subtitle = isWide
    ? [
        item.type === 'movie' ? 'فيلم' : primaryGenre || originLabel,
        displayYear ? String(displayYear) : undefined,
        item.duration || editionLabel,
      ]
        .filter(Boolean)
        .join(' • ')
    : [
        item.type === 'series'
          ? formatEpisodeCount(item.episodeCount, item.seasonCount) || primaryGenre || 'مسلسل'
          : primaryGenre || originLabel || (item.type === 'movie' ? 'فيلم' : 'حلقة'),
        displayYear ? String(displayYear) : undefined,
      ]
        .filter(Boolean)
        .join(' • ');

  if (isWide) {
    return (
      <button
        type="button"
        onClick={() => onSelect(item)}
        className="card-noir mimi-tv-focus-card tv-focusable group block w-full text-right cursor-pointer rounded-2xl focus-visible:outline-none"
      >
        <div className="relative aspect-[16/9] rounded-2xl overflow-hidden bg-[#131118] border border-white/[0.08] group-hover:border-[#FF2442]/80 group-hover:shadow-[0_12px_28px_-10px_rgba(255,36,66,0.42)] transition-all duration-300">
          {imgSrc && !imgFailed ? (
            <>
              <img
                src={imgSrc}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                loading="lazy"
                decoding="async"
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-45 brightness-75"
              />
              <img
                src={imgSrc}
                alt={item.title}
                referrerPolicy="no-referrer"
                loading="lazy"
                decoding="async"
                onError={() => setImgFailed(true)}
                className="relative w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.03]"
              />
            </>
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#18141f] text-zinc-600">
              <Film className="w-8 h-8" />
            </div>
          )}

          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A090C]/90 via-[#0A090C]/16 to-transparent" />

          {!hideBadge && (
            <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-[#0E0D12]/85 border border-white/15 text-[#F5B700] text-[10px] font-bold backdrop-blur-sm">
              {cleanBadge || (item.type === 'movie' ? '4K UHD' : 'جديد')}
            </span>
          )}

          {ratingText && !isWatched && (
            <span
              dir="ltr"
              className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#0E0D12]/88 border border-[#F5B700]/45 text-[10px] font-extrabold text-[#F5B700] backdrop-blur-sm font-mono-nums shadow-md"
            >
              <Star className="w-2.5 h-2.5 fill-[#F5B700]" />
              <span>{ratingText}</span>
            </span>
          )}

          {isWatched && (
            <span
              title="تمت المشاهدة"
              className="absolute top-2.5 left-2.5 w-6 h-6 rounded-full bg-[#0A090C]/85 border border-white/20 text-[#FF2442] flex items-center justify-center"
            >
              <Check className="w-3.5 h-3.5" />
            </span>
          )}

          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="w-10 h-10 rounded-full bg-[#0E0D12]/72 border border-white/25 backdrop-blur-md text-white flex items-center justify-center transition-all duration-200 group-hover:scale-110 group-hover:bg-[#FF2442] group-hover:border-[#ff8fa3]">
              <Play className="w-3.5 h-3.5 fill-current mr-0.5" />
            </span>
          </span>

          {typeof progressPct === 'number' && progressPct > 0 && (
            <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/15">
              <div
                className="h-full bg-[#FF2442]"
                style={{width: `${Math.min(100, progressPct)}%`}}
              />
            </div>
          )}
        </div>

        <div className="mt-2 space-y-0.5 px-0.5">
          <p className="text-[12px] sm:text-[13px] lg:text-[13.5px] font-bold text-white/95 group-hover:text-white leading-[1.48] pb-0.5 break-words arabic-safe-title">
            {item.title}
          </p>
          {subtitle && (
            <p className="text-[10.5px] sm:text-[11px] text-zinc-400 leading-[1.45] break-words">{subtitle}</p>
          )}
        </div>
      </button>
    );
  }

  // Portrait 2:3 Series / Catalog Card matching mobile & tablet mockups
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="card-noir mimi-tv-focus-card tv-focusable group block w-full text-right cursor-pointer rounded-2xl focus-visible:outline-none"
    >
      <div className="relative aspect-[2/3] rounded-2xl overflow-hidden bg-[#131118] border border-white/[0.08] group-hover:border-[#FF2442]/80 group-hover:shadow-[0_14px_30px_-12px_rgba(255,36,66,0.45)] transition-all duration-300">
        {imgSrc && !imgFailed ? (
          <>
            <img
              src={imgSrc}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
              className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-45 brightness-75"
            />
            <img
              src={imgSrc}
              alt={item.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="relative w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.03]"
            />
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#18141f] text-zinc-600">
            <Film className="w-8 h-8" />
          </div>
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A090C]/94 via-transparent to-[#0A090C]/28" />

        {ratingText && (
          <span
            dir="ltr"
            title={globalSource ? `تقييم ${globalSource}` : 'التقييم'}
            className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0E0D12]/88 border border-[#F5B700]/45 text-[10px] font-extrabold text-[#F5B700] backdrop-blur-sm font-mono-nums shadow-[0_6px_16px_-6px_rgba(0,0,0,0.9)]"
          >
            {globalSource === 'IMDb' ? (
              <span className="text-[8.5px] font-black tracking-tight px-1 py-px rounded-[3px] bg-[#F5B700] text-[#0A090C] leading-none">
                IMDb
              </span>
            ) : (
              <Star className="w-2.5 h-2.5 fill-[#F5B700]" />
            )}
            <span>{ratingText}</span>
          </span>
        )}

        {!hideBadge && (item.type === 'series' || cleanBadge) && (
          <span className="absolute top-2.5 left-2.5 inline-flex items-center px-2 py-0.5 rounded-md bg-[#FF2442] text-white text-[10px] font-extrabold shadow-[0_4px_12px_rgba(255,36,66,0.52)]">
            {cleanBadge || 'حصري'}
          </span>
        )}

        {typeof rank === 'number' && (
          <span
            dir="ltr"
            className="mimi-rank-num absolute bottom-1.5 left-2 text-[36px] sm:text-[42px] pointer-events-none select-none"
          >
            {rank}
          </span>
        )}

        {isWatched && (
          <span
            title="تمت المشاهدة"
            className="absolute bottom-2.5 right-2.5 w-6 h-6 rounded-full bg-[#0A090C]/85 border border-white/20 text-[#FF2442] flex items-center justify-center"
          >
            <Check className="w-3.5 h-3.5" />
          </span>
        )}

        <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
          <span className="w-11 h-11 rounded-full bg-[#FF2442] text-white flex items-center justify-center shadow-[0_8px_24px_rgba(255,36,66,0.65)]">
            <Play className="w-4 h-4 fill-current mr-0.5" />
          </span>
        </span>

        {typeof progressPct === 'number' && progressPct > 0 && (
          <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/15">
            <div
              className="h-full bg-[#FF2442]"
              style={{width: `${Math.min(100, progressPct)}%`}}
            />
          </div>
        )}
      </div>

      <div className="mt-2 space-y-0.5 px-0.5 text-center sm:text-right">
        <p className="text-[12px] sm:text-[13px] lg:text-[13.5px] font-bold text-white/95 group-hover:text-white leading-[1.48] pb-0.5 break-words arabic-safe-title">
          {item.title}
        </p>
        {subtitle && (
          <p className="text-[10.5px] sm:text-[11px] text-zinc-400 leading-[1.45] break-words">{subtitle}</p>
        )}
      </div>
    </button>
  );
}
