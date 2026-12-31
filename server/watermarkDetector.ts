import {spawn} from 'child_process';
import fs from 'fs';
import path from 'path';
import type {WatermarkPosition, WatermarkZone} from '../src/types.ts';
import {canonicalShoofliveUrl, isSafePublicMediaUrl} from './shoofliveEngine.ts';

/**
 * Automated Multi-Frame Watermark Detector & Precision Fixed-Size Cover Registry.
 * Specifically recognizes the "شوف لايف / SHOOF.VIP" stacked badge signature (solid
 * neutral-white horizontal pill with dark cutout lettering + white Arabic script above)
 * in EITHER the outer top-left OR outer top-right corner, ignoring broadcaster logos
 * like YANGO PLAY, Shahid, MBC, or bright scene walls.
 * Strictly preserves the exact calibrated logo footprint (9.2% x 6.9%).
 */

const DATA_DIR = path.resolve(process.cwd(), 'data');
const WATERMARK_STORE_FILE = path.join(DATA_DIR, 'watermark-zones.json');

interface WatermarkDiskStore {
  version: number;
  updatedAt: number;
  zones: Record<string, WatermarkZone>;
  hostProfiles: Record<string, WatermarkZone>;
}

const FRAME_W = 480;
const FRAME_H = 270;
const FRAME_BYTES = FRAME_W * FRAME_H * 3;

export const FIXED_COVER_W_PCT = 9.2;
export const FIXED_COVER_H_PCT = 6.9;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Anchors the strictly fixed-size logo box (9.2% x 6.9%) symmetrically centered
 * over the detected watermark coordinates (cxPct, cyPct), strictly bounded inside
 * the outer corner margin so it can never drift toward the middle of the frame.
 */
export function buildFixedZoneAtCenter(
  corner: WatermarkPosition,
  cxPct: number,
  cyPct: number,
  confidence: number,
  method: WatermarkZone['method'],
): WatermarkZone {
  const wPct = FIXED_COVER_W_PCT;
  const hPct = FIXED_COVER_H_PCT;
  const isRight = corner.includes('right');
  const isTop = corner.includes('top');
  // Clamp center tightly inside outer corner bounds so logo can never drift onto actors/scene
  const safeCx = isRight ? clamp(cxPct, 82, 97.5) : clamp(cxPct, 2.5, 18);
  const safeCy = isTop ? clamp(cyPct, 4.0, 20.5) : clamp(cyPct, 79.5, 96.0);
  const xPct = Number(clamp(safeCx - wPct / 2, 0.4, 100 - wPct - 0.4).toFixed(2));
  const yPct = Number(clamp(safeCy - hPct / 2, 0.4, 100 - hPct - 0.4).toFixed(2));
  return {
    corner,
    xPct,
    yPct,
    wPct,
    hPct,
    confidence: Number(clamp(confidence, 0, 1).toFixed(2)),
    method,
    detectedAt: method === 'calibrated-default' ? 0 : Date.now(),
  };
}

function normalizeZoneToFixedSize(zone: WatermarkZone): WatermarkZone {
  const cx = zone.xPct + (zone.wPct || FIXED_COVER_W_PCT) / 2;
  const cy = zone.yPct + (zone.hPct || FIXED_COVER_H_PCT) / 2;
  return buildFixedZoneAtCenter(zone.corner, cx, cy, zone.confidence, zone.method);
}

/**
 * Calibrated Shooflive / Arabic OTT default corner plate when a video is brand-new
 * and hasn't finished scanning yet — symmetric left/right geometry at fixed 9.2% x 6.9%.
 */
export function getCalibratedDefaultZone(corner: WatermarkPosition = 'top-right'): WatermarkZone {
  const isRight = corner.includes('right');
  const isTop = corner.includes('top');
  return {
    corner,
    xPct: Number((isRight ? 100 - FIXED_COVER_W_PCT - 2.6 : 2.6).toFixed(2)),
    yPct: Number((isTop ? 7.1 : 100 - FIXED_COVER_H_PCT - 9.5).toFixed(2)),
    wPct: FIXED_COVER_W_PCT,
    hPct: FIXED_COVER_H_PCT,
    confidence: 0.58,
    method: 'calibrated-default',
    detectedAt: 0,
  };
}

function loadStore(): WatermarkDiskStore {
  try {
    if (!fs.existsSync(WATERMARK_STORE_FILE)) {
      return {version: 3, updatedAt: 0, zones: {}, hostProfiles: {}};
    }
    const raw = fs.readFileSync(WATERMARK_STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WatermarkDiskStore>;
    // Reset older cache versions computed before the SHOOF.VIP pill-signature upgrade
    if ((parsed.version || 0) < 3) {
      return {version: 3, updatedAt: 0, zones: {}, hostProfiles: {}};
    }
    const normalizedZones: Record<string, WatermarkZone> = {};
    if (parsed.zones && typeof parsed.zones === 'object') {
      for (const [k, z] of Object.entries(parsed.zones)) {
        if (z && typeof z === 'object' && typeof z.corner === 'string') {
          normalizedZones[k] = normalizeZoneToFixedSize(z);
        }
      }
    }
    const normalizedHosts: Record<string, WatermarkZone> = {};
    if (parsed.hostProfiles && typeof parsed.hostProfiles === 'object') {
      for (const [k, z] of Object.entries(parsed.hostProfiles)) {
        if (k === 'default') continue;
        if (z && typeof z === 'object' && typeof z.corner === 'string') {
          normalizedHosts[k] = normalizeZoneToFixedSize(z);
        }
      }
    }
    return {
      version: 3,
      updatedAt: Number(parsed.updatedAt) || 0,
      zones: normalizedZones,
      hostProfiles: normalizedHosts,
    };
  } catch {
    return {version: 3, updatedAt: 0, zones: {}, hostProfiles: {}};
  }
}

let store: WatermarkDiskStore = loadStore();
const pendingScans = new Map<string, Promise<WatermarkZone | null>>();
let activeScanCount = 0;
const MAX_CONCURRENT_SCANS = 2;
const scanQueue: Array<() => void> = [];

function saveStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
    }
    store.updatedAt = Date.now();
    const tmp = `${WATERMARK_STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), {encoding: 'utf8', mode: 0o600});
    fs.renameSync(tmp, WATERMARK_STORE_FILE);
  } catch {
    // Non-fatal
  }
}

function deriveSeriesHintKey(watchUrl: string): string | null {
  const canon = canonicalShoofliveUrl(watchUrl);
  if (!canon) return null;
  try {
    const u = new URL(canon);
    const cleanPath = decodeURIComponent(u.pathname).replace(/\/+$/, '').toLowerCase();
    const stripped = cleanPath
      .replace(/-(?:الحلقة|حلقة|ep(?:isode)?|e)[-_]?\d+.*$/i, '')
      .replace(/\/(?:الحلقة|حلقة|ep(?:isode)?)[-_]?\d+.*$/i, '')
      .replace(/-\d+$/, '');
    if (!stripped || stripped === cleanPath || stripped.length < 8) return null;
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${stripped}`;
  } catch {
    return null;
  }
}

export function getCachedWatermarkZone(watchUrl: string): WatermarkZone {
  const canon = canonicalShoofliveUrl(watchUrl);
  const exact = store.zones[canon];
  if (exact && exact.confidence >= 0.7) {
    return normalizeZoneToFixedSize(exact);
  }
  // Check same-series verified episodes (NEVER other movies on the same CDN host)
  const targetSeries = deriveSeriesHintKey(watchUrl);
  if (targetSeries) {
    let bestSeriesZone: WatermarkZone | null = null;
    for (const [k, z] of Object.entries(store.zones)) {
      if (!z || z.confidence < 0.85) continue;
      if (deriveSeriesHintKey(k) === targetSeries) {
        if (!bestSeriesZone || z.confidence > bestSeriesZone.confidence) {
          bestSeriesZone = z;
        }
      }
    }
    if (bestSeriesZone) {
      return {
        ...getCalibratedDefaultZone(bestSeriesZone.corner),
        confidence: 0.62,
      };
    }
  }
  // Never guess left/right from another movie on the same CDN host — keep clean calibrated default
  return getCalibratedDefaultZone('top-right');
}

const ALLOWED_CORNERS: ReadonlySet<string> = new Set([
  'top-right',
  'top-left',
  'bottom-right',
  'bottom-left',
]);

export function saveVerifiedClientWatermarkZone(
  watchUrl: string,
  payload: Partial<WatermarkZone>,
): WatermarkZone | null {
  const canon = canonicalShoofliveUrl(watchUrl);
  if (!canon) return null;
  if (!payload || typeof payload.corner !== 'string' || !ALLOWED_CORNERS.has(payload.corner)) {
    return null;
  }
  const conf = Number(payload.confidence);
  if (!Number.isFinite(conf) || conf < 0.88 || conf > 1) return null;

  const existing = store.zones[canon];
  // Never let a client report overwrite an already verified high-confidence ffmpeg multi-frame match
  if (existing && existing.method === 'ffmpeg-multi-frame' && existing.confidence >= 0.9) {
    return normalizeZoneToFixedSize(existing);
  }

  const rawX = Number(payload.xPct);
  const rawY = Number(payload.yPct);
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;

  const cxPct = rawX + FIXED_COVER_W_PCT / 2;
  const cyPct = rawY + FIXED_COVER_H_PCT / 2;
  const verified = buildFixedZoneAtCenter(
    payload.corner as WatermarkPosition,
    cxPct,
    cyPct,
    Math.min(0.95, conf),
    'canvas-live',
  );
  store.zones[canon] = verified;
  saveStore();
  return verified;
}

function extractSingleFrameRgb(
  streamUrl: string,
  timestampSec: number,
  referer?: string,
  timeoutMs = 7500,
): Promise<Buffer | null> {
  if (!isSafePublicMediaUrl(streamUrl)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const args: string[] = [
      '-loglevel',
      'error',
      '-protocol_whitelist',
      'http,https,tcp,tls,crypto',
      '-rw_timeout',
      '6000000',
    ];
    if (referer && isSafePublicMediaUrl(referer)) {
      const safeRef = referer.replace(/[\r\n]+/g, '').trim();
      if (safeRef) {
        args.push('-headers', `Referer: ${safeRef}\r\nUser-Agent: Mozilla/5.0\r\n`);
      }
    }
    args.push(
      '-ss',
      String(timestampSec),
      '-i',
      streamUrl,
      '-frames:v',
      '1',
      '-vf',
      `scale=${FRAME_W}:${FRAME_H}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    );

    const chunks: Buffer[] = [];
    let total = 0;
    let finished = false;

    const finish = (val: Buffer | null) => {
      if (finished) return;
      finished = true;
      resolve(val);
    };

    const proc = spawn('ffmpeg', args, {shell: false, stdio: ['ignore', 'pipe', 'ignore']});
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      finish(null);
    }, timeoutMs);

    proc.stdout.on('data', (chunk: Buffer) => {
      if (total >= FRAME_BYTES) return;
      chunks.push(chunk);
      total += chunk.length;
    });

    proc.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });

    proc.on('close', () => {
      clearTimeout(timer);
      if (total < FRAME_BYTES) {
        finish(null);
        return;
      }
      const buf = Buffer.concat(chunks);
      finish(buf.subarray(0, FRAME_BYTES));
    });
  });
}

function lumaAtRgb(buf: Buffer, width: number, x: number, y: number): number {
  const idx = (y * width + x) * 3;
  return 0.299 * buf[idx] + 0.587 * buf[idx + 1] + 0.114 * buf[idx + 2];
}

function isFrameUsable(buf: Buffer, width = FRAME_W, height = FRAME_H): boolean {
  let sum = 0;
  let count = 0;
  for (let y = Math.floor(height * 0.12); y < Math.floor(height * 0.88); y += 20) {
    for (let x = Math.floor(width * 0.08); x < Math.floor(width * 0.92); x += 24) {
      sum += lumaAtRgb(buf, width, x, y);
      count += 1;
    }
  }
  const avg = count > 0 ? sum / count : 0;
  return avg > 8 && avg < 245;
}

interface CornerDef {
  corner: WatermarkPosition;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function buildOuterCorners(width: number, height: number): CornerDef[] {
  // Strictly tight outer corners where "شوف لايف / SHOOF.VIP" actually lives.
  // Never scan inward past 24%/76% so scene walls or huge logos cannot shift the center.
  return [
    {corner: 'top-left', x0: 1, x1: Math.floor(width * 0.24), y0: 2, y1: Math.floor(height * 0.26)},
    {corner: 'top-right', x0: Math.floor(width * 0.76), x1: width - 2, y0: 2, y1: Math.floor(height * 0.26)},
    {corner: 'bottom-left', x0: 1, x1: Math.floor(width * 0.24), y0: Math.floor(height * 0.74), y1: height - 2},
    {corner: 'bottom-right', x0: Math.floor(width * 0.76), x1: width - 2, y0: Math.floor(height * 0.74), y1: height - 2},
  ];
}

interface PillCandidate {
  corner: WatermarkPosition;
  cxPct: number;
  cyPct: number;
  pillW: number;
  pillH: number;
  scriptHits: number;
  score: number;
}

/**
 * Finds the exact "شوف لايف / SHOOF.VIP" white horizontal pill + dark cutout lettering
 * inside a single RGB24 frame's outer corner. Completely ignores broadcaster logos
 * like YANGO PLAY (tall gray/white vertical text with no compact white pill bar).
 */
function findShoofPillInFrame(
  buf: Buffer,
  width: number,
  height: number,
  c: CornerDef,
): PillCandidate | null {
  const minPillW = Math.max(18, Math.round(width * 0.044));
  const maxPillW = Math.round(width * 0.145);
  const minGapH = Math.max(3, Math.round(height * 0.012));
  const maxGapH = Math.max(14, Math.round(height * 0.052));

  // Softened white detector so compressed/dimmed SHOOF.VIP streams still match cleanly
  const isBarWhite = (x: number, y: number): boolean => {
    const idx = (y * width + x) * 3;
    const r = buf[idx];
    const g = buf[idx + 1];
    const b = buf[idx + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    return mx >= 165 && mx - mn <= 48 && 0.299 * r + 0.587 * g + 0.114 * b >= 158;
  };

  interface SolidBar {
    y: number;
    x0: number;
    x1: number;
    whiteFrac: number;
  }

  // 1) Detect horizontal solid neutral-white bars (top & bottom rims of SHOOF.VIP white pill)
  const bars: SolidBar[] = [];
  for (let y = c.y0; y < c.y1; y++) {
    let x = c.x0;
    while (x < c.x1) {
      if (!isBarWhite(x, y)) {
        x++;
        continue;
      }
      const x0 = x;
      let x1 = x;
      let wc = 1;
      let gap = 0;
      x++;
      while (x < c.x1 && gap <= 2) {
        if (isBarWhite(x, y)) {
          x1 = x;
          wc++;
          gap = 0;
        } else {
          gap++;
        }
        x++;
      }
      const bw = x1 - x0 + 1;
      const whiteFrac = wc / bw;
      if (bw >= minPillW && bw <= maxPillW && whiteFrac >= 0.72) {
        bars.push({y, x0, x1, whiteFrac});
      }
    }
  }

  let best: PillCandidate | null = null;

  // 2) Pair parallel solid white bars enclosing dense SHOOF.VIP cutout lettering
  for (let i = 0; i < bars.length; i++) {
    const top = bars[i];
    const topW = top.x1 - top.x0 + 1;
    for (let j = i + 1; j < bars.length; j++) {
      const bot = bars[j];
      const dy = bot.y - top.y;
      if (dy < minGapH) continue;
      if (dy > maxGapH) break;

      const xAlignTol = Math.max(4, Math.round(width * 0.01));
      if (Math.abs(top.x0 - bot.x0) > xAlignTol || Math.abs(top.x1 - bot.x1) > xAlignTol) continue;

      const px0 = Math.min(top.x0, bot.x0);
      const px1 = Math.max(top.x1, bot.x1);
      const pw = px1 - px0 + 1;
      const ph = dy + 1;
      const pillAspect = pw / Math.max(1, ph);
      if (pillAspect < 2.2 || pillAspect > 8.5) continue;

      // Verify left & right side rims contain white border pixels and interior has dense letter flips
      let maxTrans = 0;
      let sumTrans = 0;
      let interiorRows = 0;
      let leftRimHits = 0;
      let rightRimHits = 0;
      let darkPixels = 0;
      let interiorArea = 0;

      for (let ry = top.y + 1; ry < bot.y; ry++) {
        interiorRows++;
        let rowLeftWhite = false;
        let rowRightWhite = false;
        for (let rx = px0; rx <= Math.min(px1, px0 + 3); rx++) {
          if (isBarWhite(rx, ry)) rowLeftWhite = true;
        }
        for (let rx = Math.max(px0, px1 - 3); rx <= px1; rx++) {
          if (isBarWhite(rx, ry)) rowRightWhite = true;
        }
        if (rowLeftWhite) leftRimHits++;
        if (rowRightWhite) rightRimHits++;

        let trans = 0;
        let prev: 'w' | 'd' | 'm' = 'm';
        for (let rx = px0; rx <= px1; rx++) {
          interiorArea++;
          const lum = lumaAtRgb(buf, width, rx, ry);
          if (lum <= 135) darkPixels++;
          const cur: 'w' | 'd' | 'm' = isBarWhite(rx, ry) ? 'w' : lum <= 135 ? 'd' : 'm';
          if (cur !== 'm' && prev !== 'm' && cur !== prev) trans++;
          if (cur !== 'm') prev = cur;
        }
        if (trans > maxTrans) maxTrans = trans;
        sumTrans += trans;
      }

      if (interiorRows < 2) continue;
      const avgTrans = sumTrans / interiorRows;
      const darkFrac = darkPixels / Math.max(1, interiorArea);
      // Must have real letter strokes inside (rejects empty solid white rectangles/bars)
      if (maxTrans < 7 || avgTrans < 5.0 || darkFrac < 0.12) continue;
      if (leftRimHits < Math.ceil(interiorRows * 0.45) || rightRimHits < Math.ceil(interiorRows * 0.45)) continue;
      // Ensure top bar really differs from what's immediately below (not a solid white wall)
      const capScore = (top.whiteFrac + bot.whiteFrac) / 2;

      // 3) Detect stacked Arabic white script "شوف لايف" directly above the top white bar
      const scriptX0 = Math.max(c.x0, px0 - Math.round(width * 0.01));
      const scriptX1 = Math.min(c.x1, px1 + Math.round(width * 0.01));
      const scriptY0 = Math.max(1, top.y - Math.round(height * 0.058));
      const scriptY1 = Math.max(scriptY0, top.y - 2);

      let scriptWhite = 0;
      let scriptTopY = top.y;
      let scriptMinX = px0;
      let scriptMaxX = px1;
      for (let sy = scriptY0; sy < scriptY1; sy++) {
        let rowWhite = 0;
        for (let sx = scriptX0; sx < scriptX1; sx++) {
          if (isBarWhite(sx, sy)) {
            rowWhite++;
            if (sx < scriptMinX) scriptMinX = sx;
            if (sx > scriptMaxX) scriptMaxX = sx;
          }
        }
        if (rowWhite >= 2) {
          scriptWhite += rowWhite;
          if (sy < scriptTopY) scriptTopY = sy;
        }
      }

      const scriptArea = Math.max(1, (scriptX1 - scriptX0) * (scriptY1 - scriptY0));
      if (scriptWhite / scriptArea > 0.55) continue;

      const belowY0 = Math.min(height - 1, bot.y + 2);
      const belowY1 = Math.min(height - 1, bot.y + Math.round(height * 0.045));
      let belowWhite = 0;
      for (let by = belowY0; by < belowY1; by++) {
        for (let bx = px0; bx <= px1; bx++) {
          if (isBarWhite(bx, by)) belowWhite++;
        }
      }
      if (belowWhite / Math.max(1, (belowY1 - belowY0) * pw) > 0.30) continue;

      const hasScriptBonus = scriptWhite >= 12 ? 1.65 : 0.85;
      const aspectBonus = pillAspect >= 3.2 && pillAspect <= 6.8 ? 1.3 : 1.0;
      const rimBonus = Math.min(1.3, (leftRimHits + rightRimHits) / (2 * interiorRows) + 0.3);
      const score =
        (avgTrans * 16 + maxTrans * 10) *
        capScore *
        rimBonus *
        hasScriptBonus *
        aspectBonus *
        Math.min(1.6, 0.75 + scriptWhite / 50) *
        (c.corner.startsWith('top-') ? 1.2 : 1.0);

      // Center over the combined "شوف لايف" + "SHOOF.VIP" stacked mark
      const stackedTop = scriptWhite >= 10 ? scriptTopY : Math.max(1, top.y - Math.round(ph * 1.1));
      const cxPct = ((Math.min(px0, scriptMinX) + Math.max(px1, scriptMaxX)) / 2 / width) * 100;
      const cyPct = ((stackedTop + bot.y) / 2 / height) * 100;

      const cand: PillCandidate = {
        corner: c.corner,
        cxPct,
        cyPct,
        pillW: topW,
        pillH: ph,
        scriptHits: scriptWhite,
        score,
      };
      if (!best || cand.score > best.score) best = cand;
    }
  }

  return best;
}

/**
 * Computes persistent "شوف لايف / SHOOF.VIP" location across multiple video frames.
 * Stage 1: Exact SHOOF.VIP stacked white-pill signature matcher (immune to YANGO PLAY & bright walls).
 * Stage 2: Tight outer-corner temporal edge-persistence fallback (for dim/semi-transparent overlays).
 */
export function analyzePersistentWatermark(
  frames: Buffer[],
  width = FRAME_W,
  height = FRAME_H,
): WatermarkZone | null {
  if (frames.length < 1) return null;
  const n = frames.length;
  const corners = buildOuterCorners(width, height);

  // Stage 1: Exact "شوف لايف / SHOOF.VIP" white pill signature across frames
  const pillHitsByCorner = new Map<WatermarkPosition, PillCandidate[]>();
  for (const c of corners) {
    const hits: PillCandidate[] = [];
    for (const buf of frames) {
      const hit = findShoofPillInFrame(buf, width, height, c);
      if (hit) hits.push(hit);
    }
    if (hits.length > 0) {
      pillHitsByCorner.set(c.corner, hits);
    }
  }

  const verifiedPills: Array<{corner: WatermarkPosition; cxPct: number; cyPct: number; confidence: number; score: number}> = [];
  for (const [corner, hits] of pillHitsByCorner.entries()) {
    // Cluster hits that agree on the same coordinates (within 3% horizontally & 3% vertically)
    let bestCluster: PillCandidate[] = [];
    for (const anchor of hits) {
      const cluster = hits.filter(
        (h) => Math.abs(h.cxPct - anchor.cxPct) <= 3.0 && Math.abs(h.cyPct - anchor.cyPct) <= 3.0,
      );
      if (cluster.length > bestCluster.length) bestCluster = cluster;
      else if (cluster.length === bestCluster.length) {
        const s1 = cluster.reduce((a, b) => a + b.score, 0);
        const s2 = bestCluster.reduce((a, b) => a + b.score, 0);
        if (s1 > s2) bestCluster = cluster;
      }
    }
    if (bestCluster.length === 0) continue;
    // Require >= 2 agreeing frames when scanning multi-frame video, OR ultra-clear single frame
    const avgScore = bestCluster.reduce((a, b) => a + b.score, 0) / bestCluster.length;
    if (n >= 2 && bestCluster.length < 2 && avgScore < 320) continue;
    if (n === 1 && avgScore < 260) continue;

    const avgCx = bestCluster.reduce((a, b) => a + b.cxPct, 0) / bestCluster.length;
    const avgCy = bestCluster.reduce((a, b) => a + b.cyPct, 0) / bestCluster.length;
    const totalScore = avgScore * bestCluster.length * (corner.startsWith('top-') ? 1.35 : 1.0);
    const confidence = bestCluster.length >= 2 ? 0.97 : 0.89;
    verifiedPills.push({corner, cxPct: avgCx, cyPct: avgCy, confidence, score: totalScore});
  }

  if (verifiedPills.length > 0) {
    verifiedPills.sort((a, b) => b.score - a.score);
    const win = verifiedPills[0];
    return buildFixedZoneAtCenter(win.corner, win.cxPct, win.cyPct, win.confidence, 'ffmpeg-multi-frame');
  }

  // Stage 2: Tight outer-corner gradient persistence fallback (requires >= 2 frames)
  if (n < 2) return null;
  const candidates: Array<{score: number; isTop: boolean; zone: WatermarkZone}> = [];

  for (const c of corners) {
    const rw = c.x1 - c.x0;
    const rh = c.y1 - c.y0;
    const rawPixels: Array<{x: number; y: number; weight: number}> = [];

    for (let y = c.y0 + 1; y < c.y1 - 1; y++) {
      for (let x = c.x0 + 1; x < c.x1 - 1; x++) {
        let minGrad = Infinity;
        let maxGrad = 0;
        let avgGrad = 0;
        let maxLuma = 0;
        let minLuma = Infinity;

        for (let f = 0; f < n; f++) {
          const buf = frames[f];
          const gx = Math.abs(lumaAtRgb(buf, width, x + 1, y) - lumaAtRgb(buf, width, x - 1, y));
          const gy = Math.abs(lumaAtRgb(buf, width, x, y + 1) - lumaAtRgb(buf, width, x, y - 1));
          const grad = gx + gy;
          const lum = lumaAtRgb(buf, width, x, y);
          if (grad < minGrad) minGrad = grad;
          if (grad > maxGrad) maxGrad = grad;
          if (lum > maxLuma) maxLuma = lum;
          if (lum < minLuma) minLuma = lum;
          avgGrad += grad;
        }
        avgGrad /= n;
        const ratio = minGrad / Math.max(1, maxGrad);
        if (minGrad >= 20 && avgGrad >= 28 && maxLuma >= 120 && ratio >= 0.34) {
          const neutralBoost = minLuma >= 160 ? 1.4 : 1.0;
          rawPixels.push({x, y, weight: minGrad * neutralBoost});
        }
      }
    }

    if (rawPixels.length < 18) continue;
    const xs = rawPixels.map((p) => p.x).sort((a, b) => a - b);
    const ys = rawPixels.map((p) => p.y).sort((a, b) => a - b);
    const trim = (arr: number[], pct: number) =>
      arr[Math.max(0, Math.min(arr.length - 1, Math.floor(arr.length * pct)))];

    const minX = trim(xs, 0.04);
    const maxX = trim(xs, 0.96);
    const minY = trim(ys, 0.04);
    const maxY = trim(ys, 0.96);
    const boxW = maxX - minX + 1;
    const boxH = maxY - minY + 1;

    if (boxW < Math.max(14, Math.round(width * 0.03)) || boxW > rw * 0.92) continue;
    if (boxH < Math.max(8, Math.round(height * 0.025)) || boxH > rh * 0.88) continue;
    const density = rawPixels.length / Math.max(1, boxW * boxH);
    if (density < 0.038) continue;

    // Prefer compact stacked logo aspect ratio (penalize tall broadcaster wordmarks like YANGO PLAY)
    const rawAspect = boxW / Math.max(1, boxH);
    if (rawAspect < 0.9) continue;
    const aspectBoost = rawAspect >= 1.3 && rawAspect <= 2.9 ? 1.35 : 0.9;

    const cxPct = ((minX + maxX) / 2 / width) * 100;
    const cyPct = ((minY + maxY) / 2 / height) * 100;
    const strongSum = rawPixels.reduce((s, p) => s + p.weight, 0);
    // Keep generic edge fallback confidence strictly <= 0.78 so a real SHOOF.VIP pill always beats it
    const confidence = Math.min(0.78, 0.62 + rawPixels.length / 400);
    const zone = buildFixedZoneAtCenter(c.corner, cxPct, cyPct, confidence, 'ffmpeg-multi-frame');
    const score = strongSum * Math.min(1.4, density * 4) * aspectBoost;
    candidates.push({score, isTop: c.corner.startsWith('top-'), zone});
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const topCandidates = candidates.filter((c) => c.isTop);
  let winner = candidates[0];
  if (!winner.isTop && topCandidates.length > 0 && winner.score < topCandidates[0].score * 1.5) {
    winner = topCandidates[0];
  }
  return winner.zone;
}

function enqueueScan<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeScanCount += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeScanCount -= 1;
          const next = scanQueue.shift();
          if (next) next();
        });
    };
    if (activeScanCount < MAX_CONCURRENT_SCANS) {
      run();
    } else if (scanQueue.length < 16) {
      scanQueue.push(run);
    } else {
      resolve(null as T);
    }
  });
}

/**
 * Detects the exact burned-in "شوف لايف / SHOOF.VIP" watermark center (right OR left)
 * for a video stream. Results are cached per episode with strictly fixed logo size.
 */
export async function detectAndCacheWatermarkZone(
  watchUrl: string,
  streamUrl: string,
  referer?: string,
): Promise<WatermarkZone> {
  const canon = canonicalShoofliveUrl(watchUrl);
  const cached = store.zones[canon];
  if (cached && cached.confidence >= 0.7) {
    return normalizeZoneToFixedSize(cached);
  }

  if (!streamUrl || !isSafePublicMediaUrl(streamUrl)) {
    return getCachedWatermarkZone(watchUrl);
  }

  const existingPromise = pendingScans.get(canon);
  if (existingPromise) {
    const res = await existingPromise;
    return res || getCachedWatermarkZone(watchUrl);
  }

  const p = enqueueScan(async (): Promise<WatermarkZone | null> => {
    const firstBatch = await Promise.all(
      [18, 65, 150].map((ts) => extractSingleFrameRgb(streamUrl, ts, referer, 4800)),
    );
    const frames = firstBatch.filter((f): f is Buffer => Boolean(f && isFrameUsable(f)));
    if (frames.length < 2) {
      const secondBatch = await Promise.all(
        [6, 32, 95].map((ts) => extractSingleFrameRgb(streamUrl, ts, referer, 4200)),
      );
      for (const f of secondBatch) {
        if (f && isFrameUsable(f)) frames.push(f);
        if (frames.length >= 3) break;
      }
    }
    const detected = analyzePersistentWatermark(frames);
    if (detected) {
      store.zones[canon] = detected;
      saveStore();
      return detected;
    }
    return null;
  });

  pendingScans.set(canon, p);
  try {
    const detected = await p;
    return detected || getCachedWatermarkZone(watchUrl);
  } finally {
    pendingScans.delete(canon);
  }
}

export function queueWatermarkScanBackground(watchUrl: string, streamUrl: string, referer?: string): void {
  const canon = canonicalShoofliveUrl(watchUrl);
  if (store.zones[canon]?.confidence >= 0.7 || pendingScans.has(canon)) return;
  if (!streamUrl || !isSafePublicMediaUrl(streamUrl)) return;
  void detectAndCacheWatermarkZone(watchUrl, streamUrl, referer).catch(() => {});
}

export function getWatermarkRegistryStats(): {
  scannedWorks: number;
  learnedHosts: number;
  defaultZone: WatermarkZone;
} {
  return {
    scannedWorks: Object.keys(store.zones).length,
    learnedHosts: Object.keys(store.hostProfiles).length,
    defaultZone: getCachedWatermarkZone(''),
  };
}
