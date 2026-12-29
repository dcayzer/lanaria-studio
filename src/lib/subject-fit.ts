// Finds a subject on its backdrop and works out how large it can be drawn.
// Pure functions: no DOM, so they can be tested outside the browser.

export type SubjectScan = {
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  /** Leftmost and rightmost subject pixel of every row, normalised 0..1. */
  outline: Array<[number, number]>;
  /** Uniform pale colour around the subject, if there is one. */
  backdrop: [number, number, number] | null;
};

const WHITE_THRESHOLD = 245;
const BACKDROP_MIN_CHANNEL = 215;
const BACKDROP_TOLERANCE = 14;
const BACKDROP_MIN_SHARE = 0.9;

/** Share of the drawn oval's radius the subject may reach, leaving room for a border. */
export const ELLIPSE_FILL = 0.9;

function detectBackdrop(data: ArrayLike<number>, w: number, h: number): [number, number, number] | null {
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x * 4, ((h - 1) * w + x) * 4);
  for (let y = 1; y < h - 1; y++) edge.push(y * w * 4, (y * w + w - 1) * 4);
  const median = (ch: number) => edge.map((i) => data[i + ch]).sort((a, b) => a - b)[edge.length >> 1];
  const colour: [number, number, number] = [median(0), median(1), median(2)];
  if (Math.min(...colour) < BACKDROP_MIN_CHANNEL) return null;
  const matching = edge.filter((i) => data[i + 3] >= 10 && colour.every((v, ch) => Math.abs(data[i + ch] - v) <= BACKDROP_TOLERANCE));
  return matching.length >= edge.length * BACKDROP_MIN_SHARE ? colour : null;
}

/** A mark running off the image that is this small beside the subject is a stray. */
const STRAY_MAX_SHARE = 0.03;
const EDGE_MARGIN = 4;

/** Remove small marks touching the image edge (a drawn-in frame line, a signature). */
function dropEdgeStrays(mask: Uint8Array, w: number, h: number): void {
  const seen = new Uint8Array(mask.length);
  const parts: Array<{ cells: number[]; edge: boolean }> = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const cells = [start];
    let edge = false;
    seen[start] = 1;
    for (let k = 0; k < cells.length; k++) {
      const x = cells[k] % w, y = Math.floor(cells[k] / w);
      if (x < EDGE_MARGIN || y < EDGE_MARGIN || x >= w - EDGE_MARGIN || y >= h - EDGE_MARGIN) edge = true;
      // Reach two pixels, so a faint broken line stays one mark.
      for (let ny = Math.max(0, y - 2); ny <= Math.min(h - 1, y + 2); ny++) {
        for (let nx = Math.max(0, x - 2); nx <= Math.min(w - 1, x + 2); nx++) {
          const n = ny * w + nx;
          if (mask[n] && !seen[n]) { seen[n] = 1; cells.push(n); }
        }
      }
    }
    parts.push({ cells, edge });
  }
  const largest = parts.reduce((m, p) => Math.max(m, p.cells.length), 0);
  for (const part of parts) {
    if (part.edge && part.cells.length < largest * STRAY_MAX_SHARE) for (const c of part.cells) mask[c] = 0;
  }
}

/** `data` is RGBA, as returned by getImageData. Returns null for a blank image. */
export function scanSubject(data: ArrayLike<number>, w: number, h: number): SubjectScan | null {
  const backdrop = detectBackdrop(data, w, h);
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < mask.length; p++) {
    const i = p * 4;
    const white = data[i + 3] < 10 || (data[i] >= WHITE_THRESHOLD && data[i + 1] >= WHITE_THRESHOLD && data[i + 2] >= WHITE_THRESHOLD);
    const onBackdrop = !!backdrop && backdrop.every((v, ch) => Math.abs(data[i + ch] - v) <= BACKDROP_TOLERANCE);
    mask[p] = white || onBackdrop ? 0 : 1;
  }
  dropEdgeStrays(mask, w, h);

  const outline: Array<[number, number]> = [];
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    let first = -1, last = -1;
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first < 0) continue;
    outline.push([first / w, (y + 0.5) / h], [(last + 1) / w, (y + 0.5) / h]);
    minX = Math.min(minX, first);
    maxX = Math.max(maxX, last);
    minY = Math.min(minY, y);
    maxY = y;
  }
  if (maxX < 0) return null;
  // Small outward padding so the fit doesn't crop the anti-aliased edge.
  const pad = 0.02;
  return {
    bbox: {
      minX: Math.max(0, minX / w - pad),
      minY: Math.max(0, minY / h - pad),
      maxX: Math.min(1, maxX / w + pad),
      maxY: Math.min(1, maxY / h + pad),
    },
    outline,
    backdrop,
  };
}

/**
 * Largest scale (never above 1) at which the subject's real outline, centred on
 * its bounding box, stays inside a centred ellipse. `dw`/`dh` are the image's
 * current draw size and `rx`/`ry` the ellipse's radii, all as fractions of the
 * canvas. The drawn oval sits inside a margin, so its radii are under 0.5.
 */
export function ellipseScale(scan: SubjectScan, dw: number, dh: number, rx: number, ry: number): number {
  const cx = (scan.bbox.minX + scan.bbox.maxX) / 2;
  const cy = (scan.bbox.minY + scan.bbox.maxY) / 2;
  let reach = 0;
  for (const [x, y] of scan.outline) reach = Math.max(reach, Math.hypot(((x - cx) * dw) / rx, ((y - cy) * dh) / ry));
  return reach > 0 ? Math.min(1, ELLIPSE_FILL / reach) : 1;
}

/** Share of the free area a Graphic motif is drawn to fill, leaving a margin. */
export const FILL_SHARE = 0.9;
/** A motif this small in its picture is enlarged no further. */
const MAX_ENLARGE = 2.5;

/**
 * Where to draw a picture so its subject fills the canvas, or null when it
 * already does. Generated pictures come with wide blank margins, and on a small
 * canvas those margins cost the motif its detail: a cat drawn across 58% of its
 * picture had 24 of 42 stitches to be charted in (Delaney, 29 Dec 2026).
 * `area` is the free part of the canvas (inside a border), and the answer is in
 * the same units: fractions of the canvas.
 */
export function fillRect(
  scan: SubjectScan, imageAspect: number, canvasAspect: number,
  area: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: 1, h: 1 },
): { x: number; y: number; w: number; h: number } | null {
  if (!(imageAspect > 0) || !(canvasAspect > 0)) return null;
  // The whole picture, fitted inside the free area.
  let w = area.w, h = (w * canvasAspect) / imageAspect;
  if (h > area.h) { h = area.h; w = (h * imageAspect) / canvasAspect; }
  const { minX, maxX, minY, maxY } = scan.bbox;
  const sw = (maxX - minX) * w, sh = (maxY - minY) * h;
  if (!(sw > 0) || !(sh > 0)) return null;
  const scale = Math.min(MAX_ENLARGE, (FILL_SHARE * area.w) / sw, (FILL_SHARE * area.h) / sh);
  if (scale < 1.03) return null;
  w *= scale; h *= scale;
  return {
    x: area.x + area.w / 2 - ((minX + maxX) / 2) * w,
    y: area.y + area.h / 2 - ((minY + maxY) / 2) * h,
    w, h,
  };
}
