import '@vidstack/react/player/styles/default/theme.css';
import '@vidstack/react/player/styles/default/layouts/video.css';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  MediaPlayer,
  MediaProvider,
  Poster,
  isHLSProvider,
  type MediaPlayerInstance,
  type MediaProviderAdapter,
} from '@vidstack/react';
import {
  DefaultVideoLayout,
  defaultLayoutIcons,
  type DefaultLayoutTranslations,
} from '@vidstack/react/player/layouts/default';
import {
  AlertCircle,
  Play,
  RefreshCw,
  SkipForward,
  Smartphone,
  Tv,
} from 'lucide-react';
import type {
  LogoTextConfig,
  PlayerLogoFrame,
  PlayerLogoSize,
  ResolvedStream,
  WatchServer,
  WatermarkPosition,
} from '../types.ts';
import {DEFAULT_PLAYER_LOGO_URL} from '../lib/branding.ts';
import {installSilentPlaybackShield} from '../lib/adShield.ts';
import {
  buildMedia3Payload,
  getMedia3Bridge,
  launchNativeMedia3Player,
  stopAllWebMedia,
} from '../lib/media3Bridge.ts';
import {PlayerWatermark} from './PlayerWatermark.tsx';

interface CinemaPlayerProps {
  episodeUrl: string;
  title: string;
  poster: string;
  servers: WatchServer[];
  initialTime?: number;
  externalLoading?: boolean;
  hasNextEpisode?: boolean;
  nextEpisodeTitle?: string;
  autoPlayNext?: boolean;
  showWatermark?: boolean;
  watermarkPosition?: WatermarkPosition;
  logoUrl?: string;
  logoEffectId?: string;
  logoSpeed?: number;
  logoSize?: PlayerLogoSize;
  logoOpacity?: number;
  logoFrame?: PlayerLogoFrame;
  logoText?: LogoTextConfig;
  coverStyleId?: string;
  coverPhrasesEnabled?: boolean;
  coverPhrases?: string[];
  coverCycleMs?: number;
  coverSecondaryEnabled?: boolean;
  coverSecondaryCorner?: WatermarkPosition;
  logoFreeMode?: boolean;
  logoX?: number;
  logoY?: number;
  logoScalePct?: number;
  logoRotation?: number;
  onNextEpisode?: () => void;
  onRefreshServers?: () => void;
  onProgress?: (currentTime: number, duration: number) => void;
}

const ARABIC_VIDSTACK_TRANSLATIONS: DefaultLayoutTranslations = {
  'Caption Styles': 'تنسيق الترجمة',
  'Captions look like this': 'هكذا ستبدو الترجمة',
  'Closed-Captions Off': 'إيقاف الترجمة',
  'Closed-Captions On': 'تفعيل الترجمة',
  'Connected': 'متصل',
  'Connecting': 'جاري الاتصال',
  'Continue': 'متابعة',
  'Default': 'افتراضي',
  'Disabled': 'معطل',
  'Disconnected': 'غير متصل',
  'Display Background': 'خلفية العرض',
  'Download': 'تحميل',
  'Enter Fullscreen': 'ملء الشاشة',
  'Enter PiP': 'صورة داخل صورة',
  'Exit Fullscreen': 'الخروج من ملء الشاشة',
  'Exit PiP': 'إغلاق صورة داخل صورة',
  'Font': 'الخط',
  'Fullscreen': 'ملء الشاشة',
  'Google Cast': 'البث على التلفاز',
  'Keyboard Animations': 'حركات لوحة المفاتيح',
  'LIVE': 'مباشر',
  'Loop': 'تكرار',
  'Mute': 'كتم الصوت',
  'Normal': 'عادي',
  'Off': 'إيقاف',
  'Opacity': 'الشفافية',
  'Pause': 'إيقاف مؤقت',
  'PiP': 'صورة داخل صورة',
  'Play': 'تشغيل',
  'Playback': 'التشغيل',
  'Quality': 'الجودة',
  'Replay': 'إعادة التشغيل',
  'Reset': 'إعادة ضبط',
  'Seek': 'تقديم / ترجيع',
  'Seek Backward': 'رجوع 10 ثوانٍ',
  'Seek Forward': 'تقديم 10 ثوانٍ',
  'Settings': 'الإعدادات',
  'Skip To Live': 'الانتقال للبث المباشر',
  'Speed': 'السرعة',
  'Text': 'النص',
  'Text Background': 'خلفية النص',
  'Track': 'المسار',
  'Unmute': 'تشغيل الصوت',
  'Volume': 'مستوى الصوت',
  Accessibility: 'سهولة الوصول',
  AirPlay: 'AirPlay',
  Announcements: 'الإشعارات الصوتية',
  Audio: 'الصوت',
  Auto: 'تلقائي',
  Boost: 'تقوية الصوت',
  Captions: 'الترجمة',
  Chapters: 'الفصول',
  Color: 'اللون',
  Family: 'الخط',
  Size: 'الحجم',
  Shadow: 'الظل',
};

function detectIosTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function getStreamSourceKey(stream: ResolvedStream, useProxy: boolean): string {
  return `${stream.mode}:${useProxy && stream.proxyUrl ? stream.proxyUrl : stream.url}`;
}

export function CinemaPlayer({
  episodeUrl,
  title,
  poster,
  servers,
  initialTime = 0,
  externalLoading = false,
  hasNextEpisode = false,
  nextEpisodeTitle,
  autoPlayNext = true,
  showWatermark = true,
  watermarkPosition = 'top-right',
  logoUrl = DEFAULT_PLAYER_LOGO_URL,
  logoEffectId,
  logoSpeed,
  logoSize = 'sm',
  logoOpacity = 0.9,
  logoFrame = 'none',
  logoText,
  logoFreeMode = false,
  logoX = 94,
  logoY = 6,
  logoScalePct = 7.5,
  logoRotation = 0,
  onNextEpisode,
  onRefreshServers,
  onProgress,
}: CinemaPlayerProps) {
  const playerRef = useRef<MediaPlayerInstance | null>(null);
  const playerWrapRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const progressReportRef = useRef<number>(0);
  const hasRestoredTimeRef = useRef<boolean>(false);
  const isIos = useMemo(() => detectIosTouchDevice(), []);
  const hasAndroidBridge = useMemo(() => Boolean(getMedia3Bridge()), []);

  const [streams, setStreams] = useState<ResolvedStream[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [controlsIdle, setControlsIdle] = useState(false);
  const triedFailoverKeysRef = useRef<Set<string>>(new Set());

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(
    (playingOverride?: boolean) => {
      clearIdleTimer();
      const currentlyPlaying =
        playingOverride !== undefined
          ? playingOverride
          : Boolean(playerRef.current && !playerRef.current.paused);
      if (!currentlyPlaying) {
        setControlsIdle(false);
        return;
      }
      idleTimerRef.current = window.setTimeout(() => {
        const wrap = playerWrapRef.current;
        const menuOpen = Boolean(wrap?.querySelector('[data-open][role="menu"], [data-open][role="dialog"], .vds-menu-items[data-open]'));
        if (menuOpen) {
          scheduleHideControls(true);
          return;
        }
        setControlsIdle(true);
        try {
          playerRef.current?.controls?.hide(0);
        } catch {
          // Ignore if player unmounted
        }
      }, 3000);
    },
    [clearIdleTimer],
  );

  const wakeControls = useCallback(() => {
    setControlsIdle(false);
    try {
      playerRef.current?.controls?.show(0);
    } catch {
      // Ignore if player unmounted
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  useEffect(() => {
    return () => clearIdleTimer();
  }, [clearIdleTimer]);

  useEffect(() => {
    if (isPlaying) {
      scheduleHideControls(true);
    } else {
      clearIdleTimer();
      setControlsIdle(false);
    }
  }, [isPlaying, scheduleHideControls, clearIdleTimer]);

  // Install silent anti-popup playback shield once
  useEffect(() => {
    return installSilentPlaybackShield();
  }, []);

  // Load & resolve all playable streams for the current episode / movie
  useEffect(() => {
    let cancelled = false;
    hasRestoredTimeRef.current = false;
    triedFailoverKeysRef.current.clear();
    setNextCountdown(null);
    setErrorMsg(null);
    setUseProxyFallback(false);
    setActiveIndex(0);

    if (!episodeUrl) {
      setStreams([]);
      return;
    }

    const loadAllStreams = async () => {
      setLoadingStreams(true);
      try {
        // 1. Primary unified resolver (auto-discovers & resolves all 3iskk.xyz / 3isko.com servers)
        const qs = new URLSearchParams({url: episodeUrl});
        if (reloadTick > 0) qs.set('refresh', '1');
        const res = await fetch(`/api/resolve-unified?${qs.toString()}`);
        if (res.ok) {
          const data = (await res.json()) as {streams?: ResolvedStream[]};
          const valid = (data.streams || []).filter(
            (s) => s && s.mode !== 'unavailable' && (s.url || s.proxyUrl || s.embedUrl),
          );
          if (!cancelled && valid.length > 0) {
            setStreams(valid);
            setUseProxyFallback(Boolean(valid[0].preferProxy && valid[0].proxyUrl));
            setLoadingStreams(false);
            return;
          }
        }

        // 2. Fallback: resolve servers array individually if provided
        if (servers && servers.length > 0) {
          const settled = await Promise.allSettled(
            servers.slice(0, 6).map(async (srv) => {
              const sq = new URLSearchParams({name: srv.name, id: srv.id});
              if (reloadTick > 0) sq.set('refresh', '1');
              const r = await fetch(`/api/resolve-server?${sq.toString()}`);
              if (!r.ok) return null;
              return (await r.json()) as ResolvedStream;
            }),
          );
          const resolvedList = settled
            .map((r) => (r.status === 'fulfilled' ? r.value : null))
            .filter(
              (s): s is ResolvedStream =>
                Boolean(s && s.mode !== 'unavailable' && (s.url || s.proxyUrl || s.embedUrl)),
            );
          if (!cancelled && resolvedList.length > 0) {
            setStreams(resolvedList);
            setUseProxyFallback(Boolean(resolvedList[0].preferProxy && resolvedList[0].proxyUrl));
            setLoadingStreams(false);
            return;
          }
        }

        if (!cancelled) {
          setStreams([]);
          setErrorMsg('تعذر العثور على سيرفر متاح حالياً لهذا العمل، جرّب إعادة التحميل.');
        }
      } catch {
        if (!cancelled) {
          setStreams([]);
          setErrorMsg('حدث خطأ أثناء الاتصال بالسيرفرات، تأكد من الاتصال وحاول مجدداً.');
        }
      } finally {
        if (!cancelled) setLoadingStreams(false);
      }
    };

    void loadAllStreams();
    return () => {
      cancelled = true;
    };
  }, [episodeUrl, reloadTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeStream = streams[activeIndex] || null;

  // Compute actual playback source for Vidstack
  const vidstackSrc = useMemo(() => {
    if (!activeStream) return null;
    if (activeStream.mode === 'hls') {
      const target =
        useProxyFallback && activeStream.proxyUrl ? activeStream.proxyUrl : activeStream.url;
      if (!target) return null;
      return {
        src: target,
        type: 'application/x-mpegurl' as const,
      };
    }
    if (activeStream.mode === 'mp4') {
      const target = activeStream.url || activeStream.proxyUrl || '';
      if (!target) return null;
      return {
        src: target,
        type: 'video/mp4' as const,
      };
    }
    return null;
  }, [activeStream, useProxyFallback]);

  const activeSourceKey = activeStream ? getStreamSourceKey(activeStream, useProxyFallback) : '';

  // Configure Vidstack HLS.js provider for smooth adaptive playback on Web, Mobile, Android & TV
  const handleProviderChange = useCallback((provider: MediaProviderAdapter | null) => {
    if (isHLSProvider(provider)) {
      provider.config = {
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 60,
        maxBufferLength: 45,
        maxMaxBufferLength: 120,
        startFragPrefetch: true,
        fragLoadingMaxRetry: 4,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 3,
        abrEwmaDefaultEstimate: 2_500_000,
      };
    }
  }, []);

  // Automatic HLS direct -> proxy fallback, then automatic next-server failover
  const handlePlaybackError = useCallback(() => {
    if (!activeStream) return;
    if (activeSourceKey) {
      triedFailoverKeysRef.current.add(activeSourceKey);
    }

    // Step 1: If HLS direct failed and proxyUrl exists, flip to proxy seamlessly
    if (activeStream.mode === 'hls' && !useProxyFallback && activeStream.proxyUrl) {
      const proxyKey = getStreamSourceKey(activeStream, true);
      if (!triedFailoverKeysRef.current.has(proxyKey)) {
        setUseProxyFallback(true);
        setErrorMsg(null);
        return;
      }
    }

    // Step 2: Advance to next untried stream server automatically
    for (let i = 0; i < streams.length; i++) {
      const cand = streams[i];
      const preferProxy = Boolean(cand.preferProxy && cand.proxyUrl);
      const key = getStreamSourceKey(cand, preferProxy);
      if (!triedFailoverKeysRef.current.has(key)) {
        setActiveIndex(i);
        setUseProxyFallback(preferProxy);
        setErrorMsg(null);
        return;
      }
    }

    setErrorMsg('تعذر تشغيل السيرفر الحالي، جرّب سيرفر آخر أو أعد تحميل السيرفرات.');
  }, [activeSourceKey, activeStream, streams, useProxyFallback]);

  // Restore saved watch position once media can play
  const handleCanPlay = useCallback(() => {
    setErrorMsg(null);
    if (!hasRestoredTimeRef.current && initialTime > 12 && playerRef.current) {
      try {
        playerRef.current.currentTime = initialTime;
        hasRestoredTimeRef.current = true;
      } catch {
        // Ignore seek race conditions
      }
    }
  }, [initialTime]);

  // Report watch progress throttled to every ~4 seconds
  const handleTimeUpdate = useCallback(() => {
    const player = playerRef.current;
    if (!player || !onProgress) return;
    const now = Date.now();
    if (now - progressReportRef.current < 4000) return;
    const current = Number(player.currentTime) || 0;
    const duration = Number(player.duration) || 0;
    if (current > 1 && duration > 10) {
      progressReportRef.current = now;
      onProgress(current, duration);
    }
  }, [onProgress]);

  // Auto-play next episode countdown on completion
  const handleEnded = useCallback(() => {
    if (hasNextEpisode && autoPlayNext && onNextEpisode) {
      setNextCountdown(6);
    }
  }, [autoPlayNext, hasNextEpisode, onNextEpisode]);

  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      setNextCountdown(null);
      onNextEpisode?.();
      return;
    }
    const timer = window.setTimeout(() => setNextCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, onNextEpisode]);

  // Launch Native Android Media3 ExoPlayer when running inside the Android app wrapper
  const handleLaunchAndroidNative = useCallback(() => {
    if (!activeStream || streams.length === 0) return;
    stopAllWebMedia();
    const payload = buildMedia3Payload({
      id: episodeUrl || title,
      title,
      poster,
      resumeSeconds: Number(playerRef.current?.currentTime) || initialTime || 0,
      autoPlayNext,
      hasNextEpisode,
      nextEpisodeTitle,
      showWatermark,
      logoUrl,
      watermarkPosition,
      logoEffectId,
      logoSpeed,
      logoSize,
      logoOpacity,
      logoFrame,
      logoText,
      logoFreeMode,
      logoX,
      logoY,
      logoScalePct,
      logoRotation,
      streams,
    });
    launchNativeMedia3Player(payload);
  }, [
    activeStream,
    autoPlayNext,
    episodeUrl,
    hasNextEpisode,
    initialTime,
    logoEffectId,
    logoFrame,
    logoFreeMode,
    logoOpacity,
    logoRotation,
    logoScalePct,
    logoSize,
    logoSpeed,
    logoText,
    logoUrl,
    logoX,
    logoY,
    nextEpisodeTitle,
    poster,
    showWatermark,
    streams,
    title,
    watermarkPosition,
  ]);

  const handleSelectServer = useCallback(
    (idx: number) => {
      const next = streams[idx];
      if (!next) return;
      setNextCountdown(null);
      setErrorMsg(null);
      setActiveIndex(idx);
      setUseProxyFallback(Boolean(next.preferProxy && next.proxyUrl));
    },
    [streams],
  );

  const handleRefresh = useCallback(() => {
    triedFailoverKeysRef.current.clear();
    setReloadTick((t) => t + 1);
    onRefreshServers?.();
  }, [onRefreshServers]);

  const isBusy = externalLoading || loadingStreams;
  const resolvedLogoSrc =
    (logoUrl || '').includes('1798719700046_34953e90') || !logoUrl
      ? DEFAULT_PLAYER_LOGO_URL
      : logoUrl;

  return (
    <div dir="rtl" className="w-full flex flex-col gap-3">
      {/* Main Vidstack Cinema Player Frame */}
      <div
        ref={playerWrapRef}
        data-mimi-idle={controlsIdle && isPlaying ? 'true' : 'false'}
        onPointerMove={wakeControls}
        onPointerDown={wakeControls}
        onTouchStart={wakeControls}
        onKeyDown={wakeControls}
        onMouseLeave={() => {
          if (isPlaying) {
            clearIdleTimer();
            setControlsIdle(true);
            try {
              playerRef.current?.controls?.hide(0);
            } catch {
              // ignore
            }
          }
        }}
        className="mimi-player-shell relative w-full aspect-video rounded-2xl overflow-hidden bg-[#050406] ring-1 ring-white/10 shadow-[0_24px_64px_-12px_rgba(0,0,0,0.85)]"
        style={
          {
            '--video-brand': '#ff2442',
            '--video-focus-ring-color': '#ff2442',
            '--video-border-radius': '16px',
            '--video-slider-track-height': '4px',
            '--video-slider-thumb-size': '14px',
          } as React.CSSProperties
        }
      >
        {activeStream && activeStream.mode !== 'iframe' && vidstackSrc ? (
          <MediaPlayer
            key={`${episodeUrl}:${activeIndex}:${useProxyFallback ? 'px' : 'dir'}`}
            ref={playerRef}
            title={title}
            src={vidstackSrc}
            playsInline
            crossOrigin={useProxyFallback ? undefined : 'anonymous'}
            streamType="on-demand"
            load="eager"
            autoPlay={!isIos}
            controlsDelay={3000}
            hideControlsOnMouseLeave
            onProviderChange={handleProviderChange}
            onCanPlay={handleCanPlay}
            onPlay={() => {
              setIsPlaying(true);
              scheduleHideControls(true);
            }}
            onPause={() => {
              setIsPlaying(false);
              setControlsIdle(false);
              clearIdleTimer();
            }}
            onTimeUpdate={handleTimeUpdate}
            onEnded={handleEnded}
            onError={handlePlaybackError}
            onFullscreenChange={(fs) => setIsFullscreen(fs)}
            className="w-full h-full bg-black mimi-vidstack-player"
          >
            <MediaProvider>
              {poster && (
                <Poster
                  className="vds-poster object-cover w-full h-full"
                  src={poster}
                  alt={title}
                />
              )}
            </MediaProvider>

            {/* Frameless transparent white MEMI.VIP watermark logo pinned cleanly inside player */}
            {showWatermark && (
              <PlayerWatermark
                visible
                logoUrl={resolvedLogoSrc}
                position={watermarkPosition}
                size={logoSize}
                opacity={Math.min(1, Math.max(0.25, logoOpacity))}
                frame={logoFrame}
                freeMode={logoFreeMode}
                xPct={logoX}
                yPct={logoY}
                scalePct={logoScalePct}
                rotation={logoRotation}
                insideVideoFrame
              />
            )}

            <DefaultVideoLayout
              icons={defaultLayoutIcons}
              translations={ARABIC_VIDSTACK_TRANSLATIONS}
              colorScheme="dark"
            />

            {/* Central translucent glass Play button shown whenever video is paused or awaiting first tap */}
            {!isPlaying && !isBusy && !errorMsg && nextCountdown === null && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <button
                  type="button"
                  aria-label="تشغيل الفيديو"
                  onClick={(e) => {
                    e.stopPropagation();
                    try {
                      void playerRef.current?.play();
                      scheduleHideControls(true);
                    } catch {
                      // Ignore play interruption
                    }
                  }}
                  className="pointer-events-auto group relative flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-black/25 hover:bg-[#ff2442]/70 border border-white/35 backdrop-blur-md shadow-[0_12px_40px_rgba(0,0,0,0.45)] transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <Play className="w-7 h-7 sm:w-8 sm:h-8 text-white fill-white translate-x-[2px] drop-shadow-[0_2px_8px_rgba(0,0,0,0.55)] transition-transform duration-200 group-hover:scale-110" />
                </button>
              </div>
            )}
          </MediaPlayer>
        ) : activeStream && activeStream.mode === 'iframe' ? (
          <div className="relative w-full h-full bg-black">
            <iframe
              key={`${episodeUrl}:iframe:${activeIndex}`}
              src={activeStream.embedUrl || activeStream.url}
              title={title}
              allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
              allowFullScreen
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
              className="w-full h-full border-0 bg-black"
            />
            {showWatermark && (
              <PlayerWatermark
                visible
                logoUrl={resolvedLogoSrc}
                position={watermarkPosition}
                size={logoSize}
                opacity={Math.min(1, Math.max(0.25, logoOpacity))}
                frame={logoFrame}
                freeMode={logoFreeMode}
                xPct={logoX}
                yPct={logoY}
                scalePct={logoScalePct}
                rotation={logoRotation}
                insideVideoFrame
              />
            )}
          </div>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center bg-[#09080c]">
            {poster && (
              <img
                src={poster}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-28 blur-sm scale-105"
              />
            )}
            <div className="relative z-10 flex flex-col items-center text-center gap-3 px-6 max-w-md">
              {isBusy ? (
                <>
                  <div className="w-12 h-12 rounded-full border-2 border-[#ff2442]/30 border-t-[#ff2442] animate-spin" />
                  <p className="text-sm sm:text-base font-medium text-white">
                    جاري تجهيز أفضل سيرفر بث مباشر...
                  </p>
                </>
              ) : (
                <>
                  <AlertCircle className="w-10 h-10 text-[#ff2442]" />
                  <p className="text-sm sm:text-base text-zinc-200 leading-relaxed">
                    {errorMsg || 'لا توجد سيرفرات متاحة حالياً.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#ff2442] hover:bg-[#e11d3a] text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>إعادة المحاولة</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Next Episode Auto-Play Countdown Overlay */}
        {nextCountdown !== null && hasNextEpisode && onNextEpisode && (
          <div className="absolute inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#121017]/95 border border-white/12 rounded-2xl p-6 max-w-sm w-full text-center flex flex-col items-center gap-4 shadow-2xl">
              <SkipForward className="w-8 h-8 text-[#ff2442]" />
              <div className="space-y-1">
                <p className="text-xs text-zinc-400">الحلقة التالية تلقائياً خلال {nextCountdown} ث</p>
                <p className="text-sm sm:text-base font-bold text-white line-clamp-2">
                  {nextEpisodeTitle || 'الحلقة التالية'}
                </p>
              </div>
              <div className="flex items-center gap-2.5 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setNextCountdown(null);
                    onNextEpisode();
                  }}
                  className="flex-1 h-10 rounded-xl bg-[#ff2442] hover:bg-[#e11d3a] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>تشغيل الآن</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNextCountdown(null)}
                  className="px-4 h-10 rounded-xl bg-white/10 hover:bg-white/15 text-zinc-200 text-sm font-medium cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Clean Server Switcher, Refresh & Native Player Control Strip */}
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#0e0d14]/55 backdrop-blur-xl border border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-zinc-400 shrink-0 pl-1">
              السيرفرات:
            </span>
            {isBusy && streams.length === 0 ? (
              <span className="text-xs text-zinc-400">جاري فحص السيرفرات...</span>
            ) : streams.length > 0 ? (
              streams.map((srv, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={`${srv.name}-${idx}`}
                    type="button"
                    onClick={() => handleSelectServer(idx)}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#ff2442] text-white shadow-[0_4px_18px_-2px_rgba(255,36,66,0.55)]'
                        : 'bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 border border-white/[0.06]'
                    }`}
                  >
                    سيرفر {idx + 1} · {srv.mode === 'hls' ? 'HD' : srv.mode === 'mp4' ? 'MP4' : 'مدمج'}
                  </button>
                );
              })
            ) : (
              <span className="text-xs text-zinc-500">لا توجد سيرفرات نشطة</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasAndroidBridge && activeStream && activeStream.mode !== 'iframe' && (
              <button
                type="button"
                onClick={handleLaunchAndroidNative}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs font-semibold inline-flex items-center gap-1.5 border border-white/10 transition-colors cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#ff2442]" />
                <span>مشغل أندرويد</span>
              </button>
            )}

            {isIos && activeStream && activeStream.mode === 'hls' && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-zinc-400 px-2">
                <Tv className="w-3.5 h-3.5" />
                <span>يدعم AirPlay</span>
              </span>
            )}

            <button
              type="button"
              onClick={handleRefresh}
              disabled={isBusy}
              title="تحديث السيرفرات"
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>

            {hasNextEpisode && onNextEpisode && (
              <button
                type="button"
                onClick={onNextEpisode}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-[#ff2442] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>الحلقة التالية</span>
                <SkipForward className="w-3.5 h-3.5 rotate-180" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
