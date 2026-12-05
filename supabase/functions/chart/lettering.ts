// Redraws small printed lettering as one ink thread on one ground thread, using
// the source pixels. Deliberately narrow: it needs at least three similar-sized
// shapes in a line, on a plain ground, in one consistent ink. Anything else
// (leaves, fur, shading, joined handwriting) is left exactly as charted.

const CONTRAST = 40;              // luma gap from the local surroundings
const MIN_CAP = 4, MAX_CAP = 20;  // letter height in stitches
const MIN_LETTERS = 3;
const MIN_GROUND_PLAIN = 0.75;
const MIN_INK_EVEN = 0.75;
const MIN_LUMA_GAP = 55;
const INK_COVERAGE = 0.42;        // share of a stitch the stroke must fill
const MIN_PART_KEPT = 0.3;       // of each part's stroke that must survive

type Box = { x0: number; y0: number; x1: number; y1: number };
export type LetteringReport = { lines: Array<Box & { letters: number }>; changed: number };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function redrawSmallLettering(
  pixels: Uint8Array,            // RGB, 3 per pixel
  w: number,
  h: number,
  grid: Uint16Array,
  gridW: number,
  gridH: number,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
): LetteringReport {
  const report: LetteringReport = { lines: [], changed: 0 };
  const cw = w / gridW, ch = h / gridH;
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) luma[i] = 0.299 * pixels[i * 3] + 0.587 * pixels[i * 3 + 1] + 0.114 * pixels[i * 3 + 2];
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += luma[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const R = Math.max(4, Math.round(ch * 5));
  const mean = (x: number, y: number) => {
    const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
    return (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  const median = (idx: number[]) => [0, 1, 2].map((c) => {
    const v = idx.map((i) => pixels[i * 3 + c]).sort((a, b) => a - b);
    return v[v.length >> 1] ?? 0;
  });
  const done = new Set<number>();

  for (const sign of [-1, 1]) {   // dark writing, then light writing
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) if ((luma[y * w + x] - mean(x, y)) * sign > CONTRAST) mask[y * w + x] = 1;
    }
    const letters: Box[] = [];
    for (let start = 0; start < w * h; start++) {
      if (mask[start] !== 1) continue;
      mask[start] = 2;
      const stack = [start];
      let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
      while (stack.length) {
        const p = stack.pop()!, x = p % w, y = (p / w) | 0;
        n++;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[ny * w + nx] === 1) { mask[ny * w + nx] = 2; stack.push(ny * w + nx); }
          }
        }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, tall = bh / ch, fill = n / (bw * bh);
      if (tall >= MIN_CAP && tall <= MAX_CAP && bw <= bh * 1.8 && bw >= cw * 0.7 && fill >= 0.15 && fill <= 0.85) {
        letters.push({ x0, y0, x1: x1 + 1, y1: y1 + 1 });
      }
    }

    // Chain letters of similar height that share a baseline.
    letters.sort((a, b) => a.x0 - b.x0);
    const lines: Box[][] = [];
    for (const l of letters) {
      const lh = l.y1 - l.y0;
      const line = lines.find((ln) => {
        const p = ln[ln.length - 1], ph = p.y1 - p.y0;
        return Math.max(lh, ph) / Math.min(lh, ph) <= 1.35 && Math.abs(l.y1 - p.y1) <= ph * 0.2 &&
          l.x0 - p.x1 <= ph * 0.8 && l.x0 - p.x1 >= -ph * 0.15;
      });
      if (line) line.push(l); else lines.push([l]);
    }

    for (const line of lines) {
      if (line.length < MIN_LETTERS) continue;
      const box = {
        x0: Math.min(...line.map((l) => l.x0)), y0: Math.min(...line.map((l) => l.y0)),
        x1: Math.max(...line.map((l) => l.x1)), y1: Math.max(...line.map((l) => l.y1)),
      };
      const inkIdx: number[] = [], restIdx: number[] = [];
      for (let y = box.y0; y < box.y1; y++) {
        for (let x = box.x0; x < box.x1; x++) (mask[y * w + x] ? inkIdx : restIdx).push(y * w + x);
      }
      if (!inkIdx.length || !restIdx.length) continue;
      const ink = median(inkIdx), ground = median(restIdx);
      const lum = (c: number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
      if ((lum(ink) - lum(ground)) * sign < MIN_LUMA_GAP) continue;
      const px = (i: number) => [pixels[i * 3], pixels[i * 3 + 1], pixels[i * 3 + 2]];
      const half = dist(ink, ground) / 2;
      // Anti-aliased edge pixels sit between the two, so judge plainness on
      // which side each pixel falls closest to.
      const plain = restIdx.filter((i) => dist(px(i), ground) <= half * 0.6).length / restIdx.length;
      const even = inkIdx.filter((i) => dist(px(i), ink) <= half).length / inkIdx.length;
      if (plain < MIN_GROUND_PLAIN || even < MIN_INK_EVEN) continue;

      const gx0 = Math.floor(box.x0 / cw), gx1 = Math.min(gridW, Math.ceil(box.x1 / cw));
      const gy0 = Math.floor(box.y0 / ch), gy1 = Math.min(gridH, Math.ceil(box.y1 / ch));
      const share: Array<[number, number]> = [];
      const inkIn: number[] = [];
      for (let gy = gy0; gy < gy1; gy++) {
        for (let gx = gx0; gx < gx1; gx++) {
          let on = 0, n = 0;
          for (let y = Math.floor(gy * ch); y < Math.min(h, Math.floor((gy + 1) * ch)); y++) {
            for (let x = Math.floor(gx * cw); x < Math.min(w, Math.floor((gx + 1) * cw)); x++) {
              const c = px(y * w + x);
              n++;
              if (dist(c, ink) < dist(c, ground)) on++;
            }
          }
          if (n) { share.push([gy * gridW + gx, on / n]); inkIn.push(on); }
        }
      }
      // If stitches this size would lose a whole part of the writing (a stroke
      // or half a letter), redrawing makes it worse: leave the line as charted.
      const step = Math.max(1, Math.round((box.y1 - box.y0) / 2));
      const strokes = new Map<number, [number, number]>();
      share.forEach(([cell, s], k) => {
        const part = Math.max(0, Math.floor((((cell % gridW) + 0.5) * cw - box.x0) / step));
        const t = strokes.get(part) ?? [0, 0];
        t[0] += inkIn[k];
        if (s >= INK_COVERAGE) t[1] += inkIn[k];
        strokes.set(part, t);
      });
      if ([...strokes.values()].some(([total, kept]) => total >= cw * ch && kept < total * MIN_PART_KEPT)) continue;
      // Both threads come from the chart already, so no colour is added.
      const tally = new Map<number, number>();
      for (const [i, s] of share) if (s < 0.05) tally.set(grid[i], (tally.get(grid[i]) ?? 0) + 1);
      if (!tally.size) continue;
      const groundThread = [...tally].sort((a, b) => b[1] - a[1])[0][0];
      let inkThread = -1, best = Infinity;
      palette.forEach((p, k) => {
        const d = dist(rgb(p.hex), ink);
        if ((usage[String(k)] ?? 0) > 0 && d < best) { best = d; inkThread = k; }
      });
      if (inkThread < 0 || inkThread === groundThread) continue;

      for (const [i, s] of share) {
        if (done.has(i)) continue;
        done.add(i);
        const colour = s >= INK_COVERAGE ? inkThread : groundThread;
        if (grid[i] === colour) continue;
        usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
        usage[String(colour)] = (usage[String(colour)] ?? 0) + 1;
        grid[i] = colour;
        report.changed++;
      }
      report.lines.push({ x0: gx0, y0: gy0, x1: gx1, y1: gy1, letters: line.length });
    }
  }
  return report;
}
