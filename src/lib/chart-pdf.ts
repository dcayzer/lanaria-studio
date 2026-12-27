// Printable chart pack (PDF): cover, actual-size painting template, symbol
// chart and thread key. Pure logic, no PDF dependency: it only needs lines,
// rectangles and the built-in Helvetica fonts.

import type { ChartData } from "@/components/StitchChart";
import type { ChartLine } from "./chart-data";
import { SHAPE_SYMBOLS, isShapeSymbol } from "./shape-symbols";

/** A symbol written in a sentence: shapes by name, since the fonts lack them. */
const symText = (s: string) => SHAPE_SYMBOLS[s]?.name ?? s;
import { NOT_STITCHABLE } from "./canvas-shape-mask";
import { resolveSymbols } from "./symbol-mode";
import { BACKGROUND_SYMBOL, backgroundLabel, isBackground, threadCodeOf } from "./background";
import type { KnownThreadKey, StitchType } from "./thread-calculator";
import { decodeStitchLayer, STITCH_BY_ID } from "./stitch-types";
import { estimateWithStitchTypes } from "./stitch-quantities";

export interface ChartPdfOptions {
  title: string;
  meshCount: number;
  brandLabel: string;
  /** The thread and stitch chosen in the shopping list; omit for no quantities. */
  thread?: { key: KnownThreadKey; stitchType: StitchType };
  /** A seller's own details, printed on the cover and at the foot of every
   *  page in place of the Lanaria name. */
  shop?: { name?: string; contact?: string };
  /** How the symbol chart is drawn. */
  chartStyle?: {
    /** Bigger squares and symbols, for easier reading. */
    large?: boolean;
    /** Heavier grid lines, for printers that print fine lines faintly. */
    boldGrid?: boolean;
    /** Black symbols on white instead of on each colour. */
    blackAndWhite?: boolean;
  };
  /** Add pages showing only the outlines on the grid (when there are any). */
  outlinesOnlyPages?: boolean;
  /** The design picture, covering the whole canvas, printed at actual size
   *  for freehand painters to lay under the canvas and paint over. */
  paintingPicture?: PdfImage;
}

/** A JPEG picture to place on pages. */
export interface PdfImage {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

const PAGE_W = 595.28; // A4 portrait, points
const PAGE_H = 841.89;
const M = 36; // 12.7 mm, inside the printable area of home printers
const MM = 72 / 25.4;

// ---------------------------------------------------------------- PDF writer

type Rgb = [number, number, number];
const BLACK: Rgb = [0, 0, 0];
const GREY: Rgb = [0.55, 0.55, 0.55];

const n = (v: number) => (Math.round(v * 100) / 100).toString();

/** Standard fonts take single-byte text only. */
const clean = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) {
    if ("ijlI.,:;'|!".includes(ch)) w += 0.26;
    else if ("ftr()[]/\\ -".includes(ch)) w += 0.33;
    else if ("mMW@%".includes(ch)) w += 0.87;
    else if (ch >= "A" && ch <= "Z") w += 0.68;
    else w += 0.556;
  }
  return w * size;
}

/** Page drawing surface with a top-left origin. */
export class Page {
  ops: string[] = [];
  /** Pictures drawn on this page, by the name its drawing uses. */
  images = new Map<PdfImage, string>();
  /** `img` drawn into the box (x, y, w, h), showing only what falls inside
   *  `clip` when given. */
  image(img: PdfImage, x: number, y: number, w: number, h: number, clip?: { x: number; y: number; w: number; h: number }) {
    let name = this.images.get(img);
    if (!name) { name = `Im${this.images.size}`; this.images.set(img, name); }
    const c = clip ? `${n(clip.x)} ${n(this.h - clip.y - clip.h)} ${n(clip.w)} ${n(clip.h)} re W n ` : "";
    this.ops.push(`q ${c}${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.h - y - h)} cm /${name} Do Q`);
  }
  /** A chart symbol centred at (cx, cy): letters as text, shapes (hearts,
   *  stars...) drawn, since the PDF's standard fonts have no such glyphs. */
  symbol(cx: number, cy: number, s: string, size: number, opts: { bold?: boolean; colour?: Rgb } = {}) {
    const def = SHAPE_SYMBOLS[s];
    if (!def) {
      this.text(cx, cy + size * 0.35, s, size, { bold: opts.bold, align: "centre", colour: opts.colour });
      return;
    }
    const box = size * 0.95;
    const x0 = cx - box / 2, y0 = cy - box / 2;
    const map = (pts: Array<[number, number]>) => pts.map(([x, y]) => [x0 + x * box, y0 + y * box] as [number, number]);
    const colour = opts.colour ?? BLACK;
    for (const f of def.fill ?? []) this.poly(map(f), colour);
    for (const st of def.stroke ?? []) {
      const pts = map(st);
      for (let i = 0; i < pts.length; i++) {
        const [a, b] = pts[i], [c, d] = pts[(i + 1) % pts.length];
        this.line(a, b, c, d, Math.max(0.4, size * 0.09), colour);
      }
    }
  }
  /** Page size in points; A4 portrait unless given. */
  constructor(public w: number = PAGE_W, public h: number = PAGE_H) {}
  rect(x: number, y: number, w: number, h: number, fill: Rgb) {
    this.ops.push(`${fill.map(n).join(" ")} rg ${n(x)} ${n(this.h - y - h)} ${n(w)} ${n(h)} re f`);
  }
  /** A filled polygon through the given points. */
  poly(points: Array<[number, number]>, fill: Rgb) {
    const path = points
      .map(([x, y], i) => `${n(x)} ${n(this.h - y)} ${i === 0 ? "m" : "l"}`)
      .join(" ");
    this.ops.push(`${fill.map(n).join(" ")} rg ${path} h f`);
  }
  line(x1: number, y1: number, x2: number, y2: number, width = 0.5, colour: Rgb = BLACK) {
    this.ops.push(
      `${colour.map(n).join(" ")} RG ${n(width)} w ${n(x1)} ${n(this.h - y1)} m ${n(x2)} ${n(this.h - y2)} l S`,
    );
  }
  text(
    x: number,
    y: number,
    s: string,
    size = 9,
    opts: { bold?: boolean; colour?: Rgb; align?: "left" | "centre" | "right" } = {},
  ) {
    const t = clean(s);
    const w = textWidth(t, size);
    const left = opts.align === "centre" ? x - w / 2 : opts.align === "right" ? x - w : x;
    const esc = t.replace(/[\\()]/g, "\\$&");
    this.ops.push(
      `${(opts.colour ?? BLACK).map(n).join(" ")} rg BT /${opts.bold ? "F2" : "F1"} ${n(size)} Tf ${n(left)} ${n(this.h - y)} Td (${esc}) Tj ET`,
    );
  }
}

const latin1 = (s: string) => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function writePdf(pages: Page[]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (c: Uint8Array | string) => {
    const b = typeof c === "string" ? latin1(c) : c;
    chunks.push(b);
    length += b.length;
  };
  const obj = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${body}\n`);
    if (stream) {
      push("stream\n");
      push(stream);
      push("\nendstream\n");
    }
    push("endobj\n");
  };

  push("%PDF-1.4\n");
  // Each picture is stored once, after the pages, however many pages use it.
  const imageIds = new Map<PdfImage, number>();
  for (const pg of pages) for (const img of pg.images.keys()) if (!imageIds.has(img)) imageIds.set(img, 5 + pages.length * 2 + imageIds.size);
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  for (let i = 0; i < pages.length; i++) {
    const pageId = 5 + i * 2;
    obj(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(pages[i].w)} ${n(pages[i].h)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${
        pages[i].images.size ? ` /XObject << ${[...pages[i].images].map(([img, name]) => `/${name} ${imageIds.get(img)} 0 R`).join(" ")} >>` : ""
      } >> /Contents ${pageId + 1} 0 R >>`,
    );
    const raw = latin1(pages[i].ops.join("\n"));
    const packed = await deflate(raw);
    const body = packed ?? raw;
    obj(pageId + 1, `<< /Length ${body.length}${packed ? " /Filter /FlateDecode" : ""} >>`, body);
  }
  for (const [img, id] of imageIds) {
    obj(id, `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>`, img.jpeg);
  }
  const count = 5 + pages.length * 2 + imageIds.size;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// ---------------------------------------------------------------- close shades

/** Shades nearer than this are easy to confuse in a paint pot (CIEDE2000). */
export const CLOSE_SHADE = 8;
const MAX_PAIR_PAGES = 8;
/** Bold, unlike shapes; neighbours in this list never resemble each other. */
const SHAPES = ["+", "O", "#", "=", "^", "@", "/", "%", "<", "Z", "*", "X", ">", "&", "?", "~"];

function lab([r, g, b]: Rgb): [number, number, number] {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Perceived colour difference (CIEDE2000). */
export function deltaE(l1: [number, number, number], l2: [number, number, number]): number {
  const rad = Math.PI / 180;
  const [L1, a1, b1] = l1;
  const [L2, a2, b2] = l2;
  const c = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7)));
  const p1 = (1 + g) * a1;
  const p2 = (1 + g) * a2;
  const C1 = Math.hypot(p1, b1);
  const C2 = Math.hypot(p2, b2);
  const hue = (a: number, b: number) =>
    a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360;
  const h1 = hue(p1, b1);
  const h2 = hue(p2, b2);
  let dh = C1 * C2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
  const L = (L1 + L2) / 2;
  const C = (C1 + C2) / 2;
  let H = h1 + h2;
  if (C1 * C2 !== 0) H = Math.abs(h1 - h2) <= 180 ? H / 2 : H < 360 ? (H + 360) / 2 : (H - 360) / 2;
  const T =
    1 -
    0.17 * Math.cos((H - 30) * rad) +
    0.24 * Math.cos(2 * H * rad) +
    0.32 * Math.cos((3 * H + 6) * rad) -
    0.2 * Math.cos((4 * H - 63) * rad);
  const SL = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2);
  const SC = 1 + 0.045 * C;
  const SH = 1 + 0.015 * C * T;
  const RT =
    -Math.sin(60 * Math.exp(-(((H - 275) / 25) ** 2)) * rad) *
    2 *
    Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7));
  const dL = (L2 - L1) / SL;
  const dC = (C2 - C1) / SC;
  const dHs = dH / SH;
  return Math.sqrt(dL * dL + dC * dC + dHs * dHs + RT * dC * dHs);
}

/** Pairs of stitched colours that look alike, closest first. */
export function closePairs(colours: Array<{ rgb: Rgb; count: number }>): Array<[number, number]> {
  const labs = colours.map((c) => lab(c.rgb));
  const found: Array<{ a: number; b: number; d: number }> = [];
  for (let a = 0; a < colours.length; a++) {
    for (let b = a + 1; b < colours.length; b++) {
      if (!colours[a].count || !colours[b].count) continue;
      const d = deltaE(labs[a], labs[b]);
      if (d < CLOSE_SHADE) {
        // Lighter shade first: it is the one to paint first.
        const lighter = labs[a][0] >= labs[b][0];
        found.push({ a: lighter ? a : b, b: lighter ? b : a, d });
      }
    }
  }
  return found.sort((p, q) => p.d - q.d).map((p) => [p.a, p.b]);
}

/** Give colours that look alike symbols that do not. Others keep theirs. */
function separateSymbols(
  colours: Array<{ symbol: string; background?: boolean }>,
  pairs: Array<[number, number]>,
) {
  // The background keeps its "B"; only the design colour beside it changes.
  const alike = [...new Set(pairs.flat())].filter((i) => !colours[i].background);
  const taken = new Set(colours.filter((_, i) => !alike.includes(i)).map((c) => c.symbol));
  const free = SHAPES.filter((s) => !taken.has(s));
  for (const i of alike) {
    const next = free.shift();
    if (!next) break;
    colours[i].symbol = next;
    taken.add(next);
  }
  // Any colour left over must not now duplicate a newly given shape.
  const seen = new Set<string>();
  for (const c of colours) {
    if (seen.has(c.symbol)) c.symbol = free.shift() ?? c.symbol;
    seen.add(c.symbol);
  }
}

// ---------------------------------------------------------------- chart model

export interface Colour {
  code: string;
  /** Background (B) entry: kept apart from the design's threads. */
  background?: boolean;
  name: string;
  rgb: Rgb;
  symbol: string;
  count: number;
  /** Of `count`, how many are in decorative stitches. */
  decorative?: number;
}

export interface Model {
  width: number;
  height: number;
  /** Index into colours per stitch, -1 where nothing is stitched. */
  cells: Int16Array;
  colours: Colour[];
  /** Look-alike shades as [lighter, darker] indexes into colours. */
  pairs: Array<[number, number]>;
  /** Decorative stitch areas: kinds[v - 1] per stitch, 0 = tent. */
  stitches?: { kinds: string[]; cells: Uint8Array } | null;
  /** Outlines stitched over the top, in hole coordinates. */
  lines: ChartLine[];
}

const hexRgb = (hex: string): Rgb => {
  const v = parseInt(hex.replace("#", ""), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
const luminance = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b;

export function buildPdfModel(chart: ChartData): Model {
  const { width, height, palette } = chart;
  const sentinel = palette.findIndex((p) => p.id === NOT_STITCHABLE);
  const existing = palette.map((p, i) => {
    const s =
      chart.symbolChoices?.[p.id] ??
      (Array.isArray(chart.symMap) ? chart.symMap[i] : (chart.symMap[p.id] ?? chart.symMap[String(i)]));
    // Shapes such as circles and stars cannot be printed in these fonts:
    // leave them empty so a unique printable symbol is assigned instead.
    return s && (/^[\x21-\x7E]$/.test(s) || isShapeSymbol(s)) ? s : "";
  });
  const { byIndex } = resolveSymbols(
    palette.map((p) => ({ code: p.id, name: p.name, hex: p.hex })),
    existing,
    { sentinelIndex: sentinel >= 0 ? sentinel : undefined },
  );

  const colours: Colour[] = [];
  const byCode = new Map<string, number>();
  const toColour = palette.map((p, i) => {
    if (p.id === NOT_STITCHABLE) return -1;
    let at = byCode.get(p.id);
    if (at === undefined) {
      at = colours.length;
      byCode.set(p.id, at);
      const bg = isBackground(p);
      colours.push({
        code: bg ? (threadCodeOf(p) ?? "Your choice") : p.id,
        name: bg ? backgroundLabel(p) : p.name,
        rgb: hexRgb(p.hex),
        symbol: bg ? BACKGROUND_SYMBOL : byIndex[i],
        count: 0,
        background: bg,
      });
    }
    return at;
  });

  const cells = new Int16Array(width * height).fill(-1);
  let k = 0;
  for (const [idx, len] of chart.pixelsRLE) {
    for (let j = 0; j < len && k < cells.length; j++, k++) {
      const c = toColour[idx] ?? -1;
      cells[k] = c;
      if (c >= 0) colours[c].count++;
    }
  }
  const pairs = closePairs(colours);
  separateSymbols(colours, pairs);
  const stitches = decodeStitchLayer(chart.stitchLayer, width, height);
  if (stitches)
    for (let i = 0; i < cells.length; i++)
      if (stitches.cells[i] && cells[i] >= 0)
        colours[cells[i]].decorative = (colours[cells[i]].decorative ?? 0) + 1;
  return { width, height, cells, colours, pairs, stitches, lines: (chart.lines ?? []).filter((l) => l.pts.length >= 4) };
}

/** Steps from each stitch to the nearest edge of its patch of colour. */
function edgeDepth({ width, height, cells }: Model): Int32Array {
  const depth = new Int32Array(cells.length).fill(-1);
  const queue: number[] = [];
  const near = (i: number) => {
    const x = i % width;
    const y = (i / width) | 0;
    return [
      x > 0 ? i - 1 : -1,
      x < width - 1 ? i + 1 : -1,
      y > 0 ? i - width : -1,
      y < height - 1 ? i + width : -1,
    ];
  };
  for (let i = 0; i < cells.length; i++) {
    if (near(i).some((j) => j < 0 || cells[j] !== cells[i])) {
      depth[i] = 0;
      queue.push(i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    for (const j of near(queue[q])) {
      if (j >= 0 && depth[j] < 0) {
        depth[j] = depth[queue[q]] + 1;
        queue.push(j);
      }
    }
  }
  return depth;
}

/** One label per connected patch of colour, placed in its roomiest part. */
export function regionLabels(m: Model): Array<{ x: number; y: number; colour: number }> {
  const { width, height, cells } = m;
  const seen = new Uint8Array(cells.length);
  const depth = edgeDepth(m);
  const labels: Array<{ x: number; y: number; colour: number }> = [];
  for (let start = 0; start < cells.length; start++) {
    if (seen[start] || cells[start] < 0) continue;
    const colour = cells[start];
    const region = [start];
    seen[start] = 1;
    let sx = 0;
    let sy = 0;
    for (let q = 0; q < region.length; q++) {
      const i = region[q];
      const x = i % width;
      const y = (i / width) | 0;
      sx += x;
      sy += y;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        y > 0 ? i - width : -1,
        y < height - 1 ? i + width : -1,
      ]) {
        if (j >= 0 && !seen[j] && cells[j] === colour) {
          seen[j] = 1;
          region.push(j);
        }
      }
    }
    const cx = sx / region.length;
    const cy = sy / region.length;
    let best = region[0];
    let bestD = Infinity;
    let deepest = -1;
    for (const i of region) {
      const d = ((i % width) - cx) ** 2 + (((i / width) | 0) - cy) ** 2;
      if (depth[i] > deepest || (depth[i] === deepest && d < bestD)) {
        deepest = depth[i];
        bestD = d;
        best = i;
      }
    }
    labels.push({ x: best % width, y: (best / width) | 0, colour });
  }
  return labels;
}

/** Page windows along one axis; neighbouring pages share `overlap` stitches. */
export function tiles(total: number, perPage: number, overlap: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start = 0;
  for (;;) {
    const end = Math.min(total, start + perPage);
    out.push([start, end]);
    if (end >= total) return out;
    start = end - overlap;
  }
}

/** The colour that surrounds the design: it covers most of the outer edge. */
export function backgroundColour({ width, height, cells }: Model): number {
  const counts = new Map<number, number>();
  let total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x += y === 0 || y === height - 1 ? 1 : Math.max(1, width - 1)) {
      const c = cells[y * width + x];
      counts.set(c, (counts.get(c) ?? 0) + 1);
      total++;
    }
  }
  const [colour, most] = [...counts].sort((a, b) => b[1] - a[1])[0];
  return most / total >= 0.8 ? colour : -1;
}

/**
 * The part of one axis the template has to show. Normally all of it. When only
 * plain background would push it onto an extra page, trim that background
 * evenly; the motif itself is never cut.
 */
export function templateWindow(
  total: number,
  first: number,
  last: number,
  perPage: number,
  overlap: number,
): [number, number] {
  const pagesFor = (len: number) => tiles(len, perPage, overlap).length;
  const needed = pagesFor(last - first);
  if (needed >= pagesFor(total)) return [0, total];
  const room = Math.min(total, perPage + (needed - 1) * (perPage - overlap));
  const start = Math.round((first + last) / 2 - room / 2);
  const clamped = Math.max(
    0,
    Math.min(total - room, Math.max(last - room, Math.min(first, start))),
  );
  return [clamped, clamped + room];
}

/** Smallest box holding everything that is not background. */
function motifBox(m: Model, background: number) {
  let x0 = m.width,
    x1 = 0,
    y0 = m.height,
    y1 = 0;
  for (let i = 0; i < m.cells.length; i++) {
    if (m.cells[i] === background) continue;
    const x = i % m.width;
    const y = (i / m.width) | 0;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y + 1);
  }
  return x1 > x0 ? { x0, x1, y0, y1 } : { x0: 0, x1: m.width, y0: 0, y1: m.height };
}

// ---------------------------------------------------------------- pages

const TOP = 92; // grid starts below the page heading
const BOTTOM = 56;

const size = (inches: number) => `${(inches * 2.54).toFixed(1)} cm (${inches.toFixed(1)} in)`;

function coverPage(m: Model, o: ChartPdfOptions, contents: string[]): Page {
  const p = new Page();
  const w = m.width / o.meshCount;
  const h = m.height / o.meshCount;
  p.text(M, 54, clean((o.shop?.name?.trim() || "Lanaria Studio").toUpperCase()), 10, { colour: GREY });
  if (o.shop?.contact?.trim()) p.text(PAGE_W - M, 54, clean(o.shop.contact.trim()), 10, { colour: GREY, align: "right" });
  p.text(M, 80, o.title, 22, { bold: true });
  const facts = [
    `Stitches: ${m.width} wide x ${m.height} high`,
    `Canvas: ${o.meshCount} mesh`,
    `Finished design: ${size(w)} x ${size(h)}`,
    `Cut canvas at least: ${size(w + 4)} x ${size(h + 4)}`,
    `Thread: ${o.brandLabel}, ${m.colours.filter((c) => c.count).length} colours`,
  ];
  facts.forEach((f, i) => p.text(M, 108 + i * 15, f, 10));

  const boxW = PAGE_W - 2 * M;
  const boxH = 340;
  const cell = Math.min(boxW / m.width, boxH / m.height);
  const left = (PAGE_W - cell * m.width) / 2;
  const top = 192;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width;) {
      const c = m.cells[y * m.width + x];
      let run = 1;
      while (x + run < m.width && m.cells[y * m.width + x + run] === c) run++;
      if (c >= 0)
        p.rect(left + x * cell, top + y * cell, run * cell + 0.15, cell + 0.15, m.colours[c].rgb);
      x += run;
    }
  }

  let ty = 560;
  const section = (heading: string, lines: string[]) => {
    p.text(M, ty, heading, 11, { bold: true });
    ty += 15;
    for (const l of lines) {
      p.text(M, ty, l, 9);
      ty += 12.5;
    }
    ty += 6;
  };
  section("In this pack", contents);
  section("To paint your own canvas", [
    "1. Print the template pages at 100% (Actual size), never 'Fit to page'. Check the 50 mm line.",
    "2. Join the pages, then tape the canvas on top, threads square to the template lines.",
    "3. Check ten stitches against ten squares before you start.",
    "4. Use acrylic or fabric paint that is waterproof once dry. Keep it thin so holes stay open.",
    "5. Paint one shade at a time, finishing every patch before opening the next. Lighter shades first.",
    "6. Dab each paint on a scrap of canvas, write its symbol beside it, and compare in daylight.",
    "7. Leave to dry completely before stitching.",
  ]);
  section("To stitch from the chart", [
    "Count from the chart onto blank canvas. Heavy gridlines mark every ten stitches.",
    "Arrows mark the centre: fold the canvas in four to find its middle and start there.",
    "Grey bars mark stitches repeated from the next page, so the pages line up when joined.",
  ]);
  return p;
}

function heading(p: Page, o: ChartPdfOptions, name: string, detail: string) {
  p.text(M, 48, `${o.title} - ${name}`, 12, { bold: true });
  p.text(M, 63, detail, 9, { colour: GREY });
}

function templatePages(m: Model, o: ChartPdfOptions): Page[] {
  const cell = 72 / o.meshCount; // actual size
  const perX = Math.floor((PAGE_W - 2 * M) / cell);
  const perY = Math.floor((PAGE_H - TOP - BOTTOM) / cell);
  const overlap = 5;
  const background = backgroundColour(m);
  const box =
    background >= 0 ? motifBox(m, background) : { x0: 0, x1: m.width, y0: 0, y1: m.height };
  const [wx0, wx1] = templateWindow(m.width, box.x0, box.x1, perX, overlap);
  const [wy0, wy1] = templateWindow(m.height, box.y0, box.y1, perY, overlap);
  const shift =
    (start: number) =>
    ([a, b]: [number, number]): [number, number] => [a + start, b + start];
  const xs = tiles(wx1 - wx0, perX, overlap).map(shift(wx0));
  const ys = tiles(wy1 - wy0, perY, overlap).map(shift(wy0));
  // Plain background left off the template, to be added on the canvas.
  const beyond = [
    [wx0, "left"],
    [m.width - wx1, "right"],
    [wy0, "top"],
    [m.height - wy1, "bottom"],
  ]
    .filter(([k]) => (k as number) > 0)
    .map(([k, side]) => `${k} at the ${side}`)
    .join(", ");
  const labels = regionLabels(m);
  const font = Math.min(7, cell * 0.85);
  const pages: Page[] = [];
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= m.width || y >= m.height ? -1 : m.cells[y * m.width + x];

  ys.forEach(([y0, y1], row) => {
    xs.forEach(([x0, x1], col) => {
      const p = new Page();
      const left = (PAGE_W - (x1 - x0) * cell) / 2;
      const px = (x: number) => left + (x - x0) * cell;
      const py = (y: number) => TOP + (y - y0) * cell;
      heading(
        p,
        o,
        "painting template (actual size)",
        `Page ${pages.length + 1} of ${xs.length * ys.length}: column ${col + 1}, row ${row + 1}. Columns ${x0 + 1}-${x1}, rows ${y0 + 1}-${y1}.` +
          (xs.length * ys.length > 1 ? " Grey bands repeat on the next page: overlap them." : ""),
      );

      // Overlap bands.
      const band: Rgb = [0.92, 0.92, 0.92];
      if (beyond) {
        p.text(
          M,
          76,
          `Plain background (${m.colours[background]?.symbol ?? "unstitched"}) continues beyond the template: add ${beyond} (stitches).`,
          9,
          { bold: true },
        );
      }
      const bw = overlap * cell;
      if (col > 0) p.rect(px(x0), py(y0), bw, py(y1) - py(y0), band);
      if (col < xs.length - 1) p.rect(px(x1) - bw, py(y0), bw, py(y1) - py(y0), band);
      if (row > 0) p.rect(px(x0), py(y0), px(x1) - px(x0), bw, band);
      if (row < ys.length - 1) p.rect(px(x0), py(y1) - bw, px(x1) - px(x0), bw, band);

      // Boundaries between colours.
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x < x1;) {
          let run = 0;
          while (x + run < x1 && at(x + run, y - 1) !== at(x + run, y)) run++;
          if (run) p.line(px(x), py(y), px(x + run), py(y), 0.5);
          x += run || 1;
        }
      }
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y < y1;) {
          let run = 0;
          while (y + run < y1 && at(x - 1, y + run) !== at(x, y + run)) run++;
          if (run) p.line(px(x), py(y), px(x), py(y + run), 0.5);
          y += run || 1;
        }
      }
      for (const l of labels) {
        if (l.x < x0 || l.x >= x1 || l.y < y0 || l.y >= y1) continue;
        p.symbol(px(l.x) + cell / 2, py(l.y) + cell / 2, m.colours[l.colour].symbol, font);
      }

      if (m.lines.length) drawOutlines(p, m.lines, px, py, x0, y0, x1, y1, Math.max(0.8, cell * 0.18));

      // Corner marks and scale check.
      for (const [cx, cy] of [
        [px(x0), py(y0)],
        [px(x1), py(y0)],
        [px(x0), py(y1)],
        [px(x1), py(y1)],
      ]) {
        p.line(cx - 8, cy, cx + 8, cy, 0.4, GREY);
        p.line(cx, cy - 8, cx, cy + 8, 0.4, GREY);
      }
      const sy = PAGE_H - 30;
      p.line(M, sy, M + 50 * MM, sy, 1);
      p.line(M, sy - 4, M, sy + 4, 1);
      p.line(M + 50 * MM, sy - 4, M + 50 * MM, sy + 4, 1);
      p.text(M + 50 * MM + 8, sy + 3, "This line must measure exactly 50 mm.", 8);
      pages.push(p);
    });
  });
  return pages;
}

/** Overlap between picture pages, in points (10 mm). */
const PICTURE_OVERLAP = 10 * MM;

/** Start and end (in points) of each page's share of a length, overlapping,
 *  shared out evenly so no page carries only a sliver. */
export function pictureTiles(total: number, perPage: number, overlap: number): Array<[number, number]> {
  const pages = total <= perPage ? 1 : Math.ceil((total - overlap) / (perPage - overlap));
  const share = (total + (pages - 1) * overlap) / pages;
  return Array.from({ length: pages }, (_, i) => {
    const start = i * (share - overlap);
    return [start, Math.min(total, start + share)] as [number, number];
  });
}

/**
 * The design picture at actual size, for painting freehand: the pages are
 * joined, laid under the canvas, and the picture painted straight onto the
 * open mesh (Delaney, 27 Dec 2026). It covers the whole canvas, split across
 * A4 pages that overlap by 10 mm.
 */
function picturePages(m: Model, o: ChartPdfOptions, img: PdfImage): Page[] {
  const pw = (m.width / o.meshCount) * 72, ph = (m.height / o.meshCount) * 72;
  const perX = PAGE_W - 2 * M, perY = PAGE_H - TOP - BOTTOM;
  const xs = pictureTiles(pw, perX, PICTURE_OVERLAP);
  const ys = pictureTiles(ph, perY, PICTURE_OVERLAP);
  const total = xs.length * ys.length;
  const pages: Page[] = [];
  ys.forEach(([y0, y1], row) => {
    xs.forEach(([x0, x1], col) => {
      const p = new Page();
      const left = (PAGE_W - (x1 - x0)) / 2;
      heading(
        p,
        o,
        "picture for freehand painting (actual size)",
        `Page ${pages.length + 1} of ${total}: column ${col + 1}, row ${row + 1}.` +
          (total > 1 ? " Overlap each page with the next by 10 mm, matching the picture." : ""),
      );
      p.text(M, 78, "Print at 100% (Actual size). Lay the canvas on top, threads square to the edges, and paint over the picture.", 8.5, { bold: true });
      p.image(img, left - x0, TOP - y0, pw, ph, { x: left, y: TOP, w: x1 - x0, h: y1 - y0 });
      // Frame, the overlap edges, and corner marks.
      const fx0 = left, fy0 = TOP, fx1 = left + (x1 - x0), fy1 = TOP + (y1 - y0);
      p.line(fx0, fy0, fx1, fy0, 0.3, GREY);
      p.line(fx0, fy1, fx1, fy1, 0.3, GREY);
      p.line(fx0, fy0, fx0, fy1, 0.3, GREY);
      p.line(fx1, fy0, fx1, fy1, 0.3, GREY);
      if (col < xs.length - 1) p.line(fx1 - PICTURE_OVERLAP, fy0 - 6, fx1 - PICTURE_OVERLAP, fy0, 0.6, GREY);
      if (row < ys.length - 1) p.line(fx0 - 6, fy1 - PICTURE_OVERLAP, fx0, fy1 - PICTURE_OVERLAP, 0.6, GREY);
      for (const [cx, cy] of [[fx0, fy0], [fx1, fy0], [fx0, fy1], [fx1, fy1]]) {
        p.line(cx - 8, cy, cx + 8, cy, 0.4, GREY);
        p.line(cx, cy - 8, cx, cy + 8, 0.4, GREY);
      }
      // The canvas's centre, to line up with the middle of the canvas.
      const cxp = pw / 2, cyp = ph / 2;
      if (cxp >= x0 && cxp <= x1 && cyp >= y0 && cyp <= y1) {
        const ax = left + (cxp - x0), ay = TOP + (cyp - y0);
        p.line(ax - 10, ay, ax + 10, ay, 0.8, BLACK);
        p.line(ax, ay - 10, ax, ay + 10, 0.8, BLACK);
        p.text(ax + 12, ay - 3, "centre", 7, { colour: GREY });
      }
      const sy = PAGE_H - 30;
      p.line(M, sy, M + 50 * MM, sy, 1);
      p.line(M, sy - 4, M, sy + 4, 1);
      p.line(M + 50 * MM, sy - 4, M + 50 * MM, sy + 4, 1);
      p.text(M + 50 * MM + 8, sy + 3, "This line must measure exactly 50 mm.", 8);
      pages.push(p);
    });
  });
  return pages;
}

/** Stitches repeated from the previous page, so pages line up when joined. */
const CHART_OVERLAP = 3;

/** Part of segment (x1,y1)-(x2,y2) inside the box, or null (Liang-Barsky). */
function clipSegment(
  x1: number, y1: number, x2: number, y2: number,
  bx0: number, by0: number, bx1: number, by1: number,
): [number, number, number, number] | null {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const checks: Array<[number, number]> = [[-dx, x1 - bx0], [dx, bx1 - x1], [-dy, y1 - by0], [dy, by1 - y1]];
  for (const [pp, q] of checks) {
    if (pp === 0) { if (q < 0) return null; continue; }
    const r = q / pp;
    if (pp < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

/** Outlines within a window of holes, drawn with a thin white edge so they
 *  read over any colour. */
function drawOutlines(
  p: Page, lines: ChartLine[], px: (x: number) => number, py: (y: number) => number,
  x0: number, y0: number, x1: number, y1: number, width: number,
) {
  for (const pass of [0, 1]) {
    for (const ln of lines) {
      const rgb = hexRgb(ln.hex);
      for (let k = 0; k + 3 < ln.pts.length; k += 2) {
        const c = clipSegment(ln.pts[k], ln.pts[k + 1], ln.pts[k + 2], ln.pts[k + 3], x0, y0, x1, y1);
        if (!c) continue;
        p.line(px(c[0]), py(c[1]), px(c[2]), py(c[3]), pass ? width : width + 1.2, pass ? rgb : [1, 1, 1]);
      }
    }
  }
}

function chartPages(m: Model, o: ChartPdfOptions, outlinesOnly = false): Page[] {
  const cell = o.chartStyle?.large ? 11 : 8;
  const gutter = 18;
  const perX = Math.floor((PAGE_W - 2 * M - gutter) / cell / 10) * 10;
  const perY = Math.floor((PAGE_H - TOP - BOTTOM) / cell / 10) * 10;
  const ovX = m.width > perX ? CHART_OVERLAP : 0;
  const ovY = m.height > perY ? CHART_OVERLAP : 0;
  const xs = tiles(m.width, perX, ovX);
  const ys = tiles(m.height, perY, ovY);
  const pages: Page[] = [];
  const thin: Rgb = [0.62, 0.62, 0.62];
  const band: Rgb = [0.72, 0.72, 0.72];
  const centreX = m.width / 2,
    centreY = m.height / 2;
  const total = xs.length * ys.length;

  ys.forEach(([y0, y1], row) => {
    xs.forEach(([x0, x1], col) => {
      const p = new Page();
      const left = M + gutter;
      const px = (x: number) => left + (x - x0) * cell;
      const py = (y: number) => TOP + (y - y0) * cell;
      const notes = [
        total > 1 ? `Page ${pages.length + 1} of ${total}: column ${col + 1}, row ${row + 1}.` : "",
        `Stitches ${x0 + 1}-${x1} across, ${y0 + 1}-${y1} down.`,
      ];
      heading(p, o, outlinesOnly ? "outlines" : "symbol chart", notes.filter(Boolean).join(" "));
      if (total > 1) {
        // Where this page sits among the others.
        const bw = Math.min(10, 70 / xs.length),
          bh = Math.min(7, 30 / ys.length);
        const mx = PAGE_W - M - bw * xs.length;
        ys.forEach((_, r) =>
          xs.forEach((_, c) => {
            const here = r === row && c === col;
            p.rect(mx + c * bw, 40 + r * bh, bw - 1, bh - 1, here ? BLACK : band);
          }),
        );
      }
      const bw = !!o.chartStyle?.blackAndWhite;
      const symSize = o.chartStyle?.large ? 8 : 6;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (outlinesOnly) break;
          const c = m.cells[y * m.width + x];
          if (c < 0) continue;
          const col_ = m.colours[c];
          if (!bw) p.rect(px(x), py(y), cell, cell, col_.rgb);
          p.symbol(px(x) + cell / 2, py(y) + cell / 2, col_.symbol, symSize, {
            bold: true,
            colour: bw || luminance(col_.rgb) > 0.5 ? BLACK : [1, 1, 1],
          });
        }
      }
      const gridHeavy = o.chartStyle?.boldGrid ? 1.4 : 1;
      const gridThin = o.chartStyle?.boldGrid ? 0.5 : 0.25;
      for (let x = x0; x <= x1; x++) {
        const heavy = x % 10 === 0 || x === m.width;
        p.line(px(x), py(y0), px(x), py(y1), heavy ? gridHeavy : gridThin, heavy ? BLACK : thin);
        if (x > x0 && x % 10 === 0) p.text(px(x), TOP - 4, String(x), 7, { align: "centre" });
      }
      for (let y = y0; y <= y1; y++) {
        const heavy = y % 10 === 0 || y === m.height;
        p.line(px(x0), py(y), px(x1), py(y), heavy ? gridHeavy : gridThin, heavy ? BLACK : thin);
        if (y > y0 && y % 10 === 0) p.text(left - 4, py(y) + 2.5, String(y), 7, { align: "right" });
      }
      if (m.lines.length) drawOutlines(p, m.lines, px, py, x0, y0, x1, y1, cell * 0.22);
      // Repeated stitches: a grey bar beside the columns and rows that also
      // appear on the neighbouring page.
      if (col > 0 && ovX) p.rect(px(x0), py(y1) + 3, ovX * cell, 3, band);
      if (col < xs.length - 1 && ovX) p.rect(px(x1 - ovX), py(y1) + 3, ovX * cell, 3, band);
      if (row > 0 && ovY) p.rect(px(x1) + 3, py(y0), 3, ovY * cell, band);
      if (row < ys.length - 1 && ovY) p.rect(px(x1) + 3, py(y1 - ovY), 3, ovY * cell, band);
      // Centre arrows, on every edge of the page the centre line crosses.
      const a = 5;
      if (centreX >= x0 && centreX <= x1) {
        const cx = px(centreX);
        p.poly(
          [
            [cx - a, py(y0) - 22],
            [cx + a, py(y0) - 22],
            [cx, py(y0) - 22 + a * 1.4],
          ],
          BLACK,
        );
        p.poly(
          [
            [cx - a, py(y1) + 9 + a * 1.4],
            [cx + a, py(y1) + 9 + a * 1.4],
            [cx, py(y1) + 9],
          ],
          BLACK,
        );
      }
      if (centreY >= y0 && centreY <= y1) {
        const cy = py(centreY);
        p.poly(
          [
            [M - 10, cy - a],
            [M - 10, cy + a],
            [M - 10 + a * 1.4, cy],
          ],
          BLACK,
        );
        p.poly(
          [
            [px(x1) + 9 + a * 1.4, cy - a],
            [px(x1) + 9 + a * 1.4, cy + a],
            [px(x1) + 9, cy],
          ],
          BLACK,
        );
      }
      pages.push(p);
    });
  });
  return pages;
}

/** Quantities are worked out per key row; the background has its own row
 *  even when it shares a thread with a design colour. */
const qtyKey = (c: { code: string; background?: boolean }) =>
  c.background ? `B:${c.code}` : c.code;

const span = (r: { min: number; max: number }, dp: number) => {
  const a = r.min.toFixed(dp);
  const b = r.max.toFixed(dp);
  return a === b ? a : `${a}-${b}`;
};

/** Yards and skeins per colour code, from the same sums as the on-screen list. */
export function threadQuantities(
  colours: Array<{ code: string; count: number; decorative?: number; background?: boolean }>,
  o: Pick<ChartPdfOptions, "meshCount" | "thread">,
): Map<string, { yards: string; skeins: string }> {
  const out = new Map<string, { yards: string; skeins: string }>();
  if (!o.thread) return out;
  const { lines } = estimateWithStitchTypes({
    usage: colours.map((c) => ({
      id: qtyKey(c),
      tent: c.count - (c.decorative ?? 0),
      decorative: c.decorative ?? 0,
    })),
    mesh: o.meshCount,
    stitchType: o.thread.stitchType,
    knownThreadKey: o.thread.key,
    excludeIds: [NOT_STITCHABLE],
  });
  for (const line of lines) {
    const r = line.result;
    if (!r) continue;
    out.set(line.colourId, {
      yards: span(r.yardsRange, 1),
      skeins: r.unitsRange ? span(r.unitsRange, 0) : "-",
    });
  }
  return out;
}

function keyPages(m: Model, o: ChartPdfOptions): Page[] {
  const rows = m.colours.filter((c) => c.count).sort((a, b) => b.count - a.count);
  const perPage = 31;
  const rowH = 21;
  const need = threadQuantities(rows, o);
  const right = { stitches: M + 370, yards: M + 446, skeins: PAGE_W - M };
  const pages: Page[] = [];
  for (let start = 0; start < rows.length; start += perPage) {
    const p = new Page();
    heading(
      p,
      o,
      "thread key",
      `${o.brandLabel}. Screen and printed colours are a guide only: buy by code.`,
    );
    p.text(M, TOP - 6, "Symbol", 8, { bold: true });
    p.text(M + 40, TOP - 6, "Colour", 8, { bold: true });
    p.text(M + 90, TOP - 6, "Code", 8, { bold: true });
    p.text(M + 140, TOP - 6, "Name", 8, { bold: true });
    p.text(right.stitches, TOP - 6, "Stitches", 8, { bold: true, align: "right" });
    if (o.thread) {
      p.text(right.yards, TOP - 6, "Yards", 8, { bold: true, align: "right" });
      p.text(right.skeins, TOP - 6, "Skeins", 8, { bold: true, align: "right" });
      const notes = [
        `Quantities are estimates for ${o.thread.stitchType} stitch and vary with tension.`,
        ...(m.stitches
          ? ["Decorative stitch areas use more yarn: their share is a minimum, so buy extra."]
          : []),
        "A range means buy the higher figure. Buy each colour at one time, so the dye lot matches.",
        ...([...need.keys()].length < rows.length
          ? ["A dash means no estimate is available: ask your supplier."]
          : []),
      ];
      notes.forEach((t, i) => p.text(M, PAGE_H - 44 + i * 11, t, 8));
    }
    if (m.pairs.length)
      p.text(
        M,
        76,
        "Some shades are very close: label both pots with their symbols before opening them.",
        9,
        { bold: true },
      );
    rows.slice(start, start + perPage).forEach((c, i) => {
      const y = TOP + 2 + i * rowH;
      p.symbol(M + 16, y + 9, c.symbol, 11, { bold: true });
      if (c.background) {
        // Boxed, to set the background apart from the design's colours.
        p.line(M + 9, y + 3, M + 23, y + 3, 0.8);
        p.line(M + 9, y + 17, M + 23, y + 17, 0.8);
        p.line(M + 9, y + 3, M + 9, y + 17, 0.8);
        p.line(M + 23, y + 3, M + 23, y + 17, 0.8);
      }
      p.rect(M + 40, y + 3, 38, 13, c.rgb);
      p.text(M + 90, y + 13, c.code, 10);
      const me = m.colours.indexOf(c);
      const alike = m.pairs
        .filter((q) => q.includes(me))
        .map(([a, b]) => m.colours[a === me ? b : a].symbol)
        .map((sy) => SHAPE_SYMBOLS[sy]?.name ?? sy);
      const name = c.name.length > 32 ? `${c.name.slice(0, 30)}...` : c.name;
      p.text(M + 140, y + (alike.length ? 10 : 13), name, 9);
      if (alike.length)
        p.text(M + 140, y + 18, `Very close to ${alike.slice(0, 4).join("  ")}`, 7, { bold: true });
      p.text(right.stitches, y + 13, c.count.toLocaleString("en-GB"), 10, { align: "right" });
      if (o.thread) {
        p.text(right.yards, y + 13, need.get(qtyKey(c))?.yards ?? "-", 10, { align: "right" });
        p.text(right.skeins, y + 13, need.get(qtyKey(c))?.skeins ?? "-", 10, { align: "right" });
      }
      p.line(M, y + rowH, PAGE_W - M, y + rowH, 0.25, GREY);
    });
    pages.push(p);
  }
  return pages;
}

/** Outline threads: each colour, its stitched length, and how much to buy. */
function outlineKeyPages(m: Model, o: ChartPdfOptions): Page[] {
  if (!m.lines.length) return [];
  const byId = new Map<string, { name: string; hex: string; holes: number; lines: number }>();
  for (const ln of m.lines) {
    let len = 0;
    for (let k = 0; k + 3 < ln.pts.length; k += 2)
      len += Math.hypot(ln.pts[k + 2] - ln.pts[k], ln.pts[k + 3] - ln.pts[k + 1]);
    const cur = byId.get(ln.id) ?? { name: ln.name, hex: ln.hex, holes: 0, lines: 0 };
    cur.holes += len;
    cur.lines += 1;
    byId.set(ln.id, cur);
  }
  const p = new Page();
  heading(p, o, "outline key", "Outlines are worked last, over the finished stitches, hole to hole (backstitch).");
  p.text(M, TOP - 6, "Colour", 8, { bold: true });
  p.text(M + 50, TOP - 6, "Code", 8, { bold: true });
  p.text(M + 100, TOP - 6, "Name", 8, { bold: true });
  p.text(M + 330, TOP - 6, "Stitched length", 8, { bold: true, align: "right" });
  p.text(PAGE_W - M, TOP - 6, "Thread to allow", 8, { bold: true, align: "right" });
  [...byId.entries()].forEach(([code, v], i) => {
    const y = TOP + 2 + i * 21;
    p.rect(M, y + 3, 38, 13, hexRgb(v.hex));
    p.text(M + 50, y + 13, code, 10);
    p.text(M + 100, y + 13, v.name.length > 30 ? `${v.name.slice(0, 28)}...` : v.name, 9);
    const inches = v.holes / o.meshCount;
    p.text(M + 330, y + 13, `${(inches * 2.54).toFixed(0)} cm (${inches.toFixed(0)} in)`, 10, { align: "right" });
    // Backstitch uses about three times its length, plus ends to finish.
    const allow = inches * 3 + v.lines * 4;
    p.text(PAGE_W - M, y + 13, `${Math.ceil((allow * 2.54) / 10) * 10} cm (${Math.ceil(allow / 36 * 10) / 10} yd)`, 10, { align: "right" });
    p.line(M, y + 21, PAGE_W - M, y + 21, 0.25, GREY);
  });
  p.text(M, PAGE_H - 44, "Use a single strand or a finer thread than the stitches, so outlines stay crisp.", 8);
  return [p];
}

/** The whole design on one page, showing where each of two close shades goes. */
function pairPages(m: Model, o: ChartPdfOptions): Page[] {
  const boxTop = 128;
  const cell = Math.min((PAGE_W - 2 * M) / m.width, (PAGE_H - boxTop - M) / m.height);
  const left = (PAGE_W - cell * m.width) / 2;
  const px = (x: number) => left + x * cell;
  const py = (y: number) => boxTop + y * cell;
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= m.width || y >= m.height ? -1 : m.cells[y * m.width + x];
  const light: Rgb = [0.72, 0.72, 0.72];

  return m.pairs.slice(0, MAX_PAIR_PAGES).map(([a, b]) => {
    const p = new Page();
    const A = m.colours[a];
    const B = m.colours[b];
    heading(
      p,
      o,
      `close shades ${symText(A.symbol)} and ${symText(B.symbol)}`,
      "Not actual size. Use this to see where each shade goes.",
    );
    [
      [light, A, "Grey"],
      [BLACK, B, "Black"],
    ].forEach(([fill, c, word], i) => {
      const colour = c as Colour;
      const y = 80 + i * 18;
      p.rect(M, y, 20, 12, fill as Rgb);
      p.text(
        M + 28,
        y + 10,
        `${word}:  ${colour.code}  ${colour.name},  symbol  ${symText(colour.symbol)}${i === 0 ? "   (paint first)" : ""}`,
        10,
      );
      p.rect(PAGE_W - M - 44, y, 44, 12, colour.rgb);
    });
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width;) {
        const c = at(x, y);
        let run = 1;
        while (x + run < m.width && at(x + run, y) === c) run++;
        if (c === a || c === b)
          p.rect(px(x), py(y), run * cell + 0.1, cell + 0.1, c === a ? light : BLACK);
        x += run;
      }
    }
    for (let y = 0; y <= m.height; y++) {
      for (let x = 0; x < m.width;) {
        let run = 0;
        while (x + run < m.width && at(x + run, y - 1) !== at(x + run, y)) run++;
        if (run) p.line(px(x), py(y), px(x + run), py(y), 0.3, GREY);
        x += run || 1;
      }
    }
    for (let x = 0; x <= m.width; x++) {
      for (let y = 0; y < m.height;) {
        let run = 0;
        while (y + run < m.height && at(x - 1, y + run) !== at(x, y + run)) run++;
        if (run) p.line(px(x), py(y), px(x), py(y + run), 0.3, GREY);
        y += run || 1;
      }
    }
    return p;
  });
}

function wrapText(t: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of t.split(" ")) {
    if (line && (line + " " + w).length > max) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

/** One page per decorative stitch: how to work it, and where it goes. */
function stitchGuidePages(m: Model, o: ChartPdfOptions): Page[] {
  const layer = m.stitches;
  if (!layer) return [];
  const counts = new Array(layer.kinds.length + 1).fill(0);
  layer.cells.forEach((v, i) => {
    if (m.cells[i] >= 0) counts[v]++;
  });
  const light: Rgb = [0.86, 0.86, 0.86];
  return layer.kinds.flatMap((id, k) => {
    const st = STITCH_BY_ID.get(id);
    if (!st || !counts[k + 1]) return [];
    const p = new Page();
    heading(
      p,
      o,
      `stitch guide: ${st.name}`,
      "Work this stitch in the areas shown in dark grey. The design map is not actual size.",
    );
    // Diagram: two tiles each way, threads drawn between canvas holes.
    const cols = st.tileW * 2,
      rows = st.tileH * 2;
    const u = 110 / Math.max(cols, rows);
    const ox = M + 6,
      oy = 84;
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= cols; x++) p.rect(ox + x * u - 1, oy + y * u - 1, 2, 2, GREY);
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++)
        for (const [a, b, c, d] of st.segments) {
          const x1 = a + tx * st.tileW,
            y1 = b + ty * st.tileH,
            x2 = c + tx * st.tileW,
            y2 = d + ty * st.tileH;
          if (Math.max(x1, x2) > cols || Math.max(y1, y2) > rows) continue;
          const len = Math.hypot(x2 - x1, y2 - y1) || 1;
          const ix = ((x2 - x1) / len) * 0.16,
            iy = ((y2 - y1) / len) * 0.16;
          p.line(
            ox + (x1 + ix) * u,
            oy + (y1 + iy) * u,
            ox + (x2 - ix) * u,
            oy + (y2 - iy) * u,
            2.2,
          );
        }
    const tx = M + 140;
    let ty = 96;
    for (const line of wrapText(st.description, 62)) {
      p.text(tx, ty, line, 10);
      ty += 14;
    }
    ty += 4;
    p.text(tx, ty, `${counts[k + 1].toLocaleString("en-GB")} stitches in this stitch.`, 10, {
      bold: true,
    });
    ty += 14;
    for (const line of wrapText(
      "Where the pattern meets the edge of an area, fill the gaps with shorter stitches in the same direction (compensation stitches). Each area keeps the colours shown on the symbol chart.",
      62,
    )) {
      p.text(tx, ty, line, 9, { colour: GREY });
      ty += 12;
    }
    // Design map.
    const boxTop = Math.max(210, ty + 16);
    const cell = Math.min((PAGE_W - 2 * M) / m.width, (PAGE_H - boxTop - M) / m.height);
    const left = (PAGE_W - cell * m.width) / 2;
    const dark: Rgb = [0.32, 0.32, 0.32];
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width;) {
        const i = y * m.width + x;
        const kind = m.cells[i] < 0 ? -1 : layer.cells[i] === k + 1 ? 1 : 0;
        let run = 1;
        while (x + run < m.width) {
          const j = i + run;
          const kj = m.cells[j] < 0 ? -1 : layer.cells[j] === k + 1 ? 1 : 0;
          if (kj !== kind) break;
          run++;
        }
        if (kind >= 0)
          p.rect(
            left + x * cell,
            boxTop + y * cell,
            run * cell + 0.1,
            cell + 0.1,
            kind ? dark : light,
          );
        x += run;
      }
    }
    return [p];
  });
}

export async function buildChartPdf(chart: ChartData, o: ChartPdfOptions): Promise<Uint8Array> {
  const m = buildPdfModel(chart);
  const template = templatePages(m, o);
  const picture = o.paintingPicture ? picturePages(m, o, o.paintingPicture) : [];
  const symbols = chartPages(m, o);
  const outlineOnly = o.outlinesOnlyPages && m.lines.length ? chartPages(m, o, true) : [];
  const outlineKey = outlineKeyPages(m, o);
  const key = keyPages(m, o);
  const shades = pairPages(m, o);
  const guide = stitchGuidePages(m, o);
  const count = (k: number) => `${k} page${k === 1 ? "" : "s"}`;
  const cover = coverPage(m, o, [
    `Painting template, actual size: ${count(template.length)}`,
    ...(picture.length ? [`Picture for freehand painting, actual size: ${count(picture.length)}`] : []),
    `Symbol chart: ${count(symbols.length)}`,
    ...(outlineOnly.length ? [`Outlines only: ${count(outlineOnly.length)}`] : []),
    `Thread key: ${count(key.length)}`,
    ...(outlineKey.length ? [`Outline key: ${count(outlineKey.length)}`] : []),
    ...(shades.length ? [`Close-shade guides: ${count(shades.length)}`] : []),
    ...(guide.length ? [`Stitch guide: ${count(guide.length)}`] : []),
  ]);
  const all = [cover, ...template, ...picture, ...symbols, ...outlineOnly, ...key, ...outlineKey, ...shades, ...guide];
  const shopName = o.shop?.name?.trim();
  if (shopName) {
    const line = clean(
      `(c) ${new Date().getFullYear()} ${shopName}${o.shop?.contact?.trim() ? ` - ${o.shop.contact.trim()}` : ""}. For personal use; please do not copy or share.`,
    );
    all.forEach((pg) => pg.text(PAGE_W / 2, PAGE_H - 18, line, 7, { colour: GREY, align: "centre" }));
  }
  return writePdf(all);
}
