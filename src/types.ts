export type MediaType = 'episode' | 'series' | 'movie';

export interface MediaItem {
  id: string;
  title: string;
  url: string;
  poster: string;
  widePoster?: string;
  type: MediaType;
  episodeNumber?: string;
  badge?: string;
  seriesSlug?: string;
  pickReason?: 'latest' | 'daily';
  description?: string;
  season?: number;
  seasonLabel?: string;
  episodeCount?: number;
  seasonCount?: number;
  isCustom?: boolean;
  sourceId?: string;
  sourceName?: string;
  imdbRating?: number;
  globalRating?: GlobalRatingInfo;
  releaseYear?: number;
  releaseDate?: string;
  releaseTimestamp?: number;
  genres?: string[];
  duration?: string;
}

export interface GlobalRatingInfo {
  imdbRating?: number;
  imdbId?: string;
  tvmazeRating?: number;
  tvmazeId?: number;
  source?: 'imdb' | 'tvmaze' | 'community';
  genres?: string[];
  year?: number;
  releaseDate?: string;
  runtime?: string;
  country?: string;
  matchedTitle?: string;
  overview?: string;
  updatedAt: number;
}

export interface SeriesSeason {
  number: number;
  label: string;
  episodes: MediaItem[];
}

export interface WatchServer {
  name: string;
  label: string;
  id: string;
  priority: number;
  kind: 'hls-capable' | 'mp4-capable' | 'embed';
}

export interface ResolvedStream {
  name: string;
  label?: string;
  mode: 'hls' | 'mp4' | 'iframe' | 'unavailable';
  url: string;
  proxyUrl?: string;
  embedUrl?: string;
  preferProxy?: boolean;
  quality?: string;
  error?: string;
  isAdFree?: boolean;
}

export interface CastMember {
  name: string;
  url?: string;
  photoUrl?: string;
  worksCount?: number;
}

export interface SeriesDetail {
  title: string;
  url: string;
  cover: string;
  story: string;
  cast: string[];
  castLinks?: CastMember[];
  episodes: MediaItem[];
  seasons?: SeriesSeason[];
  releaseYear?: number;
  releaseDate?: string;
  rating?: number;
  ratingCount?: number;
  sourceRating?: number;
  likes?: number;
  genres?: string[];
  duration?: string;
  globalRating?: GlobalRatingInfo;
}

export interface WatchDetail {
  title: string;
  url: string;
  type: 'episode' | 'movie';
  poster: string;
  story: string;
  cast: string[];
  castLinks?: CastMember[];
  seriesTitle?: string;
  seriesUrl?: string;
  episodeNumber?: string;
  servers: WatchServer[];
  episodes: MediaItem[];
  seasons?: SeriesSeason[];
  nextEpisode?: MediaItem | null;
  prevEpisode?: MediaItem | null;
  releaseYear?: number;
  releaseDate?: string;
  rating?: number;
  ratingCount?: number;
  sourceRating?: number;
  genres?: string[];
  duration?: string;
  globalRating?: GlobalRatingInfo;
}

export interface ActorFilmographyResponse {
  ok: boolean;
  name: string;
  normalizedName: string;
  actorUrl?: string;
  photoUrl?: string;
  total: number;
  seriesCount: number;
  moviesCount: number;
  works: MediaItem[];
  indexedActorsCount: number;
  updatedAt: number;
}

export interface CustomSectionCatalog {
  id: string;
  title: string;
  subtitle?: string;
  sourceName?: string;
  totalPages?: number;
  totalCount?: number;
  items: MediaItem[];
}

export interface SourceSectionMeta {
  id: string;
  title: string;
  shortLabel: string;
  subtitle: string;
  group: 'series' | 'movies' | 'episodes';
  isAll?: boolean;
  totalPages?: number;
  cachedCount?: number;
  previewCount?: number;
}

export interface SourceSectionResponse {
  ok: boolean;
  id: string;
  title: string;
  shortLabel: string;
  subtitle: string;
  group: 'series' | 'movies' | 'episodes';
  page: number;
  totalPages: number;
  totalItems: number;
  complete: boolean;
  mode: 'page' | 'all';
  items: MediaItem[];
  fetchedAt: number;
}

export interface WatermarkZone {
  corner: WatermarkPosition;
  /** Left offset as percentage of rendered video picture width (0..100) */
  xPct: number;
  /** Top offset as percentage of rendered video picture height (0..100) */
  yPct: number;
  /** Exact cover width as percentage of rendered video picture width (0..100) */
  wPct: number;
  /** Exact cover height as percentage of rendered video picture height (0..100) */
  hPct: number;
  /** 0..1 detection confidence */
  confidence: number;
  method: 'ffmpeg-multi-frame' | 'host-profile' | 'calibrated-default' | 'canvas-live';
  detectedAt: number;
  /** Optional second persistent watermark corner (e.g., shoof.vip text domain mark) */
  secondary?: {
    corner: WatermarkPosition;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    confidence: number;
  };
}

export interface HomeCatalog {
  featured: MediaItem[];
  latestEpisodes: MediaItem[];
  movies: MediaItem[];
  allSeries: MediaItem[];
  completedSeries: MediaItem[];
  customSections?: CustomSectionCatalog[];
  fetchedAt: number;
  dailyDate?: string;
}

export interface WatchHistoryItem {
  url: string;
  title: string;
  poster: string;
  type: 'episode' | 'movie';
  seriesTitle?: string;
  seriesUrl?: string;
  episodeNumber?: string;
  progressSeconds: number;
  durationSeconds: number;
  updatedAt: number;
}

export interface WatchedEpisodeEntry {
  url: string;
  title: string;
  seriesUrl?: string;
  episodeNumber?: string;
  watched: boolean;
  updatedAt: number;
}

export type WatermarkPosition = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
export type PlayerLogoSize = 'sm' | 'md' | 'lg' | 'xl';
export type PlayerLogoFrame = 'none' | 'rounded' | 'circle' | 'glass' | 'crimson';
export type IntroEffect = 'cinema-zoom' | 'crimson-burst' | 'focus-reveal' | 'anamorphic-rise';

export type IntroTextEffect =
  | 'word-cascade'
  | 'typewriter-cinema'
  | 'blur-emerge'
  | 'gold-shimmer'
  | 'split-curtain'
  | 'neon-pulse'
  | 'zoom-impact'
  | 'rise-dramatic'
  | 'letter-spread'
  | 'wave-drift'
  | 'cinema-gold-dust'
  | 'crimson-slice'
  | 'filmstrip-roll'
  | 'mirror-reflect'
  | 'ember-rise'
  | 'royal-stamp'
  | 'glitch-cinema'
  | 'spotlight-sweep'
  | (string & {});

export type LogoTextEffectId =
  | 'slide-left'
  | 'slide-right'
  | 'unfold-horizontal'
  | 'blur-emerge'
  | 'glow-sweep'
  | 'rise-up'
  | 'drop-down'
  | 'zoom-reveal'
  | 'typewriter'
  | 'marquee-loop'
  | 'cinema-fade'
  | 'letter-spread'
  | 'filmstrip-slide'
  | 'neon-glow-pulse'
  | 'gold-sweep'
  | 'split-curtain'
  | 'ember-rise'
  | 'wave-float'
  | 'stamp-pop'
  | 'glass-shimmer'
  | (string & {});

export interface LogoTextConfig {
  enabled: boolean;
  text: string;
  effect: LogoTextEffectId;
  displayMode: 'once' | 'repeat' | 'permanent';
  position: 'left' | 'right' | 'bottom' | 'top';
  durationSeconds: number;
  intervalSeconds: number;
  textColor: string;
  bgStyle: 'glass' | 'crimson' | 'transparent';
  fontSize: 'sm' | 'md' | 'lg';
  glowColor?: string;
  animationSpeed?: number;
  letterSpacing?: 'normal' | 'wide' | 'wider';
  fontWeight?: 'semibold' | 'bold' | 'black';
  borderStyle?: 'none' | 'subtle' | 'crimson' | 'gold';
}

export interface SiteSectionTitles {
  continueWatching?: string;
  latestEpisodes?: string;
  allSeries?: string;
  movies?: string;
  completedSeries?: string;
}

export interface SiteControlsConfig {
  showHero?: boolean;
  showContinueWatching?: boolean;
  showLatestEpisodes?: boolean;
  showAllSeries?: boolean;
  showMovies?: boolean;
  showCompletedSeries?: boolean;
  showCustomSections?: boolean;
  showFavoritesNav?: boolean;
  showDownloadNav?: boolean;
  showSearchButton?: boolean;
  showAccountButton?: boolean;
  showTvClock?: boolean;
  announcementEnabled?: boolean;
  announcementText?: string;
  announcementBg?: 'crimson' | 'gold' | 'obsidian';
  heroShowBadge?: boolean;
  heroShowDescription?: boolean;
  accentColor?: string;
  goldColor?: string;
  footerText?: string;
  sectionTitles?: SiteSectionTitles;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  tvDefaultFocusGlow?: boolean;
  instagramUrl?: string;
  tiktokUrl?: string;
  showSocialButtons?: boolean;
  showVisitorCounter?: boolean;
  showSupportButton?: boolean;
  showNotificationsBell?: boolean;
}

export interface SiteSettings {
  siteName: string;
  tagline: string;
  logoUrl?: string;
  playerLogoUrl?: string;
  introLogoUrl?: string;
  introLogoEffect?: string;
  introLogoOpacity?: number;
  introEnabled: boolean;
  introDurationMs: number;
  introTitleText?: string;
  introShowTitle?: boolean;
  introSubtitle: string;
  introRibbonText?: string;
  introShowRibbon?: boolean;
  introShowLogo?: boolean;
  introLogoScale?: number;
  introBgOverlayOpacity?: number;
  introVideoOpacity?: number;
  introBackdropUrl?: string;
  introEffect?: IntroEffect;
  introTextEffect?: IntroTextEffect;
  introTitleEffect?: IntroTextEffect;
  introGlowColor?: string;
  introTextSize?: 'sm' | 'md' | 'lg';
  introShowFilmstrip?: boolean;
  introShowDivider?: boolean;
  introShowSkipButton?: boolean;
  introOncePerSession?: boolean;
  introMode?: 'poster' | 'video';
  introTemplate?:
    | 'obsidian-iris'
    | 'anamorphic-sweep'
    | 'spotlight-reveal'
    | 'horizon-minimal'
    | 'prism-pulse';
  introVideoUrl?: string;
  introVideoFit?: 'cover' | 'contain';
  introVideoMuted?: boolean;
  introVideoOverlayLogo?: boolean;
  heroRotateMs: number;
  autoPlayNextEpisode: boolean;
  showPlayerWatermark: boolean;
  watermarkPosition: WatermarkPosition;
  playerLogoEffect?: string;
  playerLogoSpeed?: number;
  playerLogoSize?: PlayerLogoSize;
  playerLogoOpacity?: number;
  playerLogoFrame?: PlayerLogoFrame;
  playerLogoFreeMode?: boolean;
  playerLogoX?: number;
  playerLogoY?: number;
  playerLogoScalePct?: number;
  playerLogoRotation?: number;
  playerLogoCoverStyle?: string;
  playerCoverPhrasesEnabled?: boolean;
  playerCoverPhrases?: string[];
  playerCoverCycleMs?: number;
  playerCoverSecondaryEnabled?: boolean;
  playerCoverSecondaryCorner?: WatermarkPosition;
  logoText?: LogoTextConfig;
  siteControls?: SiteControlsConfig;
  syncIntervalMinutes: number;
  disabledServers: string[];
  serverOrder: string[];
  externalAppBanner: string;
  appDownloadUrl?: string;
  configUpdatedAt?: number;
}

export interface CustomServerEntry {
  name: string;
  label: string;
  url: string;
  mode: 'hls' | 'mp4' | 'iframe';
  quality?: string;
}

export interface CustomEpisodeEntry {
  id: string;
  title: string;
  episodeNumber: string;
  poster?: string;
  servers: CustomServerEntry[];
}

export interface CustomMediaEntry {
  id: string;
  title: string;
  type: MediaType;
  poster: string;
  widePoster?: string;
  story: string;
  cast: string[];
  badge?: string;
  featured: boolean;
  servers: CustomServerEntry[];
  episodes: CustomEpisodeEntry[];
  createdAt: number;
  updatedAt: number;
}

export interface ExternalSourceSection {
  id: string;
  title: string;
  url: string;
  targetType: 'latest' | 'series' | 'movies' | 'section';
  enabled: boolean;
  previewCount?: number;
}

export interface ExternalSourceConfig {
  id: string;
  name: string;
  baseUrl: string;
  enabled: boolean;
  autoSync: boolean;
  sections: ExternalSourceSection[];
  lastSyncedAt?: number;
  lastImportedCount?: number;
  lastSkippedDuplicates?: number;
  createdAt: number;
  updatedAt: number;
}

export interface AndroidBridgeSettings {
  enabled: boolean;
  packageName: string;
  minVersionCode: number;
  silentSyncIntervalMinutes: number;
  requireToken: boolean;
  hasToken: boolean;
  tokenPreview?: string;
  otaBanner?: string;
}

export interface AdminSnapshot {
  settings: SiteSettings;
  curatedOverrides: MediaItem[];
  hiddenUrls: string[];
  customMedia: CustomMediaEntry[];
  externalSources: ExternalSourceConfig[];
  androidBridge: AndroidBridgeSettings;
  updatedAt: number;
}

export type AutomationJobId =
  | 'upstream_sync'
  | 'external_sources'
  | 'android_bridge'
  | 'api_v5_gateway'
  | 'api_v4_gateway'
  | 'api_v3_gateway'
  | 'firestore_sync'
  | 'actor_index'
  | 'full_source_crawl'
  | 'episode_auto_watcher'
  | 'duplicate_cleaner';

export interface FullCatalogStats {
  totalSeries: number;
  seriesWithEpisodes: number;
  totalEpisodesIndexed: number;
  totalMovies: number;
  totalLatestEpisodes: number;
  categoriesCount: number;
  lastFullCrawlAt: number | null;
  lastLatestCheckAt: number | null;
  lastRollingCheckAt: number | null;
  updatedAt: number;
}

export interface FullCrawlerProgress {
  running: boolean;
  mode: 'idle' | 'full' | 'latest' | 'series' | 'watcher';
  phase: string;
  currentLabel: string;
  pagesScanned: number;
  pagesTotalEstimate: number;
  itemsDiscovered: number;
  seriesQueued: number;
  seriesProcessed: number;
  episodesIndexed: number;
  newSeriesFound: number;
  newMoviesFound: number;
  newEpisodesFound: number;
  duplicatesSkipped: number;
  errorsCount: number;
  startedAt: number | null;
  updatedAt: number;
  completedAt: number | null;
  lastMessage: string;
  aborted: boolean;
}

export interface DuplicateSampleEntry {
  bucket: string;
  removedTitle: string;
  removedUrl: string;
  keptTitle: string;
  keptUrl: string;
  reason: string;
}

export interface DuplicateBucketStats {
  bucket: string;
  label: string;
  before: number;
  after: number;
  removed: number;
}

export interface DuplicateCleanupReport {
  dryRun: boolean;
  startedAt: number;
  completedAt: number;
  durationMs: number;
  totalBefore: number;
  totalAfter: number;
  totalRemoved: number;
  buckets: DuplicateBucketStats[];
  samples: DuplicateSampleEntry[];
}

export interface AutomationJobStatus {
  id: AutomationJobId;
  name: string;
  description: string;
  enabled: boolean;
  intervalSeconds: number;
  running: boolean;
  lastStatus: 'idle' | 'ok' | 'warn' | 'error';
  lastRunAt: number | null;
  nextRunAt: number | null;
  durationMs: number;
  runCount: number;
  lastSummary: string;
}

export interface AutomationLogEntry {
  id: string;
  jobId: AutomationJobId;
  status: 'ok' | 'warn' | 'error';
  summary: string;
  durationMs: number;
  timestamp: number;
}

export interface MediaComment {
  id: string;
  targetKey: string;
  targetTitle?: string;
  targetKind: 'episode' | 'season' | 'movie' | 'series';
  authorName: string;
  text: string;
  rating?: number;
  likes: number;
  createdAt: number;
}

export interface MediaRatingSummary {
  targetKey: string;
  averageRating: number;
  totalRatings: number;
  likesCount: number;
  commentsCount: number;
  comments: MediaComment[];
}

export interface VisitorStats {
  totalVisitors: number;
  displayCount: string;
  todayVisitors: number;
  onlineNow: number;
  lastUpdatedAt: number;
  dailyHistory: {date: string; visits: number}[];
}

export interface SupportTicket {
  id: string;
  name: string;
  contact: string;
  category: 'playback' | 'request' | 'technical' | 'general';
  message: string;
  status: 'open' | 'resolved';
  createdAt: number;
}

export interface SourceHealthMetric {
  id: string;
  name: string;
  status: 'healthy' | 'degraded' | 'offline';
  latencyMs: number;
  lastCheckedAt: number;
  uptimePercent: number;
  activeStreams: number;
  issuesCount: number;
}

export interface SourceHealthSnapshot {
  ok: boolean;
  overallStatus: 'healthy' | 'degraded';
  avgLatencyMs: number;
  sources: SourceHealthMetric[];
  checkedAt: number;
}

export interface NotificationItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  poster: string;
  type: MediaType;
  badge?: string;
  timestamp: number;
}

export interface ReleaseNotification {
  id: string;
  title: string;
  url: string;
  poster?: string;
  episodeNumber?: string;
  createdAt?: number;
}
