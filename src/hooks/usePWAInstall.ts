import {useCallback, useEffect, useState} from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

export interface PWAInstallState {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isIPadOS: boolean;
  isSafariDesktop: boolean;
  isFirefox: boolean;
  isSamsung: boolean;
  isOnline: boolean;
  install: () => Promise<boolean>;
}

function detectPlatformFlags() {
  if (typeof window === 'undefined') {
    return {
      isStandalone: false,
      isIOS: false,
      isIPadOS: false,
      isSafariDesktop: false,
      isFirefox: false,
      isSamsung: false,
    };
  }
  const ua = window.navigator.userAgent.toLowerCase();
  const nav = window.navigator as Navigator & {standalone?: boolean; maxTouchPoints?: number};
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    nav.standalone === true;

  const isIPadOS =
    /ipad/.test(ua) || (navigator.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1);
  const isIOS = /iphone|ipod/.test(ua) || isIPadOS;
  const isSafari = /safari/.test(ua) && !/chrome|chromium|crios|fxios|edg|opr|samsungbrowser/.test(ua);
  const isSafariDesktop = isSafari && !isIOS && /macintosh/.test(ua);
  const isFirefox = /firefox|fxios/.test(ua);
  const isSamsung = /samsungbrowser/.test(ua);

  return {
    isStandalone,
    isIOS,
    isIPadOS,
    isSafariDesktop,
    isFirefox,
    isSamsung,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function usePWAInstall(): PWAInstallState {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [flags, setFlags] = useState(detectPlatformFlags);
  const [isInstalled, setIsInstalled] = useState(flags.isStandalone);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    const nextFlags = detectPlatformFlags();
    setFlags(nextFlags);
    setIsInstalled(nextFlags.isStandalone);

    const displayMqs = [
      window.matchMedia('(display-mode: standalone)'),
      window.matchMedia('(display-mode: fullscreen)'),
      window.matchMedia('(display-mode: minimal-ui)'),
    ];
    const handleDisplayChange = () => {
      const updated = detectPlatformFlags();
      setFlags(updated);
      setIsInstalled(updated.isStandalone);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    displayMqs.forEach((mq) => mq.addEventListener?.('change', handleDisplayChange));
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      displayMqs.forEach((mq) => mq.removeEventListener?.('change', handleDisplayChange));
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const {outcome} = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS: flags.isIOS,
    isIPadOS: flags.isIPadOS,
    isSafariDesktop: flags.isSafariDesktop,
    isFirefox: flags.isFirefox,
    isSamsung: flags.isSamsung,
    isOnline,
    install,
  };
}
