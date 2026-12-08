// image-ops.ts: moved out of index.ts unchanged.

import { decode, Image } from "https://deno.land/x/imagescript@1.2.17/mod.ts";
import { isPlainWhite } from "./palette-derivation.ts";
import { rgbToLab, labDistSq } from "./colour-match.ts";

// Edge-preserving downsample. Pass 1 computes the box's flat mean and caches
// per-pixel RGB+Lab. Pass 2 seeds a second centroid as the pixel furthest from
// the mean in Lab, then runs 2 iterations of 2-means assignment. If both
// resulting clusters are non-trivial (smaller cluster has >=3 pixels AND >=8%
// of the box), we treat the smaller cluster as a real thin feature passing
// through the box (outline, line, edge) and emit its centroid — preventing
// dilution of 1-2px features into the surrounding background. Otherwise we
// emit the overall flat mean exactly as the prior implementation did.
export const FAR_MIN_COUNT = 3;          // absolute minimum minority-cluster pixel count
export const FAR_MIN_FRACTION = 0.05;    // minority must be >= 5% of box pixels
export const BACKGROUND_MINORITY_MIN_COUNT = 2;     // against background, still require >=2px (reject single stray AA pixels)
export const BACKGROUND_MINORITY_MIN_DIST_SQ = 150; // and a real Lab-distance from pure white (reject faint blend noise)
export const WHITE_MINORITY_MIN_COUNT = 2;          // mirror case: a confidently-white minority against a non-white majority
export const GENERAL_MINORITY_MIN_COUNT = 2;        // a genuinely distinct (non-white) colour minority against a non-white majority
export const GENERAL_MINORITY_MIN_DIST_SQ = 900;    // must be genuinely high-contrast from the majority (~30 Lab units); excludes diffuse glass highlights/gradients (~800 distSq), preserves real distinct boundaries like lime rind vs liquid (~1000+ distSq)
export const WHITE_LAB = rgbToLab(255, 255, 255);

export function smoothRgb(sourceRgb: Uint8Array, width: number, height: number, radius: number, whiteFloor: number): Uint8Array {
  if (radius <= 0) return sourceRgb;
  const out = new Uint8Array(sourceRgb.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      const cr = sourceRgb[offset], cg = sourceRgb[offset + 1], cb = sourceRgb[offset + 2];
      if (isPlainWhite(cr, cg, cb, whiteFloor)) {
        out[offset] = 255; out[offset + 1] = 255; out[offset + 2] = 255;
        continue;
      }
      let r = 0, g = 0, b = 0, count = 0;
      for (let yy = Math.max(0, y - radius); yy <= Math.min(height - 1, y + radius); yy++) {
        for (let xx = Math.max(0, x - radius); xx <= Math.min(width - 1, x + radius); xx++) {
          const sampleOffset = (yy * width + xx) * 3;
          const sr = sourceRgb[sampleOffset], sg = sourceRgb[sampleOffset + 1], sb = sourceRgb[sampleOffset + 2];
          if (isPlainWhite(sr, sg, sb, whiteFloor)) continue;
          r += sr; g += sg; b += sb; count++;
        }
      }
      out[offset] = count ? Math.round(r / count) : cr;
      out[offset + 1] = count ? Math.round(g / count) : cg;
      out[offset + 2] = count ? Math.round(b / count) : cb;
    }
  }
  return out;
}

export async function decodeImage(imageUrl: string): Promise<Image> {
  let bytes: Uint8Array;
  if (imageUrl.startsWith("data:")) {
    const comma = imageUrl.indexOf(",");
    const b64 = imageUrl.slice(comma + 1);
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    const r = await fetch(imageUrl);
    if (!r.ok) throw new Error(`Failed to fetch imageUrl (${r.status})`);
    bytes = new Uint8Array(await r.arrayBuffer());
  }
  const img = await decode(bytes);
  if (Array.isArray(img)) return img[0] as Image;
  return img as Image;
}

export function areaAverageResize(src: Image, rw: number, rh: number): Image {
  const sw = src.width;
  const sh = src.height;
  const out = new Image(rw, rh);
  // Mirror-symmetric source binning. The old inline floor-partition gave an
  // output column and its mirror partner source boxes offset by one pixel in
  // the same direction -- measured as ALL 78 of 78 columns mismatched for a
  // 1024px source resized to 78 cells. At ~13 source px per cell a consistent
  // 1px bias is enough to flip coverage across the 50% vote threshold at
  // different phases on the left and right edge of a symmetric shape, which
  // is what produced the reported "symmetrical steps" staircase defect on a
  // star (edges stepping at the same rate but permanently one row out of
  // phase). Same bug class as the vote-window fix (audit A2c); this is the
  // second, independent copy of it. Forced to satisfy b[n-k] === len - b[k]
  // exactly, so binning is mirror-exact by construction. Monotonic and
  // exactly covering; the only residual is the centre pair when the cell
  // count is even and the source dimension odd, which is geometric (an odd
  // pixel cannot split between two cells), not algorithmic.
  const symmetricResizeBounds = (cells: number, len: number): Int32Array => {
    const b = new Int32Array(cells + 1);
    for (let k = 0; k <= cells; k++) b[k] = Math.floor((k * len) / cells);
    for (let k = 0; k <= cells; k++) if (k < cells - k) b[cells - k] = len - b[k];
    return b;
  };
  const makeScratch = (m: number) => ({
    length: m,
    pxR: new Float64Array(m), pxG: new Float64Array(m), pxB: new Float64Array(m), pxA: new Float64Array(m),
    pxL: new Float64Array(m), pxLa: new Float64Array(m), pxLb: new Float64Array(m),
  });
  let scratch = makeScratch(256);
  const rxBound = symmetricResizeBounds(rw, sw);
  const ryBound = symmetricResizeBounds(rh, sh);
  for (let oy = 0; oy < rh; oy++) {
    // Clamped so that when the chart has more stitches than the picture has
    // pixels (enlarging), every box still holds at least one real pixel --
    // unclamped, the last row/column pointed one pixel past the edge and the
    // whole chart failed.
    const sy0 = Math.min(ryBound[oy], sh - 1);
    const sy1 = Math.min(sh, Math.max(sy0 + 1, ryBound[oy + 1]));
    for (let ox = 0; ox < rw; ox++) {
      const sx0 = Math.min(rxBound[ox], sw - 1);
      const sx1 = Math.min(sw, Math.max(sx0 + 1, rxBound[ox + 1]));
      const boxW = sx1 - sx0;
      const boxH = sy1 - sy0;
      const n = boxW * boxH;

      // Pass 1: flat mean + cache per-pixel RGB/A and Lab, in buffers reused
      // across boxes (only the first n entries are read).
      if (scratch.length < n) scratch = makeScratch(n);
      const { pxR, pxG, pxB, pxA, pxL, pxLa, pxLb } = scratch;
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      let i = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const px = src.getPixelAt(sx + 1, sy + 1);
          const pr = (px >>> 24) & 0xff;
          const pg = (px >>> 16) & 0xff;
          const pb = (px >>> 8) & 0xff;
          const pa = px & 0xff;
          pxR[i] = pr; pxG[i] = pg; pxB[i] = pb; pxA[i] = pa;
          const lab = rgbToLab(pr, pg, pb);
          pxL[i] = lab[0]; pxLa[i] = lab[1]; pxLb[i] = lab[2];
          rSum += pr; gSum += pg; bSum += pb; aSum += pa;
          i++;
        }
      }
      const meanR = rSum / n;
      const meanG = gSum / n;
      const meanB = bSum / n;
      const meanA = aSum / n;
      const meanLab = rgbToLab(meanR, meanG, meanB);

      // Seed centroid A = flat mean (in Lab). Seed centroid B = the pixel
      // furthest from A in Lab space.
      let aL = meanLab[0], aA = meanLab[1], aB = meanLab[2];
      let bIdx = 0;
      let bestD = -1;
      for (let k = 0; k < n; k++) {
        const dl = pxL[k] - aL, da = pxLa[k] - aA, db = pxLb[k] - aB;
        const d = dl * dl + da * da + db * db;
        if (d > bestD) { bestD = d; bIdx = k; }
      }
      let bL = pxL[bIdx], bA = pxLa[bIdx], bB = pxLb[bIdx];
      let cAr = 0, cAg = 0, cAb = 0, cAa = 0, cAn = 0;
      let cBr = 0, cBg = 0, cBb = 0, cBa = 0, cBn = 0;

      // 2 iterations of assignment + centroid recompute.
      for (let iter = 0; iter < 2; iter++) {
        cAr = 0; cAg = 0; cAb = 0; cAa = 0; cAn = 0;
        cBr = 0; cBg = 0; cBb = 0; cBa = 0; cBn = 0;
        let sumAL = 0, sumAa = 0, sumAb = 0;
        let sumBL = 0, sumBa = 0, sumBb = 0;
        for (let k = 0; k < n; k++) {
          const dlA = pxL[k] - aL, daA = pxLa[k] - aA, dbA = pxLb[k] - aB;
          const dA = dlA * dlA + daA * daA + dbA * dbA;
          const dlB = pxL[k] - bL, daB = pxLa[k] - bA, dbB = pxLb[k] - bB;
          const dB = dlB * dlB + daB * daB + dbB * dbB;
          if (dA <= dB) {
            cAr += pxR[k]; cAg += pxG[k]; cAb += pxB[k]; cAa += pxA[k]; cAn++;
            sumAL += pxL[k]; sumAa += pxLa[k]; sumAb += pxLb[k];
          } else {
            cBr += pxR[k]; cBg += pxG[k]; cBb += pxB[k]; cBa += pxA[k]; cBn++;
            sumBL += pxL[k]; sumBa += pxLa[k]; sumBb += pxLb[k];
          }
        }
        if (cAn > 0) { aL = sumAL / cAn; aA = sumAa / cAn; aB = sumAb / cAn; }
        if (cBn > 0) { bL = sumBL / cBn; bA = sumBa / cBn; bB = sumBb / cBn; }
      }

      // Decide. Smaller cluster = minority. If both clusters are non-trivial,
      // emit minority's RGB centroid; else fall back to overall mean.
      //
      // Against a background-white-dominated box, drop the size gate down to
      // "exists at all" (minN >= 1): there is no flat-fill risk to weigh
      // against here, since the only alternative to preserving a real sliver
      // of foreground is erasing it to blank page — which is exactly what
      // was dissolving thin stems and diagonal silhouette edges. Away from
      // background (i.e. inside a filled region, between two design
      // colours), keep the original conservative gate so we don't
      // manufacture noise out of ordinary anti-aliasing/shading variation.
      const minN = Math.min(cAn, cBn);
      const majorityIsA = cAn >= cBn;
      const majorN = majorityIsA ? cAn : cBn;
      const majorR = majorN > 0 ? (majorityIsA ? cAr : cBr) / majorN : meanR;
      const majorG = majorN > 0 ? (majorityIsA ? cAg : cBg) / majorN : meanG;
      const majorB = majorN > 0 ? (majorityIsA ? cAb : cBb) / majorN : meanB;
      const majorityIsBackground = isPlainWhite(majorR, majorG, majorB, 235);
      const minorR = minN > 0 ? (majorityIsA ? cBr : cAr) / minN : meanR;
      const minorG = minN > 0 ? (majorityIsA ? cBg : cAg) / minN : meanG;
      const minorB = minN > 0 ? (majorityIsA ? cBb : cAb) / minN : meanB;
      const minorityDistFromWhiteSq = labDistSq(rgbToLab(minorR, minorG, minorB), WHITE_LAB);
      // Symmetric case: a confidently-white minority (salt grains, pith
      // lines, a highlight stroke) running through a non-white majority
      // (the rim, the lime flesh, the stem) gets the same small-count
      // relaxation — mirror image of the background case above. Previously
      // this was still gated by the conservative 3px/5% rule, which is why
      // salt-rim detail wasn't surviving resize at all.
      const minorityIsWhite = isPlainWhite(minorR, minorG, minorB, 235);
      // General case: neither side is background or white — e.g. a second
      // stem tone, a glass highlight/shadow swoosh. Can't relax this
      // unconditionally (that reintroduces ordinary anti-aliasing/gradient
      // drift as fake "features" — the exact failure mode the original
      // conservative gate existed to prevent). Relax only when the minority
      // is a genuinely distinct colour from the local majority (a real
      // deliberate boundary, not a smooth blend), mirroring the
      // distance-from-white pattern above but measured against the
      // majority colour instead of pure white. Starting threshold — verify
      // against real colourDistSq values from postCeilingClusters/lineage
      // on the next test rather than assuming it's tuned correctly.
      const colourDistSq = labDistSq(rgbToLab(minorR, minorG, minorB), rgbToLab(majorR, majorG, majorB));
      const isDistinctColour = colourDistSq >= GENERAL_MINORITY_MIN_DIST_SQ;
      // "Light-on-light" guard: a near-white minority against a LIGHT
      // majority (e.g. a subtle reflection/highlight pixel inside the olive
      // liquid fill, avg RGB > 150) is almost certainly a gradient artifact,
      // not a real structural feature like a salt bead or pith line.
      // Those real features appear against DARK majorities (glass rim L≈37,
      // lime rind L≈37). Fall through to the conservative gate for the
      // light-on-light case so gradient highlights get absorbed into the
      // surrounding flat fill rather than leaking through as visible stitches.
      const majorityIsLight = (majorR + majorG + majorB) > 450;
      const lightOnLight = minorityIsWhite && majorityIsLight;
      // For very dark minority pixels against background (e.g. glass wall,
      // stem, lime rind — Lab distSq from white ≥ 3000), allow a single
      // pixel to survive: these are genuine thin-outline boundary stitches.
      // For lighter colours (olive liquid, lime flesh — distSq < 3000),
      // keep the conservative 2-pixel gate to avoid boundary noise.
      const isDarkOutlineColour = minorityDistFromWhiteSq >= 3000;
      const bgMinCount = isDarkOutlineColour ? 1 : BACKGROUND_MINORITY_MIN_COUNT;
      const minorityQualifies = majorityIsBackground
        ? (minN >= bgMinCount && minorityDistFromWhiteSq >= BACKGROUND_MINORITY_MIN_DIST_SQ)
        : lightOnLight
          ? (minN >= FAR_MIN_COUNT && minN >= n * FAR_MIN_FRACTION)
          : (minorityIsWhite && !majorityIsBackground)
            ? minN >= WHITE_MINORITY_MIN_COUNT
            : isDistinctColour
              ? minN >= GENERAL_MINORITY_MIN_COUNT
              : (minN >= FAR_MIN_COUNT && minN >= n * FAR_MIN_FRACTION);
      let outR: number, outG: number, outB: number, outA: number;
      if (minorityQualifies && cAn > 0 && cBn > 0) {
        const useA = cAn <= cBn;
        const mn = useA ? cAn : cBn;
        const sr = useA ? cAr : cBr;
        const sg = useA ? cAg : cBg;
        const sb = useA ? cAb : cBb;
        const sa = useA ? cAa : cBa;
        outR = Math.round(sr / mn) & 0xff;
        outG = Math.round(sg / mn) & 0xff;
        outB = Math.round(sb / mn) & 0xff;
        outA = Math.round(sa / mn) & 0xff;
      } else {
        outR = Math.round(meanR) & 0xff;
        outG = Math.round(meanG) & 0xff;
        outB = Math.round(meanB) & 0xff;
        outA = Math.round(meanA) & 0xff;
      }
      const packed = ((outR << 24) | (outG << 16) | (outB << 8) | outA) >>> 0;
      out.setPixelAt(ox + 1, oy + 1, packed);
    }
  }
  return out;
}
