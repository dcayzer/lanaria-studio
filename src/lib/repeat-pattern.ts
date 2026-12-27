// Repeating patterns (Pattern art style, Delaney, December 2026): one charted
// motif is repeated across the whole canvas in a chosen layout, so the repeat
// is always stitch-perfect. The motif is never re-charted or changed; it is
// only placed. Cells outside the canvas shape stay unstitchable.

export type PatternLayout = "halfdrop" | "trellis";

export const PATTERN_LAYOUTS: { id: PatternLayout; label: string; note: string }[] = [
  { id: "halfdrop", label: "Half-drop", note: "The motif in columns, every other column dropped by half a step, like wallpaper." },
  { id: "trellis", label: "Diamond trellis", note: "A vine trellis in diamonds across the canvas, with the motif inside each diamond." },
];

/** How many stitches the motif's longer side is charted at, for a canvas `w`
 *  stitches wide. Pattern motifs are small and simple, like sampler motifs
 *  (Delaney, 15 Dec 2026): about 12-16 stitches, more repeats rather than
 *  bigger ones. */
export const MIN_MOTIF = 12;
export const MAX_MOTIF = 18;
export function motifBudget(layout: PatternLayout, w: number): number {
  // Half-drop: about four and a half repeats across. Trellis: about three
  // diamonds across, leaving room inside each for the leafy vine.
  const s = layout === "trellis" ? Math.floor((w / 3 - 10) / 1.8) : Math.floor(w / 4.5 / 1.35);
  return Math.max(MIN_MOTIF, Math.min(MAX_MOTIF, s));
}

/** The stitch count a motif is charted at along its longer side.
 *  Details must survive (Delaney, 26 Dec 2026, of a bluebell charted as
 *  blue scraps), and a motif sized only for its thinnest part came out a
 *  blob (27 Dec 2026, a bluebell 26 stitches tall on an 8 inch canvas: the
 *  bells, leaves and stem ran together). The happy medium:
 *  - the thinnest part of the picture (a stem, a bell's cap) gets at least a
 *    full stitch;
 *  - the motif is never under three quarters of the largest size, so it is
 *    never small for its canvas;
 *  - the largest size leaves about two repeats each way (two diamonds
 *    across for the trellis). */
export const LINE_STITCH = 1;
export const SMALLEST_SHARE = 0.75;
export function motifSize(layout: PatternLayout, w: number, h: number, longPx: number, shortPx: number, thinPx: number): number {
  const want = Number.isFinite(thinPx) && thinPx > 0 ? Math.round(longPx / (thinPx / LINE_STITCH)) : MIN_MOTIF;
  const aspect = longPx > 0 ? Math.min(1, shortPx / longPx) : 1;
  const side = Math.min(w, h);
  const cap = Math.max(MIN_MOTIF, layout === "trellis" ? Math.floor((side / 2 - 10) / (1 + aspect)) : Math.floor(side / 2.6));
  const floor = Math.max(MIN_MOTIF, Math.round(cap * SMALLEST_SHARE));
  return Math.min(cap, Math.max(floor, want));
}

/** How wide the thinnest part of a picture's subject is, in pixels. The
 *  picture is read as its few flat colours (a pixel blended from the colours
 *  two either side of it, on a soft edge, goes to the nearer one); each
 *  pixel's width is the shorter of the runs of its colour across and down
 *  through it; each part's width is the middle of its pixels' widths; and
 *  the thinnest part of a reasonable size wins. Infinity when there is none. */
export function thinnestPart(d: Uint8ClampedArray | Uint8Array, W: number, H: number): number {
  const N = W * H;
  const at = (p: number, c: number) => d[p * 4 + c];
  // The picture's flat colours.
  const hist = new Map<number, number>();
  for (let p = 0; p < N; p++) { const k = ((at(p, 0) >> 3) << 10) | ((at(p, 1) >> 3) << 5) | (at(p, 2) >> 3); hist.set(k, (hist.get(k) ?? 0) + 1); }
  const cents: number[][] = [];
  for (const [k, n] of [...hist.entries()].sort((a, b) => b[1] - a[1])) {
    if (n < Math.max(30, 0.002 * N) || cents.length >= 16) break;
    const c = [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4];
    if (cents.every((e) => Math.abs(e[0] - c[0]) + Math.abs(e[1] - c[1]) + Math.abs(e[2] - c[2]) >= 48)) cents.push(c);
  }
  if (cents.length < 2) return Infinity;
  const nearest = (r: number, g: number, b: number) => {
    let best = 0, bd = Infinity;
    cents.forEach((c, i) => { const dd = Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b); if (dd < bd) { bd = dd; best = i; } });
    return best;
  };
  const raw = new Int16Array(N);
  for (let p = 0; p < N; p++) raw[p] = nearest(at(p, 0), at(p, 1), at(p, 2));
  const lab = Int16Array.from(raw);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const p = y * W + x;
    for (const st of [1, W]) {
      const q1 = p - 2 * st, q2 = p + 2 * st;
      if (raw[q1] === raw[q2] || raw[p] === raw[q1] || raw[p] === raw[q2]) continue;
      const dv = [0, 1, 2].map((c) => at(q1, c) - at(q2, c));
      const dd = dv[0] ** 2 + dv[1] ** 2 + dv[2] ** 2;
      if (dd < 2500) continue;
      const t = Math.max(0, Math.min(1, ((at(p, 0) - at(q2, 0)) * dv[0] + (at(p, 1) - at(q2, 1)) * dv[1] + (at(p, 2) - at(q2, 2)) * dv[2]) / dd));
      const res = Math.hypot(...[0, 1, 2].map((c) => at(p, c) - (at(q2, c) + t * dv[c])));
      if (res > 20) continue;
      lab[p] = t >= 0.5 ? raw[q1] : raw[q2];
      break;
    }
  }
  const bg = lab[0];
  // Each pixel's width: the shorter run of its colour across or down.
  const hr = new Uint16Array(N), vr = new Uint16Array(N);
  for (let y = 0; y < H; y++) {
    let s = 0;
    for (let x = 1; x <= W; x++) if (x === W || lab[y * W + x] !== lab[y * W + s]) { for (let k = s; k < x; k++) hr[y * W + k] = x - s; s = x; }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = 1; y <= H; y++) if (y === H || lab[y * W + x] !== lab[s * W + x]) { for (let k = s; k < y; k++) vr[k * W + x] = y - s; s = y; }
  }
  let subject = 0;
  for (let p = 0; p < N; p++) if (lab[p] !== bg) subject++;
  const minPart = Math.max(40, 0.003 * subject);
  const seen = new Uint8Array(N);
  let thin = Infinity;
  for (let p0 = 0; p0 < N; p0++) {
    if (seen[p0] || lab[p0] === bg) continue;
    const L = lab[p0], part = [p0];
    seen[p0] = 1;
    for (let k = 0; k < part.length; k++) {
      const p = part[k], x = p % W;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q < 0 || q >= N || seen[q] || lab[q] !== L) continue;
        seen[q] = 1; part.push(q);
      }
    }
    if (part.length < minPart) continue;
    const widths = part.map((p) => Math.min(hr[p], vr[p])).sort((a, b) => a - b);
    const mid = widths[widths.length >> 1];
    // Narrower than 4 pixels is a soft edge, not a part.
    if (mid >= 4 && mid < thin) thin = mid;
  }
  return thin;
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

  // Diamond trellis: a leafy vine along both diagonals every P stitches,
  // placed so a diamond is centred on the canvas. The vine wanders a stitch
  // either side of the true line and carries leaves on alternating sides, so
  // it reads as a growing vine rather than a ruled line. A motif fits inside
  // a diamond when its width plus height, plus room for the leaves, is under P.
  let P = mw + mh + 10;
  if (P % 2) P++;
  const a = mod(cx + cy - P / 2, P), b = mod(cx - cy - P / 2, P);
  const vine = o.vine ?? o.background, leaf = o.leaf ?? vine;
  const put = (x: number, y: number, c: string, over = false) => {
    if (x < 0 || y < 0 || x >= W || y >= H || !open(x, y)) return;
    if (!over && out[y][x] !== o.background) return;
    out[y][x] = c;
  };
  // A gentle wave of one stitch, period 12, different for each strand.
  const wave = (t: number, k: number) => Math.round(Math.sin(((t + 5 * k) / 12) * 2 * Math.PI));
  // Strands of slope -1 (x + y = a + kP) and slope +1 (x - y = b + kP).
  for (const slope of [-1, 1] as const) {
    const base = slope < 0 ? a : b;
    for (let k = -Math.ceil((W + H) / P) - 1; k <= Math.ceil((W + H) / P) + 1; k++) {
      const c = base + k * P;
      let prev: [number, number] | null = null;
      for (let y = -2; y < H + 2; y++) {
        const x = (slope < 0 ? c - y : c + y) + wave(y, k);
        put(x, y, vine, true);
        // Keep the vine joined where the wave steps sideways.
        if (prev && Math.abs(prev[0] - x) > 1) put((prev[0] + x) >> 1, y, vine, true);
        prev = [x, y];
        // A leaf every third stitch, alternating sides: two pale stitches
        // with a darker tip, pointing away from the vine.
        const step = y + 3 * k;
        if (mod(step, 3) !== 0) continue;
        const side = mod(Math.floor(step / 3), 2) ? 1 : -1;
        put(x + side, y, leaf);
        put(x + 2 * side, y, leaf);
        put(x + 2 * side, y - slope * side, leaf);
        put(x + 3 * side, y - slope * side, vine);
      }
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
  // The vine needs to read against the background: only a properly dark
  // green from the motif will do; a pale one is kept for the leaves.
  const dark = greens.find((g) => g.light < 105);
  const pale = [...greens].reverse().find((g) => g !== dark);
  return { vine: dark?.c, leaf: (pale ?? dark)?.c };
}

/** Crop a generated picture, laid on white, to its subject (everything that
 *  differs from the corner colour), with a small margin, so the motif fills
 *  the stitches it is charted at. Returns the cropped picture and its size. */
export async function cropToSubject(url: string): Promise<{ url: string; aspect: number; longPx: number; shortPx: number; thinPx: number }> {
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
  // White goes down first: a generated picture can come with a see-through
  // background, which the chart would otherwise read as black and take dark
  // parts of the motif (a deep blue bell, a dark green stem) for background.
  // The Design preview shows the picture on white too.
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, W, H).data;
  const bg = [d[0], d[1], d[2]];
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    const i = (y * W + x) * 4;
    if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) < 60) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return { url: c.toDataURL("image/png"), aspect: W / H, longPx: Math.max(W, H), shortPx: Math.min(W, H), thinPx: Infinity };
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const out = document.createElement("canvas");
  out.width = cw; out.height = ch;
  const octx = out.getContext("2d")!;
  octx.drawImage(c, x0, y0, cw, ch, 0, 0, cw, ch);
  const thinPx = thinnestPart(octx.getImageData(0, 0, cw, ch).data, cw, ch);
  return { url: out.toDataURL("image/png"), aspect: cw / ch, longPx: Math.max(cw, ch), shortPx: Math.min(cw, ch), thinPx };
}
