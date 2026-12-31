import {useEffect, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {ChevronLeft, ChevronRight, RefreshCw} from 'lucide-react';

interface NativeGestureLayerProps {
  disabled?: boolean;
  canGoBack: boolean;
  backLabel?: string;
  canRefresh: boolean;
  exitToastVisible?: boolean;
  onBack: () => void;
  onRefresh: () => Promise<void> | void;
}

const EDGE_ZONE_PX = 34;
const BACK_THRESHOLD_PX = 76;
const BACK_MAX_DRAG_PX = 132;
const REFRESH_THRESHOLD_PX = 74;
const REFRESH_MAX_DRAG_PX = 112;

function shouldIgnoreEdgeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, iframe, video, [role="slider"], [role="dialog"], [data-no-gesture], [data-player-container="true"], [contenteditable="true"], .overflow-x-auto',
    ),
  );
}

function shouldIgnoreRefreshTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, iframe, video, table, [role="slider"], [role="dialog"], [data-no-gesture], [data-player-container="true"], [contenteditable="true"], .overflow-x-auto',
    ),
  );
}

function getDocumentScrollTop(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;
  return Math.max(
    window.scrollY || 0,
    window.pageYOffset || 0,
    document.documentElement?.scrollTop || 0,
    document.body?.scrollTop || 0,
  );
}

function hasScrolledAncestor(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || typeof window === 'undefined') return false;
  let el: Element | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollTop > 1) return true;
    const style = window.getComputedStyle(el);
    if (
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 2 &&
      el.scrollTop > 0
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function triggerHaptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported or blocked haptics
  }
}

/**
 * Cross-Browser / Cross-OS Native Gesture Layer (iOS Safari, Android Chrome, Samsung Internet, Firefox, Edge):
 *  - Symmetric Dual-Edge Predictive Back (never hijacks carousels, sliders, iframes, or pinch zoom)
 *  - Safe Pull-to-Refresh (strictly when document & ancestors are at scrollTop === 0)
 *  - Zero touch-freeze traps: resets on blur, visibilitychange, pagehide, multi-touch, and touchcancel
 */
export function NativeGestureLayer({
  disabled = false,
  canGoBack,
  backLabel = 'رجوع',
  canRefresh,
  exitToastVisible = false,
  onBack,
  onRefresh,
}: NativeGestureLayerProps) {
  const [backEdge, setBackEdge] = useState<'right' | 'left' | null>(null);
  const [backProgress, setBackProgress] = useState(0); // 0..1
  const [backTouchY, setBackTouchY] = useState(0);
  const [backCommitted, setBackCommitted] = useState(false);

  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const refs = useRef({
    disabled,
    canGoBack,
    canRefresh,
    onBack,
    onRefresh,
    refreshing,
  });
  refs.current = {disabled, canGoBack, canRefresh, onBack, onRefresh, refreshing};

  useEffect(() => {
    if (disabled) {
      setBackEdge(null);
      setBackProgress(0);
      setBackCommitted(false);
      setPullDistance(0);
      return;
    }

    let mode: 'idle' | 'back-right' | 'back-left' | 'pull-refresh' | 'locked-scroll' = 'idle';
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let hapticFired = false;
    let activeEdge: 'right' | 'left' | null = null;
    let lastBackDist = 0;
    let lastPullDist = 0;

    const resetVisuals = () => {
      setBackEdge(null);
      setBackProgress(0);
      setBackCommitted(false);
      if (!refs.current.refreshing) setPullDistance(0);
      mode = 'idle';
      activeEdge = null;
      hapticFired = false;
      lastBackDist = 0;
      lastPullDist = 0;
    };

    const onTouchStart = (e: TouchEvent) => {
      // Multi-touch (pinch-to-zoom) must NEVER be intercepted
      if (refs.current.disabled || e.touches.length !== 1) {
        if (mode !== 'idle') resetVisuals();
        return;
      }

      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      startTime = Date.now();
      hapticFired = false;
      lastBackDist = 0;
      lastPullDist = 0;
      mode = 'idle';
      activeEdge = null;

      const vw = window.innerWidth || document.documentElement?.clientWidth || 0;
      const nearRightEdge = vw > 0 && startX >= vw - EDGE_ZONE_PX;
      const nearLeftEdge = startX <= EDGE_ZONE_PX;

      if (refs.current.canGoBack && (nearRightEdge || nearLeftEdge)) {
        if (shouldIgnoreEdgeTarget(e.target)) return;
        mode = nearRightEdge ? 'back-right' : 'back-left';
        activeEdge = nearRightEdge ? 'right' : 'left';
        setBackTouchY(Math.max(88, Math.min((window.innerHeight || 700) - 96, startY)));
        return;
      }

      if (shouldIgnoreRefreshTarget(e.target)) return;

      if (
        refs.current.canRefresh &&
        !refs.current.refreshing &&
        getDocumentScrollTop() <= 0 &&
        !hasScrolledAncestor(e.target)
      ) {
        mode = 'pull-refresh';
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (mode !== 'idle') resetVisuals();
        return;
      }
      if (mode === 'idle' || mode === 'locked-scroll') return;

      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (mode === 'back-right' || mode === 'back-left') {
        const inward = mode === 'back-right' ? -dx : dx;
        if (Math.abs(dy) > Math.abs(dx) * 1.1 && Math.abs(dy) > 8 && inward < 18) {
          resetVisuals();
          mode = 'locked-scroll';
          return;
        }
        if (inward > 18 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          if (e.cancelable) e.preventDefault();
          const clamped = Math.max(0, Math.min(BACK_MAX_DRAG_PX, inward));
          lastBackDist = clamped;
          const progress = Math.min(1, clamped / BACK_THRESHOLD_PX);
          setBackEdge(activeEdge);
          setBackProgress(progress);
          const ready = clamped >= BACK_THRESHOLD_PX;
          setBackCommitted(ready);
          if (ready && !hapticFired) {
            hapticFired = true;
            triggerHaptic(12);
          } else if (!ready && hapticFired && clamped < BACK_THRESHOLD_PX - 12) {
            hapticFired = false;
          }
        }
        return;
      }

      if (mode === 'pull-refresh') {
        if (getDocumentScrollTop() > 1 || dy < -4) {
          resetVisuals();
          mode = 'locked-scroll';
          return;
        }
        if (Math.abs(dx) > Math.abs(dy) * 1.05 && Math.abs(dx) > 8) {
          resetVisuals();
          mode = 'locked-scroll';
          return;
        }
        if (dy > 26 && Math.abs(dy) > Math.abs(dx) * 1.45) {
          if (e.cancelable) e.preventDefault();
          const resisted = Math.min(REFRESH_MAX_DRAG_PX, (dy - 26) * 0.54);
          lastPullDist = resisted;
          setPullDistance(resisted);
          if (resisted >= REFRESH_THRESHOLD_PX && !hapticFired) {
            hapticFired = true;
            triggerHaptic(10);
          } else if (resisted < REFRESH_THRESHOLD_PX - 10 && hapticFired) {
            hapticFired = false;
          }
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      if (mode === 'idle' || mode === 'locked-scroll') {
        mode = 'idle';
        return;
      }

      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = lastBackDist / elapsed;

      if (mode === 'back-right' || mode === 'back-left') {
        const shouldCommit =
          lastBackDist >= BACK_THRESHOLD_PX || (lastBackDist >= 42 && velocity >= 0.42);
        resetVisuals();
        if (shouldCommit) {
          triggerHaptic(8);
          refs.current.onBack();
        }
        return;
      }

      if (mode === 'pull-refresh') {
        const shouldRefresh = lastPullDist >= REFRESH_THRESHOLD_PX;
        mode = 'idle';
        lastPullDist = 0;
        if (shouldRefresh && !refs.current.refreshing) {
          setRefreshing(true);
          setPullDistance(62);
          Promise.resolve(refs.current.onRefresh()).finally(() => {
            window.setTimeout(() => {
              setRefreshing(false);
              setPullDistance(0);
            }, 420);
          });
        } else {
          setPullDistance(0);
        }
      }
    };

    const onVisibilityOrBlur = () => resetVisuals();

    window.addEventListener('touchstart', onTouchStart, {passive: true});
    window.addEventListener('touchmove', onTouchMove, {passive: false});
    window.addEventListener('touchend', onTouchEnd, {passive: true});
    window.addEventListener('touchcancel', resetVisuals, {passive: true});
    window.addEventListener('blur', onVisibilityOrBlur);
    window.addEventListener('pagehide', onVisibilityOrBlur);
    document.addEventListener('visibilitychange', onVisibilityOrBlur);

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', resetVisuals);
      window.removeEventListener('blur', onVisibilityOrBlur);
      window.removeEventListener('pagehide', onVisibilityOrBlur);
      document.removeEventListener('visibilitychange', onVisibilityOrBlur);
    };
  }, [disabled]);

  const pullProgress = Math.min(1, pullDistance / REFRESH_THRESHOLD_PX);

  return (
    <>
      {/* Subtle Edge Dim Vignette during Predictive Back Swipe */}
      <AnimatePresence>
        {backEdge && backProgress > 0.12 && (
          <motion.div
            key="edge-back-scrim"
            aria-hidden="true"
            initial={{opacity: 0}}
            animate={{opacity: Math.min(0.45, backProgress * 0.4)}}
            exit={{opacity: 0}}
            transition={{duration: 0.12}}
            className="pointer-events-none fixed inset-0 z-[190] bg-black"
          />
        )}
      </AnimatePresence>

      {/* Dual-Edge Predictive Back Pill Indicator (iOS & Android 14/15 style) */}
      <AnimatePresence>
        {backEdge && backProgress > 0.06 && (
          <motion.div
            key="edge-back-indicator"
            aria-hidden="true"
            initial={{opacity: 0, scale: 0.72}}
            animate={{
              opacity: Math.min(1, backProgress * 1.2),
              scale: backCommitted ? 1.04 : 0.82 + backProgress * 0.18,
              x:
                backEdge === 'right'
                  ? -(10 + backProgress * 26)
                  : 10 + backProgress * 26,
            }}
            exit={{opacity: 0, scale: 0.65}}
            transition={{type: 'spring', stiffness: 520, damping: 34}}
            style={{top: `${backTouchY}px`}}
            className={`pointer-events-none fixed z-[200] -translate-y-1/2 h-11 rounded-full flex items-center gap-1.5 backdrop-blur-2xl saturate-150 border shadow-[0_12px_32px_rgba(0,0,0,0.72)] transition-colors ${
              backCommitted ? 'px-3.5' : 'w-11 justify-center'
            } ${backEdge === 'right' ? 'right-0 flex-row' : 'left-0 flex-row-reverse'} ${
              backCommitted
                ? 'bg-[#ff1f4b]/94 border-white/35 text-white shadow-[0_12px_32px_rgba(255,31,75,0.5)]'
                : 'bg-[#160a10]/90 border-white/[0.18] text-zinc-100'
            }`}
          >
            {backEdge === 'right' ? (
              <ChevronRight className="w-5 h-5 shrink-0" strokeWidth={2.6} />
            ) : (
              <ChevronLeft className="w-5 h-5 shrink-0" strokeWidth={2.6} />
            )}
            {backCommitted && (
              <span className="text-[11.5px] font-extrabold whitespace-nowrap">
                {backLabel}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Native Pull-to-Refresh Circular Indicator */}
      <AnimatePresence>
        {(pullDistance > 8 || refreshing) && (
          <motion.div
            key="pull-refresh-indicator"
            aria-hidden="true"
            initial={{opacity: 0, y: -24, scale: 0.7}}
            animate={{
              opacity: refreshing ? 1 : Math.min(1, pullProgress * 1.1),
              y: Math.max(0, pullDistance - 16),
              scale: refreshing ? 1 : 0.78 + pullProgress * 0.22,
            }}
            exit={{opacity: 0, y: -24, scale: 0.7}}
            transition={{type: 'spring', stiffness: 420, damping: 32}}
            className="pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[185] w-11 h-11 rounded-full bg-[#160a10]/92 backdrop-blur-2xl saturate-150 border border-[#ff1f4b]/30 shadow-[0_14px_34px_rgba(0,0,0,0.68)] flex items-center justify-center"
          >
            <RefreshCw
              className={`w-5 h-5 transition-colors ${
                refreshing || pullProgress >= 1 ? 'text-[#ff4d6d]' : 'text-zinc-200'
              } ${refreshing ? 'animate-spin' : ''}`}
              style={
                refreshing
                  ? undefined
                  : {transform: `rotate(${Math.round(pullProgress * 240)}deg)`}
              }
              strokeWidth={2.3}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Double-Back-to-Exit Native Confirmation Toast (Android & iOS PWA) */}
      <AnimatePresence>
        {exitToastVisible && (
          <motion.div
            key="exit-confirm-toast"
            role="status"
            aria-live="polite"
            initial={{opacity: 0, y: 18, scale: 0.92}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 14, scale: 0.92}}
            transition={{type: 'spring', stiffness: 440, damping: 32}}
            className="pointer-events-none fixed bottom-[calc(5.8rem+env(safe-area-inset-bottom))] md:bottom-8 left-1/2 -translate-x-1/2 z-[210] px-5 py-2.5 rounded-full bg-[#12070c]/95 backdrop-blur-2xl border border-[#ff1f4b]/42 text-white text-xs sm:text-sm font-bold whitespace-nowrap shadow-[0_18px_42px_rgba(0,0,0,0.88),0_0_24px_-8px_rgba(255,31,75,0.55)]"
          >
            اضغط أو اسحب مرة أخرى للخروج
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
