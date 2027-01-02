import { alignBox, type Box as AlignBox, type Guide as AlignGuide } from "@/lib/align-guides";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePointerKind } from "@/lib/input-device";
import { NumberInput } from "@/components/NumberInput";
import { bargelloAt, bargelloRepeat, type BargelloPattern } from "@/lib/bargello";
import type { ThreadColor } from "@/data/threadPalettes";
import { drawShapeOutline } from "@/lib/canvasShapeOutline";
import type { CanvasShape } from "@/lib/canvasShapes";
import { NOT_STITCHABLE } from "@/lib/canvas-shape-mask";
import {
  setStitched,
  progressStats,
  perColorProgress,
  type ProgressGrid,
} from "@/lib/progress-tracking";
import { regionAt } from "@/lib/flood-fill";
import { visibleAreaAt } from "@/lib/visible-area";
import {
  resolveSymbols,
  cellRender,
  type RenderMode,
  type PaletteColourLike,
} from "@/lib/symbol-mode";
import {
  findConfetti,
  planConfettiCleanup,
  planSingleRegionCleanup,
  dominantSurroundingColour,
} from "@/lib/confetti-cleanup";
import { rulerTicks, geographicCenter, centerLines } from "@/lib/chart-guides";
import { SHAPE_SYMBOLS, SHAPE_SYMBOL_CHARS, drawShapeSymbol, isShapeSymbol, shapeSymbolSvg } from "@/lib/shape-symbols";

/** A chart symbol in the page: shapes as a small drawing, letters as text. */
function SymbolGlyph({ s, className }: { s: string; className?: string }) {
  const svg = shapeSymbolSvg(s);
  if (!svg) return <>{s}</>;
  return (
    <svg viewBox="0 0 100 100" className={className ?? "h-[0.9em] w-[0.9em]"} aria-label={SHAPE_SYMBOLS[s]?.name}>
      {svg.fills.map((d, i) => <path key={`f${i}`} d={d} fill="currentColor" />)}
      {svg.strokes.map((d, i) => <path key={`s${i}`} d={d} fill="none" stroke="currentColor" strokeWidth={9} strokeLinejoin="round" />)}
    </svg>
  );
}
import { brushCells, brushStroke, type BrushShape } from "@/lib/brush";
import {
  lineCells,
  rectCells,
  ellipseCells,
  triangleCells,
  type Point as ShapePoint,
} from "@/lib/shape-tools";
import { cellAtPoint, type Layer as LayerModelLayer } from "@/lib/layer-model";
import {
  Brush,
  Shapes as ShapesIcon,
  PaintBucket,
  Grid3x3,
  SquareDashed,
  Lasso as LassoIcon,
  Stamp,
  Sparkles,
  SquareCheckBig,
  Eye,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Waves,
  PenLine,
  Merge,
  Palette as PaletteIcon,
  X as XIcon,
  ChevronUp,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import {
  DECORATIVE_STITCHES,
  STITCH_BY_ID,
  applyStitch,
  decodeStitchLayer,
  visibleStitchLines,
  type StitchLayer,
  isBargelloStitch,
} from "@/lib/stitch-types";
import { tidyArea, type TidyStrength } from "@/lib/tidy-area";
import { clearLasso, transformLasso, type LassoTransform } from "@/lib/lasso-transform";
import { findNearPairs, describeDifference, SIMILARITY, type Similarity } from "@/lib/near-colours";
import { QuickColours, type ColourChip } from "@/components/QuickColours";
import {
  BARGELLO_PATTERNS,
  applyBackgroundFill,
  backgroundFillFromChart,
  buildBlankChart,
  expandRLE,
  normalizeMap,
  rebuildChart,
  replaceColor,
  symbolFor,
  threadToEntry,
  usageFor,
  type ChartData,
  type ChartLine,
  type ChartPaletteEntry,
  type ChartSection,
  type FillSpec,
  type PlacedMotifView,
} from "@/lib/chart-data";
import { MOTIF_SIZE_LABEL, type MotifSizeName } from "@/lib/motif-sizes";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  normRect,
  pointInPolygon,
  pointerDistance,
  rasterizeLassoSelection,
  type Clipboard,
  type FloatHandle,
  type Floating,
  type LassoPoint,
  type SelRect,
} from "@/components/stitch-chart/geometry";
import {
  FloatingSizeSliders,
  SizeSlider,
  StitchDiagram,
  SymbolSwatch,
} from "@/components/stitch-chart/controls";

// The chart data types and builders live in chart-data.ts; re-exported here so
// existing imports from this file keep working.
export type { ChartData, ChartPaletteEntry, ChartSection, FillSpec, PlacedMotifView };
export { BARGELLO_PATTERNS, buildBlankChart, rebuildChart };
import {
  backgroundEntry,
  unchosenBackgroundEntry,
  isBackground,
  symbolForEntry,
  backgroundLabel,
  threadCodeOf,
  BACKGROUND_SYMBOL,
  suggestBackgroundCells,
} from "@/lib/background";
import { NEW_PATTERNS, patternInfo, type PatternId, type PatternSize } from "@/lib/fill-patterns";
import { nearestThread } from "@/lib/glyph-layers";
import { circledArea, findGaps, snapToGap } from "@/lib/background-gaps";
import { PATTERN_LAYOUTS } from "@/lib/repeat-pattern";
import type { TileLayout } from "@/lib/tile-fill";

const TILE_LAYOUTS: { id: TileLayout; label: string }[] = [{ id: "grid", label: "Side by side" }, ...PATTERN_LAYOUTS];

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────
const BASE_CELL = 18;
/** Smallest stitch, in screen pixels, at which symbols are drawn. */
const SYMBOL_MIN_CELL = 8;
/** What the stitcher is told about where their marked progress is kept. */
const SAVE_STATE_TEXT = {
  saved: "Progress saved",
  saving: "Saving progress…",
  pending: "Progress kept on this device, saving shortly",
  offline: "Offline: progress kept on this device until you reconnect",
  unsaved: "Save the design to keep progress across devices",
} as const;
/** Stitching mode: room for row numbers (left) and column numbers (top). */
const RULER_LEFT = 26;
const RULER_TOP = 16;

/** Rail/panel ids: every editing Mode plus the display-only "view" panel. */
type PanelId = Exclude<Mode, "none"> | "view" | "key";

/** Rail: each button is a tool, or a family of related tools that share one
 *  button and switch with tabs at the top of the panel. Purely presentational;
 *  every tool is unchanged. A family reopens on the tool last used in it. */
type RailTool = {
  id: PanelId;
  label: string;
  Icon: LucideIcon;
  /** The tools in this family, with their tab labels (first is the default). */
  members?: { id: Mode; label: string }[];
};
const TOOL_GROUPS: { caption: string; tools: RailTool[] }[] = [
  {
    caption: "Design",
    tools: [
      {
        id: "paint", label: "Paint", Icon: Brush,
        members: [
          { id: "paint", label: "Brush & fill" },
          { id: "shapes", label: "Shapes" },
          { id: "background", label: "Background" },
          { id: "tileFill", label: "Tile fill" },
        ],
      },
      {
        id: "stitches", label: "Stitches", Icon: Waves,
        members: [
          { id: "stitches", label: "Decorative" },
          { id: "lines", label: "Outlines" },
        ],
      },
      {
        id: "select", label: "Select", Icon: SquareDashed,
        members: [
          { id: "select", label: "Rectangle" },
          { id: "lasso", label: "Lasso" },
        ],
      },
      { id: "motifs", label: "Motifs", Icon: Stamp },
      { id: "key", label: "Colour Key", Icon: PaletteIcon },
    ],
  },
  {
    caption: "Review",
    tools: [
      { id: "cleanup", label: "Cleanup", Icon: Sparkles },
      { id: "progress", label: "Progress", Icon: SquareCheckBig },
    ],
  },
  { caption: "View", tools: [{ id: "view", label: "View", Icon: Eye }] },
];
/** The rail button a tool belongs to. */
const railOwner = (id: PanelId): RailTool | undefined =>
  TOOL_GROUPS.flatMap((g) => g.tools).find((t) => t.id === id || t.members?.some((m) => m.id === id));

type Mode =
  | "none"
  | "background"
  | "paint"
  | "select"
  | "progress"
  | "tileFill"
  | "lasso"
  | "cleanup"
  | "shapes"
  | "motifs"
  | "stitches"
  | "lines";

export function StitchChart({
  chart,
  palette,
  onChange,
  onModeChange,
  canvasShape,
  canvasWidthInches,
  canvasHeightInches,
  progress,
  onProgressChange,
  tileFillMotifName,
  onTileFillPickMotif,
  onTileFillApply,
  onTileFillRescale,
  onTileFillUndo,
  undoableChartRef,
  onMakeBackground,
  onSaveAsMotif,
  placedMotifs,
  motifSentinel,
  onMotifMove,
  onMotifRemove,
  onMotifReorder,
  onMotifFlatten,
  onMotifRotate,
  onMotifFlip,
  onMotifsFlatten,
  renderLetteringSettings,
  onMotifResize,
  onMotifSize,
  onMotifToggleBackground,
  onAddMotifFromLibrary,
  onAddText,
  traceSourceUrl,
  progressOnly,
  progressSaveState,
  insideBorder,
}: {
  /** 1 for each stitch inside the border (not part of it, not in the band
   *  it runs along), for the Background tool's "Inside the border only". */
  insideBorder?: Uint8Array | null;
  chart: ChartData;
  palette?: ThreadColor[];
  onChange?: (chart: ChartData) => void;
  /** Which tool is in use, so the parent knows how a chart edit was made. */
  onModeChange?: (mode: string) => void;
  /** Non-rectangular canvas outline/mask support. Omit, or pass "rectangle",
   *  for no outline -- both are safe no-ops (drawShapeOutline itself no-ops
   *  for rectangle, since shapeOutline() returns null for it). */
  canvasShape?: CanvasShape;
  canvasWidthInches?: number;
  canvasHeightInches?: number;
  /** Stitch-completion tracking (progress-tracking.ts). Controlled, like
   *  chart/onChange -- omit both to hide the Progress tool entirely. */
  progress?: ProgressGrid;
  onProgressChange?: (grid: ProgressGrid) => void;
  /** Progress-only presentation: the Progress tool is the ONLY rail entry and
   *  is selected on mount. Used by the Account page's Progress section, which
   *  marks stitches on a chosen SAVED design rather than the live chart.
   *  Progress is deliberately NOT a chart-toolbar tool any more. */
  progressOnly?: boolean;
  /** Where marked progress stands: on the server, being saved, or held on
   *  this device until the connection returns. "unsaved" = no saved design. */
  progressSaveState?: "saved" | "saving" | "pending" | "offline" | "unsaved";
  /** Tile Fill mode -- name of the motif currently chosen to fill with, or
   *  null/undefined if none chosen yet. Purely for display; StitchChart
   *  doesn't know what a motif IS, only whether one has been picked. */
  tileFillMotifName?: string | null;
  /** Called when the user wants to choose/change the fill motif. The parent
   *  owns motif-selection UI (the Motif Library dialog). */
  onTileFillPickMotif?: () => void;
  /** Called with the flood-selected region (flat y*width+x indices) when the
   *  user hits Apply. The parent performs the actual fill (it has the motif
   *  cell data StitchChart doesn't) and feeds the result back via the normal
   *  chart/onChange flow -- same as every other commit path. */
  onTileFillApply?: (region: number[], scale: number, layout: TileLayout) => void;
  /** Re-applies the fill just made at a new scale (no-op if the chart has changed since). */
  onTileFillRescale?: (scale: number, layout: TileLayout) => void;
  onTileFillUndo?: () => void;
  /** When the parent changes the chart as an edit (tile fill), it sets this to
   *  the chart before, so the change joins Undo instead of resetting history. */
  undoableChartRef?: React.MutableRefObject<ChartData | "replace" | null>;
  /** The page handles "Make background" when the colour is in a placed motif
   *  or the background has a fill; returns false to leave it to the chart. */
  onMakeBackground?: (code: string, bgFill: FillSpec | null) => boolean;
  /** Called with the extracted cells when saving current selection as a personal motif. */
  onSaveAsMotif?: (cells: (ChartPaletteEntry | null)[], w: number, h: number) => void;
  /** Motifs placed as live layers, bottom-to-top. Omit to hide the Motifs tool. */
  placedMotifs?: PlacedMotifView[];
  /** The layer-transparency sentinel code, so hit-testing skips transparent cells. */
  motifSentinel?: string;
  onMotifMove?: (id: string, offset: { x: number; y: number }) => void;
  onMotifRemove?: (id: string) => void;
  onMotifReorder?: (id: string, direction: "forward" | "backward") => void;
  onMotifFlatten?: (id: string) => void;
  onMotifRotate?: (id: string) => void;
  /** Flip a placed motif across the chart ("h": left to right, "v": top to bottom). */
  onMotifFlip?: (id: string, axis: "h" | "v") => void;
  /** Turn placed motifs into ordinary stitches, before Select or Lasso moves
   *  stitches that belong to them (so the motif and the stitches under it
   *  never disagree). */
  onMotifsFlatten?: (ids: string[]) => void;
  /** Text settings (wording, position, rotation, alignment, wrapping) for a
   *  lettering item, shown in its own section of the Motifs panel. */
  renderLetteringSettings?: (id: string) => React.ReactNode;
  onMotifResize?: (id: string, scale: number) => void;
  /** Small, Medium or Large, for a library motif that comes in those sizes. */
  onMotifSize?: (id: string, size: MotifSizeName) => void;
  onMotifToggleBackground?: (id: string) => void;

  /** Called when the user wants to browse the library to add a new motif.
   *  The parent owns motif-selection UI (the Motif Library dialog). */
  onAddMotifFromLibrary?: () => void;
  /** Opens the box for typing words to place on the chart as a motif. */
  onAddText?: () => void;
  /** The design's own picture, offered as a tracing guide in View. */
  traceSourceUrl?: string | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // The scrollable window onto the chart. The canvas sits over it, the size
  // of the window, and is redrawn for its scroll position (drawRef).
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const drawRef = useRef<(() => void) | null>(null);
  const rulerRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapRef = useRef<HTMLCanvasElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  const chartWindowRef = useRef<HTMLDivElement | null>(null);

  // iPhone Safari zooms the whole page on a pinch even where the chart has
  // touch-action: none, which pushed the pinned toolbar out of view and left
  // the app unusable until a refresh. Pinches on the chart zoom the chart only.
  useEffect(() => {
    const el = chartWindowRef.current;
    if (!el) return;
    const stop = (e: Event) => e.preventDefault();
    const multi = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    el.addEventListener("gesturestart", stop, { passive: false } as AddEventListenerOptions);
    el.addEventListener("gesturechange", stop, { passive: false } as AddEventListenerOptions);
    el.addEventListener("gestureend", stop, { passive: false } as AddEventListenerOptions);
    el.addEventListener("touchmove", multi, { passive: false });
    // A shape drag owns the finger: keep the browser from taking the
    // gesture over, and keep following the finger if it already has.
    const shapeMove = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !shapeDragRef.current.active) return;
      e.preventDefault();
      const t = e.touches[0];
      shapeTouchRef.current?.move(t.clientX, t.clientY);
    };
    const shapeEnd = (e: TouchEvent) => {
      if (!shapeDragRef.current.active || e.touches.length > 0) return;
      shapeTouchRef.current?.end();
    };
    el.addEventListener("touchmove", shapeMove, { passive: false });
    el.addEventListener("touchend", shapeEnd);
    el.addEventListener("touchcancel", shapeEnd);
    return () => {
      el.removeEventListener("touchmove", shapeMove);
      el.removeEventListener("touchend", shapeEnd);
      el.removeEventListener("touchcancel", shapeEnd);
      el.removeEventListener("gesturestart", stop);
      el.removeEventListener("gesturechange", stop);
      el.removeEventListener("gestureend", stop);
      el.removeEventListener("touchmove", multi);
    };
  });
  const bottomBarRef = useRef<HTMLDivElement | null>(null);
  // The chart window fills the screen above the tool bar (phone) or most of
  // the screen (desktop), so the whole chart is reachable inside it.
  const [chartWindowHeight, setChartWindowHeight] = useState(480);
  // Highlight one colour (others dimmed) -- for stitching a colour at a time.
  const [highlightIdx, setHighlightIdx] = useState<number | null>(null);
  // Instructions match the device: click and scroll with a mouse or
  // trackpad, tap and fingers on a touch screen (input-device.ts).
  const { mouse, mac } = usePointerKind();
  const Tap = mouse ? "Click" : "Tap";
  const tap = mouse ? "click" : "tap";
  const modKey = mac ? "⌘" : "Ctrl";
  const altClick = mac ? "Option-click" : "Alt-click";
  // Stitches tool: which decorative stitch, applied by area or brush.
  const [stitchChoice, setStitchChoice] = useState<string>("scotch");
  const [stitchApply, setStitchApply] = useState<"area" | "brush">("area");
  const [stitchBrush, setStitchBrush] = useState(3);
  const [showStitchTexture, setShowStitchTexture] = useState(true);
  // Area brush shared by Stitches (brush) and Cleanup (tidy brush): the
  // stitches swept so far, drawn as a preview and applied on release.
  const areaBrushRef = useRef<{ active: boolean; cells: Set<number> }>({
    active: false,
    cells: new Set(),
  });
  const [areaBrushTick, setAreaBrushTick] = useState(0);
  const [cleanupTool, setCleanupTool] = useState<"tap" | "brush">("brush");
  const [tidyStrength, setTidyStrength] = useState<TidyStrength>("gentle");
  const [tidyBrush, setTidyBrush] = useState(4);
  const [tidyMessage, setTidyMessage] = useState<string | null>(null);
  // Merge near colours
  const [mergeOpen, setMergeOpen] = useState(false);
  const [similarity, setSimilarity] = useState<Similarity>("close");
  // Stitching mode: full screen, large symbols, rulers and a row keeper.
  const [stitching, setStitching] = useState(false);
  const [markingOn, setMarkingOn] = useState(true);
  const [keeperRow, setKeeperRow] = useState<number | null>(0);
  // Colour key row whose "Change to" choices are open.
  const [keySwapIdx, setKeySwapIdx] = useState<number | null>(null);
  const [keySwapMode, setKeySwapMode] = useState<"change" | "swap">("change");
  // First-time guide to the chart gestures (shown once per device).
  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem("lanaria.chartGuideSeen") !== "1";
    } catch {
      return false;
    }
  });
  const dismissGuide = () => {
    setShowGuide(false);
    try {
      localStorage.setItem("lanaria.chartGuideSeen", "1");
    } catch {
      /* private mode */
    }
  };
  // Paint mirrored left-to-right about the chart's centre.
  // Symmetry while painting: each stitch is repeated in its mirror images.
  //   lr   left and right (about the vertical centre line)
  //   tb   top and bottom (about the horizontal centre line)
  //   four all four quarters
  //   rot  rotated copies about the centre: four (90 degrees apart) on a
  //        square chart, two (180 degrees) otherwise
  const [symmetry, setSymmetry] = useState<"off" | "lr" | "tb" | "four" | "rot">("off");
  const mirrorPaint = symmetry !== "off";
  // Paint sub-tool: brush, fill an area, or pick a colour from the chart.
  const [paintTool, setPaintTool] = useState<"brush" | "fill" | "pick">("brush");
  const pixels = useMemo(() => expandRLE(chart.pixelsRLE, chart.width * chart.height), [chart]);
  const chartBlank = useMemo(() => pixels.every((v) => v === pixels[0]), [pixels]);
  const stitchLayer = useMemo(
    () => decodeStitchLayer(chart.stitchLayer, chart.width, chart.height),
    [chart.stitchLayer, chart.width, chart.height],
  );

  // History
  const [past, setPast] = useState<ChartData[]>([]);
  const [future, setFuture] = useState<ChartData[]>([]);
  const lastEmittedRef = useRef<ChartData>(chart);
  useEffect(() => {
    if (chart !== lastEmittedRef.current) {
      const before = undoableChartRef?.current;
      if (before && undoableChartRef) {
        undoableChartRef.current = null;
        if (before !== "replace") setPast((p) => [...p.slice(-49), before]);
        setFuture([]);
        lastEmittedRef.current = chart;
        return;
      }
      // External chart change (e.g. fresh generation) — reset history.
      setPast([]);
      setFuture([]);
      setFloating(null);
      lastEmittedRef.current = chart;
    }
  }, [chart]);

  const commit = (next: ChartData, prevForHistory?: ChartData) => {
    const prev = prevForHistory ?? chart;
    setPast((p) => [...p.slice(-49), prev]);
    setFuture([]);
    lastEmittedRef.current = next;
    onChange?.(next);
  };
  const undo = () => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [chart, ...f].slice(0, 50));
    lastEmittedRef.current = prev;
    onChange?.(prev);
  };
  const redo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-49), chart]);
    lastEmittedRef.current = next;
    onChange?.(next);
  };

  // Modes
  const [mode, setMode] = useState<Mode>(progressOnly ? "progress" : "none");
  // Background tool: the stitches motifs and lettering cover. They are lifted
  // off while filling, so they are drawn faintly on top and act as walls when
  // an area is tapped, so the tap takes only the area that can be seen.
  const coverCodes = useMemo(() => {
    const out = new Map<number, string>();
    if (mode !== "background" || !placedMotifs?.length) return out;
    const W = chart.width, H = chart.height;
    for (const pm of placedMotifs) {
      for (let r = 0; r < pm.height; r++) for (let c = 0; c < pm.width; c++) {
        const code = pm.cells[r]?.[c];
        if (!code || code === motifSentinel) continue;
        for (let dy = 0; dy < pm.scale; dy++) {
          const y = pm.offset.y + r * pm.scale + dy;
          if (y < 0 || y >= H) continue;
          for (let dx = 0; dx < pm.scale; dx++) {
            const x = pm.offset.x + c * pm.scale + dx;
            if (x >= 0 && x < W) out.set(y * W + x, code);
          }
        }
      }
    }
    return out;
  }, [mode, placedMotifs, motifSentinel, chart.width, chart.height]);
  useEffect(() => { onModeChange?.(mode); }, [mode, onModeChange]);
  // Display-only View panel (view mode + guides). Independent of `mode` so the
  // editing state machine is untouched.
  const [viewOpen, setViewOpen] = useState(false);
  // Display-only Colour Key panel, the same way: the key and Merge similar
  // colours. Picking any editing tool puts it away.
  const [keyOpen, setKeyOpen] = useState(false);
  useEffect(() => {
    if (mode !== "none" && !progressOnly) setKeyOpen(false);
  }, [mode, progressOnly]);
  // >=880px: vertical left rail. <880px: bottom bar + sheet panel.
  const [isWide, setIsWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 880px)");
    const sync = () => setIsWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const measure = () => {
      const bar = isWide ? 0 : (bottomBarRef.current?.getBoundingClientRect().height ?? 0);
      // On a phone, leave a strip of page showing under the chart: with a tool
      // open a finger on the chart uses the tool, so this is where to swipe.
      const h = window.innerHeight - bar - (isWide ? 120 : 110);
      setChartWindowHeight(Math.max(isWide ? 420 : 240, Math.round(h)));
    };
    measure();
    window.addEventListener("resize", measure);
    const ro = bottomBarRef.current ? new ResizeObserver(measure) : null;
    if (ro && bottomBarRef.current) ro.observe(bottomBarRef.current);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [isWide]);

  // Keyboard (desktop): Ctrl/Cmd+Z undo, Shift+Ctrl/Cmd+Z or Ctrl+Y redo,
  // + / - zoom, 0 fit, Escape puts the tool down. Ignored while typing.
  const keysRef = useRef<{
    undo: () => void;
    redo: () => void;
    zoomBy: (f: number) => void;
    fit: () => void;
    esc: () => void;
    copy: () => void;
    cut: () => void;
    paste: () => void;
    selectAll: () => void;
    del: () => boolean;
    apply: () => boolean;
  } | null>(null);
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      )
        return;
      const k = keysRef.current;
      if (!k) return;
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && ev.key.toLowerCase() === "z") {
        ev.preventDefault();
        if (ev.shiftKey) k.redo();
        else k.undo();
      } else if (mod && ev.key.toLowerCase() === "y") {
        ev.preventDefault();
        k.redo();
      } else if (mod && ev.key.toLowerCase() === "c") {
        k.copy();
      } else if (mod && ev.key.toLowerCase() === "x") {
        ev.preventDefault();
        k.cut();
      } else if (mod && ev.key.toLowerCase() === "v") {
        ev.preventDefault();
        k.paste();
      } else if (mod && ev.key.toLowerCase() === "a") {
        ev.preventDefault();
        k.selectAll();
      } else if (!mod && (ev.key === "Delete" || ev.key === "Backspace")) {
        if (k.del()) ev.preventDefault();
      } else if (!mod && ev.key === "Enter") {
        if (k.apply()) ev.preventDefault();
      } else if (!mod && (ev.key === "+" || ev.key === "=")) k.zoomBy(1.4);
      else if (!mod && ev.key === "-") k.zoomBy(1 / 1.4);
      else if (!mod && ev.key === "0") k.fit();
      else if (ev.key === "Escape") k.esc();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // On a phone, opening a tool brings the chart window to the top of the
  // screen, clear of the tool bar.
  useEffect(() => {
    if (isWide || mode === "none") return;
    // The chart's own column, so the undo and zoom row above it stays on screen.
    const el = chartWindowRef.current?.parentElement;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (Math.abs(r.top) > 4) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [mode, isWide]);

  // Background-mode selection (per-stitch set)
  const [selection, setSelection] = useState<Set<number>>(new Set());
  // Tile-fill mode: flood-selected region (flat indices), populated by a
  // single click via regionAt rather than background-mode's drag-multi-select.
  const [tileFillSelection, setTileFillSelection] = useState<Set<number>>(new Set());
  // Integer tile scale (1x/2x/3x) for the region-based Tile Fill tool below --
  // upscale only, matching the same "never shrink a charted motif" rule
  // tile-fill.ts's buildTileFillLayer now enforces.
  const [tileFillScale, setTileFillScale] = useState(1);
  const [tileFillLayout, setTileFillLayout] = useState<TileLayout>("grid");
  // A fill was just applied and can still be rescaled or undone.
  const [tileFillJustApplied, setTileFillJustApplied] = useState(false);
  // Lasso mode: the live freehand trace (fractional cell-space points, for
  // drawing the in-progress path) and the finalized rasterized selection
  // once the pointer lifts.
  const [lassoDragPoints, setLassoDragPoints] = useState<LassoPoint[]>([]);
  const [lassoSelection, setLassoSelection] = useState<Set<number>>(new Set());
  // Confetti cleanup mode
  const [confettiMaxSize, setConfettiMaxSize] = useState(3);
  const [confettiPreview, setConfettiPreview] = useState<{ paletteIdx: number; cells: number[] }[]>(
    [],
  );
  // Step-through review: index into confettiPreview currently being shown,
  // or null when not reviewing. Indices explicitly marked "keep" (not
  // confetti) live in confettiSkipped so "Change all remaining" never
  // overrides that decision.
  const [confettiReviewIdx, setConfettiReviewIdx] = useState<number | null>(null);
  const [confettiSkipped, setConfettiSkipped] = useState<Set<number>>(new Set());
  const lassoDragRef = useRef<{ active: boolean; points: LassoPoint[] }>({
    active: false,
    points: [],
  });
  // Set right before liftLassoSelection() switches mode to "select" so the
  // floating layer it just created survives the mode-reset effect below
  // (which otherwise unconditionally clears `floating` on every mode
  // change -- correct for every OTHER transition, wrong for this one).
  const preserveFloatingOnModeChangeRef = useRef(false);

  // Select-mode rectangle
  const [selRect, setSelRect] = useState<SelRect | null>(null);
  // No-tool "peek select": read-only measuring rectangle. Never commits.
  const [peekRect, setPeekRect] = useState<SelRect | null>(null);
  const [peekCursor, setPeekCursor] = useState<{ x: number; y: number } | null>(null);
  const peekRef = useRef<{ active: boolean; r0: number; c0: number }>({
    active: false,
    r0: 0,
    c0: 0,
  });
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const [floating, setFloating] = useState<Floating | null>(null);
  // Tracing guide: a picture shown faintly over the stitches so they can be
  // painted to match it. Display only; it is never saved into the chart.
  // One faint strength, with Compare held for full strength (Delaney, 27 Dec
  // 2026: a strength slider was a fiddly control for a two-position job).
  // On a blank canvas there are no stitches to see past, so it starts
  // stronger there.
  const [traceUrl, setTraceUrl] = useState<string | null>(null);
  const [traceComparing, setTraceComparing] = useState(false);
  const traceOpacity = traceComparing ? 1 : chartBlank ? 0.5 : 0.25;
  const [traceTick, setTraceTick] = useState(0);
  const traceImgRef = useRef<HTMLImageElement | null>(null);
  const traceInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!traceUrl) { traceImgRef.current = null; setTraceTick((t) => t + 1); return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { traceImgRef.current = img; setTraceTick((t) => t + 1); };
    img.src = traceUrl;
  }, [traceUrl]);
  const floatDragRef = useRef<{
    kind: FloatHandle;
    startCellX: number;
    startCellY: number;
    orig: Floating;
  } | null>(null);

  // Paint colour (shared with select-mode "Fill")
  const [paintColor, setPaintColor] = useState<ThreadColor | null>(null);
  // Outlines (backstitch) worked over the stitches: tap hole to hole.
  // Last tool used in each rail family (Paint, Stitches, Select).
  const lastToolRef = useRef<Record<string, Mode>>({});
  useEffect(() => {
    if (mode === "none") return;
    const fam = railOwner(mode);
    if (fam) lastToolRef.current[fam.id] = mode;
  }, [mode]);
  const [lineColor, setLineColor] = useState<ThreadColor | null>(null);
  const [lineTool, setLineTool] = useState<"draw" | "erase">("draw");
  const [lineDraft, setLineDraft] = useState<number[] | null>(null);
  const lineDownRef = useRef<[number, number] | null>(null);
  // Paint mode: "count only" toggle -- when on, dragging traces and counts
  // distinct stitches crossed WITHOUT painting them (a measuring tool). When
  // off (default), the live count still shows during a normal paint stroke,
  // it just also paints -- both share the same touched-cell tracking.
  const [paintCountOnly, setPaintCountOnly] = useState(false);
  const [paintStrokeCount, setPaintStrokeCount] = useState(0);
  // Variable brush (brush.ts)
  const [brushSize, setBrushSize] = useState(1);
  const [brushShape, setBrushShape] = useState<BrushShape>("square");
  const [paintHoverCell, setPaintHoverCell] = useState<{ x: number; y: number } | null>(null);
  // Shapes mode (shape-tools.ts) -- line/rectangle, drawn in the shared
  // paintColor (same colour Paint/Lasso/Select "Fill" already use, per
  // Delaney's own choice -- no separate colour picker for this tool).
  const [shapeKind, setShapeKind] = useState<"line" | "rect" | "circle" | "triangle">("line");
  const [rectFillMode, setRectFillMode] = useState<"outline" | "filled">("outline");
  const [shapeThickness, setShapeThickness] = useState(1);
  const [shapeStart, setShapeStart] = useState<{ x: number; y: number } | null>(null);
  const [shapeEnd, setShapeEnd] = useState<{ x: number; y: number } | null>(null);
  const shapeTouchRef = useRef<{ move: (x: number, y: number) => void; end: () => void; last: { x: number; y: number } | null } | null>(null);
  const shapeDragRef = useRef<{ active: boolean }>({ active: false });

  // Motifs mode -- select/drag a placed motif that still has its identity.
  // The commit-on-pointer-up pattern (see onPointerUp) intentionally mirrors
  // Select mode's floating layer: live moves stay LOCAL so we don't fire a
  // full recomposeChart per mousemove on large charts.
  const [selectedMotifId, setSelectedMotifId] = useState<string | null>(null);
  const [motifDrag, setMotifDrag] = useState<{
    id: string;
    startCellX: number;
    startCellY: number;
    origOffset: { x: number; y: number };
    offset: { x: number; y: number };
  } | null>(null);

  // Background tool: tap selects a whole area of one colour, and a loop drawn
  // round a gap takes the gap; "stitches" lets a drag pick single stitches.
  const [bgSelectBy, setBgSelectBy] = useState<"area" | "stitch">("area");
  const [bgInsideOnly, setBgInsideOnly] = useState(true);
  const bgMask =
    bgInsideOnly && insideBorder && insideBorder.length === chart.width * chart.height ? insideBorder : null;
  const bgAllowed = (i: number) => !bgMask || bgMask[i] === 1;
  // The main background and the gaps shut off inside the design, for the
  // Background tool to choose together (background-gaps.ts).
  const bgGaps = useMemo(() => {
    if (mode !== "background") return { main: [], gaps: [], specks: [], known: true };
    const notStitchable = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
    const skip = notStitchable >= 0 ? notStitchable : undefined;
    const W = chart.width, H = chart.height;
    let main: number[] = [];
    stitchLayer?.cells.forEach((v, i) => {
      if (v && isBargelloStitch(stitchLayer.kinds[v - 1]) && (!bgMask || bgMask[i] === 1)) main.push(i);
    });
    if (!main.length) main = suggestBackgroundCells(pixels, W, H, chart.palette, skip, bgMask);
    return { main, ...findGaps({ pixels, width: W, height: H, palette: chart.palette, skip, allowed: bgMask }, main) };
  }, [mode, chart.palette, chart.width, chart.height, pixels, stitchLayer, bgMask]);
  // Background fill settings
  const [fillType, setFillType] = useState<"solid" | "stripes" | "bargello" | "gingham" | PatternId>("solid");
  // Polka dots, hearts, flowers, houndstooth and plaid: their threads start as
  // the pattern's own colours in this brand, so each can be applied at once.
  const [patternColors, setPatternColors] = useState<Partial<Record<PatternId, (ThreadColor | null)[]>>>({});
  const [patternSize, setPatternSize] = useState<PatternSize>(2);
  const newPattern = NEW_PATTERNS.includes(fillType as PatternId) ? (fillType as PatternId) : null;
  const newPatternColours: (ThreadColor | null)[] = !newPattern ? [] :
    patternColors[newPattern] ?? patternInfo(newPattern).slots.map((s) => (palette?.length ? nearestThread(s.hex, palette) : null));
  const [solidColor, setSolidColor] = useState<ThreadColor | null>(null);
  const [stripeColors, setStripeColors] = useState<(ThreadColor | null)[]>([null, null]);
  const [stripeWidth, setStripeWidth] = useState(4);
  const [stripeOrientation, setStripeOrientation] = useState<"horizontal" | "vertical">(
    "horizontal",
  );
  const [bargelloColors, setBargelloColors] = useState<(ThreadColor | null)[]>([null, null, null]);
  const [bargelloPatternId, setBargelloPatternId] = useState<string>(BARGELLO_PATTERNS[0].id);
  // Bargello drawn larger: stitches, steps and columns all multiplied.
  const [bargelloScale, setBargelloScale] = useState(1);
  // Gingham background fill -- 3 thread shades matching Delaney's own charted
  // check: [base (light), blend (mid), main (dark)].
  const [ginghamColors, setGinghamColors] = useState<(ThreadColor | null)[]>([null, null, null]);
  const [ginghamBlockSize, setGinghamBlockSize] = useState(4);

  const [zoom, setZoom] = useState(1);
  const cellSize = BASE_CELL * zoom;

  // ── Navigation: zoom about a point, fit, pan ─────────────────────────────
  // A zoom keeps the stitch under `anchor` (a point in the window) where it
  // is, so pinching or tapping +/- never makes the chart jump away.
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);
  // During a pinch the zoom is applied straight to the drawing and the
  // scroll area (no re-render per finger movement); it is committed to
  // state once, when the fingers lift.
  const liveCellRef = useRef<number | null>(null);
  const spacerRef = useRef<HTMLDivElement | null>(null);
  const pinchZoomTo = (
    nextZoom: number,
    anchor: { x: number; y: number },
    chartPt: { x: number; y: number },
  ) => {
    const sc = scrollRef.current,
      sp = spacerRef.current;
    if (!sc || !sp) return;
    const z = clampZoom(nextZoom);
    const cell = BASE_CELL * z;
    liveCellRef.current = cell;
    sp.style.width = `${chart.width * cell}px`;
    sp.style.height = `${chart.height * cell}px`;
    sc.scrollLeft = chartPt.x * cell - anchor.x;
    sc.scrollTop = chartPt.y * cell - anchor.y;
    drawRef.current?.();
  };
  const endPinchZoom = () => {
    const cell = liveCellRef.current;
    if (cell == null) return;
    const sc = scrollRef.current;
    if (sc) pendingScrollRef.current = { left: sc.scrollLeft, top: sc.scrollTop };
    liveCellRef.current = null;
    setZoom(cell / BASE_CELL);
  };
  const zoomAt = useCallback(
    (
      nextZoom: number,
      anchor?: { x: number; y: number },
      chartPoint?: { x: number; y: number },
    ) => {
      const sc = scrollRef.current;
      const z = clampZoom(nextZoom);
      if (!sc) {
        setZoom(z);
        return;
      }
      const a = anchor ?? { x: sc.clientWidth / 2, y: sc.clientHeight / 2 };
      const oldCell = BASE_CELL * zoom;
      const cp = chartPoint ?? {
        x: (sc.scrollLeft + a.x) / oldCell,
        y: (sc.scrollTop + a.y) / oldCell,
      };
      const newCell = BASE_CELL * z;
      pendingScrollRef.current = { left: cp.x * newCell - a.x, top: cp.y * newCell - a.y };
      if (z === zoom) {
        sc.scrollLeft = pendingScrollRef.current.left;
        sc.scrollTop = pendingScrollRef.current.top;
        pendingScrollRef.current = null;
        drawRef.current?.();
      } else setZoom(z);
    },
    [zoom],
  );
  useLayoutEffect(() => {
    const sc = scrollRef.current,
      p = pendingScrollRef.current;
    if (sc && p) {
      sc.scrollLeft = p.left;
      sc.scrollTop = p.top;
      pendingScrollRef.current = null;
    }
    drawRef.current?.();
  }, [cellSize]);
  const fitZoom = useCallback(() => {
    const sc = scrollRef.current;
    if (!sc || !sc.clientWidth) return 1;
    return clampZoom(
      Math.min(
        sc.clientWidth / (chart.width * BASE_CELL),
        sc.clientHeight / (chart.height * BASE_CELL),
      ),
    );
  }, [chart.width, chart.height]);
  const fitToWindow = useCallback(() => {
    const z = fitZoom();
    pendingScrollRef.current = { left: 0, top: 0 };
    if (z === zoom) {
      const sc = scrollRef.current;
      if (sc) {
        sc.scrollLeft = 0;
        sc.scrollTop = 0;
      }
    } else setZoom(z);
  }, [fitZoom, zoom]);
  // Window size; open each new chart (new dimensions) fitted to the window.
  const fittedForRef = useRef<string>("");
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const ro = new ResizeObserver(() => {
      setViewportSize({ w: sc.clientWidth, h: sc.clientHeight });
      const key = `${chart.width}x${chart.height}`;
      if (sc.clientWidth && fittedForRef.current !== key) {
        fittedForRef.current = key;
        fitToWindow();
      }
    });
    ro.observe(sc);
    return () => ro.disconnect();
  }, [chart.width, chart.height, fitToWindow]);
  const scrollRaf = useRef(0);
  const onViewScroll = () => {
    if (scrollRaf.current) return;
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0;
      drawRef.current?.();
    });
  };
  // Point under the pointer, in the window and on the chart (CSS pixels).
  const windowPoint = (e: { clientX: number; clientY: number }) => {
    const r = scrollRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const chartPoint = (e: { clientX: number; clientY: number }) => {
    const w = windowPoint(e);
    return { x: w.x + scrollRef.current!.scrollLeft, y: w.y + scrollRef.current!.scrollTop };
  };
  // Ctrl/trackpad-pinch wheel zooms about the cursor; plain wheel scrolls.
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const onWheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      // Trackpad pinches send small steps; a mouse wheel notch is capped.
      zoomAt(zoom * Math.exp(-Math.max(-40, Math.min(40, ev.deltaY)) * 0.01), windowPoint(ev));
    };
    sc.addEventListener("wheel", onWheel, { passive: false });
    return () => sc.removeEventListener("wheel", onWheel);
  });
  // Colour/Symbol/Both view mode + rulers/centre guides toggle
  const [viewMode, setViewMode] = useState<RenderMode>("both");
  const [showGuides, setShowGuides] = useState(false);

  // Live overlay state used during a paint stroke (so one undo reverses the
  // whole stroke). When set, the canvas draws from these arrays instead of
  // the committed chart prop.
  // The stroke in progress is kept here and drawn directly, so a stroke
  // costs no re-render per finger movement; `live` (state) is set once at
  // the start, which brings a newly used colour into the palette.
  const liveRef = useRef<{ pixels: Uint16Array; palette: ChartPaletteEntry[] } | null>(null);
  const [live, setLive] = useState<{
    pixels: Uint16Array;
    palette: ChartPaletteEntry[];
  } | null>(null);

  // Pointer drag refs
  const bgDragRef = useRef<{ add: boolean; active: boolean }>({
    add: true,
    active: false,
  });
  const paintRef = useRef<{
    active: boolean;
    lastIdx: number | null;
    startChart: ChartData | null;
    touched: Set<number>;
  }>({ active: false, lastIdx: null, startChart: null, touched: new Set() });
  const selectRef = useRef<{ active: boolean; r0: number; c0: number }>({
    active: false,
    r0: 0,
    c0: 0,
  });
  const progressDragRef = useRef<{ add: boolean; active: boolean }>({
    add: true,
    active: false,
  });
  // Two-finger pinch-to-zoom. Tracks every currently-down pointer by id;
  // when a second finger lands, we snapshot the distance between the two
  // and the zoom level at that moment, then scale zoom by the change in
  // distance on subsequent moves. Any other in-progress single-pointer
  // gesture (paint stroke, selection drag, floating-layer drag, lasso
  // trace) is reset the instant a second pointer arrives, so the second
  // finger can never be misread as continuing that gesture.
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    initialDist: number;
    initialZoom: number;
    anchor: { x: number; y: number };
  } | null>(null);
  // One-finger pan (no tool selected, touch) and its release momentum.
  const panRef = useRef<{
    /** Where the finger was last, on the screen. */
    x: number;
    y: number;
    vx: number;
    vy: number;
    t: number;
  } | null>(null);
  const inertiaRaf = useRef(0);
  // Long-press (finger held still ~half a second): Paint picks that stitch's
  // colour, Progress marks its whole patch, no tool shows only its colour.
  const longPressRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  const cancelLongPress = () => {
    if (longPressRef.current) clearTimeout(longPressRef.current.timer);
    longPressRef.current = null;
  };
  const stopInertia = () => {
    if (inertiaRaf.current) cancelAnimationFrame(inertiaRaf.current);
    inertiaRaf.current = 0;
  };
  /** Move the chart under one finger. On a phone, whatever the chart can't
   *  take (it is already at its top or bottom, or all in view) moves the page
   *  instead, so a swipe over the chart is never stuck. */
  const panChart = (sc: HTMLElement, dx: number, dy: number) => {
    const target = sc.scrollTop + dy;
    const spill = target - Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, target));
    sc.scrollLeft += dx;
    sc.scrollTop = target;
    if (!isWide && !stitching && spill) window.scrollBy(0, spill);
  };
  const startInertia = (vx: number, vy: number) => {
    stopInertia();
    let last = performance.now();
    const step = (now: number) => {
      const sc = scrollRef.current;
      if (!sc) return;
      const dt = now - last;
      last = now;
      panChart(sc, vx * dt, vy * dt);
      const decay = Math.pow(0.995, dt);
      vx *= decay;
      vy *= decay;
      if (Math.hypot(vx, vy) > 0.02) inertiaRaf.current = requestAnimationFrame(step);
      else inertiaRaf.current = 0;
    };
    if (Math.hypot(vx, vy) > 0.15) inertiaRaf.current = requestAnimationFrame(step);
  };

  // Reset transient state when mode changes
  useEffect(() => {
    setSelection(new Set());
    setTileFillSelection(new Set());
    setSelRect(null);
    setLive(null);
    liveRef.current = null;
    if (preserveFloatingOnModeChangeRef.current) {
      preserveFloatingOnModeChangeRef.current = false;
    } else {
      setFloating(null);
    }
    setLassoSelection(new Set());
    setLassoDragPoints([]);
    lassoDragRef.current = { active: false, points: [] };
    setPaintStrokeCount(0);
    paintRef.current.touched = new Set();
    setConfettiPreview([]);
    setConfettiReviewIdx(null);
    setConfettiSkipped(new Set());
    setPaintHoverCell(null);
    setShapeStart(null);
    setShapeEnd(null);
    shapeDragRef.current.active = false;
    setSelectedMotifId(null);
    setMotifDrag(null);
    setPeekRect(null);
    setPeekCursor(null);
    peekRef.current = { active: false, r0: 0, c0: 0 };
  }, [mode]);

  // ── Floating layer helpers ────────────────────────────────────────────────
  const sampleFloating = (f: Floating, fr: number, fc: number) => {
    const sr = Math.min(f.srcH - 1, Math.max(0, Math.floor((fr * f.srcH) / Math.max(1, f.h))));
    const sc = Math.min(f.srcW - 1, Math.max(0, Math.floor((fc * f.srcW) / Math.max(1, f.w))));
    const entry = f.cells[sr * f.srcW + sc];
    // Never move/paste the "outside the finished shape" sentinel -- both call
    // sites (live preview render, and stampFloating) already treat a null
    // return as "skip this cell, leave whatever's underneath", which is
    // exactly right: a selection that partly overlapped the shape boundary
    // should only relocate its REAL stitchable content.
    if (entry?.id === NOT_STITCHABLE) return null;
    return entry;
  };
  // Returns 4 handle bboxes (NW, NE, SW, SE) in canvas pixels.
  const floatingHandles = (f: Floating) => {
    const hs = Math.max(22, cellSize * 1.2); // big enough for touch
    const x0 = f.col * cellSize;
    const y0 = f.row * cellSize;
    const x1 = (f.col + f.w) * cellSize;
    const y1 = (f.row + f.h) * cellSize;
    return {
      nw: { x0: x0 - hs / 2, y0: y0 - hs / 2, x1: x0 + hs / 2, y1: y0 + hs / 2 },
      ne: { x0: x1 - hs / 2, y0: y0 - hs / 2, x1: x1 + hs / 2, y1: y0 + hs / 2 },
      sw: { x0: x0 - hs / 2, y0: y1 - hs / 2, x1: x0 + hs / 2, y1: y1 + hs / 2 },
      se: { x0: x1 - hs / 2, y0: y1 - hs / 2, x1: x1 + hs / 2, y1: y1 + hs / 2 },
    };
  };
  const hitFloatingHandle = (f: Floating, px: number, py: number): FloatHandle | null => {
    const hs = floatingHandles(f);
    for (const k of ["nw", "ne", "sw", "se"] as const) {
      const b = hs[k];
      if (px >= b.x0 && px <= b.x1 && py >= b.y0 && py <= b.y1) return k;
    }
    return null;
  };
  const isInsideFloating = (f: Floating, x: number, y: number) =>
    x >= f.col && x < f.col + f.w && y >= f.row && y < f.row + f.h;

  // Most common colour found in the 1-cell ring just outside `rect`.
  // Used to compute a fill colour for the source area when a Move happens.
  const dominantNeighbourColor = (rect: {
    r0: number;
    c0: number;
    r1: number;
    c1: number;
  }): ChartPaletteEntry => {
    const counts = new Map<number, number>();
    const w = chart.width;
    const h = chart.height;
    const inside = (r: number, c: number) =>
      r >= rect.r0 && r <= rect.r1 && c >= rect.c0 && c <= rect.c1;
    for (let r = rect.r0 - 1; r <= rect.r1 + 1; r++) {
      for (let c = rect.c0 - 1; c <= rect.c1 + 1; c++) {
        if (r < 0 || c < 0 || r >= h || c >= w) continue;
        if (inside(r, c)) continue;
        const onEdge =
          r === rect.r0 - 1 || r === rect.r1 + 1 || c === rect.c0 - 1 || c === rect.c1 + 1;
        if (!onEdge) continue;
        const idx = pixels[r * w + c];
        if (chart.palette[idx]?.id === NOT_STITCHABLE) continue; // never pick the mask sentinel as a fill colour
        counts.set(idx, (counts.get(idx) ?? 0) + 1);
      }
    }
    let bestIdx = 0;
    let best = -1;
    for (const [k, v] of counts) {
      if (v > best) {
        best = v;
        bestIdx = k;
      }
    }
    return chart.palette[bestIdx] ?? chart.palette[0];
  };

  // Drawing
  const drawPixels = live?.pixels ?? pixels;
  const drawPalette = live?.palette ?? chart.palette;

  // Thread-code grid, used both for progress stats (excluding NOT_STITCHABLE
  // cells from the total) and for the progress-mode NOT_STITCHABLE guard.
  const codeGrid = useMemo(() => {
    const g: string[][] = [];
    for (let y = 0; y < chart.height; y++) {
      const row: string[] = [];
      for (let x = 0; x < chart.width; x++) {
        row.push(chart.palette[pixels[y * chart.width + x]]?.id ?? "");
      }
      g.push(row);
    }
    return g;
    // From the committed chart, not the stroke in progress: rebuilding this
    // on every finger movement made long strokes lag.
  }, [chart.width, chart.height, pixels, chart.palette]);

  const progressStatsValue = useMemo(
    () => (progress ? progressStats(progress, codeGrid) : null),
    [progress, codeGrid],
  );

  // Palette index treated as "outside the finished shape" -- render blank in
  // every view mode.
  // Colours already on the canvas, most-used first -- Paint's quick-pick row.
  const usedColours = useMemo(() => {
    if (!palette) return [];
    const counts = new Map<string, number>();
    chart.palette.forEach((p, i) => {
      if (p.id === NOT_STITCHABLE) return;
      const code = threadCodeOf(p);
      if (code) counts.set(code, (counts.get(code) ?? 0) + usageFor(chart.usage, i, p.id));
    });
    return palette
      .filter((c) => counts.has(c.code))
      .sort((a, b) => (counts.get(b.code) ?? 0) - (counts.get(a.code) ?? 0));
  }, [chart.palette, chart.usage, palette]);

  const notStitchableIdx = useMemo(
    () => drawPalette.findIndex((p) => p.id === NOT_STITCHABLE),
    [drawPalette],
  );

  // Single source of truth for symbols, shared by the canvas render AND the
  // Colour Key -- reuses symbol-mode.ts's resolveSymbols so canvas glyphs
  // and legend glyphs are provably identical per colour.
  const paletteLike: PaletteColourLike[] = useMemo(
    () => drawPalette.map((e) => ({ code: e.id, name: e.name, hex: e.hex })),
    [drawPalette],
  );
  const existingSymArray: string[] = useMemo(
    () => drawPalette.map((e, i) => chart.symbolChoices?.[e.id] ?? symbolFor(chart.symMap, i, e.id)),
    [drawPalette, chart.symMap, chart.symbolChoices],
  );
  const resolvedSymbols = useMemo(
    () =>
      resolveSymbols(paletteLike, existingSymArray, {
        sentinelIndex: notStitchableIdx >= 0 ? notStitchableIdx : undefined,
      }),
    [paletteLike, existingSymArray, notStitchableIdx],
  );

  // Choosing symbols: printable characters only, so the PDF can print them.
  // A choice is remembered per thread code on this device and can be applied
  // to any chart with "Use my saved symbols".
  const [symbolsOpen, setSymbolsOpen] = useState(false);
  const symbolChoice = useMemo(
    () => [...SHAPE_SYMBOL_CHARS, ..."ACDEFGHJKLMNPQRSTUVWXYZacdefghjkmnpqrstuvwxyz23456789+*#%&@=?!$<>^~/|"],
    [],
  );
  const readSymbolPrefs = (): Record<string, string> => {
    try { return JSON.parse(localStorage.getItem("lanaria.symbolPrefs") ?? "{}"); } catch { return {}; }
  };
  const writeSymbolsToChart = (next: string[]) => {
    const rec: Record<string, string> = { ...(chart.symbolChoices ?? {}) };
    chart.palette.forEach((e, i) => { if (next[i] && !isBackground(e) && e.id !== NOT_STITCHABLE) rec[e.id] = next[i]; });
    commit({ ...chart, symbolChoices: rec });
  };
  const setColourSymbol = (idx: number, sym: string) => {
    if (!canEdit) return;
    const next = resolvedSymbols.byIndex.slice();
    const clash = next.findIndex((v, i) => v === sym && i !== idx);
    if (clash >= 0) next[clash] = next[idx]; // swap, so every colour keeps a unique symbol
    next[idx] = sym;
    writeSymbolsToChart(next);
    const prefs = readSymbolPrefs();
    prefs[chart.palette[idx].id] = sym;
    try { localStorage.setItem("lanaria.symbolPrefs", JSON.stringify(prefs)); } catch { /* storage unavailable */ }
  };
  const applySavedSymbols = () => {
    if (!canEdit) return;
    const prefs = readSymbolPrefs();
    const next = resolvedSymbols.byIndex.slice();
    chart.palette.forEach((e, i) => {
      const want = prefs[e.id];
      if (!want || next[i] === want || isBackground(e)) return;
      const clash = next.findIndex((v, j) => v === want && j !== i);
      if (clash >= 0) next[clash] = next[i];
      next[i] = want;
    });
    writeSymbolsToChart(next);
  };

  // Colours offered by every tool: the chart's own colours with their chart
  // symbols (background first, then most used), plus recently used threads.
  const colourChips = useMemo((): ColourChip[] => {
    const out: ColourChip[] = [];
    chart.palette.forEach((entry, idx) => {
      if (!entry || entry.id === NOT_STITCHABLE) return;
      const count = usageFor(chart.usage, idx, entry.id);
      if (count <= 0) return;
      const bg = isBackground(entry);
      const code = threadCodeOf(entry);
      const thread = !bg && palette ? palette.find((c) => c.code === code) : undefined;
      out.push({
        colour: thread ?? {
          code: entry.id,
          name: bg ? backgroundLabel(entry) : entry.name,
          family: bg ? "Background" : (entry.family ?? "Other"),
          hex: entry.hex,
        },
        symbol: bg ? BACKGROUND_SYMBOL : resolvedSymbols.byIndex[idx],
        count,
        background: bg,
      });
    });
    return out.sort(
      (a, b) => Number(!!b.background) - Number(!!a.background) || (b.count ?? 0) - (a.count ?? 0),
    );
  }, [chart.palette, chart.usage, palette, resolvedSymbols]);
  const recentKey = `lanaria.recentColours.${palette?.[0]?.code ?? "x"}`;
  const [recentColours, setRecentColours] = useState<ThreadColor[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(recentKey) ?? "[]") as ThreadColor[];
    } catch {
      return [];
    }
  });
  const noteRecent = useCallback(
    (c: ThreadColor | null) => {
      if (!c || c.code === "BG" || c.code.startsWith("BG:")) return;
      setRecentColours((r) => {
        const next = [c, ...r.filter((x) => x.code !== c.code)].slice(0, 8);
        try {
          localStorage.setItem(recentKey, JSON.stringify(next));
        } catch {
          /* private mode */
        }
        return next;
      });
    },
    [recentKey],
  );
  const choosePaint = (c: ThreadColor) => {
    setPaintColor(c);
    noteRecent(c);
  };
  // Stitches done and left per colour, for marking off as you stitch.
  const colourProgress = useMemo(() => {
    const m = new Map<string, { total: number; completed: number }>();
    if (!progress) return m;
    for (const r of perColorProgress(progress, codeGrid, NOT_STITCHABLE))
      m.set(r.code, { total: r.total, completed: r.completed });
    return m;
  }, [progress, codeGrid]);
  const anyProgress = useMemo(() => {
    for (const v of colourProgress.values()) if (v.completed > 0) return true;
    return false;
  }, [colourProgress]);

  // The canvas is only as big as the visible window onto the chart and is
  // redrawn for the current scroll position, so drawing cost and memory stay
  // the same at any zoom (a full-size canvas at high zoom overran the
  // iPhone's canvas limit and redrew every stitch on every finger movement).
  drawRef.current = () => {
    const canvas = canvasRef.current;
    const sc = scrollRef.current;
    if (!canvas || !sc) return;
    const cellSize = liveCellRef.current ?? BASE_CELL * zoom;
    const drawPixels = liveRef.current?.pixels ?? live?.pixels ?? pixels;
    const w = chart.width * cellSize;
    const h = chart.height * cellSize;
    const vw = sc.clientWidth,
      vh = sc.clientHeight;
    if (!vw || !vh) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const bw = Math.round(vw * dpr),
      bh = Math.round(vh * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
      canvas.style.width = `${vw}px`;
      canvas.style.height = `${vh}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const sl = sc.scrollLeft,
      st = sc.scrollTop;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, vw, vh);
    ctx.translate(-sl, -st);
    // Only the stitches in view are drawn.
    const _x0 = Math.max(0, Math.floor(sl / cellSize)),
      _x1 = Math.min(chart.width, Math.ceil((sl + vw) / cellSize));
    const _y0 = Math.max(0, Math.floor(st / cellSize)),
      _y1 = Math.min(chart.height, Math.ceil((st + vh) / cellSize));
    ctx.font = `${Math.floor(cellSize * 0.6)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Pre-identify near-white non-background palette entries. These threads
    // (e.g. Off White 991, White 992) have a hex nearly identical to the
    // blank canvas, so they look like holes in the chart even though the
    // stitcher should stitch there. Render them as light grey (#DCDCDC) so
    // salt rim beads, lime pith lines, and pale highlights are all visible.
    const _palLums = drawPalette.map((e) => {
      const h = e.hex.replace("#", "");
      return (
        (0.299 * parseInt(h.slice(0, 2), 16) +
          0.587 * parseInt(h.slice(2, 4), 16) +
          0.114 * parseInt(h.slice(4, 6), 16)) /
        255
      );
    });
    const _maxLum = Math.max(..._palLums);
    // Any palette entry with luminance > 0.90 that is NOT the brightest
    // (background) entry is a near-white design thread — show it visibly.
    // With a "B" background entry the background is known exactly, so every
    // other near-white is a design thread whatever its brightness.
    const _hasBg = drawPalette.some((e) => isBackground(e));
    const _nearWhiteDesign = new Set(
      _palLums.flatMap((lum, i) =>
        _hasBg
          ? lum > 0.9 && !isBackground(drawPalette[i])
            ? [i]
            : []
          : lum > 0.9 && lum < _maxLum - 0.005
            ? [i]
            : [],
      ),
    );
    const _font = `${Math.floor(cellSize * 0.6)}px ui-sans-serif, system-ui, sans-serif`;
    const _boldFont = `800 ${Math.floor(cellSize * 0.66)}px ui-sans-serif, system-ui, sans-serif`;
    // Per-colour drawing decisions, worked out once rather than per stitch.
    const _renders = drawPalette.map((_, idx) =>
      cellRender(viewMode, idx, paletteLike, resolvedSymbols.byIndex, {
        sentinelIndex: notStitchableIdx >= 0 ? notStitchableIdx : undefined,
      }),
    );
    // Colours: one pixel per stitch in a small bitmap, drawn scaled up with
    // smoothing off -- the same crisp squares as filling each stitch, at a
    // fraction of the cost when the whole chart is in view.
    const _rgb = (hex: string): [number, number, number] => {
      const v = hex.replace("#", "");
      return [
        parseInt(v.slice(0, 2), 16),
        parseInt(v.slice(2, 4), 16),
        parseInt(v.slice(4, 6), 16),
      ];
    };
    // Symbols-only view zoomed out too far to read the symbols: show each
    // colour as its own grey (like a black-and-white printed chart) so the
    // design is still visible, rather than an empty grid.
    const _symbolsTooSmall = viewMode === "symbol" && cellSize < SYMBOL_MIN_CELL;
    // White threads (by the thread's own colour, not the grey they are drawn
    // in) show in a bright marker colour when highlighted.
    const _isWhite = (idx: number) => {
      const e = drawPalette[idx];
      if (!e) return false;
      const [r0, g0, b0] = _rgb(e.hex);
      return Math.min(r0, g0, b0) >= 225 && Math.max(r0, g0, b0) - Math.min(r0, g0, b0) <= 20;
    };
    const _rgba = _renders.map((r, idx) => {
      if (highlightIdx !== null && idx === highlightIdx && drawPalette[idx] && !r.blank && _isWhite(idx)) return [236, 0, 140, 255];
      if (_symbolsTooSmall && drawPalette[idx] && !r.blank && r.fill === null) {
        const e = drawPalette[idx]!;
        if (isBackground(e)) return [255, 255, 255, 255];
        const [cr, cg, cb] = _rgb(e.hex);
        const l = 0.299 * cr + 0.587 * cg + 0.114 * cb;
        const g = Math.round(40 + (l / 255) * 175);
        return [g, g, g, highlightIdx !== null && idx !== highlightIdx ? 60 : 255];
      }
      if (!drawPalette[idx] || r.blank || r.fill === null) return [255, 255, 255, 0];
      let [cr, cg, cb] = _nearWhiteDesign.has(idx) ? [220, 220, 220] : _rgb(r.fill);
      if (highlightIdx !== null && idx === highlightIdx && _isWhite(idx)) {
        // A white thread would vanish against the faded chart:
        // show its stitches in a bright marker colour instead.
        [cr, cg, cb] = [236, 0, 140];
      }
      if (highlightIdx !== null && idx !== highlightIdx) {
        // Highlighting one colour: everything else fades back.
        cr = Math.round(cr * 0.2 + 255 * 0.8);
        cg = Math.round(cg * 0.2 + 255 * 0.8);
        cb = Math.round(cb * 0.2 + 255 * 0.8);
      }
      return [cr, cg, cb, 255];
    });
    let bmp = bitmapRef.current;
    if (!bmp || bmp.width !== chart.width || bmp.height !== chart.height) {
      bmp = document.createElement("canvas");
      bmp.width = chart.width;
      bmp.height = chart.height;
      bitmapRef.current = bmp;
    }
    const bctx = bmp.getContext("2d")!;
    const img = bctx.createImageData(chart.width, chart.height);
    for (let i = 0; i < drawPixels.length; i++) {
      const c = _rgba[drawPixels[i]] ?? [255, 255, 255, 0];
      const o = i * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = c[3];
    }
    bctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      bmp,
      _x0,
      _y0,
      _x1 - _x0,
      _y1 - _y0,
      _x0 * cellSize,
      _y0 * cellSize,
      (_x1 - _x0) * cellSize,
      (_y1 - _y0) * cellSize,
    );

    // Tracing guide, fitted inside the chart and centred, kept in proportion.
    const _trace = traceImgRef.current;
    if (_trace && traceOpacity > 0 && _trace.naturalWidth) {
      const k = Math.min(w / _trace.naturalWidth, h / _trace.naturalHeight);
      const tw = _trace.naturalWidth * k, th = _trace.naturalHeight * k;
      ctx.save();
      ctx.globalAlpha = traceOpacity;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(_trace, (w - tw) / 2, (h - th) / 2, tw, th);
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
    }

    // Symbols, once stitches are big enough to read them (so only a screen's
    // worth are ever drawn).
    if (cellSize >= SYMBOL_MIN_CELL) {
      const _ink = _renders.map((r) => {
        if (r.fill === null) return r.symbolInk;
        const [cr, cg, cb] = _rgb(r.fill);
        return (0.299 * cr + 0.587 * cg + 0.114 * cb) / 255 > 0.55 ? "#1a1a1a" : "#ffffff";
      });
      for (let y = _y0; y < _y1; y++) {
        for (let x = _x0; x < _x1; x++) {
          const idx = drawPixels[y * chart.width + x];
          const entry = drawPalette[idx];
          if (!entry) continue;
          const rendered = _renders[idx];
          if (rendered.blank || !rendered.drawSymbol || !rendered.symbol) continue;
          if (highlightIdx !== null && idx !== highlightIdx) continue;
          ctx.fillStyle = _ink[idx];
          const _bg = isBackground(entry);
          // The background's B is drawn faintly so the design reads first:
          // very faint over colours, a little stronger in symbols-only view.
          if (_bg) {
            ctx.font = _boldFont;
            ctx.globalAlpha = viewMode === "symbol" ? 0.35 : 0.18;
          }
          if (isShapeSymbol(rendered.symbol))
            drawShapeSymbol(ctx, rendered.symbol, x * cellSize, y * cellSize, cellSize, _ink[idx]);
          else
            ctx.fillText(
              rendered.symbol,
              x * cellSize + cellSize / 2,
              y * cellSize + cellSize / 2 + 1,
            );
          if (_bg) {
            ctx.font = _font;
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    // Decorative stitch areas: the actual thread lines once stitches are big
    // enough to read them, otherwise a light tint (Stitches tool only).
    if (stitchLayer && (showStitchTexture || mode === "stitches")) {
      if (cellSize >= 6) {
        const lines = visibleStitchLines(
          stitchLayer,
          chart.width,
          chart.height,
          _x0,
          _y0,
          _x1,
          _y1,
        );
        ctx.save();
        ctx.lineCap = "round";
        const lw = Math.max(1, cellSize * 0.1);
        // Each stitch stops just short of its holes, so neighbouring stitches
        // that share a hole read as separate stitches, as on canvas.
        const inset = 0.16;
        for (const pass of [0, 1]) {
          ctx.strokeStyle = pass === 0 ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.42)";
          ctx.lineWidth = pass === 0 ? lw * 2.4 : lw;
          ctx.beginPath();
          for (const { seg } of lines) {
            const [x1, y1, x2, y2] = seg;
            const len = Math.hypot(x2 - x1, y2 - y1) || 1;
            const ix = ((x2 - x1) / len) * inset,
              iy = ((y2 - y1) / len) * inset;
            ctx.moveTo((x1 + ix) * cellSize, (y1 + iy) * cellSize);
            ctx.lineTo((x2 - ix) * cellSize, (y2 - iy) * cellSize);
          }
          ctx.stroke();
        }
        ctx.restore();
      } else if (mode === "stitches") {
        ctx.fillStyle = "rgba(37, 99, 235, 0.22)";
        for (let y = _y0; y < _y1; y++)
          for (let x = _x0; x < _x1; x++)
            if (stitchLayer.cells[y * chart.width + x])
              ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }

    // Outlines over the stitches, then the one being drawn.
    const _lines = chart.lines ?? [];
    if (_lines.length || lineDraft) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const lw = Math.max(1.5, cellSize * 0.2);
      const drawPath = (pts: number[]) => {
        ctx.beginPath();
        ctx.moveTo(pts[0] * cellSize, pts[1] * cellSize);
        for (let k = 2; k + 1 < pts.length; k += 2) ctx.lineTo(pts[k] * cellSize, pts[k + 1] * cellSize);
        ctx.stroke();
      };
      for (const ln of _lines) {
        if (ln.pts.length < 4) continue;
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = lw + 2;
        drawPath(ln.pts);
        ctx.strokeStyle = ln.hex;
        ctx.lineWidth = lw;
        drawPath(ln.pts);
      }
      if (lineDraft) {
        ctx.strokeStyle = lineColor?.hex ?? "#111";
        ctx.lineWidth = lw;
        ctx.setLineDash([lw * 2, lw * 1.5]);
        if (lineDraft.length >= 4) drawPath(lineDraft);
        ctx.setLineDash([]);
        ctx.fillStyle = "#e11d48";
        const r = Math.max(2.5, cellSize * 0.18);
        ctx.beginPath();
        ctx.arc(lineDraft[lineDraft.length - 2] * cellSize, lineDraft[lineDraft.length - 1] * cellSize, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Area brush preview (Stitches brush, Tidy brush).
    if (areaBrushRef.current.active && areaBrushRef.current.cells.size) {
      ctx.fillStyle = mode === "cleanup" ? "rgba(16, 185, 129, 0.35)" : "rgba(37, 99, 235, 0.3)";
      for (const i of areaBrushRef.current.cells) {
        const x = i % chart.width,
          y = (i / chart.width) | 0;
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }

    // Stitching mode: the row keeper, a band on the row being worked.
    if (stitching && keeperRow != null) {
      const r = Math.min(chart.height - 1, Math.max(0, keeperRow));
      ctx.fillStyle = "rgba(250, 204, 21, 0.22)";
      ctx.fillRect(0, r * cellSize, w, cellSize);
      ctx.strokeStyle = "rgba(202, 138, 4, 0.95)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, r * cellSize);
      ctx.lineTo(w, r * cellSize);
      ctx.moveTo(0, (r + 1) * cellSize);
      ctx.lineTo(w, (r + 1) * cellSize);
      ctx.stroke();
    }

    // Mirror guides: the centre line(s) the symmetry reflects about.
    if (symmetry !== "off" && (mode === "paint" || mode === "shapes")) {
      ctx.save();
      ctx.strokeStyle = "rgba(37, 99, 235, 0.85)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (symmetry !== "tb") {
        ctx.moveTo(w / 2, 0);
        ctx.lineTo(w / 2, h);
      }
      if (symmetry !== "lr") {
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Progress overlay -- shown whenever a progress grid exists, regardless
    // of the current tool, so completed stitches stay visible while painting
    // or selecting. NOT_STITCHABLE cells never show as done -- there is
    // nothing to stitch there.
    if (progress) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let y = _y0; y < _y1; y++) {
        for (let x = _x0; x < _x1; x++) {
          if (!progress[y]?.[x]) continue;
          if (codeGrid[y]?.[x] === NOT_STITCHABLE) continue;
          const cx0 = x * cellSize;
          const cy0 = y * cellSize;
          // Solid red square -- deliberately opaque, not tinted, so it reads
          // unambiguously as "done" at any zoom level rather than blending
          // with the thread colour underneath.
          ctx.fillStyle = "#DC2626";
          ctx.fillRect(cx0, cy0, cellSize, cellSize);
          // Checkmark drawn as a stroked path (not a text glyph) so the
          // thickness is guaranteed and consistent across fonts/zoom, rather
          // than depending on how "bold" a unicode ✓ happens to render.
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = Math.max(2, cellSize * 0.18);
          ctx.beginPath();
          ctx.moveTo(cx0 + cellSize * 0.22, cy0 + cellSize * 0.52);
          ctx.lineTo(cx0 + cellSize * 0.42, cy0 + cellSize * 0.72);
          ctx.lineTo(cx0 + cellSize * 0.8, cy0 + cellSize * 0.28);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Grid: every stitch once stitches are big enough to see, and every
    // tenth stitch always (one path each, only over the part in view).
    const _gx0 = _x0 * cellSize,
      _gx1 = _x1 * cellSize,
      _gy0 = _y0 * cellSize,
      _gy1 = _y1 * cellSize;
    if (cellSize >= 6) {
      ctx.strokeStyle = "rgba(0,0,0,0.15)";
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let x = _x0; x <= _x1; x++) {
        ctx.moveTo(x * cellSize + 0.5, _gy0);
        ctx.lineTo(x * cellSize + 0.5, _gy1);
      }
      for (let y = _y0; y <= _y1; y++) {
        ctx.moveTo(_gx0, y * cellSize + 0.5);
        ctx.lineTo(_gx1, y * cellSize + 0.5);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(_x0 / 10) * 10; x <= _x1; x += 10) {
      ctx.moveTo(x * cellSize + 0.5, _gy0);
      ctx.lineTo(x * cellSize + 0.5, _gy1);
    }
    for (let y = Math.ceil(_y0 / 10) * 10; y <= _y1; y += 10) {
      ctx.moveTo(_gx0, y * cellSize + 0.5);
      ctx.lineTo(_gx1, y * cellSize + 0.5);
    }
    ctx.stroke();

    // Non-rectangular canvas outline (display only -- not charted into cells).
    if (canvasShape && canvasShape !== "rectangle" && canvasWidthInches && canvasHeightInches) {
      drawShapeOutline(ctx, canvasShape, 0, 0, w, h, canvasWidthInches, canvasHeightInches);
    }

    // background-mode per-stitch selection
    if (mode === "background" && selection.size > 0) {
      ctx.fillStyle = "rgba(255, 215, 0, 0.45)";
      for (const idx of selection) {
        const x = idx % chart.width;
        const y = Math.floor(idx / chart.width);
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }
    // Gaps the chart marks as background but that aren't chosen: pink, so
    // none is missed.
    if (mode === "background" && bgGaps.known && selection.size > 0) {
      ctx.fillStyle = "rgba(219, 39, 119, 0.5)";
      for (const piece of [...bgGaps.gaps, ...bgGaps.specks]) {
        for (const idx of piece) {
          if (selection.has(idx)) continue;
          ctx.fillRect((idx % chart.width) * cellSize, Math.floor(idx / chart.width) * cellSize, cellSize, cellSize);
        }
      }
    }
    if (mode === "background" && coverCodes.size > 0) {
      const hexById = new Map<string, string>();
      for (const p of chart.palette) hexById.set(p.id, p.hex);
      ctx.save();
      ctx.globalAlpha = 0.6;
      for (const [idx, code] of coverCodes) {
        const hex = hexById.get(code);
        if (!hex) continue;
        ctx.fillStyle = hex;
        ctx.fillRect((idx % chart.width) * cellSize, Math.floor(idx / chart.width) * cellSize, cellSize, cellSize);
      }
      ctx.restore();
    }

    // tile-fill-mode flood-selected region
    if (mode === "tileFill" && tileFillSelection.size > 0) {
      ctx.fillStyle = "rgba(139, 92, 246, 0.35)"; // violet -- distinct from background mode's gold
      for (const idx of tileFillSelection) {
        const x = idx % chart.width;
        const y = Math.floor(idx / chart.width);
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }

    // lasso-mode finalized selection
    if (mode === "lasso" && lassoSelection.size > 0) {
      ctx.fillStyle = "rgba(6, 182, 212, 0.35)"; // cyan -- distinct from every other mode's highlight colour
      for (const idx of lassoSelection) {
        const x = idx % chart.width;
        const y = Math.floor(idx / chart.width);
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }

    // lasso-mode live freehand trace (while actively dragging)
    if ((mode === "lasso" || mode === "background") && lassoDragPoints.length > 1) {
      ctx.strokeStyle = mode === "lasso" ? "rgba(6, 182, 212, 0.9)" : "rgba(107, 30, 46, 0.95)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(lassoDragPoints[0].x * cellSize, lassoDragPoints[0].y * cellSize);
      for (let i = 1; i < lassoDragPoints.length; i++) {
        ctx.lineTo(lassoDragPoints[i].x * cellSize, lassoDragPoints[i].y * cellSize);
      }
      // Also show the implied closing edge back to the start point, since
      // that's the edge rasterizeLassoSelection actually uses to close the
      // polygon -- what you see while dragging should match what you get.
      ctx.lineTo(lassoDragPoints[0].x * cellSize, lassoDragPoints[0].y * cellSize);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // paint-mode brush footprint preview
    if (mode === "paint" && paintHoverCell) {
      const footprint = brushCells(
        paintHoverCell.x,
        paintHoverCell.y,
        brushSize,
        chart.width,
        chart.height,
        brushShape,
      );
      ctx.save();
      ctx.strokeStyle = "rgba(59, 130, 246, 0.9)";
      ctx.lineWidth = 1.5;
      for (const c of footprint) {
        ctx.strokeRect(c.x * cellSize + 1, c.y * cellSize + 1, cellSize - 2, cellSize - 2);
      }
      ctx.restore();
    }

    // cleanup-mode confetti preview -- current spot bold red, pending spots
    // faint orange, kept spots muted grey.
    if (mode === "cleanup" && confettiPreview.length > 0) {
      ctx.save();
      confettiPreview.forEach((region, i) => {
        const isCurrent = i === confettiReviewIdx;
        const isKept = confettiSkipped.has(i);
        ctx.fillStyle = isCurrent
          ? "rgba(220, 38, 38, 0.45)"
          : isKept
            ? "rgba(107, 114, 128, 0.18)"
            : "rgba(234, 88, 12, 0.20)";
        ctx.strokeStyle = isCurrent
          ? "rgba(220, 38, 38, 0.95)"
          : isKept
            ? "rgba(107, 114, 128, 0.55)"
            : "rgba(234, 88, 12, 0.5)";
        ctx.lineWidth = isCurrent ? 2.5 : 1;
        for (const idxCell of region.cells) {
          const x = idxCell % chart.width;
          const y = Math.floor(idxCell / chart.width);
          ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
          ctx.strokeRect(x * cellSize + 1, y * cellSize + 1, cellSize - 2, cellSize - 2);
        }
      });
      ctx.restore();
    }

    // shapes-mode live preview -- drawn in the actual selected paint colour
    // (not a placeholder highlight) so what's previewed while dragging
    // matches exactly what commits on release.
    if (mode === "shapes" && shapeStart && shapeEnd && paintColor) {
      const notStitchableIdxPreview = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
      const dims = { width: chart.width, height: chart.height };
      const effectiveThicknessPreview =
        (shapeKind === "rect" || shapeKind === "circle" || shapeKind === "triangle") &&
        rectFillMode === "filled"
          ? 1
          : shapeThickness;
      const previewOpts = {
        thickness: effectiveThicknessPreview,
        cells: pixels,
        sentinel: notStitchableIdxPreview >= 0 ? notStitchableIdxPreview : undefined,
      };
      const previewResult =
        shapeKind === "line"
          ? lineCells(shapeStart, shapeEnd, dims, previewOpts)
          : shapeKind === "circle"
            ? ellipseCells(shapeStart, shapeEnd, dims, rectFillMode, previewOpts)
            : shapeKind === "triangle"
              ? triangleCells(shapeStart, shapeEnd, dims, rectFillMode, previewOpts)
              : rectCells(shapeStart, shapeEnd, dims, rectFillMode, previewOpts);
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = paintColor.hex;
      for (const i of previewResult.cells) {
        const x = i % chart.width;
        const y = Math.floor(i / chart.width);
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
      ctx.restore();
    }

    // motifs-mode: outlines for placed motifs + live drag ghost. Violet
    // stroked outline distinguishes selection from every other mode
    // (Tile Fill uses violet FILL; this is a stroke in a different mode).
    if (mode === "motifs" && placedMotifs && placedMotifs.length > 0) {
      const hexById = new Map<string, string>();
      for (const p of chart.palette) hexById.set(p.id, p.hex);
      ctx.save();
      for (const pm of placedMotifs) {
        const isDragging = motifDrag?.id === pm.id;
        const isSelected = selectedMotifId === pm.id;
        if (!isSelected && !isDragging) continue;
        const drawOffset = isDragging ? motifDrag!.offset : pm.offset;
        // Drag ghost: draw actual motif cells at previewed offset.
        if (isDragging) {
          ctx.globalAlpha = 0.7;
          for (let r = 0; r < pm.height; r++) {
            for (let c = 0; c < pm.width; c++) {
              const code = pm.cells[r]?.[c];
              if (!code || code === motifSentinel) continue;
              const hex = hexById.get(code);
              if (!hex) continue;
              for (let dy = 0; dy < pm.scale; dy++) {
                const y = drawOffset.y + r * pm.scale + dy;
                if (y < 0 || y >= chart.height) continue;
                for (let dx = 0; dx < pm.scale; dx++) {
                  const x = drawOffset.x + c * pm.scale + dx;
                  if (x < 0 || x >= chart.width) continue;
                  ctx.fillStyle = hex;
                  ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
                }
              }
            }
          }
          ctx.globalAlpha = 1;
        }
        // Selection / drag outline.
        const rx = drawOffset.x * cellSize;
        const ry = drawOffset.y * cellSize;
        const rw = pm.width * pm.scale * cellSize;
        const rh = pm.height * pm.scale * cellSize;
        ctx.strokeStyle = "rgba(139, 92, 246, 0.95)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // no-tool peek-select measuring rectangle -- warm amber, distinct from
    // Select (blue), Background (gold), Lasso (cyan) and Tile Fill (violet).
    if (mode === "none" && peekRect) {
      const s = normRect(peekRect);
      const rx = s.c0 * cellSize;
      const ry = s.r0 * cellSize;
      const rw = (s.c1 - s.c0 + 1) * cellSize;
      const rh = (s.r1 - s.r0 + 1) * cellSize;
      ctx.fillStyle = "rgba(217, 119, 6, 0.16)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = "rgba(217, 119, 6, 0.9)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
      ctx.setLineDash([]);
      // Stitch count excluding NOT_STITCHABLE cells (curved canvases).
      let stitchable = 0;
      for (let y = s.r0; y <= s.r1; y++) {
        if (y < 0 || y >= chart.height) continue;
        for (let x = s.c0; x <= s.c1; x++) {
          if (x < 0 || x >= chart.width) continue;
          if (drawPixels[y * chart.width + x] === notStitchableIdx) continue;
          stitchable++;
        }
      }
      const label = `${s.c1 - s.c0 + 1}×${s.r1 - s.r0 + 1} · ${stitchable} st`;
      ctx.font = `${Math.max(11, Math.floor(cellSize * 0.7))}px ui-sans-serif, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width + 10;
      const th = Math.max(16, Math.floor(cellSize * 0.9));
      const lx = peekCursor
        ? Math.max(2, Math.min(w - tw - 2, peekCursor.x + 12))
        : Math.max(2, rx);
      const ly = peekCursor
        ? Math.max(2, Math.min(h - th - 2, peekCursor.y - th - 8))
        : Math.max(2, ry - th - 4);
      ctx.fillStyle = "rgba(180, 83, 9, 0.95)";
      ctx.fillRect(lx, ly, tw, th);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx + tw / 2, ly + th / 2);
    }

    // select-mode rectangle
    if (mode === "select" && selRect) {
      const s = normRect(selRect);
      const rx = s.c0 * cellSize;
      const ry = s.r0 * cellSize;
      const rw = (s.c1 - s.c0 + 1) * cellSize;
      const rh = (s.r1 - s.r0 + 1) * cellSize;
      ctx.fillStyle = "rgba(56, 132, 255, 0.18)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = "rgba(20, 80, 200, 0.95)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
      ctx.setLineDash([]);
    }

    // floating paste layer (movable + resizable)
    if (mode === "select" && floating) {
      // First, repaint the source/origin rect with the background colour so
      // the user sees the move clearing the original location live.
      if (floating.origin && floating.bgEntry) {
        const o = floating.origin;
        ctx.fillStyle = floating.bgEntry.hex;
        if (o.mask) {
          // Lasso lift: only clear cells actually part of the selection,
          // not the whole bounding rectangle.
          for (const relIdx of o.mask) {
            const rr = Math.floor(relIdx / o.w);
            const rc = relIdx % o.w;
            ctx.fillRect((o.col + rc) * cellSize, (o.row + rr) * cellSize, cellSize, cellSize);
          }
        } else {
          ctx.fillRect(o.col * cellSize, o.row * cellSize, o.w * cellSize, o.h * cellSize);
        }
      }
      for (let r = 0; r < floating.h; r++) {
        for (let c = 0; c < floating.w; c++) {
          const R = floating.row + r;
          const C = floating.col + c;
          if (R < 0 || R >= chart.height || C < 0 || C >= chart.width) continue;
          const entry = sampleFloating(floating, r, c);
          if (!entry) continue;
          ctx.fillStyle = entry.hex;
          ctx.fillRect(C * cellSize, R * cellSize, cellSize, cellSize);
        }
      }
      const fx = floating.col * cellSize;
      const fy = floating.row * cellSize;
      const fw = floating.w * cellSize;
      const fh = floating.h * cellSize;
      ctx.strokeStyle = "rgba(20, 160, 80, 0.95)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(fx + 1, fy + 1, fw - 2, fh - 2);
      ctx.setLineDash([]);
      // Live size badge
      const label = `${floating.w}×${floating.h}`;
      ctx.font = `${Math.max(11, Math.floor(cellSize * 0.7))}px ui-sans-serif, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width + 10;
      const th = Math.max(16, Math.floor(cellSize * 0.9));
      const lx = Math.max(2, fx + fw / 2 - tw / 2);
      const ly = Math.max(2, fy - th - 4);
      ctx.fillStyle = "rgba(20, 160, 80, 0.95)";
      ctx.fillRect(lx, ly, tw, th);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx + tw / 2, ly + th / 2);
      // 4 corner handles (touch-friendly)
      const handles = floatingHandles(floating);
      for (const k of ["nw", "ne", "sw", "se"] as const) {
        const b = handles[k];
        ctx.fillStyle = "rgba(20, 160, 80, 1)";
        ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(b.x0 + 0.5, b.y0 + 0.5, b.x1 - b.x0 - 1, b.y1 - b.y0 - 1);
      }
    }

    // Rulers (chart-guides.ts) -- overlay on the top/left edge of the grid.
    if (showGuides) {
      ctx.save();
      const tickBand = Math.max(10, Math.min(16, cellSize * 0.55));
      ctx.font = `${Math.max(8, Math.floor(cellSize * 0.32))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(0, 0, w, tickBand);
      for (const tick of rulerTicks(chart.width)) {
        const x = tick.index * cellSize + cellSize / 2;
        ctx.strokeStyle = "rgba(17,17,17,0.7)";
        ctx.lineWidth = tick.major ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, tick.major ? tickBand : tickBand * 0.5);
        ctx.stroke();
        if (tick.label) {
          ctx.fillStyle = "rgba(17,17,17,0.85)";
          ctx.textAlign = "center";
          ctx.fillText(tick.label, x, 1);
        }
      }
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(0, 0, tickBand, h);
      for (const tick of rulerTicks(chart.height)) {
        const y = tick.index * cellSize + cellSize / 2;
        ctx.strokeStyle = "rgba(17,17,17,0.7)";
        ctx.lineWidth = tick.major ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(tick.major ? tickBand : tickBand * 0.5, y);
        ctx.stroke();
        if (tick.label) {
          ctx.fillStyle = "rgba(17,17,17,0.85)";
          ctx.textAlign = "left";
          ctx.save();
          ctx.translate(1, y);
          ctx.rotate(-Math.PI / 2);
          ctx.fillText(tick.label, 0, 0);
          ctx.restore();
        }
      }
      ctx.restore();

      // Geographic centre mark
      const centre = geographicCenter(chart.width, chart.height);
      const ccx = centre.exactX * cellSize;
      const ccy = centre.exactY * cellSize;
      ctx.save();
      ctx.strokeStyle = "rgba(17,17,17,0.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ccx, ccy, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ccx - 11, ccy);
      ctx.lineTo(ccx - 4, ccy);
      ctx.moveTo(ccx + 4, ccy);
      ctx.lineTo(ccx + 11, ccy);
      ctx.moveTo(ccx, ccy - 11);
      ctx.lineTo(ccx, ccy - 4);
      ctx.moveTo(ccx, ccy + 4);
      ctx.lineTo(ccx, ccy + 11);
      ctx.stroke();
      ctx.restore();
    }

    // Centre guide lines — visible while positioning a floating item OR when
    // the Guides toggle is on.
    if (floating || showGuides) {
      const guideLines = centerLines(chart.width, chart.height);
      const cx = guideLines.vertical * cellSize;
      const cy = guideLines.horizontal * cellSize;
      ctx.strokeStyle = "rgba(245, 158, 11, 0.7)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx + 0.5, 0);
      ctx.lineTo(cx + 0.5, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, cy + 0.5);
      ctx.lineTo(w, cy + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);

    }

    // Smart guides while dragging a motif or a pasted piece: snapped to the
    // canvas centre (a line through it each way) and to other motifs' edges
    // and middles (a line spanning both), as in PowerPoint.
    {
      let box: AlignBox | null = null;
      let exceptId: string | undefined;
      if (mode === "motifs" && motifDrag) {
        const pm = placedMotifs?.find((m) => m.id === motifDrag.id);
        if (pm) {
          box = { x: motifDrag.offset.x, y: motifDrag.offset.y, w: pm.width * pm.scale, h: pm.height * pm.scale };
          exceptId = pm.id;
        }
      } else if (mode === "select" && floating && floatDragRef.current?.kind === "move") {
        box = { x: floating.col, y: floating.row, w: floating.w, h: floating.h };
      }
      if (box) {
        const others = (placedMotifs ?? [])
          .filter((pm) => pm.id !== exceptId)
          .map((pm) => ({ x: pm.offset.x, y: pm.offset.y, w: pm.width * pm.scale, h: pm.height * pm.scale }));
        const { guides } = alignBox(box, others, chart.width, chart.height, 0);
        drawAlignGuides(ctx, guides, cellSize);
      }
    }

    // Stitching mode: row and column numbers in strips above and to the left
    // of the chart (outside it, so no stitch is hidden), every 10 stitches
    // with a tick at 5, kept in step with the chart as it moves.
    const rc = rulerRef.current;
    if (stitching && rc) {
      const left = RULER_LEFT,
        top = RULER_TOP;
      const rw = vw + left,
        rh = vh + top;
      if (rc.width !== Math.round(rw * dpr) || rc.height !== Math.round(rh * dpr)) {
        rc.width = Math.round(rw * dpr);
        rc.height = Math.round(rh * dpr);
        rc.style.width = `${rw}px`;
        rc.style.height = `${rh}px`;
      }
      const rx = rc.getContext("2d");
      if (rx) {
        rx.setTransform(dpr, 0, 0, dpr, 0, 0);
        rx.clearRect(0, 0, rw, rh);
        rx.fillStyle = "#3f3f46";
        rx.strokeStyle = "#71717a";
        rx.lineWidth = 1;
        rx.font = "10px system-ui, sans-serif";
        rx.textBaseline = "middle";
        rx.beginPath();
        rx.textAlign = "center";
        for (let n = Math.max(5, Math.ceil(_x0 / 5) * 5); n <= _x1; n += 5) {
          const sx = left + n * cellSize - sl;
          if (sx < left || sx > rw) continue;
          rx.moveTo(sx + 0.5, n % 10 === 0 ? 9 : 12);
          rx.lineTo(sx + 0.5, top);
          if (n % 10 === 0) rx.fillText(String(n), sx, 6);
        }
        rx.textAlign = "right";
        for (let n = Math.max(5, Math.ceil(_y0 / 5) * 5); n <= _y1; n += 5) {
          const sy = top + n * cellSize - st;
          if (sy < top || sy > rh) continue;
          rx.moveTo(n % 10 === 0 ? left - 6 : left - 3, sy + 0.5);
          rx.lineTo(left, sy + 0.5);
          if (n % 10 === 0) rx.fillText(String(n), left - 7, sy);
        }
        rx.stroke();
        if (keeperRow != null) {
          // The keeper's row number, so you always know which row you're on.
          const sy = top + (keeperRow + 0.5) * cellSize - st;
          if (sy > top && sy < rh) {
            rx.fillStyle = "rgba(202, 138, 4, 1)";
            rx.fillRect(0, sy - 7, left, 14);
            rx.fillStyle = "#fff";
            rx.textAlign = "center";
            rx.fillText(String(keeperRow + 1), left / 2, sy);
          }
        }
      }
    }
  };
  useEffect(() => {
    drawRef.current?.();
  }, [
    chart,
    drawPixels,
    drawPalette,
    selection,
    selRect,
    mode,
    cellSize,
    floating,
    canvasShape,
    canvasWidthInches,
    canvasHeightInches,
    progress,
    codeGrid,
    tileFillSelection,
    lassoSelection,
    lassoDragPoints,
    bgGaps,
    viewMode,
    paletteLike,
    resolvedSymbols,
    notStitchableIdx,
    confettiPreview,
    showGuides,
    paintHoverCell,
    brushSize,
    brushShape,
    shapeStart,
    shapeEnd,
    shapeKind,
    rectFillMode,
    shapeThickness,
    paintColor,
    placedMotifs,
    coverCodes,
    selectedMotifId,
    motifDrag,
    motifSentinel,
    confettiReviewIdx,
    confettiSkipped,
    viewportSize,
    highlightIdx,
    mirrorPaint,
    symmetry,
    stitchLayer,
    showStitchTexture,
    areaBrushTick,
    stitching,
    keeperRow,
    traceTick,
    traceOpacity,
    lineDraft,
    lineColor,
  ]);

  const canEdit = !!palette && !!onChange && palette.length > 0;

  const cellFromEvent = (e: React.PointerEvent<HTMLElement>) => {
    const pt = chartPoint(e);
    const x = Math.floor(pt.x / cellSize);
    const y = Math.floor(pt.y / cellSize);
    if (x < 0 || y < 0 || x >= chart.width || y >= chart.height) return null;
    return { x, y, idx: y * chart.width + x };
  };

  const stitchSummary = useMemo(() => {
    if (!stitchLayer) return [];
    const counts = new Array(stitchLayer.kinds.length + 1).fill(0);
    for (const v of stitchLayer.cells) counts[v]++;
    return stitchLayer.kinds
      .map((id, k) => ({ id, name: STITCH_BY_ID.get(id)?.name ?? id, count: counts[k + 1] }))
      .filter((r) => r.count > 0);
  }, [stitchLayer]);
  const nearPairs = useMemo(() => {
    if (!mergeOpen) return [];
    return findNearPairs({
      pixels,
      width: chart.width,
      height: chart.height,
      hexes: chart.palette.map((p) =>
        !p || p.id === NOT_STITCHABLE || isBackground(p) ? null : p.hex,
      ),
      limit: SIMILARITY[similarity],
    });
  }, [mergeOpen, similarity, pixels, chart.palette, chart.width, chart.height]);
  /** Every stitch of colour `idx` becomes background (B). Joins the existing
   *  background if there is one; otherwise this colour becomes it, stitched
   *  in the same thread. */
  const makeBackground = (idx: number) => {
    if (!canEdit) return;
    const entry = chart.palette[idx];
    if (!entry || isBackground(entry) || entry.id === NOT_STITCHABLE) return;
    // A filled background (Bargello, stripes, gingham, a plain thread):
    // these stitches join it, continuing the pattern in step with the rest.
    const bgFill = chart.backgroundFill ?? bgFillRef.current ?? backgroundFillFromChart(chart);
    if (onMakeBackground?.(entry.id, bgFill ?? null)) {
      setHighlightIdx(null);
      return;
    }
    if (bgFill) {
      const mask = new Set<number>();
      for (let i = 0; i < pixels.length; i++) if (pixels[i] === idx) mask.add(i);
      setHighlightIdx(null);
      commit(applyBackgroundFill(chart, mask, bgFill));
      return;
    }
    const bgIdx = chart.palette.findIndex((p) => isBackground(p));
    if (bgIdx >= 0) {
      mergeColours(bgIdx, idx);
      return;
    }
    const bgEntry = backgroundEntry({ code: entry.id, name: entry.name ?? entry.id, family: entry.family ?? "Other", hex: entry.hex });
    setHighlightIdx(null);
    commit({ ...chart, palette: chart.palette.map((p, i) => (i === idx ? bgEntry : p)) });
  };
  /** Every stitch of `drop` becomes `keep`. */
  const mergeColours = (keep: number, drop: number) => {
    if (!canEdit) return;
    const px = new Uint16Array(pixels);
    for (let i = 0; i < px.length; i++) if (px[i] === drop) px[i] = keep;
    setHighlightIdx(null);
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, chart.palette, px) });
  };
  const clearStitchKind = (id: string) => {
    if (!stitchLayer) return;
    const v = stitchLayer.kinds.indexOf(id) + 1;
    const idxs: number[] = [];
    stitchLayer.cells.forEach((c, i) => {
      if (c === v) idxs.push(i);
    });
    applyStitchTo(idxs, "tent");
  };

  // ── Area brush (Stitches brush, Tidy brush) ─────────────────────────────────
  const addToAreaBrush = (cell: { x: number; y: number }, size: number) => {
    const set = areaBrushRef.current.cells;
    for (const b of brushCells(cell.x, cell.y, size, chart.width, chart.height, "round")) {
      const i = b.y * chart.width + b.x;
      if (pixels[i] !== notStitchableIdx) set.add(i);
    }
    drawRef.current?.();
  };
  const startAreaBrush = (
    e: React.PointerEvent<HTMLElement>,
    cell: { x: number; y: number },
    size: number,
  ) => {
    areaBrushRef.current = { active: true, cells: new Set() };
    addToAreaBrush(cell, size);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  };
  const applyStitchTo = (idxs: Iterable<number>, id: string) => {
    if (!canEdit) return;
    const list = [...idxs].filter((i) => pixels[i] !== notStitchableIdx);
    if (!list.length) return;
    commit({
      ...chart,
      stitchLayer: applyStitch(chart.stitchLayer, chart.width, chart.height, list, id),
    });
  };
  const tidyBrushed = (area: Set<number>) => {
    if (!canEdit || area.size === 0) return;
    const res = tidyArea({
      pixels,
      width: chart.width,
      height: chart.height,
      hexes: chart.palette.map((p) => p?.hex ?? "#000000"),
      area,
      maxSize: confettiMaxSize,
      strength: tidyStrength,
      sentinel: notStitchableIdx,
    });
    if (res.changed > 0) {
      commit({
        ...chart,
        ...rebuildChart(chart.width, chart.height, chart.palette.slice(), res.pixels),
      });
      setTidyMessage(`Tidied ${res.changed} stitch${res.changed === 1 ? "" : "es"}.`);
    } else {
      setTidyMessage(
        tidyStrength === "gentle"
          ? "Nothing to tidy there. The specks are strong contrast (kept as detail) or larger than the size limit; try Strong for more."
          : "Nothing to tidy there. What's left is strong-contrast detail or larger than the size limit.",
      );
    }
  };

  // ── Paint helpers ──────────────────────────────────────────────────────────
  const paintIdxInLive = (
    base: { pixels: Uint16Array; palette: ChartPaletteEntry[] },
    idx: number,
    color: ThreadColor,
  ) => {
    let cIdx = base.palette.findIndex((p) => p.id === color.code);
    let nextPal = base.palette;
    if (cIdx < 0) {
      nextPal = base.palette.slice();
      nextPal.push(threadToEntry(color));
      cIdx = nextPal.length - 1;
    }
    if (base.pixels[idx] === cIdx && nextPal === base.palette) return base;
    const nextPx = new Uint16Array(base.pixels);
    nextPx[idx] = cIdx;
    return { pixels: nextPx, palette: nextPal };
  };

  // Paint many stitches in one copy of the grid (a per-stitch copy made long
  // strokes lag on larger charts). With mirror on, each stitch's mirror
  // image across the chart's vertical centre line is painted too.
  const withMirror = (idxs: number[]): number[] => {
    if (symmetry === "off") return idxs;
    const W = chart.width,
      H = chart.height;
    const out = new Set(idxs);
    const at = (x: number, y: number) => {
      if (x >= 0 && y >= 0 && x < W && y < H) out.add(y * W + x);
    };
    for (const i of idxs) {
      const x = i % W,
        y = (i / W) | 0;
      if (symmetry === "lr" || symmetry === "four") at(W - 1 - x, y);
      if (symmetry === "tb" || symmetry === "four") at(x, H - 1 - y);
      if (symmetry === "four") at(W - 1 - x, H - 1 - y);
      if (symmetry === "rot") {
        at(W - 1 - x, H - 1 - y);
        if (W === H) {
          at(W - 1 - y, x);
          at(y, H - 1 - x);
        }
      }
    }
    return [...out];
  };
  const paintCellsInLive = (
    base: { pixels: Uint16Array; palette: ChartPaletteEntry[] },
    idxs: number[],
    color: ThreadColor,
    asEntry?: ChartPaletteEntry,
    mirror = true,
  ) => {
    const entryToUse = asEntry ?? threadToEntry(color);
    let cIdx = base.palette.findIndex((p) => p.id === entryToUse.id);
    let nextPal = base.palette;
    if (cIdx < 0) {
      nextPal = base.palette.slice();
      nextPal.push(entryToUse);
      cIdx = nextPal.length - 1;
    }
    const todo = (mirror ? withMirror(idxs) : idxs).filter(
      (i) => base.pixels[i] !== cIdx && chart.palette[pixels[i]]?.id !== NOT_STITCHABLE,
    );
    if (!todo.length && nextPal === base.palette) return base;
    const nextPx = new Uint16Array(base.pixels);
    for (const i of todo) nextPx[i] = cIdx;
    return { pixels: nextPx, palette: nextPal };
  };

  const traceLineCells = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    gridW: number,
  ): number[] => {
    const out: number[] = [];
    let x = x0,
      y = y0;
    const dx = Math.abs(x1 - x0),
      dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1,
      sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      out.push(y * gridW + x);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
    return out;
  };

  // Topmost placed motif with a non-transparent cell at (x, y). Iterates the
  // array back-to-front because later entries render on top (same order
  // buildOverlayLayers pushes them in). Uses cellAtPoint from layer-model so
  // hit-testing and rendering are provably driven by the same math.
  // Boxes of the placed motifs (in stitches) for alignment guides.
  const motifBoxes = (exceptId?: string): AlignBox[] =>
    (placedMotifs ?? [])
      .filter((pm) => pm.id !== exceptId)
      .map((pm) => ({ x: pm.offset.x, y: pm.offset.y, w: pm.width * pm.scale, h: pm.height * pm.scale }));

  // What a finger on the chart picks up. Thin lettering and spindly claws
  // are hard to land on exactly, so: the selected item can be dragged from
  // anywhere in its box; then a stitch of any item (topmost first); then the
  // smallest item whose box (with a stitch to spare) holds the finger.
  const motifAtCell = (x: number, y: number): PlacedMotifView | null => {
    if (!placedMotifs) return null;
    const inBox = (pm: PlacedMotifView, pad: number) =>
      x >= pm.offset.x - pad && y >= pm.offset.y - pad &&
      x < pm.offset.x + pm.width * pm.scale + pad && y < pm.offset.y + pm.height * pm.scale + pad;
    const selected = selectedMotifId ? placedMotifs.find((m) => m.id === selectedMotifId) : undefined;
    if (selected && inBox(selected, 1)) return selected;
    for (let i = placedMotifs.length - 1; i >= 0; i--) {
      const pm = placedMotifs[i];
      const asLayer = { ...pm, kind: "motif" } as unknown as LayerModelLayer;
      const cell = cellAtPoint(asLayer, x, y);
      if (cell !== null && cell !== motifSentinel) return pm;
    }
    let best: PlacedMotifView | null = null, area = Infinity;
    for (let i = placedMotifs.length - 1; i >= 0; i--) {
      const pm = placedMotifs[i];
      const a = pm.width * pm.scale * pm.height * pm.scale;
      if (inBox(pm, 1) && a < area) { best = pm; area = a; }
    }
    return best;
  };

  // ── Pointer handlers ───────────────────────────────────────────────────────
  const onLongPress = (cell: { x: number; y: number; idx: number }) => {
    try {
      navigator.vibrate?.(12);
    } catch {
      /* not supported */
    }
    const entry = chart.palette[pixels[cell.idx]];
    if (!entry || entry.id === NOT_STITCHABLE) return;
    if (mode === "paint") {
      // Drop the one-stitch stroke the press began, then pick the colour.
      liveRef.current = null;
      setLive(null);
      paintRef.current.active = false;
      const chip = colourChips.find(
        (c) => c.colour.code === entry.id || c.colour.code === threadCodeOf(entry),
      );
      if (chip) choosePaint(chip.colour);
      setPaintTool("brush");
      return;
    }
    if (mode === "progress" && progress && onProgressChange) {
      // Mark (or unmark) the whole patch of this colour, as the press's own
      // first tap did for the one stitch.
      const done = progressDragRef.current.add;
      progressDragRef.current.active = false;
      const region = regionAt(
        { cells: pixels, width: chart.width, height: chart.height },
        cell.x,
        cell.y,
        {},
      );
      const next = progress.map((row) => row.slice());
      for (const i of region) next[(i / chart.width) | 0][i % chart.width] = done;
      onProgressChange(next);
      return;
    }
    if (mode === "none") {
      panRef.current = null;
      setHighlightIdx((h) => (h === pixels[cell.idx] ? null : pixels[cell.idx]));
    }
  };

  /** Nearest canvas hole to the pointer, or null off the chart. */
  const holeFromEvent = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const pt = chartPoint(e);
    const hx = Math.round(pt.x / cellSize), hy = Math.round(pt.y / cellSize);
    if (hx < 0 || hy < 0 || hx > chart.width || hy > chart.height) return null;
    return [hx, hy];
  };
  const finishLine = (pts: number[] | null = lineDraft) => {
    setLineDraft(null);
    if (!pts || pts.length < 4 || !lineColor || !canEdit) return;
    const line: ChartLine = { id: lineColor.code, name: lineColor.name, hex: lineColor.hex, pts };
    commit({ ...chart, lines: [...(chart.lines ?? []), line] });
  };
  const eraseLineAt = (hx: number, hy: number) => {
    const lines = chart.lines ?? [];
    let best = -1, bestD = 0.75;
    lines.forEach((ln, li) => {
      for (let k = 0; k + 3 < ln.pts.length; k += 2) {
        const [x1, y1, x2, y2] = ln.pts.slice(k, k + 4);
        const dx = x2 - x1, dy = y2 - y1;
        const t = Math.max(0, Math.min(1, ((hx - x1) * dx + (hy - y1) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(hx - (x1 + t * dx), hy - (y1 + t * dy));
        if (d < bestD) { bestD = d; best = li; }
      }
    });
    if (best >= 0) commit({ ...chart, lines: lines.filter((_, i) => i !== best) });
  };

  /** Background tool: a tap on stitch `idx`. */
  const tapBackgroundArea = (idx: number) => {
    // One tap takes the whole touching area of that colour (with symmetry,
    // each mirror image's area too); a second tap on it lets it go.
    // A Bargello stitch: the whole Bargello area it belongs to, whatever
    // its colours, with the pattern panel set to the pattern and threads it
    // uses, so the pattern can be changed again at any time (Delaney,
    // 10 Dec 2026).
    const kindAt = stitchLayer?.cells[idx] ?? 0;
    if (kindAt && isBargelloStitch(stitchLayer!.kinds[kindAt - 1])) {
      const area = new Set<number>([idx]);
      const stack = [idx];
      const W = chart.width, H = chart.height;
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % W, y = (i / W) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
          if (j < 0 || area.has(j) || stitchLayer!.cells[j] !== kindAt) continue;
          area.add(j);
          stack.push(j);
        }
      }
      const add = !selection.has(idx);
      setSelection((prev) => {
        const next = new Set(prev);
        for (const i of area) if (bgAllowed(i)) { if (add) next.add(i); else next.delete(i); }
        return next;
      });
      if (add) loadBargelloIntoPanel();
      return;
    }
    const notStitchableBg = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
    const area = new Set<number>();
    for (const seed of withMirror([idx])) {
      if (area.has(seed)) continue;
      const region = coverCodes.size
        ? visibleAreaAt(pixels, chart.width, chart.height, seed, coverCodes, notStitchableBg)
        : regionAt(
            { cells: pixels, width: chart.width, height: chart.height },
            seed % chart.width,
            (seed / chart.width) | 0,
            notStitchableBg >= 0 ? { sentinel: notStitchableBg } : {},
          );
      for (const i of region) if (bgAllowed(i)) area.add(i);
    }
    const add = !selection.has(idx);
    setSelection((prev) => {
      const next = new Set(prev);
      for (const i of area) {
        if (add) next.add(i);
        else next.delete(i);
      }
      return next;
    });
  };
  /** The chart as the gap finder reads it. */
  const gapGrid = () => {
    const skip = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
    return {
      pixels, width: chart.width, height: chart.height, palette: chart.palette,
      skip: skip >= 0 ? skip : undefined, allowed: bgMask, covered: coverCodes,
    };
  };
  /** Background tool: a finished press, either a tap or a loop round a gap. */
  const finishBackgroundPress = (pts: LassoPoint[], touch: boolean) => {
    const first = pts[0];
    const moved = Math.max(...pts.map((p) => Math.hypot(p.x - first.x, p.y - first.y))) * cellSize;
    if (moved < (touch ? 12 : 5)) {
      const seed = Math.floor(first.y) * chart.width + Math.floor(first.x);
      // A fingertip is about 16 pixels from its middle to its edge.
      tapBackgroundArea(snapToGap(gapGrid(), seed, (touch ? 16 : 5) / cellSize));
      return;
    }
    const loop = new Set(withMirror([...rasterizeLassoSelection(pts, chart.width, chart.height)]));
    const got = circledArea(gapGrid(), loop, selection);
    if (!got) return;
    const cells = new Set(got.cells);
    if (got.whole && coverCodes.size) {
      // As with a tap, the colour also runs under the motif beside the gap.
      const skip = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
      const done = new Set<number>();
      for (const seed of got.cells) {
        if (done.has(seed)) continue;
        for (const i of visibleAreaAt(pixels, chart.width, chart.height, seed, coverCodes, skip)) {
          done.add(i);
          if (bgAllowed(i)) cells.add(i);
        }
      }
    }
    setSelection((prev) => {
      const next = new Set(prev);
      for (const i of cells) if (got.add) next.add(i); else next.delete(i);
      return next;
    });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // Pinch-zoom tracking happens BEFORE any mode-specific logic, and for
    // EVERY pointer (even when mode === "none", so pinch-zoom works while
    // just viewing the chart too -- the zoom controls themselves aren't
    // gated behind an editing mode either). Record this pointer regardless.
    {
      stopInertia();
      // A new gesture's first finger: forget any pointer whose "up" was lost
      // (an interrupted gesture must never leave the chart thinking a finger
      // is still down).
      if (e.isPrimary) activePointersRef.current.clear();
      activePointersRef.current.set(e.pointerId, windowPoint(e));
      cancelLongPress();
      if (e.pointerType === "touch" && e.isPrimary) {
        const lpCell = cellFromEvent(e);
        if (lpCell) {
          longPressRef.current = {
            x: e.clientX,
            y: e.clientY,
            timer: window.setTimeout(() => {
              longPressRef.current = null;
              onLongPress(lpCell);
            }, 450),
          };
        }
      }
      if (activePointersRef.current.size === 2) {
        cancelLongPress();
        // Second finger just landed -- cancel any single-pointer gesture
        // already in flight so it can't be corrupted by this new pointer,
        // then start pinch tracking.
        bgDragRef.current.active = false;
        progressDragRef.current.active = false;
        paintRef.current.active = false;
        paintRef.current.lastIdx = null;
        setLive(null);
        liveRef.current = null;
        selectRef.current.active = false;
        floatDragRef.current = null;
        lassoDragRef.current = { active: false, points: [] };
        setLassoDragPoints([]);
        panRef.current = null;
        peekRef.current.active = false;
        setPeekRect(null);
        setShapeStart(null);
        setShapeEnd(null);
        shapeDragRef.current.active = false;
        areaBrushRef.current = { active: false, cells: new Set() };
        const pts = Array.from(activePointersRef.current.values());
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const sc = scrollRef.current!;
        pinchRef.current = {
          initialDist: pointerDistance(pts[0], pts[1]),
          initialZoom: zoom,
          // The stitch under the fingers stays under them: pinching zooms
          // about it and moving both fingers pans.
          anchor: { x: (sc.scrollLeft + mid.x) / cellSize, y: (sc.scrollTop + mid.y) / cellSize },
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
        return;
      }
      if (activePointersRef.current.size > 2) {
        // Third+ finger -- ignore entirely, keep pinching with the first two.
        return;
      }
    }

    // A mouse or pen has no hold: Option-click (Alt-click) does what holding
    // a stitch does on a touch screen (pick its colour, mark its whole
    // patch, or show only its colour).
    if (e.pointerType !== "touch" && e.altKey && e.button === 0 && (mode === "none" || mode === "paint" || mode === "progress")) {
      const c = cellFromEvent(e);
      if (c) {
        if (mode === "progress") progressDragRef.current = { add: !(progress?.[c.y]?.[c.x] ?? false), active: false };
        onLongPress(c);
        return;
      }
    }
    if (mode === "none") {
      // Peek select -- drag to measure, nothing is written to the chart.
      // Touch-only: skip this entirely so a single-finger touch swipe with
      // no tool selected falls through to native scroll instead of being
      // captured for measuring. Peek-select remains fully available for
      // mouse/pen, where there's no scroll-vs-measure conflict.
      if (e.pointerType === "touch") {
        // One finger moves the chart (with a little momentum on release).
        panRef.current = {
          x: e.clientX,
          y: e.clientY,
          vx: 0,
          vy: 0,
          t: performance.now(),
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
        return;
      }
      const peekCell = cellFromEvent(e);
      if (!peekCell) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      peekRef.current = { active: true, r0: peekCell.y, c0: peekCell.x };
      setPeekRect({ r0: peekCell.y, c0: peekCell.x, r1: peekCell.y, c1: peekCell.x });
      setPeekCursor(chartPoint(e));
      return;
    }
    const cell = cellFromEvent(e);
    if (!cell) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (mode === "background" && bgSelectBy === "area") {
      // Settled when the finger lifts: a tap takes an area, a loop takes the
      // gap inside it (and a pinch takes nothing).
      const at = chartPoint(e);
      lassoDragRef.current = { active: true, points: [{ x: at.x / cellSize, y: at.y / cellSize }] };
      return;
    }
    if (mode === "background") {
      const add = !selection.has(cell.idx);
      bgDragRef.current = { add, active: true };
      if (!bgAllowed(cell.idx)) return;
      setSelection((prev) => {
        const next = new Set(prev);
        if (add) next.add(cell.idx);
        else next.delete(cell.idx);
        return next;
      });
      return;
    }
    if (mode === "lasso") {
      const cpt = chartPoint(e);
      const px = cpt.x / cellSize;
      const py = cpt.y / cellSize;
      lassoDragRef.current = { active: true, points: [{ x: px, y: py }] };
      setLassoDragPoints([{ x: px, y: py }]);
      setLassoSelection(new Set());
      return;
    }
    if (mode === "paint" && paintTool === "pick") {
      // Eyedropper: take the colour of the tapped stitch, then back to the brush.
      const entry = chart.palette[pixels[cell.idx]];
      const chip = entry
        ? colourChips.find(
            (c) => c.colour.code === entry.id || c.colour.code === threadCodeOf(entry),
          )
        : undefined;
      if (chip) choosePaint(chip.colour);
      setPaintTool("brush");
      return;
    }
    if (mode === "paint" && paintTool === "fill") {
      // Fill: every touching stitch of the tapped colour, one undo step.
      if (!paintColor) return;
      const notStitchableFill = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
      // With symmetry on, each mirror image of the tapped stitch fills its
      // own area (not the mirror image of this area, which may cross other
      // colours on a design that isn't symmetrical).
      const regionSet = new Set<number>();
      for (const seed of withMirror([cell.idx])) {
        if (regionSet.has(seed)) continue;
        for (const i of regionAt(
          { cells: pixels, width: chart.width, height: chart.height },
          seed % chart.width,
          (seed / chart.width) | 0,
          notStitchableFill >= 0 ? { sentinel: notStitchableFill } : {},
        ))
          regionSet.add(i);
      }
      const region = [...regionSet];
      // Filling the background sets the background's colour: it stays "B".
      const fillEntry = isBackground(chart.palette[pixels[cell.idx]])
        ? backgroundEntry(paintColor)
        : undefined;
      const next = paintCellsInLive(
        { pixels: new Uint16Array(pixels), palette: chart.palette.slice() },
        region,
        paintColor,
        fillEntry,
        false,
      );
      if (next.pixels !== pixels)
        commit({ ...chart, ...rebuildChart(chart.width, chart.height, next.palette, next.pixels) });
      return;
    }
    if (mode === "paint") {
      if (!paintColor && !paintCountOnly) return;
      const footprint = brushCells(
        cell.x,
        cell.y,
        brushSize,
        chart.width,
        chart.height,
        brushShape,
      );
      const footprintIdxs = footprint.map((c) => c.y * chart.width + c.x);
      paintRef.current.touched = new Set(footprintIdxs);
      setPaintStrokeCount(paintRef.current.touched.size);
      if (paintCountOnly) {
        paintRef.current.active = true;
        paintRef.current.lastIdx = cell.idx;
        paintRef.current.startChart = null;
        return;
      }
      const base = live ?? {
        pixels: new Uint16Array(pixels),
        palette: chart.palette.slice(),
      };
      const started = paintCellsInLive(base, footprintIdxs, paintColor!);
      liveRef.current = started;
      setLive(started);
      paintRef.current.active = true;
      paintRef.current.lastIdx = cell.idx;
      paintRef.current.startChart = chart;
      return;
    }
    if (mode === "lines") {
      if (!canEdit) return;
      const h = holeFromEvent(e);
      if (!h) return;
      if (lineTool === "erase") {
        eraseLineAt(h[0], h[1]);
        return;
      }
      if (!lineColor) return;
      if (!lineDraft) {
        setLineDraft([h[0], h[1]]);
        lineDownRef.current = h;
        return;
      }
      const lx = lineDraft[lineDraft.length - 2], ly = lineDraft[lineDraft.length - 1];
      // Tapping the last hole again finishes the line.
      if (lx === h[0] && ly === h[1]) finishLine();
      else setLineDraft([...lineDraft, h[0], h[1]]);
      return;
    }
    if (mode === "stitches") {
      if (!canEdit) return;
      if (stitchApply === "area") {
        // The whole patch of this colour takes the stitch (or goes back to
        // tent if it already has it).
        const region = regionAt(
          { cells: pixels, width: chart.width, height: chart.height },
          cell.x,
          cell.y,
          notStitchableIdx >= 0 ? { sentinel: notStitchableIdx } : {},
        );
        const kindHere = stitchLayer?.cells[cell.idx]
          ? stitchLayer.kinds[stitchLayer.cells[cell.idx] - 1]
          : "tent";
        applyStitchTo(region, kindHere === stitchChoice ? "tent" : stitchChoice);
        return;
      }
      startAreaBrush(e, cell, stitchBrush);
      return;
    }
    if (mode === "cleanup" && cleanupTool === "brush") {
      if (!canEdit) return;
      setTidyMessage(null);
      startAreaBrush(e, cell, tidyBrush);
      return;
    }
    if (mode === "progress") {
      if (!progress || !onProgressChange) return;
      if (codeGrid[cell.y]?.[cell.x] === NOT_STITCHABLE) return;
      const currentlyDone = progress[cell.y]?.[cell.x] ?? false;
      const add = !currentlyDone;
      progressDragRef.current = { add, active: true };
      onProgressChange(setStitched(progress, cell.x, cell.y, add));
      return;
    }
    if (mode === "tileFill") {
      const notStitchableIdx = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
      const region = regionAt(
        { cells: pixels, width: chart.width, height: chart.height },
        cell.x,
        cell.y,
        notStitchableIdx >= 0 ? { sentinel: notStitchableIdx } : {},
      );
      setTileFillSelection(new Set(region));
      setTileFillJustApplied(false);
      return;
    }
    if (mode === "cleanup") {
      if (!canEdit) return;
      const notStitchableIdx2 = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
      const grid = { cells: pixels, width: chart.width, height: chart.height };
      const single = planSingleRegionCleanup(
        grid,
        cell.x,
        cell.y,
        confettiMaxSize,
        notStitchableIdx2 >= 0 ? { sentinel: notStitchableIdx2 } : {},
      );
      // No-op if the clicked region is too large (a real design area, not
      // confetti -- refuse to touch it rather than guess) or has no
      // determinable surrounding colour. Each click is its own undo step,
      // same granularity as a single Paint tap.
      if (single) {
        const px = new Uint16Array(pixels);
        for (const i of single.changed) px[i] = single.replacement;
        commit({ ...chart, ...rebuildChart(chart.width, chart.height, chart.palette.slice(), px) });
      }
      return;
    }
    if (mode === "shapes") {
      if (!paintColor) return;
      shapeDragRef.current.active = true;
      if (shapeTouchRef.current) shapeTouchRef.current.last = null;
      setShapeStart({ x: cell.x, y: cell.y });
      setShapeEnd({ x: cell.x, y: cell.y });
      return;
    }
    if (mode === "motifs") {
      const hit = motifAtCell(cell.x, cell.y);
      if (hit) {
        setSelectedMotifId(hit.id);
        setMotifDrag({
          id: hit.id,
          startCellX: cell.x,
          startCellY: cell.y,
          origOffset: hit.offset,
          offset: hit.offset,
        });
      } else {
        setSelectedMotifId(null);
      }
      return;
    }
    if (mode === "select") {
      if (floating) {
        const cpt = chartPoint(e);
        const px = cpt.x;
        const py = cpt.y;
        const corner = hitFloatingHandle(floating, px, py);
        if (corner) {
          floatDragRef.current = {
            kind: corner,
            startCellX: cell.x,
            startCellY: cell.y,
            orig: floating,
          };
          return;
        }
        if (isInsideFloating(floating, cell.x, cell.y)) {
          floatDragRef.current = {
            kind: "move",
            startCellX: cell.x,
            startCellY: cell.y,
            orig: floating,
          };
          return;
        }
      }
      selectRef.current = { active: true, r0: cell.y, c0: cell.x };
      setSelRect({ r0: cell.y, c0: cell.x, r1: cell.y, c1: cell.x });
      return;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    // Pinch in progress: update this pointer's tracked position, rescale
    // zoom from the change in distance, and skip every other kind of
    // handling entirely while 2 fingers are down.
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, windowPoint(e));
    }
    if (
      longPressRef.current &&
      Math.hypot(e.clientX - longPressRef.current.x, e.clientY - longPressRef.current.y) > 10
    )
      cancelLongPress();
    if (pinchRef.current && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values()).slice(0, 2);
      const dist = pointerDistance(pts[0], pts[1]);
      const { initialDist, initialZoom, anchor } = pinchRef.current;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      if (initialDist > 0) pinchZoomTo(initialZoom * (dist / initialDist), mid, anchor);
      return;
    }
    if (panRef.current) {
      const pr = panRef.current;
      const now = performance.now();
      const dx = pr.x - e.clientX,
        dy = pr.y - e.clientY;
      const dt = Math.max(1, now - pr.t);
      pr.vx = 0.8 * (dx / dt) + 0.2 * pr.vx;
      pr.vy = 0.8 * (dy / dt) + 0.2 * pr.vy;
      pr.x = e.clientX;
      pr.y = e.clientY;
      pr.t = now;
      panChart(scrollRef.current!, dx, dy);
      return;
    }

    if (mode === "none") {
      // Defensive: touch never starts a peek-select drag (see onPointerDown).
      if (e.pointerType === "touch") return;
      if (!peekRef.current.active) return;
      const peekCell = cellFromEvent(e);
      if (!peekCell) return;
      setPeekCursor(chartPoint(e));
      setPeekRect({
        r0: peekRef.current.r0,
        c0: peekRef.current.c0,
        r1: peekCell.y,
        c1: peekCell.x,
      });
      return;
    }
    const cell = cellFromEvent(e);
    if (!cell) return;

    if (mode === "paint" && e.pointerType !== "touch" && !paintRef.current.active) {
      // Brush footprint preview follows a mouse or pen before a stroke starts
      // (a finger has no hover); only re-rendered when the stitch changes.
      setPaintHoverCell((h) =>
        h && h.x === cell.x && h.y === cell.y ? h : { x: cell.x, y: cell.y },
      );
    }

    if (mode === "background" && bgDragRef.current.active) {
      if (!bgAllowed(cell.idx)) return;
      setSelection((prev) => {
        const had = prev.has(cell.idx);
        if (bgDragRef.current.add ? had : !had) return prev;
        const next = new Set(prev);
        if (bgDragRef.current.add) next.add(cell.idx);
        else next.delete(cell.idx);
        return next;
      });
      return;
    }
    if ((mode === "lasso" || mode === "background") && lassoDragRef.current.active) {
      const cpt = chartPoint(e);
      const px = cpt.x / cellSize;
      const py = cpt.y / cellSize;
      const pts = lassoDragRef.current.points;
      const last = pts[pts.length - 1];
      // Throttle to avoid an unbounded number of points on a slow drag --
      // only record a new point once the pointer has moved a meaningful
      // distance (a quarter of a cell) since the last recorded one.
      if (!last || Math.hypot(px - last.x, py - last.y) > 0.25) {
        const nextPts = [...pts, { x: px, y: py }];
        lassoDragRef.current.points = nextPts;
        setLassoDragPoints(nextPts);
      }
      return;
    }
    if (mode === "paint" && paintRef.current.active) {
      const last = paintRef.current.lastIdx;
      if (last == null) return;
      const lx = last % chart.width;
      const ly = Math.floor(last / chart.width);
      if (lx === cell.x && ly === cell.y) return;
      // Stamp the brush footprint along the stroke once, shared by both the
      // "paint" and "count only" cases -- painting is conditional on the
      // result, but the distinct-cell count is always derived from the same
      // trace, so the two can never disagree about which cells the stroke
      // crossed. brushStroke (brush.ts) supersedes the plain single-cell
      // Bresenham tracer this used before brush-size wiring: at size 1 it's
      // 92-100% cell-for-cell consistent with strict Bresenham (verified),
      // and correctly stamps the full footprint at every step for size > 1.
      const tracedCells = brushStroke(
        lx,
        ly,
        cell.x,
        cell.y,
        brushSize,
        chart.width,
        chart.height,
        brushShape,
      );
      const traced = tracedCells.map((c) => c.y * chart.width + c.x);
      for (const idx of traced) paintRef.current.touched.add(idx);
      if (paintCountOnly) setPaintStrokeCount(paintRef.current.touched.size);
      paintRef.current.lastIdx = cell.idx;
      if (!paintCountOnly && paintColor) {
        const base = liveRef.current ?? {
          pixels: new Uint16Array(pixels),
          palette: chart.palette.slice(),
        };
        liveRef.current = paintCellsInLive(base, traced, paintColor);
        drawRef.current?.();
      }
      return;
    }
    if ((mode === "stitches" || mode === "cleanup") && areaBrushRef.current.active) {
      addToAreaBrush(cell, mode === "stitches" ? stitchBrush : tidyBrush);
      return;
    }
    if (mode === "progress" && progressDragRef.current.active) {
      if (!progress || !onProgressChange) return;
      if (codeGrid[cell.y]?.[cell.x] === NOT_STITCHABLE) return;
      onProgressChange(setStitched(progress, cell.x, cell.y, progressDragRef.current.add));
      return;
    }
    if (mode === "shapes" && shapeDragRef.current.active) {
      setShapeEnd({ x: cell.x, y: cell.y });
      return;
    }
    if (mode === "motifs" && motifDrag) {
      const pm = placedMotifs?.find((m) => m.id === motifDrag.id);
      let x = motifDrag.origOffset.x + (cell.x - motifDrag.startCellX);
      let y = motifDrag.origOffset.y + (cell.y - motifDrag.startCellY);
      if (pm) {
        const snapped = alignBox(
          { x, y, w: pm.width * pm.scale, h: pm.height * pm.scale },
          motifBoxes(pm.id),
          chart.width,
          chart.height,
        ).box;
        x = snapped.x;
        y = snapped.y;
      }
      setMotifDrag((d) => (d ? { ...d, offset: { x, y } } : d));
      return;
    }
    if (mode === "select" && floatDragRef.current) {
      const d = floatDragRef.current;
      if (d.kind === "move") {
        const dr = cell.y - d.startCellY;
        const dc = cell.x - d.startCellX;
        const snapped = alignBox(
          { x: d.orig.col + dc, y: d.orig.row + dr, w: d.orig.w, h: d.orig.h },
          motifBoxes(),
          chart.width,
          chart.height,
        ).box;
        setFloating({ ...d.orig, row: snapped.y, col: snapped.x });
      } else {
        // Corner resize. Anchor = opposite corner of the dragged one.
        const o = d.orig;
        const anchorX = d.kind === "ne" || d.kind === "se" ? o.col : o.col + o.w;
        const anchorY = d.kind === "sw" || d.kind === "se" ? o.row : o.row + o.h;
        // Pointer cell defines the new dragged corner (inclusive).
        const dragX = d.kind === "ne" || d.kind === "se" ? cell.x + 1 : cell.x;
        const dragY = d.kind === "sw" || d.kind === "se" ? cell.y + 1 : cell.y;
        let newW = Math.max(1, Math.abs(dragX - anchorX));
        let newH = Math.max(1, Math.abs(dragY - anchorY));
        if (o.lockAspect !== false) {
          const ratio = o.srcW / o.srcH;
          // Use whichever axis grew more (vs original) to drive the scale.
          const sW = newW / o.srcW;
          const sH = newH / o.srcH;
          const s = Math.max(sW, sH);
          newW = Math.max(1, Math.round(o.srcW * s));
          newH = Math.max(1, Math.round(o.srcH * s));
          // (ratio kept implicit via srcW/srcH)
          void ratio;
        }
        const newCol = d.kind === "ne" || d.kind === "se" ? anchorX : anchorX - newW;
        const newRow = d.kind === "sw" || d.kind === "se" ? anchorY : anchorY - newH;
        setFloating({ ...o, w: newW, h: newH, col: newCol, row: newRow });
      }
      return;
    }
    if (mode === "select" && selectRef.current.active) {
      setSelRect({
        r0: selectRef.current.r0,
        c0: selectRef.current.c0,
        r1: cell.y,
        c1: cell.x,
      });
      return;
    }
  };

  const commitShapeDrag = (endOverride?: { x: number; y: number }) => {
    shapeDragRef.current.active = false;
    if (canEdit && paintColor && shapeStart && (endOverride ?? shapeEnd)) {
      const notStitchableIdxShape = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
      const dims = { width: chart.width, height: chart.height };
      const effectiveThickness =
        (shapeKind === "rect" || shapeKind === "circle" || shapeKind === "triangle") &&
        rectFillMode === "filled"
          ? 1
          : shapeThickness;
      const opts = {
        thickness: effectiveThickness,
        cells: pixels,
        sentinel: notStitchableIdxShape >= 0 ? notStitchableIdxShape : undefined,
      };
      const a: ShapePoint = shapeStart;
      const b: ShapePoint = (endOverride ?? shapeEnd)!;
      const result =
        shapeKind === "line"
          ? lineCells(a, b, dims, opts)
          : shapeKind === "circle"
            ? ellipseCells(a, b, dims, rectFillMode, opts)
            : shapeKind === "triangle"
              ? triangleCells(a, b, dims, rectFillMode, opts)
              : rectCells(a, b, dims, rectFillMode, opts);
      if (result.cells.length > 0) {
        let next: { pixels: Uint16Array; palette: ChartPaletteEntry[] } = {
          pixels: new Uint16Array(pixels),
          palette: chart.palette.slice(),
        };
        next = paintCellsInLive(next, result.cells, paintColor);
        commit({
          ...chart,
          ...rebuildChart(chart.width, chart.height, next.palette, next.pixels),
        });
      }
    }
    setShapeStart(null);
    setShapeEnd(null);
  };
  shapeTouchRef.current = {
    move: (clientX, clientY) => {
      const pt = chartPoint({ clientX, clientY });
      const x = Math.min(chart.width - 1, Math.max(0, Math.floor(pt.x / cellSize)));
      const y = Math.min(chart.height - 1, Math.max(0, Math.floor(pt.y / cellSize)));
      shapeTouchRef.current!.last = { x, y };
      setShapeEnd({ x, y });
    },
    end: () => commitShapeDrag(shapeTouchRef.current?.last ?? undefined),
    last: shapeTouchRef.current?.last ?? null,
  };

  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    activePointersRef.current.delete(e.pointerId);
    cancelLongPress();
    if (activePointersRef.current.size < 2) {
      if (pinchRef.current) endPinchZoom();
      pinchRef.current = null;
      // Deliberately do NOT resume any single-pointer gesture for whichever
      // finger might still be down -- it was already reset when the pinch
      // started, and silently resuming it from wherever it left off risks
      // an unintended paint/select jump. The user just presses again.
    }
    if (panRef.current) {
      const pr = panRef.current;
      panRef.current = null;
      if (performance.now() - pr.t < 80) startInertia(pr.vx, pr.vy);
      return;
    }
    if (mode === "lines" && lineDownRef.current) {
      // Press on one hole and lift on another: a single straight stitch line.
      const down = lineDownRef.current;
      lineDownRef.current = null;
      const h = holeFromEvent(e);
      if (h && lineDraft && lineDraft.length === 2 && (h[0] !== down[0] || h[1] !== down[1]))
        setLineDraft([down[0], down[1], h[0], h[1]]);
      return;
    }
    if (mode === "none") {
      // Leave peekRect + its count on screen until the next drag starts.
      peekRef.current = { active: false, r0: 0, c0: 0 };
      return;
    }
    if (areaBrushRef.current.active) {
      const cells = areaBrushRef.current.cells;
      areaBrushRef.current = { active: false, cells: new Set() };
      if (mode === "stitches") applyStitchTo(cells, stitchChoice);
      else if (mode === "cleanup") tidyBrushed(cells);
      setAreaBrushTick((t) => t + 1);
      return;
    }
    if (mode === "background") {
      bgDragRef.current.active = false;
      if (lassoDragRef.current.active) {
        const pts = lassoDragRef.current.points;
        lassoDragRef.current = { active: false, points: [] };
        setLassoDragPoints([]);
        if (e.type !== "pointercancel" && pts.length) finishBackgroundPress(pts, e.pointerType === "touch");
      }
    } else if (mode === "lasso" && lassoDragRef.current.active) {
      const pts = lassoDragRef.current.points;
      lassoDragRef.current = { active: false, points: [] };
      setLassoDragPoints([]);
      setLassoSelection(rasterizeLassoSelection(pts, chart.width, chart.height));
    } else if (mode === "progress") {
      progressDragRef.current.active = false;
    } else if (mode === "paint" && paintRef.current.active) {
      paintRef.current.active = false;
      paintRef.current.lastIdx = null;
      if (paintCountOnly) {
        // Measuring only -- nothing to commit. Leave paintStrokeCount
        // showing the final tally until the next stroke starts (pointerDown
        // resets it), matching how a measuring tool's last reading persists.
        return;
      }
      // Commit live as a single history entry (vs startChart).
      const start = paintRef.current.startChart;
      const liveSnap = liveRef.current ?? live;
      liveRef.current = null;
      setPaintStrokeCount(paintRef.current.touched.size);
      paintRef.current.startChart = null;
      if (start && liveSnap) {
        const rebuilt: ChartData = {
          ...chart,
          ...rebuildChart(chart.width, chart.height, liveSnap.palette, liveSnap.pixels),
        };
        setLive(null);
        commit(rebuilt, start);
      } else {
        setLive(null);
      }
    } else if (mode === "shapes" && shapeDragRef.current.active) {
      // iPhone Safari may cancel a long finger drag part-way; the shape then
      // keeps following the finger through touch events and commits when
      // the finger lifts (see shapeTouchRef), not at the point of cancel.
      if (e.type === "pointercancel" && e.pointerType === "touch") return;
      commitShapeDrag();
    } else if (mode === "select") {
      selectRef.current.active = false;
      floatDragRef.current = null;
      // Redraw so the alignment guides clear when the drag ends.
      setFloating((f) => (f ? { ...f } : f));
    } else if (mode === "motifs") {
      // Commit ONLY on pointer-up, and only if the offset actually changed --
      // a plain tap-to-select must not trigger a recomposeChart pass.
      if (motifDrag) {
        const moved =
          motifDrag.offset.x !== motifDrag.origOffset.x ||
          motifDrag.offset.y !== motifDrag.origOffset.y;
        if (moved) onMotifMove?.(motifDrag.id, motifDrag.offset);
      }
      setMotifDrag(null);
    }
  };

  const autoSelRef = useRef<Set<number> | null>(null);
  /** Set the fill panel to the Bargello the chart already has. */
  const loadBargelloIntoPanel = () => {
    const read = backgroundFillFromChart(chart);
    if (!read || read.type !== "bargello") return;
    setFillType("bargello");
    setBargelloPatternId(read.patternId);
    setBargelloScale(read.scale ?? 1);
    setBargelloColors(read.colours);
  };
  const selectLikelyBackground = () => {
    // A Bargello background is the whole Bargello area, not one colour line
    // of it; the panel is set to its pattern so it can be changed straight away.
    if (stitchLayer) {
      const sel = new Set<number>();
      stitchLayer.cells.forEach((v, i) => {
        if (v && isBargelloStitch(stitchLayer.kinds[v - 1]) && bgAllowed(i)) sel.add(i);
      });
      if (sel.size) {
        for (const piece of bgGaps.known ? bgGaps.gaps : []) for (const i of piece) sel.add(i);
        autoSelRef.current = sel;
        setSelection(sel);
        loadBargelloIntoPanel();
        return;
      }
    }
    // The main area and every gap the chart knows is background.
    const sel = new Set(bgGaps.main);
    for (const piece of bgGaps.known ? bgGaps.gaps : []) for (const i of piece) sel.add(i);
    autoSelRef.current = sel;
    setSelection(sel);
  };
  // Opening the Background tool starts with the background already chosen,
  // so picking a fill and pressing Apply is all most charts need.
  const bgOpenedRef = useRef(false);
  useEffect(() => {
    if (mode !== "background") {
      bgOpenedRef.current = false;
      return;
    }
    if (bgOpenedRef.current) return;
    bgOpenedRef.current = true;
    if (canEdit && selection.size === 0) selectLikelyBackground();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  // Lettering and motifs lift off when the Background tool opens, which
  // changes the chart; choose the background again on what's now showing.
  useEffect(() => {
    if (mode !== "background" || !canEdit || lastFillRef.current) return;
    if (autoSelRef.current && selection === autoSelRef.current) selectLikelyBackground();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart]);

  // Background-key "tap colour to select all"
  const toggleAllOfColor = (paletteIdx: number) => {
    setSelection((prev) => {
      const next = new Set(prev);
      const allIndexes: number[] = [];
      for (let i = 0; i < pixels.length; i++) {
        if (pixels[i] === paletteIdx && bgAllowed(i)) allIndexes.push(i);
      }
      const allSelected = allIndexes.every((i) => next.has(i));
      if (allSelected) for (const i of allIndexes) next.delete(i);
      else for (const i of allIndexes) next.add(i);
      return next;
    });
  };

  /** Add every stitch of `groups`, or take them all out if all are in. */
  const toggleGaps = (groups: number[][]) => {
    setSelection((prev) => {
      const next = new Set(prev);
      const all = groups.every((p) => p.every((i) => prev.has(i)));
      for (const p of groups) for (const i of p) if (all) next.delete(i); else next.add(i);
      return next;
    });
  };

  // ── Background fill ────────────────────────────────────────────────────────
  const buildFill = (): FillSpec | null => {
    if (fillType === "solid") {
      if (!solidColor) return null;
      return { type: "solid", colours: [solidColor] };
    }
    if (fillType === "stripes") {
      const cols = stripeColors.filter((c): c is ThreadColor => !!c);
      if (cols.length < 2) return null;
      return {
        type: "stripes",
        colours: cols,
        stripeWidth,
        orientation: stripeOrientation,
      };
    }
    if (fillType === "gingham") {
      const cols = ginghamColors.filter((c): c is ThreadColor => !!c);
      if (cols.length < 3) return null;
      return { type: "gingham", colours: cols, blockSize: ginghamBlockSize };
    }
    if (newPattern) {
      const cols = newPatternColours.filter((c): c is ThreadColor => !!c);
      if (cols.length < patternInfo(newPattern).slots.length) return null;
      return { type: "pattern", colours: cols, pattern: newPattern, size: patternSize };
    }
    const cols = bargelloColors.filter((c): c is ThreadColor => !!c);
    if (cols.length < 2) return null;
    return { type: "bargello", colours: cols, patternId: bargelloPatternId, scale: bargelloScale };
  };

  // The last fill applied, so trying another pattern or thread just swaps it
  // on the chart: the same stitches are refilled from how they were before,
  // as one undo step, until the stitcher selects something else or edits.
  const lastFillRef = useRef<{ before: ChartData; cells: Set<number>; after: ChartData } | null>(null);
  // The background's fill for this session, in case the chart object loses
  // its backgroundFill on the way through the page's rebuilds.
  const bgFillRef = useRef<FillSpec | null>(null);
  const applyFill = () => {
    if (!canEdit || selection.size === 0) return;
    const fill = buildFill();
    if (!fill) return;
    const next = applyBackgroundFill(chart, selection, fill);
    commit(next);
    if (next.backgroundFill) bgFillRef.current = next.backgroundFill;
    lastFillRef.current = { before: chart, cells: new Set(selection), after: next };
    setSelection(new Set());
  };
  const fillKey = JSON.stringify([
    fillType, bargelloPatternId, bargelloColors.map((c) => c?.code ?? null),
    stripeColors.map((c) => c?.code ?? null), ginghamColors.map((c) => c?.code ?? null),
    solidColor?.code ?? null, stripeWidth, stripeOrientation, ginghamBlockSize, bargelloScale,
    newPatternColours.map((c) => c?.code ?? null), patternSize,
  ]);
  useEffect(() => {
    const last = lastFillRef.current;
    if (!last || mode !== "background" || selection.size > 0 || !canEdit) return;
    // Only while the chart is still exactly as the fill left it.
    if (chart !== last.after && JSON.stringify(chart.pixelsRLE) !== JSON.stringify(last.after.pixelsRLE)) {
      lastFillRef.current = null;
      return;
    }
    const fill = buildFill();
    if (!fill) return;
    const next = applyBackgroundFill(last.before, last.cells, fill);
    if (next.backgroundFill) bgFillRef.current = next.backgroundFill;
    lastFillRef.current = { ...last, after: next };
    lastEmittedRef.current = next;
    setFuture([]);
    onChange?.(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fillKey]);
  useEffect(() => {
    if (mode !== "background") lastFillRef.current = null;
  }, [mode]);

  const fillReady = !!buildFill() && selection.size > 0;

  // Select and Lasso work on the stitches as they show. A placed motif is
  // its own layer over the stitches beneath it, so moving, flipping, turning
  // or clearing an area that holds some of a motif's stitches would leave
  // the motif one way and the stitches under it another (moving the motif
  // afterwards dragged it back the old way and left its colours behind).
  // Those motifs become ordinary stitches first, as Flatten does; to flip or
  // turn a motif and keep it movable, its own panel in Motifs does that.
  const motifsTouching = (cells: Iterable<number>): string[] => {
    if (!placedMotifs || !placedMotifs.length) return [];
    const W = chart.width;
    const ids: string[] = [];
    const list = placedMotifs.filter((pm) => !pm.lettering);
    if (!list.length) return [];
    const idxs = [...cells];
    for (const pm of list) {
      const x0 = pm.offset.x, y0 = pm.offset.y;
      const x1 = x0 + pm.width * pm.scale, y1 = y0 + pm.height * pm.scale;
      const asLayer = { ...pm, kind: "motif" } as unknown as LayerModelLayer;
      for (const idx of idxs) {
        const x = idx % W, y = Math.floor(idx / W);
        if (x < x0 || y < y0 || x >= x1 || y >= y1) continue;
        const cell = cellAtPoint(asLayer, x, y);
        if (cell !== null && cell !== motifSentinel) { ids.push(pm.id); break; }
      }
    }
    return ids;
  };
  // Returns whether any were flattened. The page records the flatten as an
  // Undo step; an action that then commits its own edit (whose Undo step
  // already goes back to before the flatten) calls keepOneUndoStep() first.
  const flattenMotifsTouching = (cells: Iterable<number>): boolean => {
    if (!onMotifsFlatten) return false;
    const ids = motifsTouching(cells);
    if (!ids.length) return false;
    onMotifsFlatten(ids);
    return true;
  };
  const keepOneUndoStep = (flattened: boolean) => {
    if (flattened && undoableChartRef) undoableChartRef.current = null;
  };
  const cellsInRect = (s: { r0: number; c0: number; r1: number; c1: number }) => {
    const out: number[] = [];
    for (let r = Math.max(0, s.r0); r <= Math.min(chart.height - 1, s.r1); r++)
      for (let c = Math.max(0, s.c0); c <= Math.min(chart.width - 1, s.c1); c++) out.push(r * chart.width + c);
    return out;
  };
  const hasPlacedMotifs = !!placedMotifs?.some((pm) => !pm.lettering);

  // ── Lasso-mode actions ─────────────────────────────────────────────────────
  // Bounding box of the current lasso selection, or null if empty. Every
  // lasso action operates within this box, using the selection Set to decide
  // which cells inside it are actually included (vs a gap in the freeform
  // shape).
  const lassoBBox = (() => {
    if (lassoSelection.size === 0) return null;
    let r0 = Infinity,
      r1 = -Infinity,
      c0 = Infinity,
      c1 = -Infinity;
    for (const idx of lassoSelection) {
      const r = Math.floor(idx / chart.width);
      const c = idx % chart.width;
      if (r < r0) r0 = r;
      if (r > r1) r1 = r;
      if (c < c0) c0 = c;
      if (c > c1) c1 = c;
    }
    return { r0, c0, r1, c1, w: c1 - c0 + 1, h: r1 - r0 + 1 };
  })();

  const copyLassoSelection = () => {
    if (!lassoBBox) return;
    const { r0, c0, w, h } = lassoBBox;
    const cells: (ChartPaletteEntry | null)[] = [];
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const R = r0 + r,
          C = c0 + c;
        if (!lassoSelection.has(R * chart.width + C)) {
          cells.push(null); // outside the freeform shape, but inside its bbox
          continue;
        }
        const idx = pixels[R * chart.width + C];
        cells.push(chart.palette[idx]);
      }
    }
    setClipboard({ w, h, cells });
  };

  // Same extraction as copyLassoSelection, but reports to the parent instead
  // of the clipboard -- the parent owns naming + the actual Supabase save.
  const saveLassoAsMotif = () => {
    if (!lassoBBox || !onSaveAsMotif) return;
    const { r0, c0, w, h } = lassoBBox;
    const cells: (ChartPaletteEntry | null)[] = [];
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const R = r0 + r,
          C = c0 + c;
        if (!lassoSelection.has(R * chart.width + C)) {
          cells.push(null);
          continue;
        }
        const idx = pixels[R * chart.width + C];
        cells.push(chart.palette[idx]);
      }
    }
    onSaveAsMotif(cells, w, h);
  };

  // Lift the lasso selection into a floating layer -- same "move in place"
  // model as liftSelection, generalized to a non-rectangular mask. Cells
  // outside the freeform shape (but inside its bbox) become null in `cells`
  // (never painted when the layer is dropped) and are excluded from
  // `origin.mask` (never cleared from the source location either).
  const liftLassoSelection = () => {
    if (!lassoBBox || !canEdit) return;
    flattenMotifsTouching(lassoSelection);
    const { r0, c0, w, h } = lassoBBox;
    const cells: (ChartPaletteEntry | null)[] = [];
    const mask = new Set<number>();
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const R = r0 + r,
          C = c0 + c;
        if (!lassoSelection.has(R * chart.width + C)) {
          cells.push(null);
          continue;
        }
        mask.add(r * w + c);
        const idx = pixels[R * chart.width + C];
        cells.push(chart.palette[idx]);
      }
    }
    const bgEntry = dominantNeighbourColor({ r0, c0, r1: lassoBBox.r1, c1: lassoBBox.c1 });
    preserveFloatingOnModeChangeRef.current = true;
    setFloating({
      row: r0,
      col: c0,
      w,
      h,
      srcW: w,
      srcH: h,
      cells,
      origin: { row: r0, col: c0, w, h, mask },
      bgEntry,
      lockAspect: true,
    });
    setLassoSelection(new Set());
    // Reuse Select mode's existing floating-layer drag/resize/Apply/Cancel UI
    // wholesale rather than duplicating it for lasso -- the floating layer
    // itself doesn't know or care whether it came from a rectangle or a
    // freeform lift.
    setMode("select");
  };

  const fillLassoWithPaint = () => {
    if (!lassoBBox || !paintColor || !canEdit || lassoSelection.size === 0) return;
    const pal = chart.palette.slice();
    let cIdx = pal.findIndex((p) => p.id === paintColor.code);
    if (cIdx < 0) {
      pal.push(threadToEntry(paintColor));
      cIdx = pal.length - 1;
    }
    const px = new Uint16Array(pixels);
    for (const idx of lassoSelection) px[idx] = cIdx;
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, pal, px) });
    setLassoSelection(new Set());
  };

  const clearLassoSelection = () => {
    setLassoSelection(new Set());
    setLassoSwapIdx(null);
  };

  // The same actions as Select's, on the freeform shape.
  const lassoFillIdx = (pal: ChartPaletteEntry[]) => {
    if (!lassoBBox) return -1;
    const bg = dominantNeighbourColor(lassoBBox);
    let i = pal.findIndex((p) => p.id === bg.id);
    if (i < 0) { pal.push(bg); i = pal.length - 1; }
    return i;
  };
  const lassoLocked = (idx: number) => chart.palette[pixels[idx]]?.id === NOT_STITCHABLE;
  const deleteLassoArea = () => {
    if (!lassoBBox || !canEdit) return;
    const flat = flattenMotifsTouching(lassoSelection);
    const pal = chart.palette.slice();
    const fill = lassoFillIdx(pal);
    const px = clearLasso(pixels, lassoSelection, fill, lassoLocked);
    keepOneUndoStep(flat);
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, pal, px) });
  };
  const cutLassoSelection = () => {
    if (!lassoBBox || !canEdit) return;
    copyLassoSelection();
    deleteLassoArea();
  };
  const selectAllLasso = () => {
    const all = new Set<number>();
    for (let i = 0; i < chart.width * chart.height; i++) if (!lassoLocked(i)) all.add(i);
    setLassoSelection(all);
  };
  const transformLassoSelection = (kind: LassoTransform) => {
    if (!lassoBBox || !canEdit) return;
    const pal = chart.palette.slice();
    const fill = lassoFillIdx(pal);
    const r = transformLasso(pixels, chart.width, chart.height, lassoSelection, kind, fill, lassoLocked);
    if (!r) return;
    keepOneUndoStep(flattenMotifsTouching(lassoSelection));
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, pal, r.pixels) });
    setLassoSelection(r.selection);
  };

  /**
   * Thread colours actually present inside the lasso, with how many stitches
   * of each. Drives the swap list below, so the user only ever sees colours
   * that are really in their selection.
   */
  // The stitches "find and replace" works on: the lasso, the Select rectangle
  // (while it isn't being moved) or the Background tool's selection.
  const findCells = useMemo((): Set<number> | null => {
    if (mode === "lasso") return lassoSelection.size ? lassoSelection : null;
    if (mode === "background") return selection.size ? selection : null;
    if (mode === "select" && selRect && !floating) {
      const r = normRect(selRect);
      const out = new Set<number>();
      for (let y = Math.max(0, r.r0); y <= Math.min(chart.height - 1, r.r1); y++)
        for (let x = Math.max(0, r.c0); x <= Math.min(chart.width - 1, r.c1); x++)
          out.add(y * chart.width + x);
      return out;
    }
    return null;
  }, [mode, lassoSelection, selection, selRect, floating, chart.width, chart.height]);
  const lassoColours = useMemo(() => {
    if (!findCells) return [];
    const counts = new Map<number, number>();
    for (const idx of findCells) {
      const p = pixels[idx];
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    return [...counts.entries()]
      .filter(([pi]) => chart.palette[pi] && chart.palette[pi].id !== NOT_STITCHABLE)
      .map(([paletteIdx, count]) => ({ paletteIdx, count, entry: chart.palette[paletteIdx] }))
      .sort((a, b) => b.count - a.count);
  }, [findCells, pixels, chart.palette]);

  /** Which colour inside the selection the user is currently swapping. */
  const [lassoSwapIdx, setLassoSwapIdx] = useState<number | null>(null);

  /**
   * Replace ONE colour, but only where it appears inside the lasso. The same
   * thread elsewhere on the chart is deliberately left alone -- that is the
   * whole point of scoping the swap to a selection.
   */
  const swapColourInLasso = (fromPaletteIdx: number, to: ThreadColor) => {
    if (!canEdit || !findCells) return;
    const pal = chart.palette.slice();
    let toIdx = pal.findIndex((p) => p.id === to.code);
    if (toIdx < 0) {
      pal.push(threadToEntry(to));
      toIdx = pal.length - 1;
    }
    if (toIdx === fromPaletteIdx) return;
    const px = new Uint16Array(pixels);
    let changed = 0;
    for (const idx of findCells) {
      if (px[idx] === fromPaletteIdx) {
        px[idx] = toIdx;
        changed++;
      }
    }
    if (!changed) return;
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, pal, px) });
    setLassoSwapIdx(null);
  };

  /** Exchange two colours everywhere: every stitch of one becomes the other. */
  const swapTwoColours = (a: number, b: number) => {
    if (!canEdit || a === b) return;
    const px = new Uint16Array(pixels);
    for (let i = 0; i < px.length; i++) {
      if (px[i] === a) px[i] = b;
      else if (px[i] === b) px[i] = a;
    }
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, chart.palette, px) });
  };

  // ── Confetti cleanup actions ────────────────────────────────────────────────
  // Some flagged spots are real detail (an eye, a highlight dot), not
  // confetti -- a blanket "fill them all" pass wrecks those. Scanning seeds a
  // STEP-THROUGH review: one region highlighted at a time, decide keep-or-
  // change, move to the next.
  const scanForConfetti = () => {
    const notStitchableIdx = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
    const grid = { cells: pixels, width: chart.width, height: chart.height };
    const found = findConfetti(
      grid,
      confettiMaxSize,
      notStitchableIdx >= 0 ? { sentinel: notStitchableIdx } : {},
    );
    setConfettiPreview(found);
    setConfettiSkipped(new Set());
    setConfettiReviewIdx(found.length > 0 ? 0 : null);
  };
  const advanceConfettiReview = () => {
    setConfettiReviewIdx((idx) => {
      if (idx == null) return null;
      const next = idx + 1;
      return next < confettiPreview.length ? next : null;
    });
  };
  const changeCurrentConfettiSpot = () => {
    if (!canEdit || confettiReviewIdx == null) return;
    const region = confettiPreview[confettiReviewIdx];
    if (!region) return;
    const notStitchableIdx = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
    const grid = { cells: pixels, width: chart.width, height: chart.height };
    const dom = dominantSurroundingColour(
      grid,
      region.cells,
      notStitchableIdx >= 0 ? { sentinel: notStitchableIdx } : {},
    );
    if (dom != null) {
      const px = new Uint16Array(pixels);
      for (const i of region.cells) px[i] = dom;
      commit({ ...chart, ...rebuildChart(chart.width, chart.height, chart.palette.slice(), px) });
    }
    advanceConfettiReview();
  };
  const keepCurrentConfettiSpot = () => {
    if (confettiReviewIdx == null) return;
    setConfettiSkipped((prev) => new Set(prev).add(confettiReviewIdx));
    advanceConfettiReview();
  };
  const changeAllRemainingConfetti = () => {
    if (!canEdit || confettiReviewIdx == null) return;
    const notStitchableIdx = chart.palette.findIndex((p) => p.id === NOT_STITCHABLE);
    const grid = { cells: pixels, width: chart.width, height: chart.height };
    const px = new Uint16Array(pixels);
    let changed = false;
    for (let i = confettiReviewIdx; i < confettiPreview.length; i++) {
      if (confettiSkipped.has(i)) continue;
      const region = confettiPreview[i];
      const dom = dominantSurroundingColour(
        grid,
        region.cells,
        notStitchableIdx >= 0 ? { sentinel: notStitchableIdx } : {},
      );
      if (dom == null) continue;
      for (const idxCell of region.cells) px[idxCell] = dom;
      changed = true;
    }
    if (changed) {
      commit({ ...chart, ...rebuildChart(chart.width, chart.height, chart.palette.slice(), px) });
    }
    setConfettiReviewIdx(null);
  };

  // ── Select-mode actions ────────────────────────────────────────────────────
  const selSize = (() => {
    if (!selRect) return null;
    const s = normRect(selRect);
    return { w: s.c1 - s.c0 + 1, h: s.r1 - s.r0 + 1, s };
  })();

  const copySelection = () => {
    if (!selSize) return;
    const { s, w, h } = selSize;
    const cells: ChartPaletteEntry[] = [];
    for (let r = s.r0; r <= s.r1; r++) {
      for (let c = s.c0; c <= s.c1; c++) {
        const idx = pixels[r * chart.width + c];
        cells.push(chart.palette[idx]);
      }
    }
    setClipboard({ w, h, cells });
  };

  // Same extraction as copySelection, but reports to the parent instead of
  // the clipboard -- the parent owns naming + the actual Supabase save.
  const saveSelectionAsMotif = () => {
    if (!selSize || !onSaveAsMotif) return;
    const { s, w, h } = selSize;
    const cells: (ChartPaletteEntry | null)[] = [];
    for (let r = s.r0; r <= s.r1; r++) {
      for (let c = s.c0; c <= s.c1; c++) {
        const idx = pixels[r * chart.width + c];
        cells.push(chart.palette[idx]);
      }
    }
    onSaveAsMotif(cells, w, h);
  };

  // Turn the current selection into a floating layer so it can be moved /
  // resized in place (no clipboard required). Source cells stay where they
  // are until the user moves the floating layer away.
  const liftSelection = () => {
    if (!selSize || !canEdit) return;
    flattenMotifsTouching(cellsInRect(selSize.s));
    const { s, w, h } = selSize;
    const cells: ChartPaletteEntry[] = [];
    for (let r = s.r0; r <= s.r1; r++) {
      for (let c = s.c0; c <= s.c1; c++) {
        const idx = pixels[r * chart.width + c];
        cells.push(chart.palette[idx]);
      }
    }
    const bgEntry = dominantNeighbourColor(s);
    setFloating({
      row: s.r0,
      col: s.c0,
      w,
      h,
      srcW: w,
      srcH: h,
      cells,
      origin: { row: s.r0, col: s.c0, w, h },
      bgEntry,
      lockAspect: true,
    });
    setSelRect(null);
  };

  const pasteClipboard = () => {
    if (!clipboard || !canEdit) return;
    // Apply any pending floating layer first so a second paste doesn't drop it.
    let baseChart = chart;
    if (floating) {
      baseChart = stampFloating(baseChart, floating) ?? baseChart;
      commit(baseChart);
    }
    // From the Lasso, the pasted piece lands at the shape's corner, and the
    // tool switches to Select where it is placed and applied.
    const fromLasso = mode === "lasso";
    const r0 = fromLasso ? (lassoBBox?.r0 ?? 0) : selSize ? selSize.s.r0 : 0;
    const c0 = fromLasso ? (lassoBBox?.c0 ?? 0) : selSize ? selSize.s.c0 : 0;
    setFloating({
      row: r0,
      col: c0,
      w: clipboard.w,
      h: clipboard.h,
      srcW: clipboard.w,
      srcH: clipboard.h,
      cells: clipboard.cells.slice(),
      lockAspect: true,
    });
    if (fromLasso) {
      preserveFloatingOnModeChangeRef.current = true;
      setLassoSelection(new Set());
      setMode("select");
    }
  };

  const stampFloating = (target: ChartData, f: Floating): ChartData | null => {
    const tgtPixels = expandRLE(target.pixelsRLE, target.width * target.height);
    const pal = target.palette.slice();
    const findOrAdd = (e: ChartPaletteEntry) => {
      const i = pal.findIndex((p) => p.id === e.id);
      if (i >= 0) return i;
      pal.push(e);
      return pal.length - 1;
    };
    const px = new Uint16Array(tgtPixels);
    let touched = false;
    // Clear origin rect first (MOVE semantics — fill source with background).
    if (f.origin && f.bgEntry) {
      const bgIdx = findOrAdd(f.bgEntry);
      const o = f.origin;
      for (let r = 0; r < o.h; r++) {
        for (let c = 0; c < o.w; c++) {
          if (o.mask && !o.mask.has(r * o.w + c)) continue; // lasso lift: only clear selected cells
          const R = o.row + r;
          const C = o.col + c;
          if (R < 0 || R >= target.height || C < 0 || C >= target.width) continue;
          px[R * target.width + C] = bgIdx;
          touched = true;
        }
      }
    }
    for (let r = 0; r < f.h; r++) {
      for (let c = 0; c < f.w; c++) {
        const R = f.row + r;
        const C = f.col + c;
        if (R < 0 || R >= target.height || C < 0 || C >= target.width) continue;
        const entry = sampleFloating(f, r, c);
        if (!entry) continue;
        px[R * target.width + C] = findOrAdd(entry);
        touched = true;
      }
    }
    if (!touched) return null;
    return { ...target, ...rebuildChart(target.width, target.height, pal, px) };
  };

  const applyFloating = () => {
    if (!floating || !canEdit) return;
    const next = stampFloating(chart, floating);
    setFloating(null);
    if (next) commit(next);
  };
  const cancelFloating = () => setFloating(null);
  const setFloatingSize = (w: number, h: number) => {
    if (!floating) return;
    setFloating({
      ...floating,
      w: Math.max(1, Math.min(chart.width, Math.round(w))),
      h: Math.max(1, Math.min(chart.height, Math.round(h))),
    });
  };
  const resetFloatingSize = () => {
    if (!floating) return;
    setFloating({ ...floating, w: floating.srcW, h: floating.srcH });
  };

  // Cut: copy, then clear the area to the colour around it.
  const clearSelectionArea = () => {
    if (!selSize || !canEdit) return;
    const flat = flattenMotifsTouching(cellsInRect(selSize.s));
    const { s } = selSize;
    const bg = dominantNeighbourColor(s);
    if (!bg) return;
    const pal = chart.palette.slice();
    let bgIdx = pal.findIndex((p) => p.id === bg.id);
    if (bgIdx < 0) { pal.push(bg); bgIdx = pal.length - 1; }
    const px = new Uint16Array(pixels);
    for (let r = s.r0; r <= s.r1; r++)
      for (let c = s.c0; c <= s.c1; c++) {
        const i = r * chart.width + c;
        if (chart.palette[px[i]]?.id === NOT_STITCHABLE) continue;
        px[i] = bgIdx;
      }
    keepOneUndoStep(flat);
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, pal, px) });
  };
  const cutSelection = () => {
    if (!selSize || !canEdit) return;
    copySelection();
    clearSelectionArea();
  };
  const selectAll = () => {
    setFloating(null);
    setSelRect({ r0: 0, c0: 0, r1: chart.height - 1, c1: chart.width - 1 });
  };
  // Quarter turn of a floating (moved or pasted) piece, any shape.
  const rotateFloating = () => {
    if (!floating) return;
    const f = floating;
    const cells: (ChartPaletteEntry | null)[] = [];
    // New grid is srcH wide and srcW tall; clockwise.
    for (let r = 0; r < f.srcW; r++)
      for (let c = 0; c < f.srcH; c++) cells.push(f.cells[(f.srcH - 1 - c) * f.srcW + r] ?? null);
    const cx = f.col + f.w / 2, cy = f.row + f.h / 2;
    setFloating({
      ...f,
      cells,
      srcW: f.srcH,
      srcH: f.srcW,
      w: f.h,
      h: f.w,
      col: Math.round(cx - f.h / 2),
      row: Math.round(cy - f.w / 2),
    });
  };

  const transformSelection = (kind: "mirrorH" | "mirrorV" | "rot180" | "rot90") => {
    if (!selSize || !canEdit) return;
    const flat = flattenMotifsTouching(cellsInRect(selSize.s));
    const { s, w, h } = selSize;
    if (kind === "rot90" && w !== h) {
      // A non-square area turns into a new shape, so it is lifted and turned
      // as a floating piece: check where it lands, then Apply.
      const cells: ChartPaletteEntry[] = [];
      for (let r = s.r0; r <= s.r1; r++)
        for (let c = s.c0; c <= s.c1; c++) cells.push(chart.palette[pixels[r * chart.width + c]]);
      const rot: ChartPaletteEntry[] = [];
      for (let r = 0; r < w; r++) for (let c = 0; c < h; c++) rot.push(cells[(h - 1 - c) * w + r]);
      const cx = s.c0 + w / 2, cy = s.r0 + h / 2;
      setFloating({
        row: Math.round(cy - w / 2),
        col: Math.round(cx - h / 2),
        w: h,
        h: w,
        srcW: h,
        srcH: w,
        cells: rot,
        origin: { row: s.r0, col: s.c0, w, h },
        bgEntry: dominantNeighbourColor(s),
        lockAspect: true,
      });
      setSelRect(null);
      return;
    }
    const reg: number[] = [];
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        reg.push(pixels[(s.r0 + r) * chart.width + (s.c0 + c)]);
      }
    }
    const at = (r: number, c: number) => reg[r * w + c];
    const px = new Uint16Array(pixels);
    const put = (r: number, c: number, val: number) => {
      px[(s.r0 + r) * chart.width + (s.c0 + c)] = val;
    };
    if (kind === "mirrorH") {
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) put(r, c, at(r, w - 1 - c));
    } else if (kind === "mirrorV") {
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) put(r, c, at(h - 1 - r, c));
    } else if (kind === "rot180") {
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) put(r, c, at(h - 1 - r, w - 1 - c));
    } else if (kind === "rot90") {
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) put(r, c, at(w - 1 - c, r));
    }
    keepOneUndoStep(flat);
    commit({
      ...chart,
      ...rebuildChart(chart.width, chart.height, chart.palette.slice(), px),
    });
  };

  const fillSelectionWithPaint = () => {
    if (!selSize || !paintColor || !canEdit) return;
    const { s } = selSize;
    const pal = chart.palette.slice();
    let cIdx = pal.findIndex((p) => p.id === paintColor.code);
    if (cIdx < 0) {
      pal.push(threadToEntry(paintColor));
      cIdx = pal.length - 1;
    }
    const px = new Uint16Array(pixels);
    for (let r = s.r0; r <= s.r1; r++) {
      for (let c = s.c0; c <= s.c1; c++) {
        px[r * chart.width + c] = cIdx;
      }
    }
    commit({ ...chart, ...rebuildChart(chart.width, chart.height, pal, px) });
  };

  // Touch-action is unconditionally "none" now, not mode-dependent as
  // before -- pinch-zoom needs to reliably intercept a second finger
  // regardless of which tool (if any) is active, and touch-action is a
  // static per-element setting the browser locks in at gesture start, so
  // toggling it dynamically based on pointer count would not reliably
  // suppress native pinch/scroll on the second finger's own touchstart.
  // Known, accepted tradeoff: native single-finger touch-scroll INSIDE the
  // canvas is sacrificed in favour of reliable custom pinch-zoom -- the
  // wrapping div's own scrollbars/mouse-drag still work on desktop, and
  // pinch-zoom becomes the primary mobile navigation method.
  // Active tool modes legitimately need exclusive single-finger control (that's
  // the tool's own gesture, not a scroll). With no tool selected, single-finger
  // touch should scroll the page like anything else -- only pinch (2 fingers)
  // is special-cased in onPointerDown/onPointerMove regardless of touch-action,
  // so this doesn't affect zoom.
  // Every gesture on the chart is handled here (one finger: the tool, or
  // moving the chart with no tool; two fingers: move and zoom), so the
  // browser's own touch handling is off over the chart.
  const canvasCursor =
    mode === "paint"
      ? "crosshair"
      : mode === "select"
        ? "crosshair"
        : mode === "background"
          ? "crosshair"
          : "default";

  const selectionColoursList = canEdit && palette && lassoColours.length > 0 && (
    <div className="space-y-2 rounded border border-border bg-background/60 p-2">
      <p className="text-xs font-medium">
        Colours in this selection — tap one to change it here only
      </p>
      {lassoColours.map(({ paletteIdx, count, entry }) => (
        <div key={paletteIdx} className="space-y-1">
          <button
            type="button"
            onClick={() => setLassoSwapIdx(lassoSwapIdx === paletteIdx ? null : paletteIdx)}
            className={
              "flex w-full items-center gap-2 rounded border px-2 py-1 text-left text-xs " +
              (lassoSwapIdx === paletteIdx
                ? "border-primary bg-primary/10"
                : "border-border bg-background")
            }
          >
            <SymbolSwatch
              entry={entry}
              symbol={isBackground(entry) ? BACKGROUND_SYMBOL : resolvedSymbols.byIndex[paletteIdx]}
            />
            <span className="flex-1 truncate">
              {isBackground(entry) ? backgroundLabel(entry) : (entry.name ?? entry.id)}
            </span>
            <span className="tabular-nums text-muted-foreground">{count} st</span>
          </button>
          {lassoSwapIdx === paletteIdx && (
            <div className="flex flex-wrap items-center gap-2 pl-7">
              <span className="text-xs text-muted-foreground">Change to:</span>
              <QuickColours
                chips={colourChips.filter((c) => c.colour.code !== entry.id)}
                recent={recentColours}
                value={null}
                onChange={(nc) => {
                  noteRecent(nc);
                  swapColourInLasso(paletteIdx, nc);
                }}
                palette={palette}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
  const symmetryControl = (
    <div className="flex w-full flex-wrap items-center gap-1.5" role="group" aria-label="Mirror">
      <span className="text-xs">Mirror:</span>
      {(
        [
          ["off", "Off"],
          ["lr", "Left–right"],
          ["tb", "Top–bottom"],
          ["four", "Four-way"],
          ["rot", chart.width === chart.height ? "Rotate ×4" : "Rotate ×2"],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => setSymmetry(id)}
          aria-pressed={symmetry === id}
          className={`rounded border px-2 py-1 text-xs ${
            symmetry === id
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background text-foreground"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  // ── Stitching mode ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!stitching) return;
    setMode(markingOn ? "progress" : "none");
  }, [stitching, markingOn]);
  useEffect(() => {
    if (!stitching) return;
    // Symbols must be readable: open at a comfortable size, filling the
    // width when the chart is small enough to.
    requestAnimationFrame(() => {
      const sc = scrollRef.current;
      const fitWidth = sc ? sc.clientWidth / (chart.width * BASE_CELL) : 0;
      const z = Math.max(16 / BASE_CELL, Math.min(fitWidth, 2.5));
      if (Math.abs(z - zoom) > 0.01) zoomAt(z, { x: 0, y: 0 });
    });
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Keep the screen awake while stitching, where the browser allows it.
    type Lock = { release: () => Promise<void> };
    let lock: Lock | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: "screen") => Promise<Lock> };
    };
    const acquire = () => {
      if (document.visibilityState === "visible" && nav.wakeLock)
        nav.wakeLock
          .request("screen")
          .then((l) => (lock = l))
          .catch(() => {});
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("visibilitychange", acquire);
      lock?.release().catch(() => {});
    };
    // Runs on entering and leaving stitching mode only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stitching]);
  const endStitching = () => {
    setStitching(false);
    setHighlightIdx(null);
    setMode(progressOnly ? "progress" : "none");
  };
  const moveKeeper = (d: number) => {
    setKeeperRow((r) => {
      const next = Math.max(0, Math.min(chart.height - 1, (r ?? 0) + d));
      // Keep the band in view.
      const sc = scrollRef.current;
      if (sc) {
        const cs = BASE_CELL * zoom;
        const y = next * cs;
        if (y < sc.scrollTop + 20 || y + cs > sc.scrollTop + sc.clientHeight - 10)
          sc.scrollTop = Math.max(0, y - sc.clientHeight / 2);
      }
      return next;
    });
  };
  const stitchingColours = useMemo(() => {
    if (!stitching) return [];
    return chart.palette
      .map((entry, idx) => {
        if (!entry || entry.id === NOT_STITCHABLE) return null;
        const total = usageFor(chart.usage, idx, entry.id);
        if (total <= 0) return null;
        const p = colourProgress.get(entry.id);
        const left = p ? p.total - p.completed : total;
        return { entry, idx, total, left };
      })
      .filter(
        (x): x is { entry: ChartPaletteEntry; idx: number; total: number; left: number } => !!x,
      )
      .sort((a, b) => (a.left === 0 ? 1 : 0) - (b.left === 0 ? 1 : 0) || b.left - a.left);
  }, [stitching, chart.palette, chart.usage, colourProgress]);

  keysRef.current = {
    undo: () => {
      if (canEdit && past.length) undo();
    },
    redo: () => {
      if (canEdit && future.length) redo();
    },
    zoomBy: (f) => zoomAt(zoom * f),
    fit: fitToWindow,
    // Selection shortcuts work in the Select and Lasso tools, as on a computer.
    copy: () => { if (mode === "select") copySelection(); else if (mode === "lasso") copyLassoSelection(); },
    cut: () => { if (mode === "select") cutSelection(); else if (mode === "lasso") cutLassoSelection(); },
    paste: () => { if (mode === "select" || mode === "lasso") pasteClipboard(); },
    selectAll: () => { if (!canEdit) return; if (mode === "select") selectAll(); else if (mode === "lasso") selectAllLasso(); },
    del: () => {
      if (mode === "lasso" && lassoSelection.size > 0) {
        deleteLassoArea();
        return true;
      }
      if (mode !== "select" || !selRect || floating) return false;
      clearSelectionArea();
      return true;
    },
    apply: () => {
      if (!floating) return false;
      applyFloating();
      return true;
    },
    esc: () => {
      if (stitching) {
        endStitching();
        return;
      }
      setViewOpen(false);
      setMode(progressOnly ? "progress" : "none");
    },
  };
  const pct =
    progressStatsValue && progressStatsValue.totalStitchable
      ? Math.floor((100 * progressStatsValue.completed) / progressStatsValue.totalStitchable)
      : 0;
  const focus = highlightIdx != null ? stitchingColours.find((c) => c.idx === highlightIdx) : null;
  const stitchingTopBar = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={endStitching}
        className="flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 text-xs"
      >
        <XIcon size={14} aria-hidden="true" /> Done
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-medium">
            {focus
              ? `${isBackground(focus.entry) ? "Background" : threadCodeOf(focus.entry)} · ${focus.left} left`
              : "Stitching"}
          </span>
          {progressStatsValue && (
            <span className="tabular-nums text-muted-foreground">
              {progressStatsValue.completed} / {progressStatsValue.totalStitchable} · {pct}%
            </span>
          )}
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded bg-muted">
          <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
        {progressSaveState && (
          <p className="mt-0.5 text-[10px] text-muted-foreground" aria-live="polite">
            {SAVE_STATE_TEXT[progressSaveState]}
          </p>
        )}
      </div>
      <button
        type="button"
        aria-pressed={markingOn}
        onClick={() => setMarkingOn((m) => !m)}
        className={`rounded border px-2.5 py-1.5 text-xs ${
          markingOn
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-background"
        }`}
        title={mouse ? "When on, click or drag to mark stitches done; when off, scroll to move the chart" : "When on, tap or drag to mark stitches done; when off, one finger moves the chart"}
      >
        {markingOn ? "Marking on" : "Marking off"}
      </button>
    </div>
  );
  const stitchingBottomBar = (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-pressed={keeperRow != null}
          onClick={() => setKeeperRow((r) => (r == null ? 0 : null))}
          className={`rounded border px-2.5 py-1.5 text-xs ${
            keeperRow != null
              ? "border-amber-500 bg-amber-50 text-amber-900"
              : "border-border bg-background"
          }`}
        >
          Row keeper
        </button>
        {keeperRow != null && (
          <>
            <button
              type="button"
              aria-label="Row up"
              onClick={() => moveKeeper(-1)}
              className="rounded border border-border bg-background p-1.5"
            >
              <ChevronUp size={18} aria-hidden="true" />
            </button>
            <span className="w-16 text-center text-xs tabular-nums">Row {keeperRow + 1}</span>
            <button
              type="button"
              aria-label="Row down"
              onClick={() => moveKeeper(1)}
              className="rounded border border-border bg-background p-1.5"
            >
              <ChevronDown size={18} aria-hidden="true" />
            </button>
          </>
        )}
        <span className="ml-auto text-[11px] text-muted-foreground">
          {mouse
            ? markingOn ? `Click or drag to mark · ${altClick} for a patch` : `Scroll moves · ${modKey} + scroll zooms`
            : markingOn ? "Tap or drag to mark · hold for a patch" : "One finger moves · two zoom"}
        </span>
      </div>
      <div className="-mx-2 flex gap-1.5 overflow-x-auto px-2 pb-1" aria-label="Colours">
        {stitchingColours.map((c) => {
          const on = highlightIdx === c.idx;
          return (
            <button
              key={c.idx}
              type="button"
              aria-pressed={on}
              onClick={() => setHighlightIdx(on ? null : c.idx)}
              className={`flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 text-xs ${
                on ? "border-primary bg-primary/10" : "border-border bg-background"
              } ${c.left === 0 ? "opacity-50" : ""}`}
            >
              <SymbolSwatch entry={c.entry} symbol={resolvedSymbols.byIndex[c.idx]} />
              <span className="text-left leading-tight">
                {isBackground(c.entry) ? "Background" : threadCodeOf(c.entry)}
                <span className="block text-[10px] text-muted-foreground tabular-nums">
                  {c.left === 0 ? "Done" : `${c.left} left`}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
  const activePanel: PanelId | null = viewOpen ? "view" : keyOpen ? "key" : mode === "none" ? null : mode;
  const activeFamily = activePanel ? railOwner(activePanel) : undefined;
  const panelTitle =
    activePanel === "view" ? "View" : activePanel ? (activeFamily?.label ?? "") : "";

  const railButton = (t: RailTool) => {
    const active = activeFamily?.id === t.id;
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => {
          if (t.id === "view") {
            setKeyOpen(false);
            setViewOpen((v) => !v);
            return;
          }
          if (t.id === "key") {
            setViewOpen(false);
            if (keyOpen) {
              setKeyOpen(false);
              return;
            }
            // The key's Change and Swap work with no editing tool in hand.
            if (!progressOnly) setMode("none");
            setKeyOpen(true);
            return;
          }
          setViewOpen(false);
          setKeyOpen(false);
          if (active) {
            setMode("none");
            return;
          }
          const ids = t.members?.map((m) => m.id) ?? [t.id as Mode];
          const last = lastToolRef.current[t.id];
          setMode(last && ids.includes(last) ? last : ids[0]);
        }}
        className={`flex ${isWide ? "w-full min-w-[68px] shrink-0 flex-none" : "min-w-[52px] flex-1"} flex-col items-center gap-1 rounded-md border px-2 py-2 text-center transition-colors ${
          active
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-card text-foreground hover:border-primary/50"
        }`}
        aria-pressed={active}
      >
        <t.Icon size={18} strokeWidth={1.75} aria-hidden="true" />
        <span className="text-[10px] leading-tight whitespace-nowrap">{t.label}</span>
      </button>
    );
  };

  const rail = (
    <div
      className={
        isWide
          ? "w-[92px] shrink-0 space-y-3 rounded-md border border-border bg-card/40 p-2"
          : "flex w-full max-w-full flex-nowrap items-stretch gap-1.5 overflow-x-auto overflow-y-hidden border-t border-border bg-card px-2 py-2"
      }
    >
      {TOOL_GROUPS.map((g, gi) => {
        // The Colour Key is how a chart is read, so everyone has it.
        const tools = g.tools.filter((t) =>
          progressOnly
            ? t.id === "progress" || t.id === "key"
            : t.id === "progress"
              ? false
              : t.id === "view" || t.id === "key" || canEdit,
        );
        if (tools.length === 0) return null;
        return (
          <div
            key={g.caption}
            className={
              isWide
                ? gi > 0
                  ? "space-y-1 border-t border-border pt-3"
                  : "space-y-1"
                : "contents"
            }
          >
            {isWide && (
              <p className="px-1 pb-1 text-[9px] uppercase tracking-[0.18em] text-muted-foreground">
                {g.caption}
              </p>
            )}
            {isWide ? (
              <div className="space-y-1">{tools.map(railButton)}</div>
            ) : (
              tools.map(railButton)
            )}
          </div>
        );
      })}
    </div>
  );

  // Colour Key: its own tab on the rail (Delaney, 30 Dec 2026), so the key and
  // Merge similar colours sit beside the chart with the other tools instead of
  // below it. Opening it puts the editing tools down, so Change and Swap work.
  const colourKeyPanel = (
    // Beside the chart on a wide screen it scrolls on its own, so the chart
    // stays in view while you work down a long key.
    <div
      className={isWide ? "space-y-3 overflow-y-auto pr-1" : "space-y-3"}
      style={isWide ? { maxHeight: Math.max(320, chartWindowHeight - 40) } : undefined}
    >
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-expanded={mergeOpen}
            onClick={() => setMergeOpen((o) => !o)}
            className="flex items-center gap-1.5 rounded border border-border bg-background px-3 py-1.5 text-xs"
          >
            <Merge size={14} aria-hidden="true" /> Merge similar colours
          </button>
        </div>
      )}
      {mergeOpen && canEdit && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            Pairs of threads that will look alike once stitched. Merging one into the other saves
            a thread and a colour change. Colours that sit side by side a lot are often a
            deliberate shading step, so check those with Show first.
          </p>
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="How alike"
          >
            <span className="text-xs">How alike:</span>
            {(Object.keys(SIMILARITY) as Similarity[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={similarity === k}
                onClick={() => setSimilarity(k)}
                className={`rounded border px-2 py-1 text-xs capitalize ${
                  similarity === k
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
          {nearPairs.length === 0 ? (
            <p className="text-xs">
              No pairs this alike.{" "}
              {similarity !== "similar"
                ? "Try a wider setting."
                : "The palette is already distinct."}
            </p>
          ) : (
            <ul className="space-y-2">
              {nearPairs.slice(0, 30).map((pr) => {
                const ea = chart.palette[pr.a],
                  eb = chart.palette[pr.b];
                const ca = usageFor(chart.usage, pr.a, ea.id),
                  cb = usageFor(chart.usage, pr.b, eb.id);
                const shown = highlightIdx === pr.b || highlightIdx === pr.a;
                return (
                  <li
                    key={`${pr.a}-${pr.b}`}
                    className="space-y-1.5 rounded border border-border bg-background p-2"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <SymbolSwatch entry={ea} symbol={resolvedSymbols.byIndex[pr.a]} />
                      <span>
                        {threadCodeOf(ea)} · {ca} st
                      </span>
                      <span className="text-muted-foreground">and</span>
                      <SymbolSwatch entry={eb} symbol={resolvedSymbols.byIndex[pr.b]} />
                      <span>
                        {threadCodeOf(eb)} · {cb} st
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {describeDifference(pr.difference)}
                      {pr.touching > 0
                        ? ` · side by side in ${pr.touching} place${pr.touching === 1 ? "" : "s"}`
                        : " · never touch"}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => mergeColours(pr.a, pr.b)}
                        className="rounded bg-primary px-2 py-1 text-xs text-primary-foreground"
                      >
                        Keep {threadCodeOf(ea)}
                      </button>
                      <button
                        type="button"
                        onClick={() => mergeColours(pr.b, pr.a)}
                        className="rounded border border-border bg-background px-2 py-1 text-xs"
                      >
                        Keep {threadCodeOf(eb)}
                      </button>
                      <button
                        type="button"
                        aria-pressed={shown}
                        onClick={() => setHighlightIdx(shown ? null : pr.b)}
                        className="rounded border border-border bg-background px-2 py-1 text-xs"
                      >
                        {shown ? "Show all" : `Show ${threadCodeOf(eb)}`}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {canEdit && mode === "none" && (
        <p className="mt-1 text-xs text-muted-foreground">
          {Tap} Change on a colour to swap every stitch of it for another shade; the eye shows only
          that colour on the chart.
        </p>
      )}
      <div className="mt-3 space-y-5">
        {[...chart.sections]
          .sort((a, b) => Number(b.name === "Background") - Number(a.name === "Background"))
          .filter((section) =>
            section.paletteIndexes.some((idx) => chart.palette[idx]?.id !== NOT_STITCHABLE),
          )
          .map((section) => (
            <div key={section.name}>
              <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                {section.name}
              </p>
              <ul className="mt-2 grid grid-cols-1 gap-2">
                {section.paletteIndexes.map((idx) => {
                  const entry = chart.palette[idx];
                  if (!entry) return null;
                  if (entry.id === NOT_STITCHABLE) return null;
                  const sym = chart.symbolChoices?.[entry.id] ?? symbolFor(chart.symMap, idx, entry.id);
                  const count = usageFor(chart.usage, idx, entry.id);
                  const bg = isBackground(entry);
                  const bgCode = bg ? threadCodeOf(entry) : null;
                  const current: ThreadColor | null = palette
                    ? (palette.find((c) => c.code === (bg ? bgCode : entry.id)) ?? {
                        code: entry.id,
                        name: entry.name,
                        family: entry.family ?? "Other",
                        hex: entry.hex,
                      })
                    : null;
                  const rowContent = (
                    <>
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded border font-mono ${bg ? "border-foreground text-base font-extrabold" : "border-border text-sm"}`}
                        style={{ backgroundColor: entry.hex, color: "#000" }}
                      >
                        {bg ? BACKGROUND_SYMBOL : <SymbolGlyph s={sym} />}
                      </span>
                      <div className="min-w-0 flex-1 text-sm text-left">
                        <div className="truncate font-medium">
                          {bg ? backgroundLabel(entry) : entry.name}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {bg ? (
                            bgCode ? (
                              `${bgCode} · ${count} st`
                            ) : (
                              `${count} st · ${canEdit ? "tap Choose to pick a colour" : "your choice"}`
                            )
                          ) : (
                            <>
                              {entry.id}
                              {entry.family ? ` · ${entry.family}` : ""} · {count} st
                            </>
                          )}
                          {anyProgress &&
                            colourProgress.get(entry.id) &&
                            (() => {
                              const cp = colourProgress.get(entry.id)!;
                              const left = cp.total - cp.completed;
                              return (
                                <>
                                  {" "}
                                  ·{" "}
                                  <span className="font-medium text-foreground">
                                    {left === 0 ? "all done" : `${left} left`}
                                  </span>
                                </>
                              );
                            })()}
                        </div>
                      </div>
                    </>
                  );
                  return (
                    <li
                      key={entry.id}
                      className={`flex flex-wrap items-center gap-3 rounded border bg-card px-3 py-2 ${keySwapIdx === idx ? "border-primary" : "border-border"}`}
                    >
                      {rowContent}
                      <button
                        type="button"
                        onClick={() => setHighlightIdx((h) => (h === idx ? null : idx))}
                        aria-pressed={highlightIdx === idx}
                        aria-label={`Highlight ${entry.name}`}
                        title="Show only this colour"
                        className={`shrink-0 rounded border p-1.5 ${highlightIdx === idx ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}
                      >
                        <Eye size={14} aria-hidden="true" />
                      </button>
                      {canEdit && palette && mode === "none" && (
                        <button
                          type="button"
                          onClick={() => setKeySwapIdx((k) => (k === idx ? null : idx))}
                          aria-expanded={keySwapIdx === idx}
                          className={`shrink-0 rounded border px-2 py-1 text-xs ${keySwapIdx === idx ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}
                        >
                          {bg && !bgCode ? "Choose" : "Change"}
                        </button>
                      )}
                      {canEdit && palette && mode === "none" && keySwapIdx === idx && (
                        <div className="w-full border-t border-border pt-2">
                          {!bg && (
                            <div className="mb-2 flex gap-1.5" role="group">
                              {(
                                [
                                  ["change", "Change to"],
                                  ["swap", "Swap with"],
                                ] as const
                              ).map(([id, label]) => (
                                <button
                                  key={id}
                                  type="button"
                                  aria-pressed={keySwapMode === id}
                                  onClick={() => setKeySwapMode(id)}
                                  className={`rounded border px-2 py-1 text-xs ${
                                    keySwapMode === id
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-border bg-background"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => {
                                  makeBackground(idx);
                                  setKeySwapIdx(null);
                                }}
                                title="Every stitch of this colour becomes background (B)"
                                className="rounded border border-border bg-background px-2 py-1 text-xs"
                              >
                                Make background
                              </button>
                            </div>
                          )}
                          {!bg && keySwapMode === "swap" ? (
                            <>
                              <p className="mb-1.5 text-xs text-muted-foreground">
                                Swap with another colour in the chart (each takes the other's
                                stitches):
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {chart.palette.map((other, oIdx) => {
                                  if (
                                    oIdx === idx ||
                                    !other ||
                                    other.id === NOT_STITCHABLE ||
                                    isBackground(other) ||
                                    usageFor(chart.usage, oIdx, other.id) <= 0
                                  )
                                    return null;
                                  return (
                                    <button
                                      key={oIdx}
                                      type="button"
                                      aria-label={`Swap with ${other.name ?? other.id}`}
                                      onClick={() => {
                                        swapTwoColours(idx, oIdx);
                                        setKeySwapIdx(null);
                                      }}
                                      className="flex items-center gap-1.5 rounded border border-border bg-background px-2 py-1 text-xs"
                                    >
                                      <SymbolSwatch
                                        entry={other}
                                        symbol={resolvedSymbols.byIndex[oIdx]}
                                      />
                                      {threadCodeOf(other)}
                                    </button>
                                  );
                                })}
                              </div>
                            </>
                          ) : (
                            <>
                              <p className="mb-1.5 text-xs text-muted-foreground">
                                {bg
                                  ? "Background colour:"
                                  : "Change every stitch of this colour to:"}
                              </p>
                              <QuickColours
                                chips={colourChips.filter(
                                  (c) => !c.background && c.colour.code !== entry.id,
                                )}
                                recent={recentColours.filter(
                                  (c) => c.code !== threadCodeOf(entry),
                                )}
                                value={null}
                                onChange={(c) => {
                                  noteRecent(c);
                                  commit(replaceColor(chart, idx, c));
                                  setKeySwapIdx(null);
                                }}
                                palette={palette}
                              />
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
      </div>
    </div>
  );

  const panel = activePanel && (
    <div
      className={
        isWide
          ? "w-[320px] shrink-0 space-y-3 rounded-md border border-border bg-background/60 p-2"
          : "max-h-[38vh] space-y-3 overflow-y-auto border-t border-border bg-background p-3 shadow-lg"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{panelTitle}</span>
        <button
          type="button"
          onClick={() => {
            setViewOpen(false);
            if (keyOpen) {
              setKeyOpen(false);
              return;
            }
            setMode("none");
          }}
          className="rounded border border-border bg-card px-2 py-0.5 text-xs"
          aria-label="Close panel"
        >
          ✕
        </button>
      </div>
      {activeFamily?.members && (
        <div className="flex w-full gap-1" role="tablist" aria-label={`${activeFamily.label} tools`}>
          {activeFamily.members.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`flex-1 rounded-full border px-2 py-1 text-xs ${
                mode === m.id
                  ? "border-primary bg-primary/10 font-medium text-foreground"
                  : "border-border bg-card text-muted-foreground"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      {activePanel === "key" && colourKeyPanel}

      {activePanel === "view" && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          {/* View mode: colour / symbol / both -- a viewing preference, not an
          edit tool, so it applies regardless of which tool (if any) is active. */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">View:</span>
            {(["colour", "symbol", "both"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setViewMode(m);
                  // Symbols are only readable at a reasonable size: zoom in
                  // to it, keeping the middle of the view in place.
                  if (m === "symbol" && BASE_CELL * zoom < 12) {
                    const sc = scrollRef.current;
                    zoomAt(
                      14 / BASE_CELL,
                      sc ? { x: sc.clientWidth / 2, y: sc.clientHeight / 2 } : undefined,
                    );
                  }
                }}
                className={`rounded border px-2 py-1 text-xs capitalize ${
                  viewMode === m
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground"
                }`}
              >
                {m}
              </button>
            ))}
            {resolvedSymbols.warnings.length > 0 && viewMode !== "colour" && (
              <span
                className="text-[11px] italic text-amber-700"
                title={resolvedSymbols.warnings.join(" ")}
              >
                ⚠ some symbols overflowed the glyph pool
              </span>
            )}
          </div>
          {/* Symbols: choose the symbol each colour prints with. */}
          {canEdit && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSymbolsOpen((v) => !v)}
                  aria-expanded={symbolsOpen}
                  className="rounded border border-border bg-card px-3 py-1 text-xs"
                >
                  {symbolsOpen ? "Hide symbols" : "Choose symbols"}
                </button>
                <button
                  type="button"
                  onClick={applySavedSymbols}
                  className="rounded border border-border bg-card px-3 py-1 text-xs"
                >
                  Use my saved symbols
                </button>
              </div>
              {symbolsOpen && (
                <div className="space-y-1" data-testid="symbol-chooser">
                  <p className="text-[11px] italic text-muted-foreground">
                    Each choice is remembered for that thread on this device. Picking a symbol another colour
                    uses swaps the two.
                  </p>
                  <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {chart.palette.map((e, i) => {
                      if (e.id === NOT_STITCHABLE || isBackground(e)) return null;
                      if (!usageFor(chart.usage, i, e.id)) return null;
                      const cur = resolvedSymbols.byIndex[i];
                      return (
                        <li key={e.id} className="flex items-center gap-2 text-xs">
                          <span
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border font-mono text-sm"
                            style={{ backgroundColor: e.hex, color: "#000" }}
                          >
                            <SymbolGlyph s={cur} />
                          </span>
                          <span className="min-w-0 flex-1 truncate">{e.id} {e.name}</span>
                          <select
                            aria-label={`Symbol for ${e.id}`}
                            value={cur}
                            onChange={(ev) => setColourSymbol(i, ev.target.value)}
                            className="rounded border border-input bg-background px-1 py-0.5 font-mono text-sm"
                          >
                            {[...new Set([cur, ...symbolChoice])].map((g) => (
                              <option key={g} value={g}>{SHAPE_SYMBOLS[g] ? `${g} ${SHAPE_SYMBOLS[g].name}` : g}</option>
                            ))}
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
          {/* Guides: rulers, geographic centre mark, centre lines (chart-guides.ts) --
          off by default, a viewing aid like Zoom/View, not an edit tool. */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Guides:</span>
            <button
              type="button"
              onClick={() => setShowGuides((v) => !v)}
              className={`rounded border px-3 py-1 text-xs ${
                showGuides
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground"
              }`}
            >
              {showGuides ? "On" : "Off"}
            </button>
            {showGuides && (
              <span className="text-xs text-muted-foreground">
                Rulers, centre mark & guide lines — a tick's number counts stitches, matching how
                you'd count on the physical canvas.
              </span>
            )}
          </div>
          {/* Picture guide: a picture laid faintly over the stitches, to check
          the chart against it or paint stitches to match. Display only;
          never stitched or saved. Freehand canvas painters print the picture
          instead (the chart PDF's full-size picture). */}
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Picture guide:</span>
              {traceSourceUrl && (
                <button
                  type="button"
                  onClick={() => setTraceUrl(traceUrl === traceSourceUrl ? null : traceSourceUrl)}
                  aria-pressed={traceUrl === traceSourceUrl}
                  className={`rounded border px-3 py-1 text-xs ${
                    traceUrl === traceSourceUrl
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground"
                  }`}
                >
                  Your design
                </button>
              )}
              <button
                type="button"
                onClick={() => traceInputRef.current?.click()}
                className={`rounded border px-3 py-1 text-xs ${
                  traceUrl && traceUrl !== traceSourceUrl
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground"
                }`}
              >
                Your own photo
              </button>
              {traceUrl && (
                <button
                  type="button"
                  onClick={() => setTraceUrl(null)}
                  className="rounded border border-border bg-card px-3 py-1 text-xs"
                >
                  Hide
                </button>
              )}
              <input
                ref={traceInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setTraceUrl(URL.createObjectURL(f));
                  e.target.value = "";
                }}
              />
            </div>
            {traceUrl && (
              <button
                type="button"
                aria-pressed={traceComparing}
                onPointerDown={(e) => {
                  e.preventDefault();
                  try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
                  setTraceComparing(true);
                }}
                onPointerUp={() => setTraceComparing(false)}
                onPointerCancel={() => setTraceComparing(false)}
                onLostPointerCapture={() => setTraceComparing(false)}
                onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setTraceComparing(true); } }}
                onKeyUp={() => setTraceComparing(false)}
                onBlur={() => setTraceComparing(false)}
                onContextMenu={(e) => e.preventDefault()}
                className={`w-full touch-none select-none rounded border px-3 py-2 text-xs ${
                  traceComparing
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground"
                }`}
              >
                {traceComparing ? "Showing the picture" : "Hold to compare"}
              </button>
            )}
            <p className="text-[11px] italic text-muted-foreground">
              {traceUrl
                ? "The picture sits faintly over the stitches while you paint. Hold Compare to see it at full strength. It is never stitched or saved."
                : "Lay your design, or a photo of your own, faintly over the chart to check the stitches against it. It is never stitched or saved."}
            </p>
          </div>
        </div>
      )}
      {/* Paint controls */}
      {mode === "paint" && canEdit && palette && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
          <div className="flex w-full gap-1" role="group" aria-label="Paint tool">
            {(
              [
                ["brush", "Brush"],
                ["fill", "Fill area"],
                ["pick", "Pick colour"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPaintTool(id)}
                aria-pressed={paintTool === id}
                className={`flex-1 rounded border px-2 py-1.5 text-xs ${
                  paintTool === id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-sm font-medium">Paint colour:</span>
          <QuickColours
            chips={colourChips}
            recent={recentColours}
            value={paintColor}
            onChange={choosePaint}
            palette={palette}
          />
          <label className="flex items-center gap-2 text-xs">
            Brush size:
            <input
              type="range"
              min={1}
              max={9}
              step={1}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value) || 1)}
              className="w-24"
            />
            <span className="w-4 text-center tabular-nums">{brushSize}</span>
          </label>
          <div className="flex gap-1">
            {(["square", "round"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setBrushShape(s)}
                className={`rounded border px-2 py-1 text-xs capitalize ${
                  brushShape === s
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={paintCountOnly}
              onChange={(e) => setPaintCountOnly(e.target.checked)}
            />
            Count only (measure, don't paint)
          </label>
          <span className="text-xs font-medium">
            {paintStrokeCount > 0 ? `${paintStrokeCount} st this stroke` : ""}
          </span>
          {symmetryControl}
          <span className="text-xs text-muted-foreground">
            {paintTool === "fill"
              ? `${Tap} an area to fill every touching stitch of that colour.`
              : paintTool === "pick"
                ? `${Tap} a stitch to paint with its colour.`
                : mouse
                  ? `Click or drag to paint; scroll moves and ${modKey} + scroll zooms. ${altClick} a stitch to paint with its colour. One undo reverses the whole stroke.`
                  : "Tap or drag with one finger; two fingers move and zoom. One undo reverses the whole stroke."}
          </span>
        </div>
      )}
      {/* Cleanup controls */}
      {mode === "cleanup" && canEdit && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Cleanup tool"
          >
            {(
              [
                ["brush", "Tidy brush"],
                ["tap", `${Tap} a speck · scan`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={cleanupTool === id}
                onClick={() => setCleanupTool(id)}
                className={`rounded border px-2 py-1 text-xs ${
                  cleanupTool === id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {cleanupTool === "brush" ? (
            <p className="text-xs text-muted-foreground">
              Brush over a busy area to clear speckle there only. Specks up to the size limit become
              the colour around them when the shades are close; strong contrast such as an eye or a
              highlight is kept. One stroke is one undo.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {Tap} any stray stitch to clean just that spot, or scan the whole chart and review each
              flagged spot one at a time. Some flagged spots are real detail (an eye, a highlight),
              so nothing changes until you say so.
            </p>
          )}
          {cleanupTool === "brush" && (
            <>
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Strength"
              >
                <span className="text-xs">Strength:</span>
                {(
                  [
                    ["gentle", "Gentle"],
                    ["strong", "Strong"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={tidyStrength === id}
                    onClick={() => setTidyStrength(id)}
                    className={`rounded border px-2 py-1 text-xs ${
                      tidyStrength === id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background"
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <span className="text-xs text-muted-foreground">
                  {tidyStrength === "gentle" ? "Near shades only" : "Wider shades; contrast kept"}
                </span>
              </div>
              <SizeSlider
                label="Brush"
                value={tidyBrush}
                min={1}
                max={15}
                step={1}
                display={`${tidyBrush} st`}
                onChange={setTidyBrush}
              />
              {tidyMessage && <p className="text-xs">{tidyMessage}</p>}
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs">
              Speck size up to
              <NumberInput
                min={1}
                max={10}
                value={confettiMaxSize}
                onChange={setConfettiMaxSize}
                className="w-14 rounded border border-border bg-background px-2 py-1 text-xs"
              />
              stitches
            </label>
            {cleanupTool === "tap" && (
              <button
                type="button"
                onClick={scanForConfetti}
                className="rounded border border-border bg-background px-3 py-1 text-xs"
              >
                Scan for confetti
              </button>
            )}
          </div>
          {confettiPreview.length > 0 && confettiReviewIdx != null && (
            <div className="flex flex-wrap items-center gap-2 rounded border border-red-500/40 bg-red-50/60 p-2 dark:bg-red-900/20">
              <span className="text-xs font-medium">
                Spot {confettiReviewIdx + 1} of {confettiPreview.length} — highlighted in red
              </span>
              <button
                type="button"
                onClick={changeCurrentConfettiSpot}
                className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground"
              >
                Change this spot
              </button>
              <button
                type="button"
                onClick={keepCurrentConfettiSpot}
                className="rounded border border-border bg-background px-3 py-1 text-xs"
                title="This is real detail, not confetti -- leave it as-is"
              >
                Keep (not confetti)
              </button>
              <button
                type="button"
                onClick={changeAllRemainingConfetti}
                className="rounded border border-border bg-background px-3 py-1 text-xs"
                title="Change every remaining spot except ones you've already chosen to keep"
              >
                Change all remaining
              </button>
            </div>
          )}
          {confettiPreview.length > 0 && confettiReviewIdx == null && (
            <div className="flex flex-wrap items-center gap-2 rounded border border-emerald-500/40 bg-emerald-50/60 p-2 dark:bg-emerald-900/20">
              <span className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                Reviewed all {confettiPreview.length} spot{confettiPreview.length === 1 ? "" : "s"}
                {confettiSkipped.size > 0 ? ` — kept ${confettiSkipped.size}.` : "."}
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfettiPreview([]);
                  setConfettiSkipped(new Set());
                }}
                className="rounded border border-border bg-background px-2 py-1 text-xs"
              >
                Clear preview
              </button>
            </div>
          )}
        </div>
      )}
      {/* Shapes controls */}
      {mode === "shapes" && canEdit && palette && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            {symmetryControl}
            <span className="text-sm">Colour:</span>
            <QuickColours
              chips={colourChips}
              recent={recentColours}
              value={paintColor}
              onChange={choosePaint}
              palette={palette}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Shape:</span>
            {(["line", "rect", "circle", "triangle"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setShapeKind(k)}
                className={`rounded border px-3 py-1 text-xs ${
                  shapeKind === k
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {k === "line"
                  ? "Line"
                  : k === "rect"
                    ? "Rectangle"
                    : k === "circle"
                      ? "Circle"
                      : "Triangle"}
              </button>
            ))}
            {(shapeKind === "rect" || shapeKind === "circle" || shapeKind === "triangle") && (
              <>
                <span className="text-xs text-muted-foreground">·</span>
                {(["outline", "filled"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setRectFillMode(f)}
                    className={`rounded border px-3 py-1 text-xs capitalize ${
                      rectFillMode === f
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </>
            )}
          </div>
          {!(
            (shapeKind === "rect" || shapeKind === "circle" || shapeKind === "triangle") &&
            rectFillMode === "filled"
          ) && (
            <label className="flex items-center gap-2 text-xs">
              Thickness:
              <input
                type="range"
                min={1}
                max={6}
                step={1}
                value={shapeThickness}
                onChange={(e) => setShapeThickness(Number(e.target.value) || 1)}
                className="w-24"
              />
              <span className="w-4 text-center tabular-nums">{shapeThickness}</span>
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            Drag on the chart from one corner/end to the other. Release to commit — one undo
            reverses the whole shape.
          </p>
        </div>
      )}
      {/* Motifs controls */}
      {mode === "motifs" && canEdit && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <div className="flex flex-wrap gap-2">
            {onAddMotifFromLibrary && (
              <button
                type="button"
                onClick={onAddMotifFromLibrary}
                className="rounded bg-primary px-3 py-1.5 text-xs text-primary-foreground"
              >
                Add from Motif Library
              </button>
            )}
            {onAddText && (
              <button
                type="button"
                onClick={onAddText}
                className="rounded bg-primary px-3 py-1.5 text-xs text-primary-foreground"
              >
                Add text
              </button>
            )}
          </div>
          {!placedMotifs || placedMotifs.length === 0 ? (
            <p className="text-xs italic text-muted-foreground">
              No placed motifs yet. Add one from the Motif Library, or add text, and it'll stay movable
              here until you flatten it.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {Tap} a motif, lettering or monogram on the chart to select it, then drag to move. Use Size to make it bigger or smaller.
              </p>
              {[
                { title: "Text", items: [...placedMotifs].reverse().filter((pm) => pm.lettering || pm.id.startsWith("text-")) },
                { title: "Motifs", items: [...placedMotifs].reverse().filter((pm) => !(pm.lettering || pm.id.startsWith("text-"))) },
              ].filter((g) => g.items.length > 0).map((group) => (
              <div key={group.title} className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{group.title}</p>
              <ul className="space-y-1">
                {group.items.map((pm) => {
                  const isSel = selectedMotifId === pm.id;
                  return (
                    <li
                      key={pm.id}
                      onClick={() => setSelectedMotifId(pm.id)}
                      className={`cursor-pointer rounded border px-2 py-1.5 ${
                        isSel ? "border-primary bg-primary/10" : "border-border bg-background"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium">{pm.name}</span>
                        <div className="flex flex-wrap gap-1">
                          {onMotifSize && pm.sizes && pm.sizes.length > 1 && (
                            <div className="flex items-center overflow-hidden rounded border border-primary/40 bg-background" role="group" aria-label="Motif size">
                              {pm.sizes.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMotifSize(pm.id, s);
                                  }}
                                  aria-pressed={pm.size === s}
                                  className={`px-2 py-0.5 text-[11px] ${pm.size === s ? "bg-primary text-primary-foreground" : ""}`}
                                >
                                  {MOTIF_SIZE_LABEL[s]}
                                </button>
                              ))}
                            </div>
                          )}
                          {onMotifResize && (
                            <div className="flex items-center gap-1 rounded border border-primary/40 bg-background px-1 py-0.5">
                              <span className="pl-1 text-[11px] text-muted-foreground">{pm.sizes ? "Enlarge" : "Size"}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMotifResize(pm.id, (pm.sizeStep ?? pm.scale) - 1);
                                }}
                                disabled={(pm.sizeStep ?? pm.scale) <= (pm.sizes ? 1 : -2)}
                                className="px-1.5 text-[11px] disabled:opacity-40"
                                title="Smaller"
                              >
                                −
                              </button>
                              <span className="text-[11px] tabular-nums">
                                {(() => {
                                  const st = pm.sizeStep ?? pm.scale;
                                  return st >= 1 ? `${st}×` : `1/${2 - st}`;
                                })()}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMotifResize(pm.id, (pm.sizeStep ?? pm.scale) + 1);
                                }}
                                disabled={(pm.sizeStep ?? pm.scale) >= 10}
                                className="px-1.5 text-[11px] disabled:opacity-40"
                                title="Larger"
                              >
                                +
                              </button>
                            </div>
                          )}
                          {onMotifReorder && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMotifReorder(pm.id, "forward");
                                }}
                                className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                              >
                                Bring forward
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMotifReorder(pm.id, "backward");
                                }}
                                className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                              >
                                Send back
                              </button>
                            </>
                          )}
                          {onMotifRotate && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMotifRotate(pm.id);
                              }}
                              className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                            >
                              Rotate 90°
                            </button>
                          )}
                          {onMotifFlip && !pm.lettering && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMotifFlip(pm.id, "h");
                                }}
                                className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                                title="Mirror the motif left to right"
                              >
                                Flip horizontal
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMotifFlip(pm.id, "v");
                                }}
                                className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                                title="Mirror the motif top to bottom"
                              >
                                Flip vertical
                              </button>
                            </>
                          )}
                          {onMotifFlatten && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMotifFlatten(pm.id);
                              }}
                              className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                            >
                              Flatten
                            </button>
                          )}
                          {onMotifToggleBackground && !pm.lettering && (!pm.size || pm.size === "large") && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMotifToggleBackground(pm.id);
                              }}
                              aria-pressed={!!pm.keepBackground}
                              className="rounded border border-border bg-background px-2 py-0.5 text-[11px]"
                              title="Include the motif's own background colour"
                            >
                              {pm.keepBackground ? "Background: on" : "Background: off"}
                            </button>
                          )}
                          {onMotifRemove && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (window.confirm(`Remove "${pm.name}" from the chart?`))
                                  onMotifRemove(pm.id);
                              }}
                              className="rounded border border-destructive/50 bg-background px-2 py-0.5 text-[11px] text-destructive"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                      {pm.lettering && renderLetteringSettings && (
                        <div className="mt-2 border-t border-border/60 pt-2" onClick={(e) => e.stopPropagation()}>
                          {renderLetteringSettings(pm.id)}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              </div>
              ))}
              <p className="text-[11px] italic text-muted-foreground">
                A placed motif always draws on top of painting. Flatten it to bake it into the chart
                permanently and paint over it.
              </p>
            </>
          )}
        </div>
      )}
      {/* Lasso controls */}
      {mode === "lasso" && canEdit && palette && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Freeform selection:</span>
            <span className="text-xs text-muted-foreground">
              {lassoSelection.size > 0
                ? `${lassoSelection.size} stitches`
                : "Draw a shape on the chart to select an area"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Fill colour:</span>
            <QuickColours
              chips={colourChips}
              recent={recentColours}
              value={paintColor}
              onChange={choosePaint}
              palette={palette}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {/* The same actions as Select, on the freeform shape. */}
            <button
              type="button"
              onClick={copyLassoSelection}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={cutLassoSelection}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Copy, then clear the shape to the colour around it"
            >
              Cut
            </button>
            <button
              type="button"
              onClick={deleteLassoArea}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Clear the shape to the colour around it"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={selectAllLasso}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Select all
            </button>
            {onSaveAsMotif && (
              <button
                type="button"
                onClick={saveLassoAsMotif}
                disabled={lassoSelection.size === 0}
                className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
                title="Save this selection to your Motif Library"
              >
                Save as Motif
              </button>
            )}
            <button
              type="button"
              onClick={liftLassoSelection}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Move the selected stitches; original is cleared with the surrounding colour"
            >
              Move
            </button>
            <button
              type="button"
              onClick={liftLassoSelection}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Resize the selected stitches; drag any corner handle"
            >
              Resize
            </button>
            <button
              type="button"
              onClick={pasteClipboard}
              disabled={!clipboard}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Paste{clipboard ? ` (${clipboard.w}×${clipboard.h})` : ""}
            </button>
            <button
              type="button"
              onClick={() => transformLassoSelection("mirrorH")}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Flip Horizontal
            </button>
            <button
              type="button"
              onClick={() => transformLassoSelection("mirrorV")}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Flip Vertical
            </button>
            <button
              type="button"
              onClick={() => transformLassoSelection("rot180")}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Rotate 180°
            </button>
            <button
              type="button"
              onClick={() => transformLassoSelection("rot90")}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Rotate 90°
            </button>
            <button
              type="button"
              onClick={fillLassoWithPaint}
              disabled={lassoSelection.size === 0 || !paintColor}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Fill
            </button>
            <button
              type="button"
              onClick={clearLassoSelection}
              disabled={lassoSelection.size === 0}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Deselect
            </button>
          </div>
          {selectionColoursList}
          <p className="text-[11px] italic text-muted-foreground">
            Move and Resize switch to Select, where you place the stitches and press Apply.
          </p>
          {hasPlacedMotifs && (
            <p className="text-[11px] italic text-muted-foreground">
              Moving, flipping, turning or clearing stitches of a placed motif turns that motif into
              ordinary stitches. To flip or turn a motif and keep it movable, use its own buttons in
              Motifs.
            </p>
          )}
        </div>
      )}
      {/* Select controls */}
      {mode === "select" && canEdit && palette && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Selection:</span>
            <span className="text-xs text-muted-foreground">
              {selSize
                ? `${selSize.w} × ${selSize.h} stitches`
                : "Drag on the chart to select an area"}
            </span>
          </div>
          {selectionColoursList}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copySelection}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={cutSelection}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Copy, then clear the area to the colour around it"
            >
              Cut
            </button>
            <button
              type="button"
              onClick={clearSelectionArea}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Clear the area to the colour around it"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={selectAll}
              className="rounded border border-border bg-background px-3 py-1 text-xs"
            >
              Select all
            </button>
            {onSaveAsMotif && (
              <button
                type="button"
                onClick={saveSelectionAsMotif}
                disabled={!selSize}
                className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
                title="Save this selection to your Motif Library"
              >
                Save as Motif
              </button>
            )}
            <button
              type="button"
              onClick={liftSelection}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Move the selected stitches; original is cleared with the surrounding colour"
            >
              Move
            </button>
            <button
              type="button"
              onClick={liftSelection}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
              title="Resize the selected stitches; drag any corner handle"
            >
              Resize
            </button>
            <button
              type="button"
              onClick={pasteClipboard}
              disabled={!clipboard}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Paste{clipboard ? ` (${clipboard.w}×${clipboard.h})` : ""}
            </button>
            <button
              type="button"
              onClick={() => transformSelection("mirrorH")}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Flip Horizontal
            </button>
            <button
              type="button"
              onClick={() => transformSelection("mirrorV")}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Flip Vertical
            </button>
            <button
              type="button"
              onClick={() => transformSelection("rot180")}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Rotate 180°
            </button>
            <button
              type="button"
              onClick={() => transformSelection("rot90")}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Rotate 90°
            </button>
            <button
              type="button"
              onClick={fillSelectionWithPaint}
              disabled={!selSize || !paintColor}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Fill
            </button>
            <button
              type="button"
              onClick={() => setSelRect(null)}
              disabled={!selSize}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Deselect
            </button>
          </div>
          {hasPlacedMotifs && (
            <p className="text-[11px] italic text-muted-foreground">
              Moving, flipping, turning or clearing stitches of a placed motif turns that motif into
              ordinary stitches. To flip or turn a motif and keep it movable, use its own buttons in
              Motifs.
            </p>
          )}
          {floating && (
            <div className="flex flex-wrap items-center gap-2 rounded border border-emerald-500/40 bg-emerald-50/60 p-2 dark:bg-emerald-900/20">
              <span className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                {floating.origin ? "Move / Resize" : "Floating paste"}: {floating.w} × {floating.h}{" "}
                stitches
              </span>
              <span className="text-xs text-muted-foreground">
                Drag inside to move · drag any green corner to resize
                {floating.origin ? " · original location clears on Apply" : ""}
              </span>
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={floating.lockAspect !== false}
                  onChange={(e) =>
                    setFloating((f) => (f ? { ...f, lockAspect: e.target.checked } : f))
                  }
                />
                Lock aspect ratio
              </label>
              <FloatingSizeSliders
                floating={floating}
                maxW={chart.width}
                maxH={chart.height}
                onSize={setFloatingSize}
              />
              <button
                type="button"
                onClick={resetFloatingSize}
                className="rounded border border-border bg-background px-2 py-1 text-xs"
              >
                Original size
              </button>
              <button
                type="button"
                onClick={rotateFloating}
                className="rounded border border-border bg-background px-2 py-1 text-xs"
              >
                Rotate 90°
              </button>
              <button
                type="button"
                onClick={applyFloating}
                className="rounded border border-emerald-600 bg-emerald-600 px-3 py-1 text-xs text-white"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={cancelFloating}
                className="rounded border border-border bg-background px-3 py-1 text-xs"
              >
                Cancel
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Fill colour:</span>
            <QuickColours
              chips={colourChips}
              recent={recentColours}
              value={paintColor}
              onChange={choosePaint}
              palette={palette}
            />
          </div>
        </div>
      )}
      {/* Progress controls */}
      {mode === "progress" && !keyOpen && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
          <button
            type="button"
            onClick={() => setStitching(true)}
            className="rounded bg-primary px-3 py-1.5 text-xs text-primary-foreground"
          >
            Start stitching (full screen)
          </button>
          <span className="text-xs text-muted-foreground">
            {Tap} or drag to mark stitches complete.
          </span>
          {progressSaveState && (
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {SAVE_STATE_TEXT[progressSaveState]}
            </span>
          )}
          {progressStatsValue && (
            <span className="text-xs font-medium">
              {progressStatsValue.completed} / {progressStatsValue.totalStitchable} st (
              {progressStatsValue.percent}%)
            </span>
          )}
          <span className="w-full text-xs text-muted-foreground">
            {mouse ? `${altClick} a stitch to mark its whole patch.` : "Long-press a stitch to mark its whole patch."} {Tap} a colour to see only it.
          </span>
          {colourProgress.size > 0 && (
            <ul className="w-full space-y-1" aria-label="Stitches left per colour">
              {chart.palette
                .map((entry, idx) => {
                  if (!entry || entry.id === NOT_STITCHABLE) return null;
                  const p = colourProgress.get(entry.id);
                  if (!p || p.total === 0) return null;
                  const left = p.total - p.completed;
                  return { entry, idx, p, left };
                })
                .filter((r): r is NonNullable<typeof r> => r !== null)
                .sort((a, b) => b.left - a.left)
                .map(({ entry, idx, p, left }) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => setHighlightIdx((h) => (h === idx ? null : idx))}
                      aria-pressed={highlightIdx === idx}
                      className={`flex w-full items-center gap-2 rounded border px-2 py-1 text-left text-xs ${highlightIdx === idx ? "border-primary bg-primary/10" : "border-border bg-background"}`}
                    >
                      <SymbolSwatch
                        entry={entry}
                        symbol={
                          isBackground(entry) ? BACKGROUND_SYMBOL : resolvedSymbols.byIndex[idx]
                        }
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {isBackground(entry) ? backgroundLabel(entry) : entry.name}
                      </span>
                      <span className="h-1.5 w-16 overflow-hidden rounded bg-muted">
                        <span
                          className="block h-full bg-primary"
                          style={{ width: `${(100 * p.completed) / p.total}%` }}
                        />
                      </span>
                      <span className="w-20 text-right tabular-nums">
                        {left === 0 ? "done" : `${left} left`}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
      {/* Stitches controls */}
      {mode === "lines" && canEdit && palette && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            Outlines are stitched over the top, hole to hole (backstitch), for faces, lettering and fine
            detail. {Tap} a hole to start, {tap} each corner in turn, then {tap} the last hole again or press
            Finish. Press and drag draws a single straight line.
          </p>
          <div className="flex w-full gap-1" role="group" aria-label="Outline tool">
            {([["draw", "Draw"], ["erase", "Erase a line"]] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => { setLineTool(id); setLineDraft(null); }}
                aria-pressed={lineTool === id}
                className={`flex-1 rounded border px-2 py-1.5 text-xs ${
                  lineTool === id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {lineTool === "draw" && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">Outline thread:</span>
              <QuickColours
                chips={colourChips}
                recent={recentColours}
                value={lineColor}
                onChange={(c: ThreadColor) => { setLineColor(c); noteRecent(c); }}
                palette={palette}
              />
            </div>
          )}
          {lineTool === "draw" && !lineColor && (
            <p className="text-xs italic text-muted-foreground">Choose an outline thread to start.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => finishLine()}
              disabled={!lineDraft || lineDraft.length < 4}
              className="rounded border border-primary bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
            >
              Finish line
            </button>
            <button
              type="button"
              onClick={() => setLineDraft(null)}
              disabled={!lineDraft}
              className="rounded border border-border bg-background px-3 py-1 text-xs disabled:opacity-50"
            >
              Cancel
            </button>
            <span className="text-xs text-muted-foreground">
              {(chart.lines?.length ?? 0) === 1 ? "1 outline" : `${chart.lines?.length ?? 0} outlines`} on the chart
            </span>
          </div>
        </div>
      )}
      {mode === "stitches" && canEdit && (
        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            Give an area a decorative stitch. Everything else is tent stitch, basketweave or
            continental as chosen in the shopping list. Yarn amounts and the printed stitch guide
            follow what you set here.
          </p>
          {/* As many tiles across as the panel has room for, each at least
              5.25rem wide: three in the desktop side panel, four on a phone
              (Delaney, 27 Dec 2026: eight across the desktop panel overlapped).
              Sized by the panel, not the screen, which is wide on desktop
              while the panel is narrow. */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2">
            {[{ id: "tent", name: "Tent (standard)" }, ...DECORATIVE_STITCHES].map((st) => (
              <button
                key={st.id}
                type="button"
                aria-pressed={stitchChoice === st.id}
                onClick={() => setStitchChoice(st.id)}
                className={`flex min-w-0 flex-col items-center justify-start gap-1.5 overflow-hidden rounded border px-1.5 py-2 text-center text-xs leading-tight ${
                  stitchChoice === st.id
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                <span className="shrink-0"><StitchDiagram id={st.id} size={48} /></span>
                <span className="w-full break-words">{st.name}</span>
              </button>
            ))}
          </div>
          <p className="text-xs">
            {stitchChoice === "tent"
              ? "Tent: returns an area to plain tent stitch."
              : `${STITCH_BY_ID.get(stitchChoice)?.name}: ${STITCH_BY_ID.get(stitchChoice)?.description}`}
          </p>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Apply by">
            {(
              [
                ["area", `${Tap} an area`],
                ["brush", "Brush"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={stitchApply === id}
                onClick={() => setStitchApply(id)}
                className={`rounded border px-2 py-1 text-xs ${
                  stitchApply === id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background"
                }`}
              >
                {label}
              </button>
            ))}
            <span className="text-xs text-muted-foreground">
              {stitchApply === "area"
                ? `${Tap} a patch of colour (the background works well). ${Tap} again to clear it.`
                : "Drag over the stitches to change."}
            </span>
          </div>
          {stitchApply === "brush" && (
            <SizeSlider
              label="Brush"
              value={stitchBrush}
              min={1}
              max={15}
              step={1}
              display={`${stitchBrush} st`}
              onChange={setStitchBrush}
            />
          )}
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={showStitchTexture}
              onChange={(e) => setShowStitchTexture(e.target.checked)}
            />
            Show stitch lines on the chart (with every tool)
          </label>
          {stitchSummary.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium">In this chart</p>
              {stitchSummary.map((row) => (
                <div key={row.id} className="flex items-center gap-2 text-xs">
                  <StitchDiagram id={row.id} size={24} />
                  <span className="flex-1">
                    {row.name} · {row.count} st
                  </span>
                  <button
                    type="button"
                    onClick={() => clearStitchKind(row.id)}
                    className="rounded border border-border bg-background px-2 py-1"
                  >
                    Back to tent
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Tile Fill controls */}
      {mode === "tileFill" && canEdit && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
          <span className="text-xs text-muted-foreground">
            {Tap} any coloured area to select it — the whole connected patch fills at once.
          </span>
          <span className="text-xs text-muted-foreground">
            Selected: {tileFillSelection.size} st
          </span>
          <button
            type="button"
            onClick={onTileFillPickMotif}
            className="rounded border border-border bg-background px-3 py-1 text-xs"
          >
            {tileFillMotifName ? `Motif: ${tileFillMotifName}` : "Choose motif…"}
          </button>
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-muted-foreground">Layout:</span>
            {TILE_LAYOUTS.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={tileFillLayout === l.id}
                onClick={() => {
                  setTileFillLayout(l.id);
                  if (tileFillSelection.size === 0) onTileFillRescale?.(tileFillScale, l.id);
                }}
                className={`rounded border px-2 py-1 text-xs ${
                  tileFillLayout === l.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <span className="text-xs text-muted-foreground">Scale:</span>
            {([0.5, 1, 2, 3] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  // Only 1/2x needs the destructive-sampling warning, and only
                  // when actually switching TO it (not on every render, and
                  // not when it's already the active scale).
                  if (s === 0.5 && tileFillScale !== 0.5) {
                    const ok = window.confirm(
                      "Shrinking to \u00bd size samples the dominant colour of each 2\u00d72 block. On motifs with fine 1-stitch detail this can lose some of that detail. Flat colour-block motifs (most needlepoint) hold up well. Continue?",
                    );
                    if (!ok) return;
                  }
                  setTileFillScale(s);
                  if (tileFillSelection.size === 0) onTileFillRescale?.(s, tileFillLayout);
                }}
                className={`rounded border px-2 py-1 text-xs ${
                  tileFillScale === s
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {s === 0.5 ? "\u00bdx" : `${s}x`}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!onTileFillApply || tileFillSelection.size === 0) return;
              onTileFillApply(Array.from(tileFillSelection), tileFillScale, tileFillLayout);
              setTileFillSelection(new Set());
              setTileFillJustApplied(true);
            }}
            disabled={tileFillSelection.size === 0 || !tileFillMotifName}
            className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
          >
            Apply tile fill
          </button>
          {past.length > 0 && tileFillSelection.size === 0 && (
            <button
              type="button"
              onClick={() => { undo(); setTileFillJustApplied(false); }}
              className="rounded border border-border bg-background px-2 py-1 text-xs"
            >
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setTileFillSelection(new Set())}
            disabled={tileFillSelection.size === 0}
            className="rounded border border-border bg-background px-2 py-1 text-xs disabled:opacity-50"
          >
            Clear selection
          </button>
        </div>
      )}
      {/* Background controls (selection hint) */}
      {mode === "background" && canEdit && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
          <span className="w-full text-xs text-muted-foreground">
            {bgSelectBy === "area"
              ? `${Tap} an area to add it, and again to remove it. For a small gap, such as between an animal's legs, draw a loose circle round it: only the gap is taken.`
              : "Drag over stitches to select them one by one."}
          </span>
          <div className="flex gap-1">
            {(["area", "stitch"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setBgSelectBy(m)}
                aria-pressed={bgSelectBy === m}
                className={`rounded border px-2 py-1 text-xs ${
                  bgSelectBy === m
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background"
                }`}
              >
                {m === "area" ? `${Tap} or circle` : "Stitch by stitch"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={selectLikelyBackground}
            className="rounded border border-border bg-background px-2 py-1 text-xs"
          >
            Select background
          </button>
          {placedMotifs && placedMotifs.length > 0 && (
            <p className="w-full text-[11px] text-muted-foreground">
              Lettering and motifs show faintly while you fill. Tapping takes only the area you can see, such as the space inside a frame, and the colour goes underneath them too. They come back on top when you leave Background.
            </p>
          )}
          {insideBorder && (
            <label className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={bgInsideOnly}
                onChange={(e) => {
                  const on = e.target.checked;
                  setBgInsideOnly(on);
                  if (on && insideBorder.length === chart.width * chart.height)
                    setSelection((prev) => new Set([...prev].filter((i) => insideBorder[i] === 1)));
                }}
              />
              Inside the border only
            </label>
          )}
          {bgGaps.gaps.length > 0 && (
            <label className="flex w-full items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={bgGaps.gaps.every((p) => p.every((i) => selection.has(i)))}
                onChange={() => toggleGaps(bgGaps.gaps)}
              />
              {bgGaps.known
                ? `Gaps in the design (${bgGaps.gaps.length})`
                : `Areas of the same colour inside the design (${bgGaps.gaps.length})`}
            </label>
          )}
          {bgGaps.known && bgGaps.specks.length > 0 && (
            <label className="flex w-full items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={bgGaps.specks.every((p) => p.every((i) => selection.has(i)))}
                onChange={() => toggleGaps(bgGaps.specks)}
              />
              {`Tiny spots of 1 to 3 stitches (${bgGaps.specks.length}): gaps, or highlights to keep`}
            </label>
          )}
          {bgGaps.known && selection.size > 0 && [...bgGaps.gaps, ...bgGaps.specks].some((p) => p.some((i) => !selection.has(i))) && (
            <p className="w-full text-[11px] text-muted-foreground">Gaps not chosen yet show pink on the chart.</p>
          )}
          {/* Whole colours at a tap: this used to be done from the Colour Key's
          rows, which now has its own tab. */}
          <div className="w-full space-y-1.5">
            <span className="text-xs text-muted-foreground">
              {Tap} a colour to add or remove every stitch of it:
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Select by colour">
              {chart.palette.map((entry, idx) => {
                if (!entry || entry.id === NOT_STITCHABLE || usageFor(chart.usage, idx, entry.id) <= 0) return null;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => toggleAllOfColor(idx)}
                    aria-label={`Add or remove every stitch of ${isBackground(entry) ? backgroundLabel(entry) : entry.name}`}
                    className="flex items-center gap-1.5 rounded border border-border bg-background px-2 py-1 text-xs hover:border-primary"
                  >
                    <SymbolSwatch entry={entry} symbol={resolvedSymbols.byIndex[idx]} />
                    {isBackground(entry) ? backgroundLabel(entry) : threadCodeOf(entry)}
                  </button>
                );
              })}
            </div>
          </div>
          <span className="text-xs text-muted-foreground">Selected: {selection.size} st</span>
          <button
            type="button"
            onClick={() => setSelection(new Set())}
            disabled={selection.size === 0}
            className="rounded border border-border bg-background px-2 py-1 text-xs disabled:opacity-50"
          >
            Clear selection
          </button>
          {selectionColoursList}
        </div>
      )}
      {mode === "background" && canEdit && palette && (
        <div className="rounded-md border border-border bg-card p-4">
          <h4 className="font-serif text-lg">Background Fill</h4>
          <div className="mt-3 flex flex-wrap gap-2">
            {(["solid", "stripes", "gingham", "bargello", ...NEW_PATTERNS] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFillType(t)}
                className={`rounded border px-3 py-1 text-xs capitalize ${
                  fillType === t
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {NEW_PATTERNS.includes(t as PatternId) ? patternInfo(t).name : t}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-3">
            {newPattern && (
              <>
                <PatternThreads
                  key={newPattern}
                  colours={newPatternColours}
                  setColours={(next) =>
                    setPatternColors((prev) => ({
                      ...prev,
                      [newPattern]: typeof next === "function" ? next(newPatternColours) : next,
                    }))
                  }
                  labels={patternInfo(newPattern).slots.map((s) => s.label)}
                  chips={colourChips.filter((c) => !c.background)}
                  recent={recentColours}
                  palette={palette}
                  onPicked={noteRecent}
                />
                <div className="flex items-center gap-2" role="group" aria-label="Pattern size">
                  <span className="text-sm">Pattern size:</span>
                  {([[1, "Small"], [2, "Medium"], [3, "Large"]] as [PatternSize, string][]).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setPatternSize(v)}
                      aria-pressed={patternSize === v}
                      className={`rounded border px-3 py-1 text-xs ${
                        patternSize === v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-xs italic text-muted-foreground">{patternInfo(newPattern).about}</p>
              </>
            )}

            {fillType === "solid" && (
              <div className="flex items-center gap-3">
                <span className="text-sm">Thread:</span>
                <QuickColours
                  chips={colourChips.filter((c) => !c.background)}
                  recent={recentColours}
                  value={solidColor}
                  onChange={(c) => {
                    setSolidColor(c);
                    noteRecent(c);
                  }}
                  palette={palette}
                />
              </div>
            )}

            {fillType === "stripes" && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">Threads (2–4):</span>
                  <PatternThreads
                    colours={stripeColors}
                    setColours={setStripeColors}
                    chips={colourChips.filter((c) => !c.background)}
                    recent={recentColours}
                    palette={palette}
                    onPicked={noteRecent}
                  />
                  {stripeColors.length < 4 && (
                    <button
                      type="button"
                      onClick={() => setStripeColors((a) => [...a, null])}
                      className="rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      + Add
                    </button>
                  )}
                  {stripeColors.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setStripeColors((a) => a.slice(0, -1))}
                      className="rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      − Remove
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-sm">
                    Width:
                    <NumberInput
                      min={1}
                      max={20}
                      value={stripeWidth}
                      onChange={setStripeWidth}
                      className="w-16 rounded border border-border bg-background px-2 py-1 text-sm"
                    />
                    st
                  </label>
                  <div className="flex gap-2">
                    {(["horizontal", "vertical"] as const).map((o) => (
                      <button
                        key={o}
                        type="button"
                        onClick={() => setStripeOrientation(o)}
                        className={`rounded border px-3 py-1 text-xs capitalize ${
                          stripeOrientation === o
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background"
                        }`}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {fillType === "gingham" && (
              <>
                <PatternThreads
                  colours={ginghamColors}
                  setColours={setGinghamColors}
                  labels={["Base (light)", "Blend (mid)", "Check (dark)"]}
                  chips={colourChips.filter((c) => !c.background)}
                  recent={recentColours}
                  palette={palette}
                  onPicked={noteRecent}
                />
                <label className="flex items-center gap-2 text-sm">
                  Check size:
                  <NumberInput
                    min={1}
                    max={20}
                    value={ginghamBlockSize}
                    onChange={setGinghamBlockSize}
                    className="w-16 rounded border border-border bg-background px-2 py-1 text-sm"
                  />
                  st per band
                </label>
                <p className="text-xs italic text-muted-foreground">
                  Classic woven check: pick a light base, a dark main, and the mid blend where they
                  cross -- like your original gingham motif's 4-stitch check.
                </p>
              </>
            )}

            {fillType === "bargello" && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Bargello pattern">
                  {BARGELLO_PATTERNS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={bargelloPatternId === p.id}
                      onClick={() => {
                        setBargelloPatternId(p.id);
                        // Offer as many thread slots as the pattern is designed
                        // around, keeping any already chosen.
                        setBargelloColors((arr) =>
                          Array.from({ length: Math.max(p.shades, arr.filter(Boolean).length) }, (_, i) => arr[i] ?? null),
                        );
                      }}
                      className={`flex flex-col items-start gap-1 rounded border p-1.5 text-left text-xs ${
                        bargelloPatternId === p.id
                          ? "border-primary ring-2 ring-primary ring-offset-1"
                          : "border-border bg-background"
                      }`}
                    >
                      <BargelloSwatch pattern={p} colours={bargelloColors} />
                      <span className="font-medium">{p.name}</span>
                      {p.aka?.length ? (
                        <span className="text-[10px] text-muted-foreground">Also: {p.aka.join(", ")}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {BARGELLO_PATTERNS.find((p) => p.id === bargelloPatternId)?.about} The fill starts in the middle of the
                  area, as bargello is worked.
                </p>
                <div className="flex items-center gap-2" role="group" aria-label="Pattern size">
                  <span className="text-sm">Pattern size:</span>
                  <button
                    type="button"
                    onClick={() => setBargelloScale((k) => Math.max(1, k - 1))}
                    disabled={bargelloScale <= 1}
                    aria-label="Smaller pattern"
                    className="rounded border border-border bg-background px-2 py-0.5 text-sm disabled:opacity-40"
                  >
                    −
                  </button>
                  <span className="min-w-[2.5rem] text-center text-sm tabular-nums">{bargelloScale}×</span>
                  <button
                    type="button"
                    onClick={() => setBargelloScale((k) => Math.min(6, k + 1))}
                    disabled={bargelloScale >= 6}
                    aria-label="Larger pattern"
                    className="rounded border border-border bg-background px-2 py-0.5 text-sm disabled:opacity-40"
                  >
                    +
                  </button>
                  {bargelloScale > 1 && (
                    <span className="text-xs text-muted-foreground">
                      Stitches over {(() => {
                        const p = BARGELLO_PATTERNS.find((q) => q.id === bargelloPatternId);
                        if (!p) return "";
                        const lens = p.kind === "line" ? [...new Set(p.rows)] : [p.length];
                        return lens.map((l) => l * bargelloScale).join(" and ");
                      })()} threads
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">
                    Threads, palest first (designed for{" "}
                    {BARGELLO_PATTERNS.find((p) => p.id === bargelloPatternId)?.shades}):
                  </span>
                  <PatternThreads
                    colours={bargelloColors}
                    setColours={setBargelloColors}
                    chips={colourChips.filter((c) => !c.background)}
                    recent={recentColours}
                    palette={palette}
                    onPicked={noteRecent}
                  />
                  {bargelloColors.length < 8 && (
                    <button
                      type="button"
                      onClick={() => setBargelloColors((a) => [...a, null])}
                      className="rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      + Add
                    </button>
                  )}
                  {bargelloColors.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setBargelloColors((a) => a.slice(0, -1))}
                      className="rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      − Remove
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            {lastFillRef.current && selection.size === 0 && (
              <span className="w-full text-xs text-muted-foreground">
                {Tap} another pattern or thread to try it on the same area. Undo goes back to before the fill.
              </span>
            )}
            {!fillReady && !(lastFillRef.current && selection.size === 0) && (
              <span className="text-xs text-muted-foreground">
                {selection.size === 0
                  ? "Select an area on the chart first."
                  : fillType === "solid"
                    ? "Choose a thread."
                    : fillType === "stripes"
                      ? "Choose at least two threads."
                      : fillType === "gingham"
                        ? "Choose all three threads."
                        : "Choose at least two threads."}
              </span>
            )}
            <button
              type="button"
              onClick={applyFill}
              disabled={!fillReady}
              className="rounded bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
            >
              Apply fill
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={
        stitching
          ? "fixed inset-0 z-[70] flex flex-col gap-2 bg-background p-2"
          : `space-y-6${isWide ? "" : " pb-[88px]"}`
      }
      style={
        stitching
          ? {
              paddingTop: "max(0.5rem, env(safe-area-inset-top))",
              paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
            }
          : isWide
            ? undefined
            : { paddingBottom: "calc(88px + env(safe-area-inset-bottom))" }
      }
      role={stitching ? "dialog" : undefined}
      aria-label={stitching ? "Stitching" : undefined}
    >
      {stitching && stitchingTopBar}
      {/* Persistent strip: Undo/Redo (desktop; on a phone they sit on the chart). */}
      <div className={`flex flex-wrap items-center gap-2${isWide && !stitching ? "" : " hidden"}`}>
        {canEdit && (
          <>
            <button
              type="button"
              onClick={undo}
              disabled={past.length === 0}
              className="flex items-center gap-1.5 rounded border border-border bg-card px-3 py-1.5 text-sm disabled:opacity-50"
            >
              <Undo2 size={15} aria-hidden="true" /> Undo
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={future.length === 0}
              className="flex items-center gap-1.5 rounded border border-border bg-card px-3 py-1.5 text-sm disabled:opacity-50"
            >
              <Redo2 size={15} aria-hidden="true" /> Redo
            </button>
            <div className="mx-2 h-6 w-px bg-border" />
          </>
        )}
        {/* Zoom: on the chart itself (top right), with pinch and Ctrl+scroll. */}
        <span className="text-xs text-muted-foreground">{Math.round(zoom * 100)}%</span>
        {highlightIdx !== null && chart.palette[highlightIdx] && (
          <button
            type="button"
            onClick={() => setHighlightIdx(null)}
            className="flex items-center gap-1.5 rounded border border-primary bg-primary/10 px-2 py-1 text-xs"
          >
            <span
              className="h-3 w-3 rounded-sm border border-border"
              style={{ backgroundColor: chart.palette[highlightIdx].hex }}
            />
            Showing {chart.palette[highlightIdx].name} only · Show all
          </button>
        )}
      </div>

      {/* Anchored canvas: rail + panel are flex siblings of the canvas, so
          opening or closing a tool panel never shifts the canvas. */}
      {mode === "none" && !stitching && (
        <p className="text-xs text-muted-foreground">
          {mouse
            ? `No tool selected. Scroll to move the chart, ${modKey} + scroll or pinch to zoom, and drag to measure an area.`
            : "No tool selected. One finger moves the chart, carrying on to move the page at its edge, and two fingers zoom."}
        </p>
      )}

      <div
        className={
          stitching
            ? "flex min-h-0 flex-1 flex-col"
            : isWide
              ? "flex items-start gap-4"
              : "space-y-4"
        }
      >
        {stitching ? null : isWide ? (
          <>
            {rail}
            {panel}
          </>
        ) : (
          <div
            ref={bottomBarRef}
            className="fixed inset-x-0 bottom-0 z-40 flex flex-col bg-background"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            {panel}
            {rail}
          </div>
        )}
        <div className={stitching ? "flex min-h-0 min-w-0 flex-1 flex-col" : "min-w-0 flex-1"}>
          {/* Window onto the chart: it scrolls over a spacer the chart's full
          size, and the canvas on top draws whatever is in view. */}
          {/* Always within reach while working: undo, redo, zoom, fit. */}
          <div className="mb-1 flex justify-end gap-1 rounded-md bg-background p-1">
            {!isWide && !stitching && (
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                className="mr-auto flex items-center gap-1 rounded px-2 text-xs font-medium"
              >
                <ChevronUp size={14} aria-hidden="true" /> Top of page
              </button>
            )}
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={undo}
                  disabled={past.length === 0}
                  aria-label="Undo"
                  className="rounded p-2 disabled:opacity-40"
                >
                  <Undo2 size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={redo}
                  disabled={future.length === 0}
                  aria-label="Redo"
                  className="rounded p-2 disabled:opacity-40"
                >
                  <Redo2 size={16} aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => zoomAt(zoom / 1.4)}
              aria-label="Zoom out"
              className="rounded p-2"
            >
              <ZoomOut size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => zoomAt(zoom * 1.4)}
              aria-label="Zoom in"
              className="rounded p-2"
            >
              <ZoomIn size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={fitToWindow}
              aria-label="Fit chart to window"
              className="rounded px-2 text-xs font-medium"
            >
              Fit
            </button>
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              aria-label="How to use the chart"
              className="rounded px-2 text-xs font-medium"
            >
              ?
            </button>
          </div>
          <div
            ref={chartWindowRef}
            className="relative overflow-hidden rounded-md border border-border bg-white"
            style={stitching ? { flex: 1, minHeight: 0 } : { height: chartWindowHeight }}
          >
            <div
              ref={scrollRef}
              className="absolute inset-0 overflow-auto overscroll-contain"
              onScroll={onViewScroll}
              data-stitching={stitching || undefined}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onContextMenu={(ev) => ev.preventDefault()}
              style={{
                ...(stitching ? { left: RULER_LEFT, top: RULER_TOP } : {}),
                cursor: canvasCursor,
                touchAction: "none",
                WebkitUserSelect: "none",
                userSelect: "none",
              }}
            >
              <div
                ref={spacerRef}
                style={{ width: chart.width * cellSize, height: chart.height * cellSize }}
              />
            </div>
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute left-0 top-0"
              style={stitching ? { left: RULER_LEFT, top: RULER_TOP } : undefined}
            />
            {stitching && (
              <canvas ref={rulerRef} className="pointer-events-none absolute left-0 top-0" />
            )}
            {showGuide && !stitching && (
              <div
                className="absolute inset-x-3 bottom-3 rounded-md border border-border bg-background/95 p-3 text-xs shadow-lg backdrop-blur"
                role="dialog"
                aria-label="How to use the chart"
              >
                <p className="mb-1.5 font-serif text-sm">Working on the chart</p>
                <ul className="space-y-1 text-muted-foreground">
                  {mouse ? (
                    <>
                      <li>
                        <span className="font-medium text-foreground">Scroll</span> to move the chart,
                        with the mouse wheel or two fingers on the trackpad.
                      </li>
                      <li>
                        <span className="font-medium text-foreground">{modKey} + scroll</span> or a
                        trackpad pinch zooms; + and − zoom too, and 0 fits the chart.
                      </li>
                      <li>
                        <span className="font-medium text-foreground">Click or drag</span> to use the
                        tool you have open; with no tool open, drag to measure an area.
                      </li>
                      <li>
                        <span className="font-medium text-foreground">{altClick} a stitch</span> to
                        pick its colour (Paint), mark its whole patch (Progress) or show only its
                        colour (no tool).
                      </li>
                      <li>
                        <span className="font-medium text-foreground">Undo, zoom and Fit</span> are in
                        the top corner; {modKey}+Z undoes.
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        <span className="font-medium text-foreground">Two fingers</span> move and zoom,
                        in any tool.
                      </li>
                      <li>
                        <span className="font-medium text-foreground">One finger</span> uses the tool
                        you have open; with no tool open it moves the chart.
                      </li>
                      <li>
                        <span className="font-medium text-foreground">Hold a stitch</span> to pick its
                        colour (Paint), mark its whole patch (Progress) or show only its colour (no
                        tool).
                      </li>
                      <li>
                        <span className="font-medium text-foreground">Undo, zoom and Fit</span> are in
                        the top corner.
                      </li>
                    </>
                  )}
                </ul>
                <button
                  type="button"
                  onClick={dismissGuide}
                  className="mt-2 rounded bg-primary px-3 py-1.5 text-xs text-primary-foreground"
                >
                  Got it
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {stitching && stitchingBottomBar}
      {progress && onProgressChange && (
        <div className={stitching ? "hidden" : "flex justify-end"}>
          <button
            type="button"
            onClick={() => setStitching(true)}
            className="rounded bg-primary px-3 py-1.5 text-xs text-primary-foreground"
          >
            Start stitching
          </button>
        </div>
      )}
    </div>
  );
}

/** Thread slots for a pattern fill, chosen the same way as Paint: tap a
 *  slot, then tap a colour from the chart (or More colours). After a pick the
 *  next empty slot is selected, so three taps fill three slots. */
function PatternThreads({
  colours,
  setColours,
  labels,
  chips,
  recent,
  palette,
  onPicked,
}: {
  colours: (ThreadColor | null)[];
  setColours: React.Dispatch<React.SetStateAction<(ThreadColor | null)[]>>;
  labels?: string[];
  chips: ColourChip[];
  recent: ThreadColor[];
  palette: ThreadColor[];
  onPicked?: (c: ThreadColor) => void;
}) {
  const [active, setActive] = useState(0);
  const slot = Math.min(active, colours.length - 1);
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Pattern threads">
        {colours.map((c, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setActive(i)}
            aria-pressed={slot === i}
            aria-label={`${labels?.[i] ?? `Thread ${i + 1}`}${c ? `: ${c.name} (${c.code})` : ", not chosen"}`}
            className={`flex items-center gap-1.5 rounded border px-2 py-1 text-xs ${
              slot === i ? "border-primary ring-2 ring-primary ring-offset-1" : "border-border"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-sm border ${c ? "border-border" : "border-dashed border-muted-foreground"}`}
              style={c ? { backgroundColor: c.hex } : undefined}
            />
            {labels?.[i] ?? `Thread ${i + 1}`}
          </button>
        ))}
      </div>
      <span className="text-xs text-muted-foreground">
        Choose a colour for {labels?.[slot] ?? `thread ${slot + 1}`}:
      </span>
      <QuickColours
        chips={chips}
        recent={recent}
        value={colours[slot] ?? null}
        onChange={(c) => {
          const next = colours.slice();
          next[slot] = c;
          setColours(next);
          onPicked?.(c);
          const empty = next.findIndex((x, j) => !x && j !== slot);
          if (empty >= 0) setActive(empty);
        }}
        palette={palette}
      />
    </div>
  );
}

/** A small picture of a bargello pattern: its colours, with the upright
 *  stitches drawn, in the chosen threads (or greys until they are chosen). */
function BargelloSwatch({ pattern, colours }: { pattern: BargelloPattern; colours: (ThreadColor | null)[] }) {
  const cols = 36, rows = 22, u = 4;
  const n = Math.max(2, colours.filter(Boolean).length || pattern.shades);
  const chosen = colours.filter((c): c is ThreadColor => !!c);
  const shade = (slot: number) => {
    const i = ((slot % n) + n) % n;
    if (chosen.length) return chosen[i % chosen.length].hex;
    const v = Math.round(235 - (i * 170) / Math.max(1, n - 1));
    return `rgb(${v},${v},${v})`;
  };
  const ox = Math.floor(cols / 2) - (pattern.kind === "line" ? pattern.tops.indexOf(0) : bargelloRepeat(pattern).w / 2);
  const oy = pattern.kind === "line" ? 0 : -Math.floor(bargelloRepeat(pattern).h / 2) + 4;
  const rects: ReactNode[] = [];
  const lines: ReactNode[] = [];
  for (let x = 0; x < cols; x++) {
    let prev = "";
    for (let y = 0; y < rows; y++) {
      const at = bargelloAt(pattern, x - ox, y - oy);
      rects.push(<rect key={`${x},${y}`} x={x * u} y={y * u} width={u} height={u} fill={shade(at.slot)} />);
      if (at.key !== prev && y > 0)
        lines.push(<line key={`l${x},${y}`} x1={x * u} y1={y * u} x2={x * u + u} y2={y * u} stroke="rgba(0,0,0,0.25)" strokeWidth={0.5} />);
      prev = at.key;
    }
  }
  return (
    <svg width={cols * u} height={rows * u} viewBox={`0 0 ${cols * u} ${rows * u}`} className="max-w-full rounded-sm" aria-hidden="true">
      {rects}
      {lines}
    </svg>
  );
}

function drawAlignGuides(ctx: CanvasRenderingContext2D, guides: AlignGuide[], cellSize: number) {
  ctx.save();
  for (const g of guides) {
    ctx.strokeStyle = g.kind === "canvas" ? "rgba(225, 29, 72, 0.95)" : "rgba(236, 72, 153, 0.9)";
    ctx.lineWidth = g.kind === "canvas" ? 2 : 1.5;
    ctx.setLineDash(g.kind === "canvas" ? [] : [5, 3]);
    ctx.beginPath();
    const p = Math.round(g.pos * cellSize) + 0.5;
    if (g.axis === "v") {
      ctx.moveTo(p, g.from * cellSize);
      ctx.lineTo(p, g.to * cellSize);
    } else {
      ctx.moveTo(g.from * cellSize, p);
      ctx.lineTo(g.to * cellSize, p);
    }
    ctx.stroke();
  }
  ctx.restore();
}
