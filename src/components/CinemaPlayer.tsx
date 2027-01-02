import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  Captions,
  ChevronLeft,
  Info,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SkipForward,
  Smartphone,
  Tv,
  Volume2,
  VolumeX,
  X,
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
import {installSilentPlaybackShield, isClientAdUrl} from '../lib/adShield.ts';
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
  onBack?: () => void;
  onNextEpisode?: () => void;
  onRefreshServers?: () => void;
  onProgress?: (currentTime: number, duration: number) => void;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];
const AUTO_HIDE_MS = 3000;

interface QualityOption {
  index: number; // -1 for Auto
  label: string;
  height: number;
}

interface WebKitVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
}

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

function formatClockTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatWallClock(): string {
  const now = new Date();
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${hours}:${minutes} ${ampm}`;
}

function normalizeQualityLabel(height?: number, raw?: string): {short: string; full: string} {
  if (height && height >= 2000) return {short: '4K', full: '2160p | 4K'};
  if (height && height >= 1400) return {short: '1440p', full: '1440p | QHD'};
  if (height && height >= 1000) return {short: '1080p', full: '1080p | FHD'};
  if (height && height >= 680) return {short: '720p', full: '720p | HD'};
  if (height && height >= 440) return {short: '480p', full: '480p | SD'};
  if (height && height > 0) return {short: `${height}p`, full: `${height}p`};
  const clean = (raw || '').trim();
  if (/4k|2160/i.test(clean)) return {short: '4K', full: '2160p | 4K'};
  if (/1080/i.test(clean)) return {short: '1080p', full: '1080p | FHD'};
  if (/720/i.test(clean)) return {short: '720p', full: '720p | HD'};
  return {short: '1080p', full: '1080p | FHD'};
}

function readBufferedEnd(video: HTMLVideoElement): number {
  try {
    const b = video.buffered;
    if (!b || b.length === 0) return 0;
    const t = video.currentTime;
    for (let i = 0; i < b.length; i++) {
      if (t >= b.start(i) && t <= b.end(i)) {
        return b.end(i);
      }
    }
    return b.end(b.length - 1);
  } catch {
    return 0;
  }
}

function notifyFullscreenState(active: boolean) {
  try {
    document.documentElement.dataset.playerFs = active ? 'true' : 'false';
    window.dispatchEvent(new CustomEvent('mimi:player-fullscreen-change', {detail: {active}}));
  } catch {
    // Ignore restricted DOM environments
  }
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
  onBack,
  onNextEpisode,
  onRefreshServers,
  onProgress,
}: CinemaPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const playerWrapRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const progressReportRef = useRef<number>(0);
  const hasRestoredTimeRef = useRef<boolean>(false);
  const initialTimeRef = useRef<number>(initialTime);
  const lastEpisodeKeyRef = useRef<string>('');
  const triedFailoverKeysRef = useRef<Set<string>>(new Set());
  const networkRetryCountRef = useRef<number>(0);
  const mediaRetryCountRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const seekRippleTimerRef = useRef<number | null>(null);
  const lastBackdropTapRef = useRef<{time: number; side: 'left' | 'right' | 'center'}>({
    time: 0,
    side: 'center',
  });

  // Capture initial resume time strictly ONCE per episode (never re-trigger stream reload on progress updates)
  const normalizedEpisodeUrl = (episodeUrl || '').trim().replace(/\/+$/, '');
  if (lastEpisodeKeyRef.current !== normalizedEpisodeUrl) {
    lastEpisodeKeyRef.current = normalizedEpisodeUrl;
    initialTimeRef.current = initialTime;
    hasRestoredTimeRef.current = false;
  }

  const isIos = useMemo(() => detectIosTouchDevice(), []);
  const hasAndroidBridge = useMemo(() => Boolean(getMedia3Bridge()), []);

  // Streams & resolution state
  const [streams, setStreams] = useState<ResolvedStream[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Player UI state synced with HTML5 <video>
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekPreviewTime, setSeekPreviewTime] = useState(0);

  // Floating bars / popovers / clock
  const [controlsVisible, setControlsVisible] = useState(true);
  const [openMenu, setOpenMenu] = useState<'none' | 'quality' | 'servers' | 'info' | 'cc'>('none');
  const [clockText, setClockText] = useState<string>(() => formatWallClock());
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [qualityOptions, setQualityOptions] = useState<QualityOption[]>([
    {index: -1, label: 'تلقائي (Auto)', height: 1080},
  ]);
  const [selectedQualityIdx, setSelectedQualityIdx] = useState(-1);
  const [activeHeight, setActiveHeight] = useState<number>(1080);
  const [seekFeedback, setSeekFeedback] = useState<{side: 'left' | 'right'; total: number} | null>(
    null,
  );

  // Keep live wall clock updated every 30s
  useEffect(() => {
    setClockText(formatWallClock());
    const id = window.setInterval(() => setClockText(formatWallClock()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Sync fullscreen changes with document & native back handler
  useEffect(() => {
    const syncFs = () => {
      const video = videoRef.current as WebKitVideoElement | null;
      const active = Boolean(
        document.fullscreenElement ||
          (video && video.webkitDisplayingFullscreen),
      );
      setIsFullscreen(active);
      notifyFullscreenState(active);
    };
    const onExternalExitFs = () => {
      const video = videoRef.current as WebKitVideoElement | null;
      try {
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else if (video?.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
          video.webkitExitFullscreen();
        }
      } catch {
        // ignore
      }
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    window.addEventListener('mimi:exit-player-fullscreen', onExternalExitFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
      window.removeEventListener('mimi:exit-player-fullscreen', onExternalExitFs);
      notifyFullscreenState(false);
    };
  }, []);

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
          : Boolean(videoRef.current && !videoRef.current.paused);
      if (!currentlyPlaying || openMenu !== 'none' || isSeeking) {
        setControlsVisible(true);
        return;
      }
      idleTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, AUTO_HIDE_MS);
    },
    [clearIdleTimer, openMenu, isSeeking],
  );

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHideControls();
  }, [scheduleHideControls]);

  useEffect(() => {
    return () => {
      clearIdleTimer();
      if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
      if (seekRippleTimerRef.current !== null) window.clearTimeout(seekRippleTimerRef.current);
    };
  }, [clearIdleTimer]);

  useEffect(() => {
    if (isPlaying && openMenu === 'none' && !isSeeking) {
      scheduleHideControls(true);
    } else {
      clearIdleTimer();
      setControlsVisible(true);
    }
  }, [isPlaying, openMenu, isSeeking, scheduleHideControls, clearIdleTimer]);

  // Install silent anti-popup playback shield once
  useEffect(() => {
    return installSilentPlaybackShield();
  }, []);

  // Load & resolve all playable streams for the current episode / movie
  useEffect(() => {
    let cancelled = false;
    hasRestoredTimeRef.current = false;
    triedFailoverKeysRef.current.clear();
    networkRetryCountRef.current = 0;
    mediaRetryCountRef.current = 0;
    setNextCountdown(null);
    setErrorMsg(null);
    setUseProxyFallback(false);
    setActiveIndex(0);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setIsPlaying(false);
    setIsBuffering(false);
    setHasFirstFrame(false);
    setControlsVisible(true);
    setQualityOptions([{index: -1, label: 'تلقائي (Auto)', height: 1080}]);
    setSelectedQualityIdx(-1);

    if (!episodeUrl) {
      setStreams([]);
      return;
    }

    const loadAllStreams = async () => {
      setLoadingStreams(true);
      try {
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
  }, [normalizedEpisodeUrl, reloadTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeStream = streams[activeIndex] || null;

  const playableMediaUrl = useMemo(() => {
    if (!activeStream) return '';
    if (activeStream.mode === 'hls') {
      return (
        (useProxyFallback && activeStream.proxyUrl ? activeStream.proxyUrl : activeStream.url) ||
        activeStream.proxyUrl ||
        ''
      );
    }
    if (activeStream.mode === 'mp4') {
      return activeStream.url || activeStream.proxyUrl || '';
    }
    return '';
  }, [activeStream, useProxyFallback]);

  const activeSourceKey = activeStream ? getStreamSourceKey(activeStream, useProxyFallback) : '';

  const failoverRef = useRef<() => void>(() => {});
  failoverRef.current = () => {
    if (!activeStream) return;
    if (activeSourceKey) triedFailoverKeysRef.current.add(activeSourceKey);

    if (activeStream.mode === 'hls' && !useProxyFallback && activeStream.proxyUrl) {
      const proxyKey = getStreamSourceKey(activeStream, true);
      if (!triedFailoverKeysRef.current.has(proxyKey)) {
        setUseProxyFallback(true);
        setErrorMsg(null);
        return;
      }
    }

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

    setIsBuffering(false);
    setErrorMsg('تعذر تشغيل السيرفر الحالي، جرّب سيرفر آخر أو أعد تحميل السيرفرات.');
  };

  const activeStreamMode = activeStream?.mode || '';

  // Attach & manage local bundled hls.js / native HLS / MP4 playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeStreamMode || activeStreamMode === 'iframe' || !playableMediaUrl) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    let cancelled = false;
    networkRetryCountRef.current = 0;
    mediaRetryCountRef.current = 0;
    setIsBuffering(true);
    setHasFirstFrame(false);
    setErrorMsg(null);

    const restoreSavedTime = () => {
      const targetResume = initialTimeRef.current;
      if (cancelled || hasRestoredTimeRef.current || targetResume <= 12) return;
      try {
        if (Number.isFinite(video.duration) && targetResume < video.duration - 10) {
          video.currentTime = targetResume;
          hasRestoredTimeRef.current = true;
        }
      } catch {
        // Ignore seek race before metadata ready
      }
    };

    const tryAutoPlay = () => {
      if (cancelled || isIos) return;
      try {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Autoplay blocked by browser policy — keep center Play button clearly visible
            if (!cancelled) {
              setIsPlaying(false);
              setIsBuffering(false);
              setControlsVisible(true);
            }
          });
        }
      } catch {
        if (!cancelled) {
          setIsPlaying(false);
          setIsBuffering(false);
          setControlsVisible(true);
        }
      }
    };

    // Clean up previous HLS instance
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls = activeStreamMode === 'hls';
    const canPlayNativeHls = Boolean(
      video.canPlayType('application/vnd.apple.mpegurl') ||
        video.canPlayType('application/x-mpegurl'),
    );

    if (isHls && Hls.isSupported() && (!isIos || !canPlayNativeHls)) {
      const hls = new Hls({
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
        xhrSetup: (xhr, reqUrl) => {
          if (isClientAdUrl(reqUrl)) {
            xhr.abort();
          }
        },
      });
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        const levels = hls.levels || [];
        const seen = new Set<number>();
        const opts: QualityOption[] = [{index: -1, label: 'تلقائي (Auto)', height: 1080}];
        for (let i = 0; i < levels.length; i++) {
          const h = levels[i]?.height || 0;
          if (h > 0 && !seen.has(h)) {
            seen.add(h);
            opts.push({index: i, label: `${h}p`, height: h});
          }
        }
        opts.sort((a, b) => (a.index === -1 ? -1 : b.index === -1 ? 1 : b.height - a.height));
        setQualityOptions(opts);
        const maxH = opts
          .filter((o) => o.index !== -1)
          .reduce((acc, o) => Math.max(acc, o.height), 0);
        if (maxH > 0) setActiveHeight(maxH);
        setSelectedQualityIdx(-1);
        setIsBuffering(false);
        restoreSavedTime();
        tryAutoPlay();
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        if (cancelled) return;
        const lvl = hls.levels?.[data.level];
        if (lvl?.height && lvl.height > 0) {
          setActiveHeight(lvl.height);
        }
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (cancelled || !data?.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (networkRetryCountRef.current < 1) {
            networkRetryCountRef.current += 1;
            try {
              hls.startLoad();
              return;
            } catch {
              // fall through to failover
            }
          }
          failoverRef.current();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (mediaRetryCountRef.current < 1) {
            mediaRetryCountRef.current += 1;
            try {
              hls.recoverMediaError();
              return;
            } catch {
              // fall through to failover
            }
          }
          failoverRef.current();
        } else {
          failoverRef.current();
        }
      });

      hls.loadSource(playableMediaUrl);
      hls.attachMedia(video);
    } else if (!isHls || canPlayNativeHls) {
      video.src = playableMediaUrl;
      video.load();
      const onMeta = () => {
        if (cancelled) return;
        setIsBuffering(false);
        restoreSavedTime();
        tryAutoPlay();
      };
      video.addEventListener('loadedmetadata', onMeta, {once: true});
      return () => {
        cancelled = true;
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeAttribute('src');
        try {
          video.load();
        } catch {
          // ignore cleanup
        }
      };
    } else {
      failoverRef.current();
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (video) {
        video.pause();
        video.removeAttribute('src');
        try {
          video.load();
        } catch {
          // ignore cleanup
        }
      }
    };
  }, [activeStreamMode, playableMediaUrl, normalizedEpisodeUrl, isIos]);

  // Countdown for automatic next episode
  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      setNextCountdown(null);
      onNextEpisode?.();
      return;
    }
    const timer = window.setTimeout(
      () => setNextCountdown((c) => (c === null ? null : c - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [nextCountdown, onNextEpisode]);

  // Native <video> event handlers
  const handleTimeUpdate = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const cur = Number(v.currentTime) || 0;
    const dur = Number(v.duration) || 0;
    if (!isSeeking) setCurrentTime(cur);
    if (dur > 0 && Number.isFinite(dur)) setDuration(dur);
    setBufferedEnd(readBufferedEnd(v));

    if (!onProgress) return;
    const now = Date.now();
    if (now - progressReportRef.current < 4000) return;
    if (cur > 1 && dur > 10) {
      progressReportRef.current = now;
      onProgress(cur, dur);
    }
  }, [onProgress, isSeeking]);

  const handleEnded = useCallback(() => {
    setIsPlaying(false);
    setIsBuffering(false);
    setControlsVisible(true);
    if (hasNextEpisode && autoPlayNext && onNextEpisode) {
      setNextCountdown(6);
    }
  }, [autoPlayNext, hasNextEpisode, onNextEpisode]);

  // Transport Actions
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (v.paused) {
        const p = v.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            setIsPlaying(false);
            setControlsVisible(true);
          });
        }
        scheduleHideControls(true);
      } else {
        v.pause();
        setControlsVisible(true);
        clearIdleTimer();
      }
    } catch {
      // ignore
    }
  }, [scheduleHideControls, clearIdleTimer]);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const dur = Number(v.duration) || duration || 0;
      const next = Math.max(
        0,
        Math.min(dur > 0 && Number.isFinite(dur) ? dur : Infinity, (Number(v.currentTime) || 0) + delta),
      );
      try {
        v.currentTime = next;
        setCurrentTime(next);
      } catch {
        // ignore
      }
      wakeControls();
    },
    [duration, wakeControls],
  );

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    try {
      v.muted = !v.muted;
      setIsMuted(Boolean(v.muted));
    } catch {
      // ignore
    }
    wakeControls();
  }, [wakeControls]);

  const handleVolumeSlider = useCallback(
    (nextVol: number) => {
      const val = Math.max(0, Math.min(1, nextVol));
      const v = videoRef.current;
      if (v) {
        try {
          v.volume = val;
          v.muted = val <= 0.01;
        } catch {
          // ignore
        }
      }
      setVolume(val);
      setIsMuted(val <= 0.01);
      wakeControls();
    },
    [wakeControls],
  );

  const cycleSpeed = useCallback(() => {
    const idx = SPEED_OPTIONS.findIndex((s) => Math.abs(s - playbackRate) < 0.05);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    const v = videoRef.current;
    if (v) {
      try {
        v.playbackRate = next;
      } catch {
        // ignore
      }
    }
    setPlaybackRate(next);
    wakeControls();
  }, [playbackRate, wakeControls]);

  const toggleFullscreen = useCallback(async () => {
    const wrap = playerWrapRef.current;
    const video = videoRef.current as WebKitVideoElement | null;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
        return;
      }
      if (video?.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
        video.webkitExitFullscreen();
        setIsFullscreen(false);
        return;
      }
      if (wrap?.requestFullscreen) {
        await wrap.requestFullscreen();
        setIsFullscreen(true);
        return;
      }
      if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
        setIsFullscreen(true);
      }
    } catch {
      if (video?.webkitEnterFullscreen) {
        try {
          video.webkitEnterFullscreen();
        } catch {
          // ignore
        }
      }
    }
    wakeControls();
  }, [wakeControls]);

  const handleSelectQuality = useCallback(
    (opt: QualityOption) => {
      setSelectedQualityIdx(opt.index);
      if (opt.height > 0) setActiveHeight(opt.height);
      const hls = hlsRef.current;
      if (hls) {
        try {
          hls.currentLevel = opt.index; // -1 enables auto ABR
        } catch {
          // ignore
        }
      }
      setOpenMenu('none');
      wakeControls();
    },
    [wakeControls],
  );

  const handleLaunchAndroidNative = useCallback(() => {
    if (!activeStream || streams.length === 0) return;
    stopAllWebMedia();
    const payload = buildMedia3Payload({
      id: episodeUrl || title,
      title,
      poster,
      resumeSeconds: Number(videoRef.current?.currentTime) || initialTime || 0,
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
      setOpenMenu('none');
      wakeControls();
    },
    [streams, wakeControls],
  );

  const handleRefresh = useCallback(() => {
    triedFailoverKeysRef.current.clear();
    setReloadTick((t) => t + 1);
    onRefreshServers?.();
  }, [onRefreshServers]);

  const handleBackAction = useCallback(() => {
    if (isFullscreen || document.fullscreenElement) {
      void toggleFullscreen();
      return;
    }
    if (onBack) {
      onBack();
      return;
    }
    window.history.back();
  }, [isFullscreen, onBack, toggleFullscreen]);

  // Keyboard shortcuts when player shell is focused
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key === 'Escape') {
        if (openMenu !== 'none') setOpenMenu('none');
      } else {
        wakeControls();
      }
    },
    [openMenu, seekBy, toggleFullscreen, toggleMute, togglePlay, wakeControls],
  );

  const isBusy = externalLoading || loadingStreams;
  const resolvedLogoSrc =
    (logoUrl || '').includes('1798719700046_34953e90') || !logoUrl
      ? DEFAULT_PLAYER_LOGO_URL
      : logoUrl;

  const displayTime = isSeeking ? seekPreviewTime : currentTime;
  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (displayTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.max(0, Math.min(100, (bufferedEnd / duration) * 100)) : 0;
  const qualityBadge = normalizeQualityLabel(activeHeight, activeStream?.quality);
  const chromeShown = controlsVisible || !isPlaying || openMenu !== 'none' || isSeeking;
  const effectiveVolume = isMuted ? 0 : volume;

  const showDirectVideo = Boolean(activeStream && activeStream.mode !== 'iframe' && playableMediaUrl);

  return (
    <div dir="rtl" className="w-full flex flex-col gap-3">
      {/* Main Frosted-Glass Cinema Player Frame matching attached reference */}
      <div
        ref={playerWrapRef}
        tabIndex={0}
        data-player-container="true"
        data-mimi-idle={!chromeShown && isPlaying ? 'true' : 'false'}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') {
            wakeControls();
          }
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') {
            wakeControls();
          }
        }}
        onKeyDown={handleKeyDown}
        onMouseLeave={() => {
          if (isPlaying && openMenu === 'none' && !isSeeking) {
            clearIdleTimer();
            setControlsVisible(false);
          }
        }}
        className="mimi-player-shell touch-manipulation relative w-full aspect-video min-h-[220px] rounded-2xl overflow-hidden bg-[#050406] ring-1 ring-white/12 shadow-[0_24px_64px_-12px_rgba(0,0,0,0.88)] focus:outline-none select-none"
      >
        {showDirectVideo && activeStream ? (
          <>
            {/* Ambient blurred poster layer visible until first video frame paints */}
            {poster && !hasFirstFrame && (
              <>
                <img
                  src={poster}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-45"
                />
                <img
                  src={poster}
                  alt={title}
                  referrerPolicy="no-referrer"
                  className="pointer-events-none absolute inset-0 w-full h-full object-contain opacity-85"
                />
              </>
            )}

            {/* Native hardware-accelerated HTML5 <video> driven by local hls.js / native HLS */}
            <video
              ref={videoRef}
              playsInline
              preload="auto"
              controls={false}
              controlsList="nodownload"
              {...({'x-webkit-airplay': 'allow'} as Record<string, string>)}
              onLoadedData={() => {
                setHasFirstFrame(true);
                setIsBuffering(false);
              }}
              onCanPlay={() => {
                setIsBuffering(false);
                const v = videoRef.current;
                if (v) {
                  if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
                  setVolume(Number.isFinite(v.volume) ? v.volume : 1);
                  setIsMuted(Boolean(v.muted));
                  setPlaybackRate(Number.isFinite(v.playbackRate) ? v.playbackRate : 1);
                }
              }}
              onWaiting={() => setIsBuffering(true)}
              onPlaying={() => {
                setHasFirstFrame(true);
                setIsBuffering(false);
                setIsPlaying(true);
                scheduleHideControls(true);
              }}
              onPlay={() => {
                setIsPlaying(true);
                scheduleHideControls(true);
              }}
              onPause={() => {
                setIsPlaying(false);
                setIsBuffering(false);
                setControlsVisible(true);
                clearIdleTimer();
              }}
              onDurationChange={(e) => {
                const d = e.currentTarget?.duration;
                if (Number.isFinite(d) && d > 0) setDuration(d);
              }}
              onVolumeChange={(e) => {
                const el = e.currentTarget;
                if (!el) return;
                if (Number.isFinite(el.volume)) setVolume(el.volume);
                setIsMuted(Boolean(el.muted));
              }}
              onRateChange={(e) => {
                const r = e.currentTarget?.playbackRate;
                if (Number.isFinite(r) && r > 0) setPlaybackRate(r);
              }}
              onTimeUpdate={handleTimeUpdate}
              onProgress={() => {
                const v = videoRef.current;
                if (v) setBufferedEnd(readBufferedEnd(v));
              }}
              onEnded={handleEnded}
              onError={() => {
                if (activeStream.mode === 'mp4' || !Hls.isSupported() || isIos) {
                  failoverRef.current();
                }
              }}
              className="mimi-video-surface relative z-[1] w-full h-full object-contain bg-black block"
            />

            {/* Watermark logo cleanly pinned inside video frame */}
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

            {/* Click / double-tap backdrop: right double-tap +10s, left double-tap -10s, center double-tap fullscreen, single tap toggles controls */}
            <button
              type="button"
              aria-label={isPlaying ? 'إظهار أو إخفاء عناصر التحكم' : 'تشغيل'}
              onClick={(e) => {
                e.stopPropagation();
                if (openMenu !== 'none') {
                  setOpenMenu('none');
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
                const side: 'left' | 'right' | 'center' =
                  relX >= 0.62 ? 'right' : relX <= 0.38 ? 'left' : 'center';
                const now = Date.now();
                const prev = lastBackdropTapRef.current;

                const toggleControlsNow = () => {
                  if (chromeShown && isPlaying) {
                    clearIdleTimer();
                    setControlsVisible(false);
                  } else {
                    wakeControls();
                  }
                };

                if (now - prev.time <= 300 && prev.side === side) {
                  if (singleTapTimerRef.current !== null) {
                    window.clearTimeout(singleTapTimerRef.current);
                    singleTapTimerRef.current = null;
                  }
                  if (side === 'center') {
                    lastBackdropTapRef.current = {time: 0, side: 'center'};
                    void toggleFullscreen();
                    return;
                  }
                  lastBackdropTapRef.current = {time: now, side};
                  const delta = side === 'right' ? 10 : -10;
                  seekBy(delta);
                  setSeekFeedback((cur) => ({
                    side,
                    total: cur && cur.side === side ? cur.total + 10 : 10,
                  }));
                  if (seekRippleTimerRef.current !== null) {
                    window.clearTimeout(seekRippleTimerRef.current);
                  }
                  seekRippleTimerRef.current = window.setTimeout(() => {
                    setSeekFeedback(null);
                  }, 650);
                  return;
                }

                lastBackdropTapRef.current = {time: now, side};
                if (singleTapTimerRef.current !== null) {
                  window.clearTimeout(singleTapTimerRef.current);
                }
                singleTapTimerRef.current = window.setTimeout(() => {
                  singleTapTimerRef.current = null;
                  toggleControlsNow();
                }, 220);
              }}
              className="touch-manipulation absolute inset-0 z-10 w-full h-full bg-transparent border-0 cursor-pointer"
            />

            {/* Double-tap seek visual feedback pill (-10s left / +10s right) */}
            {seekFeedback && (
              <div
                dir="ltr"
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-30 flex flex-col items-center justify-center gap-1 w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-black/55 backdrop-blur-md border border-white/25 text-white shadow-2xl ${
                  seekFeedback.side === 'right' ? 'right-[10%] sm:right-[14%]' : 'left-[10%] sm:left-[14%]'
                }`}
              >
                {seekFeedback.side === 'right' ? (
                  <RotateCw className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                ) : (
                  <RotateCcw className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                )}
                <span className="text-xs sm:text-sm font-bold font-mono tabular-nums">
                  {seekFeedback.side === 'right' ? `+${seekFeedback.total}` : `-${seekFeedback.total}`}s
                </span>
              </div>
            )}

            {/* Buffering spinner */}
            {isBuffering && !errorMsg && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <div className="w-12 h-12 rounded-full border-2 border-white/20 border-t-[#ff2442] animate-spin" />
              </div>
            )}

            {/* Inline error recovery overlay */}
            {errorMsg && (
              <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 text-center">
                <AlertCircle className="w-10 h-10 text-[#ff2442]" />
                <p className="text-sm sm:text-base text-zinc-200 max-w-md leading-relaxed">
                  {errorMsg}
                </p>
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#ff2442] hover:bg-[#e11d3a] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            )}

            {/* Subtle top & bottom translucent edge scrims */}
            <div
              className={`pointer-events-none absolute inset-x-0 top-0 h-24 z-20 bg-gradient-to-b from-black/45 to-transparent transition-opacity duration-300 ${
                chromeShown ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <div
              className={`pointer-events-none absolute inset-x-0 bottom-0 h-32 z-20 bg-gradient-to-t from-black/55 to-transparent transition-opacity duration-300 ${
                chromeShown ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* TOP FLOATING FROSTED GLASS CAPSULE */}
            <div
              dir="ltr"
              onPointerDown={() => scheduleHideControls()}
              className={`absolute top-2.5 sm:top-4 inset-x-2.5 sm:inset-x-4 z-30 transition-all duration-300 ${
                chromeShown
                  ? 'opacity-100 translate-y-0 pointer-events-auto'
                  : 'opacity-0 -translate-y-2 pointer-events-none'
              }`}
            >
              <div className="flex items-center justify-between gap-2 px-2.5 sm:px-4 h-10 sm:h-11 rounded-xl sm:rounded-2xl bg-[#101014]/50 backdrop-blur-xl border border-white/[0.16] shadow-[0_8px_28px_rgba(0,0,0,0.42)]">
                {/* Left: Back arrow + Episode Title */}
                <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-label="رجوع"
                    onClick={handleBackAction}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full hover:bg-white/15 flex items-center justify-center text-white/95 transition-colors cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>
                  <span
                    dir="rtl"
                    className="text-[11px] sm:text-[13px] font-semibold text-white/95 truncate max-w-[46vw] sm:max-w-[48%]"
                    title={title}
                  >
                    {title || 'مشغل ميمي'}
                  </span>
                </div>

                {/* Right: CC, Quality Badge, Speed, Volume, Info, Divider, Live Clock */}
                <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                  <button
                    type="button"
                    aria-label="الترجمة"
                    onClick={() => {
                      setCaptionsEnabled((c) => !c);
                      setOpenMenu((m) => (m === 'cc' ? 'none' : 'cc'));
                      wakeControls();
                    }}
                    className={`hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg transition-colors cursor-pointer ${
                      captionsEnabled ? 'text-white hover:bg-white/15' : 'text-white/50 hover:bg-white/10'
                    }`}
                  >
                    <Captions className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu((m) => (m === 'quality' ? 'none' : 'quality'));
                      wakeControls();
                    }}
                    className="px-1.5 sm:px-2 py-0.5 rounded-md border border-white/45 text-[10px] sm:text-[11px] font-bold text-white/95 hover:bg-white/15 transition-colors cursor-pointer font-mono"
                  >
                    {qualityBadge.short}
                  </button>

                  <button
                    type="button"
                    title="سرعة التشغيل"
                    onClick={cycleSpeed}
                    className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-semibold text-white/95 hover:bg-white/15 transition-colors cursor-pointer font-mono"
                  >
                    {playbackRate.toFixed(playbackRate % 1 === 0 ? 1 : 2)}x
                  </button>

                  <button
                    type="button"
                    aria-label={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                    onClick={toggleMute}
                    className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg text-white/95 hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    {isMuted || effectiveVolume <= 0.01 ? (
                      <VolumeX className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label="معلومات العرض"
                    onClick={() => {
                      setOpenMenu((m) => (m === 'info' ? 'none' : 'info'));
                      wakeControls();
                    }}
                    className="hidden md:inline-flex items-center justify-center w-7 h-7 rounded-lg text-white/95 hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    <Info className="w-4 h-4" />
                  </button>

                  <span className="hidden md:block w-px h-4 bg-white/25 mx-0.5" />

                  <span className="hidden md:inline text-[11px] font-medium text-white/90 font-mono tabular-nums">
                    {clockText}
                  </span>
                </div>
              </div>
            </div>

            {/* Info Popover */}
            {openMenu === 'info' && (
              <div
                dir="rtl"
                className="absolute top-16 right-4 z-40 w-64 rounded-2xl bg-[#101014]/82 backdrop-blur-xl border border-white/15 p-3.5 shadow-2xl space-y-1.5 text-right"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">تفاصيل البث</span>
                  <button
                    type="button"
                    onClick={() => setOpenMenu('none')}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-zinc-200 line-clamp-2">{title}</p>
                <p className="text-[10.5px] text-zinc-400">
                  السيرفر الحالي: سيرفر {activeIndex + 1} · {activeStream.mode.toUpperCase()}
                </p>
                <p className="text-[10.5px] text-zinc-400">الجودة: {qualityBadge.full}</p>
              </div>
            )}

            {/* CC Popover */}
            {openMenu === 'cc' && (
              <div
                dir="rtl"
                className="absolute top-16 right-4 z-40 w-52 rounded-2xl bg-[#101014]/82 backdrop-blur-xl border border-white/15 p-3 shadow-2xl space-y-1.5 text-right"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">الترجمة واللغة</span>
                  <button
                    type="button"
                    onClick={() => setOpenMenu('none')}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-zinc-300">
                  {captionsEnabled ? 'الترجمة العربية مدمجة ومفعّلة.' : 'تم إيقاف عرض الترجمة.'}
                </p>
              </div>
            )}

            {/* CENTER TRANSLUCENT CIRCULAR PLAY / PAUSE BUTTON */}
            {!isBuffering && !errorMsg && nextCountdown === null && (
              <div
                className={`pointer-events-none absolute inset-0 z-[25] flex items-center justify-center transition-all duration-300 ${
                  chromeShown || !isPlaying ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
                }`}
              >
                <button
                  type="button"
                  aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل الفيديو'}
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlay();
                  }}
                  className="pointer-events-auto group relative flex items-center justify-center w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-black/38 hover:bg-black/52 border-[1.5px] border-white/45 backdrop-blur-md shadow-[0_12px_40px_rgba(0,0,0,0.5)] transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-[1.5px] rounded-full border-2 border-transparent border-t-white/85 border-r-white/45"
                  />
                  {isPlaying ? (
                    <Pause className="w-6 h-6 sm:w-8 sm:h-8 text-white fill-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.55)]" />
                  ) : (
                    <Play className="w-6 h-6 sm:w-8 sm:h-8 text-white fill-white translate-x-[2px] drop-shadow-[0_2px_8px_rgba(0,0,0,0.55)] transition-transform duration-200 group-hover:scale-110" />
                  )}
                </button>
              </div>
            )}

            {/* FLOATING NEXT EPISODE PILL */}
            {hasNextEpisode && onNextEpisode && nextEpisodeTitle && (
              <div
                dir="rtl"
                className={`absolute bottom-[82px] sm:bottom-[94px] right-2.5 sm:right-4 z-30 transition-all duration-300 ${
                  chromeShown
                    ? 'opacity-100 translate-y-0 pointer-events-auto'
                    : 'opacity-0 translate-y-2 pointer-events-none'
                }`}
              >
                <button
                  type="button"
                  onClick={onNextEpisode}
                  className="max-w-[68vw] sm:max-w-xs truncate px-3 sm:px-3.5 py-1.5 rounded-xl bg-[#101014]/56 hover:bg-[#ff2442]/75 backdrop-blur-lg border border-white/[0.16] text-[10.5px] sm:text-xs font-medium text-white/95 shadow-lg transition-colors cursor-pointer"
                >
                  التالي: {nextEpisodeTitle}
                </button>
              </div>
            )}

            {/* Quality Picker Popover */}
            {openMenu === 'quality' && (
              <div
                dir="rtl"
                className="absolute bottom-[86px] sm:bottom-[98px] right-4 sm:right-20 z-40 min-w-[145px] rounded-2xl bg-[#101014]/88 backdrop-blur-xl border border-white/15 p-1.5 shadow-2xl space-y-0.5"
              >
                {qualityOptions.map((opt) => (
                  <button
                    key={opt.index}
                    type="button"
                    onClick={() => handleSelectQuality(opt)}
                    className={`w-full text-right px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      selectedQualityIdx === opt.index
                        ? 'bg-[#ff2442] text-white'
                        : 'text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* Server Switcher Popover */}
            {openMenu === 'servers' && (
              <div
                dir="rtl"
                className="absolute bottom-[86px] sm:bottom-[98px] right-4 sm:right-12 z-40 min-w-[180px] rounded-2xl bg-[#101014]/88 backdrop-blur-xl border border-white/15 p-1.5 shadow-2xl space-y-1"
              >
                <p className="px-2.5 pt-1 text-[10px] font-bold text-zinc-400">اختيار السيرفر</p>
                {streams.map((srv, idx) => (
                  <button
                    key={`${srv.name}-${idx}`}
                    type="button"
                    onClick={() => handleSelectServer(idx)}
                    className={`w-full text-right px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      idx === activeIndex
                        ? 'bg-[#ff2442] text-white'
                        : 'text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    سيرفر {idx + 1} · {srv.mode === 'hls' ? 'HD' : srv.mode === 'mp4' ? 'MP4' : 'مدمج'}
                  </button>
                ))}
              </div>
            )}

            {/* BOTTOM FLOATING FROSTED GLASS CAPSULE */}
            <div
              dir="ltr"
              onPointerDown={() => scheduleHideControls()}
              className={`absolute bottom-2.5 sm:bottom-4 inset-x-2.5 sm:inset-x-4 z-30 transition-all duration-300 ${
                chromeShown
                  ? 'opacity-100 translate-y-0 pointer-events-auto'
                  : 'opacity-0 translate-y-3 pointer-events-none'
              }`}
            >
              <div className="rounded-xl sm:rounded-2xl bg-[#101014]/52 backdrop-blur-xl border border-white/[0.16] shadow-[0_12px_36px_rgba(0,0,0,0.5)] px-3 sm:px-5 pt-2 pb-2 sm:pt-2.5 sm:pb-2.5 space-y-1.5 sm:space-y-2">
                {/* Row 1: Scrubber Track */}
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <span className="text-[10px] sm:text-[11px] font-medium text-white/90 font-mono tabular-nums min-w-[34px] sm:min-w-[42px] text-left">
                    {formatClockTime(displayTime)}
                  </span>

                  <div className="relative flex-1 h-5 flex items-center group cursor-pointer">
                    <div className="w-full h-[3px] sm:h-[3.5px] rounded-full bg-white/25 overflow-hidden relative">
                      <div
                        className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
                        style={{width: `${bufferedPct}%`}}
                      />
                      <div
                        className="absolute inset-y-0 left-0 bg-[#ff2442] rounded-full"
                        style={{width: `${progressPct}%`}}
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-[#ff2442] ring-4 ring-[#ff2442]/30 shadow-[0_0_12px_rgba(255,36,66,0.9)] transition-transform group-hover:scale-110"
                      style={{left: `${progressPct}%`}}
                    />
                    <input
                      type="range"
                      aria-label="تقديم أو ترجيع الفيديو"
                      min={0}
                      max={duration > 0 ? duration : 100}
                      step={0.5}
                      value={displayTime}
                      onPointerDown={() => {
                        setIsSeeking(true);
                        setSeekPreviewTime(currentTime);
                      }}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setSeekPreviewTime(val);
                        setCurrentTime(val);
                      }}
                      onPointerUp={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        setIsSeeking(false);
                        if (videoRef.current && Number.isFinite(val)) {
                          try {
                            videoRef.current.currentTime = val;
                          } catch {
                            // ignore
                          }
                        }
                        scheduleHideControls();
                      }}
                      onTouchEnd={() => {
                        setIsSeeking(false);
                        if (videoRef.current && Number.isFinite(seekPreviewTime)) {
                          try {
                            videoRef.current.currentTime = seekPreviewTime;
                          } catch {
                            // ignore
                          }
                        }
                        scheduleHideControls();
                      }}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>

                  <span className="text-[10px] sm:text-[11px] font-medium text-white/90 font-mono tabular-nums min-w-[38px] sm:min-w-[46px] text-right">
                    {formatClockTime(duration)}
                  </span>
                </div>

                {/* Row 2: Controls Bar */}
                <div className="flex items-center justify-between gap-2">
                  {/* Left Controls Cluster */}
                  <div className="flex items-center gap-2 sm:gap-3.5">
                    <button
                      type="button"
                      aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                      onClick={togglePlay}
                      className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4 sm:w-[18px] sm:h-[18px] fill-current" />
                      ) : (
                        <Play className="w-4 h-4 sm:w-[18px] sm:h-[18px] fill-current translate-x-[1px]" />
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label="رجوع 10 ثوانٍ"
                      onClick={() => seekBy(-10)}
                      className="relative w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                      <span className="absolute text-[7px] sm:text-[7.5px] font-bold font-mono mt-[1.5px]">
                        10
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label="تقديم 10 ثوانٍ"
                      onClick={() => seekBy(10)}
                      className="relative w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                    >
                      <RotateCw className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                      <span className="absolute text-[7px] sm:text-[7.5px] font-bold font-mono mt-[1.5px]">
                        10
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        aria-label={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                        onClick={toggleMute}
                        className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                      >
                        {isMuted || effectiveVolume <= 0.01 ? (
                          <VolumeX className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                        ) : (
                          <Volume2 className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                        )}
                      </button>

                      <div className="hidden sm:flex relative w-16 md:w-20 h-4 items-center">
                        <div className="w-full h-[3px] rounded-full bg-white/30 overflow-hidden">
                          <div
                            className="h-full bg-white rounded-full"
                            style={{width: `${effectiveVolume * 100}%`}}
                          />
                        </div>
                        <div
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow"
                          style={{left: `${effectiveVolume * 100}%`}}
                        />
                        <input
                          type="range"
                          aria-label="مستوى الصوت"
                          min={0}
                          max={1}
                          step={0.02}
                          value={effectiveVolume}
                          onChange={(e) => handleVolumeSlider(Number(e.target.value))}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                      </div>
                    </div>

                    {hasNextEpisode && onNextEpisode && (
                      <button
                        type="button"
                        onClick={onNextEpisode}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-white/15 text-white/95 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer"
                      >
                        <SkipForward className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        <span className="hidden md:inline">الحلقة التالية</span>
                      </button>
                    )}
                  </div>

                  {/* Right Controls Cluster */}
                  <div className="flex items-center gap-1.5 sm:gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu((m) => (m === 'quality' ? 'none' : 'quality'));
                        wakeControls();
                      }}
                      className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg bg-white/[0.12] hover:bg-white/22 border border-white/[0.16] text-[10.5px] sm:text-[11px] font-semibold text-white transition-colors cursor-pointer font-mono"
                    >
                      {qualityBadge.full}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu((m) => (m === 'servers' ? 'none' : 'servers'));
                        wakeControls();
                      }}
                      className="inline-flex items-center px-2 sm:px-2.5 py-1 rounded-lg bg-white/[0.12] hover:bg-white/22 border border-white/[0.16] text-[10px] sm:text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      عربي / EN
                    </button>

                    <button
                      type="button"
                      aria-label="الترجمة"
                      onClick={() => {
                        setCaptionsEnabled((c) => !c);
                        setOpenMenu((m) => (m === 'cc' ? 'none' : 'cc'));
                        wakeControls();
                      }}
                      className={`hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg transition-colors cursor-pointer ${
                        captionsEnabled ? 'text-white hover:bg-white/15' : 'text-white/45 hover:bg-white/10'
                      }`}
                    >
                      <Captions className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      aria-label={isFullscreen ? 'الخروج من ملء الشاشة' : 'ملء الشاشة'}
                      onClick={() => void toggleFullscreen()}
                      className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                      ) : (
                        <Maximize className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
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

      {/* Clean Translucent Server Switcher, Refresh & Native Player Control Strip */}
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
