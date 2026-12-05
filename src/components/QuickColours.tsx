// Quick colour choice for the chart editor.
//
// Every tool that needs a colour (paint, shapes, fill, swap) shows the same
// short list: the chart's own colours as swatches carrying their chart
// symbol -- so they match what is on the chart and in the key -- then the
// threads used most recently, then "More colours" for the full card. The
// thread name and code are in each swatch's label for when they are wanted.

import { SwatchPicker } from "@/components/SwatchPicker";
import type { ThreadColor } from "@/data/threadPalettes";

export interface ColourChip {
  colour: ThreadColor;
  symbol?: string;
  /** Stitches of it on the chart. */
  count?: number;
  /** The background (B), shown bold and boxed like on the chart. */
  background?: boolean;
}

function inkFor(hex: string): string {
  const v = hex.replace("#", "");
  const r = parseInt(v.slice(0, 2), 16),
    g = parseInt(v.slice(2, 4), 16),
    b = parseInt(v.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55 ? "#1a1a1a" : "#ffffff";
}

export function QuickColours({
  chips,
  recent,
  value,
  onChange,
  palette,
  moreLabel = "More colours",
}: {
  chips: ColourChip[];
  recent: ThreadColor[];
  value: ThreadColor | null;
  onChange: (c: ThreadColor) => void;
  palette: ThreadColor[];
  moreLabel?: string;
}) {
  const onChart = new Set(chips.map((c) => c.colour.code));
  const extra = recent.filter((c) => !onChart.has(c.code)).slice(0, 6);
  const chip = (c: ColourChip) => {
    const sel = value?.code === c.colour.code;
    const label = c.background
      ? `Background${c.colour.code.includes(":") || c.colour.code !== "BG" ? `, ${c.colour.name}` : ""}`
      : `${c.colour.name} (${c.colour.code})`;
    return (
      <button
        key={c.colour.code}
        type="button"
        onClick={() => onChange(c.colour)}
        title={c.count !== undefined ? `${label} · ${c.count} st` : label}
        aria-label={label}
        aria-pressed={sel}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded border font-mono text-sm ${
          sel
            ? "border-primary ring-2 ring-primary ring-offset-1"
            : c.background
              ? "border-foreground"
              : "border-border"
        } ${c.background ? "font-extrabold" : "font-semibold"}`}
        style={{ backgroundColor: c.colour.hex, color: inkFor(c.colour.hex) }}
      >
        {c.symbol ?? ""}
      </button>
    );
  };
  return (
    <div className="flex w-full flex-col gap-1.5">
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colours on this chart">
          {chips.map(chip)}
        </div>
      )}
      {extra.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Recently used"
        >
          <span className="text-[11px] text-muted-foreground">Recent:</span>
          {extra.map((c) => chip({ colour: c }))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <SwatchPicker
          palette={palette}
          value={value && !onChart.has(value.code) ? value : null}
          onChange={onChange}
          triggerLabel={moreLabel}
        />
        {value && (
          <span className="truncate text-xs text-muted-foreground">
            {value.code === "BG" || value.code.startsWith("BG:")
              ? value.name
              : `${value.name} · ${value.code}`}
          </span>
        )}
      </div>
    </div>
  );
}
