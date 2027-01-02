// Keep eyes.
//
// At a typical canvas size an animal's or person's eye is often smaller than
// one stitch, so averaging the artwork into stitches dissolves it into the
// face. A rule that keeps every small dark spot cannot tell an eye from a
// pencil stroke (on a sketched dog there are 50-80 such spots), so the
// question "where are the eyes?" goes to a vision model, which is good at
// recognising an eye and poor at exact positions. It only marks roughly
// where each eye is; the stitch itself is placed from the artwork's own
// pixels: the dark pupil nearest the mark becomes one stitch, darker than the face
// around it, in the thread nearest the pupil (one already in the chart when
// close enough). If the model is unavailable or slow the chart is made
// exactly as before.

export type Rgb = [number, number, number];
export interface EyePoint { x: number; y: number } // 0..1 across the source image

const MODEL = "@cf/moondream/moondream3.1-9B-A2B";
const TIMEOUT_MS = 6000;
const MAX_EYES = 6;

// When the vision service has run out of its allowance, preparing the
// picture for it only spends the chart's 2-second budget, so it is skipped
// for a while.
let pausedUntil = 0;
export function eyesPaused(): boolean { return Date.now() < pausedUntil; }

/** Ask the vision model where the eyes are. Never throws; [] on any failure. */
export async function findEyePoints(imageDataUri: string): Promise<EyePoint[]> {
  const accountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
  const apiToken = Deno.env.get("CLOUDFLARE_API_TOKEN");
  if (!accountId || !apiToken) return [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ task: "point", image: imageDataUri, target: "eye", max_objects: MAX_EYES }),
      signal: ctrl.signal,
    });
    if (!res.ok) { if (res.status === 429) pausedUntil = Date.now() + 10 * 60 * 1000; return []; }
    const j = await res.json();
    const pts = (j?.result?.points ?? j?.points ?? []) as Array<Record<string, number>>;
    return pts
      .map((p) => ({ x: Number(p.x), y: Number(p.y) }))
      .filter((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)
      .slice(0, MAX_EYES);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The part of a picture the motif takes up, with a little room round it, or
 * null where there is no plain ground to tell it from or it fills the picture.
 * The eye finder is shown this much: on a wide border the motif may be half
 * the canvas across, and its eyes too small for it to see.
 */
export function motifBox(rgba: ArrayLike<number>, W: number, H: number): { x: number; y: number; w: number; h: number } | null {
  const rim: number[] = [];
  for (let x = 0; x < W; x++) rim.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) rim.push(y * W, y * W + W - 1);
  const ground = [0, 1, 2].map((c) => { const v = rim.map((i) => rgba[i * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const off = (i: number) => Math.max(Math.abs(rgba[i * 4] - ground[0]), Math.abs(rgba[i * 4 + 1] - ground[1]), Math.abs(rgba[i * 4 + 2] - ground[2])) > 24;
  if (rim.filter(off).length > 0.1 * rim.length) return null;
  const across = new Int32Array(W), down = new Int32Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (off(y * W + x)) { across[x]++; down[y]++; }
  // The odd speck of dust is not the motif.
  const ends = (v: Int32Array, least: number) => { let a = 0, b = v.length - 1; while (a < b && v[a] < least) a++; while (b > a && v[b] < least) b--; return [a, b]; };
  const [x0, x1] = ends(across, 2), [y0, y1] = ends(down, 2), room = Math.round(0.08 * Math.max(x1 - x0, y1 - y0));
  const x = Math.max(0, x0 - room), y = Math.max(0, y0 - room), w = Math.min(W, x1 + room + 1) - x, h = Math.min(H, y1 + room + 1) - y;
  return x1 - x0 < 16 || y1 - y0 < 16 || w * h > 0.8 * W * H ? null : { x, y, w, h };
}

function lab(r: number, g: number, b: number): [number, number, number] {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [f(r), f(g), f(b)];
  const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = t((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = t(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = t((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const hexRgb = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const PUPIL_CONTRAST = 18;   // L* below the surrounding face
const EYE_STEP = 8;          // L* an eye stitch must be darker than the face stitches round it
const GOOD_MATCH = 15;       // dE: an existing thread this close to the pupil serves

export interface EyePlacement { cell: number; from: number; to: number }

/**
 * Make each eye a visible stitch: darker than the stitches round it, in the
 * thread nearest the pupil. Uses a thread already in the chart when one is
 * close; otherwise adds one (an eye is worth a thread). Returns the cells
 * changed so later passes can leave them alone.
 */
export function placeEyes(
  points: EyePoint[],
  src: Uint8Array, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  palette: Array<{ hex: string; id?: string }>,
  usage: Record<string, number>,
  excludeIds: Set<string>,
  addThread: (rgb: Rgb) => number,
): EyePlacement[] {
  const pxPerCell = srcW / rw;
  const L = (i: number) => lab(src[i * 3], src[i * 3 + 1], src[i * 3 + 2])[0];
  const placed: EyePlacement[] = [];
  const palLab = () => palette.map((p) => { const [r, g, b] = hexRgb(p.hex); return lab(r, g, b); });

  for (const p of points) {
    const px = Math.round(p.x * (srcW - 1)), py = Math.round(p.y * (srcH - 1));
    // Search within about a stitch of the mark; the face around it is the
    // ring out to about two and a half stitches.
    const r = Math.max(4, Math.round(pxPerCell * 1.2));
    const ringR = Math.max(r + 3, Math.round(pxPerCell * 2.5));
    let ringSum = 0, ringN = 0;
    for (let y = py - ringR; y <= py + ringR; y++) {
      for (let x = px - ringR; x <= px + ringR; x++) {
        if (x < 0 || y < 0 || x >= srcW || y >= srcH) continue;
        const d = Math.hypot(x - px, y - py);
        if (d > r && d <= ringR) { ringSum += L(y * srcW + x); ringN++; }
      }
    }
    if (!ringN) continue;
    const face = ringSum / ringN;
    // Dark pixels near the mark: where the pupil is, and its colour.
    const dark: Array<{ x: number; y: number; l: number; i: number }> = [];
    for (let y = py - r; y <= py + r; y++) {
      for (let x = px - r; x <= px + r; x++) {
        if (x < 0 || y < 0 || x >= srcW || y >= srcH || Math.hypot(x - px, y - py) > r) continue;
        const i = y * srcW + x;
        const l = L(i);
        if (l < face - PUPIL_CONTRAST) dark.push({ x, y, l, i });
      }
    }
    if (dark.length < Math.max(3, pxPerCell * pxPerCell * 0.05)) continue; // nothing eye-dark there
    dark.sort((a, b) => a.l - b.l);
    const core = dark.slice(0, Math.max(1, Math.ceil(dark.length * 0.1)));
    let sx = 0, sy = 0, cr = 0, cg = 0, cb = 0;
    for (const d of core) { sx += d.x; sy += d.y; cr += src[d.i * 3]; cg += src[d.i * 3 + 1]; cb += src[d.i * 3 + 2]; }
    const ex = sx / core.length, ey = sy / core.length;
    const pupil: Rgb = [cr / core.length, cg / core.length, cb / core.length];
    const pupilLab = lab(...pupil);
    const gx = Math.floor(ex * rw / srcW) + ox, gy = Math.floor(ey * rh / srcH) + oy;
    if (gx < 0 || gy < 0 || gx >= gridW || gy >= gridH) continue;
    const cell = gy * gridW + gx;
    if (placed.some((q) => q.cell === cell)) continue;
    const from = grid[cell];
    if (excludeIds.has(palette[from]?.id ?? "")) continue;

    // An eye reads as an eye when it is the darkest stitch around it. A stitch
    // that is only as dark as the shading lines nearby (brow, ear, jaw) reads
    // as more shading, so the eye must be darker than every other stitch
    // within two stitches.
    let labs = palLab();
    let nearDark = Infinity;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = gx + dx, ny = gy + dy;
      if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
      const c = ny * gridW + nx;
      if (placed.some((q) => q.cell === c)) continue;
      const v = grid[c];
      if (excludeIds.has(palette[v]?.id ?? "")) continue;
      nearDark = Math.min(nearDark, labs[v][0]);
    }
    const ceiling = nearDark - EYE_STEP;
    const dFrom = Math.hypot(labs[from][0] - pupilLab[0], labs[from][1] - pupilLab[1], labs[from][2] - pupilLab[2]);
    if (labs[from][0] <= ceiling && dFrom <= GOOD_MATCH) continue; // already a clear eye
    const used = new Set<number>();
    for (let i = 0; i < grid.length; i++) used.add(grid[i]);
    let to = -1, best = Infinity;
    for (const t of used) {
      if (excludeIds.has(palette[t]?.id ?? "") || labs[t][0] > ceiling) continue;
      const d = Math.hypot(labs[t][0] - pupilLab[0], labs[t][1] - pupilLab[1], labs[t][2] - pupilLab[2]);
      if (d < best) { best = d; to = t; }
    }
    if (to < 0 || best > GOOD_MATCH) {
      const added = addThread(pupil);
      labs = palLab();
      if (added >= 0 && labs[added][0] <= ceiling) to = added;
    }
    if (to < 0) continue;
    grid[cell] = to;
    usage[String(from)] = Math.max(0, (usage[String(from)] ?? 0) - 1);
    usage[String(to)] = (usage[String(to)] ?? 0) + 1;
    placed.push({ cell, from, to });
  }
  return placed;
}
