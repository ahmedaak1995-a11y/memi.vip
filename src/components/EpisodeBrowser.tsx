import {useEffect, useMemo, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  CheckCircle2,
  Grid3X3,
  LayoutGrid,
  List,
  Play,
  Search,
  X,
} from 'lucide-react';
import type {MediaItem, SeriesSeason} from '../types.ts';

type EpisodeViewMode = 'list' | 'grid' | 'numbers';

interface EpisodeBrowserProps {
  seasons: SeriesSeason[];
  selectedSeasonNum: number;
  onSeasonChange: (seasonNum: number) => void;
  watchedUrlSet: Set<string>;
  currentUrl?: string;
  seriesUrl?: string;
  fallbackPoster?: string;
  onSelectEpisode: (ep: MediaItem) => void;
  onToggleWatched?: (ep: MediaItem, seriesUrl?: string) => void;
  compact?: boolean;
  defaultMode?: EpisodeViewMode;
  heading?: string;
}

const CHUNK_SIZE = 30;
const CHUNK_THRESHOLD = 36;

function PlayingBars({className = ''}: {className?: string}) {
  return (
    <span className={`mimi-eq-bars ${className}`} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

export function EpisodeBrowser({
  seasons,
  selectedSeasonNum,
  onSeasonChange,
  watchedUrlSet,
  currentUrl,
  seriesUrl,
  fallbackPoster,
  onSelectEpisode,
  onToggleWatched,
  compact = false,
  defaultMode,
  heading,
}: EpisodeBrowserProps) {
  const safeSeasons = useMemo<SeriesSeason[]>(
    () => (seasons.length > 0 ? seasons : []),
    [seasons],
  );
  const hasMultipleSeasons = safeSeasons.length > 1;
  const activeSeason =
    safeSeasons.find((s) => s.number === selectedSeasonNum) || safeSeasons[0];

  const [viewMode, setViewMode] = useState<EpisodeViewMode>(
    defaultMode ||
      (compact
        ? 'list'
        : activeSeason && activeSeason.episodes.length > 60
          ? 'numbers'
          : 'grid'),
  );
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [query, setQuery] = useState('');
  const [activeChunk, setActiveChunk] = useState(0);

  const seasonIdKey = activeSeason ? `${activeSeason.number}:${activeSeason.episodes.length}` : '0:0';

  const watchedCount = useMemo(() => {
    if (!activeSeason) return 0;
    return activeSeason.episodes.filter((ep) => watchedUrlSet.has(ep.url)).length;
  }, [activeSeason, watchedUrlSet]);

  const progressPct =
    activeSeason && activeSeason.episodes.length > 0
      ? Math.round((watchedCount / activeSeason.episodes.length) * 100)
      : 0;

  const sortedEpisodes = useMemo(() => {
    if (!activeSeason) return [];
    const base = [...activeSeason.episodes];
    if (sortOrder === 'desc') {
      base.reverse();
    }
    return base;
  }, [activeSeason, sortOrder]);

  const isSearching = query.trim().length > 0;
  const useChunks = !isSearching && sortedEpisodes.length > CHUNK_THRESHOLD;

  const chunks = useMemo(() => {
    if (!useChunks) return [];
    const out: Array<{index: number; start: number; end: number; label: string; episodes: MediaItem[]}> = [];
    for (let i = 0; i < sortedEpisodes.length; i += CHUNK_SIZE) {
      const slice = sortedEpisodes.slice(i, i + CHUNK_SIZE);
      const firstNum = slice[0]?.episodeNumber ?? (sortOrder === 'desc' ? sortedEpisodes.length - i : i + 1);
      const lastEp = slice[slice.length - 1];
      const lastNum =
        lastEp?.episodeNumber ??
        (sortOrder === 'desc'
          ? Math.max(1, sortedEpisodes.length - (i + slice.length - 1))
          : i + slice.length);
      out.push({
        index: out.length,
        start: i,
        end: i + slice.length,
        label: sortOrder === 'desc' ? `${firstNum}–${lastNum}` : `${firstNum}–${lastNum}`,
        episodes: slice,
      });
    }
    return out;
  }, [useChunks, sortedEpisodes, sortOrder]);

  // Reset chunk when season or sort order changes, jumping to the chunk containing currentUrl if present
  useEffect(() => {
    if (!useChunks) {
      setActiveChunk(0);
      return;
    }
    if (currentUrl) {
      const idx = sortedEpisodes.findIndex((ep) => ep.url === currentUrl);
      if (idx >= 0) {
        setActiveChunk(Math.floor(idx / CHUNK_SIZE));
        return;
      }
    }
    setActiveChunk(0);
  }, [seasonIdKey, sortOrder, useChunks, currentUrl]);

  const safeChunkIdx = chunks.length > 0 ? Math.min(activeChunk, chunks.length - 1) : 0;

  const visibleEpisodes = useMemo(() => {
    if (!activeSeason) return [];
    const trimmed = query.trim().toLowerCase();
    if (trimmed) {
      return sortedEpisodes.filter((ep, idx) => {
        const epNum = String(ep.episodeNumber ?? idx + 1);
        return (
          epNum.includes(trimmed) ||
          (ep.title || '').toLowerCase().includes(trimmed)
        );
      });
    }
    if (useChunks && chunks[safeChunkIdx]) {
      return chunks[safeChunkIdx].episodes;
    }
    return sortedEpisodes;
  }, [activeSeason, query, sortedEpisodes, useChunks, chunks, safeChunkIdx]);

  if (!activeSeason || activeSeason.episodes.length === 0) {
    return null;
  }

  const seasonTabIdPrefix = compact ? 'compact-season' : 'full-season';
  const modeLayoutKey = compact ? 'compact-ep-mode' : 'full-ep-mode';

  const getDisplayNumber = (ep: MediaItem, visibleIdx: number) => {
    if (ep.episodeNumber) return ep.episodeNumber;
    const baseOffset = useChunks ? safeChunkIdx * CHUNK_SIZE : 0;
    return sortOrder === 'desc'
      ? Math.max(1, activeSeason.episodes.length - (baseOffset + visibleIdx))
      : baseOffset + visibleIdx + 1;
  };

  return (
    <section
      aria-label={heading || 'قائمة الحلقات'}
      className={
        compact
          ? 'rounded-2xl bg-[#11161d]/95 border border-white/[0.08] overflow-hidden flex flex-col shadow-[0_20px_50px_-24px_rgba(0,0,0,0.85)]'
          : 'rounded-2xl bg-[#11161d]/75 border border-white/[0.07] p-4 sm:p-5 lg:p-6 space-y-5 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.8)]'
      }
    >
      {/* Header + Progress */}
      <div
        className={
          compact
            ? 'p-4 pb-3 border-b border-white/[0.07] space-y-3 bg-gradient-to-l from-[#ff1f4b]/[0.06] via-transparent to-transparent'
            : 'flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-4'
        }
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <h2
              className={
                compact
                  ? 'text-[15px] font-bold text-white flex items-center gap-2'
                  : 'text-xl sm:text-2xl font-bold text-white leading-tight flex items-center gap-2.5'
              }
            >
              <span
                aria-hidden="true"
                className={`inline-block rounded-full bg-gradient-to-b from-[#ffb3c1] to-[#be123c] shrink-0 ${
                  compact ? 'w-1 h-4' : 'w-1.5 h-6'
                }`}
              />
              <span className="truncate">
                {heading || (hasMultipleSeasons ? `حلقات ${activeSeason.label}` : 'الحلقات')}
              </span>
            </h2>
            {compact && (
              <span className="text-[11px] font-semibold text-zinc-300 font-mono-nums px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.07]">
                {activeSeason.episodes.length} حلقة
              </span>
            )}
          </div>
          {!compact && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-zinc-400 font-mono-nums pr-4">
              <span>{activeSeason.episodes.length} حلقة</span>
              {hasMultipleSeasons && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span>{safeSeasons.length} مواسم</span>
                </>
              )}
              {watchedCount > 0 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-emerald-400 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    شاهدت {watchedCount}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Sleek Watched Progress */}
        <div className={compact ? 'space-y-1.5' : 'w-full md:w-64 space-y-1.5'}>
          <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400 font-mono-nums">
            <span>تقدّم المشاهدة</span>
            <span className={watchedCount > 0 ? 'text-[#f5c451]' : 'text-zinc-500'}>
              {watchedCount}/{activeSeason.episodes.length} ({progressPct}%)
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-gradient-to-l from-[#ff4d6d] via-[#ff1f4b] to-[#be123c]"
              initial={false}
              animate={{width: `${progressPct}%`}}
              transition={{duration: 0.45, ease: [0.16, 1, 0.3, 1]}}
            />
          </div>
        </div>
      </div>

      {/* Multi-Season Segmented Switcher with Animated layoutId Indicator */}
      {hasMultipleSeasons && (
        <div
          role="tablist"
          aria-label="اختيار الموسم"
          className={`flex items-center gap-1.5 overflow-x-auto no-scrollbar ${
            compact
              ? 'px-4 py-2 border-b border-white/[0.06] bg-[#060305]/80'
              : 'border-b border-white/[0.07] pb-1'
          }`}
        >
          {safeSeasons.map((season) => {
            const isActive = activeSeason.number === season.number;
            const sWatched = season.episodes.filter((ep) => watchedUrlSet.has(ep.url)).length;
            return (
              <button
                key={season.number}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => {
                  onSeasonChange(season.number);
                  setQuery('');
                }}
                className={`tv-focusable mimi-icon-btn relative shrink-0 min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId={`${seasonTabIdPrefix}-pill`}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-white/[0.07] border border-white/[0.12]"
                    transition={{type: 'spring', stiffness: 420, damping: 34}}
                  />
                )}
                <span className="relative z-10">{season.label}</span>
                <span
                  className={`relative z-10 mr-2 text-[11px] font-mono-nums ${
                    isActive ? 'text-[#f5c451]' : 'text-zinc-500'
                  }`}
                >
                  {sWatched > 0 ? `${sWatched}/${season.episodes.length}` : season.episodes.length}
                </span>
                {isActive && (
                  <motion.span
                    layoutId={`${seasonTabIdPrefix}-underline`}
                    aria-hidden="true"
                    className="absolute inset-x-3 bottom-0 h-[2.5px] bg-[#ff1f4b] rounded-full shadow-[0_0_12px_rgba(255,31,75,0.75)]"
                    transition={{type: 'spring', stiffness: 460, damping: 36}}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Episode Toolbar: Search/Jump + Sort + Animated View Mode */}
      <div
        className={`flex flex-wrap items-center gap-2.5 ${
          compact ? 'px-4 pt-3' : ''
        }`}
      >
        <div className="relative flex-1 min-w-[150px] group">
          <Search className="w-3.5 h-3.5 text-zinc-500 group-focus-within:text-[#ff1f4b] transition-colors absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث برقم الحلقة أو العنوان..."
            aria-label="تصفية الحلقات"
            className="w-full h-10 pr-10 pl-8 rounded-xl bg-[#060305] border border-white/[0.09] focus:border-[#ff1f4b] focus:bg-[#1a0b12] focus:outline-none text-xs sm:text-sm text-white placeholder:text-zinc-500 transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="مسح البحث"
              className="mimi-icon-btn absolute left-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Sort Toggle */}
        <button
          type="button"
          onClick={() => setSortOrder((s) => (s === 'asc' ? 'desc' : 'asc'))}
          title={sortOrder === 'asc' ? 'الأقدم أولاً' : 'الأحدث أولاً'}
          className="tv-focusable mimi-icon-btn inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#060305] border border-white/[0.09] hover:border-white/25 text-xs font-semibold text-zinc-200 whitespace-nowrap cursor-pointer transition-colors"
        >
          {sortOrder === 'asc' ? (
            <>
              <ArrowUpNarrowWide className="w-3.5 h-3.5 text-zinc-400" />
              <span className="hidden sm:inline">الأقدم أولاً</span>
            </>
          ) : (
            <>
              <ArrowDownWideNarrow className="w-3.5 h-3.5 text-[#ff1f4b]" />
              <span className="hidden sm:inline">الأحدث أولاً</span>
            </>
          )}
        </button>

        {/* Animated View Mode Switcher */}
        <div
          role="group"
          aria-label="طريقة عرض الحلقات"
          className="inline-flex items-center rounded-xl bg-[#060305] border border-white/[0.09] p-1 gap-0.5"
        >
          {(
            [
              {id: 'grid', label: 'شبكة', icon: LayoutGrid},
              {id: 'list', label: 'قائمة', icon: List},
              {id: 'numbers', label: 'أرقام', icon: Grid3X3},
            ] as const
          ).map((mode) => {
            const Icon = mode.icon;
            const active = viewMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={active}
                onClick={() => setViewMode(mode.id)}
                title={mode.label}
                className={`tv-focusable mimi-icon-btn relative inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#08090c] font-bold' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`${modeLayoutKey}-bg`}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-[#ff1f4b] shadow-[0_4px_14px_-2px_rgba(255,31,75,0.6)]"
                    transition={{type: 'spring', stiffness: 450, damping: 34}}
                  />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10" />
                {!compact && <span className="hidden sm:inline relative z-10">{mode.label}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Range Chunk Pills for Large Series (e.g. 174 or 427 episodes) */}
      {useChunks && chunks.length > 1 && (
        <div
          role="tablist"
          aria-label="نطاق الحلقات"
          className={`flex items-center gap-1.5 overflow-x-auto no-scrollbar ${
            compact ? 'px-4 pt-2.5' : ''
          }`}
        >
          {chunks.map((chunk) => {
            const active = chunk.index === safeChunkIdx;
            const hasCurrent = Boolean(
              currentUrl && chunk.episodes.some((ep) => ep.url === currentUrl),
            );
            return (
              <button
                key={`${sortOrder}-${chunk.index}`}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveChunk(chunk.index)}
                className={`tv-focusable relative shrink-0 h-8 px-3 rounded-lg font-mono-nums text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#ff1f4b]/18 border-[#ff1f4b]/60 text-white shadow-[0_0_14px_-4px_rgba(255,31,75,0.65)]'
                    : 'bg-[#1a0b12] border-white/[0.07] text-zinc-400 hover:text-white hover:border-white/20'
                }`}
              >
                {hasCurrent && (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-[#ff1f4b]"
                  />
                )}
                <span>{chunk.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Episodes Container */}
      <div
        className={
          compact
            ? 'p-4 pt-3 max-h-[540px] overflow-y-auto no-scrollbar'
            : ''
        }
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={`${seasonIdKey}-${viewMode}-${sortOrder}-${useChunks ? safeChunkIdx : 'all'}-${isSearching ? 's' : 'b'}`}
            initial={{opacity: 0, y: 8}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -6}}
            transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
          >
            {visibleEpisodes.length === 0 ? (
              <div className="py-12 text-center space-y-2 rounded-xl bg-[#060305]/60 border border-dashed border-white/[0.09]">
                <Search className="w-5 h-5 text-zinc-500 mx-auto" />
                <p className="text-xs sm:text-sm text-zinc-400">
                  لا توجد حلقات مطابقة للبحث «{query}»
                </p>
              </div>
            ) : viewMode === 'numbers' ? (
              <div
                className={
                  compact
                    ? 'grid grid-cols-4 sm:grid-cols-6 xl:grid-cols-4 gap-2'
                    : 'grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2.5'
                }
              >
                {visibleEpisodes.map((ep, idx) => {
                  const isCurrent = Boolean(currentUrl && ep.url === currentUrl);
                  const isWatched = watchedUrlSet.has(ep.url);
                  const displayNum = getDisplayNumber(ep, idx);
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => onSelectEpisode(ep)}
                      title={ep.title}
                      className={`tv-focusable group relative min-h-[50px] rounded-xl border font-mono-nums text-sm font-bold flex items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer ${
                        isCurrent
                          ? 'bg-gradient-to-b from-[#ff4d6d] to-[#be123c] border-[#f5cb75] text-[#060305] font-extrabold shadow-[0_8px_22px_-6px_rgba(255,31,75,0.45)] scale-[1.02]'
                          : isWatched
                            ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/20 hover:border-emerald-400/50'
                            : 'bg-[#1a0b12] border-white/[0.08] text-zinc-200 hover:bg-[#1f2835] hover:border-[#ff1f4b]/50 hover:text-white hover:-translate-y-0.5'
                      }`}
                    >
                      {isCurrent ? (
                        <PlayingBars className="h-3" />
                      ) : null}
                      <span>{displayNum}</span>
                      {isWatched && !isCurrent && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : viewMode === 'grid' ? (
              <div
                className={
                  compact
                    ? 'grid grid-cols-2 gap-3'
                    : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4'
                }
              >
                {visibleEpisodes.map((ep, idx) => {
                  const isCurrent = Boolean(currentUrl && ep.url === currentUrl);
                  const isWatched = watchedUrlSet.has(ep.url);
                  const epNum = getDisplayNumber(ep, idx);
                  const thumb = ep.widePoster || ep.poster || fallbackPoster;
                  const epLabel = `الحلقة ${epNum}`;
                  return (
                    <article
                      key={ep.id}
                      className={`card-noir group rounded-2xl p-2 bg-[#1a0b12]/85 border transition-all duration-250 flex flex-col gap-2 min-w-0 ${
                        isCurrent
                          ? 'border-[#ff1f4b]/80 shadow-[0_0_0_1px_rgba(255,31,75,0.45),0_14px_30px_-14px_rgba(255,31,75,0.65)]'
                          : 'border-white/[0.06] hover:border-white/[0.16] hover:bg-[#1e1e28]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectEpisode(ep)}
                        className="tv-focusable relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#060305] cursor-pointer"
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={ep.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-108"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-zinc-600 font-mono-nums text-xl font-bold bg-[#11161d]">
                            {epNum}
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-[#060305]/90 via-transparent to-black/25 opacity-85 group-hover:opacity-100 transition-opacity" />

                        {/* Crisp Episode Number Badge */}
                        <span
                          className={`absolute top-2 right-2 px-2 py-0.5 rounded-md text-[11px] font-bold font-mono-nums backdrop-blur-md border ${
                            isCurrent
                              ? 'bg-[#ff1f4b] border-[#ff4d6d] text-[#060305]'
                              : 'bg-black/65 border-white/15 text-zinc-100'
                          }`}
                        >
                          ح {epNum}
                        </span>

                        {isWatched && !isCurrent && (
                          <span className="absolute top-2 left-2 text-emerald-400 bg-black/70 border border-emerald-500/30 rounded-full p-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </span>
                        )}

                        {/* Hover / Active Center Play Orb */}
                        <span
                          className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${
                            isCurrent
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100'
                          }`}
                        >
                          <span
                            className={`w-10 h-10 rounded-full flex items-center justify-center border shadow-xl transition-transform duration-200 group-hover:scale-110 ${
                              isCurrent
                                ? 'bg-[#ff1f4b] border-[#ff4d6d] text-[#060305]'
                                : 'bg-black/70 border-white/30 text-white backdrop-blur-md'
                            }`}
                          >
                            {isCurrent ? (
                              <PlayingBars className="h-3.5" />
                            ) : (
                              <Play className="w-4 h-4 fill-current mr-[-1px]" />
                            )}
                          </span>
                        </span>

                        {isCurrent && (
                          <span className="absolute bottom-2 right-2 text-[10px] font-extrabold bg-[#ff1f4b] text-white px-2 py-0.5 rounded-md shadow">
                            تعمل الآن
                          </span>
                        )}
                      </button>

                      <div className="flex items-start justify-between gap-1.5 px-0.5 pb-0.5">
                        <button
                          type="button"
                          onClick={() => onSelectEpisode(ep)}
                          className="text-right min-w-0 flex-1 cursor-pointer"
                        >
                          <p
                            className={`text-xs sm:text-[13px] font-bold leading-[1.45] pb-0.5 break-words ${
                              isCurrent
                                ? 'text-[#ff6b86]'
                                : isWatched
                                  ? 'text-emerald-200'
                                  : 'text-zinc-100 group-hover:text-white'
                            }`}
                          >
                            {epLabel}
                          </p>
                          {ep.title && ep.title !== epLabel && (
                            <p className="text-[11px] text-zinc-400/90 leading-[1.45] break-words mt-0.5">
                              {ep.title}
                            </p>
                          )}
                        </button>
                        {onToggleWatched && (
                          <button
                            type="button"
                            onClick={() => onToggleWatched(ep, seriesUrl)}
                            aria-label={isWatched ? 'إلغاء علامة المشاهدة' : 'تحديد كمشاهدة'}
                            title={isWatched ? 'تمت المشاهدة' : 'تحديد كمشاهدة'}
                            className={`tv-focusable mimi-icon-btn shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                              isWatched
                                ? 'text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25'
                                : 'text-zinc-500 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              /* Cinema Card List Mode */
              <div
                className={
                  compact
                    ? 'space-y-2'
                    : 'grid grid-cols-1 lg:grid-cols-2 gap-3'
                }
              >
                {visibleEpisodes.map((ep, idx) => {
                  const isCurrent = Boolean(currentUrl && ep.url === currentUrl);
                  const isWatched = watchedUrlSet.has(ep.url);
                  const epNum = getDisplayNumber(ep, idx);
                  const thumb = ep.widePoster || ep.poster || fallbackPoster;
                  return (
                    <div
                      key={ep.id}
                      className={`group relative flex items-center gap-3 rounded-xl border transition-all duration-200 overflow-hidden ${
                        compact ? 'p-2' : 'p-2.5 sm:p-3'
                      } ${
                        isCurrent
                          ? 'bg-gradient-to-l from-[#ff1f4b]/18 via-[#1b1812] to-[#1a0b12] border-[#ff1f4b]/65 shadow-[0_10px_24px_-14px_rgba(255,31,75,0.65)]'
                          : 'bg-[#1a0b12]/85 border-white/[0.06] hover:border-white/[0.16] hover:bg-[#1c2430]'
                      }`}
                    >
                      {isCurrent && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 rounded-xl ring-1 ring-inset ring-[#ff1f4b]/50 pointer-events-none"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectEpisode(ep)}
                        className="tv-focusable flex-1 min-w-0 flex items-center gap-3 text-right rounded-lg cursor-pointer"
                      >
                        <div
                          className={`relative shrink-0 overflow-hidden rounded-lg bg-[#060305] ${
                            compact ? 'w-[84px] aspect-[16/10]' : 'w-28 sm:w-32 aspect-[16/10]'
                          }`}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={ep.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-center transition-transform duration-400 group-hover:scale-108"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center font-mono-nums text-sm font-bold text-zinc-500">
                              {epNum}
                            </div>
                          )}
                          <span
                            className={`absolute inset-0 bg-black/45 flex items-center justify-center transition-opacity ${
                              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            {isCurrent ? (
                              <PlayingBars className="h-3.5 text-[#ff1f4b]" />
                            ) : (
                              <span className="w-8 h-8 rounded-full bg-black/65 border border-white/30 flex items-center justify-center text-white">
                                <Play className="w-3.5 h-3.5 fill-current mr-[-1px]" />
                              </span>
                            )}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-mono-nums text-[11px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                                isCurrent
                                  ? 'bg-[#ff1f4b] border-[#ff4d6d] text-[#060305]'
                                  : isWatched
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                    : 'bg-white/[0.06] border-white/[0.09] text-zinc-300'
                              }`}
                            >
                              {String(epNum).padStart(2, '0')}
                            </span>
                            <p
                              className={`text-xs sm:text-sm font-bold leading-snug break-words ${
                                isCurrent
                                  ? 'text-white'
                                  : isWatched
                                    ? 'text-emerald-100'
                                    : 'text-zinc-100 group-hover:text-white'
                              }`}
                            >
                              الحلقة {epNum}
                            </p>
                          </div>
                          <p
                            className={`text-[11px] sm:text-xs leading-[1.45] break-words ${
                              isCurrent
                                ? 'text-[#ff6b86] font-medium'
                                : isWatched
                                  ? 'text-emerald-400/80'
                                  : 'text-zinc-400'
                            }`}
                          >
                            {isCurrent
                              ? 'جاري التشغيل الآن'
                              : isWatched
                                ? 'تمت مشاهدتها'
                                : ep.title}
                          </p>
                        </div>
                      </button>

                      {onToggleWatched && (
                        <button
                          type="button"
                          onClick={() => onToggleWatched(ep, seriesUrl)}
                          aria-label={isWatched ? 'إلغاء علامة المشاهدة' : 'تحديد كمشاهدة'}
                          title={isWatched ? 'تمت المشاهدة' : 'تحديد كمشاهدة'}
                          className={`tv-focusable mimi-icon-btn shrink-0 min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                            isWatched
                              ? 'text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25'
                              : 'text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.08]'
                          }`}
                        >
                          {isWatched ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
