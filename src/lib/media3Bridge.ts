import type {
  LogoTextConfig,
  PlayerLogoFrame,
  PlayerLogoSize,
  ResolvedStream,
  WatermarkPosition,
  WatermarkZone,
} from '../types.ts';

export const MEDIA3_VERSION = '1.11.2';

export type Media3DecodeMode = 'balanced' | 'low-latency' | 'compat';
export type Media3AspectMode = 'contain' | 'cover' | 'fill';
export type Media3DeviceType = 'mobile' | 'tablet' | 'tv';

export interface Media3AudioVideoSyncSettings {
  enableTunneling: boolean;
  enableAudioOffload: boolean;
  decoderFallback: boolean;
  handleAudioFocus: boolean;
  autoAvResync: boolean;
  decodeMode: Media3DecodeMode;
  allowedVideoJoiningTimeMs: number;
  maxAudioFramesDrift: number;
  resyncDriftThresholdMs: number;
  minBufferMs: number;
  maxBufferMs: number;
  bufferForPlaybackMs: number;
  bufferForPlaybackAfterRebufferMs: number;
}

export interface Media3PlayerConfig {
  showWatermark: boolean;
  watermarkPosition: WatermarkPosition;
  watermarkZone?: WatermarkZone;
  logoUrl?: string;
  logoEffectId?: string;
  logoSpeed?: number;
  logoSize?: PlayerLogoSize;
  logoOpacity?: number;
  logoFrame?: PlayerLogoFrame;
  logoFreeMode?: boolean;
  logoX?: number;
  logoY?: number;
  logoScalePct?: number;
  logoRotation?: number;
  logoText?: LogoTextConfig;
  coverStyleId?: string;
  coverPhrasesEnabled?: boolean;
  coverPhrases?: string[];
  coverCycleMs?: number;
  coverSecondaryEnabled?: boolean;
  coverSecondaryCorner?: WatermarkPosition;
  playbackSpeed: number;
  aspectMode: Media3AspectMode;
  volume: number;
  muted: boolean;
  preferredQualityLevel: number;
  preferredQualityLabel?: string;
  autoPlayNext: boolean;
  keepScreenOn: boolean;
  seekStepSeconds: number;
  controlsAutoHideMs: number;
}

export interface Media3PlaybackPayload {
  schemaVersion: '2.1';
  media3Version: string;
  id: string;
  title: string;
  poster: string;
  resumeSeconds: number;
  autoPlayNext: boolean;
  hasNextEpisode: boolean;
  nextEpisodeTitle?: string;
  logoUrl?: string;
  watermarkPosition?: WatermarkPosition;
  watermarkZone?: WatermarkZone;
  deviceType: Media3DeviceType;
  pauseWebPlayback: boolean;
  singleActiveSurface: boolean;
  playerConfig: Media3PlayerConfig;
  audioVideoSync: Media3AudioVideoSyncSettings;
  streams: Array<{
    name: string;
    label: string;
    mode: 'hls' | 'mp4' | 'iframe';
    url: string;
    proxyUrl?: string;
    quality?: string;
    isAdFree?: boolean;
    preferProxy?: boolean;
    headers?: Record<string, string>;
  }>;
}

export interface Media3NativeBridge {
  isAvailable?: () => boolean;
  getVersion?: () => string;
  isTvDevice?: () => boolean;
  play: (payloadJson: string) => boolean | void;
  pause?: () => void;
  seekBy?: (deltaSeconds: number) => void;
  close?: () => void;
  updateSettings?: (settingsJson: string) => void;
}

export interface Media3ProgressEventDetail {
  id?: string;
  currentTime: number;
  duration: number;
  ended?: boolean;
}

export interface Media3StateEventDetail {
  active: boolean;
  id?: string;
  currentTime?: number;
  duration?: number;
  ended?: boolean;
}

declare global {
  interface Window {
    MimiMedia3Bridge?: Media3NativeBridge;
    EilinMedia3Bridge?: Media3NativeBridge;
  }
}

export function getMedia3Bridge(): Media3NativeBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.MimiMedia3Bridge || window.EilinMedia3Bridge;
  if (!bridge || typeof bridge.play !== 'function') return null;
  try {
    if (typeof bridge.isAvailable === 'function' && !bridge.isAvailable()) {
      return null;
    }
  } catch {
    return null;
  }
  return bridge;
}

export function isAndroidTvRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = getMedia3Bridge();
  if (bridge && typeof bridge.isTvDevice === 'function') {
    try {
      if (bridge.isTvDevice()) return true;
    } catch {
      // Ignore bridge error
    }
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /Android.*(TV|AFT|BRAVIA|SHIELD|MIBOX|GoogleTV|SmartTV|CrKey|Chromecast)|Web0S|Tizen|NetCast|Roku|Viera|Xbox/i.test(
    ua,
  );
}

export function detectMedia3DeviceType(): Media3DeviceType {
  if (isAndroidTvRuntime()) return 'tv';
  if (typeof document !== 'undefined' && document.documentElement.dataset.device === 'tablet') {
    return 'tablet';
  }
  if (typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) >= 600) {
    return 'tablet';
  }
  return 'mobile';
}

export function getBufferPresetForDecodeMode(decodeMode: Media3DecodeMode) {
  if (decodeMode === 'low-latency') {
    return {
      minBufferMs: 8000,
      maxBufferMs: 30000,
      bufferForPlaybackMs: 1200,
      bufferForPlaybackAfterRebufferMs: 2500,
    };
  }
  if (decodeMode === 'compat') {
    return {
      minBufferMs: 22000,
      maxBufferMs: 65000,
      bufferForPlaybackMs: 3500,
      bufferForPlaybackAfterRebufferMs: 6000,
    };
  }
  return {
    minBufferMs: 15000,
    maxBufferMs: 50000,
    bufferForPlaybackMs: 2200,
    bufferForPlaybackAfterRebufferMs: 4200,
  };
}

/**
 * Forces every HTML5 <video> and <audio> element in the document to stop,
 * detach sources, and abort active buffering so native Media3 or an iframe
 * never overlaps web playback or produces double audio.
 */
export function stopAllWebMedia(exceptVideo?: HTMLVideoElement | null): void {
  if (typeof document === 'undefined') return;
  const mediaNodes = document.querySelectorAll('video, audio');
  mediaNodes.forEach((node) => {
    const el = node as HTMLMediaElement;
    if (exceptVideo && el === exceptVideo) return;
    try {
      el.pause();
      if (el.getAttribute('src')) {
        el.removeAttribute('src');
        el.load();
      }
    } catch {
      // Ignore teardown errors on detached elements
    }
  });
}

export function buildMedia3Payload(params: {
  id: string;
  title: string;
  poster: string;
  resumeSeconds: number;
  autoPlayNext: boolean;
  hasNextEpisode: boolean;
  nextEpisodeTitle?: string;
  showWatermark?: boolean;
  logoUrl?: string;
  watermarkPosition?: WatermarkPosition;
  watermarkZone?: WatermarkZone;
  logoEffectId?: string;
  logoSpeed?: number;
  logoSize?: PlayerLogoSize;
  logoOpacity?: number;
  logoFrame?: PlayerLogoFrame;
  logoFreeMode?: boolean;
  logoX?: number;
  logoY?: number;
  logoScalePct?: number;
  logoRotation?: number;
  logoText?: LogoTextConfig;
  coverStyleId?: string;
  coverPhrasesEnabled?: boolean;
  coverPhrases?: string[];
  coverCycleMs?: number;
  coverSecondaryEnabled?: boolean;
  coverSecondaryCorner?: WatermarkPosition;
  playbackSpeed?: number;
  aspectMode?: Media3AspectMode;
  volume?: number;
  muted?: boolean;
  preferredQualityLevel?: number;
  preferredQualityLabel?: string;
  autoAvResync?: boolean;
  decodeMode?: Media3DecodeMode;
  deviceType?: Media3DeviceType;
  streams: ResolvedStream[];
}): Media3PlaybackPayload {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const abs = (maybeRel?: string): string => {
    if (!maybeRel) return '';
    if (maybeRel.startsWith('http://') || maybeRel.startsWith('https://')) return maybeRel;
    if (maybeRel.startsWith('/')) return `${origin}${maybeRel}`;
    return `${origin}/${maybeRel}`;
  };

  const decodeMode: Media3DecodeMode = params.decodeMode || 'balanced';
  const buffers = getBufferPresetForDecodeMode(decodeMode);
  const deviceType: Media3DeviceType = params.deviceType || detectMedia3DeviceType();
  const absLogoUrl = abs(params.logoUrl);
  const effectivePos = params.watermarkZone?.corner || params.watermarkPosition || 'top-right';

  const playerConfig: Media3PlayerConfig = {
    showWatermark: params.showWatermark ?? true,
    watermarkPosition: effectivePos,
    watermarkZone: params.watermarkZone,
    logoUrl: absLogoUrl || undefined,
    logoEffectId: params.logoEffectId || 'kinetic-pulse-float',
    logoSpeed: params.logoSpeed ?? 1,
    logoSize: params.logoSize || 'sm',
    logoOpacity: params.logoOpacity ?? 0.9,
    logoFrame: params.logoFrame || 'none',
    logoFreeMode: Boolean(params.logoFreeMode),
    logoX: Number.isFinite(params.logoX) ? Math.max(0, Math.min(100, params.logoX!)) : 94,
    logoY: Number.isFinite(params.logoY) ? Math.max(0, Math.min(100, params.logoY!)) : 6,
    logoScalePct: Number.isFinite(params.logoScalePct) ? Math.max(3, Math.min(28, params.logoScalePct!)) : 7.5,
    logoRotation: Number.isFinite(params.logoRotation) ? Math.max(-30, Math.min(30, Math.round(params.logoRotation!))) : 0,
    logoText: params.logoText,
    coverStyleId: params.coverStyleId || 'obsidian-crest',
    coverPhrasesEnabled: params.coverPhrasesEnabled ?? true,
    coverPhrases: params.coverPhrases,
    coverCycleMs: params.coverCycleMs ?? 4500,
    coverSecondaryEnabled: params.coverSecondaryEnabled ?? true,
    coverSecondaryCorner: params.coverSecondaryCorner || 'bottom-right',
    playbackSpeed: Number.isFinite(params.playbackSpeed) ? Math.max(0.5, Math.min(2.5, params.playbackSpeed!)) : 1,
    aspectMode: params.aspectMode || 'contain',
    volume: Number.isFinite(params.volume) ? Math.max(0, Math.min(1, params.volume!)) : 1,
    muted: Boolean(params.muted),
    preferredQualityLevel: params.preferredQualityLevel ?? -1,
    preferredQualityLabel: params.preferredQualityLabel,
    autoPlayNext: params.autoPlayNext,
    keepScreenOn: true,
    seekStepSeconds: 10,
    controlsAutoHideMs: deviceType === 'tv' ? 4800 : 3800,
  };

  const audioVideoSync: Media3AudioVideoSyncSettings = {
    enableTunneling: false,
    enableAudioOffload: false,
    decoderFallback: true,
    handleAudioFocus: true,
    autoAvResync: params.autoAvResync ?? true,
    decodeMode,
    allowedVideoJoiningTimeMs: decodeMode === 'low-latency' ? 3000 : 5000,
    maxAudioFramesDrift: 1,
    resyncDriftThresholdMs: 120,
    ...buffers,
  };

  return {
    schemaVersion: '2.1',
    media3Version: MEDIA3_VERSION,
    id: params.id,
    title: params.title,
    poster: abs(params.poster),
    resumeSeconds: Math.max(0, Math.floor(params.resumeSeconds || 0)),
    autoPlayNext: params.autoPlayNext,
    hasNextEpisode: params.hasNextEpisode,
    nextEpisodeTitle: params.nextEpisodeTitle,
    logoUrl: absLogoUrl || undefined,
    watermarkPosition: effectivePos,
    watermarkZone: params.watermarkZone,
    deviceType,
    pauseWebPlayback: true,
    singleActiveSurface: true,
    playerConfig,
    audioVideoSync,
    streams: params.streams
      .filter((s) => s.mode !== 'unavailable')
      .map((s) => {
        const absProxy = abs(s.proxyUrl);
        const directUrl =
          s.mode === 'hls'
            ? (s.preferProxy && absProxy ? absProxy : abs(s.url)) || absProxy
            : s.mode === 'mp4'
              ? (s.preferProxy && absProxy ? absProxy : abs(s.url)) || absProxy
              : abs(s.embedUrl || s.url);
        let refererHeader = origin ? `${origin}/` : '';
        const isLocalProxy = Boolean(
          directUrl && origin && directUrl.startsWith(`${origin}/api/`),
        );
        if (!isLocalProxy && s.proxyUrl) {
          try {
            const pUrl = new URL(s.proxyUrl, origin || 'http://localhost');
            const refParam = pUrl.searchParams.get('ref');
            if (refParam && /^https?:\/\//i.test(refParam)) {
              refererHeader = refParam;
            }
          } catch {
            // Keep default origin referer
          }
        } else if (!isLocalProxy && s.embedUrl && /^https?:\/\//i.test(s.embedUrl)) {
          refererHeader = s.embedUrl;
        }
        return {
          name: s.name,
          label: s.label || s.name,
          mode: s.mode as 'hls' | 'mp4' | 'iframe',
          url: directUrl,
          proxyUrl: absProxy || undefined,
          quality: s.quality || (s.mode === 'hls' ? 'Multi-HD HLS' : 'HD'),
          isAdFree: s.isAdFree ?? true,
          preferProxy: Boolean(s.preferProxy),
          headers:
            s.mode === 'hls' || s.mode === 'mp4'
              ? {
                  'User-Agent':
                    'Mozilla/5.0 (Linux; Android 14; TV) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
                  ...(refererHeader ? {Referer: refererHeader} : {}),
                }
              : undefined,
        };
      })
      .filter((s) => Boolean(s.url)),
  };
}

export function launchNativeMedia3Player(payload: Media3PlaybackPayload): boolean {
  const bridge = getMedia3Bridge();
  if (!bridge) return false;
  try {
    // Strictly stop & detach web <video>/<audio> BEFORE invoking native Media3 to avoid overlap/double audio
    stopAllWebMedia();
    const result = bridge.play(JSON.stringify(payload));
    return result !== false;
  } catch {
    return false;
  }
}

export function pushLiveSettingsToMedia3(playerConfig: Partial<Media3PlayerConfig>): void {
  const bridge = getMedia3Bridge();
  if (!bridge || typeof bridge.updateSettings !== 'function') return;
  try {
    bridge.updateSettings(JSON.stringify(playerConfig));
  } catch {
    // Optional bridge method
  }
}
