// Settings for a border filled with a pattern (Delaney, 2 Jan 2027): the
// pattern, how wide the border is, whether it comes out of the canvas or is
// added round it, and its threads. Everything shown is drawn from the same
// stitches the chart gets.

import { useEffect, useMemo, useRef } from "react";
import type { ThreadColor } from "@/data/threadPalettes";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { BARGELLO_PATTERNS, bargelloAt, findBargello, scaleBargello } from "@/lib/bargello";
import { shapeMask } from "@/lib/canvas-shape-mask";
import type { CanvasShape } from "@/lib/canvasShapes";
import {
  MAX_BORDER_SHARE, PATTERNS, EDGE_SLOT, borderBand, borderSlots, borderThreads, fillAreaSlots, patternInfo,
  type BorderFill, type PatternId, type PatternSize, type StripeWay,
} from "@/lib/fill-patterns";
import { nearestThread } from "@/lib/glyph-layers";
import { ColorPicker } from "./parts";

const choice = (on: boolean) =>
  `rounded-md border px-3 py-2 text-left text-sm transition-colors ${
    on ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-secondary/60"
  }`;

/** Stitches drawn as squares; slots below 0 are left clear. */
function SlotCanvas({ slots, w, h, colours, edge, className, label }: {
  slots: Int8Array; w: number; h: number; colours: string[]; edge?: string; className?: string; label?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const key = colours.join();
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < slots.length; i++) {
      const v = slots[i];
      if (v < 0) continue;
      ctx.fillStyle = v === EDGE_SLOT ? edge ?? colours[0] : colours[v] ?? colours[0];
      ctx.fillRect(i % w, Math.floor(i / w), 1, 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, w, h, key, edge]);
  return (
    <canvas ref={ref} width={w} height={h} className={className} style={{ imageRendering: "pixelated" }}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
  );
}

/** A small piece of a pattern for its button. */
export function PatternThumb({ pattern, colours, bargelloId, size = 1 }: {
  pattern: PatternId; colours: string[]; bargelloId?: string; size?: PatternSize;
}) {
  const W = 40, H = 20;
  const slots = useMemo(() => {
    if (pattern === "stripes" || pattern === "bargello") {
      const p = scaleBargello(findBargello(bargelloId ?? "flame"), 1);
      return Int8Array.from({ length: W * H }, (_, i) => {
        const x = i % W, y = Math.floor(i / W);
        const v = pattern === "stripes" ? Math.floor(x / 4) : bargelloAt(p, x, y).slot;
        return ((v % colours.length) + colours.length) % colours.length;
      });
    }
    return fillAreaSlots(pattern, size, new Set(Array.from({ length: W * H }, (_, i) => i)), W, H);
  }, [pattern, bargelloId, size, colours.length]);
  return <SlotCanvas slots={slots} w={W} h={H} colours={colours} className="h-10 w-full rounded-sm border border-border/60" />;
}

export function FilledBorderPanel({ fill, onChange, palette, shape, widthIn, heightIn, mesh, len, hasPicture, hasChart }: {
  fill: BorderFill;
  onChange: (fill: BorderFill) => void;
  palette: ThreadColor[];
  shape: CanvasShape;
  /** The canvas as it stands, border included. */
  widthIn: number;
  heightIn: number;
  mesh: number;
  /** A length in the unit the stitcher works in. */
  len: (inches: number, dp?: number) => string;
  hasPicture: boolean;
  hasChart: boolean;
}) {
  const info = patternInfo(fill.pattern);
  const { hexes, edge } = borderThreads(fill);
  const thread = (hex: string) => (palette.length ? nearestThread(hex, palette).hex : hex);
  const sized = widthIn > 0 && heightIn > 0;
  const gw = Math.max(1, Math.round(widthIn * mesh)), gh = Math.max(1, Math.round(heightIn * mesh));
  const band = borderBand(fill.widthIn, mesh, gw, gh);
  const canGrow = sized && (shape === "rectangle" || shape === "circle" || shape === "oval");

  // The widest the border can be and still leave room for the design.
  const STEP = 0.25;
  const small = Math.min(widthIn, heightIn);
  const own = fill.outside ? small - 2 * fill.widthIn : small;
  const most = sized ? (fill.outside ? (own * MAX_BORDER_SHARE) / (1 - 2 * MAX_BORDER_SHARE) : own * MAX_BORDER_SHARE) : 2;
  const max = Math.max(STEP * 2, Math.min(4, Math.floor(most / STEP) * STEP));
  const min = Math.min(0.5, max - STEP);
  const width = Math.min(max, Math.max(min, fill.widthIn));
  // A smaller canvas can leave the width out of range: bring it back.
  useEffect(() => {
    if (sized && Math.abs(width - fill.widthIn) > 1e-6) onChange({ ...fill, widthIn: width });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, sized]);

  const mask = useMemo(
    () => (shape === "rectangle" || !sized ? null : shapeMask(shape, gw, gh, widthIn, heightIn)),
    [shape, sized, gw, gh, widthIn, heightIn],
  );
  const look = JSON.stringify([fill.pattern, fill.size, fill.stripes, fill.bargelloId, fill.edge]);
  const slots = useMemo(
    () => (sized ? borderSlots(fill, hexes.length, band, gw, gh, mask) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sized, look, hexes.length, band, gw, gh, mask],
  );
  const setThreads = (next: (string | null)[]) =>
    onChange({ ...fill, threads: { ...fill.threads, [fill.pattern]: next } });
  const size = (w: number, h: number) => `${len(w)} × ${len(h)}`;
  const inner = `${size(Math.max(0, widthIn - 2 * fill.widthIn), Math.max(0, heightIn - 2 * fill.widthIn))}`;

  const ways: [StripeWay, string][] = [
    ...(mask ? [] : ([["across", "Across the border"]] as [StripeWay, string][])),
    ["around", "Round the canvas"],
    ["diagonal", "Diagonal"],
  ];
  const way = fill.stripes === "across" && mask ? "diagonal" : fill.stripes ?? "across";

  return (
    <div className="space-y-5 rounded-md border border-border bg-secondary/30 p-4" data-testid="filled-border">
      <div className="space-y-2">
        <Label className="font-serif text-base">Pattern</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Border pattern">
          {PATTERNS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={fill.pattern === p.id}
              onClick={() => onChange({ ...fill, pattern: p.id, edgeHex: null })}
              className={`space-y-1.5 rounded-md border p-2 text-center font-serif text-sm ${
                fill.pattern === p.id ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-secondary/60"
              }`}>
              <PatternThumb pattern={p.id} bargelloId={fill.bargelloId}
                colours={borderThreads({ ...fill, pattern: p.id }).hexes.map(thread)} />
              <span className="block">{p.name}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{info.about}</p>
      </div>

      {fill.pattern === "bargello" && (
        <div className="space-y-2">
          <Label className="font-serif text-sm">Bargello pattern</Label>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Bargello pattern">
            {BARGELLO_PATTERNS.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={(fill.bargelloId ?? "flame") === p.id}
                onClick={() => onChange({ ...fill, bargelloId: p.id })}
                className={`space-y-1 rounded-md border p-1.5 text-center text-[11px] ${
                  (fill.bargelloId ?? "flame") === p.id ? "border-primary bg-primary/10" : "border-border bg-background"
                }`}>
                <PatternThumb pattern="bargello" bargelloId={p.id} colours={hexes.map(thread)} />
                <span className="block">{p.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {fill.pattern === "stripes" && (
        <div className="space-y-2">
          <Label className="font-serif text-sm">Stripes run</Label>
          <div className="flex flex-wrap gap-2">
            {ways.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={way === id} onClick={() => onChange({ ...fill, stripes: id })} className={choice(way === id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label className="font-serif text-sm">Pattern size</Label>
        <div className="flex gap-2">
          {([[1, "Small"], [2, "Medium"], [3, "Large"]] as [PatternSize, string][]).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={fill.size === v} onClick={() => onChange({ ...fill, size: v })}
              className={`flex-1 ${choice(fill.size === v).replace("text-left", "text-center")}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <Label className="font-serif text-base">Border width</Label>
          <span className="text-sm tabular-nums">
            {len(width, 2)} <span className="text-muted-foreground">({band} stitches)</span>
          </span>
        </div>
        <Slider min={min} max={max} step={STEP} value={[width]} aria-label="Border width"
          onValueChange={([v]) => onChange({ ...fill, widthIn: v })} className="py-2" />
        {canGrow && (
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Where the border goes">
            {([
              [false, "Inside my canvas size", "The design is made smaller to fit inside the border."],
              [true, "Added round the outside", "The design keeps its size and the canvas gets bigger."],
            ] as [boolean, string, string][]).map(([v, title, note]) => (
              <button key={title} type="button" role="radio" aria-checked={!!fill.outside === v}
                onClick={() => { if (!!fill.outside !== v) onChange({ ...fill, outside: v, widthIn: width }); }}
                className={choice(!!fill.outside === v)}>
                <span className="block font-serif">{title}</span>
                <span className="block text-[11px] text-muted-foreground">{note}</span>
              </button>
            ))}
          </div>
        )}
        {sized && (
          <p className="text-xs text-muted-foreground" data-testid="border-sizes">
            Canvas {size(widthIn, heightIn)}{shape === "rectangle" ? `, with ${inner} inside the border` : ""}.
          </p>
        )}
      </div>

      <div className="space-y-3">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Border threads</p>
        {hexes.map((hex, i) => (
          <ColorPicker key={`${fill.pattern}-${i}`} compact palette={palette}
            label={info.free ? `${info.id === "stripes" ? "Stripe" : "Thread"} ${i + 1}` : info.slots[i].label}
            selectedHex={thread(hex)}
            onSelect={(v) => setThreads(hexes.map((h, j) => (j === i ? v : h)))} />
        ))}
        {info.free && (
          <div className="flex gap-2">
            {hexes.length < info.free.max && (
              <Button type="button" variant="outline" size="sm"
                onClick={() => setThreads([...hexes, info.slots[hexes.length % info.slots.length].hex])}>Add a thread</Button>
            )}
            {hexes.length > info.free.min && (
              <Button type="button" variant="outline" size="sm" onClick={() => setThreads(hexes.slice(0, -1))}>Remove one</Button>
            )}
          </div>
        )}
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={fill.edge} onCheckedChange={(c) => onChange({ ...fill, edge: !!c })} />
          Plain line along the inside edge
        </label>
        {fill.edge && (
          <ColorPicker compact palette={palette} label="Edge line" selectedHex={thread(edge)}
            onSelect={(v) => onChange({ ...fill, edgeHex: v })} />
        )}
      </div>

      {slots && (
        <div className="rounded-md border border-border bg-[#FAF6EA] p-4 text-center">
          <SlotCanvas slots={slots} w={gw} h={gh} colours={hexes.map(thread)} edge={thread(edge)}
            className="mx-auto h-auto w-full max-w-[300px]" label={`${info.name} border, as it will be stitched`} />
        </div>
      )}

      {hasChart && hasPicture && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          The chart you have was made before this border, so the border may cover part of the picture. Make the chart
          again and the picture is fitted inside it.
        </p>
      )}
    </div>
  );
}
