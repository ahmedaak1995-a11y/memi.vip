import {useEffect, useRef, useState, type CSSProperties} from 'react';
import type {
  LogoTextConfig,
  PlayerLogoFrame,
  PlayerLogoSize,
  WatermarkPosition,
  WatermarkZone,
} from '../types.ts';
import {
  DEFAULT_PLAYER_LOGO_URL,
  MIMI_LOGO_FALLBACK,
  PLAYER_LOGO_TRIM,
} from '../lib/branding.ts';
import {
  DEFAULT_COVER_PHRASES,
  getCoverTextEffectByIndex,
  getLogoCoverStyle,
} from '../lib/logoCoverStyles.ts';
import {getLogoTextEffect} from '../lib/playerEffects.ts';

interface PlayerWatermarkProps {
  visible?: boolean;
  logoUrl?: string;
  position?: WatermarkPosition;
  effectId?: string;
  speed?: number;
  size?: PlayerLogoSize;
  opacity?: number;
  frame?: PlayerLogoFrame;
  logoText?: LogoTextConfig;
  previewMode?: boolean;
  insideVideoFrame?: boolean;
  frameWidth?: number;
  frameHeight?: number;
  autoCoverZone?: WatermarkZone | null;
  coverStyleId?: string;
  coverPhrasesEnabled?: boolean;
  coverPhrases?: string[];
  coverCycleMs?: number;
  coverSecondaryEnabled?: boolean;
  coverSecondaryCorner?: WatermarkPosition;
  freeMode?: boolean;
  xPct?: number;
  yPct?: number;
  scalePct?: number;
  rotation?: number;
}

const SIZE_CLASSES: Record<PlayerLogoSize, string> = {
  sm: 'w-[clamp(28px,5.2vw,44px)]',
  md: 'w-[clamp(36px,6.5vw,58px)]',
  lg: 'w-[clamp(44px,8vw,74px)]',
  xl: 'w-[clamp(52px,9.5vw,92px)]',
};

const WIDE_SIZE_CLASSES: Record<PlayerLogoSize, string> = {
  sm: 'w-[clamp(42px,6.2vw,68px)]',
  md: 'w-[clamp(52px,7.8vw,86px)]',
  lg: 'w-[clamp(64px,9.6vw,108px)]',
  xl: 'w-[clamp(78px,11.5vw,132px)]',
};

const PREVIEW_SIZE_CLASSES: Record<PlayerLogoSize, string> = {
  sm: 'w-9',
  md: 'w-11',
  lg: 'w-14',
  xl: 'w-16',
};

const WIDE_PREVIEW_SIZE_CLASSES: Record<PlayerLogoSize, string> = {
  sm: 'w-16',
  md: 'w-20',
  lg: 'w-24',
  xl: 'w-28',
};

const FRAME_SIZE_CONFIG: Record<PlayerLogoSize, {ratio: number; min: number; max: number}> = {
  sm: {ratio: 0.052, min: 22, max: 38},
  md: {ratio: 0.068, min: 28, max: 48},
  lg: {ratio: 0.084, min: 34, max: 62},
  xl: {ratio: 0.105, min: 40, max: 76},
};

const WIDE_FRAME_SIZE_CONFIG: Record<PlayerLogoSize, {ratio: number; min: number; max: number}> = {
  sm: {ratio: 0.068, min: 40, max: 66},
  md: {ratio: 0.085, min: 48, max: 84},
  lg: {ratio: 0.105, min: 58, max: 106},
  xl: {ratio: 0.13, min: 70, max: 130},
};

function computeFrameLogoWidth(
  size: PlayerLogoSize,
  frameWidth?: number,
  isWide = false,
): number | undefined {
  if (!frameWidth || !Number.isFinite(frameWidth) || frameWidth <= 0) return undefined;
  const map = isWide ? WIDE_FRAME_SIZE_CONFIG : FRAME_SIZE_CONFIG;
  const cfg = map[size] || map.md;
  return Math.round(Math.max(cfg.min, Math.min(cfg.max, frameWidth * cfg.ratio)));
}

const POSITION_CLASSES: Record<WatermarkPosition, string> = {
  'top-right':
    'top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] sm:top-[max(1rem,env(safe-area-inset-top))] sm:right-[max(1rem,env(safe-area-inset-right))]',
  'top-left':
    'top-[max(0.75rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))] sm:top-[max(1rem,env(safe-area-inset-top))] sm:left-[max(1rem,env(safe-area-inset-left))]',
  'bottom-right':
    'bottom-[max(4.4rem,env(safe-area-inset-bottom))] right-[max(0.75rem,env(safe-area-inset-right))] sm:bottom-[max(4.8rem,env(safe-area-inset-bottom))] sm:right-[max(1rem,env(safe-area-inset-right))]',
  'bottom-left':
    'bottom-[max(4.4rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] sm:bottom-[max(4.8rem,env(safe-area-inset-bottom))] sm:left-[max(1rem,env(safe-area-inset-left))]',
};

// Strictly pinned to the actual rendered video picture edges (never floats into empty letterbox/pillarbox bars)
const VIDEO_FRAME_POSITION_CLASSES: Record<WatermarkPosition, string> = {
  'top-right': 'top-[clamp(8px,3.2%,22px)] right-[clamp(8px,2.4%,24px)]',
  'top-left': 'top-[clamp(8px,3.2%,22px)] left-[clamp(8px,2.4%,24px)]',
  'bottom-right': 'bottom-[clamp(48px,11%,68px)] right-[clamp(8px,2.4%,24px)]',
  'bottom-left': 'bottom-[clamp(48px,11%,68px)] left-[clamp(8px,2.4%,24px)]',
};

const FRAME_CLASSES: Record<PlayerLogoFrame, string> = {
  none: 'p-0 bg-transparent border-0 shadow-none rounded-none',
  rounded: 'p-1 rounded-xl bg-black/35 border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.65)]',
  circle: 'p-1 rounded-full bg-black/35 border border-white/20 shadow-[0_8px_24px_rgba(0,0,0,0.65)]',
  glass: 'p-1.5 rounded-2xl bg-black/45 backdrop-blur-md border border-white/20 shadow-[0_10px_28px_rgba(0,0,0,0.75)]',
  crimson:
    'p-1 rounded-2xl bg-gradient-to-br from-[#e5a93c] via-[#6b470c] to-[#e5a93c]/70 shadow-[0_0_22px_rgba(229,169,60,0.65)]',
};

const IMG_ROUND_CLASSES: Record<PlayerLogoFrame, string> = {
  none: 'rounded-none',
  rounded: 'rounded-[10px]',
  circle: 'rounded-full',
  glass: 'rounded-xl',
  crimson: 'rounded-[14px]',
};

const TEXT_SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'text-[10px] sm:text-xs',
  md: 'text-xs sm:text-sm',
  lg: 'text-sm sm:text-base',
};

const TEXT_BG_CLASSES: Record<'glass' | 'crimson' | 'transparent', string> = {
  glass: 'bg-black/68 backdrop-blur-md border border-white/18 shadow-xl',
  crimson:
    'bg-gradient-to-l from-[#99000A]/92 via-[#e5a93c]/88 to-[#660006]/92 border border-red-400/50 shadow-[0_6px_22px_rgba(229,169,60,0.55)]',
  transparent: 'bg-transparent border-0 shadow-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]',
};

export function getPlayerLogoTrimStyle(src: string): {
  aspectRatio: string;
  aspectValue: number;
  cropStyle: CSSProperties;
} | null {
  if (!src.includes(PLAYER_LOGO_TRIM.urlToken)) return null;
  const {canvasW, canvasH, x, y, w, h} = PLAYER_LOGO_TRIM;
  return {
    aspectRatio: `${w} / ${h}`,
    aspectValue: w / h,
    cropStyle: {
      position: 'absolute',
      maxWidth: 'none',
      width: `${((canvasW / w) * 100).toFixed(4)}%`,
      height: `${((canvasH / h) * 100).toFixed(4)}%`,
      left: `${(-(x / w) * 100).toFixed(4)}%`,
      top: `${(-(y / h) * 100).toFixed(4)}%`,
    },
  };
}

export function PlayerWatermark({
  visible = true,
  logoUrl = DEFAULT_PLAYER_LOGO_URL,
  position = 'top-right',
  effectId: _effectId,
  speed: _speed,
  size = 'md',
  opacity = 0.95,
  frame = 'none',
  logoText,
  previewMode = false,
  insideVideoFrame = false,
  frameWidth,
  frameHeight,
  autoCoverZone = null,
  coverStyleId = 'obsidian-gold',
  coverPhrasesEnabled = true,
  coverPhrases = DEFAULT_COVER_PHRASES,
  coverCycleMs = 3600,
  coverSecondaryEnabled = false,
  coverSecondaryCorner = 'top-left',
  freeMode = false,
  xPct = 94,
  yPct = 6,
  scalePct = 7.5,
  rotation = 0,
}: PlayerWatermarkProps) {
  const [resolvedSrc, setResolvedSrc] = useState(logoUrl || DEFAULT_PLAYER_LOGO_URL);
  const [naturalAspect, setNaturalAspect] = useState<number>(() => {
    const initial = logoUrl || DEFAULT_PLAYER_LOGO_URL;
    if (initial.includes(PLAYER_LOGO_TRIM.urlToken)) {
      return PLAYER_LOGO_TRIM.w / PLAYER_LOGO_TRIM.h;
    }
    if (initial.includes('mimi-tv-badge')) return 1.8;
    if (initial.includes('mimi-logo-horizontal')) return 2.4;
    return 1;
  });
  const [textOpen, setTextOpen] = useState(false);

  useEffect(() => {
    const next = logoUrl || DEFAULT_PLAYER_LOGO_URL;
    setResolvedSrc(next);
    if (next.includes(PLAYER_LOGO_TRIM.urlToken)) {
      setNaturalAspect(PLAYER_LOGO_TRIM.w / PLAYER_LOGO_TRIM.h);
    } else if (next.includes('mimi-tv-badge')) {
      setNaturalAspect(1.8);
    } else if (next.includes('mimi-logo-horizontal')) {
      setNaturalAspect(2.4);
    }
  }, [logoUrl]);

  const textEnabled = Boolean(logoText?.enabled && logoText.text?.trim());
  const displayMode = logoText?.displayMode || 'repeat';
  const durationMs = Math.max(2000, Math.min(30000, (logoText?.durationSeconds || 5) * 1000));
  const intervalMs = Math.max(
    durationMs + 1500,
    Math.min(120000, (logoText?.intervalSeconds || 12) * 1000),
  );

  // Cycle visibility of the behind-logo emerging text
  useEffect(() => {
    if (!textEnabled) {
      setTextOpen(false);
      return;
    }
    if (displayMode === 'permanent') {
      setTextOpen(true);
      return;
    }

    let showTimer: number | null = null;
    let hideTimer: number | null = null;
    let loopTimer: number | null = null;

    const triggerCycle = () => {
      setTextOpen(true);
      hideTimer = window.setTimeout(() => {
        setTextOpen(false);
      }, durationMs);
    };

    showTimer = window.setTimeout(triggerCycle, previewMode ? 250 : 900);
    if (displayMode === 'repeat') {
      loopTimer = window.setInterval(triggerCycle, intervalMs);
    }

    return () => {
      if (showTimer) window.clearTimeout(showTimer);
      if (hideTimer) window.clearTimeout(hideTimer);
      if (loopTimer) window.clearInterval(loopTimer);
    };
  }, [textEnabled, displayMode, durationMs, intervalMs, logoText?.text, logoText?.effect, previewMode]);

  // Continuous rotating phrase cycle in the lower pill (always synchronized over SHOOF.VIP):
  // The full-size animated Mimi logo stays LARGE & VISIBLE continuously in the upper tier.
  const activePhrases =
    coverPhrases && coverPhrases.length > 0 ? coverPhrases.filter((p) => p.trim()) : DEFAULT_COVER_PHRASES;
  const safeCycleMs = Math.max(1800, Math.min(12000, Number(coverCycleMs) || 3400));
  const [phraseIdx, setPhraseIdx] = useState(0);

  useEffect(() => {
    if (!autoCoverZone || !coverPhrasesEnabled || activePhrases.length === 0) {
      setPhraseIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setPhraseIdx((prev) => prev + 1);
    }, safeCycleMs);
    return () => window.clearInterval(timer);
  }, [autoCoverZone, coverPhrasesEnabled, activePhrases.length, safeCycleMs]);

  // Track previous corner & method so corner switches / initial lock snap INSTANTLY
  // without visibly dragging across the frame and exposing Shooflive
  const prevZoneRef = useRef<{corner: WatermarkPosition; method: WatermarkZone['method']} | null>(null);

  // Preload player logo into decoded memory so it never flashes or disappears on mount
  useEffect(() => {
    if (typeof window === 'undefined' || !resolvedSrc) return;
    const preloader = new Image();
    preloader.referrerPolicy = 'no-referrer';
    preloader.src = resolvedSrc;
  }, [resolvedSrc]);

  if (!visible) return null;

  // Pure Static Clean Emblem Mode (ZERO effects, ZERO rings, ZERO glow, ZERO sheen):
  // Preserves 1:1 natural aspect ratio, crispness, and instant corner snapping over Shooflive.
  if (autoCoverZone && !previewMode) {
    const liveOpacity = Math.max(0.25, Math.min(1, Number.isFinite(opacity) ? opacity : 0.95));
    const sizeScale = size === 'sm' ? 0.94 : size === 'lg' ? 1.12 : size === 'xl' ? 1.24 : 1.0;

    // Strictly lock minimum footprint to cover "شوف لايف + SHOOF.VIP" reliably
    const FIXED_W = 9.2 * sizeScale;
    const FIXED_H = 6.9 * sizeScale;
    const zoneW = Number(autoCoverZone.wPct) || 9.2;
    const zoneH = Number(autoCoverZone.hPct) || 6.9;
    const centerX = (Number.isFinite(Number(autoCoverZone.xPct)) ? Number(autoCoverZone.xPct) : 88.2) + zoneW / 2;
    const centerY = (Number.isFinite(Number(autoCoverZone.yPct)) ? Number(autoCoverZone.yPct) : 7.1) + zoneH / 2;

    const trim = getPlayerLogoTrimStyle(resolvedSrc);
    const logoAspect = trim ? trim.aspectValue : naturalAspect > 0 ? naturalAspect : 1.885;
    const rawVideoAspect =
      frameWidth && frameHeight && Number.isFinite(frameWidth) && Number.isFinite(frameHeight) && frameHeight > 0
        ? frameWidth / frameHeight
        : 16 / 9;
    const videoAspect = Math.max(0.5, Math.min(3.5, rawVideoAspect));

    // Exact unstretched logo dimensions preserving 1:1 natural aspect ratio across right & left corners
    const minWidthForHeightPct = (FIXED_H / videoAspect) * logoAspect;
    const emblemW = Number(Math.max(FIXED_W, minWidthForHeightPct).toFixed(2));
    const computedEmblemH = Math.min(40, (emblemW * videoAspect) / logoAspect);

    const emblemLeft = Number(Math.max(0.4, Math.min(99.6 - emblemW, centerX - emblemW / 2)).toFixed(2));
    const emblemTop = Number(Math.max(0.4, Math.min(99.6 - computedEmblemH, centerY - computedEmblemH / 2)).toFixed(2));

    const prevZone = prevZoneRef.current;
    const shouldSnapInstant =
      !prevZone ||
      prevZone.corner !== autoCoverZone.corner ||
      (prevZone.method === 'calibrated-default' && autoCoverZone.method !== 'calibrated-default');
    prevZoneRef.current = {corner: autoCoverZone.corner, method: autoCoverZone.method};

    const liveFrameCls =
      frame === 'none' || resolvedSrc.includes(PLAYER_LOGO_TRIM.urlToken)
        ? 'bg-transparent border-0 shadow-none p-0'
        : frame === 'circle'
          ? 'rounded-full bg-black/40 border border-white/15 p-[4%]'
          : frame === 'glass'
            ? 'rounded-xl bg-black/45 backdrop-blur-md border border-white/15 p-[4%]'
            : frame === 'crimson'
              ? 'rounded-xl bg-black/50 border border-[#ff4d6d]/45 p-[4%]'
              : 'rounded-lg bg-black/35 border border-white/15 p-[4%]';

    const cleanImgStyle: CSSProperties = {
      ...(trim ? trim.cropStyle : {}),
      opacity: 1,
      visibility: 'visible',
      filter: 'none',
    };

    return (
      <div
        dir="rtl"
        aria-hidden="true"
        className={`pointer-events-none select-none absolute z-[35] ${liveFrameCls}`}
        style={{
          left: `${emblemLeft}%`,
          top: `${emblemTop}%`,
          width: `${emblemW}%`,
          height: `${computedEmblemH.toFixed(2)}%`,
          opacity: liveOpacity,
          visibility: 'visible',
          isolation: 'isolate',
          transition: shouldSnapInstant
            ? 'none'
            : 'left 110ms cubic-bezier(0.2, 0.9, 0.3, 1), top 110ms cubic-bezier(0.2, 0.9, 0.3, 1)',
        }}
      >
        <div className="relative w-full h-full overflow-hidden flex items-center justify-center rounded-[inherit]">
          <img
            src={resolvedSrc}
            alt="شعار ميمي"
            loading="eager"
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              if (trim) return;
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setNaturalAspect(img.naturalWidth / img.naturalHeight);
              }
            }}
            onError={() => {
              if (resolvedSrc !== MIMI_LOGO_FALLBACK) setResolvedSrc(MIMI_LOGO_FALLBACK);
            }}
            style={cleanImgStyle}
            className={
              trim
                ? 'block select-none bg-transparent border-0'
                : 'w-full h-full object-contain block select-none bg-transparent border-0'
            }
          />
        </div>
      </div>
    );
  }

  const safeOpacity = Math.max(0.25, Math.min(1, Number.isFinite(opacity) ? opacity : 0.95));
  const isFrameless = frame === 'none';
  const trim = getPlayerLogoTrimStyle(resolvedSrc);
  const isWideLogo =
    Boolean(trim) ||
    resolvedSrc.includes('mimi-tv-badge') ||
    resolvedSrc.includes('mimi-logo-horizontal') ||
    naturalAspect > 1.25;
  const computedPxWidth = insideVideoFrame
    ? computeFrameLogoWidth(size, frameWidth, isWideLogo)
    : undefined;

  const textPos = logoText?.position || 'left';
  const textEffectDef = getLogoTextEffect(logoText?.effect);
  const textEffect = textEffectDef.baseMode;
  const textGlow =
    textEffectDef.accentGlow ||
    (logoText?.glowColor && /^#[0-9a-fA-F]{3,8}$/.test(logoText.glowColor.trim())
      ? logoText.glowColor.trim()
      : '#e5a93c');
  const textSpeed = Math.max(0.4, Math.min(2.5, Number(logoText?.animationSpeed ?? 1)));
  const transitionMs = Math.round(650 / textSpeed);
  const weightClass =
    logoText?.fontWeight === 'black'
      ? 'font-black'
      : logoText?.fontWeight === 'semibold'
        ? 'font-semibold'
        : 'font-bold';
  const spacingClass =
    logoText?.letterSpacing === 'wider'
      ? 'tracking-widest'
      : logoText?.letterSpacing === 'wide'
        ? 'tracking-wide'
        : 'tracking-normal';
  const borderClass =
    logoText?.borderStyle === 'none'
      ? 'border-0'
      : logoText?.borderStyle === 'gold'
        ? 'border border-[#F5D393]/75'
        : logoText?.borderStyle === 'crimson'
          ? 'border border-red-400/65'
          : 'border border-white/18';

  // Position text container physically anchored right behind the logo
  const isVerticalText = textPos === 'top' || textPos === 'bottom';
  const wrapperDirClass =
    textPos === 'right'
      ? 'flex-row-reverse'
      : textPos === 'top'
        ? 'flex-col-reverse'
        : textPos === 'bottom'
          ? 'flex-col'
          : 'flex-row';

  const getClosedTransform = (): string => {
    switch (textEffect) {
      case 'slide-right':
        return 'translate3d(-110%, 0, 0)';
      case 'unfold-horizontal':
      case 'split-curtain':
        return 'scaleX(0)';
      case 'blur-emerge':
      case 'glass-shimmer':
        return 'translate3d(18%, 0, 0) scale(0.92)';
      case 'rise-up':
      case 'ember-rise':
        return 'translate3d(0, 75%, 0)';
      case 'drop-down':
        return 'translate3d(0, -75%, 0)';
      case 'zoom-reveal':
      case 'stamp-pop':
        return 'scale(0.35)';
      case 'cinema-fade':
        return 'translate3d(0, 0, 0)';
      default:
        return textPos === 'right'
          ? 'translate3d(-110%, 0, 0)'
          : textPos === 'bottom'
            ? 'translate3d(0, -100%, 0)'
            : textPos === 'top'
              ? 'translate3d(0, 100%, 0)'
              : 'translate3d(110%, 0, 0)';
    }
  };

  const textPanelStyle: CSSProperties = {
    color: logoText?.textColor || '#FFFFFF',
    opacity: textOpen ? 1 : 0,
    transform: textOpen ? 'translate3d(0, 0, 0) scale(1)' : getClosedTransform(),
    filter: textOpen ? 'blur(0px)' : textEffect === 'blur-emerge' ? 'blur(8px)' : 'none',
    transformOrigin:
      textEffect === 'split-curtain'
        ? 'center center'
        : textPos === 'right'
          ? 'left center'
          : textPos === 'top'
            ? 'bottom center'
            : textPos === 'bottom'
              ? 'top center'
              : 'right center',
    boxShadow:
      logoText?.bgStyle === 'transparent' ? undefined : `0 6px 22px -4px ${textGlow}99`,
    transition: `transform ${transitionMs}ms cubic-bezier(0.16, 1, 0.3, 1), opacity ${Math.round(500 / textSpeed)}ms ease, filter ${Math.round(500 / textSpeed)}ms ease`,
    ['--wm-glow' as string]: textGlow,
  };

  const textExtraAnimClass =
    !textOpen
      ? ''
      : textEffect === 'typewriter'
        ? 'wm-text-typewriter'
        : textEffect === 'letter-spread'
          ? 'wm-text-spread'
          : textEffect === 'ember-rise'
            ? 'wm-text-ember'
            : textEffect === 'wave-float'
              ? 'wm-text-wave'
              : textEffect === 'neon-glow-pulse'
                ? 'wm-text-neon'
                : textEffect === 'stamp-pop'
                  ? 'wm-text-stamp'
                  : '';

  const safeX = Math.max(2, Math.min(98, Number.isFinite(xPct) ? xPct : 94));
  const safeY = Math.max(3, Math.min(96, Number.isFinite(yPct) ? yPct : 6));
  const safeScalePct = Math.max(3, Math.min(28, Number.isFinite(scalePct) ? scalePct : 7.5));
  const safeRotation = Math.max(-30, Math.min(30, Number.isFinite(rotation) ? rotation : 0));

  const wrapperPositionStyle: CSSProperties = freeMode && !previewMode
    ? {
        opacity: safeOpacity,
        left: `${safeX}%`,
        top: `${safeY}%`,
        width: `${safeScalePct}%`,
        transform: `translate(-50%, -50%)${safeRotation !== 0 ? ` rotate(${safeRotation}deg)` : ''}`,
      }
    : {
        opacity: safeOpacity,
        transform: safeRotation !== 0 ? `rotate(${safeRotation}deg)` : undefined,
      };

  return (
    <div
      dir="rtl"
      aria-hidden="true"
      className={
        previewMode
          ? 'pointer-events-none select-none inline-flex items-center justify-center'
          : freeMode
            ? 'pointer-events-none select-none absolute z-30'
            : `pointer-events-none select-none absolute z-30 ${
                insideVideoFrame ? VIDEO_FRAME_POSITION_CLASSES[position] : POSITION_CLASSES[position]
              }`
      }
      style={wrapperPositionStyle}
    >
      <div className={`relative flex items-center ${freeMode && !previewMode ? 'w-full justify-center' : wrapperDirClass}`}>
        {/* LOGO ICON LAYER (z-20 so emerging text physically comes out from BEHIND it) */}
        <div
          className={`relative z-20 shrink-0 ${FRAME_CLASSES[frame]} ${
            freeMode && !previewMode
              ? 'w-full'
              : previewMode
                ? isWideLogo
                  ? WIDE_PREVIEW_SIZE_CLASSES[size]
                  : PREVIEW_SIZE_CLASSES[size]
                : computedPxWidth
                  ? ''
                  : isWideLogo
                    ? WIDE_SIZE_CLASSES[size]
                    : SIZE_CLASSES[size]
          } ${isFrameless || isWideLogo || (freeMode && !previewMode) ? '' : 'aspect-square'}`}
          style={
            !(freeMode && !previewMode) && computedPxWidth
              ? isFrameless || isWideLogo
                ? {width: `${computedPxWidth}px`}
                : {width: `${computedPxWidth}px`, height: `${computedPxWidth}px`}
              : undefined
          }
        >
          {/* Clean Static Unclipped Logo Surface (zero rings, zero glow, zero sheen) */}
          <div
            className={`relative w-full ${
              trim
                ? 'overflow-hidden bg-transparent'
                : isFrameless || isWideLogo
                  ? 'overflow-visible bg-transparent'
                  : `h-full aspect-square overflow-hidden ${IMG_ROUND_CLASSES[frame]}`
            }`}
            style={trim ? {aspectRatio: trim.aspectRatio} : undefined}
          >
            <img
              src={resolvedSrc}
              alt="شعار ميمي"
              loading="eager"
              decoding="sync"
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                if (trim) return;
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setNaturalAspect(img.naturalWidth / img.naturalHeight);
                }
              }}
              onError={() => setResolvedSrc(MIMI_LOGO_FALLBACK)}
              style={trim ? trim.cropStyle : {filter: 'none'}}
              className={
                trim
                  ? 'block bg-transparent border-0 shadow-none select-none'
                  : isFrameless || isWideLogo
                    ? 'w-full h-auto object-contain block bg-transparent border-0 shadow-none select-none'
                    : 'w-full h-full aspect-square object-cover block select-none'
              }
            />
          </div>
        </div>

        {/* EMERGING TEXT LAYER (z-10, clipped inside edge container so it slides out from BEHIND logo) */}
        {textEnabled && logoText && (
          <div
            className={`relative z-10 overflow-hidden ${
              isVerticalText
                ? textPos === 'top'
                  ? '-mb-1.5 pb-1'
                  : '-mt-1.5 pt-1'
                : textPos === 'right'
                  ? '-mr-2 pr-2'
                  : '-ml-2 pl-2'
            }`}
          >
            <div
              style={textPanelStyle}
              className={`relative overflow-hidden whitespace-nowrap rounded-xl px-3 py-1 leading-relaxed ${weightClass} ${spacingClass} ${borderClass} ${
                TEXT_BG_CLASSES[logoText.bgStyle || 'glass']
              } ${TEXT_SIZE_CLASSES[logoText.fontSize || 'sm']} ${
                !isVerticalText
                  ? textPos === 'right'
                    ? 'pr-4 pl-3'
                    : 'pl-3 pr-4'
                  : 'text-center'
              }`}
            >
              {textEffect === 'filmstrip-slide' && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 inset-x-0 h-[3px] opacity-65 filmstrip-perforated-edge"
                />
              )}
              {(textEffect === 'glow-sweep' || textEffect === 'glass-shimmer') && textOpen && (
                <span
                  className="pointer-events-none absolute inset-y-0 w-10 wm-sheen-horiz"
                  style={{
                    background:
                      textEffect === 'glass-shimmer'
                        ? 'linear-gradient(90deg, transparent, rgba(255,255,255,0.52), transparent)'
                        : `linear-gradient(90deg, transparent, ${textGlow}99, transparent)`,
                  }}
                />
              )}
              {textEffect === 'gold-sweep' && textOpen && (
                <span
                  className="pointer-events-none absolute inset-y-0 w-12 wm-sheen-horiz"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent, rgba(245,211,147,0.68), transparent)',
                  }}
                />
              )}
              {textEffect === 'marquee-loop' && textOpen ? (
                <span className="inline-block wm-text-marquee">{logoText.text}</span>
              ) : (
                <span className={`relative z-10 inline-block ${textExtraAnimClass}`}>
                  {logoText.text}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
