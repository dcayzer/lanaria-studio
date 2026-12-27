// Small presentational pieces of the chart editor: the symbol swatch, stitch
// diagrams and size sliders (moved out of StitchChart.tsx unchanged).

import type { ChartPaletteEntry } from "@/lib/chart-data";
import { STITCH_BY_ID } from "@/lib/stitch-types";
import { isBackground } from "@/lib/background";
import type { Floating } from "./geometry";

/** A colour swatch carrying its chart symbol, as on the chart and in the key. */
export function SymbolSwatch({
  entry,
  symbol,
  size = 20,
}: {
  entry: ChartPaletteEntry;
  symbol?: string;
  size?: number;
}) {
  const v = entry.hex.replace("#", "");
  const lum =
    (0.299 * parseInt(v.slice(0, 2), 16) +
      0.587 * parseInt(v.slice(2, 4), 16) +
      0.114 * parseInt(v.slice(4, 6), 16)) /
    255;
  const bg = isBackground(entry);
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-sm border font-mono ${bg ? "border-foreground font-extrabold" : "border-border font-semibold"}`}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.6,
        background: entry.hex,
        color: lum > 0.55 ? "#1a1a1a" : "#ffffff",
      }}
    >
      {symbol ?? ""}
    </span>
  );
}

/** A small drawing of a decorative stitch: two tiles each way on canvas holes. */
export function StitchDiagram({ id, size = 44 }: { id: string; size?: number }) {
  const st = STITCH_BY_ID.get(id);
  // A square window of 4 to 8 stitches, filled with as many repeats as it
  // takes: a long, narrow repeat (Corduroy) fills the square instead of a
  // strip along the top, and a large one (Milanese, twenty stitches across)
  // is shown as a readable corner rather than a solid block.
  const n = st ? Math.min(8, Math.max(4, 2 * Math.max(st.tileW, st.tileH))) : 3;
  const cols = n,
    rows = n;
  const u = size / (n + 0.6),
    o = u * 0.3;
  const segs: [number, number, number, number][] = [];
  if (st) {
    for (let ty = 0; ty < Math.ceil(rows / st.tileH) + 1; ty++)
      for (let tx = 0; tx < Math.ceil(cols / st.tileW) + 1; tx++)
        for (const [a, b, c, d] of st.segments) {
          const seg: [number, number, number, number] = [
            a + tx * st.tileW,
            b + ty * st.tileH,
            c + tx * st.tileW,
            d + ty * st.tileH,
          ];
          if (Math.min(seg[0], seg[2]) >= 0 && Math.min(seg[1], seg[3]) >= 0 && Math.max(seg[0], seg[2]) <= cols && Math.max(seg[1], seg[3]) <= rows) segs.push(seg);
        }
  } else {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) segs.push([x, y + 1, x + 1, y]);
  }
  const holes: [number, number][] = [];
  for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) holes.push([x, y]);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {holes.map(([x, y]) => (
        <circle key={`${x},${y}`} cx={o + x * u} cy={o + y * u} r={0.9} fill="#a1a1aa" />
      ))}
      {segs.map(([a, b, c, d], i) => {
        const len = Math.hypot(c - a, d - b) || 1;
        const ix = ((c - a) / len) * 0.18,
          iy = ((d - b) / len) * 0.18;
        return (
          <line
            key={i}
            x1={o + (a + ix) * u}
            y1={o + (b + iy) * u}
            x2={o + (c - ix) * u}
            y2={o + (d - iy) * u}
            stroke="currentColor"
            strokeWidth={Math.max(1.4, u * 0.24)}
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

/** One labelled slider with - and + buttons for single-step nudges. */
export function SizeSlider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const nudge =
    "h-8 w-8 shrink-0 rounded border border-border bg-background text-sm disabled:opacity-40";
  return (
    <div className="flex w-full items-center gap-2">
      <span className="w-12 shrink-0 text-xs">{label}</span>
      <button
        type="button"
        aria-label={`Smaller ${label.toLowerCase()}`}
        className={nudge}
        disabled={value <= min}
        onClick={() => onChange(clamp(value - step))}
      >
        −
      </button>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
        className="min-w-0 flex-1 accent-primary"
      />
      <button
        type="button"
        aria-label={`Larger ${label.toLowerCase()}`}
        className={nudge}
        disabled={value >= max}
        onClick={() => onChange(clamp(value + step))}
      >
        +
      </button>
      <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {display}
      </span>
    </div>
  );
}

/**
 * Resize a moved or pasted piece. With the aspect ratio locked, one Size
 * slider scales it against its original size (in 5% steps, each step at
 * least one stitch apart via the +/- buttons); unlocked, Width and Height
 * are set in stitches.
 */
export function FloatingSizeSliders({
  floating,
  maxW,
  maxH,
  onSize,
}: {
  floating: Floating;
  maxW: number;
  maxH: number;
  onSize: (w: number, h: number) => void;
}) {
  const { w, h, srcW, srcH } = floating;
  if (floating.lockAspect !== false) {
    const maxPct = Math.max(100, Math.floor(Math.min(4, maxW / srcW, maxH / srcH) * 100));
    const minPct = Math.min(100, Math.max(10, Math.ceil(100 / Math.min(srcW, srcH))));
    const pct = Math.round((w / srcW) * 100);
    return (
      <SizeSlider
        label="Size"
        value={pct}
        min={minPct}
        max={maxPct}
        step={5}
        display={`${pct}% · ${w}×${h}`}
        onChange={(p) => onSize((srcW * p) / 100, (srcH * p) / 100)}
      />
    );
  }
  return (
    <>
      <SizeSlider
        label="Width"
        value={w}
        min={1}
        max={Math.min(maxW, Math.max(srcW * 4, w))}
        step={1}
        display={`${w} st`}
        onChange={(v) => onSize(v, h)}
      />
      <SizeSlider
        label="Height"
        value={h}
        min={1}
        max={Math.min(maxH, Math.max(srcH * 4, h))}
        step={1}
        display={`${h} st`}
        onChange={(v) => onSize(w, v)}
      />
    </>
  );
}
