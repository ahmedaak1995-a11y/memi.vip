import {useCallback, useEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {motion} from 'motion/react';
import {SkipForward} from 'lucide-react';
import {DEFAULT_INTRO_LOGO_URL, PLAYER_LOGO_TRIM} from '../lib/branding.ts';
import {
  INTRO_LOGO_EFFECTS,
  getIntroTextEffect,
  type IntroLogoEffectDef,
} from '../lib/playerEffects.ts';
import type {SiteSettings} from '../types.ts';

export type IntroTemplateId = NonNullable<SiteSettings['introTemplate']>;

export interface IntroTemplateMeta {
  id: IntroTemplateId;
  name: string;
  subtitle: string;
  accentHint: string;
}

export interface IntroPosterItem {
  url: string;
  title?: string;
}

export const INTRO_TEMPLATES: IntroTemplateMeta[] = [
  {
    id: 'obsidian-iris',
    name: 'دخول سينمائي نقي',
    subtitle: 'شعار ميمي على خلفية سوداء عميقة مع هالة دائرية',
    accentHint: 'افتراضي',
  },
  {
    id: 'anamorphic-sweep',
    name: 'عدسة أنامورفيك',
    subtitle: 'شعاع ضوئي أفقي عريض يعبر الشاشة بلمعان سينمائي',
    accentHint: 'مسرحي',
  },
  {
    id: 'spotlight-reveal',
    name: 'كشاف المسرح',
    subtitle: 'إضاءة مسرحية مخروطية من الأعلى مع زوم-ثرو',
    accentHint: 'ملكي',
  },
  {
    id: 'horizon-minimal',
    name: 'أفق سينمائي',
    subtitle: 'خط أفق مضيء ناعم وحضور فخم بدون ضجيج',
    accentHint: 'بسيط',
  },
  {
    id: 'prism-pulse',
    name: 'دفع كاميرا سريع',
    subtitle: 'حركة ديناميكية سريعة بنبض طاقة ماسي',
    accentHint: 'ديناميكي',
  },
];

interface CinematicIntroProps {
  settings: SiteSettings;
  posters?: IntroPosterItem[];
  onComplete: () => void;
  previewMode?: boolean;
}

const REDUCED_MOTION_MS = 900;
const DEFAULT_INTRO_MS = 3200;

const TEXT_SIZE_MAP: Record<'sm' | 'md' | 'lg', {title: string; sub: string; ribbon: string}> = {
  sm: {
    title: 'text-xl sm:text-2xl md:text-3xl',
    sub: 'text-xs sm:text-sm md:text-base',
    ribbon: 'text-[10px] sm:text-[11px]',
  },
  md: {
    title: 'text-2xl sm:text-4xl md:text-5xl',
    sub: 'text-sm sm:text-base md:text-lg',
    ribbon: 'text-[11px] sm:text-xs',
  },
  lg: {
    title: 'text-3xl sm:text-5xl md:text-6xl',
    sub: 'text-base sm:text-lg md:text-xl',
    ribbon: 'text-xs sm:text-[13px]',
  },
};

function getIntroLogoEffectDef(id?: string): IntroLogoEffectDef {
  if (id) {
    const found = INTRO_LOGO_EFFECTS.find((item) => item.id === id);
    if (found) return found;
  }
  return INTRO_LOGO_EFFECTS[0];
}

function getSafeIntroMediaUrl(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/')) return clean;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return clean;
  } catch {
    return '';
  }
  return '';
}

export function CinematicIntro({
  settings,
  posters = [],
  onComplete,
  previewMode = false,
}: CinematicIntroProps) {
  const [exiting, setExiting] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const finishedRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const prefersReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const templateId: IntroTemplateId = settings.introTemplate || 'obsidian-iris';
  const sceneEffect = settings.introEffect || 'cinema-zoom';
  const isQuick = templateId === 'prism-pulse';
  const glowColor = /^#[0-9a-fA-F]{3,8}$/.test((settings.introGlowColor || '').trim())
    ? settings.introGlowColor!.trim()
    : '#ff1f4b';

  const durationMs = useMemo(() => {
    if (prefersReduced) return REDUCED_MOTION_MS;
    const requested = Number(settings.introDurationMs) || DEFAULT_INTRO_MS;
    return Math.max(1600, Math.min(12000, requested));
  }, [prefersReduced, settings.introDurationMs]);

  const exitDurationMs = prefersReduced ? 320 : isQuick ? 520 : 760;
  const durationMsRef = useRef(durationMs);
  durationMsRef.current = durationMs;
  const exitDurationMsRef = useRef(exitDurationMs);
  exitDurationMsRef.current = exitDurationMs;
  const previewModeRef = useRef(previewMode);
  previewModeRef.current = previewMode;

  const mode = settings.introMode === 'video' ? 'video' : 'poster';
  const videoSrc = useMemo(() => getSafeIntroMediaUrl(settings.introVideoUrl), [settings.introVideoUrl]);
  const showVideo = mode === 'video' && Boolean(videoSrc) && !videoFailed;
  const videoOpacity = Math.max(0.15, Math.min(1, Number(settings.introVideoOpacity ?? 0.85)));
  const bgOverlayOpacity = Math.max(0.2, Math.min(0.95, Number(settings.introBgOverlayOpacity ?? 0.72)));

  const backdropSrc = useMemo(() => {
    const explicit = getSafeIntroMediaUrl(settings.introBackdropUrl);
    if (explicit) return explicit;
    return posters.find((p) => getSafeIntroMediaUrl(p.url))?.url || '';
  }, [settings.introBackdropUrl, posters]);

  const logoSrc = useMemo(() => {
    const custom = getSafeIntroMediaUrl(settings.introLogoUrl);
    return custom || DEFAULT_INTRO_LOGO_URL;
  }, [settings.introLogoUrl]);

  const isTrimmedLogo = logoSrc.includes(PLAYER_LOGO_TRIM.urlToken);
  const showLogo = showLogoAllowed();

  function showLogoAllowed(): boolean {
    if (showVideo) {
      return Boolean(settings.introVideoOverlayLogo) && settings.introShowLogo !== false;
    }
    return settings.introShowLogo !== false;
  }

  const logoScale = Math.max(0.65, Math.min(1.45, Number(settings.introLogoScale) || 1));
  const logoOpacity = Math.max(0.25, Math.min(1, Number(settings.introLogoOpacity ?? 1)));
  const logoEffectDef = useMemo(
    () => getIntroLogoEffectDef(settings.introLogoEffect),
    [settings.introLogoEffect],
  );

  const titleEffectDef = useMemo(
    () => getIntroTextEffect(settings.introTitleEffect || 'gold-shimmer'),
    [settings.introTitleEffect],
  );
  const subtitleEffectDef = useMemo(
    () => getIntroTextEffect(settings.introTextEffect || 'word-cascade'),
    [settings.introTextEffect],
  );

  const textSize = TEXT_SIZE_MAP[settings.introTextSize || 'md'] || TEXT_SIZE_MAP.md;
  const showRibbon = Boolean(settings.introShowRibbon && (settings.introRibbonText || '').trim());
  const ribbonText = (settings.introRibbonText || '').trim();
  const showTitle = Boolean(settings.introShowTitle);
  const titleText = (settings.introTitleText || '').trim() || (showTitle ? settings.siteName : '');
  const subtitleText = (settings.introSubtitle || '').trim();
  const showSubtitle = Boolean(subtitleText);
  const showDivider = Boolean(settings.introShowDivider);
  const showFilmstrip = Boolean(settings.introShowFilmstrip);
  const showSkip = Boolean(settings.introShowSkipButton) && !previewMode;
  const hasOverlayText = showRibbon || (showTitle && Boolean(titleText)) || showSubtitle;

  const ensureScrollUnlocked = useCallback(() => {
    if (previewModeRef.current || typeof document === 'undefined') return;
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    document.body.style.touchAction = '';
    document.documentElement.style.touchAction = '';
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const markIntroSeen = useCallback(() => {
    if (previewModeRef.current) return;
    if (!settings.introOncePerSession) return;
    try {
      window.sessionStorage.setItem('mimi_intro_seen', '1');
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }, [settings.introOncePerSession]);

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    markIntroSeen();
    clearAllTimers();
    ensureScrollUnlocked();
    setExiting(true);
    const exitId = window.setTimeout(() => {
      ensureScrollUnlocked();
      onCompleteRef.current();
    }, exitDurationMsRef.current);
    timersRef.current.push(exitId);
  }, [clearAllTimers, ensureScrollUnlocked, markIntroSeen]);

  // Schedule auto-exit once on mount for live playback; in previewMode, stay alive until user replays or closes.
  useEffect(() => {
    finishedRef.current = false;
    setExiting(false);
    ensureScrollUnlocked();

    if (previewModeRef.current) {
      return () => clearAllTimers();
    }

    const totalMs = durationMsRef.current;
    const exitMs = exitDurationMsRef.current;
    const holdBeforeExit = Math.max(900, totalMs - exitMs);
    const autoExitId = window.setTimeout(() => finishIntro(), holdBeforeExit);
    const failsafeId = window.setTimeout(() => {
      if (!finishedRef.current) {
        finishedRef.current = true;
        markIntroSeen();
        ensureScrollUnlocked();
        onCompleteRef.current();
      }
    }, totalMs + 1800);

    timersRef.current.push(autoExitId, failsafeId);
    return () => {
      clearAllTimers();
      ensureScrollUnlocked();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ensure muted autoplay kicks in reliably on iOS/Android/Safari/TV browsers
  useEffect(() => {
    if (!showVideo || !videoRef.current) return;
    const v = videoRef.current;
    v.muted = settings.introVideoMuted !== false;
    const playPromise = v.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Fallback to muted retry if unmuted autoplay blocked
        v.muted = true;
        v.play().catch(() => {
          setVideoFailed(true);
        });
      });
    }
  }, [showVideo, videoSrc, settings.introVideoMuted]);

  const trimAspect = `${PLAYER_LOGO_TRIM.w} / ${PLAYER_LOGO_TRIM.h}`;
  const trimImgStyle: CSSProperties | undefined = isTrimmedLogo
    ? {
        position: 'absolute',
        maxWidth: 'none',
        width: `${((PLAYER_LOGO_TRIM.canvasW / PLAYER_LOGO_TRIM.w) * 100).toFixed(4)}%`,
        height: `${((PLAYER_LOGO_TRIM.canvasH / PLAYER_LOGO_TRIM.h) * 100).toFixed(4)}%`,
        left: `${(-(PLAYER_LOGO_TRIM.x / PLAYER_LOGO_TRIM.w) * 100).toFixed(4)}%`,
        top: `${(-(PLAYER_LOGO_TRIM.y / PLAYER_LOGO_TRIM.h) * 100).toFixed(4)}%`,
      }
    : undefined;

  const logoAnimStyle: CSSProperties = prefersReduced
    ? {opacity: logoOpacity}
    : {
        animationName: logoEffectDef.animName,
        animationDuration: `${logoEffectDef.durationSec}s`,
        animationTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
        animationIterationCount: logoEffectDef.animName.startsWith('fx-') ? 'infinite' : 1,
        animationFillMode: 'both',
        opacity: logoOpacity,
        filter: logoEffectDef.extraFilter || undefined,
        ['--fx-glow' as string]: logoEffectDef.glowColor || glowColor,
      };

  const titleClass = `intro-fx-${titleEffectDef.baseEffect}`;
  const subtitleClass = `intro-fx-${subtitleEffectDef.baseEffect}`;
  const titleStyle: CSSProperties = {
    ['--intro-glow' as string]: titleEffectDef.glowTint || glowColor,
  };
  const subtitleStyle: CSSProperties = {
    ['--intro-glow' as string]: subtitleEffectDef.glowTint || glowColor,
  };

  const subtitleWords = useMemo(
    () => subtitleText.split(/\s+/).filter(Boolean),
    [subtitleText],
  );

  return (
    <motion.div
      role="presentation"
      dir="rtl"
      initial={{opacity: 1}}
      animate={{
        opacity: exiting ? 0 : 1,
        scale: exiting && !prefersReduced ? 1.04 : 1,
      }}
      transition={{
        duration: exiting ? exitDurationMs / 1000 : 0.25,
        ease: [0.4, 0, 0.2, 1],
      }}
      onClick={() => {
        if (!previewMode && !exiting) finishIntro();
      }}
      style={{
        pointerEvents: exiting ? 'none' : 'auto',
        touchAction: exiting ? 'auto' : 'manipulation',
      }}
      className={`${
        previewMode ? 'absolute inset-0 rounded-2xl' : 'fixed inset-0 z-[120]'
      } bg-[#050406] overflow-hidden flex flex-col items-center justify-center select-none`}
    >
      {/* Layer 1: Optional Video OR Backdrop Poster */}
      {showVideo ? (
        <video
          key={videoSrc}
          ref={videoRef}
          src={videoSrc}
          autoPlay
          muted={settings.introVideoMuted !== false}
          playsInline
          preload="auto"
          loop={previewMode}
          onEnded={() => {
            if (!previewMode) finishIntro();
          }}
          onError={() => setVideoFailed(true)}
          style={{opacity: videoOpacity}}
          className={`absolute inset-0 w-full h-full ${
            settings.introVideoFit === 'contain' ? 'object-contain' : 'object-cover'
          }`}
        />
      ) : (
        backdropSrc && (
          <motion.img
            src={backdropSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            initial={
              prefersReduced
                ? {opacity: 0.45}
                : sceneEffect === 'focus-reveal'
                  ? {opacity: 0, scale: 1.14, filter: 'blur(18px)'}
                  : {opacity: 0.15, scale: 1.1}
            }
            animate={
              prefersReduced
                ? {opacity: 0.45}
                : sceneEffect === 'focus-reveal'
                  ? {opacity: 0.52, scale: 1.02, filter: 'blur(0px)'}
                  : {opacity: 0.52, scale: 1.0}
            }
            transition={{duration: Math.max(1.8, durationMs / 1000), ease: [0.22, 1, 0.36, 1]}}
            className="pointer-events-none absolute inset-0 w-full h-full object-cover"
          />
        )
      )}

      {/* Layer 2: Darkness / Contrast Overlay controlled from Admin */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: showVideo
            ? `rgba(5,4,6,${Math.min(0.85, bgOverlayOpacity * 0.55)})`
            : `radial-gradient(circle at 50% 45%, rgba(5,4,6,${Math.max(0.2, bgOverlayOpacity - 0.32)}) 0%, rgba(5,4,6,${Math.min(0.98, bgOverlayOpacity + 0.12)}) 78%)`,
        }}
      />

      {/* Layer 3: Real Scene / Template Atmosphere Effects */}
      {!prefersReduced && (
        <>
          {/* Crimson / Custom Color Ambient Glow */}
          <motion.div
            aria-hidden="true"
            initial={{opacity: 0, scale: 0.65}}
            animate={
              sceneEffect === 'crimson-burst'
                ? {opacity: [0, 0.78, 0.32], scale: [0.45, 1.35, 1.08]}
                : {opacity: [0, 0.58, 0.36], scale: [0.72, 1.08, 1.0]}
            }
            transition={{duration: Math.max(1.8, durationMs / 1000), ease: [0.16, 1, 0.3, 1]}}
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle 48vmax at 50% 50%, ${glowColor}44 0%, ${glowColor}16 40%, rgba(5,4,6,0) 74%)`,
            }}
          />

          {/* Template-specific visual signature */}
          {templateId === 'obsidian-iris' && (
            <motion.div
              aria-hidden="true"
              initial={{scale: 0.55, opacity: 0}}
              animate={{scale: [0.55, 1.15, 1.35], opacity: [0, 0.55, 0]}}
              transition={{duration: Math.max(1.6, (durationMs / 1000) * 0.85), ease: [0.16, 1, 0.3, 1]}}
              className="pointer-events-none absolute w-[min(56vw,440px)] h-[min(56vw,440px)] rounded-full border"
              style={{borderColor: `${glowColor}66`, boxShadow: `0 0 60px ${glowColor}35`}}
            />
          )}

          {(templateId === 'anamorphic-sweep' || sceneEffect === 'anamorphic-rise') && (
            <>
              <motion.div
                aria-hidden="true"
                initial={{scaleX: 0, opacity: 0}}
                animate={{scaleX: [0, 1, 1.35], opacity: [0, 0.9, 0]}}
                transition={{duration: 1.5, delay: 0.15, ease: [0.22, 1, 0.36, 1]}}
                className="pointer-events-none absolute w-[92%] h-[2px]"
                style={{
                  background: `linear-gradient(90deg, transparent, ${glowColor}, #fff, ${glowColor}, transparent)`,
                  boxShadow: `0 0 28px ${glowColor}`,
                }}
              />
              {sceneEffect === 'anamorphic-rise' && (
                <motion.div
                  aria-hidden="true"
                  initial={{y: 45, scaleX: 0.15, opacity: 0}}
                  animate={{y: -45, scaleX: [0.15, 1.1, 1.4], opacity: [0, 0.45, 0]}}
                  transition={{duration: 1.8, delay: 0.35, ease: [0.22, 1, 0.36, 1]}}
                  className="pointer-events-none absolute w-[78%] h-[1px]"
                  style={{
                    background: `linear-gradient(90deg, transparent, ${glowColor}cc, transparent)`,
                  }}
                />
              )}
            </>
          )}

          {templateId === 'spotlight-reveal' && (
            <motion.div
              aria-hidden="true"
              initial={{opacity: 0, rotate: -14}}
              animate={{opacity: [0, 0.72, 0.38], rotate: [-14, 6, 0]}}
              transition={{duration: 2.1, ease: [0.22, 1, 0.36, 1]}}
              className="pointer-events-none absolute inset-0"
              style={{
                background: `conic-gradient(from 180deg at 50% -8%, transparent 132deg, ${glowColor}40 180deg, transparent 228deg)`,
              }}
            />
          )}

          {templateId === 'horizon-minimal' && (
            <motion.div
              aria-hidden="true"
              initial={{scaleX: 0, opacity: 0}}
              animate={{scaleX: 1, opacity: 0.85}}
              transition={{duration: 1.1, delay: 0.25, ease: [0.16, 1, 0.3, 1]}}
              className="pointer-events-none absolute bottom-[18%] w-[64%] max-w-lg h-[2px]"
              style={{
                background: `linear-gradient(90deg, transparent, ${glowColor}, transparent)`,
                boxShadow: `0 0 18px ${glowColor}`,
              }}
            />
          )}

          {templateId === 'prism-pulse' && (
            <motion.div
              aria-hidden="true"
              initial={{scale: 0.4, rotate: 45, opacity: 0}}
              animate={{scale: [0.4, 1.05, 1.6], rotate: [45, 45, 135], opacity: [0, 0.65, 0]}}
              transition={{duration: 1.4, ease: [0.16, 1, 0.3, 1]}}
              className="pointer-events-none absolute w-48 h-48 sm:w-64 sm:h-64 border-2 rounded-xl"
              style={{borderColor: glowColor, boxShadow: `0 0 40px ${glowColor}66`}}
            />
          )}

          {/* Optional Exit Shutter Flash */}
          {exiting && (
            <motion.div
              aria-hidden="true"
              initial={{opacity: 0, scale: 0.45}}
              animate={{opacity: [0, 0.32, 0], scale: 2.3}}
              transition={{duration: exitDurationMs / 1000, ease: [0.16, 1, 0.3, 1]}}
              className="pointer-events-none absolute w-[55vmax] h-[55vmax] rounded-full"
              style={{
                background: `radial-gradient(circle, rgba(255,255,255,0.28) 0%, ${glowColor}30 40%, rgba(0,0,0,0) 72%)`,
              }}
            />
          )}
        </>
      )}

      {/* Optional 35mm Cinema Filmstrip Borders */}
      {showFilmstrip && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-5 sm:h-6 bg-black/90 border-b border-white/10 flex items-center justify-around px-2 overflow-hidden"
          >
            {Array.from({length: 18}).map((_, i) => (
              <span key={`t-${i}`} className="w-2.5 h-2.5 rounded-[2px] bg-white/15 shrink-0" />
            ))}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-5 sm:h-6 bg-black/90 border-t border-white/10 flex items-center justify-around px-2 overflow-hidden"
          >
            {Array.from({length: 18}).map((_, i) => (
              <span key={`b-${i}`} className="w-2.5 h-2.5 rounded-[2px] bg-white/15 shrink-0" />
            ))}
          </div>
        </>
      )}

      {/* Layer 4: Foreground Composition (Ribbon + Logo + Title + Divider + Words) */}
      <motion.div
        animate={
          exiting && !prefersReduced
            ? {opacity: 0, scale: 1.18, filter: 'blur(6px)'}
            : {opacity: 1, scale: 1, filter: 'blur(0px)'}
        }
        transition={{duration: exiting ? exitDurationMs / 1000 : 0.35, ease: [0.55, 0.05, 0.25, 1]}}
        className="pointer-events-none relative z-10 flex flex-col items-center justify-center text-center gap-3 sm:gap-4 px-5 sm:px-10 max-w-4xl w-full"
      >
        {/* Optional Ribbon / Eyebrow Tag */}
        {showRibbon && (
          <motion.div
            initial={{opacity: 0, y: -12}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.65, delay: 0.1, ease: [0.16, 1, 0.3, 1]}}
            className={`px-3.5 py-1 rounded-full border backdrop-blur-md font-bold tracking-[0.14em] uppercase ${textSize.ribbon}`}
            style={{
              borderColor: `${glowColor}66`,
              backgroundColor: `${glowColor}1a`,
              color: '#fff',
              boxShadow: `0 0 24px -6px ${glowColor}aa`,
            }}
          >
            {ribbonText}
          </motion.div>
        )}

        {/* Logo with Real Selected Intro Effect */}
        {showLogo && (
          <div
            className="relative flex items-center justify-center will-change-transform"
            style={{transform: `scale(${logoScale})`}}
          >
            <div style={logoAnimStyle} className="relative flex items-center justify-center">
              <div
                className="relative overflow-hidden bg-transparent border-0 shadow-none"
                style={{
                  width: previewMode
                    ? hasOverlayText
                      ? 'clamp(120px, 34%, 210px)'
                      : 'clamp(160px, 48%, 270px)'
                    : hasOverlayText
                      ? 'clamp(170px, 42vw, 360px)'
                      : 'clamp(220px, 56vw, 480px)',
                  maxWidth: '84vw',
                  aspectRatio: isTrimmedLogo ? trimAspect : '16 / 9',
                }}
              >
                <img
                  src={logoSrc}
                  alt={settings.siteName || 'ميمي MEMI.VIP'}
                  loading="eager"
                  decoding="sync"
                  fetchPriority="high"
                  referrerPolicy="no-referrer"
                  style={trimImgStyle}
                  className={
                    isTrimmedLogo
                      ? 'block select-none bg-transparent border-0 shadow-none'
                      : 'w-full h-full object-contain block select-none bg-transparent border-0 shadow-none'
                  }
                />
              </div>

              {/* Specular light sweep clipped to trimmed logo */}
              {!prefersReduced && !exiting && isTrimmedLogo && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden"
                  style={{
                    WebkitMaskImage: `url("${logoSrc}")`,
                    maskImage: `url("${logoSrc}")`,
                    WebkitMaskSize: `${((PLAYER_LOGO_TRIM.canvasW / PLAYER_LOGO_TRIM.w) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.canvasH / PLAYER_LOGO_TRIM.h) * 100).toFixed(2)}%`,
                    maskSize: `${((PLAYER_LOGO_TRIM.canvasW / PLAYER_LOGO_TRIM.w) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.canvasH / PLAYER_LOGO_TRIM.h) * 100).toFixed(2)}%`,
                    WebkitMaskRepeat: 'no-repeat',
                    maskRepeat: 'no-repeat',
                    WebkitMaskPosition: `${((PLAYER_LOGO_TRIM.x / (PLAYER_LOGO_TRIM.canvasW - PLAYER_LOGO_TRIM.w)) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.y / (PLAYER_LOGO_TRIM.canvasH - PLAYER_LOGO_TRIM.h)) * 100).toFixed(2)}%`,
                    maskPosition: `${((PLAYER_LOGO_TRIM.x / (PLAYER_LOGO_TRIM.canvasW - PLAYER_LOGO_TRIM.w)) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.y / (PLAYER_LOGO_TRIM.canvasH - PLAYER_LOGO_TRIM.h)) * 100).toFixed(2)}%`,
                  }}
                >
                  <motion.span
                    initial={{x: '-130%', opacity: 0}}
                    animate={{x: '220%', opacity: [0, 0.72, 0]}}
                    transition={{
                      delay: isQuick ? 0.35 : 0.65,
                      duration: 0.95,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="absolute inset-y-0 left-0 w-[34%]"
                    style={{
                      background:
                        'linear-gradient(108deg, transparent 0%, rgba(255,255,255,0.85) 50%, transparent 100%)',
                      transform: 'skewX(-18deg)',
                    }}
                  />
                </span>
              )}
            </div>
          </div>
        )}

        {/* Custom Intro Title with Real Professional Text Effect */}
        {showTitle && titleText && (
          <h1
            dir="auto"
            style={titleStyle}
            className={`${titleClass} font-display font-extrabold tracking-tight text-white drop-shadow-[0_6px_26px_rgba(0,0,0,0.85)] ${textSize.title}`}
          >
            {titleText}
          </h1>
        )}

        {/* Optional Animated Glowing Divider */}
        {showDivider && (
          <motion.div
            initial={{scaleX: 0, opacity: 0}}
            animate={{scaleX: 1, opacity: 1}}
            transition={{duration: 0.85, delay: 0.3, ease: [0.16, 1, 0.3, 1]}}
            className="w-36 sm:w-52 h-[2px] rounded-full"
            style={{
              background: `linear-gradient(90deg, transparent, ${glowColor}, #fff, ${glowColor}, transparent)`,
              boxShadow: `0 0 18px ${glowColor}`,
            }}
          />
        )}

        {/* Custom Subtitle / Words with Real Professional Text Effect */}
        {showSubtitle && (
          subtitleEffectDef.baseEffect === 'word-cascade' ? (
            <div
              dir="auto"
              className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 font-medium text-zinc-100/95 max-w-2xl leading-relaxed ${textSize.sub}`}
            >
              {subtitleWords.map((word, idx) => (
                <span
                  key={`${word}-${idx}`}
                  style={{
                    ...subtitleStyle,
                    animationDelay: `${0.25 + idx * 0.09}s`,
                    opacity: 0,
                  }}
                  className="intro-fx-word-cascade inline-block"
                >
                  {word}
                </span>
              ))}
            </div>
          ) : (
            <p
              dir="auto"
              style={subtitleStyle}
              className={`${subtitleClass} font-semibold text-zinc-100/95 max-w-2xl leading-relaxed drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)] ${textSize.sub}`}
            >
              {subtitleText}
            </p>
          )
        )}
      </motion.div>

      {/* Optional Skip Intro Button */}
      {showSkip && !exiting && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finishIntro();
          }}
          className="absolute bottom-6 left-6 z-20 inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-black/60 hover:bg-black/80 border border-white/20 text-xs font-bold text-white backdrop-blur-md transition-colors cursor-pointer"
        >
          <span>تخطي</span>
          <SkipForward className="w-3.5 h-3.5 rotate-180" />
        </button>
      )}
    </motion.div>
  );
}
