// Shape symbols for charts: hearts, stars, diamonds and so on.
//
// These are drawn as shapes, never as font characters, so they look the same
// on every phone (no emoji hearts), and the PDF can print them (its standard
// fonts have no such characters). Each symbol is stored on the chart as its
// Unicode character, and described here in a unit square (0..1, y down) as
// filled polygons and/or outline paths.

export type ShapeDef = {
  name: string;
  /** Filled polygons. */
  fill?: Array<Array<[number, number]>>;
  /** Outlined closed paths (drawn with a stroke). */
  stroke?: Array<Array<[number, number]>>;
};

const circle = (cx: number, cy: number, r: number, n = 20): Array<[number, number]> =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

const star = (cx: number, cy: number, ro: number, ri: number, n = 5): Array<[number, number]> =>
  Array.from({ length: n * 2 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? ri : ro;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

const heart = (): Array<[number, number]> => {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([0.5 + x / 36, 0.47 - y / 36]);
  }
  return pts;
};

const poly = (n: number, r = 0.42, rot = -Math.PI / 2): Array<[number, number]> =>
  Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * Math.PI * 2;
    return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)];
  });

const diamond: Array<[number, number]> = [[0.5, 0.08], [0.88, 0.5], [0.5, 0.92], [0.12, 0.5]];
const square: Array<[number, number]> = [[0.15, 0.15], [0.85, 0.15], [0.85, 0.85], [0.15, 0.85]];
const triUp: Array<[number, number]> = [[0.5, 0.1], [0.9, 0.86], [0.1, 0.86]];
const triDown: Array<[number, number]> = [[0.1, 0.14], [0.9, 0.14], [0.5, 0.9]];
const plus: Array<[number, number]> = [
  [0.38, 0.1], [0.62, 0.1], [0.62, 0.38], [0.9, 0.38], [0.9, 0.62], [0.62, 0.62],
  [0.62, 0.9], [0.38, 0.9], [0.38, 0.62], [0.1, 0.62], [0.1, 0.38], [0.38, 0.38],
];
const rot45 = (pts: Array<[number, number]>): Array<[number, number]> =>
  pts.map(([x, y]) => {
    const dx = x - 0.5, dy = y - 0.5, c = Math.SQRT1_2;
    return [0.5 + dx * c - dy * c, 0.5 + dx * c + dy * c];
  });
const crescent = (): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI / 2 + (i / 24) * Math.PI;
    out.push([0.55 + 0.4 * Math.cos(a), 0.5 + 0.4 * Math.sin(a)]);
  }
  for (let i = 24; i >= 0; i--) {
    const a = Math.PI / 2 + (i / 24) * Math.PI;
    out.push([0.68 + 0.3 * Math.cos(a), 0.5 + 0.34 * Math.sin(a)]);
  }
  return out;
};

export const SHAPE_SYMBOLS: Record<string, ShapeDef> = {
  "♥": { name: "heart", fill: [heart()] },
  "♡": { name: "open heart", stroke: [heart()] },
  "★": { name: "star", fill: [star(0.5, 0.53, 0.46, 0.19)] },
  "☆": { name: "open star", stroke: [star(0.5, 0.53, 0.44, 0.19)] },
  "◆": { name: "diamond", fill: [diamond] },
  "◇": { name: "open diamond", stroke: [diamond] },
  "●": { name: "dot", fill: [circle(0.5, 0.5, 0.38)] },
  "○": { name: "circle", stroke: [circle(0.5, 0.5, 0.36)] },
  "■": { name: "square", fill: [square] },
  "□": { name: "open square", stroke: [square] },
  "▲": { name: "triangle", fill: [triUp] },
  "△": { name: "open triangle", stroke: [triUp] },
  "▼": { name: "down triangle", fill: [triDown] },
  "✚": { name: "plus", fill: [plus] },
  "✖": { name: "cross", fill: [rot45(plus)] },
  "⬢": { name: "hexagon", fill: [poly(6, 0.44, 0)] },
  "⬟": { name: "pentagon", fill: [poly(5, 0.44)] },
  "☾": { name: "moon", fill: [crescent()] },
  "♣": {
    name: "club",
    fill: [circle(0.5, 0.3, 0.17), circle(0.3, 0.55, 0.17), circle(0.7, 0.55, 0.17), [[0.45, 0.5], [0.55, 0.5], [0.62, 0.92], [0.38, 0.92]]],
  },
  "♠": {
    name: "spade",
    fill: [heart().map(([x, y]) => [x, 1 - y + 0.02] as [number, number]), [[0.45, 0.55], [0.55, 0.55], [0.64, 0.94], [0.36, 0.94]]],
  },
  "✿": {
    name: "flower",
    fill: [0, 1, 2, 3, 4].map((k) => {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 5;
      return circle(0.5 + 0.24 * Math.cos(a), 0.5 + 0.24 * Math.sin(a), 0.17, 14);
    }),
  },
};

export const SHAPE_SYMBOL_CHARS = Object.keys(SHAPE_SYMBOLS);

export function isShapeSymbol(s: string | undefined | null): boolean {
  return !!s && s in SHAPE_SYMBOLS;
}

/** Draw a shape symbol centred in a square of side `size` at (x, y) top-left. */
export function drawShapeSymbol(
  ctx: CanvasRenderingContext2D,
  ch: string,
  x: number,
  y: number,
  size: number,
  colour: string,
) {
  const def = SHAPE_SYMBOLS[ch];
  if (!def) return;
  const pad = size * 0.14;
  const s = size - pad * 2;
  const tx = (p: [number, number]): [number, number] => [x + pad + p[0] * s, y + pad + p[1] * s];
  ctx.save();
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(1, size * 0.09);
  ctx.lineJoin = "round";
  for (const shape of def.fill ?? []) {
    ctx.beginPath();
    shape.forEach((p, i) => (i ? ctx.lineTo(...tx(p)) : ctx.moveTo(...tx(p))));
    ctx.closePath();
    ctx.fill();
  }
  for (const shape of def.stroke ?? []) {
    ctx.beginPath();
    shape.forEach((p, i) => (i ? ctx.lineTo(...tx(p)) : ctx.moveTo(...tx(p))));
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

/** SVG path data for a shape symbol in a 0..100 box (for the colour key). */
export function shapeSymbolSvg(ch: string): { fills: string[]; strokes: string[] } | null {
  const def = SHAPE_SYMBOLS[ch];
  if (!def) return null;
  const d = (pts: Array<[number, number]>) =>
    pts.map(([px, py], i) => `${i ? "L" : "M"}${(px * 100).toFixed(1)} ${(py * 100).toFixed(1)}`).join(" ") + " Z";
  return { fills: (def.fill ?? []).map(d), strokes: (def.stroke ?? []).map(d) };
}
