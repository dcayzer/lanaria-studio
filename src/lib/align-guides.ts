// Smart alignment guides for moving motifs and pasted pieces, as in
// PowerPoint: while an item is dragged, it snaps to the canvas centre and to
// the edges and middles of the other motifs, and a line shows each alignment.
//
// Everything is in stitches. A box is { x, y, w, h } with x/y its top-left
// stitch. Centres can fall on half stitches; when an item and the canvas (or
// another motif) differ in odd/even width, the closest it can get -- half a
// stitch off -- counts as centred, since that is as centred as stitches allow.

export type Box = { x: number; y: number; w: number; h: number };

export type Guide = {
  /** "v" = a vertical line at x = pos; "h" = a horizontal line at y = pos. */
  axis: "v" | "h";
  pos: number;
  /** Extent of the line along its own direction, in stitches. */
  from: number;
  to: number;
  /** "canvas" = the canvas centre line; "item" = lined up with another motif. */
  kind: "canvas" | "item";
};

type Target = { pos: number; from: number; to: number; kind: "canvas" | "item" };

const anchors = (start: number, size: number) => [start, start + size / 2, start + size];

/** Best shift (within `snap` stitches) that lines one of the box's anchors up
 *  with a target, preferring the canvas centre, then the smallest shift. */
function bestShift(starts: number[], targets: Target[], snap: number): number {
  let best = 0, bestCost = Infinity;
  for (const t of targets) {
    // The canvas centre lines up with the item's middle only.
    for (const a of t.kind === "canvas" ? [starts[1]] : starts) {
      let d = t.pos - a;
      // Half-stitch differences cannot be closed; treat them as aligned.
      if (Math.abs(d) === 0.5) d = 0;
      const shift = Math.round(d);
      if (Math.abs(d) > snap) continue;
      const cost = Math.abs(d) + (t.kind === "canvas" ? -0.01 : 0);
      if (cost < bestCost) { bestCost = cost; best = shift; }
    }
  }
  return best;
}

function targetsFor(axis: "v" | "h", others: Box[], W: number, H: number): Target[] {
  const t: Target[] = [];
  if (axis === "v") t.push({ pos: W / 2, from: 0, to: H, kind: "canvas" });
  else t.push({ pos: H / 2, from: 0, to: W, kind: "canvas" });
  for (const o of others) {
    const [s, len, cs, clen] = axis === "v" ? [o.x, o.w, o.y, o.h] : [o.y, o.h, o.x, o.w];
    for (const p of anchors(s, len)) t.push({ pos: p, from: cs, to: cs + clen, kind: "item" });
  }
  return t;
}

/**
 * Snap a box being dragged and list the guides to draw.
 * @param snap how far (stitches) the box is pulled to line up; 0 = no pull,
 *             guides only where it already lines up.
 */
export function alignBox(box: Box, others: Box[], W: number, H: number, snap = 1): { box: Box; guides: Guide[] } {
  const vT = targetsFor("v", others, W, H);
  const hT = targetsFor("h", others, W, H);
  const dx = snap > 0 ? bestShift(anchors(box.x, box.w), vT, snap) : 0;
  const dy = snap > 0 ? bestShift(anchors(box.y, box.h), hT, snap) : 0;
  const b = { ...box, x: box.x + dx, y: box.y + dy };

  const guides: Guide[] = [];
  const seen = new Set<string>();
  const collect = (axis: "v" | "h", targets: Target[], starts: number[], cross: [number, number]) => {
    for (const t of targets) {
      for (const a of t.kind === "canvas" ? [starts[1]] : starts) {
        if (Math.abs(t.pos - a) > 0.5) continue;
        // Draw on the item's own anchor so the line runs through it.
        const pos = t.kind === "canvas" ? t.pos : a;
        const key = `${axis}:${t.kind}:${pos}`;
        if (t.kind === "item") {
          const from = Math.min(t.from, cross[0]), to = Math.max(t.to, cross[1]);
          const k = `${key}:${from}:${to}`;
          if (seen.has(k)) continue;
          seen.add(k);
          guides.push({ axis, pos: t.pos, from, to, kind: "item" });
        } else {
          if (seen.has(key)) continue;
          seen.add(key);
          guides.push({ axis, pos, from: t.from, to: t.to, kind: "canvas" });
        }
      }
    }
  };
  collect("v", vT, anchors(b.x, b.w), [b.y, b.y + b.h]);
  collect("h", hT, anchors(b.y, b.h), [b.x, b.x + b.w]);
  return { box: b, guides };
}
