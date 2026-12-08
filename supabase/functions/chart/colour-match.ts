// colour-match.ts: thread colour matching (Lab, thread families, nearest
// thread), moved out of index.ts unchanged.

import { ciede2000 } from "./chartability.ts";

export type Raw = { id: string; n: string; f: string; hex: string };
export type Rgb = [number, number, number];
export type Shading = "none" | "light" | "medium" | "heavy";

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

export function dist(a: number[], b: number[]): number {
  const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

function srgbToLinearExact(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
// Whole-number channels (nearly every call) read a precomputed table: the
// same values, without a Math.pow per channel per pixel.
const LINEAR = Array.from({ length: 256 }, (_, i) => srgbToLinearExact(i));
export function srgbToLinear(c: number): number {
  return (c | 0) === c && c >= 0 && c <= 255 ? LINEAR[c] : srgbToLinearExact(c);
}

// Lab values for whole-number colours are remembered, so repeated colours
// (most of a flat illustration) are converted once.
const LAB_CACHE = new Map<number, [number, number, number]>();
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  if ((r | 0) === r && (g | 0) === g && (b | 0) === b && r >= 0 && g >= 0 && b >= 0 && r <= 255 && g <= 255 && b <= 255) {
    const key = (r << 16) | (g << 8) | b;
    const hit = LAB_CACHE.get(key);
    if (hit) return [hit[0], hit[1], hit[2]];
    const lab = rgbToLabExact(r, g, b);
    if (LAB_CACHE.size > 200000) LAB_CACHE.clear();
    LAB_CACHE.set(key, lab);
    return [lab[0], lab[1], lab[2]];
  }
  return rgbToLabExact(r, g, b);
}

function rgbToLabExact(r: number, g: number, b: number): [number, number, number] {
  const rl = srgbToLinear(r), gl = srgbToLinear(g), bl = srgbToLinear(b);
  let x = rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375;
  let y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750;
  let z = rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041;
  x /= 0.95047; y /= 1.0; z /= 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : (903.3 * t + 16) / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labDistSq(a: [number, number, number], b: [number, number, number]): number {
  const dl = a[0] - b[0], da = a[1] - b[1], db = a[2] - b[2];
  return dl * dl + da * da + db * db;
}


// A cluster colour carries its sample population so merges can weight by it.
export type ClusterColour = { rgb: Rgb; population: number; protected?: boolean };

// Same principle boxRepresentativeColour already relies on (median-cut box
// summarisation): averaging two colours in raw RGB only makes sense when
// they are noise either side of ONE true colour. Force two perceptually
// DISTANT colours together and the average is a hue that exists nowhere in
// the source -- a phantom. enforceColourCeiling below has no choice but to
// keep merging until it hits the user's requested ceiling, so under a tight
// budget it eventually has nothing left to merge but genuinely unrelated
// colours (a green pea pod, a pink radish, off-white paper). Measured on a
// real upload: DMC matched the resulting phantom to 3042 Antique Violet Lt
// -- a lilac thread nowhere in the source image -- while the real green
// content had no thread at all. Same root cause and same fix as the
// existing box-fusion guard, just applied at the stage that was actually
// inventing the colour.
export const CEILING_FUSION_DE = 25;

export function weightedMergePair(a: ClusterColour, b: ClusterColour): ClusterColour {
  const wa = Math.max(1, a.population);
  const wb = Math.max(1, b.population);
  const total = wa + wb;
  const isProtected = a.protected || b.protected;
  const dE = ciede2000(rgbToLab(a.rgb[0], a.rgb[1], a.rgb[2]), rgbToLab(b.rgb[0], b.rgb[1], b.rgb[2]));
  if (dE > CEILING_FUSION_DE) {
    const dominant = wa >= wb ? a : b;
    return { rgb: [...dominant.rgb] as Rgb, population: a.population + b.population, protected: isProtected };
  }
  return {
    rgb: [
      Math.round((a.rgb[0] * wa + b.rgb[0] * wb) / total),
      Math.round((a.rgb[1] * wa + b.rgb[1] * wb) / total),
      Math.round((a.rgb[2] * wa + b.rgb[2] * wb) / total),
    ],
    population: a.population + b.population,
    protected: isProtected,
  };
}

// Population-ratio gate: a small, isolated cluster (e.g. a thin feature like
// a lime wedge) sitting close in Lab space to a much larger dominant cluster
// (e.g. surrounding liquid) must NOT be swallowed by it purely because the
// colours are perceptually similar. We only let a lopsided merge through when
// the two colours are near-identical (a true duplicate, e.g. background white
// absorbing a stray near-white cluster) — that always merges regardless of
// population skew. Values picked from simulation against realistic raw-cluster
// populations: 8x is comfortably below the ~30:1 ratio that was erasing real
// small features, comfortably above normal same-surface population variance
// (e.g. navy rim vs navy stem, ~2:1).
export const MERGE_RATIO_GATE = 8;
export const MERGE_NEAR_IDENTICAL_FRACTION = 0.25;
// Spatial-coherence gate: a raw cluster that forms a real, spatially compact
// patch (not scattered noise) — e.g. a highlight stripe, a shadow swoosh —
// shouldn't be folded into a Lab-close neighbour just because the colours
// are similar. Floor picked from real largestComponent measurements this
// session: genuine surface clusters on a clean flat image measured ~10-126,
// noise/antialiasing fragments measured ~2-9.
export const SPATIAL_PROTECT_MIN_COMPONENT = 8;

export function mergeSimilarClusters(
  colours: ClusterColour[],
  threshold: number,
  rawSpatial?: Array<{ largestComponent: number }>,
): ClusterColour[] {
  if (threshold <= 0 || colours.length < 2) return colours.map(c => ({ rgb: [...c.rgb] as Rgb, population: c.population, protected: c.protected }));
  const remaining: ClusterColour[] = colours.map(c => ({ rgb: [...c.rgb] as Rgb, population: c.population, protected: c.protected }));
  let labs: [number, number, number][] = remaining.map(c => rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2]));
  // Lineage tracking: which original raw-cluster rgb/population/spatial
  // entries fed into each surviving merged entry. Logged at the end for
  // diagnostics, and also used live below to compute each evolving cluster's
  // spatial-compactness (max largestComponent among its contributors) for
  // the spatial-coherence gate — does NOT otherwise affect bestI/bestJ
  // selection, threshold, or the ratio gate.
  let lineage: Array<Array<{ rgb: Rgb; population: number; largestComponent: number }>> =
    colours.map((c, i) => [{ rgb: c.rgb, population: c.population, largestComponent: rawSpatial?.[i]?.largestComponent ?? 0 }]);
  const blockedByRatio: Array<{ popA: number; popB: number; labDistSq: number; ratio: number }> = [];
  const blockedBySpatial: Array<{ popA: number; popB: number; labDistSq: number; spatialA: number; spatialB: number }> = [];
  while (remaining.length > 1) {
    let bestI = -1, bestJ = -1, bestD = Infinity;
    let blockedThisRound: { popA: number; popB: number; labDistSq: number; ratio: number } | null = null;
    let blockedSpatialThisRound: { popA: number; popB: number; labDistSq: number; spatialA: number; spatialB: number } | null = null;
    for (let i = 0; i < remaining.length; i++) {
      for (let j = i + 1; j < remaining.length; j++) {
        const d = labDistSq(labs[i], labs[j]);
        if (d >= threshold) continue;
        const popA = remaining[i].population, popB = remaining[j].population;
        const ratio = Math.max(popA, popB) / Math.max(1, Math.min(popA, popB));
        const nearIdentical = d <= threshold * MERGE_NEAR_IDENTICAL_FRACTION;
        if (ratio > MERGE_RATIO_GATE && !nearIdentical) {
          if (!blockedThisRound || ratio > blockedThisRound.ratio) {
            blockedThisRound = { popA, popB, labDistSq: Math.round(d), ratio: Math.round(ratio * 10) / 10 };
          }
          continue;
        }
        const spatialA = Math.max(0, ...lineage[i].map(e => e.largestComponent));
        const spatialB = Math.max(0, ...lineage[j].map(e => e.largestComponent));
        if (!nearIdentical && spatialA >= SPATIAL_PROTECT_MIN_COMPONENT && spatialB >= SPATIAL_PROTECT_MIN_COMPONENT) {
          if (!blockedSpatialThisRound || Math.min(spatialA, spatialB) > Math.min(blockedSpatialThisRound.spatialA, blockedSpatialThisRound.spatialB)) {
            blockedSpatialThisRound = { popA, popB, labDistSq: Math.round(d), spatialA, spatialB };
          }
          continue;
        }
        if (d < bestD) { bestD = d; bestI = i; bestJ = j; }
      }
    }
    if (bestI < 0) {
      if (blockedThisRound) blockedByRatio.push(blockedThisRound);
      if (blockedSpatialThisRound) blockedBySpatial.push(blockedSpatialThisRound);
      break;
    }
    const merged = weightedMergePair(remaining[bestI], remaining[bestJ]);
    const mergedLineage = lineage[bestJ].concat(lineage[bestI]);
    remaining.splice(bestJ, 1);
    remaining.splice(bestI, 1);
    remaining.push(merged);
    lineage.splice(bestJ, 1);
    lineage.splice(bestI, 1);
    lineage.push(mergedLineage);
    labs = remaining.map(c => rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2]));
  }
  if (blockedByRatio.length) {
    console.log("mergeSimilarClusters blockedByRatio", blockedByRatio);
  }
  if (blockedBySpatial.length) {
    console.log("mergeSimilarClusters blockedBySpatial", blockedBySpatial);
  }
  console.log("mergeSimilarClusters lineage", remaining.map((c, i) => ({
    finalRgb: c.rgb,
    finalPopulation: c.population,
    contributingRawClusters: lineage[i],
  })));
  return remaining;
}

export function enforceColourCeiling(colours: ClusterColour[], ceiling: number): ClusterColour[] {
  if (colours.length <= ceiling) return colours.map(c => ({ rgb: [...c.rgb] as Rgb, population: c.population, protected: c.protected }));
  const remaining: ClusterColour[] = colours.map(c => ({ rgb: [...c.rgb] as Rgb, population: c.population, protected: c.protected }));
  let labs = remaining.map(c => rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2]));
  while (remaining.length > ceiling) {
    // A reserved vivid/dark-neutral cluster (see reserveVividColours /
    // reserveDarkNeutrals) must survive this reduction whenever the ceiling
    // leaves room, the same guarantee near-white already has through the
    // later palette-merge passes. Once only protected entries stand between
    // remaining.length and ceiling, there is no room left to avoid them --
    // the ceiling is a hard cap the user explicitly set, so it is still
    // honoured, just as a last resort rather than a first one.
    const protectedCount = remaining.filter(c => c.protected).length;
    const mustTouchProtected = remaining.length - protectedCount <= ceiling;
    let bestI = -1, bestJ = -1, bestScore = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      for (let j = i + 1; j < remaining.length; j++) {
        if (!mustTouchProtected && (remaining[i].protected || remaining[j].protected)) continue;
        const d = labDistSq(labs[i], labs[j]);
        const popA = remaining[i].population, popB = remaining[j].population;
        const ratio = Math.max(popA, popB) / Math.max(1, Math.min(popA, popB));
        // Soft penalty only — the ceiling is a hard cap so we must always
        // complete the reduction, but we bias toward merging similarly-sized
        // clusters over crushing a small distinct one into a giant one.
        const score = d * (1 + Math.log2(Math.min(ratio, 64)));
        if (score < bestScore) { bestScore = score; bestI = i; bestJ = j; }
      }
    }
    if (bestI < 0) break; // every remaining pair protected and not forced -- stop rather than loop
    const merged = weightedMergePair(remaining[bestI], remaining[bestJ]);
    remaining.splice(bestJ, 1);
    remaining.splice(bestI, 1);
    remaining.push(merged);
    labs.splice(bestJ, 1);
    labs.splice(bestI, 1);
    labs.push(rgbToLab(merged.rgb[0], merged.rgb[1], merged.rgb[2]));
  }
  console.log("enforceColourCeiling:", JSON.stringify({
    ceiling, kept: remaining.length,
    protectedSurvived: remaining.filter(c => c.protected).length,
  }));
  return remaining;
}


// Cache Lab conversions per palette array so we don't re-convert on every
// nearest-colour lookup. WeakMap key = the Rgb[] array reference.
export const labCache = new WeakMap<Rgb[], [number, number, number][]>();
export function getLabs(colours: Rgb[]): [number, number, number][] {
  let lab = labCache.get(colours);
  if (!lab) {
    lab = colours.map((c) => rgbToLab(c[0], c[1], c[2]));
    labCache.set(colours, lab);
  }
  return lab;
}

export function nearestRgbIndex(rgb: Rgb, colours: Rgb[]): number {
  const labs = getLabs(colours);
  const target = rgbToLab(rgb[0], rgb[1], rgb[2]);
  let best = 0, bestD = Infinity;
  for (let i = 0; i < labs.length; i++) {
    const d = labDistSq(target, labs[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Chroma of a Lab colour -- how far it is from neutral grey. */
export function labChroma(l: [number, number, number]): number {
  return Math.sqrt(l[1] * l[1] + l[2] * l[2]);
}
/** Hue angle in degrees. */
export function labHue(l: [number, number, number]): number {
  const d = Math.atan2(l[2], l[1]) * 180 / Math.PI;
  return d < 0 ? d + 360 : d;
}
/** Smallest absolute angle between two hues, 0..180. */
export function hueDelta(a: number, b: number): number {
  return Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);
}

/**
 * Perceptual weights for thread matching. Plain Euclidean Lab treats a hue
 * error and a lightness error as equally costly; for needlepoint they are not.
 * A slightly-too-light green still reads as green fabric. A grey does not.
 */
export const THREAD_HUE_WEIGHT = 2.8;
export const THREAD_CHROMA_WEIGHT = 0.7;
/** Below this source chroma there is no meaningful hue to preserve. */
export const THREAD_HUE_RAMP_START = 2;
/** ...and by this chroma the hue weight is applied in full. */
export const THREAD_HUE_RAMP_END = 8;

/**
 * Distance between a source colour and a candidate thread, in cylindrical Lab
 * (lightness / chroma / hue) so each axis can carry its own weight.
 *
 * The hue weight ramps in with the SOURCE's chroma: a near-neutral source has
 * no real hue, so weighting its hue error would push greys toward arbitrary
 * colours. A hard chroma cutoff was tried first and is why flat fabric came out
 * speckled -- pixels either side of the cutoff went to different colour
 * families. A ramp has no cliff, so neighbouring pixels always resolve
 * consistently.
 */
export function weightedThreadDistance(src: [number, number, number], thread: [number, number, number]): number {
  const dL = src[0] - thread[0];
  const srcC = Math.sqrt(src[1] * src[1] + src[2] * src[2]);
  const thrC = Math.sqrt(thread[1] * thread[1] + thread[2] * thread[2]);
  const dC = srcC - thrC;
  const srcH = Math.atan2(src[2], src[1]);
  const thrH = Math.atan2(thread[2], thread[1]);
  let dh = srcH - thrH;
  while (dh > Math.PI) dh -= 2 * Math.PI;
  while (dh < -Math.PI) dh += 2 * Math.PI;
  // Chord length of the hue difference, scaled by how colourful both are.
  const dH = 2 * Math.sqrt(Math.max(srcC * thrC, 0)) * Math.sin(dh / 2);
  const ramp = Math.min(1, Math.max(0, (srcC - THREAD_HUE_RAMP_START) / (THREAD_HUE_RAMP_END - THREAD_HUE_RAMP_START)));
  const hueW = 1 + (THREAD_HUE_WEIGHT - 1) * ramp;
  return dL * dL + Math.pow(THREAD_CHROMA_WEIGHT * dC, 2) + Math.pow(hueW * dH, 2);
}

/**
 * Appletons (and DMC) ship as colour CARDS -- families of ~7-9 shades running
 * light to dark at a consistent hue. Matching each cluster independently
 * against all 420 threads throws that structure away and lets lightness
 * outvote hue, which is how a green fabric ends up stitched in greys.
 *
 * So: choose the FAMILY by hue, then the SHADE within it by lightness.
 */
export interface ThreadFamily { name: string; idx: number[]; meanHue: number | null; meanChroma: number }
export let familyCache: { key: number; fams: ThreadFamily[] } | null = null;

export function buildFamilies(palette: Raw[], palRgb: Rgb[]): ThreadFamily[] {
  if (familyCache && familyCache.key === palette.length) return familyCache.fams;
  const byName = new Map<string, number[]>();
  for (let i = 0; i < palette.length; i++) {
    const f = palette[i].f ?? "Other";
    const list = byName.get(f);
    if (list) list.push(i); else byName.set(f, [i]);
  }
  const fams: ThreadFamily[] = [];
  for (const [name, idx] of byName) {
    let x = 0, y = 0, cSum = 0, n = 0;
    for (const i of idx) {
      const l = rgbToLab(palRgb[i][0], palRgb[i][1], palRgb[i][2]);
      const c = Math.sqrt(l[1] * l[1] + l[2] * l[2]);
      cSum += c;
      if (c > 3) { const h = Math.atan2(l[2], l[1]); x += Math.cos(h); y += Math.sin(h); n++; }
    }
    fams.push({
      name, idx,
      meanHue: n > 0 ? (Math.atan2(y, x) * 180 / Math.PI + 360) % 360 : null,
      meanChroma: cSum / idx.length,
    });
  }
  familyCache = { key: palette.length, fams };
  return fams;
}

/**
 * Family-aware thread choice. `used` carries threads already claimed, so a
 * second cluster of the same colour takes the NEXT shade of the same card
 * rather than duplicating -- which is where tonal range comes from.
 */
export function pickThreadInFamily(
  rgb: Rgb, palette: Raw[], palRgb: Rgb[], used: Set<number>,
): number {
  const fams = buildFamilies(palette, palRgb);
  const sl = rgbToLab(rgb[0], rgb[1], rgb[2]);
  const sc = Math.sqrt(sl[1] * sl[1] + sl[2] * sl[2]);
  const sh = (Math.atan2(sl[2], sl[1]) * 180 / Math.PI + 360) % 360;
  let best: ThreadFamily | null = null, bestScore = Infinity;
  for (const f of fams) {
    let score: number;
    if (sc < 3.5) {
      // Genuinely neutral source -- only a neutral family can serve it.
      if (f.meanChroma > 8) continue;
      score = Math.abs(f.meanChroma - sc) * 2;
    } else {
      if (f.meanHue === null) continue;
      const dh = Math.abs(((sh - f.meanHue + 180) % 360 + 360) % 360 - 180);
      score = dh + Math.abs(f.meanChroma - sc) * 0.35;
    }
    // Penalise a family that cannot reach this lightness at all.
    let lo = Infinity, hi = -Infinity;
    for (const i of f.idx) {
      const L = rgbToLab(palRgb[i][0], palRgb[i][1], palRgb[i][2])[0];
      if (L < lo) lo = L;
      if (L > hi) hi = L;
    }
    // The penalty grows with the size of the miss. A flat penalty let pure
    // black (L 0) score better on the Bright White card than on Charcoal.
    const lightnessGap = Math.max(lo - 14 - sl[0], sl[0] - (hi + 14), 0);
    if (lightnessGap > 0) score += 25 + 2 * lightnessGap;
    if (score < bestScore) { bestScore = score; best = f; }
  }
  if (!best) return nearestPaletteIndex(rgb, palRgb);
  const shadeCost = (i: number): number => {
    const l = rgbToLab(palRgb[i][0], palRgb[i][1], palRgb[i][2]);
    const c = Math.sqrt(l[1] * l[1] + l[2] * l[2]);
    return (l[0] - sl[0]) * (l[0] - sl[0]) + 0.25 * (c - sc) * (c - sc);
  };
  const unused = best.idx.filter((i) => !used.has(i));
  const pool = unused.length ? unused : best.idx;
  let pick = pool[0];
  let pickCost = Infinity;
  for (const i of pool) { const c = shadeCost(i); if (c < pickCost) { pickCost = c; pick = i; } }
  // A fresh shade is only worth having if it is nearly as good. Otherwise a
  // pale shadow takes whatever is left in the family, which can be the darkest.
  for (const i of best.idx) {
    if (Math.sqrt(shadeCost(i)) + UNUSED_SHADE_MARGIN < Math.sqrt(pickCost)) { pickCost = shadeCost(i); pick = i; }
  }
  return keepNeutral(sl, keepHue(sl, pick, palRgb), palRgb);
}

/** A greyish source colour (a grey dog) takes a grey thread, not a brown one. */
export function keepNeutral(sl: [number, number, number], pick: number, palRgb: Rgb[]): number {
  const labs = getLabs(palRgb);
  if (Math.hypot(sl[1], sl[2]) >= NEUTRAL_SOURCE_CHROMA) return pick;
  if (Math.hypot(labs[pick][1], labs[pick][2]) < NEUTRAL_THREAD_CHROMA) return pick;
  let best = pick;
  let bestD = ciede2000(sl, labs[pick]) + NEUTRAL_PREFERENCE_DE;
  for (let i = 0; i < labs.length; i++) {
    if (Math.hypot(labs[i][1], labs[i][2]) >= NEUTRAL_THREAD_CHROMA) continue;
    const d = ciede2000(sl, labs[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export const NEUTRAL_SOURCE_CHROMA = 10;
export const NEUTRAL_THREAD_CHROMA = 8;
export const KEEP_HUE_DEGREES = 25;
export const KEEP_HUE_MIN_GAIN = 3;
export const SEGMENT_HUE_DEGREES = 12;
export const NEUTRAL_MAX_LIGHTNESS_GAP = 15;
export const NEUTRAL_PREFERENCE_DE = 4;
export const UNUSED_SHADE_MARGIN = 10;

export function isNeutralHex(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const l = rgbToLab(n >> 16, (n >> 8) & 255, n & 255);
  return Math.hypot(l[1], l[2]) < NEUTRAL_THREAD_CHROMA;
}

/**
 * A card chosen by hue may hold no shade as soft as the source, which turned
 * sage into strong olive or flat grey. Swap to the closest thread of the same
 * hue anywhere in the range, but only when it is clearly closer.
 */
export function keepHue(sl: [number, number, number], pick: number, palRgb: Rgb[]): number {
  if (Math.hypot(sl[1], sl[2]) < NEUTRAL_SOURCE_CHROMA) return pick;
  const labs = getLabs(palRgb);
  const sh = Math.atan2(sl[2], sl[1]);
  let best = pick;
  let bestD = ciede2000(sl, labs[pick]) - KEEP_HUE_MIN_GAIN;
  for (let i = 0; i < labs.length; i++) {
    if (Math.hypot(labs[i][1], labs[i][2]) < NEUTRAL_THREAD_CHROMA) continue;
    const dh = Math.abs(Math.atan2(Math.sin(Math.atan2(labs[i][2], labs[i][1]) - sh), Math.cos(Math.atan2(labs[i][2], labs[i][1]) - sh)));
    if (dh * 180 / Math.PI > KEEP_HUE_DEGREES) continue;
    const d = ciede2000(sl, labs[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export function nearestPaletteIndex(rgb: Rgb, palRgb: Rgb[], exclude?: Set<number>): number {
  const labs = getLabs(palRgb);
  const target = rgbToLab(rgb[0], rgb[1], rgb[2]);
  let best = -1, bestD = Infinity;
  for (let i = 0; i < labs.length; i++) {
    if (exclude?.has(i)) continue;
    const d = weightedThreadDistance(target, labs[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best >= 0 ? best : nearestRgbIndex(rgb, palRgb);
}
