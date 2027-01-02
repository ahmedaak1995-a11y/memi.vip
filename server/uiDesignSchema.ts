import type {ResolvedStream, SiteSettings} from '../src/types.ts';

function absAsset(origin: string, maybeRelative?: string): string | null {
  if (!maybeRelative) return null;
  if (maybeRelative.startsWith('http://') || maybeRelative.startsWith('https://')) {
    return maybeRelative;
  }
  const cleanOrigin = origin.replace(/\/+$/, '');
  if (maybeRelative.startsWith('/')) return `${cleanOrigin}${maybeRelative}`;
  return `${cleanOrigin}/${maybeRelative}`;
}

/**
 * Extracts the real upstream Referer header for direct HLS/MP4 streams so
 * native Jetpack Media3 / ExoPlayer & mobile clients avoid HTTP 403 errors.
 */
export function extractUpstreamReferer(
  stream: Pick<ResolvedStream, 'proxyUrl' | 'embedUrl' | 'url' | 'preferProxy'>,
  origin: string,
): string {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const fallback = cleanOrigin ? `${cleanOrigin}/` : '';
  const candidate =
    stream.preferProxy && stream.proxyUrl ? stream.proxyUrl : stream.url || stream.proxyUrl || '';
  const isLocalProxy = Boolean(
    candidate && cleanOrigin && candidate.startsWith(`${cleanOrigin}/api/`),
  );
  if (isLocalProxy) return fallback;

  if (stream.proxyUrl) {
    try {
      const parsed = new URL(stream.proxyUrl, cleanOrigin || 'http://localhost');
      const refParam = parsed.searchParams.get('ref');
      if (refParam && /^https?:\/\//i.test(refParam)) {
        return refParam;
      }
    } catch {
      // Ignore malformed proxyUrl
    }
  }
  if (stream.embedUrl && /^https?:\/\//i.test(stream.embedUrl)) {
    return stream.embedUrl;
  }
  return fallback;
}

export interface FullMedia3AudioVideoSyncConfig {
  /** Keep tunneling disabled by default to eliminate audio lag/desync across Android phones, tablets & TV boxes. */
  enableTunneling: boolean;
  /** Keep audio offload disabled by default so ExoPlayer tracks A/V clock deterministically. */
  enableAudioOffload: boolean;
  /** Allow automatic software decoder fallback if hardware decoder drops frames or drifts. */
  decoderFallback: boolean;
  /** Let Media3 manage Android AudioFocus cleanly so background WebView audio never overlaps. */
  handleAudioFocus: boolean;
  /** Strict single active player surface guard (stops WebView video before launching Media3). */
  singleActiveSurface: boolean;
  pauseWebMediaOnLaunch: boolean;
  forceSingleTopActivity: boolean;
  allowedVideoJoiningTimeMs: number;
  maxAudioFramesDrift: number;
  autoAvResync: boolean;
  resyncDriftThresholdMs: number;
  loadControl: {
    balanced: {minBufferMs: number; maxBufferMs: number; bufferForPlaybackMs: number; bufferForPlaybackAfterRebufferMs: number};
    lowLatency: {minBufferMs: number; maxBufferMs: number; bufferForPlaybackMs: number; bufferForPlaybackAfterRebufferMs: number};
    compat: {minBufferMs: number; maxBufferMs: number; bufferForPlaybackMs: number; bufferForPlaybackAfterRebufferMs: number};
  };
}

export function buildFullPlayerMedia3Config(origin: string, settings: SiteSettings) {
  const playerLogoAbs =
    absAsset(origin, settings.playerLogoUrl || settings.logoUrl) ||
    `${origin.replace(/\/+$/, '')}/assets/aistudio/1798719700046_34953e90.png`;

  const audioVideoSync: FullMedia3AudioVideoSyncConfig = {
    enableTunneling: false,
    enableAudioOffload: false,
    decoderFallback: true,
    handleAudioFocus: true,
    singleActiveSurface: true,
    pauseWebMediaOnLaunch: true,
    forceSingleTopActivity: true,
    allowedVideoJoiningTimeMs: 4000,
    maxAudioFramesDrift: 1,
    autoAvResync: true,
    resyncDriftThresholdMs: 120,
    loadControl: {
      balanced: {
        minBufferMs: 12000,
        maxBufferMs: 45000,
        bufferForPlaybackMs: 1500,
        bufferForPlaybackAfterRebufferMs: 3200,
      },
      lowLatency: {
        minBufferMs: 6000,
        maxBufferMs: 25000,
        bufferForPlaybackMs: 900,
        bufferForPlaybackAfterRebufferMs: 1800,
      },
      compat: {
        minBufferMs: 20000,
        maxBufferMs: 60000,
        bufferForPlaybackMs: 2800,
        bufferForPlaybackAfterRebufferMs: 5000,
      },
    },
  };

  return {
    engine: 'jetpack-media3',
    media3Version: '1.11.2',
    jsBridgeName: 'MimiMedia3Bridge',
    fullDpadRemoteControl: true,
    seekStepSeconds: 10,
    autoPlayNextEpisode: settings.autoPlayNextEpisode,
    showWatermark: settings.showPlayerWatermark,
    watermarkPosition: settings.watermarkPosition,
    watermarkLogoUrl: playerLogoAbs,
    logoEffect: 'none',
    staticCleanWatermark: true,
    logoSpeed: 1,
    logoSize: settings.playerLogoSize || 'sm',
    logoOpacity: settings.playerLogoOpacity ?? 0.9,
    logoFrame: settings.playerLogoFrame || 'none',
    logoFreeMode: Boolean(settings.playerLogoFreeMode),
    logoX: settings.playerLogoX ?? 94,
    logoY: settings.playerLogoY ?? 6,
    logoScalePct: settings.playerLogoScalePct ?? 7.5,
    logoRotation: settings.playerLogoRotation ?? 0,
    logoText: settings.logoText || null,
    coverStyleId: settings.playerLogoCoverStyle || 'obsidian-crest',
    coverPhrasesEnabled: settings.playerCoverPhrasesEnabled ?? true,
    coverPhrases: Array.isArray(settings.playerCoverPhrases)
      ? settings.playerCoverPhrases
      : ['ميمي سينما', 'جودة عالية', 'بدون إعلانات'],
    coverCycleMs: settings.playerCoverCycleMs ?? 4500,
    coverSecondaryEnabled: settings.playerCoverSecondaryEnabled ?? true,
    coverSecondaryCorner: settings.playerCoverSecondaryCorner || 'bottom-right',
    defaultDecodeMode: 'balanced' as const,
    defaultAspectMode: 'contain' as const,
    defaultPlaybackSpeed: 1,
    audioVideoSync,
    serverOrder: settings.serverOrder || [],
    embedUrlTemplate: `${origin.replace(/\/+$/, '')}/?embed=1&id={id}`,
  };
}

export function buildDeviceUiLayouts(
  origin: string,
  settings: SiteSettings,
  revision: number,
) {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const accentCrimson = settings.siteControls?.accentColor || '#FF1E2D';
  const accentGold = settings.siteControls?.goldColor || '#F5D393';
  const controls = settings.siteControls || {};
  const titles = controls.sectionTitles || {};

  const logoAbs =
    absAsset(origin, settings.logoUrl) ||
    `${cleanOrigin}/assets/aistudio/1798103638491_12898c60.png`;
  const introLogoAbs =
    absAsset(origin, settings.introLogoUrl) ||
    `${cleanOrigin}/assets/aistudio/1798103638491_12898c60.png`;
  const playerLogoAbs =
    absAsset(origin, settings.playerLogoUrl || settings.logoUrl) ||
    `${cleanOrigin}/assets/aistudio/1798527016510_47b8287a.png`;

  const sharedTheme = {
    mode: 'dark' as const,
    direction: 'rtl' as const,
    locale: 'ar',
    background: '#050304',
    backgroundElevated: '#0C0609',
    surface: '#12080A',
    surfaceGlass: 'rgba(18, 8, 10, 0.88)',
    borderSubtle: 'rgba(255, 255, 255, 0.08)',
    borderAccent: 'rgba(255, 30, 45, 0.35)',
    textPrimary: '#FFFFFF',
    textSecondary: '#D4D4D8',
    textMuted: '#A1A1AA',
    accentCrimson,
    accentCrimsonSoft: '#FF6B86',
    accentGold,
    fontFamilyArabic: 'Cairo',
    fontFamilyNumeric: 'IBM Plex Sans Arabic',
  };

  const orderedSections = [
    {
      id: 'hero',
      enabled: controls.showHero ?? true,
      title: settings.siteName || 'ميمي',
      kind: 'hero-carousel',
      sourceEndpoint: '/api/v5/featured',
    },
    {
      id: 'continue-watching',
      enabled: controls.showContinueWatching ?? true,
      title: titles.continueWatching || 'متابعة المشاهدة',
      kind: 'progress-row',
      sourceEndpoint: null,
    },
    {
      id: 'latest-episodes',
      enabled: controls.showLatestEpisodes ?? true,
      title: titles.latestEpisodes || 'أحدث الحلقات',
      kind: 'landscape-grid-row',
      sourceEndpoint: '/api/v5/catalog/latest',
    },
    {
      id: 'all-series',
      enabled: controls.showAllSeries ?? true,
      title: titles.allSeries || 'المسلسلات التركية',
      kind: 'poster-row',
      sourceEndpoint: '/api/v5/catalog/series',
    },
    {
      id: 'movies',
      enabled: controls.showMovies ?? true,
      title: titles.movies || 'الأفلام المترجمة',
      kind: 'poster-row',
      sourceEndpoint: '/api/v5/catalog/movies',
    },
    {
      id: 'completed-series',
      enabled: controls.showCompletedSeries ?? true,
      title: titles.completedSeries || 'المسلسلات الكاملة',
      kind: 'poster-row',
      sourceEndpoint: '/api/v5/catalog/archive',
    },
    {
      id: 'custom-sections',
      enabled: controls.showCustomSections ?? true,
      title: 'أقسام مختارة',
      kind: 'dynamic-sections',
      sourceEndpoint: '/api/v5/home',
    },
  ];

  const playerConfig = buildFullPlayerMedia3Config(origin, settings);

  return {
    schemaVersion: '2.0.0',
    revision,
    generatedAt: Date.now(),
    syncIntervalSeconds: 60,
    branding: {
      siteName: settings.siteName,
      tagline: settings.tagline,
      logoUrl: logoAbs,
      introLogoUrl: introLogoAbs,
      playerLogoUrl: playerLogoAbs,
      footerText: controls.footerText || `${settings.siteName} — بث سينمائي عالي الجودة`,
      announcement: {
        enabled: controls.announcementEnabled ?? false,
        text: controls.announcementText || '',
        style: controls.announcementBg || 'crimson',
      },
    },
    intro: {
      enabled: settings.introEnabled,
      mode: settings.introMode === 'video' ? 'video' : 'single-latest-poster-cinema',
      logoUrl: introLogoAbs,
      videoUrl: absAsset(origin, settings.introVideoUrl) || `${cleanOrigin}/assets/mimi-intro-drama.mp4`,
      backdropUrl: absAsset(origin, settings.introBackdropUrl) || `${cleanOrigin}/assets/splash-backdrop-4k.jpg`,
      posterSourceEndpoint: '/api/v5/catalog/latest',
      singlePosterPerEntry: true,
      rotatePosterOnEachVisit: true,
      maxCandidatePosters: 24,
      kenBurnsDollyIn: true,
      largeResponsiveLogo: true,
      noClipOrDistortion: true,
      logoAnimationStyle: 'netflix-perspective-pull-sway-sheen-zoom-through',
      durationMs: settings.introDurationMs || 2900,
      exitZoomThroughMs: 680,
      logoScale: settings.introLogoScale ?? 1,
      logoOpacity: settings.introLogoOpacity ?? 1,
      noNeonGlow: true,
      showText: false,
      showLoadingBar: false,
      showSkipButton: false,
      tapAnywhereToDismiss: true,
      oncePerSession: settings.introOncePerSession ?? false,
    },
    remoteControl: {
      enabled: true,
      dpadNavigation: true,
      seekStepSeconds: 10,
      keyMap: {
        DPAD_UP: 'focus-up / open-info-or-volume-up',
        DPAD_DOWN: 'focus-down / open-controls-or-volume-down',
        DPAD_LEFT: 'focus-next-rtl / seek-forward-10s',
        DPAD_RIGHT: 'focus-prev-rtl / seek-backward-10s',
        DPAD_CENTER: 'select / toggle-play-pause',
        ENTER: 'select / toggle-play-pause',
        BACK: 'close-overlay -> exit-fullscreen -> navigate-back',
        MEDIA_PLAY_PAUSE: 'toggle-play-pause',
        MEDIA_PLAY: 'play',
        MEDIA_PAUSE: 'pause',
        MEDIA_FAST_FORWARD: 'seek-forward-10s',
        MEDIA_REWIND: 'seek-backward-10s',
        MEDIA_NEXT: 'next-episode',
        MEDIA_PREVIOUS: 'previous-episode',
        MENU: 'open-server-and-sync-menu',
        INFO: 'toggle-episode-info-overlay',
        SEARCH: 'open-search',
      },
    },
    theme: sharedTheme,
    sections: orderedSections,
    player: playerConfig,
    devices: {
      mobile: {
        deviceType: 'mobile',
        orientation: 'portrait-primary',
        playerOrientation: 'landscape-on-fullscreen',
        navigation: {
          pattern: 'bottom-dock-plus-top-bar',
          showTopHeader: true,
          showBottomDock: true,
          bottomDockHeightDp: 64,
          items: [
            {id: 'home', label: 'الرئيسية', icon: 'home', route: 'home', enabled: true},
            {id: 'series', label: 'المسلسلات', icon: 'tv', route: 'series', enabled: true},
            {id: 'movies', label: 'الأفلام', icon: 'film', route: 'movies', enabled: true},
            {id: 'search', label: 'بحث', icon: 'search', route: 'search', enabled: controls.showSearchButton ?? true},
            {id: 'favorites', label: 'مفضلتي', icon: 'heart', route: 'favorites', enabled: controls.showFavoritesNav ?? true},
          ],
          showSearchInHeader: controls.showSearchButton ?? true,
          showAccountInHeader: controls.showAccountButton ?? true,
          showNotificationsBell: controls.showNotificationsBell ?? true,
        },
        layout: {
          screenPaddingHorizontalDp: 12,
          sectionGapDp: 20,
          gridColumnsPortrait: 2,
          gridColumnsLandscape: 4,
          carouselVisibleItems: 2.35,
          cardCornerRadiusDp: 14,
          posterAspectRatio: '2:3',
          episodeAspectRatio: '16:9',
          posterScaleType: 'fit-center-ambient',
          preservesFullPoster: true,
          allowPosterCrop: false,
          safeAreaInsets: true,
        },
        hero: {
          enabled: controls.showHero ?? true,
          aspectRatio: '4:5',
          maxHeightPercent: 62,
          rotateMs: settings.heroRotateMs || 6500,
          showBadge: controls.heroShowBadge ?? true,
          showDescription: controls.heroShowDescription ?? false,
          maxDescriptionLines: 2,
          ctaStyle: 'full-pill-crimson',
          showIndicators: true,
        },
        typography: {
          heroTitleSp: 22,
          sectionTitleSp: 16,
          cardTitleSp: 12.5,
          bodySp: 13.5,
          badgeSp: 10.5,
        },
        playerChrome: {
          enginePreference: 'media3-native-or-webview',
          aspectModeDefault: 'contain',
          controlsAutoHideMs: 3000,
          showTouchLockButton: true,
          enableSwipeVolumeBrightness: true,
          enableDoubleTapSeek: true,
          enableLongPress2x: true,
          enablePinchZoom: true,
          compactControlBar: true,
          watermarkSizeScale: 0.9,
          showServerSwitcherBelowPlayer: true,
        },
      },
      tablet: {
        deviceType: 'tablet',
        orientation: 'responsive',
        playerOrientation: 'sensor-landscape',
        navigation: {
          pattern: 'compact-rail-plus-top-bar',
          showTopHeader: true,
          showBottomDock: false,
          showSideRail: true,
          railWidthDp: 76,
          items: [
            {id: 'home', label: 'الرئيسية', icon: 'home', route: 'home', enabled: true},
            {id: 'latest', label: 'الأحدث', icon: 'sparkles', route: 'latest', enabled: true},
            {id: 'series', label: 'المسلسلات', icon: 'tv', route: 'series', enabled: true},
            {id: 'movies', label: 'الأفلام', icon: 'film', route: 'movies', enabled: true},
            {id: 'archive', label: 'الكاملة', icon: 'archive', route: 'archive', enabled: true},
            {id: 'search', label: 'بحث', icon: 'search', route: 'search', enabled: controls.showSearchButton ?? true},
            {id: 'favorites', label: 'مفضلتي', icon: 'heart', route: 'favorites', enabled: controls.showFavoritesNav ?? true},
          ],
          showSearchInHeader: controls.showSearchButton ?? true,
          showAccountInHeader: controls.showAccountButton ?? true,
          showNotificationsBell: controls.showNotificationsBell ?? true,
        },
        layout: {
          screenPaddingHorizontalDp: 24,
          sectionGapDp: 26,
          gridColumnsPortrait: 3,
          gridColumnsLandscape: 5,
          carouselVisibleItems: 4.2,
          cardCornerRadiusDp: 16,
          posterAspectRatio: '2:3',
          episodeAspectRatio: '16:9',
          posterScaleType: 'fit-center-ambient',
          preservesFullPoster: true,
          allowPosterCrop: false,
          splitDetailPane: true,
          safeAreaInsets: true,
        },
        hero: {
          enabled: controls.showHero ?? true,
          aspectRatio: '16:9',
          maxHeightPercent: 56,
          rotateMs: settings.heroRotateMs || 6500,
          showBadge: controls.heroShowBadge ?? true,
          showDescription: controls.heroShowDescription ?? true,
          maxDescriptionLines: 3,
          ctaStyle: 'inline-pill-crimson',
          showIndicators: true,
        },
        typography: {
          heroTitleSp: 30,
          sectionTitleSp: 20,
          cardTitleSp: 13.5,
          bodySp: 14.5,
          badgeSp: 11,
        },
        playerChrome: {
          enginePreference: 'media3-native-or-webview',
          aspectModeDefault: 'contain',
          controlsAutoHideMs: 3000,
          showTouchLockButton: true,
          enableSwipeVolumeBrightness: true,
          enableDoubleTapSeek: true,
          enableLongPress2x: true,
          enablePinchZoom: true,
          showPipButton: true,
          compactControlBar: false,
          watermarkSizeScale: 1.0,
          showServerSwitcherBelowPlayer: true,
        },
      },
      tv: {
        deviceType: 'tv',
        orientation: 'landscape-locked',
        playerOrientation: 'landscape-locked',
        overscanSafeMarginDp: {top: 24, bottom: 24, left: 32, right: 32},
        navigation: {
          pattern: 'leanback-sidebar-rail',
          showTopHeader: true,
          showBottomDock: false,
          showSideRail: true,
          railWidthDp: 88,
          railExpandedWidthDp: 240,
          showClock: controls.showTvClock ?? true,
          items: [
            {id: 'home', label: 'الرئيسية', icon: 'home', route: 'home', enabled: true},
            {id: 'search', label: 'بحث', icon: 'search', route: 'search', enabled: controls.showSearchButton ?? true},
            {id: 'latest', label: 'أحدث الحلقات', icon: 'sparkles', route: 'latest', enabled: true},
            {id: 'series', label: 'المسلسلات', icon: 'tv', route: 'series', enabled: true},
            {id: 'movies', label: 'الأفلام', icon: 'film', route: 'movies', enabled: true},
            {id: 'archive', label: 'المكتملة', icon: 'archive', route: 'archive', enabled: true},
            {id: 'favorites', label: 'المفضلة', icon: 'heart', route: 'favorites', enabled: controls.showFavoritesNav ?? true},
          ],
        },
        focus: {
          enableDpadSpatialNavigation: true,
          focusRingColor: accentCrimson,
          focusRingWidthDp: 3,
          focusGlowEnabled: controls.tvDefaultFocusGlow ?? true,
          focusedScale: 1.06,
          focusedElevationDp: 16,
          backKeyBehavior: 'close-menu-then-exit-fullscreen-then-back',
        },
        layout: {
          screenPaddingHorizontalDp: 48,
          sectionGapDp: 32,
          gridColumnsPortrait: 5,
          gridColumnsLandscape: 6,
          carouselVisibleItems: 5.5,
          cardCornerRadiusDp: 18,
          posterAspectRatio: '2:3',
          episodeAspectRatio: '16:9',
          posterScaleType: 'fit-center-ambient',
          preservesFullPoster: true,
          allowPosterCrop: false,
          safeAreaInsets: true,
        },
        hero: {
          enabled: controls.showHero ?? true,
          aspectRatio: '21:9',
          maxHeightPercent: 68,
          rotateMs: settings.heroRotateMs || 7000,
          showBadge: controls.heroShowBadge ?? true,
          showDescription: controls.heroShowDescription ?? true,
          maxDescriptionLines: 3,
          ctaStyle: 'large-dpad-pill-crimson',
          showIndicators: true,
        },
        typography: {
          heroTitleSp: 42,
          sectionTitleSp: 24,
          cardTitleSp: 16,
          bodySp: 17,
          badgeSp: 13,
        },
        playerChrome: {
          enginePreference: 'jetpack-media3-native',
          autoFullscreenOnPlay: true,
          aspectModeDefault: 'contain',
          controlsAutoHideMs: 3000,
          showTouchLockButton: false,
          enableDpadSeekSeconds: 10,
          enableMediaRemoteKeys: true,
          showServerSwitcherBelowPlayer: false,
          showServerSwitcherInOverlay: true,
          watermarkSizeScale: 1.15,
          keepScreenOn: true,
        },
      },
    },
  };
}
