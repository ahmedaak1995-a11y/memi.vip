/**
 * Silent client-side ad-blocking & redirect-shield helpers for CinemaPlayer.
 * Runs invisibly with zero UI banners, blocking ad/tracker requests inside HLS.js
 * and guarding embedded streams against popups or external redirects.
 */

const CLIENT_AD_PATTERNS: RegExp[] = [
  /googlesyndication\.com/i,
  /doubleclick\.net/i,
  /googleadservices\.com/i,
  /imasdk\.googleapis\.com/i,
  /dai\.google\.com/i,
  /popads\.net/i,
  /popcash\.net/i,
  /exoclick\.com/i,
  /exosrv\.com/i,
  /propellerads\.com/i,
  /adsterra\.com/i,
  /highperformanceformat\.com/i,
  /profitabledisplaynetwork\.com/i,
  /ad-maven\.com/i,
  /monetag\.com/i,
  /clickadu\.com/i,
  /hilltopads\.net/i,
  /trafficjunky\./i,
  /juicyads\.com/i,
  /mgid\.com/i,
  /taboola\.com/i,
  /outbrain\.com/i,
  /fwmrm\.net/i,
  /innovid\.com/i,
  /springserve\.com/i,
  /spotxchange\.com/i,
  /tsyndicate\.com/i,
  /realsrv\.com/i,
  /\/(preroll|midroll|postroll|vast|vpaid|popunder|interstitial|adserver)\b/i,
];

export function isClientAdUrl(rawUrl: string): boolean {
  const url = (rawUrl || '').trim();
  if (!url) return false;
  if (url.startsWith('/api/')) return false;
  return CLIENT_AD_PATTERNS.some((rx) => rx.test(url));
}

export function installSilentPlaybackShield(): () => void {
  if (typeof window === 'undefined') return () => {};
  const originalOpen = window.open;
  const blockedOpen = (() => null) as typeof window.open;
  try {
    window.open = blockedOpen;
  } catch {
    // Ignore read-only window.open environments
  }

  // Block hidden click-hijack anchor redirects targeting ad domains
  const onClickCapture = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement | null;
    const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    if (isClientAdUrl(anchor.href)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };
  document.addEventListener('click', onClickCapture, true);

  return () => {
    document.removeEventListener('click', onClickCapture, true);
    try {
      if (window.open === blockedOpen) {
        window.open = originalOpen;
      }
    } catch {
      // Ignore cleanup issues
    }
  };
}
