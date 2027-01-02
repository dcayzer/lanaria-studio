// Small presentational pieces of the design page: glyph and border previews,
// the colour picker, section headings and the decorative frame (moved out of
// routes/index.tsx unchanged).

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { HAND_BORDERS } from "@/data/hand-charted-borders";
import { tileHandBorder } from "@/lib/hand-charted-border-tiling";
import { SwatchPicker } from "@/components/SwatchPicker";
import type { ThreadColor } from "@/data/threadPalettes";
import { previewGrid } from "@/lib/glyph-layers";
import type { Quarter } from "@/lib/layer-model";

export const BORDER_STYLES = [
  { id: "none", label: "None", layers: 0 },
  // A band filled with a pattern; its threads are kept with the pattern
  // (fill-patterns.ts), not in the border colours.
  { id: "filled", label: "Filled", layers: 0 },
  { id: "simple", label: "Simple", layers: 1 },
  { id: "double", label: "Double", layers: 2 },
  { id: "poppy", label: "Poppy", layers: 2 },
  { id: "flowers", label: "Flowers", layers: 3 },
  { id: "ladder", label: "Ladder", layers: 3 },
  { id: "interlock", label: "Interlock", layers: 2 },
  { id: "spades", label: "Spades", layers: 2 },
  { id: "small-flowers", label: "Small Flowers", layers: 3 },
  { id: "scandi-double", label: "Scandi Double", layers: 2 },
  { id: "oak-and-acorn", label: "Oak and Acorn", layers: 2 },
  { id: "scalloped-tulips", label: "Scalloped Tulips", layers: 3 },
  { id: "large-waves", label: "Large Waves", layers: 2 },
  { id: "small-wave", label: "Small Wave", layers: 2 },
  { id: "hellenic", label: "Hellenic", layers: 2 },
  { id: "squiggle", label: "Squiggle", layers: 3 },
  { id: "chain", label: "Chain", layers: 1 },
  { id: "scroll", label: "Scroll", layers: 1 },
] as const;

export type BorderStyleId = (typeof BORDER_STYLES)[number]["id"];

/** Colours for border layers not yet chosen: distinct, so a two- or
 *  three-colour border shows its pattern rather than one solid block. */
export const BORDER_DEFAULT_COLOURS = ["#3B4F35", "#8A2428", "#C9A04A"];

/** Renders a sample string using the ACTUAL charted glyphs, so the picker
 *  shows what will really be stitched rather than a CSS lookalike. */
export function GlyphPreview({
  fontId,
  sample,
  hex,
  shadowHex,
  maxPx = 240,
  rotation = 0,
  letterSpacing,
  wordSpacing,
}: {
  fontId: string | null;
  sample: string;
  hex: string;
  shadowHex?: string | null;
  maxPx?: number;
  rotation?: Quarter;
  letterSpacing?: number;
  wordSpacing?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const grid = previewGrid(fontId, sample, rotation, letterSpacing, wordSpacing);
    const h = grid.length;
    const w = grid[0]?.length ?? 1;
    if (!h || !w) return;
    const cell = Math.max(1, Math.min(4, Math.floor(maxPx / w)));
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * cell * dpr;
    cv.height = h * cell * dpr;
    cv.style.width = `${w * cell}px`;
    cv.style.height = `${h * cell}px`;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w * cell, h * cell);
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const v = grid[r][c];
        if (v === "0") continue;
        ctx.fillStyle = v === "2" ? shadowHex || hex : hex;
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
  }, [fontId, sample, hex, shadowHex, maxPx, rotation, letterSpacing, wordSpacing]);
  return <canvas ref={canvasRef} style={{ imageRendering: "pixelated" }} />;
}

export function ColorPicker({
  label,
  palette,
  selectedHex,
  onSelect,
  compact = false,
}: {
  label: string;
  palette: ThreadColor[];
  selectedHex: string | null;
  onSelect: (hex: string) => void;
  compact?: boolean;
}) {
  const value = palette.find((c) => c.hex === selectedHex) ?? null;
  const disabled = palette.length === 0;

  return (
    <div className={compact ? "flex items-center gap-3" : "space-y-2"}>
      <Label className="font-serif text-sm">{label}</Label>
      <SwatchPicker
        value={value}
        onChange={(c) => onSelect(c.hex)}
        palette={palette}
        disabled={disabled}
        compact={compact}
      />
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">{eyebrow}</p>
      <h2 className="mt-3 font-serif text-3xl">{title}</h2>
      <p className="mt-3 text-sm italic text-muted-foreground">{description}</p>
    </div>
  );
}

export function PlaceholderPanel({ label }: { label: string }) {
  return (
    <div className="mx-auto mt-8 max-w-3xl rounded-lg border border-dashed border-border bg-card/60 px-6 py-20 text-center">
      <p className="font-serif text-lg text-foreground">{label}</p>
      <p className="mt-2 text-sm italic text-muted-foreground">Coming soon.</p>
    </div>
  );
}

export function BorderPreview({
  styleId,
  colors,
}: {
  styleId: BorderStyleId;
  colors: (string | null)[];
}) {
  const fallback = "#3B4F35";
  const c1 = colors[0] ?? BORDER_DEFAULT_COLOURS[0] ?? fallback;
  const c2 = colors[1] ?? BORDER_DEFAULT_COLOURS[1];
  const c3 = colors[2] ?? BORDER_DEFAULT_COLOURS[2];

  // All borders are drawn INSIDE the canvas rect (20,20)-(180,120).
  // Use an inset frame at (24,24)-(176,116).
  const IX1 = 24,
    IY1 = 24,
    IX2 = 176,
    IY2 = 116;
  const IW = IX2 - IX1,
    IH = IY2 - IY1;

  // Floral: corner + mid-edge flowers, all inside the canvas
  const Flower = ({ cx, cy, color }: { cx: number; cy: number; color: string }) => (
    <g fill={color}>
      <circle cx={cx} cy={cy - 3.5} r="2" />
      <circle cx={cx + 3.5} cy={cy} r="2" />
      <circle cx={cx} cy={cy + 3.5} r="2" />
      <circle cx={cx - 3.5} cy={cy} r="2" />
      <circle cx={cx} cy={cy} r="1.4" fill={c2} />
    </g>
  );

  return (
    <svg viewBox="0 0 200 140" className="mx-auto mt-3 h-40 w-full max-w-xs">
      <rect
        x="20"
        y="20"
        width="160"
        height="100"
        fill="#FAF6EA"
        stroke="#E5DCC7"
        strokeWidth="0.5"
      />

      {styleId === "simple" && (
        <rect x={IX1} y={IY1} width={IW} height={IH} fill="none" stroke={c1} strokeWidth="2" />
      )}

      {styleId === "double" && (
        <>
          <rect x={IX1} y={IY1} width={IW} height={IH} fill="none" stroke={c1} strokeWidth="1.6" />
          <rect
            x={IX1 + 4}
            y={IY1 + 4}
            width={IW - 8}
            height={IH - 8}
            fill="none"
            stroke={c2}
            strokeWidth="1.2"
          />
        </>
      )}

      {(() => {
        const hb = HAND_BORDERS.find((b) => b.id === styleId);
        if (!hb) return null;
        // Tile it on a frame the shape of the preview, large enough for the
        // border's corners to sit apart (deep borders such as Oak and Acorn
        // filled a small square frame solid, and a square frame ran past the
        // bottom of the oblong preview).
        const depth = hb.corner?.height ?? 8;
        const tw = Math.max(40, depth * 7);
        const th = Math.max(Math.round((tw * IH) / IW), depth * 4);
        const grid = tileHandBorder(hb, tw, th);
        const rows = grid.length, cols = grid[0]?.length ?? 0;
        if (!rows || !cols) return null;
        const cell = Math.min(IW / cols, IH / rows);
        const ox = IX1 + (IW - cols * cell) / 2, oy = IY1 + (IH - rows * cell) / 2;
        const roleColors = [c1, c2, c3];
        const rects: ReactElement[] = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const role = grid[r][c];
            if (!role) continue;
            rects.push(
              <rect
                key={`${r}-${c}`}
                x={ox + c * cell}
                y={oy + r * cell}
                width={cell + 0.3}
                height={cell + 0.3}
                fill={roleColors[role - 1] ?? c1}
              />,
            );
          }
        }
        return <>{rects}</>;
      })()}
    </svg>
  );
}

const MOSS = "#6B1E2E"; // burgundy field
export const IVORY = "#F4EFE0"; // cream
const GROUT = "#4E1421"; // deep burgundy
export const BLUSH = "#DEAAB0";
const BLUSH_DEEP = "#C4808C";

// Small ivory + mossy-green mosaic tile pattern for text fill.
const MOSAIC_SVG = `<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'>\
<rect width='10' height='10' fill='${GROUT}'/>\
<rect x='0.5' y='0.5' width='4' height='4' fill='${MOSS}'/>\
<rect x='5.5' y='0.5' width='4' height='4' fill='${IVORY}'/>\
<rect x='0.5' y='5.5' width='4' height='4' fill='${IVORY}'/>\
<rect x='5.5' y='5.5' width='4' height='4' fill='${MOSS}'/>\
</svg>`;
export const MOSAIC_BG = `url("data:image/svg+xml;utf8,${encodeURIComponent(MOSAIC_SVG)}")`;

const BORDER_THICKNESS = 28; // px
const BORDER_BG = "#f2e9d4";
const BORDER_TILE_WIDTH = 56;

const BORDER_SVG = `<svg xmlns='http://www.w3.org/2000/svg' width='${BORDER_TILE_WIDTH}' height='${BORDER_THICKNESS}' viewBox='0 0 ${BORDER_TILE_WIDTH} ${BORDER_THICKNESS}'>\
<rect width='${BORDER_TILE_WIDTH}' height='${BORDER_THICKNESS}' fill='${GROUT}'/>\
<path d='M0 0h8l-1 8H0zM8 0h8l1 8H7zM17 0h9l-1 8h-8zM25 0h9l1 8H25zM35 0h8l-1 8h-8zM43 0h8l1 8H42zM52 0h4v8h-4z' fill='${IVORY}'/>\
<path d='M0 9h9l1 9H0zM10 9h8l-1 9H9zM18 9h9l1 9H17zM28 9h8l-1 9h-7zM36 9h9l1 9H35zM46 9h8l-1 9h-7zM54 9h2v9h-3z' fill='${MOSS}'/>\
<path d='M0 19h7l1 9H0zM8 19h9l-1 9H8zM17 19h8l1 9H16zM26 19h9l-1 9h-8zM35 19h8l1 9H34zM44 19h9l-1 9h-8zM53 19h3v9h-4z' fill='${IVORY}'/>\
<path d='M2 1h5l-1 6H1zM20 1h5l-1 6h-5zM37 1h5l-1 6h-5zM4 10h5l1 6H3zM22 10h5v6h-6zM39 10h5l1 6h-6zM11 20h5l-1 6h-5zM29 20h5l-1 6h-5zM47 20h5l-1 6h-5z' fill='#4f7138' opacity='.92'/>\
<path d='M10 1h5l1 6h-6zM28 1h5l1 6h-6zM46 1h5l1 6h-6zM13 10h4l-1 6h-5zM31 10h4l-1 6h-5zM49 10h4l-1 6h-5zM1 20h5l1 6H1zM19 20h5l1 6h-6zM37 20h5l1 6h-6z' fill='#efe3c8' opacity='.95'/>\
<path d='M0 8h56M0 18h56M8 0l-1 28M17 0v28M26 0v28M35 0v28M44 0v28M53 0v28' stroke='#263716' stroke-width='1.05' stroke-linecap='square' opacity='.72'/>\
</svg>`;
const BORDER_URL = `url("data:image/svg+xml;utf8,${encodeURIComponent(BORDER_SVG)}")`;
const VERTICAL_BORDER_SVG = `<svg xmlns='http://www.w3.org/2000/svg' width='${BORDER_THICKNESS}' height='${BORDER_TILE_WIDTH}' viewBox='0 0 ${BORDER_THICKNESS} ${BORDER_TILE_WIDTH}'>\
<rect width='${BORDER_THICKNESS}' height='${BORDER_TILE_WIDTH}' fill='${GROUT}'/>\
<g transform='translate(0 ${BORDER_TILE_WIDTH}) rotate(-90)'>${BORDER_SVG.replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>\
</svg>`;
const VERTICAL_BORDER_URL = `url("data:image/svg+xml;utf8,${encodeURIComponent(VERTICAL_BORDER_SVG)}")`;

const T = BORDER_THICKNESS;

export function HorizontalBorder({ position }: { position: "top" | "bottom" }) {
  const flip = position === "bottom";
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        [position]: 0,
        height: T,
        backgroundColor: BORDER_BG,
        backgroundImage: BORDER_URL,
        backgroundRepeat: "repeat-x",
        backgroundSize: `${BORDER_TILE_WIDTH}px ${T}px`,
        backgroundPosition: "left center",
        transform: flip ? "scaleY(-1)" : undefined,
        zIndex: 2,
      }}
    />
  );
}

export function VerticalBorder({ side }: { side: "left" | "right" }) {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        top: T,
        bottom: T,
        [side]: 0,
        width: T,
        backgroundColor: BORDER_BG,
        backgroundImage: VERTICAL_BORDER_URL,
        backgroundRepeat: "repeat-y",
        backgroundSize: `${T}px ${BORDER_TILE_WIDTH}px`,
        backgroundPosition: "center top",
        zIndex: 1,
      }}
    />
  );
}

// The hero and footer bars, framed in Delaney's charted Scalloped Tulips
// border. Stitches are drawn at a fixed size and the frame is re-tiled to
// whatever width the bar has, so it always closes cleanly at the corners.
export function OrnamentFrame({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = boxRef.current, inner = contentRef.current;
    if (!el || !inner) return;
    const measure = () => setSize({ w: el.clientWidth, h: inner.scrollHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);
  const border = HAND_BORDERS.find((b) => b.id === "scalloped-tulips")!;
  const depth = border.corner.height;
  const S = size && size.w < 640 ? 4 : 6;
  let grid: number[][] = [];
  let cols = 0, rows = 0;
  if (size) {
    cols = Math.floor(size.w / S);
    const need = Math.ceil(size.h / S) + 2 * (depth + 1);
    grid = tileHandBorder(border, cols, need + (border.runRepeat ?? 14)) as number[][];
    if (grid.length < need) grid = tileHandBorder(border, cols, need + 2 * (border.runRepeat ?? 14)) as number[][];
    rows = grid.length;
  }
  const gh = grid.length, gw = grid[0]?.length ?? 0;
  const ox = Math.floor((cols - gw) / 2), oy = 0;
  const roleColors = [IVORY, BLUSH, BLUSH_DEEP];
  const rects: ReactElement[] = [];
  for (let r = 0; r < gh; r++)
    for (let c = 0; c < gw; c++) {
      const v = grid[r][c];
      if (v) rects.push(<rect key={`${r}-${c}`} x={ox + c} y={oy + r} width={1.02} height={1.02} fill={roleColors[v - 1] ?? IVORY} />);
    }
  return (
    <div ref={boxRef} className="relative overflow-hidden rounded-md" style={{ backgroundColor: MOSS, color: IVORY, height: size ? rows * S : undefined }}>
      {size && (
        <svg aria-hidden className="pointer-events-none absolute top-0" width={cols * S} height={rows * S}
          viewBox={`0 0 ${cols} ${rows}`} shapeRendering="crispEdges"
          style={{ left: (size.w - cols * S) / 2 }}>
          {rects}
        </svg>
      )}
      <div className="relative z-10 flex h-full flex-col justify-center" style={{ padding: (depth + 1) * S }}>
        <div ref={contentRef}>{children}</div>
      </div>
    </div>
  );
}
