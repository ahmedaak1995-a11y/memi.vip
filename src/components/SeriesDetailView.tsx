import {motion} from 'motion/react';
import {
  ArrowRight,
  Award,
  Bookmark,
  Calendar,
  Clock,
  Film,
  Globe,
  Heart,
  Play,
  Star,
  Users,
} from 'lucide-react';
import type {CastMember, MediaItem, SeriesDetail} from '../types.ts';
import {formatEpisodeCount} from '../lib/formatters.ts';
import {ActorAvatar} from './ActorAvatar.tsx';
import {EpisodeBrowser} from './EpisodeBrowser.tsx';
import {CommunitySection} from './CommunitySection.tsx';

interface SeriesDetailViewProps {
  seriesUrl: string;
  seriesDetail: SeriesDetail | null;
  fallbackPoster?: string;
  loading: boolean;
  selectedSeasonNum: number;
  onSeasonChange: (seasonNum: number) => void;
  watchedUrlSet: Set<string>;
  isFavorite: boolean;
  isAdmin: boolean;
  isPinnedCurated: boolean;
  onBack: () => void;
  onOpenMedia: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onToggleWatched: (ep: MediaItem, seriesUrl?: string) => void;
  onOpenActor: (name: string, url?: string) => void;
  onToggleCuratedPin?: () => void;
}

export function SeriesDetailView({
  seriesUrl,
  seriesDetail,
  fallbackPoster,
  loading,
  selectedSeasonNum,
  onSeasonChange,
  watchedUrlSet,
  isFavorite,
  isAdmin,
  isPinnedCurated,
  onBack,
  onOpenMedia,
  onToggleFavorite,
  onToggleWatched,
  onOpenActor,
  onToggleCuratedPin,
}: SeriesDetailViewProps) {
  const heroBg = seriesDetail?.cover || fallbackPoster;
  const castMembers: CastMember[] =
    seriesDetail?.castLinks && seriesDetail.castLinks.length > 0
      ? seriesDetail.castLinks
      : (seriesDetail?.cast || []).map((name) => ({name}));

  const isDubbed = Boolean(seriesDetail?.title && /مدبلج/i.test(seriesDetail.title));
  const totalEpisodes = seriesDetail?.episodes.length || 0;
  const nextUnwatched = seriesDetail?.episodes.find((ep) => !watchedUrlSet.has(ep.url));
  const watchedCount =
    seriesDetail?.episodes.filter((ep) => watchedUrlSet.has(ep.url)).length || 0;
  const primaryEp =
    watchedCount > 0 && nextUnwatched ? nextUnwatched : seriesDetail?.episodes[0];

  const ratingValue =
    seriesDetail?.globalRating?.imdbRating ||
    seriesDetail?.globalRating?.tvmazeRating ||
    seriesDetail?.sourceRating ||
    (seriesDetail?.rating && seriesDetail.rating > 0 ? seriesDetail.rating : null);
  const ratingMax =
    seriesDetail?.globalRating?.imdbRating ||
    seriesDetail?.globalRating?.tvmazeRating ||
    seriesDetail?.sourceRating
      ? '10'
      : '5';
  const releaseYear = seriesDetail?.releaseYear || seriesDetail?.globalRating?.year;
  const runtime = seriesDetail?.duration || seriesDetail?.globalRating?.runtime;
  const mergedGenres =
    seriesDetail?.genres && seriesDetail.genres.length > 0
      ? seriesDetail.genres
      : seriesDetail?.globalRating?.genres || [];

  const scrollToRatings = () => {
    const el = document.getElementById('series-community-section');
    if (el) el.scrollIntoView({behavior: 'smooth', block: 'start'});
  };

  return (
    <div key={`series-${seriesUrl}`} className="animate-view-enter min-h-[70vh]">
      {/* Modern Edge-to-Edge Obsidian Cinematic Showcase */}
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        {heroBg && (
          <div className="pointer-events-none absolute inset-0">
            <img
              src={heroBg}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-[50%_15%] opacity-38 scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A090C] via-[#0A090C]/72 to-[#0A090C]/35" />
            <div className="absolute inset-0 bg-gradient-to-l from-[#0A090C] via-[#0A090C]/68 to-transparent" />
            <div className="absolute inset-0 backdrop-blur-[10px]" />
          </div>
        )}

        <div className="relative z-10 max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-10 [[data-device=tv]_&]:px-12 pt-5 pb-10 sm:pt-7 sm:pb-12">
          <button
            type="button"
            onClick={onBack}
            className="tv-focusable inline-flex items-center gap-2 h-9 px-3.5 rounded-xl bg-black/45 hover:bg-black/65 border border-white/[0.1] text-xs font-bold text-zinc-200 hover:text-white mb-6 sm:mb-8 backdrop-blur-md cursor-pointer transition-colors"
          >
            <ArrowRight className="w-4 h-4" />
            <span>رجوع</span>
          </button>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-8 items-start">
              <div className="w-44 sm:w-52 md:w-[240px] aspect-[2/3] rounded-2xl bg-white/[0.07] animate-pulse mx-auto md:mx-0" />
              <div className="space-y-4 w-full max-w-2xl">
                <div className="h-5 w-44 rounded-lg bg-white/[0.07] animate-pulse" />
                <div className="h-11 w-4/5 rounded-xl bg-white/[0.08] animate-pulse" />
                <div className="h-24 w-full rounded-2xl bg-white/[0.06] animate-pulse" />
                <div className="flex gap-3 pt-2">
                  <div className="h-12 w-44 rounded-xl bg-[#FF2442]/30 animate-pulse" />
                  <div className="h-12 w-28 rounded-xl bg-white/[0.07] animate-pulse" />
                </div>
              </div>
            </div>
          ) : (
            seriesDetail && (
              <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] lg:grid-cols-[270px_1fr] gap-7 lg:gap-11 items-end">
                {/* Sharp Vertical Poster */}
                {seriesDetail.cover && (
                  <motion.div
                    initial={{opacity: 0, y: 18, scale: 0.96}}
                    animate={{opacity: 1, y: 0, scale: 1}}
                    transition={{duration: 0.36, ease: [0.16, 1, 0.3, 1]}}
                    className="relative w-44 sm:w-52 md:w-[240px] lg:w-[270px] aspect-[2/3] rounded-2xl overflow-hidden border border-white/[0.14] shadow-[0_30px_70px_-18px_rgba(0,0,0,0.95)] mx-auto md:mx-0 shrink-0"
                  >
                    <img
                      src={seriesDetail.cover}
                      alt={seriesDetail.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-[50%_15%]"
                    />
                    {ratingValue ? (
                      <div
                        dir="ltr"
                        className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0A090C]/90 border border-[#F5B700]/50 text-[#F5B700] text-xs font-extrabold font-mono-nums shadow-lg backdrop-blur-md"
                      >
                        <Star className="w-3.5 h-3.5 fill-current" />
                        <span>{ratingValue.toFixed(1)}</span>
                      </div>
                    ) : null}
                  </motion.div>
                )}

                {/* Editorial Content Stack */}
                <motion.div
                  initial={{opacity: 0, y: 12}}
                  animate={{opacity: 1, y: 0}}
                  transition={{duration: 0.34, delay: 0.05, ease: [0.16, 1, 0.3, 1]}}
                  className="space-y-4 min-w-0 text-center md:text-right"
                >
                  {/* Accent Type Line */}
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 text-[#FF2442]">
                      <Film className="w-3.5 h-3.5" />
                      <span>{isDubbed ? 'مسلسل مدبلج' : 'مسلسل مترجم'}</span>
                    </span>
                    {releaseYear ? (
                      <>
                        <span className="text-white/25">•</span>
                        <span className="inline-flex items-center gap-1 text-zinc-200 font-mono-nums">
                          <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                          {releaseYear}
                        </span>
                      </>
                    ) : null}
                    {totalEpisodes > 0 && (
                      <>
                        <span className="text-white/25">•</span>
                        <span className="text-zinc-200 font-mono-nums">
                          {formatEpisodeCount(totalEpisodes, seriesDetail.seasons?.length)}
                        </span>
                      </>
                    )}
                    {runtime && (
                      <>
                        <span className="text-white/25">•</span>
                        <span className="inline-flex items-center gap-1 text-zinc-300 font-mono-nums">
                          <Clock className="w-3.5 h-3.5 text-zinc-400" />
                          {runtime}
                        </span>
                      </>
                    )}
                    {seriesDetail.globalRating?.country && (
                      <>
                        <span className="text-white/25">•</span>
                        <span className="inline-flex items-center gap-1 text-zinc-300">
                          <Globe className="w-3.5 h-3.5 text-zinc-400" />
                          {seriesDetail.globalRating.country}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Hero Title */}
                  <h1
                    className="text-2xl sm:text-4xl lg:text-[42px] font-black text-[#fcfaf4] leading-[1.24] tracking-tight"
                    style={{textWrap: 'balance'}}
                  >
                    {seriesDetail.title}
                  </h1>

                  {/* Rating + Genre Row */}
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs">
                    {ratingValue ? (
                      <button
                        type="button"
                        onClick={scrollToRatings}
                        dir="ltr"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5B700]/14 border border-[#F5B700]/40 text-[#F5B700] font-extrabold font-mono-nums cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 fill-current" />
                        <span>
                          {ratingValue.toFixed(1)}/{ratingMax}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={scrollToRatings}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/[0.1] text-zinc-200 font-bold cursor-pointer hover:border-[#F5B700]/40"
                      >
                        <Star className="w-3.5 h-3.5 text-[#F5B700]" />
                        <span>قيّم العمل</span>
                      </button>
                    )}

                    {seriesDetail.likes && seriesDetail.likes > 0 ? (
                      <span className="inline-flex items-center gap-1 text-zinc-300 font-mono-nums px-2 py-1">
                        <Heart className="w-3.5 h-3.5 fill-[#FF2442] text-[#FF2442]" />
                        {seriesDetail.likes}
                      </span>
                    ) : null}

                    {mergedGenres.slice(0, 5).map((g) => (
                      <span
                        key={g}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-200 font-semibold"
                      >
                        {g}
                      </span>
                    ))}
                  </div>

                  {/* Story Card */}
                  {(seriesDetail.story || seriesDetail.globalRating?.overview) && (
                    <p className="text-sm sm:text-[15px] text-zinc-200/95 leading-[1.85] max-w-3xl mx-auto md:mx-0">
                      {seriesDetail.story || seriesDetail.globalRating?.overview}
                    </p>
                  )}

                  {/* Primary Action Bar */}
                  {totalEpisodes > 0 && primaryEp && (
                    <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-2.5 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenMedia(primaryEp)}
                        className="tv-focusable inline-flex items-center justify-center gap-2.5 min-h-[48px] px-7 rounded-xl bg-[#FF2442] hover:bg-[#e11d3a] text-white text-sm sm:text-[15px] font-extrabold shadow-[0_14px_34px_-10px_rgba(255,36,66,0.75)] cursor-pointer transition-colors"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>
                          {watchedCount > 0 && nextUnwatched
                            ? `متابعة الحلقة ${nextUnwatched.episodeNumber ?? ''}`.trim()
                            : 'شاهد الآن'}
                        </span>
                      </button>

                      {totalEpisodes > 1 && (
                        <button
                          type="button"
                          onClick={() => onOpenMedia(seriesDetail.episodes[totalEpisodes - 1])}
                          className="tv-focusable inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-white text-sm font-bold backdrop-blur-md cursor-pointer transition-colors"
                        >
                          <span>أحدث حلقة</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          onToggleFavorite({
                            id: seriesDetail.url,
                            title: seriesDetail.title,
                            url: seriesDetail.url,
                            poster: seriesDetail.cover,
                            type: 'series',
                          })
                        }
                        className="tv-focusable inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-white text-sm font-bold backdrop-blur-md cursor-pointer transition-colors"
                      >
                        <Bookmark
                          className={`w-4 h-4 ${
                            isFavorite ? 'fill-[#FF2442] text-[#FF2442]' : ''
                          }`}
                        />
                        <span>{isFavorite ? 'في قائمتي' : 'حفظ'}</span>
                      </button>

                      {isAdmin && onToggleCuratedPin && (
                        <button
                          type="button"
                          onClick={onToggleCuratedPin}
                          className="tv-focusable inline-flex items-center gap-2 min-h-[48px] px-4 rounded-xl bg-[#F5B700]/15 border border-[#F5B700]/40 text-[#F5B700] hover:bg-[#F5B700]/22 text-sm font-bold cursor-pointer transition-colors"
                        >
                          <Award className="w-4 h-4" />
                          <span>{isPinnedCurated ? 'إزالة من المختارات' : 'تثبيت بالمختارات'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </motion.div>
              </div>
            )
          )}
        </div>
      </section>

      {/* Main Content Sections */}
      {seriesDetail && (
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-10 [[data-device=tv]_&]:px-12 py-8 sm:py-10 space-y-10">
          {/* Episodes Browser */}
          {seriesDetail.episodes.length > 0 && (() => {
            const seasons =
              seriesDetail.seasons && seriesDetail.seasons.length > 0
                ? seriesDetail.seasons
                : [{number: 1, label: 'الموسم 1', episodes: seriesDetail.episodes}];
            const activeSeason =
              seasons.find((s) => s.number === selectedSeasonNum) || seasons[0];
            return (
              <>
                <EpisodeBrowser
                  seasons={seasons}
                  selectedSeasonNum={selectedSeasonNum}
                  onSeasonChange={onSeasonChange}
                  watchedUrlSet={watchedUrlSet}
                  seriesUrl={seriesDetail.url}
                  fallbackPoster={seriesDetail.cover}
                  onSelectEpisode={onOpenMedia}
                  onToggleWatched={(clicked, sUrl) => onToggleWatched(clicked, sUrl)}
                />

                {/* Cast Grid */}
                {castMembers.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center gap-2.5">
                      <span className="w-1 h-5 rounded-full bg-[#FF2442]" />
                      <Users className="w-4 h-4 text-[#FF2442]" />
                      <h2 className="text-base sm:text-lg font-extrabold text-white">طاقم التمثيل</h2>
                      <span className="text-xs font-mono-nums text-zinc-500">
                        ({castMembers.length})
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
                      {castMembers.map((member) => (
                        <button
                          key={`${member.name}-${member.url || ''}`}
                          type="button"
                          onClick={() => onOpenActor(member.name, member.url)}
                          className="tv-focusable group flex items-center gap-2.5 text-right p-2 rounded-2xl bg-[#0E0D12] hover:bg-[#17151f] border border-white/[0.07] hover:border-[#FF2442]/45 transition-all cursor-pointer min-w-0"
                        >
                          <ActorAvatar
                            name={member.name}
                            photoUrl={member.photoUrl}
                            size="sm"
                            className="group-hover:ring-2 group-hover:ring-[#FF2442] transition-all"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="block text-xs font-bold text-zinc-100 group-hover:text-white line-clamp-1">
                              {member.name}
                            </span>
                            <span className="block text-[10.5px] text-zinc-500 group-hover:text-[#ff8fa3] truncate">
                              عرض الأعمال
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                <div id="series-community-section" className="scroll-mt-24">
                  <CommunitySection
                    targetKey={seriesDetail.url}
                    targetTitle={seriesDetail.title}
                    targetKind="series"
                    heading={`تقييمات وتعليقات ${activeSeason.label}`}
                  />
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
