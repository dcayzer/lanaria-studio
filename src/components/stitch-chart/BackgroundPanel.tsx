// The Background tool's panel: the background is highlighted on the chart,
// pick a style, Apply (Delaney, 2 Jan 2027: "It should highlight and then let
// you pick the style of background you want and then you click and then apply
// and then it changes"). One line of words at a time; anything most people
// never need sits behind "Change what's highlighted".

import { useEffect, useRef } from "react";
import { PatternThumb } from "@/components/design-page/FilledBorderPanel";
import { SwatchPicker } from "@/components/SwatchPicker";
import type { ThreadColor } from "@/data/threadPalettes";
import { BARGELLO_PATTERNS } from "@/lib/bargello";
import { PATTERNS, patternInfo, type PatternId, type PatternSize } from "@/lib/fill-patterns";

export type BackgroundStyle = "solid" | PatternId;
export interface BackgroundLook {
  style: BackgroundStyle;
  size: PatternSize;
  /** Threads chosen for each style; the style's own until changed. */
  threads: Partial<Record<BackgroundStyle, ThreadColor[]>>;
  bargelloId: string;
  /** Stripes: up and down, or across. */
  upright: boolean;
}

const pill = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;

export function BackgroundPanel({
  look, threadsFor, onLook, highlighted, applied, onApply, gapCount, gapsOn, onGaps, palette, Tap, wide,
  adjusting, onAdjusting, byStitch, onByStitch, spotCount, spotsOn, onSpots, insideBorder, onInsideBorder, onStartAgain,
}: {
  /** Null until a style is picked. */
  look: BackgroundLook | null;
  threadsFor: (style: BackgroundStyle) => ThreadColor[];
  onLook: (change: Partial<BackgroundLook> & { style?: BackgroundStyle }) => void;
  highlighted: number;
  /** The chart already shows exactly this. */
  applied: boolean;
  onApply: () => void;
  gapCount: number;
  gapsOn: boolean;
  onGaps: () => void;
  palette: ThreadColor[];
  Tap: string;
  /** Beside the chart (a computer) rather than below it. */
  wide: boolean;
  /** "Change what's highlighted" is open. */
  adjusting: boolean;
  onAdjusting: (on: boolean) => void;
  byStitch: boolean;
  onByStitch: (on: boolean) => void;
  spotCount: number;
  spotsOn: boolean;
  onSpots: () => void;
  /** Null when the chart has no border. */
  insideBorder: boolean | null;
  onInsideBorder: (on: boolean) => void;
  onStartAgain: () => void;
}) {
  const style = look?.style ?? null;
  // The style the chart already has is brought into view.
  const stylesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = stylesRef.current, on = row?.querySelector<HTMLElement>("[aria-checked=true]");
    if (row && on && on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = on.offsetLeft - row.clientWidth / 2;
  }, [style]);
  const info = style && style !== "solid" ? patternInfo(style) : null;
  const threads = style ? threadsFor(style) : [];
  const setThread = (i: number, c: ThreadColor) =>
    style && look && onLook({ threads: { ...look.threads, [style]: threads.map((t, j) => (j === i ? c : t)) } });
  const setCount = (next: ThreadColor[]) => style && look && onLook({ threads: { ...look.threads, [style]: next } });

  const line = !highlighted
    ? `${Tap} the background on your chart to highlight it.`
    : !style
      ? "Your background is highlighted. Pick a style."
      : applied
        ? "Done. Pick another style or colour to change it."
        : "This is how it will look. Press Apply to keep it.";

  return (
    <div className="space-y-3" data-testid="background-panel">
      <p className="text-sm" role="status">{line}</p>

      {adjusting && (
        <div className="space-y-2.5 rounded-md border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            {byStitch
              ? "Drag over stitches to add them, or take them away."
              : `${Tap} any area on the chart to add it or take it away. For a fiddly spot, draw a circle round it.`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={!byStitch} onClick={() => onByStitch(false)} className={pill(!byStitch)}>Whole areas</button>
            <button type="button" aria-pressed={byStitch} onClick={() => onByStitch(true)} className={pill(byStitch)}>Stitch by stitch</button>
            <button type="button" onClick={onStartAgain} className={pill(false)}>Start again</button>
          </div>
          {spotCount > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={spotsOn} onChange={onSpots} className="h-4 w-4 accent-primary" />
              Include tiny spots of 1 to 3 stitches
            </label>
          )}
          {insideBorder !== null && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={insideBorder} onChange={(e) => onInsideBorder(e.target.checked)} className="h-4 w-4 accent-primary" />
              Only inside the border
            </label>
          )}
        </div>
      )}

      <div ref={stylesRef} className={wide ? "grid grid-cols-3 gap-2" : "-mx-1 flex gap-2 overflow-x-auto p-1"} role="radiogroup" aria-label="Background style">
        {(["solid", ...PATTERNS.map((p) => p.id)] as BackgroundStyle[]).map((id) => {
          const on = style === id;
          const cols = threadsFor(id).map((c) => c.hex);
          return (
            <button key={id} type="button" role="radio" aria-checked={on} onClick={() => onLook({ style: id })}
              className={`${wide ? "" : "w-[84px] shrink-0"} rounded-md border p-1.5 text-center text-[11px] leading-tight ${
                on ? "border-primary bg-primary/10 ring-2 ring-primary" : "border-border bg-card"
              }`}>
              {id === "solid"
                ? <span className="block h-10 w-full rounded-sm border border-border/60" style={{ backgroundColor: cols[0] }} />
                : <PatternThumb pattern={id} bargelloId={look?.bargelloId} colours={cols} />}
              <span className="mt-1 block">{id === "solid" ? "Plain" : patternInfo(id).name}</span>
            </button>
          );
        })}
      </div>

      {style === "bargello" && look && (
        <div className="-mx-1 flex gap-2 overflow-x-auto p-1" role="radiogroup" aria-label="Bargello pattern">
          {BARGELLO_PATTERNS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={look.bargelloId === p.id}
              onClick={() => onLook({ bargelloId: p.id })}
              className={`w-[84px] shrink-0 rounded-md border p-1 text-center text-[10px] leading-tight ${
                look.bargelloId === p.id ? "border-primary bg-primary/10" : "border-border bg-card"
              }`}>
              <PatternThumb pattern="bargello" bargelloId={p.id} colours={threads.map((c) => c.hex)} />
              <span className="mt-1 block">{p.name}</span>
            </button>
          ))}
        </div>
      )}

      {style && look && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Colours">
            <span className="text-xs text-muted-foreground">{threads.length > 1 ? "Colours" : "Colour"}</span>
            {threads.map((c, i) => (
              <span key={`${style}-${i}`} title={info && !info.free ? info.slots[i]?.label : undefined}>
                <SwatchPicker value={c} onChange={(t) => setThread(i, t)} palette={palette} compact />
              </span>
            ))}
            {info?.free && threads.length < info.free.max && (
              <button type="button" aria-label="Add a colour" className={pill(false)}
                onClick={() => setCount([...threads, threads[threads.length - 2] ?? threads[0]])}>+</button>
            )}
            {info?.free && threads.length > info.free.min && (
              <button type="button" aria-label="Remove a colour" className={pill(false)} onClick={() => setCount(threads.slice(0, -1))}>−</button>
            )}
          </div>
          {style !== "solid" && (
            <div className="flex items-center gap-1.5" role="group" aria-label="Pattern size">
              <span className="text-xs text-muted-foreground">Size</span>
              {([[1, "Small"], [2, "Medium"], [3, "Large"]] as [PatternSize, string][]).map(([v, label]) => (
                <button key={v} type="button" aria-pressed={look.size === v} onClick={() => onLook({ size: v })} className={pill(look.size === v)}>{label}</button>
              ))}
            </div>
          )}
          {style === "stripes" && (
            <div className="flex items-center gap-1.5" role="group" aria-label="Stripe direction">
              <button type="button" aria-pressed={look.upright} onClick={() => onLook({ upright: true })} className={pill(look.upright)}>Up and down</button>
              <button type="button" aria-pressed={!look.upright} onClick={() => onLook({ upright: false })} className={pill(!look.upright)}>Across</button>
            </div>
          )}
        </div>
      )}

      {gapCount > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={gapsOn} onChange={onGaps} className="h-4 w-4 accent-primary" />
          <span>
            {gapCount === 1 ? "Fill this white area too" : `Fill all ${gapCount} white areas too`}
            {gapCount > 1 && <span className="text-muted-foreground"> (or {Tap.toLowerCase()} the ones you want)</span>}
          </span>
          {!gapsOn && <span aria-hidden="true" className="inline-block h-3 w-3 rounded-sm" style={{ background: `repeating-linear-gradient(135deg, ${GAP_COLOURS[0]} 0 2px, ${GAP_COLOURS[1]} 2px 4px)` }} />}
        </label>
      )}

      <div className={`${wide ? "-mx-2 -mb-2 px-2" : "sticky -bottom-3 -mx-3 -mb-3 px-3"} flex items-center justify-between gap-3 border-t border-border bg-background py-2.5`}>
        <button type="button" onClick={() => onAdjusting(!adjusting)} aria-expanded={adjusting} className="text-left text-xs underline underline-offset-2">
          {adjusting ? "Hide" : "Change what's highlighted"}
        </button>
        <button type="button" onClick={onApply} disabled={!style || !highlighted || applied}
          className="min-w-[130px] rounded-md bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
          {applied && style ? "Applied ✓" : "Apply"}
        </button>
      </div>
    </div>
  );
}

/** Gaps offered but not chosen, on the chart and beside their tick box. */
export const GAP_COLOURS = ["#00A39A", "#D9F5F2"] as const;
