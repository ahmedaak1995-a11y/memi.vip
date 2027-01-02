import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AnimatePresence, MotionConfig, motion, useScroll, useSpring} from 'motion/react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {
  ArrowRight,
  ArrowUp,
  Award,
  Bell,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Cloud,
  Crown,
  Download,
  Film,
  Headphones,
  Heart,
  Home,
  Layers,
  LogIn,
  LogOut,
  Menu,
  Play,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Star,
  Tv,
  User as UserIcon,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  DEFAULT_APP_DOWNLOAD_URL,
  DEFAULT_INSTAGRAM_URL,
  DEFAULT_INTRO_POSTER_URL,
  DEFAULT_INTRO_VIDEO_URL,
  DEFAULT_PLAYER_LOGO_URL,
  DEFAULT_TIKTOK_URL,
  INITIAL_VISITOR_BASELINE,
  MIMI_HORIZONTAL_LOGO_URL,
  MIMI_ICON_URL,
  MIMI_INTRO_LOGO_URL,
  MIMI_SITE_LOGO_URL,
} from './lib/branding.ts';
import {
  applyDeviceAttributes,
  detectDeviceProfile,
  formatVisitorCount,
  shouldShowAppDownloadLink,
} from './lib/deviceDetector.ts';
import {
  clearStaleContentCaches,
  extractConfigTimestampMs,
  hydrateCatalogCachesFromIDB,
  normalizeSiteSettings,
  readCachedCatalog,
  readCachedCatalogPage,
  readCachedRevision,
  readCachedSeriesDetail,
  readCachedSiteConfig,
  writeCachedCatalog,
  writeCachedCatalogPage,
  writeCachedRevision,
  writeCachedSeriesDetail,
  writeCachedSiteConfig,
} from './lib/catalogCache.ts';
import {initPwaRuntime} from './lib/pwaManager.ts';
import type {
  ActorFilmographyResponse,
  CastMember,
  HomeCatalog,
  MediaItem,
  ReleaseNotification,
  SeriesDetail,
  SiteSettings,
  SourceSectionMeta,
  SourceSectionResponse,
  VisitorStats,
  WatchDetail,
  WatchedEpisodeEntry,
  WatchHistoryItem,
} from './types.ts';
import {
  getCachedSectionClient,
  prefetchSectionClient,
  setCachedSectionClient,
} from './lib/sectionClientCache.ts';
import {formatEpisodeCount} from './lib/formatters.ts';
import {ActorAvatar} from './components/ActorAvatar.tsx';
import {CinematicIntro} from './components/CinematicIntro.tsx';
import {CinemaPlayer} from './components/CinemaPlayer.tsx';
import {MediaCard} from './components/MediaCard.tsx';
import {CarouselRow} from './components/CarouselRow.tsx';
import {CategoryDirectory} from './components/CategoryDirectory.tsx';
import {FeaturedShowcase} from './components/FeaturedShowcase.tsx';
import {LatestEpisodesShowcase} from './components/LatestEpisodesShowcase.tsx';
import {
  BorderBeam,
  SOURCE_MOVIE_SECTIONS,
  SOURCE_SERIES_SECTIONS,
  ScrollProgressRail,
  getSectionIcon,
} from './components/MotionPrimitives.tsx';
import {SourceCatalogBrowser} from './components/SourceCatalogBrowser.tsx';
import {RevealSection} from './components/RevealSection.tsx';
import {EpisodeBrowser} from './components/EpisodeBrowser.tsx';
import {
  NotificationDrawer,
  ToastHost,
  emitToast,
  loadReadNotifIds,
  persistReadNotifIds,
} from './components/NotificationCenter.tsx';
import {AdminDashboard} from './components/AdminDashboard.tsx';
import {AppDownloadPage} from './components/AppDownloadPage.tsx';
import {
  buildCatalogIndex,
  getEditionLabel,
  getOriginLabel,
  resolveItemOrigin,
  type OriginKey,
} from './lib/catalogOrganizer.ts';
import {CommunitySection} from './components/CommunitySection.tsx';
import {NativeGestureLayer} from './components/NativeGestureLayer.tsx';
import {NotificationPromptModal} from './components/NotificationPromptModal.tsx';
import {OfflineIndicator} from './components/OfflineIndicator.tsx';
import {PWAInstallButton} from './components/PWAInstallButton.tsx';
import {SafariInstallGate} from './components/SafariInstallGate.tsx';
import {SeriesDetailView} from './components/SeriesDetailView.tsx';
import {SupportModal} from './components/SupportModal.tsx';
import {useNativeHistoryBack} from './hooks/useNativeHistoryBack.ts';
import {useTvSpatialNavigation} from './hooks/useTvSpatialNavigation.ts';
import {
  buildPathForView,
  parseInitialRoute,
  slugMatchesTitle,
  slugPartiallyMatchesTitle,
  titleToCleanSlug,
} from './lib/slugs.ts';
import {auth, signInWithGoogle, signOutAccount} from './lib/firebase.ts';
import {
  ensureUserProfile,
  isVerifiedAdminUser,
  pinCuratedPickInCloud,
  removeCuratedPickInCloud,
  saveWatchHistoryInCloud,
  setEpisodeWatchedInCloud,
  subscribeCuratedPicks,
  subscribeSiteConfig,
  subscribeUserFavorites,
  subscribeUserHistory,
  subscribeUserWatched,
  syncGuestDataToCloud,
  toggleFavoriteInCloud,
} from './lib/cloudStore.ts';

type ViewState =
  | {kind: 'home'}
  | {kind: 'favorites'}
  | {kind: 'download'}
  | {kind: 'section'; group: 'series' | 'movies' | 'episodes'; sectionId: string}
  | {kind: 'catalog'; category: 'latest' | 'series' | 'movies' | 'archive'; title: string; page: number}
  | {kind: 'actor'; name: string; actorUrl?: string}
  | {kind: 'series'; url: string; fallbackItem?: MediaItem}
  | {kind: 'watch'; url: string; fallbackItem?: MediaItem};

const HISTORY_STORAGE_KEY = 'mimi_watch_history_v1';
const FAVORITES_STORAGE_KEY = 'mimi_favorites_v1';
const WATCHED_STORAGE_KEY = 'mimi_watched_episodes_v1';

const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'ميمي',
  tagline: 'عالم المسلسلات والأفلام',
  logoUrl: MIMI_ICON_URL,
  playerLogoUrl: DEFAULT_PLAYER_LOGO_URL,
  introLogoUrl: MIMI_INTRO_LOGO_URL,
  introMode: 'poster',
  introLogoEffect: 'clean-cinema-scale',
  introLogoOpacity: 1,
  introEnabled: true,
  introDurationMs: 2800,
  introSubtitle: '',
  introRibbonText: '',
  introShowRibbon: false,
  introShowLogo: true,
  introLogoScale: 1,
  introBgOverlayOpacity: 0.85,
  introVideoOpacity: 0.72,
  introBackdropUrl: DEFAULT_INTRO_POSTER_URL,
  introEffect: 'cinema-zoom',
  introTextEffect: 'word-cascade',
  introTitleEffect: 'gold-shimmer',
  introGlowColor: '#FF2442',
  introTextSize: 'md',
  introShowFilmstrip: false,
  introShowDivider: false,
  introShowSkipButton: false,
  introOncePerSession: true,
  introVideoUrl: DEFAULT_INTRO_VIDEO_URL,
  heroRotateMs: 7000,
  autoPlayNextEpisode: true,
  showPlayerWatermark: true,
  watermarkPosition: 'top-right',
  playerLogoEffect: 'kinetic-pulse-float',
  playerLogoSpeed: 1,
  playerLogoSize: 'sm',
  playerLogoOpacity: 0.9,
  playerLogoFrame: 'none',
  playerLogoFreeMode: false,
  playerLogoX: 94,
  playerLogoY: 6,
  playerLogoScalePct: 7.5,
  playerLogoRotation: 0,
  logoText: {
    enabled: false,
    text: 'ميمي',
    effect: 'slide-left',
    displayMode: 'repeat',
    position: 'left',
    durationSeconds: 5,
    intervalSeconds: 12,
    textColor: '#FFFFFF',
    bgStyle: 'glass',
    fontSize: 'sm',
    glowColor: '#ff1f4b',
    animationSpeed: 1,
    letterSpacing: 'normal',
    fontWeight: 'bold',
    borderStyle: 'gold',
  },
  siteControls: {
    showHero: true,
    showContinueWatching: true,
    showLatestEpisodes: true,
    showAllSeries: true,
    showMovies: true,
    showCompletedSeries: true,
    showCustomSections: true,
    showFavoritesNav: true,
    showDownloadNav: true,
    showSearchButton: true,
    showAccountButton: true,
    showTvClock: true,
    showSocialButtons: true,
    showVisitorCounter: true,
    showSupportButton: true,
    showNotificationsBell: true,
    instagramUrl: DEFAULT_INSTAGRAM_URL,
    tiktokUrl: DEFAULT_TIKTOK_URL,
    announcementEnabled: false,
    announcementText: '',
    announcementBg: 'gold',
    heroShowBadge: true,
    heroShowDescription: true,
    accentColor: '#ff1f4b',
    goldColor: '#ff4d6d',
    footerText: 'جميع الحقوق محفوظة لمنصة ميمي 2027',
    sectionTitles: {
      continueWatching: 'تابع المشاهدة',
      latestEpisodes: 'جديد الحلقات',
      allSeries: 'جديد المسلسلات',
      movies: 'جديد الأفلام',
      completedSeries: 'مسلسلات مدبلجة',
    },
    maintenanceMode: false,
    maintenanceMessage: 'المنصة تخضع لتحديث وتحسين شامل، سنعود خلال دقائق.',
    tvDefaultFocusGlow: true,
  },
  syncIntervalMinutes: 1,
  disabledServers: [],
  serverOrder: [],
  externalAppBanner: 'متصل بمنصة ميمي عبر API v5.0.0 الموحد',
  appDownloadUrl: DEFAULT_APP_DOWNLOAD_URL,
  configUpdatedAt: 0,
};

function isMimiAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.replace(/\/+$/, '') === '/memi';
}

function decodeBase64UrlClient(input: string): string {
  try {
    const padded = input
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(input.length / 4) * 4, '=');
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function getEmbedTargetFromQuery(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('embed') !== '1') return null;
  const directUrl = params.get('url')?.trim() || '';
  if (directUrl) return directUrl;
  const rawId = params.get('id')?.trim() || '';
  if (rawId) {
    const decoded = decodeBase64UrlClient(rawId).trim();
    return decoded || null;
  }
  return null;
}

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const {scrollYProgress} = useScroll();
  const smoothScrollProgress = useSpring(scrollYProgress, {
    stiffness: 210,
    damping: 30,
    restDelta: 0.001,
  });
  const [embedTarget] = useState<string | null>(() => getEmbedTargetFromQuery());
  const isEmbedMode = Boolean(embedTarget);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isMimiAdminPath());
  const [canShowAppDownload, setCanShowAppDownload] = useState<boolean>(() =>
    shouldShowAppDownloadLink(detectDeviceProfile()),
  );
  const [downloadHeaderAllowed, setDownloadHeaderAllowed] = useState<boolean>(true);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => {
    const cachedCfg = readCachedSiteConfig();
    return cachedCfg ? normalizeSiteSettings(cachedCfg, DEFAULT_SITE_SETTINGS) : DEFAULT_SITE_SETTINGS;
  });
  const [introDone, setIntroDone] = useState<boolean>(() => {
    if (isMimiAdminPath() || Boolean(getEmbedTargetFromQuery())) return true;
    const cachedCfg = readCachedSiteConfig();
    if (cachedCfg && cachedCfg.introEnabled === false) return true;
    const oncePerSession = cachedCfg ? Boolean(cachedCfg.introOncePerSession) : true;
    if (oncePerSession && typeof window !== 'undefined') {
      try {
        if (window.sessionStorage.getItem('mimi_intro_seen') === '1') return true;
      } catch {
        // Ignore storage restrictions
      }
    }
    return false;
  });
  const introPlayedOnceRef = useRef<boolean>(introDone);
  const [siteRevealActive, setSiteRevealActive] = useState<boolean>(false);
  const initialRouteRef = useRef(
    typeof window !== 'undefined' && !isMimiAdminPath() && !getEmbedTargetFromQuery()
      ? parseInitialRoute(window.location.pathname)
      : {type: 'home' as const},
  );
  const pendingSlugRef = useRef<string | null>(
    initialRouteRef.current.type === 'work-slug' ? initialRouteRef.current.slug : null,
  );
  const slugSearchAttemptedRef = useRef<boolean>(false);

  const [view, setView] = useState<ViewState>(() => {
    const target = getEmbedTargetFromQuery();
    if (target) return {kind: 'watch', url: target};
    const r = initialRouteRef.current;
    if (r.type === 'favorites') return {kind: 'favorites'};
    if (r.type === 'download') return {kind: 'download'};
    if (r.type === 'catalog') return {kind: 'catalog', category: r.category, title: r.title, page: 1};
    if (r.type === 'section') return {kind: 'section', group: r.group, sectionId: r.sectionId};
    if (r.type === 'actor') return {kind: 'actor', name: r.name};
    return {kind: 'home'};
  });
  const [historyStack, setHistoryStack] = useState<ViewState[]>([]);

  // Data states (instant 0ms paint from local SWR cache while background refresh runs)
  const [homeData, setHomeData] = useState<HomeCatalog | null>(() =>
    isMimiAdminPath() || Boolean(getEmbedTargetFromQuery()) ? null : readCachedCatalog(),
  );
  const [homeLoading, setHomeLoading] = useState<boolean>(() =>
    isMimiAdminPath() || Boolean(getEmbedTargetFromQuery()) ? true : !readCachedCatalog(),
  );
  const [homeError, setHomeError] = useState<string | null>(null);

  const [catalogItems, setCatalogItems] = useState<MediaItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [seriesDetail, setSeriesDetail] = useState<SeriesDetail | null>(null);
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(1);

  const [watchDetail, setWatchDetail] = useState<WatchDetail | null>(null);
  const [watchParentSeries, setWatchParentSeries] = useState<SeriesDetail | null>(null);
  const [watchLoading, setWatchLoading] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [watchRetryTick, setWatchRetryTick] = useState<number>(0);
  const [watchSelectedSeasonNum, setWatchSelectedSeasonNum] = useState<number>(1);

  const [actorDetail, setActorDetail] = useState<ActorFilmographyResponse | null>(null);
  const [actorLoading, setActorLoading] = useState(false);
  const [actorError, setActorError] = useState<string | null>(null);

  // Hero carousel, scroll parallax & live TV status clock
  const [heroIdx, setHeroIdx] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [parallaxY, setParallaxY] = useState(0);
  const [tvClock, setTvClock] = useState<string>(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });

  // Search overlay
  const [searchOpen, setSearchOpen] = useState(false);
  const [homeFilter, setHomeFilter] = useState<
    | 'all'
    | 'latest'
    | 'series'
    | 'movies'
    | 'turkish'
    | 'arabic'
    | 'ramadan'
    | 'foreign'
    | 'asian'
    | 'indian'
    | 'dubbed'
    | 'kids'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<'all' | 'series' | 'movie' | 'episode'>('all');
  const [searchResults, setSearchResults] = useState<MediaItem[]>([]);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Mobile drawer menu, mega-menus, notifications & support modal
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openMegaMenu, setOpenMegaMenu] = useState<'series' | 'movies' | null>(null);
  const [mobileSubmenuGroup, setMobileSubmenuGroup] = useState<'series' | 'movies' | null>(null);
  const [mobileExpandedGroup, setMobileExpandedGroup] = useState<'series' | 'movies' | null>('series');
  const [sectionsMeta, setSectionsMeta] = useState<SourceSectionMeta[]>([]);
  const [turkishHeroItems, setTurkishHeroItems] = useState<MediaItem[]>(() => {
    const cached = getCachedSectionClient('p:ti_all_series:1');
    return cached?.items?.slice(0, 12) ?? [];
  });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [playerFullscreen, setPlayerFullscreen] = useState(false);
  const [seenNotifCount, setSeenNotifCount] = useState(0);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => loadReadNotifIds());
  const [drawerDragX, setDrawerDragX] = useState(0);
  const [notifDragY, setNotifDragY] = useState(0);
  const [searchDragY, setSearchDragY] = useState(0);
  const dockSwipeStartRef = useRef<{x: number; y: number} | null>(null);
  const drawerSwipeStartRef = useRef<{x: number; y: number; t: number} | null>(null);
  const notifSwipeStartRef = useRef<{y: number; t: number} | null>(null);
  const searchSwipeStartRef = useRef<{x: number; y: number; t: number} | null>(null);
  const searchResultsScrollRef = useRef<HTMLDivElement>(null);
  const desktopNavRef = useRef<HTMLElement>(null);

  // Sync fullscreen status from CinemaPlayer so system/gesture back always exits fullscreen first
  useEffect(() => {
    const onFsEvent = (e: Event) => {
      const detail = (e as CustomEvent<{active?: boolean}>).detail;
      setPlayerFullscreen(Boolean(detail?.active));
    };
    window.addEventListener('mimi:player-fullscreen-change', onFsEvent);
    return () => window.removeEventListener('mimi:player-fullscreen-change', onFsEvent);
  }, []);

  // Close mega-menu on outside click or Escape key across desktop, tablet, and TV
  useEffect(() => {
    if (!openMegaMenu && !mobileSubmenuGroup) return;
    const onPointerDown = (e: PointerEvent) => {
      if (openMegaMenu && desktopNavRef.current && !desktopNavRef.current.contains(e.target as Node)) {
        setOpenMegaMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMegaMenu(null);
        setMobileSubmenuGroup(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMegaMenu, mobileSubmenuGroup]);

  // Silent background script: fetch latest Turkish series directly for Hero showcase
  // and warm up Series/Movies page 1 so opening any section feels instant.
  useEffect(() => {
    if (isAdminRoute || isEmbedMode) return;
    let active = true;
    const cacheKey = 'p:ti_all_series:1';
    const cached = getCachedSectionClient(cacheKey);
    if (cached?.items?.length) {
      setTurkishHeroItems(cached.items.slice(0, 12));
    }

    const fetchTurkishSilent = () => {
      fetch('/api/section?id=ti_all_series&mode=page&page=1')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: SourceSectionResponse | null) => {
          if (!active || !data?.ok || !Array.isArray(data.items) || data.items.length === 0) return;
          setCachedSectionClient(cacheKey, data);
          setTurkishHeroItems(data.items.slice(0, 12));
        })
        .catch(() => {
          // Silent failure — fallback to catalog Turkish episodes seamlessly
        });
    };

    fetchTurkishSilent();

    const warmTimer = window.setTimeout(() => {
      prefetchSectionClient('ti_all_series', 'page', 1);
      prefetchSectionClient('ti_all_movies', 'page', 1);
    }, 1200);

    return () => {
      active = false;
      window.clearTimeout(warmTimer);
    };
  }, [isAdminRoute, isEmbedMode]);

  useEffect(() => {
    let active = true;
    fetch('/api/sections')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: {ok?: boolean; sections?: SourceSectionMeta[]} | null) => {
        if (active && data?.ok && Array.isArray(data.sections)) {
          setSectionsMeta(data.sections);
        }
      })
      .catch(() => {
        // Silent fallback to built-in exact source list
      });
    return () => {
      active = false;
    };
  }, [homeData?.fetchedAt]);

  const openSourceSection = useCallback(
    (group: 'series' | 'movies' | 'episodes', sectionId: string) => {
      setOpenMegaMenu(null);
      setMobileSubmenuGroup(null);
      setMobileMenuOpen(false);
      setView({kind: 'section', group, sectionId});
      window.scrollTo({top: 0, behavior: 'smooth'});
    },
    [],
  );
  const [visitorStats, setVisitorStats] = useState<VisitorStats>({
    totalVisitors: INITIAL_VISITOR_BASELINE,
    displayCount: formatVisitorCount(INITIAL_VISITOR_BASELINE),
    todayVisitors: 0,
    onlineNow: 1,
    lastUpdatedAt: Date.now(),
    dailyHistory: [],
  });

  // Local fallback persistence + Firestore real-time cloud sync
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>(() =>
    loadStoredJson<WatchHistoryItem[]>(HISTORY_STORAGE_KEY, []),
  );
  const [favorites, setFavorites] = useState<MediaItem[]>(() =>
    loadStoredJson<MediaItem[]>(FAVORITES_STORAGE_KEY, []),
  );
  const [watchedEntries, setWatchedEntries] = useState<WatchedEpisodeEntry[]>(() =>
    loadStoredJson<WatchedEpisodeEntry[]>(WATCHED_STORAGE_KEY, []),
  );
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [cloudCuratedPicks, setCloudCuratedPicks] = useState<MediaItem[]>([]);
  const [pwaApplyUpdate, setPwaApplyUpdate] = useState<(() => void) | null>(null);
  const migratedUidRef = useRef<string | null>(null);
  const lastCloudSyncRef = useRef<{url: string; at: number}>({url: '', at: 0});
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const watchHistoryRef = useRef(watchHistory);
  watchHistoryRef.current = watchHistory;
  const watchedEntriesRef = useRef(watchedEntries);
  watchedEntriesRef.current = watchedEntries;
  const watchedUrlSet = useMemo(
    () => new Set(watchedEntries.filter((w) => w.watched).map((w) => w.url)),
    [watchedEntries],
  );
  const watchProgressMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const h of watchHistory) {
      if (h.durationSeconds > 0 && h.progressSeconds > 0) {
        map[h.url] = Math.min(100, (h.progressSeconds / h.durationSeconds) * 100);
      }
    }
    return map;
  }, [watchHistory]);

  const homeDataRef = useRef<HomeCatalog | null>(homeData);
  homeDataRef.current = homeData;

  const fetchHome = useCallback(async () => {
    setHomeLoading((prev) => (homeDataRef.current ? prev : true));
    setHomeError(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/home');
        if (!res.ok) throw new Error('تعذر تحميل الصفحة الرئيسية');
        const data: HomeCatalog = await res.json();
        setHomeData(data);
        writeCachedCatalog(data);
        setHomeError(null);
        setHomeLoading(false);
        return;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    }
    setHomeError((prev) =>
      homeDataRef.current ? prev : 'حدث خطأ مؤقت أثناء جلب البيانات، يرجى إعادة المحاولة.',
    );
    setHomeLoading(false);
  }, []);

  const silentRefreshHome = useCallback(async () => {
    try {
      const res = await fetch('/api/home', {cache: 'no-store'});
      if (res.ok) {
        const data: HomeCatalog = await res.json();
        setHomeData((prev) => {
          if (!prev) {
            writeCachedCatalog(data);
            return data;
          }
          // Non-destructive merge: never drop already-loaded items if upstream briefly returns partial data
          const mergeList = (nextList: MediaItem[] = [], prevList: MediaItem[] = []) => {
            if (nextList.length === 0) return prevList;
            const seen = new Set(nextList.map((i) => i.url));
            const merged = [...nextList];
            for (const old of prevList) {
              if (!seen.has(old.url)) {
                seen.add(old.url);
                merged.push(old);
              }
            }
            return merged;
          };
          const mergedCatalog: HomeCatalog = {
            ...data,
            featured: data.featured?.length ? data.featured : prev.featured,
            latestEpisodes: mergeList(data.latestEpisodes, prev.latestEpisodes),
            movies: mergeList(data.movies, prev.movies),
            allSeries: mergeList(data.allSeries, prev.allSeries),
            completedSeries: mergeList(data.completedSeries, prev.completedSeries),
            customSections:
              data.customSections?.length ? data.customSections : prev.customSections,
          };
          writeCachedCatalog(mergedCatalog);
          return mergedCatalog;
        });
        setHomeError(null);
      }
    } catch {
      // Keep current catalog seamlessly if background check skips
    }
  }, []);

  const fetchSiteConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/site-config', {cache: 'no-store'});
      if (!res.ok) return;
      const data = await res.json();
      if (data?.settings) {
        const remoteTs =
          typeof data.updatedAt === 'number'
            ? data.updatedAt
            : extractConfigTimestampMs(data.settings);
        const stamped: Partial<SiteSettings> = {
          ...data.settings,
          ...(remoteTs ? {configUpdatedAt: remoteTs} : {}),
        };
        setSiteSettings((prev) => {
          const prevTs = extractConfigTimestampMs(prev);
          if (prevTs > 0 && remoteTs > 0 && remoteTs <= prevTs) {
            return prev;
          }
          const normalized = normalizeSiteSettings(stamped, prev);
          writeCachedSiteConfig(normalized);
          if (!normalized.introEnabled) setIntroDone(true);
          return normalized;
        });
      }
    } catch {
      // Keep default site settings gracefully
    }
  }, []);

  // Live HH:MM clock for Android TV / Google TV 10-foot status bar
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setTvClock(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      );
    };
    const timer = window.setInterval(updateClock, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Auto-detect device/screen/browser/orientation profile and tag <html> attributes
  useEffect(() => {
    const syncDevice = () => {
      const profile = detectDeviceProfile();
      applyDeviceAttributes(profile);
      setCanShowAppDownload(shouldShowAppDownloadLink(profile));
    };
    syncDevice();
    window.addEventListener('resize', syncDevice, {passive: true});
    window.addEventListener('orientationchange', syncDevice, {passive: true});
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', syncDevice);
    }
    return () => {
      window.removeEventListener('resize', syncDevice);
      window.removeEventListener('orientationchange', syncDevice);
      if (vv) {
        vv.removeEventListener('resize', syncDevice);
      }
    };
  }, []);

  // Sync download page visibility (enabled + showInHeader) from admin settings
  useEffect(() => {
    if (isAdminRoute || isEmbedMode) return;
    let active = true;
    const syncDownloadVisibility = () => {
      fetch('/api/app-downloads/page', {cache: 'no-store'})
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!active || !data?.ok || !data.pageConfig) return;
          setDownloadHeaderAllowed(
            data.pageConfig.enabled !== false && data.pageConfig.showInHeader !== false,
          );
        })
        .catch(() => {
          // Keep current state silently
        });
    };
    syncDownloadVisibility();
    return () => {
      active = false;
    };
  }, [isAdminRoute, isEmbedMode, view.kind]);

  // Real live visitor counter (617K+ baseline, increments per session)
  useEffect(() => {
    if (isAdminRoute || isEmbedMode) return;
    let sessionId = '';
    try {
      sessionId = window.sessionStorage.getItem('mimi_visit_sid') || '';
      if (!sessionId) {
        sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        window.sessionStorage.setItem('mimi_visit_sid', sessionId);
      }
    } catch {
      sessionId = `s-${Date.now()}`;
    }
    const alreadyCounted = (() => {
      try {
        return window.sessionStorage.getItem('mimi_visit_recorded') === '1';
      } catch {
        return false;
      }
    })();

    if (alreadyCounted) {
      fetch('/api/stats')
        .then((r) => (r.ok ? r.json() : null))
        .then((d: {ok?: boolean; stats?: VisitorStats} | null) => {
          if (d?.stats) setVisitorStats(d.stats);
        })
        .catch(() => {});
    } else {
      fetch('/api/stats/visit', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({sessionId}),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: {ok?: boolean; stats?: VisitorStats} | null) => {
          if (d?.stats) {
            setVisitorStats(d.stats);
            try {
              window.sessionStorage.setItem('mimi_visit_recorded', '1');
            } catch {
              // ignore
            }
          }
        })
        .catch(() => {});
    }
  }, [isAdminRoute, isEmbedMode]);

  // Listen to browser navigation for hidden /mimi admin route
  useEffect(() => {
    const onPopState = () => {
      const admin = isMimiAdminPath();
      setIsAdminRoute(admin);
      if (admin) setIntroDone(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load home data & site config immediately in the background while the splash intro plays
  useEffect(() => {
    void fetchSiteConfig();
    if (!isAdminRoute && !isEmbedMode) {
      void fetchHome();
    }
  }, [fetchSiteConfig, fetchHome, isAdminRoute, isEmbedMode]);

  // Resolve direct deep-link Arabic work slugs (e.g. /المنظمة or /فاطمة-الحلقة-26)
  useEffect(() => {
    if (isAdminRoute || isEmbedMode) return;
    const slug = pendingSlugRef.current;
    if (!slug) return;

    const allItems: MediaItem[] = homeData
      ? [
          ...(homeData.featured || []),
          ...(homeData.allSeries || []),
          ...(homeData.movies || []),
          ...(homeData.completedSeries || []),
          ...(homeData.latestEpisodes || []),
          ...((homeData.customSections || []).flatMap((s) => s.items || [])),
        ]
      : [];

    const exact = allItems.find((item) => item?.title && slugMatchesTitle(slug, item.title));
    if (exact) {
      pendingSlugRef.current = null;
      setIntroDone(true);
      setView(
        exact.type === 'series'
          ? {kind: 'series', url: exact.url, fallbackItem: exact}
          : {kind: 'watch', url: exact.url, fallbackItem: exact},
      );
      return;
    }

    const partial = allItems.find((item) => item?.title && slugPartiallyMatchesTitle(slug, item.title));
    if (partial) {
      pendingSlugRef.current = null;
      setIntroDone(true);
      setView(
        partial.type === 'series'
          ? {kind: 'series', url: partial.url, fallbackItem: partial}
          : {kind: 'watch', url: partial.url, fallbackItem: partial},
      );
      return;
    }

    if (homeLoading || slugSearchAttemptedRef.current) return;
    slugSearchAttemptedRef.current = true;
    const query = slug.replace(/-/g, ' ').trim();
    if (!query) {
      pendingSlugRef.current = null;
      return;
    }

    let cancelled = false;
    void fetch(`/api/search?q=${encodeURIComponent(query)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {items?: MediaItem[]} | null) => {
        if (cancelled) return;
        const results = Array.isArray(data?.items) ? data.items : [];
        const match =
          results.find((item) => slugMatchesTitle(slug, item.title)) ||
          results.find((item) => slugPartiallyMatchesTitle(slug, item.title)) ||
          results[0];
        pendingSlugRef.current = null;
        if (match) {
          setIntroDone(true);
          setView(
            match.type === 'series'
              ? {kind: 'series', url: match.url, fallbackItem: match}
              : {kind: 'watch', url: match.url, fallbackItem: match},
          );
        }
      })
      .catch(() => {
        pendingSlugRef.current = null;
      });

    return () => {
      cancelled = true;
    };
  }, [homeData, homeLoading, isAdminRoute, isEmbedMode]);

  // Keep browser address bar & document.title synced with clean Arabic slugs (e.g. /المنظمة)
  useEffect(() => {
    if (typeof window === 'undefined' || isAdminRoute || isEmbedMode) return;
    // Wait until initial deep-link slug finishes resolving so we don't flash "/"
    if (pendingSlugRef.current && view.kind === 'home') return;

    const brandName = siteSettings.siteName || 'ميمي';
    const activeWorkTitle =
      view.kind === 'series'
        ? seriesDetail && seriesDetail.url === view.url
          ? seriesDetail.title
          : view.fallbackItem?.title
        : view.kind === 'watch'
          ? watchDetail && watchDetail.url === view.url
            ? watchDetail.title
            : view.fallbackItem?.title
          : undefined;

    const targetPath = buildPathForView(
      view.kind === 'series' || view.kind === 'watch'
        ? {kind: view.kind, url: view.url, fallbackTitle: view.fallbackItem?.title}
        : view,
      activeWorkTitle,
    );

    const safeDecode = (p: string) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    };

    if (targetPath && safeDecode(targetPath) !== safeDecode(window.location.pathname)) {
      try {
        // Preserve history sentinel state used by native Android/iOS swipe back
        window.history.replaceState(window.history.state, '', targetPath);
      } catch {
        // Ignore restricted history environments
      }
    }

    const pageTitle =
      view.kind === 'home'
        ? `${brandName} | عالم المسلسلات والأفلام`
        : view.kind === 'favorites'
          ? `قائمتي | ${brandName}`
          : view.kind === 'download'
            ? `تحميل التطبيق | ${brandName}`
            : view.kind === 'catalog'
              ? `${view.title} | ${brandName}`
              : view.kind === 'actor'
                ? `${view.name} | ${brandName}`
                : activeWorkTitle
                  ? `${titleToCleanSlug(activeWorkTitle).replace(/-/g, ' ') || activeWorkTitle} | ${brandName}`
                  : `${brandName} | عالم المسلسلات والأفلام`;
    document.title = pageTitle;
  }, [isAdminRoute, isEmbedMode, view, seriesDetail, watchDetail, siteSettings.siteName]);

  // Calm background sync aligned with server revision SSE — paused while user is watching video
  const viewKindRef = useRef<ViewState['kind']>(view.kind);
  viewKindRef.current = view.kind;
  const lastBgSyncRef = useRef<number>(Date.now());

  useEffect(() => {
    if (isAdminRoute || isEmbedMode) return;
    const intervalMs = 5 * 60 * 1000;
    const minFocusGapMs = 2 * 60 * 1000;

    const runQuietSync = (force = false) => {
      if (viewKindRef.current === 'watch') return;
      const now = Date.now();
      if (!force && now - lastBgSyncRef.current < minFocusGapMs) return;
      lastBgSyncRef.current = now;
      void silentRefreshHome();
      void fetchSiteConfig();
    };

    const interval = window.setInterval(() => runQuietSync(true), intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        runQuietSync(false);
      }
    };
    const onOnline = () => {
      runQuietSync(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);

    // Real-time Server-Sent Events subscription (only refreshes when server revision actually increases)
    let evtSource: EventSource | null = null;
    let refreshTimer: number | null = null;
    try {
      if (typeof EventSource !== 'undefined') {
        evtSource = new EventSource('/api/public/live-events');
        const handleRevisionPayload = (raw?: string) => {
          if (!raw) return;
          try {
            const parsed = JSON.parse(raw) as {revision?: number};
            const rev = Number(parsed?.revision || 0);
            if (rev > 0 && rev > readCachedRevision()) {
              clearStaleContentCaches();
              writeCachedRevision(rev);
              if (viewKindRef.current === 'watch') return;
              if (refreshTimer) window.clearTimeout(refreshTimer);
              refreshTimer = window.setTimeout(() => {
                runQuietSync(true);
              }, 900);
            }
          } catch {
            // Ignore malformed SSE payload
          }
        };
        evtSource.addEventListener('ready', (e) => {
          handleRevisionPayload((e as MessageEvent).data);
        });
        evtSource.addEventListener('update', (e) => {
          handleRevisionPayload((e as MessageEvent).data);
        });
      }
    } catch {
      // Fallback polling interval continues seamlessly
    }

    return () => {
      window.clearInterval(interval);
      if (refreshTimer) window.clearTimeout(refreshTimer);
      if (evtSource) evtSource.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [silentRefreshHome, fetchSiteConfig, isAdminRoute, isEmbedMode]);

  // Initialize two-tier IndexedDB cache hydration and cross-browser PWA Service Worker auto-updater
  useEffect(() => {
    let active = true;
    let disposePwa: (() => void) | null = null;

    void hydrateCatalogCachesFromIDB()
      .then((hydrated) => {
        if (!active) return;
        if (hydrated.home && hydrated.home.latestEpisodes.length > 0) {
          setHomeData((prev) => prev || hydrated.home);
        }
        if (hydrated.siteConfig) {
          setSiteSettings((prev) => {
            const incomingTs = extractConfigTimestampMs(hydrated.siteConfig);
            const currentTs = extractConfigTimestampMs(prev);
            return incomingTs > currentTs
              ? normalizeSiteSettings(hydrated.siteConfig!, prev)
              : prev;
          });
        }
      })
      .catch(() => {});

    void initPwaRuntime({
      onNeedRefresh(applyFn) {
        if (active) setPwaApplyUpdate(() => applyFn);
      },
    }).then((cleanup) => {
      if (active) disposePwa = cleanup;
      else cleanup();
    });

    return () => {
      active = false;
      disposePwa?.();
    };
  }, []);

  // Smooth scroll progress beam & parallax listener
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        setScrollProgress(max > 0 ? Math.min(1, y / max) : 0);
        setParallaxY(Math.min(120, y * 0.18));
        raf = 0;
      });
    };
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Firebase Auth listener & real-time Firestore cloud sync (with local guest fallback)
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (!user) {
        migratedUidRef.current = null;
        setAccountMenuOpen(false);
      }
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    const unsubCurated = subscribeCuratedPicks(
      (items) => setCloudCuratedPicks(items),
      () => {
        // Keep API catalog spotlight if curated read skips
      },
    );
    const unsubConfig = subscribeSiteConfig(
      (remote) => {
        const remoteTs = extractConfigTimestampMs(remote);
        setSiteSettings((prev) => {
          const prevTs = extractConfigTimestampMs(prev);
          // Prevent stale Firestore documents (including remoteTs === 0) from overwriting newer Express admin saves
          if (prevTs > 0 && remoteTs <= prevTs) {
            return prev;
          }
          const next = normalizeSiteSettings(remote, prev);
          writeCachedSiteConfig(next);
          if (!next.introEnabled) setIntroDone(true);
          return next;
        });
      },
      () => {
        // Keep server-fetched config fallback
      },
    );
    return () => {
      unsubCurated();
      unsubConfig();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !cloudUser || !cloudUser.emailVerified) return;
    let active = true;

    (async () => {
      try {
        await ensureUserProfile(cloudUser);
        if (active && migratedUidRef.current !== cloudUser.uid) {
          migratedUidRef.current = cloudUser.uid;
          await syncGuestDataToCloud(
            cloudUser.uid,
            favoritesRef.current,
            watchHistoryRef.current,
            watchedEntriesRef.current,
          );
        }
      } catch {
        // Errors surface via ErrorBoundary/structured Firestore handler
      }
    })();

    const unsubFav = subscribeUserFavorites(cloudUser.uid, (cloudFavs) => {
      setFavorites(cloudFavs);
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(cloudFavs));
      } catch {
        // Ignore storage quota issues
      }
    });

    const unsubHist = subscribeUserHistory(cloudUser.uid, (cloudHist) => {
      setWatchHistory(cloudHist);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(cloudHist));
      } catch {
        // Ignore storage quota issues
      }
    });

    const unsubWatched = subscribeUserWatched(cloudUser.uid, (cloudWatchedUrls) => {
      const entries: WatchedEpisodeEntry[] = cloudWatchedUrls.map((url) => ({
        url,
        title: 'حلقة',
        watched: true,
        updatedAt: Date.now(),
      }));
      setWatchedEntries(entries);
      try {
        localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(entries));
      } catch {
        // Ignore storage quota issues
      }
    });

    return () => {
      active = false;
      unsubFav();
      unsubHist();
      unsubWatched();
    };
  }, [authReady, cloudUser]);

  const catalogIndex = useMemo(() => buildCatalogIndex(homeData), [homeData]);

  // Hero auto-rotation: silently prioritizes the latest Turkish series episodes directly,
  // preserving admin-pinned picks if any, and deduplicating by normalized title/series key.
  const featured = useMemo(() => {
    const latestEps = homeData?.latestEpisodes ?? [];
    const turkishLatestEpisodes = latestEps.filter((item) => {
      const origin = resolveItemOrigin(item, catalogIndex);
      if (origin === 'turkish') return true;
      return /تركي|تركية|مدبلج للعربية.*ترك|turk/i.test(item.title || '');
    });

    const fallbackBase = homeData?.featured ?? [];
    const combined = [
      ...cloudCuratedPicks,
      ...turkishLatestEpisodes,
      ...turkishHeroItems,
      ...fallbackBase,
    ];

    const seenUrls = new Set<string>();
    const seenKeys = new Set<string>();
    const out: MediaItem[] = [];

    for (const item of combined) {
      if (!item?.url || seenUrls.has(item.url)) continue;
      const baseTitle = (item.title || '')
        .replace(/^(?:مسلسل|فيلم|حلقة)\s+/i, '')
        .replace(/\s*(?:الحلقة|حلقة|الموسم|موسم)\s*\d+.*$/i, '')
        .replace(/\s*(?:مترجم|مدبلج|اون لاين|أون لاين|كامل|جودة عالية|hd|4k).*$/i, '')
        .trim()
        .toLowerCase();
      const key = baseTitle.length >= 2 ? baseTitle : item.url;
      if (seenKeys.has(key)) continue;
      seenUrls.add(item.url);
      seenKeys.add(key);
      out.push(item);
      if (out.length >= 8) break;
    }

    return out.length > 0 ? out : fallbackBase.slice(0, 8);
  }, [homeData, cloudCuratedPicks, catalogIndex, turkishHeroItems]);
  const picksStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (featured.length <= 1 || view.kind !== 'home') return;
    const rotateMs = Math.max(3000, Math.min(20000, siteSettings.heroRotateMs || 7000));
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % featured.length);
    }, rotateMs);
    return () => window.clearInterval(timer);
  }, [featured.length, view.kind, heroIdx, siteSettings.heroRotateMs]);

  const selectHeroIndex = useCallback(
    (idx: number) => {
      if (featured.length === 0) return;
      const safeIdx = ((idx % featured.length) + featured.length) % featured.length;
      setHeroIdx(safeIdx);
      const strip = picksStripRef.current;
      const child = strip?.children[safeIdx] as HTMLElement | undefined;
      if (child) {
        child.scrollIntoView({behavior: 'smooth', block: 'nearest', inline: 'center'});
      }
    },
    [featured.length],
  );

  const navigateTo = useCallback(
    (next: ViewState) => {
      setHistoryStack((prev) => [...prev.slice(-12), view]);
      setView(next);
      window.scrollTo({top: 0, behavior: 'smooth'});
    },
    [view],
  );

  const goBack = useCallback(() => {
    setHistoryStack((prev) => {
      if (prev.length === 0) {
        setView({kind: 'home'});
        return [];
      }
      const copy = [...prev];
      const last = copy.pop()!;
      setView(last);
      return copy;
    });
    window.scrollTo({top: 0, behavior: 'smooth'});
  }, []);

  const handleOpenMedia = useCallback(
    (item: MediaItem) => {
      setSearchOpen(false);
      if (item.type === 'series') {
        navigateTo({kind: 'series', url: item.url, fallbackItem: item});
      } else {
        navigateTo({kind: 'watch', url: item.url, fallbackItem: item});
      }
    },
    [navigateTo],
  );

  const handleOpenActor = useCallback(
    (name: string, actorUrl?: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setSearchOpen(false);
      navigateTo({kind: 'actor', name: trimmed, actorUrl});
    },
    [navigateTo],
  );

  // Load Catalog page (instant cache-first render + silent background refresh)
  useEffect(() => {
    if (view.kind !== 'catalog') return;
    let cancelled = false;
    const cached = readCachedCatalogPage(view.category, view.page);
    if (cached && cached.length > 0) {
      setCatalogItems(cached);
      setCatalogLoading(false);
    } else {
      setCatalogLoading(true);
    }
    (async () => {
      try {
        const res = await fetch(
          `/api/catalog?category=${encodeURIComponent(view.category)}&page=${view.page}`,
        );
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.items)) {
          setCatalogItems(data.items);
          writeCachedCatalogPage(view.category, view.page, data.items);
        }
      } catch {
        if (!cancelled && !cached) setCatalogItems([]);
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view]);

  // Load Series detail (instant cache-first render + silent background refresh)
  useEffect(() => {
    if (view.kind !== 'series') return;
    let cancelled = false;
    const cached = readCachedSeriesDetail(view.url);
    const applySeason = (data: SeriesDetail) => {
      if (data.seasons && data.seasons.length > 0) {
        const watchedSeason = data.seasons.find((s) =>
          s.episodes.some((ep) => watchedUrlSet.has(ep.url)),
        );
        setSelectedSeasonNum(watchedSeason ? watchedSeason.number : data.seasons[0].number);
      } else {
        setSelectedSeasonNum(1);
      }
    };
    if (cached) {
      setSeriesDetail(cached);
      applySeason(cached);
      setSeriesLoading(false);
    } else {
      setSeriesLoading(true);
      setSeriesDetail(null);
    }
    (async () => {
      try {
        const res = await fetch(`/api/series?url=${encodeURIComponent(view.url)}`);
        if (!res.ok) throw new Error('failed');
        const data: SeriesDetail = await res.json();
        if (!cancelled) {
          setSeriesDetail(data);
          writeCachedSeriesDetail(view.url, data);
          if (!cached) {
            applySeason(data);
          }
        }
      } catch {
        if (!cancelled && !cached && view.fallbackItem) {
          setSeriesDetail({
            title: view.fallbackItem.title,
            url: view.url,
            cover: view.fallbackItem.poster,
            story: '',
            cast: [],
            episodes: [],
          });
        }
      } finally {
        if (!cancelled) setSeriesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view]);

  // Load Watch detail
  useEffect(() => {
    if (view.kind !== 'watch') return;

    let cancelled = false;
    setWatchLoading(true);
    setWatchError(null);
    setWatchDetail(null);
    setWatchParentSeries(null);

    (async () => {
      try {
        const res = await fetch(`/api/watch?url=${encodeURIComponent(view.url)}`);
        if (!res.ok) throw new Error('تعذر جلب مشغلات الحلقة');
        const data: WatchDetail = await res.json();
        if (!cancelled) {
          setWatchDetail(data);
          // Automatically hydrate full parent work/series details so Latest Episodes open the complete work page WITH the selected episode playing!
          if (data.type === 'episode' && data.seriesUrl) {
            const syncSeasonFromParent = (parent: SeriesDetail) => {
              if (!parent.seasons || parent.seasons.length === 0) return;
              const match = parent.seasons.find((s) =>
                s.episodes.some((ep) => ep.url === data.url),
              );
              if (match) {
                setWatchSelectedSeasonNum(match.number);
              } else if (!data.seasons || data.seasons.length === 0) {
                setWatchSelectedSeasonNum(parent.seasons[0].number);
              }
            };
            const cachedSeries = readCachedSeriesDetail(data.seriesUrl);
            if (cachedSeries) {
              setWatchParentSeries(cachedSeries);
              syncSeasonFromParent(cachedSeries);
            } else {
              void fetch(`/api/series?url=${encodeURIComponent(data.seriesUrl)}`)
                .then((r) => (r.ok ? r.json() : null))
                .then((s: SeriesDetail | null) => {
                  if (!cancelled && s && s.title) {
                    setWatchParentSeries(s);
                    syncSeasonFromParent(s);
                    writeCachedSeriesDetail(data.seriesUrl!, s);
                  }
                })
                .catch(() => {});
            }
          }
          // Auto-select strictly the season containing the currently playing episode
          if (data.seasons && data.seasons.length > 0) {
            const currentSeason = data.seasons.find((s) =>
              s.episodes.some((ep) => ep.url === data.url),
            );
            setWatchSelectedSeasonNum(
              currentSeason ? currentSeason.number : data.seasons[0].number,
            );
          } else {
            setWatchSelectedSeasonNum(1);
          }
          // Immediately record entry in watch history
          setWatchHistory((prev) => {
            const existing = prev.find((h) => h.url === data.url);
            const entry: WatchHistoryItem = {
              url: data.url,
              title: data.title,
              poster: data.poster || view.fallbackItem?.poster || '',
              type: data.type,
              seriesTitle: data.seriesTitle,
              seriesUrl: data.seriesUrl,
              episodeNumber: data.episodeNumber,
              progressSeconds: existing?.progressSeconds || 0,
              durationSeconds: existing?.durationSeconds || 0,
              updatedAt: Date.now(),
            };
            const updated = [entry, ...prev.filter((h) => h.url !== data.url)].slice(0, 16);
            localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
            return updated;
          });
          if (cloudUser?.emailVerified) {
            const existing = watchHistoryRef.current.find((h) => h.url === data.url);
            void saveWatchHistoryInCloud(cloudUser.uid, {
              url: data.url,
              title: data.title,
              poster: data.poster || view.fallbackItem?.poster || '',
              type: data.type,
              seriesTitle: data.seriesTitle,
              seriesUrl: data.seriesUrl,
              episodeNumber: data.episodeNumber,
              progressSeconds: existing?.progressSeconds || 0,
              durationSeconds: existing?.durationSeconds || 0,
              updatedAt: Date.now(),
            }).catch(() => {});
          }
        }
      } catch {
        if (!cancelled) {
          setWatchError('تعذر تحميل السيرفرات لهذه الحلقة حالياً، يرجى المحاولة مرة أخرى.');
          emitToast({type: 'error', message: 'تعذر تحميل سيرفرات المشاهدة، يرجى إعادة المحاولة.'});
        }
      } finally {
        if (!cancelled) setWatchLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [view.kind, view.kind === 'watch' ? view.url : '', watchRetryTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load Actor filmography
  useEffect(() => {
    if (view.kind !== 'actor') return;
    let cancelled = false;
    setActorLoading(true);
    setActorError(null);
    setActorDetail(null);
    (async () => {
      try {
        const params = new URLSearchParams({name: view.name});
        if (view.actorUrl) params.set('url', view.actorUrl);
        const res = await fetch(`/api/actor?${params.toString()}`);
        if (!res.ok) throw new Error('failed');
        const data: ActorFilmographyResponse = await res.json();
        if (!cancelled) setActorDetail(data);
      } catch {
        if (!cancelled) {
          setActorError('تعذر جلب أعمال هذا الممثل حالياً، يرجى المحاولة مرة أخرى.');
        }
      } finally {
        if (!cancelled) setActorLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view]);

  // Live search effect
  useEffect(() => {
    if (!searchOpen) return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [searchOpen]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (!cancelled) setSearchResults(data.items || []);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  // Unified Priority Back Action for Android Hardware/Gesture Back, iOS Edge-Swipe Back & TV Remote
  const handleGestureBack = useCallback(() => {
    if (playerFullscreen) {
      window.dispatchEvent(new CustomEvent('mimi:exit-player-fullscreen'));
      setPlayerFullscreen(false);
    } else if (searchOpen) {
      setSearchOpen(false);
    } else if (mobileMenuOpen) {
      setMobileMenuOpen(false);
    } else if (notificationsOpen) {
      setNotificationsOpen(false);
    } else if (supportOpen) {
      setSupportOpen(false);
    } else if (mobileSubmenuGroup) {
      setMobileSubmenuGroup(null);
    } else if (openMegaMenu) {
      setOpenMegaMenu(null);
    } else if (view.kind !== 'home') {
      goBack();
    }
  }, [
    playerFullscreen,
    searchOpen,
    mobileMenuOpen,
    notificationsOpen,
    supportOpen,
    mobileSubmenuGroup,
    openMegaMenu,
    view.kind,
    goBack,
  ]);

  const canGoBackAny =
    playerFullscreen ||
    searchOpen ||
    mobileMenuOpen ||
    notificationsOpen ||
    supportOpen ||
    Boolean(mobileSubmenuGroup) ||
    Boolean(openMegaMenu) ||
    view.kind !== 'home';

  const contextualBackLabel = playerFullscreen
    ? 'خروج من ملء الشاشة'
    : searchOpen || mobileMenuOpen || notificationsOpen || supportOpen || mobileSubmenuGroup || openMegaMenu
      ? 'إغلاق'
      : 'رجوع';

  const {exitToastVisible} = useNativeHistoryBack({
    disabled: !introDone || isAdminRoute || isEmbedMode,
    canGoBack: canGoBackAny,
    onBack: handleGestureBack,
  });

  const handlePullRefresh = useCallback(async () => {
    await Promise.allSettled([silentRefreshHome(), fetchSiteConfig()]);
  }, [silentRefreshHome, fetchSiteConfig]);

  // Android TV & Smart TV spatial D-Pad navigation + remote Back key
  useTvSpatialNavigation({
    disabled: !introDone || isAdminRoute,
    onBack: handleGestureBack,
  });

  // Global keyboard shortcuts (Escape / Search)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (view.kind !== 'home') {
          goBack();
        }
      } else if ((e.key === '/' || (e.key === 'k' && (e.ctrlKey || e.metaKey))) && !searchOpen) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen, view.kind, goBack]);

  const handlePlayerProgress = useCallback(
    (currentTime: number, duration: number) => {
      if (!watchDetail) return;
      const now = Date.now();
      setWatchHistory((prev) => {
        const updated = prev.map((h) =>
          h.url === watchDetail.url
            ? {
                ...h,
                progressSeconds: currentTime,
                durationSeconds: duration,
                updatedAt: now,
              }
            : h,
        );
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
        return updated;
      });

      if (cloudUser?.emailVerified) {
        const last = lastCloudSyncRef.current;
        const due = last.url !== watchDetail.url || now - last.at >= 12000;
        if (due && currentTime > 2) {
          lastCloudSyncRef.current = {url: watchDetail.url, at: now};
          void saveWatchHistoryInCloud(cloudUser.uid, {
            url: watchDetail.url,
            title: watchDetail.title,
            poster: watchDetail.poster || '',
            type: watchDetail.type,
            seriesTitle: watchDetail.seriesTitle,
            seriesUrl: watchDetail.seriesUrl,
            episodeNumber: watchDetail.episodeNumber,
            progressSeconds: currentTime,
            durationSeconds: duration,
            updatedAt: now,
          }).catch(() => {});
        }
      }
    },
    [watchDetail, cloudUser],
  );

  const toggleFavorite = useCallback(
    (item: MediaItem) => {
      const currentlySaved = favoritesRef.current.some((f) => f.url === item.url);
      setFavorites((prev) => {
        const exists = prev.some((f) => f.url === item.url);
        const next = exists ? prev.filter((f) => f.url !== item.url) : [item, ...prev].slice(0, 30);
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
      if (cloudUser?.emailVerified) {
        void toggleFavoriteInCloud(cloudUser.uid, item, !currentlySaved).catch(() => {});
      }
    },
    [cloudUser],
  );

  const toggleEpisodeWatched = useCallback(
    (item: MediaItem, seriesUrl?: string) => {
      const currentlyWatched = watchedEntriesRef.current.some(
        (w) => w.url === item.url && w.watched,
      );
      const nextWatched = !currentlyWatched;
      setWatchedEntries((prev) => {
        const without = prev.filter((w) => w.url !== item.url);
        const next = nextWatched
          ? [
              {
                url: item.url,
                title: item.title,
                seriesUrl,
                episodeNumber: item.episodeNumber,
                watched: true,
                updatedAt: Date.now(),
              },
              ...without,
            ].slice(0, 400)
          : without;
        try {
          localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota issues
        }
        return next;
      });

      if (cloudUser?.emailVerified) {
        void setEpisodeWatchedInCloud(
          cloudUser.uid,
          {
            url: item.url,
            title: item.title,
            seriesUrl,
            episodeNumber: item.episodeNumber,
          },
          nextWatched,
        ).catch(() => {});
      }
    },
    [cloudUser],
  );

  const handleGoogleSignIn = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } catch {
      // Handled gracefully
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy]);

  const handleSignOut = useCallback(async () => {
    setAccountMenuOpen(false);
    await signOutAccount();
  }, []);

  const currentHero = featured[heroIdx] || featured[0];
  const watchUrlKey = view.kind === 'watch' ? view.url : '';
  const lockedResumeRef = useRef<{url: string; seconds: number}>({url: '', seconds: 0});
  const savedProgressForWatch = useMemo(() => {
    if (!watchUrlKey) return 0;
    if (lockedResumeRef.current.url !== watchUrlKey) {
      const found = watchHistoryRef.current.find((h) => h.url === watchUrlKey)?.progressSeconds || 0;
      lockedResumeRef.current = {url: watchUrlKey, seconds: found};
    }
    return lockedResumeRef.current.seconds;
  }, [watchUrlKey]);

  if (isAdminRoute) {
    return (
      <AdminDashboard
        onExitAdmin={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
          setIntroDone(true);
          void fetchHome();
          void fetchSiteConfig();
        }}
        onSettingsUpdated={(updated) => {
          setSiteSettings(updated);
        }}
        onCatalogMutated={() => {
          void fetchHome();
        }}
      />
    );
  }

  if (isEmbedMode && view.kind === 'watch') {
    return (
      <div className="min-h-dvh bg-black text-white flex flex-col items-center justify-center p-0 sm:p-3">
        <div className="w-full max-w-[1440px]">
          {watchError ? (
            <div className="w-full aspect-video rounded-xl noir-surface flex flex-col items-center justify-center p-6 text-center gap-4">
              <p className="text-base font-semibold text-white">{watchError}</p>
              <button
                type="button"
                onClick={() => setWatchRetryTick((t) => t + 1)}
                className="btn-cinema-primary px-5 py-2.5 rounded-xl font-bold text-sm cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <CinemaPlayer
              episodeUrl={view.url}
              title={watchDetail?.title || ''}
              poster={watchDetail?.poster || ''}
              servers={watchDetail?.servers || []}
              initialTime={savedProgressForWatch}
              externalLoading={watchLoading || !watchDetail}
              hasNextEpisode={Boolean(watchDetail?.nextEpisode)}
              nextEpisodeTitle={watchDetail?.nextEpisode?.title}
              autoPlayNext={siteSettings.autoPlayNextEpisode}
              showWatermark={siteSettings.showPlayerWatermark}
              watermarkPosition={siteSettings.watermarkPosition}
              logoUrl={siteSettings.playerLogoUrl || DEFAULT_PLAYER_LOGO_URL}
              logoEffectId={siteSettings.playerLogoEffect || 'kinetic-pulse-float'}
              logoSpeed={siteSettings.playerLogoSpeed}
              logoSize={siteSettings.playerLogoSize}
              logoOpacity={siteSettings.playerLogoOpacity}
              logoFrame={siteSettings.playerLogoFrame || 'none'}
              logoFreeMode={siteSettings.playerLogoFreeMode}
              logoX={siteSettings.playerLogoX}
              logoY={siteSettings.playerLogoY}
              logoScalePct={siteSettings.playerLogoScalePct}
              logoRotation={siteSettings.playerLogoRotation}
              logoText={siteSettings.logoText}
              coverStyleId={siteSettings.playerLogoCoverStyle || 'obsidian-gold'}
              coverPhrasesEnabled={siteSettings.playerCoverPhrasesEnabled ?? false}
              coverPhrases={siteSettings.playerCoverPhrases}
              coverCycleMs={siteSettings.playerCoverCycleMs || 3600}
              coverSecondaryEnabled={siteSettings.playerCoverSecondaryEnabled ?? false}
              coverSecondaryCorner={siteSettings.playerCoverSecondaryCorner || 'top-left'}
              onNextEpisode={() => {
                if (watchDetail?.nextEpisode) {
                  setView({kind: 'watch', url: watchDetail.nextEpisode.url});
                }
              }}
              onRefreshServers={async () => {
                if (!watchDetail?.url) return;
                try {
                  const res = await fetch(
                    `/api/watch?url=${encodeURIComponent(watchDetail.url)}&refresh=1`,
                  );
                  if (res.ok) {
                    const fresh: WatchDetail = await res.json();
                    setWatchDetail(fresh);
                  }
                } catch {
                  // Keep current streams
                }
              }}
              onProgress={handlePlayerProgress}
            />
          )}
        </div>
      </div>
    );
  }

  const sc = siteSettings.siteControls;
  const shouldShowIntro = (() => {
    if (introDone || introPlayedOnceRef.current || !siteSettings.introEnabled) return false;
    if (siteSettings.introOncePerSession && typeof window !== 'undefined') {
      try {
        if (window.sessionStorage.getItem('mimi_intro_seen') === '1') {
          introPlayedOnceRef.current = true;
          return false;
        }
      } catch {
        // Ignore session storage issues
      }
    }
    return true;
  })();

  const releaseNotifications = useMemo<ReleaseNotification[]>(() => {
    return (homeData?.latestEpisodes || []).slice(0, 24).map((ep, idx) => ({
      id: ep.id || ep.url,
      title: ep.title,
      url: ep.url,
      poster: ep.poster,
      episodeNumber: ep.episodeNumber,
      createdAt: Date.now() - idx * 3600_000,
    }));
  }, [homeData?.latestEpisodes]);

  const unreadNotifCount = useMemo(
    () => releaseNotifications.filter((n) => !readNotifIds.has(n.id)).length,
    [releaseNotifications, readNotifIds],
  );

  const handleMarkNotifRead = useCallback((id: string) => {
    setReadNotifIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      persistReadNotifIds(next);
      return next;
    });
  }, []);

  const handleMarkAllNotifsRead = useCallback(() => {
    setReadNotifIds((prev) => {
      const next = new Set(prev);
      for (const n of releaseNotifications) next.add(n.id);
      persistReadNotifIds(next);
      return next;
    });
    emitToast({type: 'success', message: 'تم تحديد جميع الإشعارات كمقروءة'});
  }, [releaseNotifications]);

  if (sc?.maintenanceMode && !isAdminRoute && !isVerifiedAdminUser(cloudUser)) {
    return (
      <div className="min-h-dvh bg-[#060305] text-white flex flex-col items-center justify-center px-6 text-center gap-5">
        <img
          src={MIMI_SITE_LOGO_URL || siteSettings.logoUrl || MIMI_ICON_URL}
          alt={siteSettings.siteName || 'ميمي'}
          className="h-14 sm:h-16 w-auto object-contain drop-shadow-[0_6px_24px_rgba(255,31,75,0.45)]"
        />
        <h1 className="text-3xl sm:text-4xl font-bold text-white leading-tight">
          {siteSettings.siteName || 'ميمي'}
        </h1>
        <p className="text-sm sm:text-base text-zinc-300 max-w-md leading-relaxed">
          {sc.maintenanceMessage || 'المنصة تخضع لتحديث وتحسين شامل، سنعود خلال دقائق.'}
        </p>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-dvh mimi-ambient-bg text-slate-100 flex flex-col w-full max-w-full overflow-x-clip">
      <ScrollProgressRail />
      {/* Native iOS & Android Gesture Layer (Dual-Edge Swipe Back + Pull-to-Refresh + Exit Guard) */}
      {!isAdminRoute && !isEmbedMode && (
        <NativeGestureLayer
          disabled={!introDone}
          canGoBack={canGoBackAny}
          backLabel={contextualBackLabel}
          exitToastVisible={exitToastVisible}
          canRefresh={
            !playerFullscreen &&
            !searchOpen &&
            !mobileMenuOpen &&
            !notificationsOpen &&
            !supportOpen &&
            !mobileSubmenuGroup &&
            !openMegaMenu &&
            (view.kind === 'home' || view.kind === 'catalog')
          }
          onBack={handleGestureBack}
          onRefresh={handlePullRefresh}
        />
      )}

      {/* Latest-Episodes Rotating Poster Cinema Intro (clean matte icon only — zero neon, zero words, zero loader) */}
      {shouldShowIntro && (
        <CinematicIntro
          settings={siteSettings}
          posters={(homeData?.latestEpisodes || [])
            .map((ep) => ({url: ep.poster || '', title: ep.title}))
            .filter((p) => Boolean(p.url))
            .slice(0, 12)}
          onComplete={() => {
            introPlayedOnceRef.current = true;
            if (siteSettings.introOncePerSession) {
              try {
                window.sessionStorage.setItem('mimi_intro_seen', '1');
              } catch {
                // Ignore storage issues
              }
            }
            setIntroDone(true);
            setSiteRevealActive(true);
            window.setTimeout(() => setSiteRevealActive(false), 950);
          }}
        />
      )}

      {/* Admin-Controlled Announcement Banner */}
      {sc?.announcementEnabled && (sc.announcementText || '').trim() && (
        <div
          className={`relative z-50 px-4 py-2 text-center text-xs sm:text-sm font-bold leading-relaxed ${
            sc.announcementBg === 'obsidian'
              ? 'bg-[#0E0D12] border-b border-white/[0.08] text-slate-100'
              : 'bg-gradient-to-l from-[#be123c] via-[#FF2442] to-[#be123c] text-white'
          }`}
        >
          {sc.announcementText}
        </div>
      )}

      {/* Top scroll progress handled by spring-smoothed <ScrollProgressRail /> */}

      {/* Tablet Right-Edge Slender Vertical Icon Rail (matches attached tablet mockup) */}
      {!playerFullscreen && (
        <aside
          aria-label="تنقل سريع"
          className="hidden md:flex lg:hidden fixed right-2 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-2 py-3 px-1.5 rounded-2xl mimi-glass-bar border shadow-[0_14px_38px_-12px_rgba(0,0,0,0.85)]"
        >
          {[
            {key: 'home', icon: Home, label: 'الرئيسية', active: view.kind === 'home', go: () => { setHomeFilter('all'); navigateTo({kind: 'home'}); }},
            {key: 'series', icon: Tv, label: 'المسلسلات', active: view.kind === 'section' && view.group === 'series', go: () => openSourceSection('series', 'ti_all_series')},
            {key: 'movies', icon: Clapperboard, label: 'الأفلام', active: view.kind === 'section' && view.group === 'movies', go: () => openSourceSection('movies', 'ti_all_movies')},
            {key: 'episodes', icon: Layers, label: 'الحلقات', active: view.kind === 'section' && view.group === 'episodes', go: () => openSourceSection('episodes', 'ti_all_episodes')},
            {key: 'favorites', icon: Heart, label: 'قائمتي', active: view.kind === 'favorites', go: () => navigateTo({kind: 'favorites'})},
          ].map((rail) => {
            const RIcon = rail.icon;
            return (
              <button
                key={rail.key}
                type="button"
                title={rail.label}
                aria-label={rail.label}
                onClick={rail.go}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                  rail.active
                    ? 'bg-[#FF2442] text-white shadow-[0_6px_18px_-4px_rgba(255,36,66,0.75)]'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <RIcon className="w-[18px] h-[18px]" strokeWidth={rail.active ? 2.3 : 1.8} />
              </button>
            );
          })}
        </aside>
      )}

      {/* Unified Full-Width Cinema Shell with Automatic Cinematic Reveal After Intro */}
      <div
        className={`flex flex-col flex-1 w-full max-w-full min-w-0 min-h-dvh md:pr-14 lg:pr-0 ${
          siteRevealActive && !playerFullscreen ? 'animate-site-reveal' : ''
        }`}
      >
      <div className="flex flex-col flex-1 min-w-0 w-full max-w-full min-h-dvh">
        {/* Unified Responsive Obsidian-Glass Header (Mobile / Tablet / Desktop / TV) */}
        <header
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
            e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
          }}
          className={`${
            playerFullscreen ? 'hidden' : ''
          } ${
            view.kind === 'home' ? 'lg:fixed lg:inset-x-0 lg:top-0' : 'sticky top-0'
          } sticky top-0 z-40 w-full min-w-0 pt-[env(safe-area-inset-top)] transition-all duration-300 ${
            view.kind === 'home' && scrollProgress < 0.04
              ? 'bg-[#060305]/78 lg:bg-gradient-to-b lg:from-[#060305]/90 lg:via-[#060305]/42 lg:to-transparent backdrop-blur-xl lg:backdrop-blur-none border-b border-white/[0.06] lg:border-b-0'
              : 'bg-[#070306]/90 backdrop-blur-2xl saturate-150 border-b border-white/[0.09] shadow-[0_14px_38px_-18px_rgba(0,0,0,0.95)]'
          }`}
        >
          {/* Subtle scroll-reactive crimson hairline accent along bottom edge */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-l from-transparent via-[#ff1f4b]/55 to-transparent transition-opacity duration-300 ${
              scrollProgress >= 0.04 || view.kind !== 'home' ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <div className="max-w-[1680px] mx-auto w-full min-w-0 h-[52px] sm:h-16 lg:h-[76px] px-3.5 sm:px-6 lg:px-10 xl:px-12 flex items-center justify-between gap-2 sm:gap-4">
            {/* Zone 1 (RTL Right): Brand Logo */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setHomeFilter('all');
                  navigateTo({kind: 'home'});
                }}
                aria-label="ميمي - الرئيسية"
                className="tv-focusable flex items-center shrink-0 cursor-pointer rounded-xl -my-1 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
              >
                <img
                  src={MIMI_HORIZONTAL_LOGO_URL}
                  alt={siteSettings.siteName || 'ميمي'}
                  loading="eager"
                  decoding="sync"
                  className="h-[38px] sm:h-[48px] lg:h-[58px] w-auto object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.72)]"
                />
              </button>
            </div>

            {/* Zone 2 (Center): Tablet Plain Links / Desktop & TV Floating Glass Capsule */}
            <nav
              ref={desktopNavRef}
              aria-label="التنقل الرئيسي"
              data-tv-row="true"
              onMouseLeave={() => setOpenMegaMenu(null)}
              className="hidden md:flex items-center min-w-0 relative"
            >
              {/* Tablet EXACT nav (md..lg): الرئيسية + المسلسلات + الأفلام (بدون قوائم منسدلة) */}
              <div className="flex lg:hidden items-center gap-6">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    setHomeFilter('all');
                    navigateTo({kind: 'home'});
                  }}
                  className={`tv-focusable relative py-1.5 text-[14px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    view.kind === 'home' ? 'text-[#FF2442]' : 'text-zinc-200 hover:text-white'
                  }`}
                >
                  الرئيسية
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    openSourceSection('series', 'ti_all_series');
                  }}
                  className={`tv-focusable relative py-1.5 text-[14px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    (view.kind === 'section' && view.group === 'series') ||
                    (view.kind === 'catalog' && view.category === 'series')
                      ? 'text-[#FF2442]'
                      : 'text-zinc-200 hover:text-white'
                  }`}
                >
                  المسلسلات
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    openSourceSection('movies', 'ti_all_movies');
                  }}
                  className={`tv-focusable relative py-1.5 text-[14px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    (view.kind === 'section' && view.group === 'movies') ||
                    (view.kind === 'catalog' && view.category === 'movies')
                      ? 'text-[#FF2442]'
                      : 'text-zinc-200 hover:text-white'
                  }`}
                >
                  الأفلام
                </button>
              </div>

              {/* Desktop & TV Floating Frosted-Glass Capsule Nav (direct navigation — no sub-menus on Series/Movies) */}
              <div
                onPointerMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
                  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
                }}
                className="mimi-spotlight hidden lg:flex items-center gap-1 p-1 rounded-full bg-[#0E0D12]/88 backdrop-blur-2xl saturate-150 border border-white/[0.1] shadow-[0_14px_38px_-14px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.06)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    setHomeFilter('all');
                    navigateTo({kind: 'home'});
                  }}
                  className={`tv-focusable relative px-5 py-2 rounded-full text-[13.5px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer active:scale-95 ${
                    view.kind === 'home' ? 'text-white' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {view.kind === 'home' && (
                    <motion.span
                      layoutId="header-capsule-pill"
                      transition={{type: 'spring', stiffness: 460, damping: 34}}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-[#FF2442] shadow-[0_6px_22px_-6px_rgba(255,36,66,0.75)]"
                    />
                  )}
                  <span className="relative z-10">الرئيسية</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    openSourceSection('series', 'ti_all_series');
                  }}
                  className={`tv-focusable relative px-5 py-2 rounded-full text-[13.5px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    (view.kind === 'section' && view.group === 'series') ||
                    (view.kind === 'catalog' && view.category === 'series')
                      ? 'text-white'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {((view.kind === 'section' && view.group === 'series') ||
                    (view.kind === 'catalog' && view.category === 'series')) && (
                    <motion.span
                      layoutId="header-capsule-pill"
                      transition={{type: 'spring', stiffness: 460, damping: 34}}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-[#FF2442] shadow-[0_6px_22px_-6px_rgba(255,36,66,0.75)]"
                    />
                  )}
                  <span className="relative z-10">المسلسلات</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    openSourceSection('movies', 'ti_all_movies');
                  }}
                  className={`tv-focusable relative px-5 py-2 rounded-full text-[13.5px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    (view.kind === 'section' && view.group === 'movies') ||
                    (view.kind === 'catalog' && view.category === 'movies')
                      ? 'text-white'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {((view.kind === 'section' && view.group === 'movies') ||
                    (view.kind === 'catalog' && view.category === 'movies')) && (
                    <motion.span
                      layoutId="header-capsule-pill"
                      transition={{type: 'spring', stiffness: 460, damping: 34}}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-[#FF2442] shadow-[0_6px_22px_-6px_rgba(255,36,66,0.75)]"
                    />
                  )}
                  <span className="relative z-10">الأفلام</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    openSourceSection('episodes', 'ti_all_episodes');
                  }}
                  className={`tv-focusable relative px-5 py-2 rounded-full text-[13.5px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    (view.kind === 'section' && view.group === 'episodes') ||
                    (view.kind === 'catalog' && view.category === 'latest')
                      ? 'text-white'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {((view.kind === 'section' && view.group === 'episodes') ||
                    (view.kind === 'catalog' && view.category === 'latest')) && (
                    <motion.span
                      layoutId="header-capsule-pill"
                      transition={{type: 'spring', stiffness: 460, damping: 34}}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-[#FF2442] shadow-[0_6px_22px_-6px_rgba(255,36,66,0.75)]"
                    />
                  )}
                  <span className="relative z-10">أحدث الحلقات</span>
                </button>

                {(sc?.showFavoritesNav ?? true) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMegaMenu(null);
                      navigateTo({kind: 'favorites'});
                    }}
                    className={`tv-focusable relative px-5 py-2 rounded-full text-[13.5px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      view.kind === 'favorites' ? 'text-white' : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {view.kind === 'favorites' && (
                      <motion.span
                        layoutId="header-capsule-pill"
                        transition={{type: 'spring', stiffness: 460, damping: 34}}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-full bg-[#FF2442] shadow-[0_6px_22px_-6px_rgba(255,36,66,0.75)]"
                      />
                    )}
                    <span className="relative z-10">قائمتي</span>
                  </button>
                )}
              </div>
            </nav>

            {/* Zone 3 (RTL Left):
                - Mobile (< md): Search + App Download (Android/Desktop non-Safari) + Account
                - Tablet (md..lg): Search + App Download (Android/Desktop non-Safari) + Account
                - Desktop (lg+) & TV: Search + App Download (non-Safari) + Bell + Account */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              {(sc?.showSearchButton ?? true) && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    setSearchOpen(true);
                  }}
                  aria-label="البحث في المكتبة"
                  className="tv-focusable inline-flex items-center justify-center md:justify-start gap-2 h-9 w-9 md:w-auto md:h-10 md:px-3.5 xl:w-[205px] 2xl:w-[240px] rounded-full bg-[#0E0D12]/90 hover:bg-[#191620] border border-white/[0.11] hover:border-[#FF2442]/55 backdrop-blur-xl text-zinc-200 hover:text-white transition-all shadow-[0_8px_24px_-10px_rgba(0,0,0,0.8)] cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#FF2442] shrink-0" />
                  <span className="hidden md:inline text-[13px] font-medium truncate">
                    <span className="xl:hidden">بحث</span>
                    <span className="hidden xl:inline text-zinc-400">ابحث عن مسلسل أو فيلم...</span>
                  </span>
                </button>
              )}

              {canShowAppDownload && downloadHeaderAllowed && (sc?.showDownloadNav ?? true) && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMegaMenu(null);
                    setSearchOpen(false);
                    navigateTo({kind: 'download'});
                  }}
                  aria-label="تحميل التطبيق"
                  title="تحميل تطبيق ميمي"
                  className={`tv-focusable inline-flex items-center justify-center gap-1.5 h-9 w-9 md:w-auto md:h-10 md:px-3.5 rounded-full border backdrop-blur-xl text-[13px] font-bold transition-all shadow-[0_8px_24px_-10px_rgba(0,0,0,0.8)] cursor-pointer whitespace-nowrap ${
                    view.kind === 'download'
                      ? 'bg-[#FF2442] border-[#FF2442] text-white shadow-[0_8px_24px_-8px_rgba(255,36,66,0.75)]'
                      : 'bg-[#FF2442]/14 hover:bg-[#FF2442]/24 border-[#FF2442]/45 hover:border-[#FF2442]/75 text-[#ff8fa3] hover:text-white'
                  }`}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">
                    <span className="xl:hidden">التطبيق</span>
                    <span className="hidden xl:inline">تحميل التطبيق</span>
                  </span>
                </button>
              )}

              {(sc?.showTvClock ?? true) && (
                <div className="hidden [[data-device=tv]_&]:flex items-center gap-2.5 text-zinc-200 ml-1">
                  <Wifi className="w-4 h-4 text-zinc-300" />
                  <Clock className="w-4 h-4 text-zinc-300" />
                  <span className="text-sm font-semibold font-mono-nums">{tvClock}</span>
                </div>
              )}

              {!canShowAppDownload && (
                <div className="hidden lg:inline-flex">
                  <PWAInstallButton variant="header" />
                </div>
              )}

              <div className="flex items-center gap-1 p-0.5 md:p-1 rounded-full bg-[#0E0D12]/88 border border-white/[0.1] backdrop-blur-2xl saturate-150 shadow-[0_10px_28px_-12px_rgba(0,0,0,0.85)]">
                {/* Notification Bell: Hidden on Mobile (< md) and compact Tablet bar; shown on Desktop (lg+) */}
                {(sc?.showNotificationsBell ?? true) && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotificationsOpen(true);
                      setSeenNotifCount(releaseNotifications.length);
                    }}
                    aria-label="الإشعارات"
                    className="tv-focusable hidden lg:flex relative w-9 h-9 rounded-full text-zinc-200 hover:text-white hover:bg-white/[0.08] items-center justify-center cursor-pointer transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadNotifCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF2442] text-white text-[9.5px] font-black font-mono-nums flex items-center justify-center shadow-[0_0_10px_rgba(255,36,66,0.75)]">
                        {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                      </span>
                    )}
                  </button>
                )}

                {authReady && (sc?.showAccountButton ?? true) && (
                  <div className="relative">
                    {cloudUser ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setAccountMenuOpen((o) => !o)}
                          aria-label="حسابي والإشعارات"
                          className="tv-focusable relative inline-flex items-center p-0.5 rounded-full border border-white/20 hover:border-white/40 cursor-pointer transition-colors"
                        >
                          {cloudUser.photoURL ? (
                            <img
                              src={cloudUser.photoURL}
                              alt={cloudUser.displayName || 'الحساب'}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-full object-cover"
                            />
                          ) : (
                            <span className="w-8 h-8 rounded-full bg-[#FF2442]/22 border border-[#FF2442]/45 text-[#ff8fa3] flex items-center justify-center">
                              <UserIcon className="w-4 h-4" />
                            </span>
                          )}
                          {unreadNotifCount > 0 && (
                            <span className="lg:hidden absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-[#FF2442] ring-2 ring-[#0E0D12]" />
                          )}
                        </button>

                        {accountMenuOpen && (
                          <div className="absolute left-0 mt-3 w-64 rounded-2xl bg-[#0E0D12]/98 border border-white/[0.11] shadow-[0_24px_60px_rgba(0,0,0,0.92)] backdrop-blur-2xl p-3 space-y-2 z-50 animate-view-enter">
                            <div className="pb-2 border-b border-white/[0.08] space-y-0.5 px-1">
                              <p className="text-sm font-bold text-white truncate">
                                {cloudUser.displayName || 'عضو ميمي'}
                              </p>
                              <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                                <Cloud className="w-3 h-3 text-emerald-400 shrink-0" />
                                <span>متزامن سحابياً</span>
                              </p>
                            </div>
                            {(sc?.showNotificationsBell ?? true) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAccountMenuOpen(false);
                                  setNotificationsOpen(true);
                                }}
                                className="tv-focusable w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-xs font-bold text-zinc-100 transition-colors cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-2">
                                  <Bell className="w-3.5 h-3.5 text-[#FF2442]" />
                                  <span>الإشعارات</span>
                                </span>
                                {unreadNotifCount > 0 && (
                                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF2442] text-white text-[10px] font-black font-mono-nums flex items-center justify-center">
                                    {unreadNotifCount}
                                  </span>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleSignOut}
                              className="tv-focusable w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-[#FF2442]/20 text-xs font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>تسجيل الخروج</span>
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setAccountMenuOpen((o) => !o)}
                          aria-label="الحساب"
                          title="الحساب"
                          className="tv-focusable relative w-8 h-8 md:w-9 md:h-9 rounded-full bg-[#191620] hover:bg-[#231d2c] border border-white/[0.12] hover:border-[#FF2442]/60 text-zinc-200 hover:text-white flex items-center justify-center cursor-pointer transition-all active:scale-95"
                        >
                          <UserIcon className="w-4 h-4 text-[#ff8fa3]" />
                          {unreadNotifCount > 0 && (
                            <span className="lg:hidden absolute top-0 right-0 w-2 h-2 rounded-full bg-[#FF2442] ring-2 ring-[#0E0D12]" />
                          )}
                        </button>
                        {accountMenuOpen && (
                          <div className="absolute left-0 mt-3 w-60 rounded-2xl bg-[#0E0D12]/98 border border-white/[0.11] shadow-[0_24px_60px_rgba(0,0,0,0.92)] backdrop-blur-2xl p-3 space-y-2 z-50 animate-view-enter">
                            <button
                              type="button"
                              disabled={authBusy}
                              onClick={() => {
                                setAccountMenuOpen(false);
                                void handleGoogleSignIn();
                              }}
                              className="tv-focusable w-full flex items-center justify-center gap-2 h-10 rounded-xl bg-[#FF2442] hover:bg-[#e11d3a] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60 transition-colors"
                            >
                              <LogIn className="w-3.5 h-3.5" />
                              <span>تسجيل الدخول</span>
                            </button>
                            {(sc?.showNotificationsBell ?? true) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAccountMenuOpen(false);
                                  setNotificationsOpen(true);
                                }}
                                className="tv-focusable w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-xs font-bold text-zinc-100 transition-colors cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-2">
                                  <Bell className="w-3.5 h-3.5 text-[#FF2442]" />
                                  <span>الإشعارات</span>
                                </span>
                                {unreadNotifCount > 0 && (
                                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF2442] text-white text-[10px] font-black font-mono-nums flex items-center justify-center">
                                    {unreadNotifCount}
                                  </span>
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

      {/* Mobile Slide-Out Drawer with live finger-tracking swipe-right dismiss (RTL) */}
      {mobileMenuOpen && (
        <div
          style={
            drawerDragX > 0
              ? {backgroundColor: `rgba(0,0,0,${Math.max(0.15, 0.75 - drawerDragX / 360)})`}
              : undefined
          }
          className="fixed inset-0 z-50 md:hidden bg-black/75 backdrop-blur-sm flex justify-start animate-view-enter transition-colors"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDrawerDragX(0);
              setMobileMenuOpen(false);
            }
          }}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return;
            const t = e.touches[0];
            drawerSwipeStartRef.current = {x: t.clientX, y: t.clientY, t: Date.now()};
          }}
          onTouchMove={(e) => {
            const start = drawerSwipeStartRef.current;
            if (!start || e.touches.length !== 1) return;
            const t = e.touches[0];
            const dx = t.clientX - start.x;
            const dy = Math.abs(t.clientY - start.y);
            if (dx > 6 && dx > dy * 0.9) {
              setDrawerDragX(dx);
            }
          }}
          onTouchEnd={() => {
            const start = drawerSwipeStartRef.current;
            drawerSwipeStartRef.current = null;
            if (!start) return;
            const velocity = drawerDragX / Math.max(1, Date.now() - start.t);
            if (drawerDragX > 72 || (drawerDragX > 36 && velocity > 0.42)) {
              setDrawerDragX(0);
              setMobileMenuOpen(false);
            } else {
              setDrawerDragX(0);
            }
          }}
        >
          <div
            style={
              drawerDragX > 0
                ? {transform: `translate3d(${drawerDragX}px, 0, 0)`, transition: 'none'}
                : {transform: 'translate3d(0, 0, 0)', transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)'}
            }
            className="w-72 max-w-[82vw] h-full bg-[#0f060a] border-l border-white/[0.08] p-5 flex flex-col justify-between shadow-2xl will-change-transform"
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <img
                  src={MIMI_HORIZONTAL_LOGO_URL}
                  alt="ميمي"
                  className="h-9 w-auto object-contain"
                />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-2 overflow-y-auto max-h-[calc(100dvh-150px)] pl-1">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigateTo({kind: 'home'});
                  }}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                    view.kind === 'home'
                      ? 'btn-cinema-primary'
                      : 'border border-transparent text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  <Home className="w-5 h-5" />
                  <span>الرئيسية</span>
                </button>

                <button
                  type="button"
                  onClick={() => openSourceSection('episodes', 'ti_all_episodes')}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                    view.kind === 'section' && view.group === 'episodes'
                      ? 'btn-cinema-primary'
                      : 'border border-transparent text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  <Clapperboard className="w-5 h-5" />
                  <span>الحلقات الجديدة</span>
                </button>

                {/* Mobile Accordion: All Real Source Series Sections */}
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setMobileExpandedGroup((prev) => (prev === 'series' ? null : 'series'))
                    }
                    className="w-full flex items-center justify-between px-4 py-3 text-sm font-bold text-white cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <Tv className="w-5 h-5 text-[#ff8fa3]" />
                      <span>أقسام المسلسلات</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-zinc-400 transition-transform ${
                        mobileExpandedGroup === 'series' ? 'rotate-180 text-[#ff8fa3]' : ''
                      }`}
                    />
                  </button>
                  {mobileExpandedGroup === 'series' && (
                    <div className="px-2 pb-2 grid grid-cols-2 gap-1">
                      {SOURCE_SERIES_SECTIONS.map((sec) => {
                        const SecIcon = getSectionIcon(sec.id);
                        const active = view.kind === 'section' && view.sectionId === sec.id;
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => openSourceSection('series', sec.id)}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#e11d48]/22 text-[#f6d992] border border-[#e11d48]/40'
                                : 'text-zinc-300 hover:bg-white/[0.06] border border-transparent'
                            }`}
                          >
                            <SecIcon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{sec.isAll ? 'الكل' : sec.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Mobile Accordion: All Real Source Movie Sections */}
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setMobileExpandedGroup((prev) => (prev === 'movies' ? null : 'movies'))
                    }
                    className="w-full flex items-center justify-between px-4 py-3 text-sm font-bold text-white cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <Film className="w-5 h-5 text-[#ff8fa3]" />
                      <span>أقسام الأفلام</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-zinc-400 transition-transform ${
                        mobileExpandedGroup === 'movies' ? 'rotate-180 text-[#ff8fa3]' : ''
                      }`}
                    />
                  </button>
                  {mobileExpandedGroup === 'movies' && (
                    <div className="px-2 pb-2 grid grid-cols-2 gap-1">
                      {SOURCE_MOVIE_SECTIONS.map((sec) => {
                        const SecIcon = getSectionIcon(sec.id);
                        const active = view.kind === 'section' && view.sectionId === sec.id;
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => openSourceSection('movies', sec.id)}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#e11d48]/22 text-[#f6d992] border border-[#e11d48]/40'
                                : 'text-zinc-300 hover:bg-white/[0.06] border border-transparent'
                            }`}
                          >
                            <SecIcon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{sec.isAll ? 'الكل' : sec.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {[
                  {label: 'المفضلة', icon: Heart, onClick: () => navigateTo({kind: 'favorites'}), active: view.kind === 'favorites'},
                  ...(canShowAppDownload && downloadHeaderAllowed && (sc?.showDownloadNav ?? true)
                    ? [{label: 'تحميل التطبيق', icon: Download, onClick: () => navigateTo({kind: 'download'}), active: view.kind === 'download'}]
                    : []),
                  {label: 'الدعم الفني 24/7', icon: Headphones, onClick: () => setSupportOpen(true), active: false},
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        item.onClick();
                      }}
                      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                        item.active
                          ? 'btn-cinema-primary'
                          : 'border border-transparent text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-zinc-500 text-center font-mono-nums">
              جميع الحقوق محفوظة لمنصة ميمي 2027
            </p>
          </div>
        </div>
      )}

      {/* Full-Width Main Content Stage with Fluid Page Transitions */}
      <main className="flex-1 w-full min-w-0 max-w-full pb-28 md:pb-14">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={
              view.kind === 'section'
                ? `section-${view.group}-${view.sectionId}`
                : view.kind === 'catalog'
                  ? `catalog-${view.category}-${view.page}`
                  : view.kind === 'series'
                    ? `series-${view.url}`
                    : view.kind === 'watch'
                      ? `watch-${view.url}`
                      : view.kind === 'actor'
                        ? `actor-${view.name}`
                        : view.kind
            }
            initial={{opacity: 0, y: 14, scale: 0.994}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: -10, scale: 0.994}}
            transition={{duration: 0.28, ease: [0.16, 1, 0.3, 1]}}
          >
        {/* HOME VIEW — Clean, Non-Duplicated Obsidian Crimson Cinema Architecture matching all 3 mockups */}
        {view.kind === 'home' && (
          <div key="view-home" className="animate-view-enter space-y-6 sm:space-y-9 lg:space-y-11 pb-8">
            {/* 1. Hero Showcase (full-bleed Mobile, Split Tablet with Continue Watching, full-bleed TV/Desktop) */}
            {(sc?.showHero ?? true) && (
              <FeaturedShowcase
                featured={featured}
                activeIdx={heroIdx}
                rotateMs={Math.max(3000, Math.min(20000, siteSettings.heroRotateMs || 7000))}
                loading={homeLoading}
                error={homeError}
                siteName={siteSettings.siteName || 'ميمي'}
                catalogIndex={catalogIndex}
                favorites={favorites}
                continueItems={watchHistory}
                onRetry={fetchHome}
                onSelectIndex={selectHeroIndex}
                onPlay={handleOpenMedia}
                onDetails={(item) =>
                  item.type === 'series'
                    ? navigateTo({kind: 'series', url: item.url, fallbackItem: item})
                    : handleOpenMedia(item)
                }
                onToggleFavorite={toggleFavorite}
              />
            )}

            {/* 2. Continue Watching (only when user has history) */}
            {(sc?.showContinueWatching ?? true) && watchHistory.length > 0 && (
              <RevealSection immediate className="max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-10 xl:px-12 space-y-3">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="text-[18px] sm:text-[22px] font-extrabold text-white tracking-tight arabic-safe-title">
                    {sc?.sectionTitles?.continueWatching || 'متابعة المشاهدة'}
                  </h2>
                </div>
                <div
                  data-tv-row="true"
                  className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-2 snap-x snap-mandatory"
                >
                  {watchHistory.slice(0, 10).map((item) => {
                    const pct =
                      item.durationSeconds > 0
                        ? Math.min(100, (item.progressSeconds / item.durationSeconds) * 100)
                        : 0;
                    return (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() =>
                          navigateTo({
                            kind: 'watch',
                            url: item.url,
                            fallbackItem: {
                              id: item.url,
                              title: item.title,
                              url: item.url,
                              poster: item.poster,
                              type: item.type,
                            },
                          })
                        }
                        className="tv-focusable group snap-start w-[228px] sm:w-[272px] shrink-0 text-right space-y-2 cursor-pointer"
                      >
                        <div className="relative aspect-[16/9] rounded-2xl overflow-hidden bg-[#12080d] border border-white/[0.1] group-hover:border-[#ff1f4b]/75 transition-colors">
                          {item.poster && (
                            <img
                              src={item.poster}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-[50%_20%] opacity-90 group-hover:scale-105 transition-transform duration-300"
                            />
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#060305]/86 via-transparent to-transparent" />
                          <span className="absolute inset-0 flex items-center justify-center">
                            <span className="w-10 h-10 rounded-full bg-[#0b0508]/68 border border-white/25 backdrop-blur-md text-white flex items-center justify-center group-hover:bg-[#ff1f4b]/90 group-hover:border-[#ff8fa3] transition-colors">
                              <Play className="w-3.5 h-3.5 fill-current mr-0.5" />
                            </span>
                          </span>
                          {pct > 0 && (
                            <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/15">
                              <div
                                className="h-full bg-gradient-to-l from-[#ff4d6d] to-[#e11d48]"
                                style={{width: `${pct}%`}}
                              />
                            </div>
                          )}
                        </div>
                        <p className="text-[12px] sm:text-[13px] font-bold text-white/95 leading-[1.45] break-words arabic-safe-title">
                          {item.title}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </RevealSection>
            )}

            {/* 3. Main Non-Duplicated Mockup Shelves: أحدث الحلقات (16:9) -> المسلسلات (2:3) -> الأفلام (16:9) */}
            {homeLoading ? (
              <div className="max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-10 xl:px-12 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {Array.from({length: 10}).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <div className="aspect-[16/9] rounded-2xl bg-white/[0.06] animate-pulse" />
                    <div className="h-3.5 w-3/4 rounded bg-white/[0.06] animate-pulse" />
                  </div>
                ))}
              </div>
            ) : homeData ? (
              <>
                {(sc?.showLatestEpisodes ?? true) && homeData.latestEpisodes.length > 0 && (
                  <RevealSection immediate>
                    <LatestEpisodesShowcase
                      title={sc?.sectionTitles?.latestEpisodes || 'أحدث الحلقات'}
                      episodes={homeData.latestEpisodes}
                      catalogIndex={catalogIndex}
                      watchedSet={watchedUrlSet}
                      onSelect={handleOpenMedia}
                      onSeeAll={() => openSourceSection('episodes', 'ti_all_episodes')}
                    />
                  </RevealSection>
                )}

                {(sc?.showAllSeries ?? true) && (homeData.allSeries?.length || 0) > 0 && (
                  <RevealSection className="max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-10 xl:px-12">
                    <CarouselRow
                      title={sc?.sectionTitles?.allSeries || 'جديد المسلسلات'}
                      items={homeData.allSeries.slice(0, 24)}
                      catalogIndex={catalogIndex}
                      cardSize="default"
                      onSelect={handleOpenMedia}
                      watchedSet={watchedUrlSet}
                      progressMap={watchProgressMap}
                      onSeeAll={() => openSourceSection('series', 'ti_all_series')}
                    />
                  </RevealSection>
                )}

                {(sc?.showMovies ?? true) && (homeData.movies?.length || 0) > 0 && (
                  <RevealSection className="max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-10 xl:px-12">
                    <CarouselRow
                      title={sc?.sectionTitles?.movies || 'جديد الأفلام'}
                      items={homeData.movies.slice(0, 20)}
                      catalogIndex={catalogIndex}
                      cardSize="wide"
                      onSelect={handleOpenMedia}
                      watchedSet={watchedUrlSet}
                      progressMap={watchProgressMap}
                      onSeeAll={() => openSourceSection('movies', 'ti_all_movies')}
                    />
                  </RevealSection>
                )}

                {(sc?.showCompletedSeries ?? true) && (homeData.completedSeries?.length || 0) > 0 && (
                  <RevealSection className="max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-10 xl:px-12">
                    <CarouselRow
                      title={sc?.sectionTitles?.completedSeries || 'مسلسلات مدبلجة'}
                      items={homeData.completedSeries.slice(0, 20)}
                      catalogIndex={catalogIndex}
                      cardSize="default"
                      onSelect={handleOpenMedia}
                      watchedSet={watchedUrlSet}
                      progressMap={watchProgressMap}
                      onSeeAll={() => openSourceSection('series', 'ti_dubbed_series')}
                    />
                  </RevealSection>
                )}

                {(sc?.showCustomSections ?? true) &&
                  (homeData.customSections || [])
                    .filter(
                      (sec) =>
                        sec.items.length > 0 &&
                        sec.id !== 'ti_all_series' &&
                        sec.id !== 'ti_all_movies' &&
                        sec.id !== 'ti_dubbed_series' &&
                        sec.id !== 'ti_all_episodes',
                    )
                    .slice(0, 6)
                    .map((sec) => {
                      const isMoviesSec = sec.items.every((it) => it.type === 'movie');
                      return (
                        <RevealSection
                          key={sec.id}
                          className="max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-10 xl:px-12"
                        >
                          <CarouselRow
                            title={sec.title}
                            items={sec.items.slice(0, 20)}
                            catalogIndex={catalogIndex}
                            cardSize={isMoviesSec ? 'wide' : 'default'}
                            onSelect={handleOpenMedia}
                            watchedSet={watchedUrlSet}
                            progressMap={watchProgressMap}
                            onSeeAll={() =>
                              openSourceSection(isMoviesSec ? 'movies' : 'series', sec.id)
                            }
                          />
                        </RevealSection>
                      );
                    })}
              </>
            ) : null}
          </div>
        )}

        {/* FAVORITES VIEW */}
        {view.kind === 'favorites' && (
          <div
            key="view-favorites"
            className="animate-view-enter max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-10 pt-6 sm:pt-8 space-y-6"
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="رجوع"
                  className="tv-focusable btn-cinema-icon-disc w-10 h-10 flex items-center justify-center text-white cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white">المفضلة</h1>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-0.5 font-mono-nums">
                    {favorites.length} عمل محفوظ
                  </p>
                </div>
              </div>
            </div>

            {favorites.length === 0 ? (
              <div className="py-20 text-center space-y-4 rounded-2xl noir-surface">
                <Heart className="w-10 h-10 text-zinc-600 mx-auto" />
                <p className="text-base font-semibold text-zinc-200">
                  قائمتك المفضلة فارغة حالياً
                </p>
                <p className="text-xs sm:text-sm text-zinc-400">
                  اضغط على زر الحفظ في أي مسلسل أو فيلم لإضافته هنا ومزامنته مع حسابك.
                </p>
                <button
                  type="button"
                  onClick={() => navigateTo({kind: 'home'})}
                  className="tv-focusable btn-cinema-primary inline-flex items-center gap-2 px-6 py-2.5 rounded-lg font-bold text-sm cursor-pointer"
                >
                  تصفح الرئيسية
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
                {favorites.map((item, idx) => (
                  <MediaCard
                    key={item.url}
                    item={item}
                    onSelect={handleOpenMedia}
                    index={idx}
                    isWatched={watchedUrlSet.has(item.url)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* ACTOR FILMOGRAPHY VIEW */}
        {view.kind === 'actor' && (
          <div
            key={`view-actor-${view.name}`}
            className="animate-view-enter max-w-[1880px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6"
          >
            <div className="rounded-2xl glass-obsidian p-5 sm:p-7 flex flex-wrap items-center justify-between gap-5">
              <div className="flex items-center gap-4 sm:gap-5">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="رجوع"
                  className="tv-focusable btn-cinema-icon-disc w-10 h-10 flex items-center justify-center text-white cursor-pointer shrink-0"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <ActorAvatar
                  name={actorDetail?.name || view.name}
                  photoUrl={actorDetail?.photoUrl}
                  size="xl"
                  className="ring-2 ring-[#ff1f4b]/55 shadow-[0_0_24px_rgba(255,31,75,0.22)]"
                />
                <div className="space-y-1">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                    {actorDetail?.name || view.name}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-400">
                    جميع المسلسلات والأفلام المتوفرة لهذا الممثل في منصة ميمي
                  </p>
                  {actorDetail && !actorLoading && (
                    <p className="pt-1 text-xs font-semibold font-mono-nums text-slate-300">
                      <span className="text-[#ff4d6d]">{actorDetail.total} عمل</span>
                      {actorDetail.seriesCount > 0 ? ` · ${actorDetail.seriesCount} مسلسل` : ''}
                      {actorDetail.moviesCount > 0 ? ` · ${actorDetail.moviesCount} فيلم` : ''}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {actorLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
                {Array.from({length: 7}).map((_, idx) => (
                  <div
                    key={idx}
                    className="aspect-[2/3] rounded-2xl bg-white/[0.06] border border-white/[0.06] animate-pulse"
                  />
                ))}
              </div>
            ) : actorError ? (
              <div className="py-16 text-center space-y-4 rounded-2xl noir-surface px-6">
                <p className="text-base font-semibold text-white">{actorError}</p>
                <button
                  type="button"
                  onClick={() => setView({...view})}
                  className="tv-focusable btn-cinema-primary inline-flex items-center gap-2 px-6 py-2.5 rounded-full font-bold text-sm cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            ) : actorDetail && actorDetail.works.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
                {actorDetail.works.map((item, idx) => (
                  <MediaCard
                    key={item.url}
                    item={item}
                    onSelect={handleOpenMedia}
                    index={idx}
                    isWatched={watchedUrlSet.has(item.url)}
                  />
                ))}
              </div>
            ) : (
              <div className="py-20 text-center space-y-4 rounded-2xl noir-surface px-6">
                <UserIcon className="w-12 h-12 text-red-500/50 mx-auto" />
                <p className="text-base font-semibold text-zinc-200">
                  لم يتم العثور على أعمال إضافية مسجلة حالياً لـ {view.name}
                </p>
                <p className="text-xs sm:text-sm text-zinc-400">
                  يعمل فهرس الممثلين باستمرار على اكتشاف جميع الأعمال تلقائياً.
                </p>
                <button
                  type="button"
                  onClick={goBack}
                  className="tv-focusable btn-cinema-glass inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-white/10 border border-white/15 text-white font-semibold text-sm cursor-pointer"
                >
                  <span>العودة</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* DOWNLOAD APP VIEW */}
        {view.kind === 'download' && (
          <AppDownloadPage
            siteName={siteSettings.siteName || 'ميمي'}
            logoUrl={MIMI_HORIZONTAL_LOGO_URL}
            onBack={goBack}
          />
        )}

        {/* FULL LIVE SOURCE SECTION BROWSER (exact source sections & complete multi-page catalog) */}
        {view.kind === 'section' && (
          <SourceCatalogBrowser
            key={`src-${view.group}`}
            group={view.group}
            initialSectionId={view.sectionId}
            sectionsMeta={sectionsMeta}
            watchedSet={watchedUrlSet}
            onBack={goBack}
            onSelect={handleOpenMedia}
            onSwitchSection={(nextSectionId) =>
              setView({kind: 'section', group: view.group, sectionId: nextSectionId})
            }
          />
        )}

        {/* CATALOG HUB (Series / Movies / Latest) routed to Full Source Browser */}
        {view.kind === 'catalog' &&
          (view.category === 'series' || view.category === 'movies' || view.category === 'archive' ? (
            <SourceCatalogBrowser
              key={`cat-src-${view.category}`}
              group={view.category === 'movies' ? 'movies' : 'series'}
              initialSectionId={
                view.category === 'movies'
                  ? 'ti_all_movies'
                  : view.category === 'archive'
                    ? 'ti_dubbed_series'
                    : 'ti_all_series'
              }
              sectionsMeta={sectionsMeta}
              watchedSet={watchedUrlSet}
              onBack={goBack}
              onSelect={handleOpenMedia}
              onSwitchSection={(nextSectionId) =>
                setView({
                  kind: 'section',
                  group: view.category === 'movies' ? 'movies' : 'series',
                  sectionId: nextSectionId,
                })
              }
            />
          ) : (
          <div
            key={`catalog-${view.category}-${view.page}`}
            className="animate-view-enter max-w-[1840px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 pt-8 space-y-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="رجوع"
                  className="tv-focusable btn-cinema-icon-disc w-10 h-10 flex items-center justify-center text-zinc-100 cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">{view.title}</h1>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-0.5 font-mono-nums">
                    الصفحة {view.page}
                  </p>
                </div>
              </div>
            </div>

            {catalogLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
                {Array.from({length: 18}).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] rounded-xl bg-[#1a0b12] animate-pulse"
                  />
                ))}
              </div>
            ) : catalogItems.length === 0 ? (
              <div className="py-20 text-center space-y-5">
                <p className="text-zinc-400 text-base">لا توجد عناصر إضافية في هذه الصفحة.</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {view.page > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setView({...view, page: Math.max(1, view.page - 1)});
                        window.scrollTo({top: 0, behavior: 'smooth'});
                      }}
                      className="tv-focusable btn-cinema-glass inline-flex items-center gap-1.5 min-h-[44px] px-5 rounded-xl text-sm font-semibold text-white cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>الصفحة السابقة</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setView({...view, page: 1});
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="tv-focusable btn-cinema-primary min-h-[44px] px-5 rounded-xl font-bold text-sm cursor-pointer"
                  >
                    العودة للصفحة الأولى
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-4 gap-y-6">
                  {catalogItems.map((item, idx) => (
                    <MediaCard key={item.id} item={item} onSelect={handleOpenMedia} index={idx} />
                  ))}
                </div>

                {/* Bottom Pagination Bar for easy browsing after scrolling */}
                <div className="pt-8 pb-4 border-t border-white/[0.08] flex flex-wrap items-center justify-center gap-3 sm:gap-5">
                  <button
                    type="button"
                    disabled={view.page <= 1}
                    onClick={() => {
                      setView({...view, page: Math.max(1, view.page - 1)});
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="tv-focusable btn-cinema-glass inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[126px] px-5 rounded-xl text-sm font-semibold text-white disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-4 h-4" />
                    <span>الصفحة السابقة</span>
                  </button>

                  <span className="text-sm text-zinc-400 font-mono-nums px-2">
                    صفحة {view.page}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setView({...view, page: view.page + 1});
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="tv-focusable btn-cinema-primary inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[126px] px-5 rounded-lg text-sm font-bold cursor-pointer"
                  >
                    <span>الصفحة التالية</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}
          </div>
          ))}

        {/* SERIES DETAIL VIEW */}
        {view.kind === 'series' && (
          <SeriesDetailView
            seriesUrl={view.url}
            seriesDetail={seriesDetail}
            fallbackPoster={view.fallbackItem?.poster}
            loading={seriesLoading}
            selectedSeasonNum={selectedSeasonNum}
            onSeasonChange={setSelectedSeasonNum}
            watchedUrlSet={watchedUrlSet}
            isFavorite={Boolean(seriesDetail && favorites.some((f) => f.url === seriesDetail.url))}
            isAdmin={isVerifiedAdminUser(cloudUser)}
            isPinnedCurated={Boolean(
              seriesDetail && cloudCuratedPicks.some((c) => c.url === seriesDetail.url),
            )}
            onBack={goBack}
            onOpenMedia={handleOpenMedia}
            onToggleFavorite={toggleFavorite}
            onToggleWatched={(clicked, sUrl) => toggleEpisodeWatched(clicked, sUrl)}
            onOpenActor={handleOpenActor}
            onToggleCuratedPin={
              seriesDetail && cloudUser
                ? () => {
                    const isPinned = cloudCuratedPicks.some((c) => c.url === seriesDetail.url);
                    if (isPinned) {
                      void removeCuratedPickInCloud(cloudUser, seriesDetail.url);
                    } else {
                      void pinCuratedPickInCloud(cloudUser, {
                        id: seriesDetail.url,
                        title: seriesDetail.title,
                        url: seriesDetail.url,
                        poster: seriesDetail.cover,
                        type: 'series',
                        badge: 'مختارات الإدارة',
                      });
                    }
                  }
                : undefined
            }
          />
        )}

        {/* WATCH / UNIFIED THEATER VIEW */}
        {view.kind === 'watch' && (
          <div
            className={`${
              playerFullscreen ? '' : 'animate-view-enter'
            } max-w-[1680px] mx-auto w-full px-3 sm:px-6 lg:px-10 pt-3 sm:pt-6 pb-24 md:pb-8 [[data-device=tv]_&]:pb-10 space-y-5 sm:space-y-6`}
          >
            {/* Compact Top Context Link */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="العودة"
                  className="tv-focusable shrink-0 min-w-[40px] min-h-[40px] rounded-lg bg-[#11161d] border border-white/[0.08] hover:border-white/25 flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base sm:text-xl lg:text-2xl font-bold text-white leading-[1.38] break-words arabic-safe-title">
                      {watchDetail?.title || view.fallbackItem?.title || 'جاري التحميل...'}
                    </h1>
                    {watchDetail?.globalRating?.imdbRating && (
                      <span
                        dir="ltr"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#f5c451]/15 border border-[#f5c451]/45 text-[#f5c451] font-mono-nums text-[11px] font-extrabold shrink-0"
                      >
                        <span className="text-[8.5px] font-black px-1 py-px rounded-[3px] bg-[#f5c451] text-[#090608] leading-none">
                          IMDb
                        </span>
                        <span>{watchDetail.globalRating.imdbRating.toFixed(1)}/10</span>
                      </span>
                    )}
                    {!watchDetail?.globalRating?.imdbRating &&
                      watchDetail?.globalRating?.tvmazeRating && (
                        <span
                          dir="ltr"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-400/35 text-emerald-300 font-mono-nums text-[11px] font-bold shrink-0"
                        >
                          <Star className="w-3 h-3 fill-current" />
                          <span>{watchDetail.globalRating.tvmazeRating.toFixed(1)}/10</span>
                        </span>
                      )}
                    {!watchDetail?.globalRating?.imdbRating &&
                      !watchDetail?.globalRating?.tvmazeRating &&
                      typeof watchDetail?.sourceRating === 'number' &&
                      watchDetail.sourceRating > 0 && (
                        <span
                          dir="ltr"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F5B700]/16 border border-[#F5B700]/45 text-[#F5B700] font-mono-nums text-[11px] font-extrabold shrink-0"
                        >
                          <Star className="w-3 h-3 fill-[#F5B700]" />
                          <span>{watchDetail.sourceRating.toFixed(1)}/10</span>
                        </span>
                      )}
                    {(watchDetail?.releaseYear || watchDetail?.globalRating?.year) && (
                      <span
                        title={
                          watchDetail?.releaseDate
                            ? `تاريخ الإنتاج: ${watchDetail.releaseDate}`
                            : undefined
                        }
                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/15 text-zinc-200 font-mono-nums text-[11px] font-bold shrink-0"
                      >
                        {watchDetail?.releaseYear || watchDetail?.globalRating?.year}
                      </span>
                    )}
                    {watchDetail?.duration && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/15 text-zinc-300 font-mono-nums text-[11px] font-semibold shrink-0">
                        {watchDetail.duration}
                      </span>
                    )}
                  </div>
                  {watchDetail?.seriesTitle && watchDetail?.seriesUrl && (
                    <button
                      type="button"
                      onClick={() => navigateTo({kind: 'series', url: watchDetail.seriesUrl!})}
                      className="text-xs text-[#f5c451] hover:underline cursor-pointer"
                    >
                      صفحة مسلسل {watchDetail.seriesTitle.replace(/^مسلسل\s+/i, '').trim()}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Unified Player Stage */}
            {watchError ? (
              <div className="w-full aspect-video rounded-2xl noir-surface flex flex-col items-center justify-center p-6 text-center gap-4">
                <p className="text-base font-semibold text-white">{watchError}</p>
                <button
                  type="button"
                  onClick={() => setWatchRetryTick((t) => t + 1)}
                  className="btn-cinema-primary px-6 py-2.5 rounded-lg text-sm font-bold cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            ) : (
              <>
                <CinemaPlayer
                  episodeUrl={view.url}
                  title={watchDetail?.title || view.fallbackItem?.title || ''}
                  poster={watchDetail?.poster || view.fallbackItem?.poster || ''}
                  servers={watchDetail?.servers || []}
                  initialTime={savedProgressForWatch}
                  externalLoading={watchLoading || !watchDetail}
                  hasNextEpisode={Boolean(watchDetail?.nextEpisode)}
                  nextEpisodeTitle={watchDetail?.nextEpisode?.title}
                  autoPlayNext={siteSettings.autoPlayNextEpisode}
                  showWatermark={siteSettings.showPlayerWatermark}
                  watermarkPosition={siteSettings.watermarkPosition}
                  logoUrl={siteSettings.playerLogoUrl || DEFAULT_PLAYER_LOGO_URL}
                  logoEffectId={siteSettings.playerLogoEffect || 'kinetic-pulse-float'}
                  logoSpeed={siteSettings.playerLogoSpeed}
                  logoSize={siteSettings.playerLogoSize}
                  logoOpacity={siteSettings.playerLogoOpacity}
                  logoFrame={siteSettings.playerLogoFrame || 'none'}
                  logoFreeMode={siteSettings.playerLogoFreeMode}
                  logoX={siteSettings.playerLogoX}
                  logoY={siteSettings.playerLogoY}
                  logoScalePct={siteSettings.playerLogoScalePct}
                  logoRotation={siteSettings.playerLogoRotation}
                  logoText={siteSettings.logoText}
                  coverStyleId={siteSettings.playerLogoCoverStyle || 'obsidian-gold'}
                  coverPhrasesEnabled={siteSettings.playerCoverPhrasesEnabled ?? false}
                  coverPhrases={siteSettings.playerCoverPhrases}
                  coverCycleMs={siteSettings.playerCoverCycleMs || 3600}
                  coverSecondaryEnabled={siteSettings.playerCoverSecondaryEnabled ?? false}
                  coverSecondaryCorner={siteSettings.playerCoverSecondaryCorner || 'top-left'}
                  onBack={() =>
                    navigateTo(
                      watchDetail?.seriesUrl
                        ? {kind: 'series', url: watchDetail.seriesUrl}
                        : {kind: 'home'},
                    )
                  }
                  onNextEpisode={() => {
                    if (watchDetail?.nextEpisode) handleOpenMedia(watchDetail.nextEpisode);
                  }}
                  onRefreshServers={async () => {
                    if (!watchDetail?.url) return;
                    try {
                      const res = await fetch(
                        `/api/watch?url=${encodeURIComponent(watchDetail.url)}&refresh=1`,
                      );
                      if (res.ok) {
                        const fresh: WatchDetail = await res.json();
                        setWatchDetail(fresh);
                      }
                    } catch {
                      // Keep current streams if background check fails
                    }
                  }}
                  onProgress={handlePlayerProgress}
                />

                {watchDetail && (
                  <>
                    {/* Theater Unified Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-white/[0.08]">
                      <div className="flex flex-wrap items-center gap-2">
                        {watchDetail.prevEpisode && (
                          <button
                            type="button"
                            onClick={() => handleOpenMedia(watchDetail.prevEpisode!)}
                            className="tv-focusable inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#11161d] border border-white/[0.09] hover:border-white/25 text-xs sm:text-sm font-semibold text-zinc-200 hover:text-white cursor-pointer transition-colors"
                          >
                            <ChevronRight className="w-4 h-4" />
                            <span>السابقة</span>
                          </button>
                        )}
                        {watchDetail.nextEpisode && (
                          <button
                            type="button"
                            onClick={() => handleOpenMedia(watchDetail.nextEpisode!)}
                            className="tv-focusable btn-cinema-primary inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-bold cursor-pointer"
                          >
                            <span>التالية</span>
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            toggleEpisodeWatched(
                              {
                                id: watchDetail.url,
                                title: watchDetail.title,
                                url: watchDetail.url,
                                poster: watchDetail.poster,
                                type: watchDetail.type,
                                episodeNumber: watchDetail.episodeNumber,
                              },
                              watchDetail.seriesUrl,
                            )
                          }
                          className={`tv-focusable inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                            watchedUrlSet.has(watchDetail.url)
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-[#11161d] border-white/[0.09] text-zinc-200 hover:text-white'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                          <span>
                            {watchedUrlSet.has(watchDetail.url) ? 'تمت المشاهدة' : 'تحديد كمشاهدة'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            toggleFavorite({
                              id: watchDetail.seriesUrl || watchDetail.url,
                              title: watchDetail.seriesTitle || watchDetail.title,
                              url: watchDetail.seriesUrl || watchDetail.url,
                              poster: watchDetail.poster,
                              type: watchDetail.type === 'movie' ? 'movie' : 'series',
                            })
                          }
                          className="tv-focusable inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#11161d] border border-white/[0.09] hover:border-white/25 text-xs sm:text-sm font-semibold text-zinc-200 hover:text-white cursor-pointer"
                        >
                          <Bookmark
                            className={`w-4 h-4 ${
                              favorites.some(
                                (f) => f.url === (watchDetail.seriesUrl || watchDetail.url),
                              )
                                ? 'fill-[#f5c451] text-[#f5c451]'
                                : ''
                            }`}
                          />
                          <span>حفظ</span>
                        </button>
                      </div>
                    </div>

                    {/* Responsive 2-Column Split (Desktop/TV) — Episodes Side Panel Beside Story & Comments */}
                    <div
                      className={
                        (watchParentSeries?.episodes?.length || 0) > 0 || watchDetail.episodes.length > 0
                          ? 'grid grid-cols-1 xl:grid-cols-12 gap-6 items-start'
                          : 'space-y-6'
                      }
                    >
                      {/* Episode Panel FIRST on mobile/tablet for quick hopping, SIDE panel on desktop */}
                      {(() => {
                        const mergedEpisodes =
                          watchParentSeries && watchParentSeries.episodes.length >= watchDetail.episodes.length
                            ? watchParentSeries.episodes
                            : watchDetail.episodes;
                        if (mergedEpisodes.length === 0) return null;
                        const watchSeasons =
                          watchParentSeries?.seasons && watchParentSeries.seasons.length > 0
                            ? watchParentSeries.seasons
                            : watchDetail.seasons && watchDetail.seasons.length > 0
                              ? watchDetail.seasons
                              : [{number: 1, label: 'الموسم 1', episodes: mergedEpisodes}];
                        return (
                          <aside className="xl:col-span-4 order-1 xl:order-2 xl:sticky xl:top-20">
                            <EpisodeBrowser
                              seasons={watchSeasons}
                              selectedSeasonNum={watchSelectedSeasonNum}
                              onSeasonChange={setWatchSelectedSeasonNum}
                              watchedUrlSet={watchedUrlSet}
                              currentUrl={watchDetail.url}
                              seriesUrl={watchDetail.seriesUrl || watchParentSeries?.url}
                              fallbackPoster={watchParentSeries?.cover || watchDetail.poster}
                              onSelectEpisode={handleOpenMedia}
                              onToggleWatched={(clicked, sUrl) => toggleEpisodeWatched(clicked, sUrl)}
                              compact
                              defaultMode={mergedEpisodes.length > 40 ? 'numbers' : 'list'}
                            />
                          </aside>
                        );
                      })()}

                      {(() => {
                        const fullPoster = watchParentSeries?.cover || watchDetail.poster;
                        const fullTitle =
                          watchParentSeries?.title ||
                          watchDetail.seriesTitle ||
                          watchDetail.title;
                        const fullStory =
                          watchParentSeries?.story ||
                          watchDetail.story ||
                          watchParentSeries?.globalRating?.overview ||
                          watchDetail.globalRating?.overview;
                        const fullCast =
                          watchParentSeries?.castLinks && watchParentSeries.castLinks.length > 0
                            ? watchParentSeries.castLinks
                            : watchDetail.castLinks && watchDetail.castLinks.length > 0
                              ? watchDetail.castLinks
                              : (watchParentSeries?.cast?.length ? watchParentSeries.cast : watchDetail.cast).map(
                                  (name): CastMember => ({name}),
                                );
                        const fullYear =
                          watchParentSeries?.releaseYear ||
                          watchDetail.releaseYear ||
                          watchParentSeries?.globalRating?.year ||
                          watchDetail.globalRating?.year;
                        const fullRating =
                          watchParentSeries?.globalRating?.imdbRating ||
                          watchDetail.globalRating?.imdbRating ||
                          watchParentSeries?.sourceRating ||
                          watchDetail.sourceRating;
                        const fullGenres =
                          watchParentSeries?.genres && watchParentSeries.genres.length > 0
                            ? watchParentSeries.genres
                            : watchDetail.genres || [];
                        const hasSideEpisodes =
                          (watchParentSeries?.episodes?.length || 0) > 0 ||
                          watchDetail.episodes.length > 0;

                        return (
                          <div
                            className={
                              hasSideEpisodes
                                ? 'xl:col-span-8 order-2 xl:order-1 space-y-6 min-w-0'
                                : 'space-y-6'
                            }
                          >
                            {/* Full Work / Series Info Card right below the active player */}
                            <div className="rounded-2xl bg-[#0E0D12] border border-white/[0.08] p-4 sm:p-6 space-y-5">
                              <div className="flex flex-col sm:flex-row gap-4 sm:gap-5 items-start">
                                {fullPoster && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const targetSeriesUrl = watchParentSeries?.url || watchDetail.seriesUrl;
                                      if (targetSeriesUrl) navigateTo({kind: 'series', url: targetSeriesUrl});
                                    }}
                                    className="w-24 sm:w-28 aspect-[2/3] rounded-xl overflow-hidden border border-white/[0.12] shrink-0 cursor-pointer"
                                  >
                                    <img
                                      src={fullPoster}
                                      alt={fullTitle}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  </button>
                                )}
                                <div className="min-w-0 flex-1 space-y-2.5">
                                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                                    {watchDetail.type === 'episode' && (
                                      <span className="px-2 py-0.5 rounded-md bg-[#FF2442]/18 border border-[#FF2442]/40 text-[#ff8fa3]">
                                        {watchDetail.episodeNumber
                                          ? `تشغيل الحلقة ${watchDetail.episodeNumber}`
                                          : 'جاري تشغيل الحلقة'}
                                      </span>
                                    )}
                                    {fullYear && (
                                      <span className="px-2 py-0.5 rounded-md bg-white/[0.06] text-zinc-200 font-mono-nums">
                                        {fullYear}
                                      </span>
                                    )}
                                    {fullRating && fullRating > 0 && (
                                      <span
                                        dir="ltr"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F5B700]/16 border border-[#F5B700]/40 text-[#F5B700] font-mono-nums"
                                      >
                                        <Star className="w-3 h-3 fill-current" />
                                        {fullRating.toFixed(1)}
                                      </span>
                                    )}
                                  </div>
                                  <h2 className="text-lg sm:text-2xl font-black text-white leading-snug">
                                    {fullTitle}
                                  </h2>
                                  {fullGenres.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {fullGenres.slice(0, 6).map((g) => (
                                        <span
                                          key={g}
                                          className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-300"
                                        >
                                          {g}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {fullStory && (
                                    <p className="text-sm text-zinc-300 leading-[1.8] pt-1">
                                      {fullStory}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {fullCast.length > 0 && (
                                <div className="space-y-3 pt-2 border-t border-white/[0.06]">
                                  <span className="text-xs font-extrabold text-zinc-200 inline-flex items-center gap-2">
                                    <Users className="w-3.5 h-3.5 text-[#FF2442]" />
                                    <span>طاقم التمثيل</span>
                                  </span>
                                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                                    {fullCast.map((member) => (
                                      <button
                                        key={`${member.name}-${member.url || ''}`}
                                        type="button"
                                        onClick={() => handleOpenActor(member.name, member.url)}
                                        className="tv-focusable group flex items-center gap-2.5 text-right p-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] hover:border-[#FF2442]/45 transition-all cursor-pointer min-w-0"
                                      >
                                        <ActorAvatar
                                          name={member.name}
                                          photoUrl={member.photoUrl}
                                          size="sm"
                                          className="group-hover:ring-2 group-hover:ring-[#FF2442] transition-all"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <span className="block text-[12px] font-bold text-zinc-100 group-hover:text-white leading-snug break-words">
                                            {member.name}
                                          </span>
                                          <span className="block text-[10.5px] text-zinc-500 group-hover:text-[#ff8fa3] truncate">
                                            عرض الأعمال
                                          </span>
                                        </div>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>

                            <CommunitySection
                              targetKey={watchDetail.seriesUrl || watchDetail.url}
                              targetTitle={fullTitle}
                              targetKind={watchDetail.type === 'movie' ? 'movie' : 'episode'}
                              heading={
                                watchDetail.type === 'movie'
                                  ? 'تقييم وتعليقات الفيلم'
                                  : 'تقييم وتعليقات العمل'
                              }
                            />
                          </div>
                        );
                      })()}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* Clean view boundary */}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Minimal Obsidian Footer */}
      <footer className="border-t border-white/[0.07] bg-[#060305] py-7 px-4 sm:px-6 lg:px-10 mb-[calc(5.2rem+env(safe-area-inset-bottom))] md:mb-0">
        <div className="max-w-[1680px] mx-auto flex flex-col lg:flex-row items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigateTo({kind: 'home'})}
              aria-label="العودة إلى الرئيسية"
              className="tv-focusable rounded-lg p-1 cursor-pointer"
            >
              <img
                src={MIMI_HORIZONTAL_LOGO_URL}
                alt="ميمي"
                loading="lazy"
                decoding="sync"
                className="h-8 w-auto object-contain opacity-90"
              />
            </button>

            {(sc?.showVisitorCounter ?? true) && (
              <span className="text-xs text-zinc-500 font-mono-nums">
                {visitorStats.displayCount}+ زائر
              </span>
            )}
          </div>

          <p className="text-xs sm:text-sm text-zinc-500 text-center">
            {sc?.footerText || 'جميع الحقوق محفوظة لمنصة ميمي 2027'}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {(sc?.showSocialButtons ?? true) && (
              <>
                <a
                  href={/^https?:\/\//i.test(sc?.instagramUrl || '') ? sc?.instagramUrl : DEFAULT_INSTAGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="إنستغرام منصة ميمي"
                  title="إنستغرام"
                  className="tv-focusable mimi-icon-btn w-10 h-10 rounded-[11px] overflow-hidden border border-white/[0.12] hover:border-pink-400/60 shadow-[0_6px_18px_-6px_rgba(225,48,108,0.55)] flex items-center justify-center bg-[#1a0b12]"
                >
                  <img
                    src="/assets/instagram-official.jpg"
                    alt="Instagram"
                    className="w-full h-full object-cover scale-[1.52]"
                  />
                </a>
                <a
                  href={/^https?:\/\//i.test(sc?.tiktokUrl || '') ? sc?.tiktokUrl : DEFAULT_TIKTOK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="تيك توك منصة ميمي"
                  title="تيك توك"
                  className="tv-focusable mimi-icon-btn w-10 h-10 rounded-[11px] overflow-hidden border border-white/[0.14] hover:border-cyan-400/60 shadow-[0_6px_18px_-6px_rgba(0,242,234,0.35)] flex items-center justify-center bg-black"
                >
                  <img
                    src="/assets/tiktok-official.jpg"
                    alt="TikTok"
                    className="w-full h-full object-cover scale-[1.2]"
                  />
                </a>
              </>
            )}

            {(sc?.showSupportButton ?? true) && (
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="tv-focusable mimi-icon-btn inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-semibold text-zinc-200 hover:text-white cursor-pointer transition-colors"
              >
                <Headphones className="w-3.5 h-3.5 text-[#ff4d6d]" />
                <span>الدعم 24/7</span>
              </button>
            )}
          </div>
        </div>
      </footer>

      <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
      <SafariInstallGate
        siteName={siteSettings.siteName}
        logoUrl={siteSettings.logoUrl}
        tagline={siteSettings.tagline}
      />
      <NotificationPromptModal ready={introDone && !isAdminRoute} />
      <OfflineIndicator
        updateAvailable={Boolean(pwaApplyUpdate)}
        onApplyUpdate={() => pwaApplyUpdate?.()}
      />

      {/* Quiet Floating Scroll-to-Top Action */}
      {scrollProgress > 0.16 && !playerFullscreen && (
        <button
          type="button"
          onClick={() => window.scrollTo({top: 0, behavior: 'smooth'})}
          aria-label="العودة إلى الأعلى"
          className="tv-focusable mimi-icon-btn animate-view-enter fixed bottom-[calc(5.4rem+env(safe-area-inset-bottom))] left-4 md:bottom-6 md:left-6 z-30 w-10 h-10 rounded-full bg-[#16090f]/95 backdrop-blur-md border border-[#ff1f4b]/35 hover:border-[#ff4d6d] text-zinc-200 hover:text-white flex items-center justify-center shadow-[0_8px_24px_-6px_rgba(255,31,75,0.4)] transition-colors cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}

      {/* Modern iOS 18+ / Android 15 Floating Frosted-Glass Capsule Bottom Dock */}
      <div
        className={`${
          playerFullscreen ? 'hidden' : 'flex'
        } md:hidden [[data-device=tv]_&]:!hidden fixed bottom-[max(0.55rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] z-40 pointer-events-none justify-center`}
      >
        <nav
          aria-label="التنقل السريع"
          data-no-gesture="true"
          onTouchStart={(e) => {
            const t = e.touches[0];
            dockSwipeStartRef.current = {x: t.clientX, y: t.clientY};
          }}
          onTouchEnd={(e) => {
            const start = dockSwipeStartRef.current;
            dockSwipeStartRef.current = null;
            if (!start || e.changedTouches.length === 0) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - start.x;
            const dy = Math.abs(t.clientY - start.y);
            if (Math.abs(dx) < 42 || dy > 44) return;
            const tabsOrder: Array<{
              isActive: boolean;
              go: () => void;
            }> = [
              {
                isActive: view.kind === 'home',
                go: () => {
                  setMobileSubmenuGroup(null);
                  setHomeFilter('all');
                  navigateTo({kind: 'home'});
                },
              },
              {
                isActive:
                  (view.kind === 'section' && view.group === 'series') ||
                  (view.kind === 'catalog' && view.category === 'series'),
                go: () => {
                  setMobileSubmenuGroup(null);
                  openSourceSection('series', 'ti_all_series');
                },
              },
              {
                isActive:
                  (view.kind === 'section' && view.group === 'movies') ||
                  (view.kind === 'catalog' && view.category === 'movies'),
                go: () => {
                  setMobileSubmenuGroup(null);
                  openSourceSection('movies', 'ti_all_movies');
                },
              },
              {
                isActive: searchOpen,
                go: () => {
                  setMobileSubmenuGroup(null);
                  setSearchOpen(true);
                },
              },
              {
                isActive: view.kind === 'favorites',
                go: () => {
                  setMobileSubmenuGroup(null);
                  navigateTo({kind: 'favorites'});
                },
              },
            ];
            const currentIdx = tabsOrder.findIndex((item) => item.isActive);
            const baseIdx = currentIdx >= 0 ? currentIdx : 0;
            const nextIdx =
              dx < 0
                ? Math.min(tabsOrder.length - 1, baseIdx + 1)
                : Math.max(0, baseIdx - 1);
            if (nextIdx !== baseIdx) {
              try {
                navigator.vibrate?.(8);
              } catch {
                // ignore
              }
              tabsOrder[nextIdx].go();
            }
          }}
          className="pointer-events-auto relative w-full max-w-[436px] px-1.5 py-1.5 grid grid-cols-5 items-center rounded-[26px] bg-[#0E0D12]/94 backdrop-blur-2xl saturate-150 border border-white/[0.11] shadow-[0_22px_52px_-12px_rgba(0,0,0,0.96),inset_0_1px_0_rgba(255,255,255,0.08)]"
        >
          {[
            {
              key: 'home',
              label: 'الرئيسية',
              icon: Home,
              active: view.kind === 'home' && !searchOpen,
              onClick: () => {
                setMobileSubmenuGroup(null);
                setHomeFilter('all');
                navigateTo({kind: 'home'});
              },
            },
            {
              key: 'series',
              label: 'المسلسلات',
              icon: Tv,
              active:
                (view.kind === 'section' && view.group === 'series') ||
                (view.kind === 'catalog' && view.category === 'series'),
              onClick: () => {
                setMobileSubmenuGroup(null);
                openSourceSection('series', 'ti_all_series');
              },
            },
            {
              key: 'movies',
              label: 'الأفلام',
              icon: Clapperboard,
              active:
                (view.kind === 'section' && view.group === 'movies') ||
                (view.kind === 'catalog' && view.category === 'movies'),
              onClick: () => {
                setMobileSubmenuGroup(null);
                openSourceSection('movies', 'ti_all_movies');
              },
            },
            {
              key: 'search',
              label: 'البحث',
              icon: Search,
              active: searchOpen,
              onClick: () => {
                setMobileSubmenuGroup(null);
                setSearchOpen(true);
              },
            },
            {
              key: 'favorites',
              label: 'المفضلة',
              icon: Heart,
              active: view.kind === 'favorites' && !mobileSubmenuGroup,
              onClick: () => {
                setMobileSubmenuGroup(null);
                navigateTo({kind: 'favorites'});
              },
            },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                aria-current={tab.active ? 'page' : undefined}
                aria-expanded={
                  tab.key === 'series' || tab.key === 'movies'
                    ? mobileSubmenuGroup === tab.key
                    : undefined
                }
                onClick={tab.onClick}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[46px] py-1.5 rounded-[20px] transition-all duration-200 cursor-pointer active:scale-95 ${
                  tab.active ? 'text-[#ff5c7a]' : 'text-zinc-300/90 hover:text-white'
                }`}
              >
                {tab.active && (
                  <motion.span
                    layoutId="mobile-dock-active"
                    transition={{type: 'spring', stiffness: 460, damping: 34}}
                    aria-hidden="true"
                    className="absolute inset-0.5 rounded-[18px] bg-gradient-to-b from-[#ff1f4b]/22 to-[#881337]/34 border border-[#ff1f4b]/42 shadow-[0_6px_18px_-8px_rgba(255,31,75,0.75)]"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-[#ff4d6d]"
                    />
                  </motion.span>
                )}
                <Icon
                  className={`relative z-10 w-[18px] h-[18px] transition-transform duration-200 ${
                    tab.active ? 'text-[#ff5c7a] -translate-y-0.5 scale-105' : ''
                  }`}
                  strokeWidth={tab.active ? 2.25 : 1.8}
                />
                <span
                  className={`relative z-10 text-[10px] leading-tight whitespace-nowrap truncate max-w-full ${
                    tab.active ? 'font-bold text-white' : 'font-medium text-zinc-400'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Floating Mobile Sub-Sections Sheet when tapping المسلسلات or الأفلام */}
        <AnimatePresence>
          {mobileSubmenuGroup && (
            <>
              <motion.button
                key="mobile-submenu-backdrop"
                type="button"
                aria-label="إغلاق القائمة"
                initial={{opacity: 0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                transition={{duration: 0.18}}
                onClick={() => setMobileSubmenuGroup(null)}
                className="pointer-events-auto fixed inset-0 -z-10 bg-black/60 backdrop-blur-[2px] cursor-pointer"
              />
              <motion.div
                key={`mobile-submenu-${mobileSubmenuGroup}`}
                role="menu"
                aria-label={mobileSubmenuGroup === 'movies' ? 'أقسام الأفلام' : 'أقسام المسلسلات'}
                initial={{opacity: 0, y: 18, scale: 0.96}}
                animate={{opacity: 1, y: 0, scale: 1}}
                exit={{opacity: 0, y: 14, scale: 0.96}}
                transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
                drag="y"
                dragConstraints={{top: 0, bottom: 0}}
                dragElastic={{top: 0, bottom: 0.55}}
                onDragEnd={(_, info) => {
                  if (info.offset.y > 70 || info.velocity.y > 420) {
                    setMobileSubmenuGroup(null);
                  }
                }}
                className="pointer-events-auto fixed bottom-[calc(max(0.85rem,env(safe-area-inset-bottom))+72px)] left-3 right-3 mx-auto max-w-[430px] rounded-3xl bg-[#10060b]/96 backdrop-blur-2xl border border-[#ff4d6d]/26 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.95),0_0_28px_-14px_rgba(255,31,75,0.5)] p-4 z-50"
              >
                <div aria-hidden="true" className="flex justify-center -mt-1.5 mb-2.5">
                  <span className="w-10 h-1 rounded-full bg-white/22" />
                </div>
                <div className="flex items-center justify-between pb-3 mb-2.5 border-b border-white/[0.08]">
                  <span className="text-sm font-extrabold text-white">
                    {mobileSubmenuGroup === 'movies' ? 'أقسام الأفلام' : 'أقسام المسلسلات'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileSubmenuGroup(null)}
                    aria-label="إغلاق"
                    className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 max-h-[52vh] overflow-y-auto no-scrollbar">
                  {(mobileSubmenuGroup === 'movies'
                    ? SOURCE_MOVIE_SECTIONS
                    : SOURCE_SERIES_SECTIONS
                  ).map((sec) => {
                    const SecIcon = getSectionIcon(sec.id);
                    const isCurrent =
                      view.kind === 'section' && view.sectionId === sec.id;
                    return (
                      <button
                        key={sec.id}
                        role="menuitem"
                        type="button"
                        onTouchStart={() => prefetchSectionClient(sec.id, 'page', 1)}
                        onClick={() => openSourceSection(mobileSubmenuGroup, sec.id)}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border text-right transition-colors cursor-pointer active:scale-95 ${
                          isCurrent
                            ? 'bg-[#e11d48]/22 border-[#ff4d6d]/48 text-white'
                            : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.07] text-zinc-100'
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            isCurrent
                              ? 'bg-[#ff1f4b]/30 text-[#ff8fa3]'
                              : 'bg-white/[0.06] text-[#ff6b86]'
                          }`}
                        >
                          <SecIcon className="w-4 h-4" />
                        </span>
                        <span className="text-[12.5px] font-bold truncate">
                          {sec.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
      </div>
      </div>

      {/* Redesigned Cross-Platform Command Search Overlay (Mobile / Tablet / Desktop / TV) */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="البحث في المكتبة"
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.18}}
            className="fixed inset-0 z-50 bg-black/82 backdrop-blur-xl flex flex-col items-center pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-12 md:pt-16 px-3 sm:px-6 overflow-x-hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSearchOpen(false);
            }}
          >
            <motion.div
              initial={{opacity: 0, y: 18, scale: 0.98}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 12, scale: 0.98}}
              transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
              style={
                searchDragY > 0
                  ? {
                      transform: `translate3d(0, ${searchDragY}px, 0)`,
                      opacity: Math.max(0.45, 1 - searchDragY / 320),
                      transition: 'none',
                    }
                  : undefined
              }
              className="w-full min-w-0 max-w-5xl rounded-2xl sm:rounded-3xl bg-[#0e060a]/96 border border-white/[0.12] shadow-[0_28px_90px_-20px_rgba(0,0,0,0.95),0_0_0_1px_rgba(255,31,75,0.1)] overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:max-h-[82dvh] will-change-transform"
            >
              <div
                onTouchStart={(e) => {
                  if (e.touches.length !== 1) return;
                  const t = e.touches[0];
                  searchSwipeStartRef.current = {x: t.clientX, y: t.clientY, t: Date.now()};
                }}
                onTouchMove={(e) => {
                  const start = searchSwipeStartRef.current;
                  if (!start || e.touches.length !== 1) return;
                  const t = e.touches[0];
                  const dy = t.clientY - start.y;
                  const dx = Math.abs(t.clientX - start.x);
                  if (dy > 8 && dy > dx * 1.1) {
                    setSearchDragY(dy);
                    if (dy > 24) searchInputRef.current?.blur();
                  }
                }}
                onTouchEnd={() => {
                  const start = searchSwipeStartRef.current;
                  searchSwipeStartRef.current = null;
                  if (!start) return;
                  const velocity = searchDragY / Math.max(1, Date.now() - start.t);
                  if (searchDragY > 74 || (searchDragY > 38 && velocity > 0.44)) {
                    setSearchDragY(0);
                    setSearchOpen(false);
                  } else {
                    setSearchDragY(0);
                  }
                }}
                className="flex flex-col border-b border-white/[0.08] shrink-0"
              >
                <div aria-hidden="true" className="sm:hidden flex justify-center pt-2.5 pb-1">
                  <span className="w-10 h-1 rounded-full bg-white/20" />
                </div>

                <div className="flex items-center gap-2.5 sm:gap-3 px-3 sm:px-5 py-3 sm:py-3.5 min-w-0">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0 h-11 sm:h-12 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] focus-within:border-[#ff1f4b]/75 focus-within:bg-white/[0.07] transition-colors">
                    <Search className="w-4 h-4 sm:w-5 sm:h-5 text-[#ff6b86] shrink-0" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      enterKeyHint="search"
                      autoComplete="off"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ابحث عن اسم المسلسل أو الفيلم..."
                      className="flex-1 min-w-0 w-full bg-transparent text-white placeholder-zinc-400 text-[15px] sm:text-base focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          searchInputRef.current?.focus();
                        }}
                        aria-label="مسح نص البحث"
                        className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSearchOpen(false)}
                    aria-label="إغلاق البحث"
                    className="tv-focusable shrink-0 h-11 sm:h-12 px-3 sm:px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] flex items-center justify-center gap-1.5 text-zinc-200 hover:text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4 sm:w-5 sm:h-5" />
                    <span className="hidden sm:inline">إغلاق</span>
                  </button>
                </div>

                {/* Filter tabs */}
                <div className="flex items-center gap-1.5 px-3 sm:px-5 pb-3 overflow-x-auto no-scrollbar">
                  {(
                    [
                      {id: 'all', label: 'الكل'},
                      {id: 'series', label: 'مسلسلات'},
                      {id: 'movie', label: 'أفلام'},
                      {id: 'episode', label: 'حلقات'},
                    ] as const
                  ).map((tab) => {
                    const active = searchFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSearchFilter(tab.id)}
                        className={`tv-focusable shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#ff1f4b] text-white shadow-[0_4px_14px_-4px_rgba(255,31,75,0.75)]'
                            : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] hover:text-white border border-white/[0.07]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                  {searchQuery.trim() && !searching && (
                    <span className="mr-auto text-[11px] text-zinc-400 font-mono-nums shrink-0 pl-1">
                      {
                        searchResults.filter((item) =>
                          searchFilter === 'all' ? true : item.type === searchFilter,
                        ).length
                      }{' '}
                      نتيجة
                    </span>
                  )}
                </div>
              </div>

              <div
                ref={searchResultsScrollRef}
                onTouchStart={(e) => {
                  if (e.touches.length !== 1) return;
                  if ((searchResultsScrollRef.current?.scrollTop || 0) <= 1) {
                    const t = e.touches[0];
                    searchSwipeStartRef.current = {x: t.clientX, y: t.clientY, t: Date.now()};
                  } else {
                    searchSwipeStartRef.current = null;
                  }
                }}
                onTouchMove={(e) => {
                  const start = searchSwipeStartRef.current;
                  if (!start || e.touches.length !== 1) return;
                  if ((searchResultsScrollRef.current?.scrollTop || 0) > 2) {
                    searchSwipeStartRef.current = null;
                    setSearchDragY(0);
                    return;
                  }
                  const t = e.touches[0];
                  const dy = t.clientY - start.y;
                  const dx = Math.abs(t.clientX - start.x);
                  if (dy > 14 && dy > dx * 1.25) {
                    setSearchDragY(Math.max(0, dy - 10));
                    if (dy > 28) searchInputRef.current?.blur();
                  }
                }}
                onTouchEnd={() => {
                  const start = searchSwipeStartRef.current;
                  searchSwipeStartRef.current = null;
                  if (!start) return;
                  const velocity = searchDragY / Math.max(1, Date.now() - start.t);
                  if (searchDragY > 82 || (searchDragY > 44 && velocity > 0.45)) {
                    setSearchDragY(0);
                    setSearchOpen(false);
                  } else {
                    setSearchDragY(0);
                  }
                }}
                className="flex-1 overflow-y-auto overflow-x-hidden p-3.5 sm:p-5"
              >
                {(() => {
                  const filteredResults = searchResults.filter((item) =>
                    searchFilter === 'all' ? true : item.type === searchFilter,
                  );
                  const quickPicks = (
                    searchFilter === 'movie'
                      ? homeData?.movies || []
                      : searchFilter === 'episode'
                        ? homeData?.latestEpisodes || []
                        : homeData?.allSeries || []
                  ).slice(0, 10);

                  if (!searchQuery.trim()) {
                    return (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <p className="text-xs sm:text-sm font-bold text-zinc-200">
                            {searchFilter === 'movie'
                              ? 'أفلام مقترحة لك'
                              : searchFilter === 'episode'
                                ? 'أحدث الحلقات'
                                : 'الأكثر مشاهدة الآن'}
                          </p>
                          <span className="text-[11px] text-zinc-500">اكتب للبحث الفوري</span>
                        </div>
                        {quickPicks.length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                            {quickPicks.map((item, idx) => (
                              <MediaCard key={item.id} item={item} onSelect={handleOpenMedia} index={idx} />
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-zinc-400 text-center py-10">
                            اكتب اسم المسلسل أو الفيلم للبحث المباشر في المكتبة...
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (searching) {
                    return (
                      <div className="flex items-center justify-center py-16 gap-3 text-zinc-300">
                        <div className="w-6 h-6 rounded-full border-2 border-[#ff1f4b]/25 border-t-[#ff1f4b] animate-spin" />
                        <span className="text-sm font-medium">جاري البحث في المكتبة...</span>
                      </div>
                    );
                  }

                  if (filteredResults.length === 0) {
                    return (
                      <div className="text-center py-14 space-y-2">
                        <Search className="w-9 h-9 text-zinc-600 mx-auto" />
                        <p className="text-sm font-bold text-zinc-200">
                          لم يتم العثور على نتائج مطابقة لـ «{searchQuery}»
                        </p>
                        <p className="text-xs text-zinc-400">
                          جرّب كلمة بحث أقصر أو اختر تبويب «الكل».
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                      {filteredResults.map((item, idx) => (
                        <MediaCard key={item.id} item={item} onSelect={handleOpenMedia} index={idx} />
                      ))}
                    </div>
                  );
                })()}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Upgraded Notifications Drawer & Floating Toast Center */}
      <NotificationDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        notifications={releaseNotifications}
        readIds={readNotifIds}
        onMarkRead={handleMarkNotifRead}
        onMarkAllRead={handleMarkAllNotifsRead}
        onSelectEpisode={handleOpenMedia}
        onOpenAllEpisodes={() => openSourceSection('episodes', 'ti_all_episodes')}
        pushPermission={
          typeof window !== 'undefined' && 'Notification' in window
            ? Notification.permission
            : 'unsupported'
        }
        onRequestPush={() => {
          window.dispatchEvent(new CustomEvent('mimi:open-notification-prompt'));
        }}
      />
      <ToastHost />
    </div>
    </MotionConfig>
  );
}
