import {useCallback, useEffect, useRef, useState} from 'react';

interface HistorySentinelState {
  __mimiSentinel: true;
  __mimiGuard?: boolean;
  __mimiLayer?: number;
}

function isSentinelState(state: unknown): state is HistorySentinelState {
  return Boolean(state && typeof state === 'object' && (state as HistorySentinelState).__mimiSentinel === true);
}

interface UseNativeHistoryBackOptions {
  disabled?: boolean;
  /** True when there is any dismissible overlay, fullscreen player, or non-home view to go back from */
  canGoBack: boolean;
  /** Called when Android hardware/gesture Back or iOS Safari edge-swipe back should pop one layer */
  onBack: () => boolean | void;
  /** Duration in ms to accept a second back press to confirm app exit at home root */
  exitConfirmWindowMs?: number;
}

/**
 * Native Android & iOS Hardware/Gesture Back + Double-Back-to-Exit Coordinator.
 *
 * Strategy:
 * - Maintains a clean sentinel entry in `window.history` without mutating the visible URL.
 * - Whenever `canGoBack` is true (any modal, sheet, drawer, fullscreen player, or inner view),
 *   a sentinel entry sits on top of the root guard entry so browser/system Back always pops
 *   one in-app layer via `popstate` instead of abruptly leaving the platform or closing the PWA.
 * - When at the Home root (`canGoBack === false`), the root guard intercepts the first Back press
 *   and displays a subtle "اضغط مرة أخرى للخروج" confirmation toast; a second Back press within
 *   `exitConfirmWindowMs` lets the OS/browser exit naturally.
 */
export function useNativeHistoryBack({
  disabled = false,
  canGoBack,
  onBack,
  exitConfirmWindowMs = 2200,
}: UseNativeHistoryBackOptions) {
  const [exitToastVisible, setExitToastVisible] = useState(false);

  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const canGoBackRef = useRef(canGoBack);
  canGoBackRef.current = canGoBack;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const exitArmedUntilRef = useRef(0);
  const exitTimerRef = useRef<number | null>(null);
  const sentinelActiveRef = useRef(false);
  const guardArmedRef = useRef(false);
  const ignoreNextPopRef = useRef(false);

  const clearExitToast = useCallback(() => {
    exitArmedUntilRef.current = 0;
    if (exitTimerRef.current) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    setExitToastVisible(false);
  }, []);

  const showExitToast = useCallback(() => {
    exitArmedUntilRef.current = Date.now() + exitConfirmWindowMs;
    setExitToastVisible(true);
    try {
      navigator.vibrate?.(10);
    } catch {
      // Ignore unsupported haptics
    }
    if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    exitTimerRef.current = window.setTimeout(() => {
      exitArmedUntilRef.current = 0;
      setExitToastVisible(false);
      exitTimerRef.current = null;
    }, exitConfirmWindowMs);
  }, [exitConfirmWindowMs]);

  // Arm root guard + active layer sentinel whenever app state changes
  useEffect(() => {
    if (disabled || typeof window === 'undefined') return;

    try {
      // Never touch /mimi admin URLs or external route states
      const curState = window.history.state;
      if (!guardArmedRef.current) {
        if (!isSentinelState(curState)) {
          const url = window.location.pathname + window.location.search + window.location.hash;
          window.history.replaceState(
            {...(curState && typeof curState === 'object' ? curState : {}), __mimiSentinel: true, __mimiGuard: true} satisfies HistorySentinelState,
            '',
            url,
          );
          window.history.pushState({__mimiSentinel: true, __mimiLayer: 0} satisfies HistorySentinelState, '', url);
        }
        guardArmedRef.current = true;
      }

      if (canGoBack && !sentinelActiveRef.current) {
        const url = window.location.pathname + window.location.search + window.location.hash;
        window.history.pushState({__mimiSentinel: true, __mimiLayer: 1} satisfies HistorySentinelState, '', url);
        sentinelActiveRef.current = true;
        clearExitToast();
      } else if (!canGoBack && sentinelActiveRef.current) {
        // User returned to Home via an in-app button (e.g., X or Home tab)
        // Rewind the layer sentinel cleanly without triggering onBack
        sentinelActiveRef.current = false;
        const st = window.history.state;
        if (isSentinelState(st) && st.__mimiLayer === 1) {
          ignoreNextPopRef.current = true;
          window.history.back();
        }
      }
    } catch {
      // Ignore sandboxed history restrictions
    }
  }, [disabled, canGoBack, clearExitToast]);

  // Listen to native popstate (Android gesture/hardware back & iOS Safari edge-swipe back)
  useEffect(() => {
    if (disabled || typeof window === 'undefined') return;

    const onPopState = (e: PopStateEvent) => {
      if (disabledRef.current) return;

      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }

      // 1. If there is an active overlay, fullscreen player, or inner view, consume Back immediately
      if (canGoBackRef.current) {
        sentinelActiveRef.current = false;
        clearExitToast();
        onBackRef.current();

        // Keep a sentinel buffered as long as there might still be another layer
        window.setTimeout(() => {
          if (disabledRef.current) return;
          if (canGoBackRef.current && !sentinelActiveRef.current) {
            try {
              const url = window.location.pathname + window.location.search + window.location.hash;
              window.history.pushState({__mimiSentinel: true, __mimiLayer: 1} satisfies HistorySentinelState, '', url);
              sentinelActiveRef.current = true;
            } catch {
              // ignore
            }
          } else if (!canGoBackRef.current) {
            // Ensure root guard stays buffered above the base entry
            try {
              const st = window.history.state;
              if (isSentinelState(st) && st.__mimiGuard) {
                const url = window.location.pathname + window.location.search + window.location.hash;
                window.history.pushState({__mimiSentinel: true, __mimiLayer: 0} satisfies HistorySentinelState, '', url);
              }
            } catch {
              // ignore
            }
          }
        }, 0);
        return;
      }

      // 2. At Home root: double-back-to-exit guard
      const state = e.state;
      const now = Date.now();
      if (isSentinelState(state) && state.__mimiGuard) {
        if (exitArmedUntilRef.current > now) {
          // Confirmed exit! Allow OS/browser to exit cleanly.
          clearExitToast();
          window.history.back();
          return;
        }
        // First back press at Home -> re-buffer guard and show confirmation toast
        showExitToast();
        try {
          const url = window.location.pathname + window.location.search + window.location.hash;
          window.history.pushState({__mimiSentinel: true, __mimiLayer: 0} satisfies HistorySentinelState, '', url);
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [disabled, clearExitToast, showExitToast]);

  return {
    exitToastVisible,
    clearExitToast,
  };
}
