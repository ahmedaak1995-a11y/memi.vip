import type {WatermarkPosition, WatermarkZone} from '../types.ts';

/**
 * Silent Client-Side Live <video> "شوف لايف / SHOOF.VIP" Watermark Detector.
 * Uses the exact stacked white-pill signature (neutral-white horizontal pill filled with
 * dark cutout lettering + white Arabic script above) inside strict outer corners so
 * broadcaster logos like YANGO PLAY or bright walls never pull the logo off-target.
 * Strictly locks the logo footprint to 9.2% x 6.9% with zero visible HUD/UI.
 */

export const FIXED_COVER_W_PCT = 9.2;
export const FIXED_COVER_H_PCT = 6.9;

const SCAN_W = 400;
const SCAN_H = 225;
const LOCAL_CACHE_KEY = 'mimi_watermark_zones_v4';
const MAX_LOCAL_CACHE_ENTRIES = 250;

interface LocalWatermarkCache {
  episodes: Record<string, WatermarkZone>;
  series: Record<string, WatermarkPosition>;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeCacheKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    const cleanPath = decodeURIComponent(u.pathname).replace(/\/+$/, '').toLowerCase();
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${cleanPath}`;
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, '');
  }
}

function deriveSeriesHintKey(rawUrl: string): string | null {
  const key = normalizeCacheKey(rawUrl);
  if (!key) return null;
  // Strip episode identifiers so Ep 2, 3, ... share the same initial corner hint as Ep 1
  const stripped = key
    .replace(/-(?:الحلقة|حلقة|ep(?:isode)?|e)[-_]?\d+.*$/i, '')
    .replace(/\/(?:الحلقة|حلقة|ep(?:isode)?)[-_]?\d+.*$/i, '')
    .replace(/-\d+$/, '');
  if (!stripped || stripped === key || stripped.length < 10) return null;
  return stripped;
}

function readLocalStore(): LocalWatermarkCache {
  if (typeof window === 'undefined') return {episodes: {}, series: {}};
  try {
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return {episodes: {}, series: {}};
    const parsed = JSON.parse(raw) as Partial<LocalWatermarkCache>;
    return {
      episodes: parsed.episodes && typeof parsed.episodes === 'object' ? parsed.episodes : {},
      series: parsed.series && typeof parsed.series === 'object' ? parsed.series : {},
    };
  } catch {
    return {episodes: {}, series: {}};
  }
}

function writeLocalStore(data: LocalWatermarkCache): void {
  if (typeof window === 'undefined') return;
  try {
    const epEntries = Object.entries(data.episodes);
    if (epEntries.length > MAX_LOCAL_CACHE_ENTRIES) {
      epEntries.sort((a, b) => (b[1]?.detectedAt || 0) - (a[1]?.detectedAt || 0));
      data.episodes = Object.fromEntries(epEntries.slice(0, MAX_LOCAL_CACHE_ENTRIES));
    }
    const seriesKeys = Object.keys(data.series);
    if (seriesKeys.length > 150) {
      data.series = Object.fromEntries(seriesKeys.slice(-150).map((k) => [k, data.series[k]]));
    }
    window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function readLocalWatermarkZone(watchUrl: string, defaultCorner: WatermarkPosition = 'top-right'): WatermarkZone {
  if (!watchUrl) return buildCalibratedZone(defaultCorner);
  const store = readLocalStore();
  const key = normalizeCacheKey(watchUrl);
  const exact = store.episodes[key];
  if (exact && typeof exact.xPct === 'number' && typeof exact.yPct === 'number' && exact.confidence >= 0.72) {
    return {
      ...exact,
      wPct: FIXED_COVER_W_PCT,
      hPct: FIXED_COVER_H_PCT,
    };
  }
  const sKey = deriveSeriesHintKey(watchUrl);
  if (sKey && store.series[sKey]) {
    const hint = buildCalibratedZone(store.series[sKey]);
    return {...hint, confidence: 0.62};
  }
  return buildCalibratedZone(defaultCorner);
}

export function saveLocalWatermarkZone(watchUrl: string, zone: WatermarkZone): void {
  if (!watchUrl || !zone || zone.confidence < 0.75 || zone.method === 'calibrated-default') return;
  const store = readLocalStore();
  const key = normalizeCacheKey(watchUrl);
  const existing = store.episodes[key];
  if (existing && existing.confidence > zone.confidence && existing.method === 'ffmpeg-multi-frame') {
    return;
  }
  const normalized: WatermarkZone = {
    ...zone,
    wPct: FIXED_COVER_W_PCT,
    hPct: FIXED_COVER_H_PCT,
    detectedAt: zone.detectedAt || Date.now(),
  };
  store.episodes[key] = normalized;
  if (zone.confidence >= 0.85) {
    const sKey = deriveSeriesHintKey(watchUrl);
    if (sKey) store.series[sKey] = zone.corner;
  }
  writeLocalStore(store);
}

export function buildCalibratedZone(corner: WatermarkPosition = 'top-right'): WatermarkZone {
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

export function buildFixedZoneAtCenter(
  corner: WatermarkPosition,
  cxPct: number,
  cyPct: number,
  confidence: number,
  method: WatermarkZone['method'],
): WatermarkZone {
  const isRight = corner.includes('right');
  const isTop = corner.includes('top');
  // Clamp center tightly inside outer corner bounds so logo can never drift onto actors/scene
  const safeCx = isRight ? clamp(cxPct, 82, 97.5) : clamp(cxPct, 2.5, 18);
  const safeCy = isTop ? clamp(cyPct, 4.0, 20.5) : clamp(cyPct, 79.5, 96.0);
  return {
    corner,
    xPct: Number(clamp(safeCx - FIXED_COVER_W_PCT / 2, 0.4, 100 - FIXED_COVER_W_PCT - 0.4).toFixed(2)),
    yPct: Number(clamp(safeCy - FIXED_COVER_H_PCT / 2, 0.4, 100 - FIXED_COVER_H_PCT - 0.4).toFixed(2)),
    wPct: FIXED_COVER_W_PCT,
    hPct: FIXED_COVER_H_PCT,
    confidence: Number(clamp(confidence, 0, 1).toFixed(2)),
    method,
    detectedAt: Date.now(),
  };
}

function lumaRgba(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  const idx = (y * width + x) * 4;
  return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
}

function averageFrameLuma(data: Uint8ClampedArray, width: number, height: number): number {
  let sum = 0;
  let count = 0;
  for (let y = Math.floor(height * 0.15); y < Math.floor(height * 0.85); y += 16) {
    for (let x = Math.floor(width * 0.1); x < Math.floor(width * 0.9); x += 20) {
      sum += lumaRgba(data, width, x, y);
      count += 1;
    }
  }
  return count > 0 ? sum / count : 0;
}

function frameSceneDiff(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
): number {
  let diff = 0;
  let count = 0;
  for (let y = Math.floor(height * 0.25); y < Math.floor(height * 0.78); y += 16) {
    for (let x = Math.floor(width * 0.22); x < Math.floor(width * 0.78); x += 20) {
      diff += Math.abs(lumaRgba(a, width, x, y) - lumaRgba(b, width, x, y));
      count += 1;
    }
  }
  return count > 0 ? diff / count : 0;
}

interface CornerDef {
  corner: WatermarkPosition;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function buildOuterCorners(width: number, height: number): CornerDef[] {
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
  score: number;
}

function findShoofPillInRgbaFrame(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  c: CornerDef,
): PillCandidate | null {
  const minPillW = Math.max(15, Math.round(width * 0.044));
  const maxPillW = Math.round(width * 0.145);
  const minGapH = Math.max(3, Math.round(height * 0.012));
  const maxGapH = Math.max(12, Math.round(height * 0.052));

  const isBarWhite = (x: number, y: number): boolean => {
    const idx = (y * width + x) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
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

  for (let i = 0; i < bars.length; i++) {
    const top = bars[i];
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
          const lum = lumaRgba(data, width, rx, ry);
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
      if (maxTrans < 7 || avgTrans < 5.0 || darkFrac < 0.12) continue;
      if (leftRimHits < Math.ceil(interiorRows * 0.45) || rightRimHits < Math.ceil(interiorRows * 0.45)) continue;
      const capScore = (top.whiteFrac + bot.whiteFrac) / 2;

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

      const stackedTop = scriptWhite >= 10 ? scriptTopY : Math.max(1, top.y - Math.round(ph * 1.1));
      const cxPct = ((Math.min(px0, scriptMinX) + Math.max(px1, scriptMaxX)) / 2 / width) * 100;
      const cyPct = ((stackedTop + bot.y) / 2 / height) * 100;

      const cand: PillCandidate = {corner: c.corner, cxPct, cyPct, score};
      if (!best || cand.score > best.score) best = cand;
    }
  }

  return best;
}

/**
 * Analyzes 1..4 RGBA frames for the "شوف لايف / SHOOF.VIP" stacked white pill signature,
 * with tight outer-corner temporal edge persistence as fallback for dim overlays.
 */
export function analyzeCanvasWatermarkFrames(
  frames: Uint8ClampedArray[],
  width = SCAN_W,
  height = SCAN_H,
): WatermarkZone | null {
  if (frames.length < 1) return null;
  const n = frames.length;
  const corners = buildOuterCorners(width, height);

  // Stage 1: Exact SHOOF.VIP white-pill signature
  const pillHitsByCorner = new Map<WatermarkPosition, PillCandidate[]>();
  for (const c of corners) {
    const hits: PillCandidate[] = [];
    for (const data of frames) {
      const hit = findShoofPillInRgbaFrame(data, width, height, c);
      if (hit) hits.push(hit);
    }
    if (hits.length > 0) pillHitsByCorner.set(c.corner, hits);
  }

  const verifiedPills: Array<{corner: WatermarkPosition; cxPct: number; cyPct: number; confidence: number; score: number}> = [];
  for (const [corner, hits] of pillHitsByCorner.entries()) {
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
    const avgScore = bestCluster.reduce((a, b) => a + b.score, 0) / bestCluster.length;
    // Allow any crystal-clear SHOOF.VIP pill hit (score >= 265) to lock immediately even if frame 1 was an intro!
    if (bestCluster.length < 2 && avgScore < 265) continue;

    const avgCx = bestCluster.reduce((a, b) => a + b.cxPct, 0) / bestCluster.length;
    const avgCy = bestCluster.reduce((a, b) => a + b.cyPct, 0) / bestCluster.length;
    const totalScore = avgScore * bestCluster.length * (corner.startsWith('top-') ? 1.35 : 1.0);
    const confidence = bestCluster.length >= 2 ? 0.96 : 0.89;
    verifiedPills.push({corner, cxPct: avgCx, cyPct: avgCy, confidence, score: totalScore});
  }

  if (verifiedPills.length > 0) {
    verifiedPills.sort((a, b) => b.score - a.score);
    const win = verifiedPills[0];
    return buildFixedZoneAtCenter(win.corner, win.cxPct, win.cyPct, win.confidence, 'canvas-live');
  }

  // Stage 2: Tight outer-corner temporal edge fallback (strictly <= 0.78 confidence)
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
          const data = frames[f];
          const gx = Math.abs(lumaRgba(data, width, x + 1, y) - lumaRgba(data, width, x - 1, y));
          const gy = Math.abs(lumaRgba(data, width, x, y + 1) - lumaRgba(data, width, x, y - 1));
          const grad = gx + gy;
          const lum = lumaRgba(data, width, x, y);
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

    if (rawPixels.length < 16) continue;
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

    if (boxW < Math.max(12, Math.round(width * 0.03)) || boxW > rw * 0.92) continue;
    if (boxH < Math.max(6, Math.round(height * 0.025)) || boxH > rh * 0.88) continue;
    const density = rawPixels.length / Math.max(1, boxW * boxH);
    if (density < 0.038) continue;

    const rawAspect = boxW / Math.max(1, boxH);
    if (rawAspect < 0.9) continue;
    const aspectBoost = rawAspect >= 1.3 && rawAspect <= 2.9 ? 1.35 : 0.9;

    const cxPct = ((minX + maxX) / 2 / width) * 100;
    const cyPct = ((minY + maxY) / 2 / height) * 100;
    const strongSum = rawPixels.reduce((s, p) => s + p.weight, 0);
    const confidence = Math.min(0.78, 0.62 + rawPixels.length / 400);
    const zone = buildFixedZoneAtCenter(c.corner, cxPct, cyPct, confidence, 'canvas-live');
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

export function attachLiveWatermarkScanner(
  video: HTMLVideoElement,
  onDetected: (zone: WatermarkZone) => void,
): () => void {
  if (typeof document === 'undefined') return () => {};

  const canvas = document.createElement('canvas');
  canvas.width = SCAN_W;
  canvas.height = SCAN_H;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return () => {};

  let stopped = false;
  let tainted = false;
  let pillVerifiedCount = 0;
  let lastZone: WatermarkZone | null = null;
  let lastSampleAt = 0;
  let lastVideoTime = -999;
  let attempts = 0;
  const distinctFrames: Uint8ClampedArray[] = [];
  const pendingTimers: number[] = [];
  let intervalTimer: number | null = null;

  const clearPendingTimers = () => {
    while (pendingTimers.length > 0) {
      const id = pendingTimers.pop();
      if (id !== undefined) window.clearTimeout(id);
    }
  };

  const stopPolling = () => {
    if (intervalTimer !== null) {
      window.clearInterval(intervalTimer);
      intervalTimer = null;
    }
  };

  const emitIfBetter = (detected: WatermarkZone) => {
    const isStronger =
      !lastZone ||
      detected.confidence > lastZone.confidence ||
      (detected.confidence >= 0.88 && lastZone.confidence < 0.88);
    const cornerChanged = !lastZone || lastZone.corner !== detected.corner;
    const shiftedEnough =
      !lastZone ||
      Math.abs(lastZone.xPct - detected.xPct) >= 0.65 ||
      Math.abs(lastZone.yPct - detected.yPct) >= 0.65;

    // Never downgrade a verified SHOOF.VIP pill match with a weaker edge fallback
    if (lastZone && lastZone.confidence >= 0.88 && detected.confidence < 0.88) {
      return;
    }

    if (isStronger || (detected.confidence >= lastZone!.confidence - 0.02 && (cornerChanged || shiftedEnough))) {
      lastZone = detected;
      onDetected(detected);
    }
  };

  const startPolling = (periodMs: number) => {
    stopPolling();
    intervalTimer = window.setInterval(() => sampleOnce(false), periodMs);
  };

  const sampleOnce = (force: boolean) => {
    if (stopped || tainted) return;
    if (!force && pillVerifiedCount >= 2) {
      stopPolling();
      return;
    }
    if (!force && attempts >= 48) {
      stopPolling();
      return;
    }
    if (video.readyState < 2 || video.videoWidth < 200 || video.videoHeight < 120) return;

    const now = Date.now();
    if (!force && now - lastSampleAt < 420) return;

    const t = video.currentTime || 0;
    if (!force && video.paused && distinctFrames.length > 0) return;
    if (!force && pillVerifiedCount === 0 && attempts >= 8 && Math.abs(t - lastVideoTime) < 0.9) return;

    lastSampleAt = now;
    attempts += 1;

    let pixels: Uint8ClampedArray;
    try {
      ctx.drawImage(video, 0, 0, SCAN_W, SCAN_H);
      pixels = new Uint8ClampedArray(ctx.getImageData(0, 0, SCAN_W, SCAN_H).data);
    } catch {
      tainted = true;
      stopPolling();
      clearPendingTimers();
      return;
    }

    const avg = averageFrameLuma(pixels, SCAN_W, SCAN_H);
    if (avg <= 6 || avg >= 247) return;

    // Stage 1: ALWAYS run the exact SHOOF.VIP pill signature on the current frame immediately
    // (never delayed by scene-diff checks or intro frames!)
    const instantPill = analyzeCanvasWatermarkFrames([pixels], SCAN_W, SCAN_H);
    if (instantPill && instantPill.confidence >= 0.88) {
      if (lastZone && lastZone.corner === instantPill.corner && lastZone.confidence >= 0.88) {
        pillVerifiedCount += 1;
        // Refine center gently using average of verified pill hits
        emitIfBetter({...instantPill, confidence: 0.96});
      } else {
        pillVerifiedCount = 1;
        emitIfBetter(instantPill);
      }
      if (pillVerifiedCount >= 2) {
        stopPolling();
      } else {
        // Confirm once more quickly to lock exact 0.96 confidence
        startPolling(900);
      }
      lastVideoTime = t;
      return;
    }

    // Stage 2: Maintain a rolling window of up to 4 distinct frames for dim/semi-transparent overlays
    const isDistinct =
      distinctFrames.length === 0 ||
      frameSceneDiff(distinctFrames[distinctFrames.length - 1], pixels, SCAN_W, SCAN_H) >= 4;

    if (isDistinct) {
      lastVideoTime = t;
      distinctFrames.push(pixels);
      if (distinctFrames.length > 4) distinctFrames.shift();

      if (distinctFrames.length >= 2) {
        const fallback = analyzeCanvasWatermarkFrames(distinctFrames, SCAN_W, SCAN_H);
        if (fallback) {
          emitIfBetter(fallback);
        }
      }
    }

    // After fast initial burst (first 8 attempts), relax polling cadence so CPU stays tiny
    // while NEVER giving up during long logo-free intros!
    if (attempts === 8 && pillVerifiedCount === 0) {
      startPolling(1600);
    }
  };

  const scheduleBurst = (delaysMs: number[]) => {
    for (const d of delaysMs) {
      const id = window.setTimeout(() => sampleOnce(true), d);
      pendingTimers.push(id);
    }
  };

  // Start fast burst immediately if frame is already decoded
  startPolling(600);
  if (video.readyState >= 2) {
    scheduleBurst([40, 320, 850]);
  }

  const handleLoadedData = () => scheduleBurst([40, 320, 850]);
  const handleCanPlay = () => sampleOnce(true);
  const handlePlaying = () => scheduleBurst([80, 500, 1200]);
  const handleSeeked = () => {
    if (pillVerifiedCount < 2) {
      scheduleBurst([90, 450]);
      startPolling(750);
    } else {
      // Quick silent re-check after seek in case a stream stitches different corner segments
      scheduleBurst([180]);
    }
  };

  video.addEventListener('loadeddata', handleLoadedData);
  video.addEventListener('canplay', handleCanPlay);
  video.addEventListener('playing', handlePlaying);
  video.addEventListener('seeked', handleSeeked);

  return () => {
    stopped = true;
    stopPolling();
    clearPendingTimers();
    video.removeEventListener('loadeddata', handleLoadedData);
    video.removeEventListener('canplay', handleCanPlay);
    video.removeEventListener('playing', handlePlaying);
    video.removeEventListener('seeked', handleSeeked);
  };
}
