/**
 * Robust ad-blocking, tracker stripping, and popup/redirect prevention module
 * shared across primary (3iskk.xyz / 3ashiq.com) and additional external scrapers
 * and unified stream resolution routes.
 */

const AD_DOMAIN_PATTERNS: RegExp[] = [
  /googlesyndication\.com/i,
  /doubleclick\.net/i,
  /googleadservices\.com/i,
  /adservice\.google\./i,
  /pagead2\./i,
  /popads\.net/i,
  /popcash\.net/i,
  /popmyads\.com/i,
  /exoclick\.com/i,
  /exosrv\.com/i,
  /propellerads\.com/i,
  /propellerclick\.com/i,
  /adsterra\.com/i,
  /highperformanceformat\.com/i,
  /profitabledisplaynetwork\.com/i,
  /effectivecpmcontent\.com/i,
  /ad-maven\.com/i,
  /admaven\./i,
  /trafficjunky\./i,
  /trafficstars\./i,
  /juicyads\.com/i,
  /mgid\.com/i,
  /taboola\.com/i,
  /outbrain\.com/i,
  /onclickads\./i,
  /onclickalgo\./i,
  /onclicksuper\./i,
  /onclkds\.com/i,
  /pushground\.com/i,
  /onesignal\.com/i,
  /richpush\.co/i,
  /hilltopads\./i,
  /clickadu\./i,
  /monetag\./i,
  /galaksion\./i,
  /bidvertiser\./i,
  /revenuehits\./i,
  /adcash\.com/i,
  /yllix\.com/i,
  /a-ads\.com/i,
  /coinzilla\./i,
  /adspyglass\./i,
  /realsrv\.com/i,
  /tsyndicate\.com/i,
  /syndication\.realsrv\.com/i,
  /go\.oclasrv\.com/i,
  /acscdn\.com/i,
  /histats\.com/i,
  /statcounter\.com/i,
  /yandex\.ru\/metrika/i,
  /mc\.yandex\.ru/i,
  /short\.st/i,
  /adf\.ly/i,
  /ouo\.io/i,
  /linkvertise\./i,
  /shrinkme\./i,
  /cuty\.io/i,
  /bit\.ly/i,
  /tinyurl\.com/i,
];

const AD_PATH_PATTERNS: RegExp[] = [
  /\/(popunder|popup|pop-up|interstitial|preroll|pre-roll|vast|vpaid|adblock|adsense|adserver|banner|clicktrack|tracker)\b/i,
  /[?&](utm_source=pop|popunder=|ad_id=|zoneid=|bannerid=|clickid=)/i,
  /\.(gif|png|jpg|jpeg|webp|svg|ico)(\?.*)?$/i,
  /about:blank/i,
  /javascript:/i,
];

export const SAFE_IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-presentation';

export function isAdOrTrackerUrl(rawUrl: string): boolean {
  const url = (rawUrl || '').trim();
  if (!url) return true;
  if (!/^https?:\/\//i.test(url)) return true;

  for (const rx of AD_DOMAIN_PATTERNS) {
    if (rx.test(url)) return true;
  }

  for (const rx of AD_PATH_PATTERNS) {
    if (rx.test(url)) return true;
  }

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    // Block pure-ad subdomains
    if (/^(ads?|adserver|pop|pops|track|tracker|click|clk|go|redir|promo)\./i.test(host)) {
      return true;
    }
    // Block raw IP redirectors for iframe embeds
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      return true;
    }
  } catch {
    return true;
  }

  return false;
}

export function sanitizeEmbedUrl(rawUrl: string): string | null {
  const clean = (rawUrl || '').trim();
  if (!clean) return null;
  const normalized = clean.startsWith('//') ? `https:${clean}` : clean;
  if (isAdOrTrackerUrl(normalized)) return null;
  try {
    const u = new URL(normalized);
    // Strip tracking query parameters commonly injected by ad wrappers
    for (const p of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'fbclid',
      'gclid',
      'ref',
      'zoneid',
      'clickid',
      'pop',
    ]) {
      u.searchParams.delete(p);
    }
    return u.toString();
  } catch {
    return null;
  }
}

export function stripAdMarkupFromHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, (block) => {
      // Keep inline JSON/player config scripts that mention m3u8/mp4/sources/file/packer/sp-data
      if (/(m3u8|mp4|jwplayer|hls|sources\s*:|file\s*:|videojs|plyr|embed|sp-data|eval\(function\(p,a,c,k,e)/i.test(block)) {
        if (/(popunder|popads|adsterra|exoclick|propeller|onclickads|atOptions|invoke\.js|floating-ad|float-ad)/i.test(block)) {
          return '';
        }
        return block;
      }
      return '';
    })
    .replace(/<ins\b[^>]*adsbygoogle[^>]*>[\s\S]*?<\/ins>/gi, '')
    .replace(
      /<div\b[^>]*class=["'][^"']*(ad-slot|adsbox|banner-ad|pop-ad|overlay-ad|floating-ad|float-ad|sticky-ad|corner-ad|advertisement|ad-widget)[^"']*["'][^>]*>[\s\S]*?<\/div>/gi,
      '',
    );
}

/**
 * Removes all external upstream source names/domains from user-facing titles, stories, and descriptions.
 */
export function sanitizeBrandText(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/حصري[اً]?\s+على\s+(?:موقع\s+)?(?:قصة\s*عشق(?:\s*الاصلي|\s*الأصلي)?|شوف\s*لايف|3ashiq(?:\.com)?|3iskk?(?:\.xyz)?|shooflive(?:\.(?:watch|vip))?|qeseh(?:\.net)?)/gi, 'حصرياً على ميمي')
    .replace(/على\s+(?:موقع\s+)?(?:قصة\s*عشق(?:\s*الاصلي|\s*الأصلي)?|شوف\s*لايف|3ashiq(?:\.com)?|3iskk?(?:\.xyz)?|shooflive(?:\.(?:watch|vip))?|qeseh(?:\.net)?)/gi, 'على منصة ميمي')
    .replace(/(?:موقع|منصة)\s+(?:قصة\s*عشق(?:\s*الاصلي|\s*الأصلي)?|شوف\s*لايف)/gi, 'منصة ميمي')
    .replace(/\b(?:3ashiq\.com|3ashiq|3iskk\.xyz|3iskk|3isk|ukrcdn\.club|miravd\.com|mwdy\.cc|shooflive\.watch|shooflive\.vip|shooflive|shooof\.online|qeseh\.net|qeseh)\b/gi, 'ميمي')
    .replace(/قصة\s*عشق(?:\s*الاصلي|\s*الأصلي)?|شوف\s*لايف|مستورد(?:\s+من)?/gi, 'ميمي')
    .replace(/ميمي\s+ميمي/g, 'ميمي')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function hasAntiSandboxTrap(html: string): boolean {
  if (!html) return false;
  return /disable\s+sandbox|sandbox\s+to\s+play|sandboxed\s+iframe/i.test(html);
}

export interface StreamLike {
  name: string;
  label?: string;
  url?: string;
  embedUrl?: string;
  mode: string;
}

/**
 * Removes ad/tracker streams and sorts native ad-free streams (HLS -> MP4) ahead of sandboxed iframes.
 */
export function filterAndPrioritizeStreams<T extends StreamLike>(streams: T[]): T[] {
  const seen = new Set<string>();
  const clean: T[] = [];

  for (const s of streams) {
    const targetUrl = (s.embedUrl || s.url || '').trim();
    if (!targetUrl) continue;
    // Allow internal proxy URLs (relative /api/...) unconditionally
    const isInternalProxy = targetUrl.startsWith('/api/');
    if (!isInternalProxy && isAdOrTrackerUrl(targetUrl)) continue;
    const dedupeKey = `${s.mode}:${targetUrl.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    clean.push(s);
  }

  const priority = (mode: string) => (mode === 'hls' ? 0 : mode === 'mp4' ? 1 : 2);
  return clean.sort((a, b) => priority(a.mode) - priority(b.mode));
}

const HLS_AD_TAG_PATTERNS: RegExp[] = [
  /^#EXT-X-CUE-OUT/i,
  /^#EXT-X-CUE-OUT-CONT/i,
  /^#EXT-X-CUE-SPAN/i,
  /^#EXT-X-SCTE35/i,
  /^#EXT-X-OATCLS-SCTE35/i,
  /^#EXT-X-ASSET:/i,
  /^#EXT-X-DATERANGE:.*(?:SCTE35|AD|BREAK|PROMO|SPLICE)/i,
];

const HLS_AD_SEGMENT_URI_PATTERNS: RegExp[] = [
  /\/(ads?|preroll|midroll|postroll|advert|commercial|sponsor|vast|vpaid|ima|promo|bumper)\b/i,
  /[_-](ad|ads|preroll|midroll|postroll|promo|bumper)[_.-]/i,
  /dai\.google\.com/i,
  /imasdk\.googleapis\.com/i,
  /fwmrm\.net/i,
  /innovid\.com/i,
  /springserve\.com/i,
  /spotxchange\.com/i,
];

/**
 * Automatically and silently strips ad-break segments (CUE-OUT..CUE-IN, SCTE-35,
 * DATERANGE ad markers, and ad-delivery segment URIs) from M3U8 playlists so
 * playback skips ads transparently inside the native player.
 */
export function stripAdsFromHlsPlaylist(manifest: string): {
  cleaned: string;
  removedLines: number;
} {
  if (!manifest || !manifest.includes('#EXTM3U')) {
    return {cleaned: manifest, removedLines: 0};
  }

  const lines = manifest.split(/\r?\n/);
  const output: string[] = [];
  let inAdBreak = false;
  let removedLines = 0;
  let pendingExtInf: string | null = null;
  let pendingDiscontinuity = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (/^#EXT-X-CUE-IN/i.test(trimmed)) {
      inAdBreak = false;
      pendingExtInf = null;
      removedLines += 1;
      continue;
    }

    if (HLS_AD_TAG_PATTERNS.some((rx) => rx.test(trimmed))) {
      if (/^#EXT-X-CUE-OUT/i.test(trimmed)) {
        inAdBreak = true;
      }
      pendingExtInf = null;
      removedLines += 1;
      continue;
    }

    if (inAdBreak) {
      removedLines += 1;
      continue;
    }

    if (/^#EXT-X-DISCONTINUITY$/i.test(trimmed)) {
      pendingDiscontinuity = true;
      continue;
    }

    if (/^#EXTINF:/i.test(trimmed)) {
      pendingExtInf = rawLine;
      continue;
    }

    // Check segment URI line (only apply full URL ad check to absolute http(s) URLs; relative URIs are checked against ad path patterns)
    if (!trimmed.startsWith('#')) {
      const isAdSegment =
        (/^https?:\/\//i.test(trimmed) && isAdOrTrackerUrl(trimmed)) ||
        HLS_AD_SEGMENT_URI_PATTERNS.some((rx) => rx.test(trimmed));
      if (isAdSegment) {
        pendingExtInf = null;
        pendingDiscontinuity = false;
        removedLines += 1;
        continue;
      }
      if (pendingDiscontinuity) {
        output.push('#EXT-X-DISCONTINUITY');
        pendingDiscontinuity = false;
      }
      if (pendingExtInf) {
        output.push(pendingExtInf);
        pendingExtInf = null;
      }
      output.push(rawLine);
      continue;
    }

    if (pendingDiscontinuity && /^#EXT-X-KEY|^#EXT-X-MAP/i.test(trimmed)) {
      output.push('#EXT-X-DISCONTINUITY');
      pendingDiscontinuity = false;
    }
    output.push(rawLine);
  }

  return {cleaned: output.join('\n'), removedLines};
}
