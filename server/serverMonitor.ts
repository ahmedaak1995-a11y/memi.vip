import {
  getAdminSnapshot,
  getSiteSettings,
  recordAutomationRun,
  updateSiteSettings,
} from './adminStore.ts';
import {isAdOrTrackerUrl, sanitizeEmbedUrl} from './adBlocker.ts';

export interface MonitoredServerEntry {
  id: string;
  host: string;
  name: string;
  label: string;
  mode: 'hls' | 'mp4' | 'iframe';
  sourceKind: 'builtin' | 'discovered' | 'admin';
  status: 'healthy' | 'degraded' | 'offline';
  latencyMs: number;
  uptimePercent: number;
  checksTotal: number;
  checksPassed: number;
  adBlockedCount: number;
  adFree: boolean;
  lastCheckedAt: number;
  firstSeenAt: number;
  lastSampleUrl?: string;
}

const serverRegistry = new Map<string, MonitoredServerEntry>();
const MAX_REGISTRY = 80;
let monitorSweepRunning = false;
let lastSweepAt = 0;

function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function makeServerKey(name: string, host: string): string {
  const cleanName = (name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleanName || host.slice(0, 32) || 'server';
}

function normalizeDisplayLabel(index: number, mode: 'hls' | 'mp4' | 'iframe'): string {
  const qualityHint = mode === 'hls' ? 'بث مباشر 4K/HD' : mode === 'mp4' ? 'مباشر سريع' : 'مشغل محمي';
  return `سيرفر ميمي ${index} · ${qualityHint}`;
}

export function registerObservedStream(input: {
  name: string;
  url: string;
  mode: 'hls' | 'mp4' | 'iframe';
  sourceKind?: 'builtin' | 'discovered' | 'admin';
  adStripped?: boolean;
}): {accepted: boolean; isNew: boolean; entry?: MonitoredServerEntry} {
  const clean = sanitizeEmbedUrl(input.url);
  if (!clean || isAdOrTrackerUrl(clean)) {
    const blockedHost = extractHost(input.url);
    if (blockedHost) {
      const existing = [...serverRegistry.values()].find((e) => e.host === blockedHost);
      if (existing) existing.adBlockedCount += 1;
    }
    return {accepted: false, isNew: false};
  }

  const host = extractHost(clean);
  if (!host) return {accepted: false, isNew: false};

  const key = makeServerKey(input.name, host);
  const existing = serverRegistry.get(key);
  const now = Date.now();

  if (existing) {
    existing.lastSampleUrl = clean;
    existing.mode = input.mode;
    if (input.adStripped) existing.adBlockedCount += 1;
    return {accepted: true, isNew: false, entry: existing};
  }

  if (serverRegistry.size >= MAX_REGISTRY) {
    // Evict oldest offline entry first to keep registry bounded
    const oldest = [...serverRegistry.values()].sort((a, b) => {
      if (a.status === 'offline' && b.status !== 'offline') return -1;
      if (b.status === 'offline' && a.status !== 'offline') return 1;
      return a.lastCheckedAt - b.lastCheckedAt;
    })[0];
    if (oldest) serverRegistry.delete(oldest.id);
  }

  const nextIndex = serverRegistry.size + 1;
  const entry: MonitoredServerEntry = {
    id: key,
    host,
    name: input.name.trim().toLowerCase() || key,
    label: normalizeDisplayLabel(nextIndex, input.mode),
    mode: input.mode,
    sourceKind: input.sourceKind || 'discovered',
    status: 'healthy',
    latencyMs: 0,
    uptimePercent: 100,
    checksTotal: 0,
    checksPassed: 0,
    adBlockedCount: input.adStripped ? 1 : 0,
    adFree: true,
    lastCheckedAt: now,
    firstSeenAt: now,
    lastSampleUrl: clean,
  };
  serverRegistry.set(key, entry);

  // Automatically merge newly discovered ad-free server into serverOrder without overriding admin disabledServers
  try {
    const settings = getSiteSettings();
    const disabledSet = new Set((settings.disabledServers || []).map((s) => s.toLowerCase()));
    const currentOrder = (settings.serverOrder || []).map((s) => s.toLowerCase());
    if (!disabledSet.has(entry.name) && !currentOrder.includes(entry.name) && currentOrder.length < 28) {
      updateSiteSettings({
        serverOrder: [...currentOrder, entry.name],
      });
    }
  } catch {
    // Non-fatal auto-merge
  }

  return {accepted: true, isNew: true, entry};
}

export function seedServerMonitorFromAdmin() {
  const snap = getAdminSnapshot();
  for (const name of snap.settings.serverOrder || []) {
    const key = makeServerKey(name, name);
    if (!serverRegistry.has(key)) {
      serverRegistry.set(key, {
        id: key,
        host: key,
        name: name.toLowerCase(),
        label: name,
        mode: /ukrcdn|miravd|mwdy|anafast|vidspeed|arab hd|estream|red hd/i.test(name)
          ? 'hls'
          : /mp4plus|express/i.test(name)
            ? 'mp4'
            : 'iframe',
        sourceKind: 'builtin',
        status: 'healthy',
        latencyMs: 0,
        uptimePercent: 100,
        checksTotal: 0,
        checksPassed: 0,
        adBlockedCount: 0,
        adFree: true,
        lastCheckedAt: Date.now(),
        firstSeenAt: Date.now(),
      });
    }
  }
  for (const media of snap.customMedia || []) {
    for (const s of media.servers || []) {
      registerObservedStream({
        name: s.name || s.label,
        url: s.url,
        mode: s.mode,
        sourceKind: 'admin',
      });
    }
    for (const ep of media.episodes || []) {
      for (const s of ep.servers || []) {
        registerObservedStream({
          name: s.name || s.label,
          url: s.url,
          mode: s.mode,
          sourceKind: 'admin',
        });
      }
    }
  }
}

export function isServerKnownOffline(name: string): boolean {
  const key = makeServerKey(name, name);
  const entry = serverRegistry.get(key);
  if (!entry) return false;
  // Only suppress a server if it failed at least 2 real checks recently (< 10 mins)
  return (
    entry.status === 'offline' &&
    entry.checksTotal >= 2 &&
    Date.now() - entry.lastCheckedAt < 10 * 60 * 1000
  );
}

async function probeSingleStreamUrl(url: string): Promise<{ok: boolean; latencyMs: number; status: number}> {
  const start = Date.now();
  try {
    const u = new URL(url);
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Range: 'bytes=0-127',
        Referer: `${u.origin}/`,
      },
      signal: AbortSignal.timeout(6000),
    });
    const latencyMs = Date.now() - start;
    // Any 2xx/3xx or 403-with-hotlink-protection means server host is reachable; 404/410/5xx means offline/dead
    const alive = res.ok || res.status === 206 || res.status === 403;
    return {ok: alive, latencyMs, status: res.status};
  } catch {
    return {ok: false, latencyMs: Date.now() - start, status: 0};
  }
}

export async function runServerMonitorSweep(): Promise<{
  checked: number;
  healthy: number;
  degraded: number;
  offline: number;
  newDiscovered: number;
  timestamp: number;
}> {
  if (monitorSweepRunning) {
    const snap = getServerMonitorSnapshot();
    return {
      checked: 0,
      healthy: snap.summary.healthy,
      degraded: snap.summary.degraded,
      offline: snap.summary.offline,
      newDiscovered: 0,
      timestamp: lastSweepAt,
    };
  }

  monitorSweepRunning = true;
  const startedAt = Date.now();
  try {
    seedServerMonitorFromAdmin();
    const candidates = [...serverRegistry.values()].filter((e) => Boolean(e.lastSampleUrl));
    let checked = 0;

    // Probe up to 12 servers concurrently in batches of 4
    const targets = candidates.slice(0, 12);
    for (let i = 0; i < targets.length; i += 4) {
      const batch = targets.slice(i, i + 4);
      await Promise.all(
        batch.map(async (entry) => {
          if (!entry.lastSampleUrl) return;
          if (isAdOrTrackerUrl(entry.lastSampleUrl)) {
            entry.status = 'offline';
            entry.adFree = false;
            entry.adBlockedCount += 1;
            entry.lastCheckedAt = Date.now();
            return;
          }
          const result = await probeSingleStreamUrl(entry.lastSampleUrl);
          checked += 1;
          entry.checksTotal += 1;
          if (result.ok) entry.checksPassed += 1;
          entry.latencyMs = result.latencyMs;
          entry.lastCheckedAt = Date.now();
          entry.uptimePercent = Math.round((entry.checksPassed / entry.checksTotal) * 100);
          entry.status = !result.ok
            ? 'offline'
            : result.latencyMs > 3200
              ? 'degraded'
              : 'healthy';
        }),
      );
    }

    lastSweepAt = Date.now();
    const snap = getServerMonitorSnapshot();
    recordAutomationRun(
      'upstream_sync',
      snap.summary.offline > snap.summary.healthy ? 'warn' : 'ok',
      `مراقبة السيرفرات: ${snap.summary.healthy} شغّال · ${snap.summary.degraded} بطيء · ${snap.summary.offline} متوقف`,
      Date.now() - startedAt,
      90,
    );
    return {
      checked,
      healthy: snap.summary.healthy,
      degraded: snap.summary.degraded,
      offline: snap.summary.offline,
      newDiscovered: snap.summary.discoveredCount,
      timestamp: lastSweepAt,
    };
  } finally {
    monitorSweepRunning = false;
  }
}

export function getServerMonitorSnapshot() {
  seedServerMonitorFromAdmin();
  const servers = [...serverRegistry.values()]
    .map(({lastSampleUrl: _omit, ...rest}) => rest)
    .sort((a, b) => {
      const rank = (s: MonitoredServerEntry['status']) =>
        s === 'healthy' ? 0 : s === 'degraded' ? 1 : 2;
      if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
      return (a.latencyMs || 9999) - (b.latencyMs || 9999);
    });

  const summary = {
    total: servers.length,
    healthy: servers.filter((s) => s.status === 'healthy').length,
    degraded: servers.filter((s) => s.status === 'degraded').length,
    offline: servers.filter((s) => s.status === 'offline').length,
    discoveredCount: servers.filter((s) => s.sourceKind === 'discovered').length,
    totalAdsBlocked: servers.reduce((acc, s) => acc + s.adBlockedCount, 0),
  };

  return {
    ok: true,
    running: monitorSweepRunning,
    lastSweepAt,
    summary,
    servers,
  };
}
