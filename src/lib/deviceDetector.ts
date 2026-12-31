export type DeviceKind = 'mobile' | 'tablet' | 'tv' | 'desktop';
export type OsKind =
  | 'android-tv'
  | 'google-tv'
  | 'android'
  | 'ios'
  | 'ipados'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'unknown';
export type BrowserKind =
  | 'chrome'
  | 'safari'
  | 'firefox'
  | 'edge'
  | 'opera'
  | 'samsung'
  | 'brave'
  | 'webview'
  | 'unknown';

export type TabletMode = 'none' | 'portrait' | 'landscape';

export interface DeviceProfile {
  kind: DeviceKind;
  os: OsKind;
  browser: BrowserKind;
  width: number;
  height: number;
  isTouch: boolean;
  isLandscape: boolean;
  isSmartTv: boolean;
  isStandalone: boolean;
  tabletMode: TabletMode;
  devicePixelRatio: number;
}

function safeMatchMedia(query: string): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false;
  } catch {
    return false;
  }
}

export function detectDeviceProfile(): DeviceProfile {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      kind: 'desktop',
      os: 'unknown',
      browser: 'unknown',
      width: 1280,
      height: 720,
      isTouch: false,
      isLandscape: true,
      isSmartTv: false,
      isStandalone: false,
      tabletMode: 'none',
      devicePixelRatio: 1,
    };
  }

  const ua = (navigator.userAgent || '').toLowerCase();
  const vv = window.visualViewport;
  const docWidth = document.documentElement?.clientWidth || 1280;
  const docHeight = document.documentElement?.clientHeight || 720;
  // Use visualViewport width when available and sane so Android Chrome / iOS Safari
  // zoom, split-screen, and dynamic toolbar transitions never clip horizontal layout.
  const rawWidth = vv && vv.width > 100 && Math.abs(vv.scale - 1) < 0.05 ? vv.width : window.innerWidth || docWidth;
  const rawHeight = vv && vv.height > 100 && Math.abs(vv.scale - 1) < 0.05 ? vv.height : window.innerHeight || docHeight;
  const width = Math.max(240, Math.round(rawWidth));
  const height = Math.max(240, Math.round(rawHeight));
  const dpr = Math.max(1, window.devicePixelRatio || 1);

  const isTouch =
    'ontouchstart' in window ||
    (navigator.maxTouchPoints || 0) > 0 ||
    safeMatchMedia('(pointer: coarse)') ||
    safeMatchMedia('(any-pointer: coarse)');
  const isLandscape = width >= height;
  const isStandalone =
    safeMatchMedia('(display-mode: standalone)') ||
    safeMatchMedia('(display-mode: fullscreen)') ||
    Boolean((navigator as Navigator & {standalone?: boolean}).standalone);

  const isIpadOs =
    /ipad/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  const isGoogleTv = /google\s?tv|crkey|chromecast|sabrina|boreal/i.test(ua);
  const isAndroidTv =
    isGoogleTv ||
    /android\s?tv|aft[a-z0-9]|bravia|smarttv|smart-tv|tizen|web0s|webos|netcast|viera|roku|hbbtv|shield|mibox|mi box|x96|tx6|h96|mimitv|eilintv|hisense|vidaa/i.test(
      ua,
    );

  let os: OsKind = 'unknown';
  if (isGoogleTv) os = 'google-tv';
  else if (isAndroidTv) os = 'android-tv';
  else if (/android/i.test(ua)) os = 'android';
  else if (isIpadOs) os = 'ipados';
  else if (/iphone|ipod/i.test(ua)) os = 'ios';
  else if (/win/i.test(ua)) os = 'windows';
  else if (/mac/i.test(ua)) os = 'macos';
  else if (/linux/i.test(ua)) os = 'linux';

  const navWithBrave = navigator as Navigator & {brave?: {isBrave?: () => Promise<boolean>}};
  let browser: BrowserKind = 'unknown';
  if (/; wv\)|webview|mimiandroid|eilinandroid/i.test(ua)) browser = 'webview';
  else if (/samsungbrowser/i.test(ua)) browser = 'samsung';
  else if (/edg\/|edga\/|edgios\//i.test(ua)) browser = 'edge';
  else if (/opr\/|opera|opt\//i.test(ua)) browser = 'opera';
  else if (/firefox|fxios/i.test(ua)) browser = 'firefox';
  else if (Boolean(navWithBrave.brave)) browser = 'brave';
  else if (/chrome|crios|chromium/i.test(ua)) browser = 'chrome';
  else if (/safari/i.test(ua)) browser = 'safari';

  const isTabletUa =
    isIpadOs ||
    /tablet|playbook|silk|kindle|sm-t|gt-p|lenovo.*tab|huawei.*media|matepad|redmi.*pad|mi\s?pad/i.test(ua) ||
    (/android/i.test(ua) && !/mobile/i.test(ua));

  let kind: DeviceKind = 'desktop';
  if (isAndroidTv || (width >= 1600 && !isTouch && height >= 820 && !isTabletUa)) {
    kind = 'tv';
  } else if (width < 768) {
    kind = 'mobile';
  } else if (isTabletUa || (width < 1280 && (isTouch || !isLandscape)) || (width >= 768 && width < 1024)) {
    kind = 'tablet';
  } else {
    kind = 'desktop';
  }

  const tabletMode: TabletMode = kind === 'tablet' ? (isLandscape ? 'landscape' : 'portrait') : 'none';

  return {
    kind,
    os,
    browser,
    width,
    height,
    isTouch,
    isLandscape,
    isSmartTv: isAndroidTv,
    isStandalone,
    tabletMode,
    devicePixelRatio: dpr,
  };
}

export function applyDeviceAttributes(profile: DeviceProfile): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-device', profile.kind);
  root.setAttribute('data-os', profile.os);
  root.setAttribute('data-browser', profile.browser);
  root.setAttribute('data-orientation', profile.isLandscape ? 'landscape' : 'portrait');
  root.setAttribute('data-tv', profile.isSmartTv ? 'true' : 'false');
  root.setAttribute('data-touch', profile.isTouch ? 'true' : 'false');
  root.setAttribute('data-tablet-mode', profile.tabletMode);
  root.setAttribute('data-standalone', profile.isStandalone ? 'true' : 'false');
  root.style.setProperty('--app-vw', `${profile.width}px`);
  root.style.setProperty('--app-vh', `${profile.height}px`);
}

export function shouldShowAppDownloadLink(profile: DeviceProfile): boolean {
  if (typeof navigator !== 'undefined') {
    const ua = (navigator.userAgent || '').toLowerCase();
    // Strictly hide inside native Android WebView app (web only)
    if (/mimiandroid|eilinandroid/.test(ua)) return false;
    // Strictly hide on Safari browser (iPhone Safari, iPad Safari, macOS Safari)
    const isSafariUa =
      /safari/.test(ua) &&
      !/chrome|chromium|crios|fxios|edg\/|edga\/|edgios\/|opr\/|opera|samsungbrowser|brave/.test(ua);
    if (isSafariUa || profile.browser === 'safari') return false;
  } else if (profile.browser === 'safari') {
    return false;
  }

  // Hide on iOS / iPadOS devices (Android APK is for Android & Desktop web only)
  if (profile.os === 'ios' || profile.os === 'ipados') return false;

  const isAndroidDevice =
    profile.os === 'android' ||
    profile.os === 'android-tv' ||
    profile.os === 'google-tv' ||
    profile.isSmartTv;

  const isDesktopDevice =
    profile.kind === 'desktop' ||
    profile.os === 'windows' ||
    profile.os === 'macos' ||
    profile.os === 'linux';

  return isAndroidDevice || isDesktopDevice;
}

export function formatVisitorCount(count: number): string {
  const safe = Math.max(617000, Math.floor(Number(count) || 617000));
  if (safe >= 1_000_000) {
    const val = (safe / 1_000_000).toFixed(2).replace(/\.?0+$/, '');
    return `${val}M`;
  }
  if (safe >= 1000) {
    const val = (safe / 1000).toFixed(safe % 1000 === 0 ? 0 : 1).replace(/\.0$/, '');
    return `${val}K`;
  }
  return String(safe);
}
