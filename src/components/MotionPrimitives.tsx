import {useCallback, useRef, type MouseEvent, type ReactNode} from 'react';
import {
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import {
  Clapperboard,
  Compass,
  Film,
  Flame,
  Languages,
  Layers,
  Play,
  Star,
  Tv,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type {SourceSectionMeta} from '../types.ts';

/**
 * Exact primary-source taxonomy (mirrors 3iskk.xyz / 3isko.com menu 1:1).
 * Used for instant zero-latency menu rendering and enriched live by /api/sections.
 */
export const SOURCE_SERIES_SECTIONS: SourceSectionMeta[] = [
  {id: 'ti_all_series', title: 'جميع المسلسلات التركية', shortLabel: 'الكل', subtitle: 'أحدث المسلسلات التركية المترجمة بجودة عالية', group: 'series', isAll: true},
  {id: 'ti_dubbed_series', title: 'مسلسلات مدبلجة', shortLabel: 'مدبلجة', subtitle: 'أبرز المسلسلات التركية المدبلجة للعربية', group: 'series'},
  {id: 'ti_drama_series', title: 'دراما تركية', shortLabel: 'دراما', subtitle: 'أقوى الأعمال الدرامية الاجتماعية والتاريخية', group: 'series'},
  {id: 'ti_comedy_series', title: 'مسلسلات كوميدية', shortLabel: 'كوميديا', subtitle: 'مختارات الكوميديا التركية الخفيفة', group: 'series'},
  {id: 'ti_action_series', title: 'أكشن وحركة', shortLabel: 'أكشن', subtitle: 'أحدث مسلسلات الأكشن والإثارة والمغامرة', group: 'series'},
  {id: 'ti_family_series', title: 'مسلسلات عائلية', shortLabel: 'عائلية', subtitle: 'حكايات دافئة مناسبة لجميع أفراد العائلة', group: 'series'},
  {id: 'ti_adventure_series', title: 'مغامرة وتشويق', shortLabel: 'مغامرة', subtitle: 'أعمال المغامرة والإثارة المشوقة', group: 'series'},
];

export const SOURCE_MOVIE_SECTIONS: SourceSectionMeta[] = [
  {id: 'ti_all_movies', title: 'أفلام تركية', shortLabel: 'الكل', subtitle: 'أحدث الأفلام التركية المترجمة والمدبلجة بجودة HD', group: 'movies', isAll: true},
];

export const SECTION_ICON_MAP: Record<string, LucideIcon> = {
  ti_all_series: Layers,
  ti_dubbed_series: Languages,
  ti_drama_series: Flame,
  ti_comedy_series: Star,
  ti_action_series: Zap,
  ti_family_series: Tv,
  ti_adventure_series: Compass,
  ti_all_movies: Clapperboard,
  ti_all_episodes: Play,
  // Legacy aliases kept for backwards-compatible deep links
  sl_all_series: Layers,
  sl_turkish_series: Flame,
  sl_dubbed_series: Languages,
  sl_all_movies: Clapperboard,
  sl_all_episodes: Play,
};

export function getSectionIcon(sectionId: string): LucideIcon {
  return SECTION_ICON_MAP[sectionId] || Film;
}

/**
 * Razor-thin spring-smoothed champagne progress hairline along the top edge.
 * Strictly GPU-composited (scaleX only).
 */
export function ScrollProgressRail() {
  const {scrollYProgress} = useScroll();
  const smoothScale = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <motion.div
      aria-hidden="true"
      style={{scaleX: smoothScale, transformOrigin: '100% 50%'}}
      className="fixed top-0 inset-x-0 h-[2px] z-[60] pointer-events-none bg-gradient-to-l from-[#ff4d6d] via-[#ff1f4b] to-[#9f1239] shadow-[0_0_12px_rgba(255,31,75,0.65)] will-change-transform"
    />
  );
}

/**
 * GPU-composited scroll-triggered reveal with spring easing and once: true.
 * Guarantees crisp settling and respects reduced motion via root <MotionConfig>.
 */
interface CinematicRevealProps {
  children: ReactNode;
  className?: string;
  immediate?: boolean;
  delay?: number;
  offsetY?: number;
}

export function CinematicReveal({
  children,
  className = '',
  immediate = false,
  delay = 0,
  offsetY = 22,
}: CinematicRevealProps) {
  if (immediate) {
    return (
      <motion.section
        initial={{opacity: 0, y: 12}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.45, delay, ease: [0.16, 1, 0.3, 1]}}
        className={className}
      >
        {children}
      </motion.section>
    );
  }

  return (
    <motion.section
      initial={{opacity: 0, y: offsetY}}
      whileInView={{opacity: 1, y: 0}}
      viewport={{once: true, amount: 0.08, margin: '0px 0px -40px 0px'}}
      transition={{duration: 0.55, delay, ease: [0.16, 1, 0.3, 1]}}
      className={`will-change-transform ${className}`}
    >
      {children}
    </motion.section>
  );
}

/**
 * Scroll-linked depth parallax stage (smoothly transforms backdrop imagery only).
 */
interface ParallaxStageProps {
  children: ReactNode;
  className?: string;
  distance?: number;
}

export function ParallaxStage({children, className = '', distance = 48}: ParallaxStageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const {scrollYProgress} = useScroll({
    target: ref,
    offset: ['start start', 'end start'],
  });
  const smooth = useSpring(scrollYProgress, {stiffness: 110, damping: 28, mass: 0.5});
  const y = useTransform(smooth, [0, 1], [0, distance]);
  const scale = useTransform(smooth, [0, 1], [1, 1.07]);

  return (
    <div ref={ref} className={`relative overflow-hidden ${className}`}>
      <motion.div style={{y, scale}} className="absolute inset-0 will-change-transform">
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Tactile spring-animated Lucide icon wrapper (lucide-animated style micro-interactions).
 */
export type MotionIconPreset = 'lift' | 'pop' | 'tilt' | 'nudge' | 'spin' | 'float';

interface MotionIconProps {
  icon: LucideIcon;
  className?: string;
  preset?: MotionIconPreset;
  strokeWidth?: number;
}

const ICON_HOVER_VARIANTS = {
  lift: {y: -2, scale: 1.12},
  pop: {scale: 1.2},
  tilt: {rotate: -12, scale: 1.1},
  nudge: {x: -3, scale: 1.06},
  spin: {rotate: 90, scale: 1.08},
  float: {y: -2.5, rotate: 4, scale: 1.1},
} as const;

export function MotionIcon({
  icon: Icon,
  className = 'w-4 h-4',
  preset = 'pop',
  strokeWidth = 2,
}: MotionIconProps) {
  return (
    <motion.span
      className="inline-flex items-center justify-center shrink-0"
      whileHover={ICON_HOVER_VARIANTS[preset]}
      whileTap={{scale: 0.9}}
      transition={{type: 'spring', stiffness: 460, damping: 24}}
    >
      <Icon className={className} strokeWidth={strokeWidth} />
    </motion.span>
  );
}

/**
 * ReactBits-inspired cursor-tracking radial spotlight surface.
 * Uses CSS custom properties directly on DOM ref so zero React re-renders occur.
 * Automatically inert on touch & TV devices via CSS media query.
 */
interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'article';
}

export function SpotlightCard({
  children,
  className = '',
  as = 'div',
}: SpotlightCardProps) {
  const ref = useRef<HTMLDivElement>(null);

  const handleMove = useCallback((e: MouseEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, []);

  if (as === 'article') {
    return (
      <article
        ref={ref}
        onMouseMove={handleMove}
        className={`mimi-spotlight ${className}`}
      >
        {children}
      </article>
    );
  }

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      className={`mimi-spotlight ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * MagicUI-inspired delicate animated champagne-gold border beam.
 * Pure compositor CSS animation, respects prefers-reduced-motion.
 */
export function BorderBeam({className = ''}: {className?: string}) {
  return <span aria-hidden="true" className={`mimi-border-beam ${className}`} />;
}

/**
 * Subtle staggered entrance container & item (MotionSites editorial choreography).
 */
export function StaggerGrid({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      whileInView="show"
      viewport={{once: true, amount: 0.08}}
      variants={{
        hidden: {},
        show: {transition: {staggerChildren: 0.045}},
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: {opacity: 0, y: 14},
        show: {
          opacity: 1,
          y: 0,
          transition: {duration: 0.42, ease: [0.16, 1, 0.3, 1]},
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Magnetic spring pull wrapper for high-priority desktop CTAs (subtle 4px pull).
 */
export function MagneticAction({
  children,
  className = '',
  strength = 0.14,
}: {
  children: ReactNode;
  className?: string;
  strength?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, {stiffness: 320, damping: 24, mass: 0.35});
  const y = useSpring(rawY, {stiffness: 320, damping: 24, mass: 0.35});

  const handleMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const el = ref.current;
      if (!el || (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)) {
        return;
      }
      const rect = el.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * strength;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * strength;
      rawX.set(Math.max(-6, Math.min(6, dx)));
      rawY.set(Math.max(-4, Math.min(4, dy)));
    },
    [rawX, rawY, strength],
  );

  const handleLeave = useCallback(() => {
    rawX.set(0);
    rawY.set(0);
  }, [rawX, rawY]);

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{x, y}}
      className={`inline-flex ${className}`}
    >
      {children}
    </motion.div>
  );
}

