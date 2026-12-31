import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {motion} from 'motion/react';
import {DEFAULT_INTRO_LOGO_URL, PLAYER_LOGO_TRIM} from '../lib/branding.ts';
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
    subtitle: 'شعار ميمي فقط على خلفية سوداء فاخرة مع كشف تلقائي للمنصة',
    accentHint: 'افتراضي',
  },
  {
    id: 'anamorphic-sweep',
    name: 'عدسة أنامورفيك',
    subtitle: 'انبثاق سينمائي للشعار مع شعاع ضوئي أبيض ناعم',
    accentHint: 'مسرحي',
  },
  {
    id: 'spotlight-reveal',
    name: 'تركيز عميق',
    subtitle: 'ظهور هادئ متدرج مع خروج زوم-ثرو نحو الواجهة',
    accentHint: 'ملكي',
  },
  {
    id: 'horizon-minimal',
    name: 'حضور نقي',
    subtitle: 'ثبات فخم للشعار الأبيض الشفاف بدون أي إضافات',
    accentHint: 'بسيط',
  },
  {
    id: 'prism-pulse',
    name: 'دفع كاميرا سريع',
    subtitle: 'حركة دخول وخروج سريعة لفتح الموقع فوراً',
    accentHint: 'ديناميكي',
  },
];

interface CinematicIntroProps {
  settings: SiteSettings;
  posters?: IntroPosterItem[];
  onComplete: () => void;
  previewMode?: boolean;
}

const REDUCED_MOTION_MS = 650;
const DEFAULT_INTRO_MS = 2700;

/**
 * Pure Logo-Only Cinematic Intro (MEMI.VIP):
 * - Displays ONLY the attached transparent white MEMI.VIP logo on a deep obsidian cinema canvas.
 * - Zero borders, zero boxes, zero posters, zero text, zero spinner, zero skip button.
 * - Distinctive 3-stage choreography:
 *     1) Dramatic 3D scale-in + crisp silhouette-masked specular light sweep
 *     2) Subtle suspended hold poise with delicate ambient crimson backdrop breathing
 *     3) Signature zoom-through shutter exit that automatically reveals the site cinematically
 */
export function CinematicIntro({
  settings,
  onComplete,
  previewMode = false,
}: CinematicIntroProps) {
  const [exiting, setExiting] = useState(false);
  const finishedRef = useRef(false);
  const startedRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Always prefer the official attached transparent white MEMI.VIP logo for pure frame-free intro
  const logoSrc = useMemo(() => {
    const custom = (settings.introLogoUrl || '').trim();
    if (
      custom &&
      custom.includes(PLAYER_LOGO_TRIM.urlToken)
    ) {
      return custom;
    }
    return DEFAULT_INTRO_LOGO_URL;
  }, [settings.introLogoUrl]);

  const prefersReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const isQuick = settings.introTemplate === 'prism-pulse';
  const durationMs = useMemo(() => {
    if (prefersReduced) return REDUCED_MOTION_MS;
    const requested = Number(settings.introDurationMs) || DEFAULT_INTRO_MS;
    return Math.max(2100, Math.min(5200, requested));
  }, [prefersReduced, settings.introDurationMs]);

  const exitDurationMs = prefersReduced ? 320 : isQuick ? 560 : 820;
  const durationMsRef = useRef(durationMs);
  durationMsRef.current = durationMs;
  const exitDurationMsRef = useRef(exitDurationMs);
  exitDurationMsRef.current = exitDurationMs;
  const previewModeRef = useRef(previewMode);
  previewModeRef.current = previewMode;

  const logoScale = Math.max(0.75, Math.min(1.35, Number(settings.introLogoScale) || 1));
  const logoOpacity = Math.max(0.65, Math.min(1, Number(settings.introLogoOpacity ?? 1)));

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
    try {
      window.sessionStorage.setItem('mimi_intro_seen', '1');
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }, []);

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

  // Run strictly ONCE on mount so live Firestore/settings updates can NEVER repeat or restart the intro.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    ensureScrollUnlocked();

    if (previewModeRef.current) {
      return () => clearAllTimers();
    }

    const totalMs = durationMsRef.current;
    const exitMs = exitDurationMsRef.current;
    const holdBeforeExit = Math.max(1350, totalMs - exitMs);
    const autoExitId = window.setTimeout(() => finishIntro(), holdBeforeExit);
    const failsafeId = window.setTimeout(() => {
      if (!finishedRef.current) {
        finishedRef.current = true;
        markIntroSeen();
        ensureScrollUnlocked();
        onCompleteRef.current();
      }
    }, Math.min(7500, totalMs + 1200));

    timersRef.current.push(autoExitId, failsafeId);
    return () => {
      clearAllTimers();
      ensureScrollUnlocked();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isTrimmedLogo = logoSrc.includes(PLAYER_LOGO_TRIM.urlToken);
  const trimAspect = `${PLAYER_LOGO_TRIM.w} / ${PLAYER_LOGO_TRIM.h}`;
  const trimImgStyle = isTrimmedLogo
    ? {
        position: 'absolute' as const,
        maxWidth: 'none',
        width: `${((PLAYER_LOGO_TRIM.canvasW / PLAYER_LOGO_TRIM.w) * 100).toFixed(4)}%`,
        height: `${((PLAYER_LOGO_TRIM.canvasH / PLAYER_LOGO_TRIM.h) * 100).toFixed(4)}%`,
        left: `${(-(PLAYER_LOGO_TRIM.x / PLAYER_LOGO_TRIM.w) * 100).toFixed(4)}%`,
        top: `${(-(PLAYER_LOGO_TRIM.y / PLAYER_LOGO_TRIM.h) * 100).toFixed(4)}%`,
      }
    : undefined;

  return (
    <motion.div
      role="presentation"
      dir="ltr"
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
      } bg-[#050406] overflow-hidden flex items-center justify-center select-none`}
    >
      {/* Subtle deep cinema ambient vignette (no distracting posters or boxes) */}
      <motion.div
        aria-hidden="true"
        initial={{opacity: 0, scale: 0.72}}
        animate={{
          opacity: exiting ? 0 : [0, 0.52, 0.36],
          scale: exiting ? 1.45 : [0.72, 1.05, 1.0],
        }}
        transition={{
          duration: exiting ? exitDurationMs / 1000 : Math.max(1.8, (durationMs - exitDurationMs) / 1000),
          ease: [0.22, 1, 0.36, 1],
        }}
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle 48vmax at 50% 50%, rgba(229,25,59,0.20) 0%, rgba(120,10,32,0.08) 40%, rgba(5,4,6,0) 72%)',
        }}
      />

      {/* Cinematic Shutter / Aperture Exit Flash */}
      {!prefersReduced && exiting && (
        <motion.div
          aria-hidden="true"
          initial={{opacity: 0, scale: 0.45}}
          animate={{opacity: [0, 0.32, 0], scale: 2.3}}
          transition={{duration: exitDurationMs / 1000, ease: [0.16, 1, 0.3, 1]}}
          className="pointer-events-none absolute w-[55vmax] h-[55vmax] rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(255,255,255,0.28) 0%, rgba(255,36,66,0.18) 38%, rgba(0,0,0,0) 72%)',
          }}
        />
      )}

      {/* Horizontal anamorphic light razor (subtle filmic cue) */}
      {!prefersReduced && (
        <motion.div
          aria-hidden="true"
          initial={{scaleX: 0, opacity: 0}}
          animate={
            exiting
              ? {scaleX: 1.9, opacity: 0}
              : {scaleX: [0, 1, 1.08], opacity: [0, 0.55, 0]}
          }
          transition={{
            duration: exiting ? exitDurationMs / 1000 : 1.45,
            delay: exiting ? 0 : 0.2,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="pointer-events-none absolute w-[min(78vw,680px)] h-[1px] bg-gradient-to-r from-transparent via-white/75 to-transparent"
        />
      )}

      {/* Pure Transparent MEMI.VIP Logo ONLY — crisp, frameless, zero border */}
      <motion.div
        style={{perspective: 1200, transformStyle: 'preserve-3d'}}
        initial={
          prefersReduced
            ? {opacity: 0, scale: logoScale}
            : {
                opacity: 0,
                scale: 0.68 * logoScale,
                y: 22,
                rotateX: 14,
              }
        }
        animate={
          prefersReduced
            ? {opacity: exiting ? 0 : logoOpacity, scale: logoScale}
            : exiting
              ? {
                  // Signature cinema push-through into the opened platform
                  opacity: 0,
                  scale: 1.88 * logoScale,
                  y: -4,
                  rotateX: -4,
                  filter: 'blur(6px)',
                }
              : {
                  opacity: [0, logoOpacity, logoOpacity],
                  scale: [0.68 * logoScale, 1.035 * logoScale, 1.0 * logoScale],
                  y: [22, -4, 0],
                  rotateX: [14, -2, 0],
                  filter: 'blur(0px)',
                }
        }
        transition={
          prefersReduced
            ? {duration: 0.3, ease: 'easeOut'}
            : exiting
              ? {
                  duration: exitDurationMs / 1000,
                  ease: [0.55, 0.05, 0.25, 1],
                }
              : {
                  duration: isQuick ? 0.85 : 1.15,
                  times: [0, 0.65, 1],
                  ease: [0.16, 1, 0.3, 1],
                }
        }
        className="pointer-events-none relative z-10 flex items-center justify-center w-full px-6 sm:px-10 will-change-transform"
      >
        <motion.div
          animate={
            prefersReduced || exiting
              ? {scale: 1, rotateY: 0}
              : {
                  scale: [1, 1.035, 1.015],
                  rotateY: [0, -3, 3, 0],
                }
          }
          transition={
            prefersReduced || exiting
              ? {duration: 0.25}
              : {
                  delay: isQuick ? 0.7 : 0.95,
                  duration: Math.max(1.2, (durationMs - exitDurationMs) / 1000 - 0.55),
                  ease: [0.42, 0, 0.24, 1],
                }
          }
          className="relative flex items-center justify-center"
        >
          <div
            className="relative overflow-hidden bg-transparent border-0 shadow-none"
            style={{
              width: previewMode
                ? 'clamp(170px, 52%, 290px)'
                : 'clamp(220px, 58vw, 490px)',
              maxWidth: '84vw',
              aspectRatio: isTrimmedLogo ? trimAspect : '16 / 9',
            }}
          >
            <img
              src={logoSrc}
              alt="ميمي MEMI.VIP"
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

          {/* Crisp specular sheen swept cleanly across logo bounds */}
          {!prefersReduced && !exiting && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
              style={{
                WebkitMaskImage: `url("${logoSrc}")`,
                maskImage: `url("${logoSrc}")`,
                WebkitMaskSize: isTrimmedLogo ? `${((PLAYER_LOGO_TRIM.canvasW / PLAYER_LOGO_TRIM.w) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.canvasH / PLAYER_LOGO_TRIM.h) * 100).toFixed(2)}%` : 'contain',
                maskSize: isTrimmedLogo ? `${((PLAYER_LOGO_TRIM.canvasW / PLAYER_LOGO_TRIM.w) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.canvasH / PLAYER_LOGO_TRIM.h) * 100).toFixed(2)}%` : 'contain',
                WebkitMaskRepeat: 'no-repeat',
                maskRepeat: 'no-repeat',
                WebkitMaskPosition: isTrimmedLogo
                  ? `${((PLAYER_LOGO_TRIM.x / (PLAYER_LOGO_TRIM.canvasW - PLAYER_LOGO_TRIM.w)) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.y / (PLAYER_LOGO_TRIM.canvasH - PLAYER_LOGO_TRIM.h)) * 100).toFixed(2)}%`
                  : 'center',
                maskPosition: isTrimmedLogo
                  ? `${((PLAYER_LOGO_TRIM.x / (PLAYER_LOGO_TRIM.canvasW - PLAYER_LOGO_TRIM.w)) * 100).toFixed(2)}% ${((PLAYER_LOGO_TRIM.y / (PLAYER_LOGO_TRIM.canvasH - PLAYER_LOGO_TRIM.h)) * 100).toFixed(2)}%`
                  : 'center',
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
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
