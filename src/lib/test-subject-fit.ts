import { ellipseScale, FILL_SHARE, fillRect, scanSubject } from "./subject-fit.ts";

declare const Deno: { test(name: string, fn: () => void): void };

const SIZE = 200;
function image(bg: number, boxes: Array<[number, number, number, number]>) {
  const d = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
  for (let p = 0; p < SIZE * SIZE; p++) d.set([bg, bg, bg], p * 4);
  for (const [x0, y0, x1, y1] of boxes) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d.set([90, 90, 90], (y * SIZE + x) * 4);
  }
  return d;
}
const check = (ok: boolean, msg: string) => { if (!ok) throw new Error(msg); };

Deno.test("an off-white backdrop is not part of the subject", () => {
  const s = scanSubject(image(240, [[60, 60, 140, 140]]), SIZE, SIZE)!;
  check(s.backdrop?.[0] === 240, "backdrop found");
  check(s.bbox.minX > 0.25 && s.bbox.maxX < 0.75, "bbox hugs the subject");
});

Deno.test("a small stray at the edge is ignored", () => {
  const s = scanSubject(image(246, [[60, 60, 140, 140], [197, 40, 199, 46]]), SIZE, SIZE)!;
  check(s.bbox.maxX < 0.75, "stray did not widen the bbox");
});

Deno.test("a small detail away from the edge is kept", () => {
  const s = scanSubject(image(255, [[60, 60, 140, 140], [170, 40, 173, 43]]), SIZE, SIZE)!;
  check(s.bbox.maxX > 0.85, "detail counted");
});

Deno.test("a photographic edge gives no backdrop", () => {
  check(scanSubject(image(120, [[60, 60, 140, 140]]), SIZE, SIZE)!.backdrop === null, "no backdrop");
});

Deno.test("scale never magnifies and keeps the outline inside the drawn oval", () => {
  const s = scanSubject(image(255, [[90, 90, 110, 110]]), SIZE, SIZE)!;
  check(ellipseScale(s, 1, 1, 0.375, 0.4) === 1, "small subject untouched");
  const big = scanSubject(image(255, [[0, 0, 200, 200]]), SIZE, SIZE)!;
  const k = ellipseScale(big, 1, 1, 0.375, 0.4);
  for (const [x, y] of big.outline) check(Math.hypot(((x - 0.5) * k) / 0.375, ((y - 0.5) * k) / 0.4) < 1, "inside the oval");
});

Deno.test("a small subject is enlarged to fill the canvas, centred", () => {
  const s = scanSubject(image(255, [[30, 60, 110, 140]]), SIZE, SIZE)!;
  const r = fillRect(s, 1, 1)!;
  const left = r.x + s.bbox.minX * r.w, right = r.x + s.bbox.maxX * r.w, top = r.y + s.bbox.minY * r.h, bottom = r.y + s.bbox.maxY * r.h;
  check(Math.abs(right - left - FILL_SHARE) < 0.01, "fills the canvas");
  check(Math.abs(left + right - 1) < 0.01 && Math.abs(top + bottom - 1) < 0.01, "sits in the middle");
  check(Math.abs(r.w - r.h) < 1e-9, "keeps its shape on a square canvas");
});

Deno.test("a subject keeps its shape on an oblong canvas and inside a border", () => {
  const s = scanSubject(image(255, [[60, 60, 140, 140]]), SIZE, SIZE)!;
  const area = { x: 0.1, y: 0.2, w: 0.8, h: 0.6 }, aspect = 1.5;
  const r = fillRect(s, 1, aspect, area)!;
  check(Math.abs((r.w * aspect) / r.h - 1) < 1e-9, "not stretched");
  check(r.x + s.bbox.minX * r.w >= area.x && r.x + s.bbox.maxX * r.w <= area.x + area.w, "inside the border across");
  check(r.y + s.bbox.minY * r.h >= area.y && r.y + s.bbox.maxY * r.h <= area.y + area.h, "inside the border down");
});

Deno.test("a picture whose subject already fills it is left alone", () => {
  const s = scanSubject(image(255, [[8, 8, 192, 192]]), SIZE, SIZE)!;
  check(fillRect(s, 1, 1) === null, "left alone");
});
