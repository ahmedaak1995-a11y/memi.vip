import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowRight,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Grid3X3,
  Layers,
  Loader2,
  RefreshCw,
  Rows3,
  Search,
  X,
} from 'lucide-react';
import type {MediaItem, SourceSectionMeta, SourceSectionResponse} from '../types.ts';
import {MediaCard} from './MediaCard.tsx';
import {
  SOURCE_MOVIE_SECTIONS,
  SOURCE_SERIES_SECTIONS,
} from './MotionPrimitives.tsx';

import {
  getCachedSectionClient,
  prefetchSectionClient,
  setCachedSectionClient,
} from '../lib/sectionClientCache.ts';

interface SourceCatalogBrowserProps {
  group: 'series' | 'movies' | 'episodes';
  initialSectionId?: string;
  sectionsMeta?: SourceSectionMeta[];
  watchedSet: Set<string>;
  onBack: () => void;
  onSelect: (item: MediaItem) => void;
  onSwitchSection: (sectionId: string) => void;
}

type SortKey = 'newest' | 'oldest' | 'source' | 'az' | 'za';

export function SourceCatalogBrowser({
  group,
  initialSectionId,
  sectionsMeta,
  watchedSet,
  onBack,
  onSelect,
}: SourceCatalogBrowserProps) {
  const defaultSectionId =
    group === 'movies'
      ? 'ti_all_movies'
      : group === 'episodes'
        ? 'ti_all_episodes'
        : 'ti_all_series';

  const activeTabs = useMemo<SourceSectionMeta[]>(() => {
    const base =
      group === 'movies'
        ? SOURCE_MOVIE_SECTIONS
        : group === 'episodes'
          ? [
              {
                id: 'ti_all_episodes',
                title: 'أحدث الحلقات',
                shortLabel: 'أحدث الحلقات',
                subtitle: 'أحدث الحلقات المضافة لحظة بلحظة من المصدر الرئيسي',
                group: 'episodes' as const,
                isAll: true,
              },
            ]
          : SOURCE_SERIES_SECTIONS;

    if (!sectionsMeta || sectionsMeta.length === 0) return base;
    const metaMap = new Map(sectionsMeta.map((m) => [m.id, m]));
    return base.map((item) => ({...item, ...metaMap.get(item.id)}));
  }, [group, sectionsMeta]);

  const resolvedSectionId = useMemo(() => {
    if (initialSectionId && activeTabs.some((t) => t.id === initialSectionId)) {
      return initialSectionId;
    }
    return defaultSectionId;
  }, [initialSectionId, activeTabs, defaultSectionId]);

  const activeMeta = useMemo(
    () => activeTabs.find((t) => t.id === resolvedSectionId) || activeTabs[0],
    [activeTabs, resolvedSectionId],
  );

  const [items, setItems] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [complete, setComplete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingFull, setLoadingFull] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('source');
  const [cardLayout, setCardLayout] = useState<'poster' | 'wide'>(
    group === 'episodes' ? 'wide' : 'poster',
  );
  const [visibleLimit, setVisibleLimit] = useState(60);
  const abortRef = useRef<AbortController | null>(null);
  const bgAbortRef = useRef<AbortController | null>(null);

  const isEpisodesArchive = resolvedSectionId === 'ti_all_episodes';

  const fetchFullInBackground = useCallback(async (sectionId: string, refresh?: boolean) => {
    bgAbortRef.current?.abort();
    const bgCtrl = new AbortController();
    bgAbortRef.current = bgCtrl;

    const fullCacheKey = `full:${sectionId}`;
    if (!refresh) {
      const cachedFull = getCachedSectionClient(fullCacheKey);
      if (cachedFull) {
        if (!bgCtrl.signal.aborted) {
          setItems(cachedFull.items);
          setTotalPages(cachedFull.totalPages);
          setComplete(cachedFull.complete);
          setLoadingFull(false);
        }
        return;
      }
    }

    setLoadingFull(true);
    try {
      const params = new URLSearchParams({
        id: sectionId,
        mode: 'all',
        page: '1',
      });
      if (refresh) params.set('refresh', '1');
      const res = await fetch(`/api/section?${params.toString()}`, {signal: bgCtrl.signal});
      if (!res.ok) return;
      const data = (await res.json()) as SourceSectionResponse;
      if (!data.ok || bgCtrl.signal.aborted) return;

      setCachedSectionClient(fullCacheKey, data);
      setItems((prev) => {
        if (prev.length === 0) return data.items;
        const seen = new Set<string>();
        const merged: MediaItem[] = [];
        // Keep full order from source while avoiding duplicate URLs
        for (const it of data.items) {
          if (!seen.has(it.url)) {
            seen.add(it.url);
            merged.push(it);
          }
        }
        for (const it of prev) {
          if (!seen.has(it.url)) {
            seen.add(it.url);
            merged.push(it);
          }
        }
        return merged;
      });
      setTotalPages(data.totalPages);
      setComplete(data.complete);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
    } finally {
      if (!bgCtrl.signal.aborted) {
        setLoadingFull(false);
      }
    }
  }, []);

  const fetchSection = useCallback(
    async (
      sectionId: string,
      opts: {mode: 'page' | 'all'; page?: number; refresh?: boolean; progressive?: boolean},
    ) => {
      abortRef.current?.abort();
      bgAbortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const targetPage = opts.page || 1;
      const fullCacheKey = `full:${sectionId}`;
      const pageCacheKey = `p:${sectionId}:${targetPage}`;

      // 1) If full section is already cached and not forcing refresh, paint instantly!
      if (!opts.refresh && opts.progressive) {
        const cachedFull = getCachedSectionClient(fullCacheKey);
        if (cachedFull) {
          setItems(cachedFull.items);
          setPage(cachedFull.page);
          setTotalPages(cachedFull.totalPages);
          setComplete(cachedFull.complete);
          setError(null);
          setLoading(false);
          setLoadingFull(false);
          return;
        }
        // 2) If page 1 is cached, paint it in 0ms and silently upgrade to full catalog in background
        const cachedPage = getCachedSectionClient(pageCacheKey);
        if (cachedPage && cachedPage.items.length > 0) {
          setItems(cachedPage.items);
          setPage(cachedPage.page);
          setTotalPages(cachedPage.totalPages);
          setComplete(cachedPage.complete);
          setError(null);
          setLoading(false);
          void fetchFullInBackground(sectionId, false);
          return;
        }
      } else if (!opts.refresh && !opts.progressive) {
        const cacheKey = opts.mode === 'all' ? fullCacheKey : pageCacheKey;
        const cached = getCachedSectionClient(cacheKey);
        if (cached) {
          setItems(cached.items);
          setPage(cached.page);
          setTotalPages(cached.totalPages);
          setComplete(cached.complete);
          setError(null);
          setLoading(false);
          setLoadingFull(false);
          return;
        }
      }

      setLoading(true);
      setError(null);
      if (opts.mode === 'all' && !opts.progressive) setLoadingFull(true);

      try {
        const initialMode = opts.progressive ? 'page' : opts.mode;
        const params = new URLSearchParams({
          id: sectionId,
          mode: initialMode,
          page: String(targetPage),
        });
        if (opts.refresh) params.set('refresh', '1');
        const res = await fetch(`/api/section?${params.toString()}`, {signal: ctrl.signal});
        if (!res.ok) throw new Error('تعذر جلب محتوى هذا القسم من المصدر حالياً');
        const data = (await res.json()) as SourceSectionResponse;
        if (!data.ok) throw new Error('تعذر جلب محتوى هذا القسم');

        const writeKey = initialMode === 'all' ? fullCacheKey : pageCacheKey;
        setCachedSectionClient(writeKey, data);
        setItems(data.items);
        setPage(data.page);
        setTotalPages(data.totalPages);
        setComplete(data.complete);
        setLoading(false);

        // Silently load the rest of the section after painting page 1 immediately
        if (opts.progressive && !ctrl.signal.aborted && !data.complete) {
          void fetchFullInBackground(sectionId, opts.refresh);
        } else if (!ctrl.signal.aborted) {
          setLoadingFull(false);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'تعذر الاتصال بالمصدر حالياً');
        setLoading(false);
        setLoadingFull(false);
      }
    },
    [fetchFullInBackground],
  );

  // Paint page 1 instantaneously for ultra-fast perceived speed, then silently load the full catalog.
  useEffect(() => {
    setSearchQuery('');
    setSortBy('source');
    setVisibleLimit(isEpisodesArchive ? 60 : 72);
    setCardLayout(group === 'episodes' ? 'wide' : 'poster');
    if (isEpisodesArchive) {
      void fetchSection(resolvedSectionId, {mode: 'page', page: 1});
    } else {
      void fetchSection(resolvedSectionId, {mode: 'all', progressive: true});
    }
    return () => {
      abortRef.current?.abort();
      bgAbortRef.current?.abort();
    };
  }, [resolvedSectionId, isEpisodesArchive, group, fetchSection]);

  // Silently warm up page 1 of sibling tabs on idle so switching sections renders instantaneously
  useEffect(() => {
    if (isEpisodesArchive || activeTabs.length <= 1) return;
    const timer = window.setTimeout(() => {
      for (const tab of activeTabs.slice(0, 6)) {
        if (tab.id !== resolvedSectionId && tab.id !== 'ti_all_episodes') {
          prefetchSectionClient(tab.id, 'page', 1);
        }
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [activeTabs, resolvedSectionId, isEpisodesArchive]);

  const filteredItems = useMemo(() => {
    let list = items;
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((it) => it.title.toLowerCase().includes(q));
    }
    const getDateScore = (it: MediaItem): number => {
      if (typeof it.releaseTimestamp === 'number' && it.releaseTimestamp > 0) {
        return it.releaseTimestamp;
      }
      if (it.releaseDate) {
        const m = it.releaseDate.match(/\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})\b/);
        if (m) return parseInt(m[1], 10) * 10000 + parseInt(m[2], 10) * 100 + parseInt(m[3], 10);
      }
      if (typeof it.releaseYear === 'number' && it.releaseYear >= 1960) {
        return it.releaseYear * 10000 + 101;
      }
      if (typeof it.globalRating?.year === 'number' && it.globalRating.year >= 1960) {
        return it.globalRating.year * 10000 + 101;
      }
      const tm = it.title.match(/\b(20[0-2]\d|19[7-9]\d)\b/);
      if (tm) return parseInt(tm[1], 10) * 10000 + 101;
      return 0;
    };
    if (sortBy === 'newest') {
      list = [...list].sort((a, b) => getDateScore(b) - getDateScore(a));
    } else if (sortBy === 'oldest') {
      list = [...list].sort((a, b) => {
        const sa = getDateScore(a);
        const sb = getDateScore(b);
        if (!sa && !sb) return 0;
        if (!sa) return 1;
        if (!sb) return -1;
        return sa - sb;
      });
    } else if (sortBy === 'az') {
      list = [...list].sort((a, b) => a.title.localeCompare(b.title, 'ar'));
    } else if (sortBy === 'za') {
      list = [...list].sort((a, b) => b.title.localeCompare(a.title, 'ar'));
    }
    return list;
  }, [items, searchQuery, sortBy]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit],
  );

  const compactTitle =
    group === 'movies'
      ? 'الأفلام'
      : group === 'episodes'
        ? 'أحدث الحلقات'
        : 'المسلسلات';

  return (
    <div className="animate-view-enter max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 [[data-device=tv]_&]:px-12 pt-4 sm:pt-6 pb-12 space-y-5">
      {/* Compact Clean Toolbar — zero mid-word wrapping across mobile, tablet, desktop & TV */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-3 shrink-0 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="رجوع"
            className="tv-focusable w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] flex items-center justify-center text-zinc-200 hover:text-white shrink-0 cursor-pointer transition-colors"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-1 h-5 rounded-full bg-[#FF2442] shrink-0" />
            <h1 className="text-lg sm:text-xl font-extrabold text-[#fcfaf4] whitespace-nowrap arabic-safe-title shrink-0">
              {activeMeta.isAll ? compactTitle : activeMeta.title}
            </h1>
            {filteredItems.length > 0 && !loading && (
              <span className="text-xs font-mono-nums text-zinc-400 shrink-0 whitespace-nowrap">
                ({filteredItems.length})
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-nowrap min-w-0 w-full lg:w-auto">
          <div className="relative flex-1 min-w-0 lg:w-64 lg:flex-none">
            <Search className="w-4 h-4 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(72);
              }}
              placeholder={`ابحث في ${compactTitle}...`}
              aria-label={`ابحث في ${compactTitle}`}
              className="w-full h-9 pr-9 pl-8 rounded-xl bg-white/[0.04] border border-white/[0.08] focus:border-[#FF2442]/55 focus:bg-white/[0.06] outline-none text-xs sm:text-sm text-white placeholder:text-zinc-500 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="مسح البحث"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              setSortBy((prev) =>
                prev === 'newest'
                  ? 'oldest'
                  : prev === 'oldest'
                    ? 'az'
                    : prev === 'az'
                      ? 'za'
                      : prev === 'za'
                        ? 'source'
                        : 'newest',
              )
            }
            className="tv-focusable shrink-0 inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-bold text-zinc-200 whitespace-nowrap cursor-pointer transition-colors"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-[#FF2442] shrink-0" />
            <span>
              {sortBy === 'newest'
                ? 'الأحدث'
                : sortBy === 'oldest'
                  ? 'الأقدم'
                  : sortBy === 'source'
                    ? 'المصدر'
                    : sortBy === 'az'
                      ? 'أ - ي'
                      : 'ي - أ'}
            </span>
          </button>

          <div className="shrink-0 flex items-center gap-0.5 p-0.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setCardLayout('poster')}
              aria-label="عرض بوسترات عمودية"
              className={`tv-focusable w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                cardLayout === 'poster' ? 'bg-[#FF2442] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCardLayout('wide')}
              aria-label="عرض بطاقات عريضة"
              className={`tv-focusable w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                cardLayout === 'wide' ? 'bg-[#FF2442] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Rows3 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              void fetchSection(resolvedSectionId, {
                mode: isEpisodesArchive ? 'page' : 'all',
                page: isEpisodesArchive ? page : 1,
                refresh: true,
                progressive: !isEpisodesArchive,
              })
            }
            disabled={loading || loadingFull}
            aria-label="تحديث القائمة"
            title="تحديث"
            className="tv-focusable shrink-0 w-9 h-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || loadingFull ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Content Area — instant swap (zero blocking exit animation lag) */}
      <AnimatePresence mode="popLayout">
        {loading ? (
          <motion.div
            key="loading"
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            className="space-y-5"
          >
            <div className="flex items-center gap-3 rounded-2xl border border-[#e11d48]/22 bg-[#e11d48]/[0.06] px-4 py-3 text-xs sm:text-sm text-[#ffb3c1]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>
                جارٍ تحميل «{activeMeta.title}»...
              </span>
            </div>
            <div
              className={
                cardLayout === 'wide'
                  ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5'
                  : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-5'
              }
            >
              {Array.from({length: 12}).map((_, idx) => (
                <div key={idx} className="space-y-2.5">
                  <div
                    className={`${cardLayout === 'wide' ? 'aspect-[16/10]' : 'aspect-[2/3]'} rounded-2xl bg-white/[0.06] animate-pulse`}
                  />
                  <div className="h-3.5 w-3/4 rounded bg-white/[0.06] animate-pulse" />
                </div>
              ))}
            </div>
          </motion.div>
        ) : error ? (
          <motion.div
            key="error"
            initial={{opacity: 0, y: 12}}
            animate={{opacity: 1, y: 0}}
            className="py-16 text-center space-y-4 rounded-3xl glass-obsidian"
          >
            <p className="text-zinc-200 text-sm sm:text-base font-semibold">{error}</p>
            <button
              type="button"
              onClick={() =>
                void fetchSection(resolvedSectionId, {
                  mode: isEpisodesArchive ? 'page' : 'all',
                  page: isEpisodesArchive ? page : 1,
                  refresh: true,
                  progressive: !isEpisodesArchive,
                })
              }
              className="tv-focusable btn-cinema-primary inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl text-sm cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
          </motion.div>
        ) : filteredItems.length === 0 ? (
          <motion.div
            key="empty"
            initial={{opacity: 0, y: 12}}
            animate={{opacity: 1, y: 0}}
            className="py-16 text-center space-y-4 rounded-3xl glass-obsidian"
          >
            <Layers className="w-9 h-9 text-zinc-500 mx-auto" />
            <p className="text-zinc-200 text-sm sm:text-base font-semibold">
              لا توجد نتائج مطابقة لبحثك داخل هذا القسم.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="tv-focusable btn-cinema-primary min-h-[42px] px-6 rounded-xl text-sm cursor-pointer"
            >
              عرض كل الأعمال
            </button>
          </motion.div>
        ) : (
          <motion.div
            key={`grid-${activeMeta.id}-${cardLayout}`}
            initial={{opacity: 0, y: 10}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0}}
            transition={{duration: 0.28, ease: [0.16, 1, 0.3, 1]}}
            className="space-y-8"
          >
            <div
              className={
                cardLayout === 'wide'
                  ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5'
                  : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3.5 sm:gap-x-5 gap-y-6 sm:gap-y-7'
              }
            >
              {visibleItems.map((item, idx) => (
                <div
                  key={item.url}
                  className={cardLayout === 'wide' ? 'cv-card-wide' : 'cv-card'}
                >
                  <MediaCard
                    item={item}
                    size={cardLayout === 'wide' ? 'wide' : 'default'}
                    onSelect={onSelect}
                    index={idx % 12}
                    isWatched={watchedSet.has(item.url)}
                    originLabel={activeMeta.isAll ? undefined : activeMeta.shortLabel}
                  />
                </div>
              ))}
            </div>

            {/* Expand remaining already-loaded full catalog items */}
            {visibleLimit < filteredItems.length && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 72)}
                  className="tv-focusable btn-cinema-primary inline-flex items-center gap-2 min-h-[46px] px-8 rounded-xl text-sm font-extrabold cursor-pointer"
                >
                  <span>عرض المزيد</span>
                </button>
                {filteredItems.length - visibleLimit > 72 && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(filteredItems.length)}
                    className="tv-focusable btn-cinema-glass inline-flex items-center gap-2 min-h-[46px] px-6 rounded-xl text-sm font-bold cursor-pointer"
                  >
                    <span>عرض الكل</span>
                  </button>
                )}
              </div>
            )}

            {/* Episodes archive server pagination */}
            {isEpisodesArchive && totalPages > 1 && (
              <div className="pt-6 border-t border-white/[0.08] flex flex-wrap items-center justify-center gap-3 sm:gap-5">
                <button
                  type="button"
                  disabled={page <= 1 || loadingFull}
                  onClick={() => {
                    void fetchSection(resolvedSectionId, {mode: 'page', page: Math.max(1, page - 1)});
                    window.scrollTo({top: 0, behavior: 'smooth'});
                  }}
                  className="tv-focusable btn-cinema-glass inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[126px] px-5 rounded-xl text-sm font-bold disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابقة</span>
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || loadingFull}
                  onClick={() => {
                    void fetchSection(resolvedSectionId, {mode: 'page', page: page + 1});
                    window.scrollTo({top: 0, behavior: 'smooth'});
                  }}
                  className="tv-focusable btn-cinema-primary inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[126px] px-5 rounded-xl text-sm font-extrabold disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <span>التالية</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
