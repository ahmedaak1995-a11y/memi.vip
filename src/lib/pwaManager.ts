export interface PwaUpdateCallbacks {
  onNeedRefresh?: (applyUpdate: () => void) => void;
  onOfflineReady?: () => void;
}

const UPDATE_CHECK_INTERVAL_MS = 20 * 60 * 1000;

export async function initPwaRuntime(callbacks: PwaUpdateCallbacks = {}): Promise<() => void> {
  if (typeof window === 'undefined') return () => {};

  if (import.meta.env.DEV) {
    // Keep dev preview clean so stale production Workbox caches cannot hijack Vite modules.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          for (const reg of regs) void reg.unregister();
        })
        .catch(() => {});
    }
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => {
          for (const key of keys) {
            if (key.includes('workbox') || key.includes('precache') || key.includes('mimi-') || key.includes('eilin-')) {
              void caches.delete(key);
            }
          }
        })
        .catch(() => {});
    }
    return () => {};
  }

  let cleanupInterval: number | null = null;
  let onVisible: (() => void) | null = null;
  let onOnline: (() => void) | null = null;

  try {
    const {registerSW} = await import('virtual:pwa-register');
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        callbacks.onNeedRefresh?.(() => {
          void updateSW(true);
        });
      },
      onOfflineReady() {
        callbacks.onOfflineReady?.();
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const triggerCheck = () => {
          if (typeof navigator !== 'undefined' && !navigator.onLine) return;
          void registration.update().catch(() => {});
        };
        cleanupInterval = window.setInterval(triggerCheck, UPDATE_CHECK_INTERVAL_MS);
        onVisible = () => {
          if (document.visibilityState === 'visible') triggerCheck();
        };
        onOnline = triggerCheck;
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', onOnline);
      },
    });
  } catch {
    // Browser may restrict Service Worker in private/sandboxed contexts
  }

  return () => {
    if (cleanupInterval) window.clearInterval(cleanupInterval);
    if (onVisible) document.removeEventListener('visibilitychange', onVisible);
    if (onOnline) window.removeEventListener('online', onOnline);
  };
}
