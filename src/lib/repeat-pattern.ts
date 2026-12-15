// Repeating patterns (Pattern art style, Delaney, December 2026): one charted
// motif is repeated across the whole canvas in a chosen layout, so the repeat
// is always stitch-perfect. The motif is never re-charted or changed; it is
// only placed. Cells outside the canvas shape stay unstitchable.

export type PatternLayout = "halfdrop" | "trellis";

export const PATTERN_LAYOUTS: { id: PatternLayout; label: string; note: string }[] = [
  { id: "halfdrop", label: "Half-drop", note: "The motif in columns, every other column dropped by half a step, like wallpaper." },
  { id: "trellis", label: "Diamond trellis", note: "A vine trellis in diamonds across the canvas, with the motif inside each diamond." },
];

/** How many stitches square to chart the motif at, for a canvas `w` stitches wide. */
export function motifBudget(layout: PatternLayout, w: number): number {
  // Half-drop: about four repeats across. Trellis: three diamonds across, and a
  // motif fits inside a diamond when its width plus height is under the step.
  const s = layout === "trellis" ? Math.floor((w / 3 - 6) / 2) : Math.floor(w / 4 / 1.35);
  return Math.max(10, s);
}

type Grid = string[][];

/** Trim a motif to the bounding box of its stitches. */
function trim(motif: Grid, sentinel: string): Grid {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  motif.forEach((row, y) => row.forEach((c, x) => {
    if (c === sentinel) return;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }));
  if (x1 < 0) return motif;
  return motif.slice(y0, y1 + 1).map((r) => r.slice(x0, x1 + 1));
}

function stamp(out: Grid, motif: Grid, sentinel: string, left: number, top: number, open: (x: number, y: number) => boolean) {
  const H = out.length, W = out[0].length;
  for (let y = 0; y < motif.length; y++) for (let x = 0; x < motif[y].length; x++) {
    const c = motif[y][x];
    const gx = left + x, gy = top + y;
    if (c === sentinel || gx < 0 || gy < 0 || gx >= W || gy >= H || !open(gx, gy)) continue;
    out[gy][gx] = c;
  }
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

export interface PatternOptions {
  width: number;
  height: number;
  /** false where the canvas shape leaves no stitch. */
  mask: boolean[][];
  notStitchable: string;
  background: string;
  motif: Grid;
  sentinel: string;
  layout: PatternLayout;
  /** Trellis vine and leaf threads (trellis only). */
  vine?: string;
  leaf?: string;
}

/** Build the whole canvas: background, then trellis (if any), then the motifs. */
export function composePattern(o: PatternOptions): Grid {
  const { width: W, height: H } = o;
  const out: Grid = Array.from({ length: H }, (_, y) =>
    Array.from({ length: W }, (_, x) => (o.mask[y]?.[x] === false ? o.notStitchable : o.background)));
  const open = (x: number, y: number) => o.mask[y]?.[x] !== false;
  const m = trim(o.motif, o.sentinel);
  const mh = m.length, mw = m[0]?.length ?? 0;
  if (!mw || !mh) return out;
  const cx = Math.floor(W / 2), cy = Math.floor(H / 2);

  if (o.layout === "halfdrop") {
    const sx = mw + Math.max(3, Math.round(mw * 0.4));
    const sy = mh + Math.max(3, Math.round(mh * 0.4));
    // One motif sits in the middle of the canvas; the rest step out from it.
    const left0 = cx - Math.floor(mw / 2), top0 = cy - Math.floor(mh / 2);
    for (let c = -Math.ceil(left0 / sx) - 1; left0 + c * sx < W; c++) {
      const drop = mod(c, 2) ? Math.floor(sy / 2) : 0;
      for (let r = -Math.ceil((top0 + drop) / sy) - 1; top0 + drop + r * sy < H; r++) {
        stamp(out, m, o.sentinel, left0 + c * sx, top0 + drop + r * sy, open);
      }
    }
    return out;
  }

  // Diamond trellis: lines along both diagonals every P stitches, placed so a
  // diamond is centred on the canvas; a motif fits inside when w + h < P.
  let P = mw + mh + 6;
  if (P % 2) P++;
  const a = mod(cx + cy - P / 2, P), b = mod(cx - cy - P / 2, P);
  const vine = o.vine ?? o.background, leaf = o.leaf ?? vine;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!open(x, y)) continue;
    const onA = mod(x + y - a, P) === 0, onB = mod(x - y - b, P) === 0;
    if (onA || onB) out[y][x] = vine;
  }
  // Leaves off the vine every few stitches, alternating sides, for the
  // embroidered-vine look: a two-stitch leaf, never on a crossing.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const onA = mod(x + y - a, P) === 0, onB = mod(x - y - b, P) === 0;
    if (onA === onB) continue;
    // Along either diagonal, x steps by one each stitch.
    if (mod(x, 4) !== 2) continue;
    const side = mod(Math.floor(x / 4), 2) ? 1 : -1;
    for (const [lx, ly] of [[x + side, y], [x + side, y + (onA ? side : -side)]]) {
      if (lx < 0 || lx >= W || ly < 0 || ly >= H || !open(lx, ly) || out[ly][lx] !== o.background) continue;
      out[ly][lx] = leaf;
    }
  }
  // A motif in the middle of every diamond.
  for (let s = -Math.ceil(W / P) - 2; s <= Math.ceil((W + H) / P) + 2; s++) {
    for (let d = -Math.ceil(H / P) - 2; d <= Math.ceil((W + H) / P) + 2; d++) {
      const u = a + P / 2 + s * P, v = b + P / 2 + d * P; // x+y and x-y of the centre
      if ((u + v) % 2) continue;
      const px = (u + v) / 2, py = (u - v) / 2;
      if (px < -mw || py < -mh || px > W + mw || py > H + mh) continue;
      stamp(out, m, o.sentinel, Math.round(px - mw / 2), Math.round(py - mh / 2), open);
    }
  }
  return out;
}

/** The motif's own darkest green for the vine and a lighter green for the
 *  leaves; empty when the motif has no green (the caller then picks greens
 *  from the thread brand). */
export function trellisThreads(codes: string[], hexOf: (code: string) => string | undefined): { vine?: string; leaf?: string } {
  const info = codes.map((c) => {
    const hex = hexOf(c);
    if (!hex) return null;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0;
    if (max !== min) {
      if (max === r) h = (60 * ((g - b) / (max - min)) + 360) % 360;
      else if (max === g) h = 60 * ((b - r) / (max - min)) + 120;
      else h = 60 * ((r - g) / (max - min)) + 240;
    }
    return { c, h, sat: max ? (max - min) / max : 0, light: (r + g + b) / 3 };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  const greens = info.filter((i) => i.h >= 70 && i.h <= 170 && i.sat > 0.18).sort((p, q) => p.light - q.light);
  if (!greens.length) return {};
  return { vine: greens[0].c, leaf: (greens[1] ?? greens[0]).c };
}

/** Crop a generated picture to its subject (everything that differs from the
 *  corner colour), with a small margin, so the motif fills the stitches it is
 *  charted at. Returns the cropped picture and its width / height. */
export async function cropToSubject(url: string): Promise<{ url: string; aspect: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("couldn't read the picture"));
    i.src = url;
  });
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, W, H).data;
  const bg = [d[0], d[1], d[2]];
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    const i = (y * W + x) * 4;
    if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) < 60) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return { url, aspect: W / H };
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const out = document.createElement("canvas");
  out.width = cw; out.height = ch;
  out.getContext("2d")!.drawImage(c, x0, y0, cw, ch, 0, 0, cw, ch);
  return { url: out.toDataURL("image/png"), aspect: cw / ch };
}
