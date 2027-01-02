import { LanariaMonogram } from "@/components/LanariaMonogram";
import { LanariaWordmark } from "@/components/LanariaWordmark";
import { findHandBorder } from "@/data/hand-charted-borders";
import { borderFitAdvice, type CanvasOption } from "@/lib/border-fit";
import { useProgressSync, type ProgressRemote } from "@/lib/progress-sync";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { ImageCropFrame, type ImageCropFrameHandle, type NormRect } from "@/components/ImageCropFrame";
import { ellipseScale, fillRect, scanSubject, type SubjectScan } from "@/lib/subject-fit";
import { checkCanvasFit, MIN_LETTERING_STITCHES, type CanvasAdvice, type FitWarning } from "@/lib/detail-fit";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { SwatchPicker } from "@/components/SwatchPicker";
import { NavMenu } from "@/components/NavMenu";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, RotateCcw, Crop, Move } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { StitchChart, buildBlankChart, type ChartData, type ChartPaletteEntry, type PlacedMotifView } from "@/components/StitchChart";
import {
  BORDER_STYLES,
  BorderPreview,
  ColorPicker,
  GlyphPreview,
  OrnamentFrame,
  PlaceholderPanel,
  SectionHeading,
  IVORY,
  type BorderStyleId,
  BORDER_DEFAULT_COLOURS,
} from "@/components/design-page/parts";
import { ThreadShoppingList, type ThreadChoice } from "@/components/ThreadShoppingList";
import { makeLayer, rotateCells, type Layer, type Quarter } from "@/lib/layer-model";
import { flipMotifCells } from "@/lib/lasso-transform";
import { applyLayersToChart } from "@/lib/chart-layer-compositor";
import { mergeManualEdit } from "@/lib/merge-manual-edit";
import { mergeManualEditAttributed } from "@/lib/merge-manual-edit-attributed";
import { syncMotifsToChart } from "@/lib/sync-motifs-to-chart";
import { applyLayerEdits } from "@/lib/merge-manual-edit-attributed";
import { textToLayer, monogramToLayer, previewGrid, measureTextOnCanvas, letterFit, nearestThread, type LetterArea } from "@/lib/glyph-layers";
import { HAND_FONTS, type HandFont } from "@/data/hand-charted-fonts";
import { OPEN_FONTS } from "@/data/open-fonts-fixed";
import { COMBINED_FONTS, COMBINED_PART_IDS } from "@/data/combined-fonts";

// Hand-charted fonts replaced by versions charted from openly licensed fonts.
// They stay loadable so saved designs that use them still open, but are no
// longer offered in the font pickers.
// Fonts charted from openly licensed typefaces that are approved for the live
// app. The rest stay visible only in development until they are approved.
// Syne Tactile was taken out of the pickers on 30 Dec 2026 at Delaney's
// request; it stays loadable so saved designs that use it still open.
const LIVE_OPEN_FONT_IDS = new Set([
  "open-gingham-block", "open-patchwork-flower", "open-script", "open-dainty-script", "open-posy-script",
  "open-copperplate", "open-shadow-serif",
  "open-quick-pen", "open-caveat-bold", "open-felt-tip", "open-satisfy",
  "open-sancreek", "open-sweetie", "open-inline-serif", "open-blackletter", "open-hairline-serif", "open-inline-didone",
  "open-flared-serif",
]);
const PICKER_OPEN_FONTS = import.meta.env.DEV ? OPEN_FONTS : OPEN_FONTS.filter((f) => LIVE_OPEN_FONT_IDS.has(f.id));
// An older font leaves the pickers once its replacement is offered. Saved
// designs that use it still load and chart.
const REPLACED_BY: Record<string, string> = {
  "shadow-serif": "open-shadow-serif",
  copperplate: "open-copperplate",
  "patchwork-large": "open-gingham-block",
};
// A font with both capitals and lowercase is offered once and follows the
// case you type, so its separate capitals-only and lowercase-only versions
// leave the pickers. Saved designs that use them still load and chart.
// Cursive (and its capitals-only and lowercase-only versions) is replaced by
// Script.
const SPLIT_CASE_IDS = new Set(["cursive", "cursive-upper", "cursive-lower"]);
const PICKER_HAND_FONTS = [
  ...HAND_FONTS.filter(
    (f) =>
      !SPLIT_CASE_IDS.has(f.id) && !COMBINED_PART_IDS.has(f.id) &&
      !(REPLACED_BY[f.id] && PICKER_OPEN_FONTS.some((o) => o.id === REPLACED_BY[f.id])),
  ),
  ...COMBINED_FONTS,
];

import { FilledBorderPanel } from "@/components/design-page/FilledBorderPanel";
import { DEFAULT_BORDER_FILL, EDGE_SLOT, borderBand, borderBargello, borderSlots, borderThreads, readBorderFill, type BorderFill } from "@/lib/fill-patterns";
import { BORDER_BARGELLO, borderBargelloStitchId } from "@/lib/bargello";
import { applyStitch, decodeStitchLayer, encodeStitchLayer, type StitchLayer } from "@/lib/stitch-types";
import { borderToLayer, borderInsets, letterAreaInsideBorder, insideBorderMask } from "@/lib/border-layers";
import { detectInputType, type InputType, type DetectionResult } from "@/lib/input-type-detect";
import {
  CANVAS_SHAPES, BRICK_BLURB,
  canvasDimsInches, hasFixedDimensions, isSingleDimension,
  widthLabel, heightLabel, stockingGridWidthInches,
  BRICK_CANVAS_WIDTH_INCHES, BRICK_CANVAS_HEIGHT_INCHES,
  type CanvasShape,
} from "@/lib/canvasShapes";
import { outlineMarginFraction, STOCKING_ASPECT, STOCKING_SAFE_RECT, drawShapeOutline } from "@/lib/canvasShapeOutline";
import { shapeMask, applyShapeMask, NOT_STITCHABLE } from "@/lib/canvas-shape-mask";
import { composePattern, cropToSubject, motifSize, trellisThreads, PATTERN_LAYOUTS, type PatternLayout } from "@/lib/repeat-pattern";
import { ciede2000, hexToLab } from "@/lib/thread-match";
import { buildBrickSlotPrompt, type BrickPatternMode, type BrickSlotKind, type BrickSlotContentMode } from "@/lib/brick-layout";
import { drawBrickComposition, type BrickSlotImages } from "@/lib/brick-compose";
import { chartToCodeGrid, codeGridToChart } from "@/lib/chart-layer-compositor";
import { applyBackgroundFill, backgroundFillFromChart, type FillSpec } from "@/lib/chart-data";
import { liftPicture } from "@/lib/lift-picture";
import { fillUnderLayers, hiddenMask, uncoverBase } from "@/lib/fill-under-layers";
import { blockedStitches, currentBackground, fillBackground, hideBargelloUnder, openMotif, restoreBargelloUnder } from "@/lib/background-apply";
import { LengthInput, formatLength, unitLabel, type SizeUnit } from "@/components/LengthInput";
import { parseTuning, tuneCanvas, tunedCopy } from "@/lib/image-tuning";
import { bakeEditedLettering, editsUnderLettering, letteringRecolours, letteringCopiedElsewhere } from "@/lib/bake-lettering";
import { useAuth } from "@/lib/auth-context";
import { buildChartPdf } from "@/lib/chart-pdf";
import { changedColours, drawStitches } from "@/lib/painting-picture";
import { expandRLE } from "@/lib/chart-data";
import { isBackgroundUnchosen } from "@/lib/background";
import { buildAlignmentTest, buildPrintFile, defaultCalibration, driftWithoutCorrection, type PrintCalibration } from "@/lib/print-file";
import { AuthModal } from "@/components/AuthModal";
import { MyDesignsDialog, type DesignSummary } from "@/components/MyDesignsDialog";
import { MotifLibraryDialog } from "@/components/MotifLibraryDialog";
import { atSize, everySize, sizeNames, type MotifSizeName, type MotifSizes } from "@/lib/motif-sizes";
import { listMotifs, saveMotif, centeredOffset, motifWithoutBackground, shrinkMotif, type MotifRecord } from "@/lib/motif-library";
import { tileFillWholeCanvas, buildTileFillLayer, buildPatternFillLayer, stitchableCells, type TileLayout } from "@/lib/tile-fill";
import type { Json } from "@/integrations/supabase/types";
import { makeProgressGrid, type ProgressGrid } from "@/lib/progress-tracking";
import { serializeProgress, deserializeProgress, reconcileProgress } from "@/lib/progress-persistence";
import { gridToSnapshot, snapshotToGrid } from "@/lib/progress-bridge";
import { listStash, type StashRow } from "@/lib/thread-stash-store";
import { freshLinks, referenceForSave, storeImage, withFreshThumbnails } from "@/lib/stored-images";
import { ART_STYLES, SCENE_LOOK, SHADED_ART_STYLES, isArtStyle, type ArtStyleId } from "@/lib/art-styles";
import { areaAspect, cuffCentre, generationSize, placedSource, sceneArea, sceneComposition, sceneOutlinePx, type ScenePlace } from "@/lib/scene-area";
import { SceneInArea, ScenePositioner } from "@/components/ScenePositioner";
import { sceneGuide } from "@/lib/scene-guide";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";


/** Hand-charted borders whose pattern only closes at certain sizes. */
const CLEAN_SIZE_BORDERS = new Set<string>(["flowers"]);

// A design or draft saved before a border was added has no colours for it, so
// every border gets a full set of colour slots (unset slots stay null).
function withAllBorders(saved: Record<string, (string | null)[]> | null | undefined): Record<BorderStyleId, (string | null)[]> {
  const out = {} as Record<BorderStyleId, (string | null)[]>;
  for (const b of BORDER_STYLES) {
    const prev = saved?.[b.id] ?? [];
    out[b.id] = Array.from({ length: b.layers }, (_, i) => prev[i] ?? null);
  }
  return out;
}

/** Holes to the inch on the canvases offered. */
const MESH_COUNTS = [12, 13, 14, 18] as const;

/** The four step tabs: two lines allowed on a phone, one from tablet up. */
const STEP_TAB = "h-full whitespace-normal px-1.5 py-1.5 font-serif text-sm leading-tight sm:px-3 sm:text-base";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Lanaria Studio — Custom Needlepoint Canvas Designer" },
      {
        name: "description",
        content:
          "Design custom needlepoint and tapestry canvases with Lanaria Studio — choose threads, images, lettering, monograms, borders and more.",
      },
      { property: "og:title", content: "Lanaria Studio — Custom Needlepoint Canvas Designer" },
      {
        property: "og:description",
        content:
          "Design custom needlepoint and tapestry canvases with Lanaria Studio.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { design?: string } => ({
    design: typeof search.design === "string" ? search.design : undefined,
  }),
  component: Index,
});

// Canvas first: shape + mesh drive what the Image step can offer (the brick
// layout controls only make sense once "brick" is chosen), so choosing the
// canvas last meant those controls appeared above a decision not yet made.
// Thread Brand stays second rather than moving to the end: threadBrand starts
// null and `palette` is empty until it's set, which disables every thread
// colour picker (SwatchPicker disables itself on an empty palette) used by
// Text & Lettering, Monogram, and Border & Frame.
const designSteps = [
  { id: "canvas-spec", number: "01", title: "Canvas Specification" },
  { id: "thread-brand", number: "02", title: "Thread Brand" },
  { id: "image", number: "03", title: "Image" },
  { id: "text-lettering", number: "04", title: "Text & Lettering" },
  // Monogram step hidden for launch (Delaney, 9 Dec 2026): its styles are
  // the same as Text & Lettering. Saved monograms still show.
  { id: "border-frame", number: "05", title: "Border & Frame" },
  { id: "image-tuning", number: "06", title: "Image Tuning" },
];

const STYLE_PRESETS = [
  {
    id: "motif",
    label: "Single Motif",
    placeholder: "e.g. a whippet sitting, a red rose, a martini glass, a pair of wellies",
    positive:
      "single subject, isolated, centred on a plain solid white background, no scenery, no setting, no other objects, clean simple edges, flat painterly style, bold colour, strong silhouette, designed for needlepoint charting",
    negative:
      "multiple subjects, busy background, scenery, landscape, gradients, photographic realism, fine detail, text, lettering, words, watermark",
  },
  {
    id: "scene",
    label: "Scene",
    placeholder: "e.g. a fox and a hedgehog in a snowy wood, a Cotswold village in rolling hills, a walled garden in bloom",
    // The look is the scene style's own (generate/art-styles.ts); this only
    // marks where the customer's words end. "Simplified into clear bands"
    // charted skies as stripes (Delaney, 31 Dec 2026).
    positive: "flat painterly style",
    negative:
      "photographic realism, fine detail, atmospheric gradients, busy cluttered composition, text, lettering, words, watermark",
  },
] as const;

import {
  THREAD_BRANDS,
  THREAD_PALETTES,
  brandLabel,
  type ThreadBrand,
  type ThreadColor,
} from "@/data/threadPalettes";


// Delaney's hand-charted alphabets are now wired in (src/data/hand-charted-fonts.ts).
// "default" remains the built-in 5x7 bitmap font -- kept first, and kept as the
// stored id, so designs saved before the hand-charted fonts existed still load.
const TEXT_FONTS: { id: string; label: string; css: string; hand: HandFont | null }[] = [
  { id: "default", label: "Default (built-in)", css: "Georgia, 'Times New Roman', serif", hand: null },
  ...PICKER_HAND_FONTS.map((f) => ({ id: f.id, label: f.label, css: "Georgia, serif", hand: f })),
  // Replacement alphabets charted from openly licensed fonts, listed alongside
  // the originals for comparison (src/data/open-fonts.ts).
  ...PICKER_OPEN_FONTS.map((f) => ({ id: f.id, label: f.label, css: "Georgia, serif", hand: f as HandFont })),
];

const MONOGRAM_STYLES: { id: string; label: string; note: string; font: string; hand: HandFont | null }[] = [
  { id: "m1", label: "Default (built-in)", note: "", font: "Georgia, serif", hand: null },
  ...PICKER_HAND_FONTS.map((f) => ({ id: f.id, label: f.label, note: "", font: "Georgia, serif", hand: f })),
  ...PICKER_OPEN_FONTS.map((f) => ({ id: f.id, label: f.label, note: "", font: "Georgia, serif", hand: f as HandFont })),
];

type MonogramStyleId = string;




const DRAFT_KEY = "tessella_draft_v1";
// Most colours a chart may use; the chart engine applies the same limit.
const MAX_COLOURS = 60;
const DRAFT_SAVED_DISPLAY_MS = 2000;

// Circle/oval fit — REPLACES the earlier fixed SHAPE_FIT_SCALE constant.
// That approach assumed every subject fills the full square the same way a
// cat roughly does; a tall martini glass with its base near the bottom edge
// proved that assumption wrong (it still clipped at 0.82). Rather than keep
// guessing a magic number per subject shape, this detects the ACTUAL extent
// of non-white content in the generated image and computes the exact scale
// + recentring needed to fit THAT subject inside the shape's safe zone --
// works the same way for a cat, a glass, a rose, or a pair of wellies,
// without per-shape tuning.

// Cache: image URL -> subject scan. The live preview recomposes on every
// keystroke/slider move (150ms debounce); without this it would rescan pixels
// constantly. The scan only depends on the raw image content, so it's computed
// once per distinct URL.
const subjectScanCache = new Map<string, SubjectScan | null>();

/**
 * Scan a downsampled copy of an image for its subject. Coordinates are
 * normalised (0..1) to the image. Null means no subject was found -- callers
 * treat that as "no adjustment possible, leave as-is".
 */
async function detectSubject(imageUrl: string): Promise<SubjectScan | null> {
  if (subjectScanCache.has(imageUrl)) return subjectScanCache.get(imageUrl)!;
  let result: SubjectScan | null = null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not load image for subject detection"));
      img.src = imageUrl;
    });
    const SCAN_SIZE = 200;
    const canvas = document.createElement("canvas");
    canvas.width = SCAN_SIZE;
    canvas.height = SCAN_SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas not supported");
    ctx.drawImage(img, 0, 0, SCAN_SIZE, SCAN_SIZE);
    result = scanSubject(ctx.getImageData(0, 0, SCAN_SIZE, SCAN_SIZE).data, SCAN_SIZE, SCAN_SIZE);
  } catch (e) {
    console.warn("Subject detection failed", e);
  }
  subjectScanCache.set(imageUrl, result);
  return result;
}

// Fraction of the canvas, on EACH axis independently, occupied by the largest
// axis-aligned rectangle inscribed in an ellipse spanning the full canvas --
// the guaranteed-safe zone for circle/oval. From the ellipse equation
// (x/a)^2+(y/b)^2=1, the inscribed rectangle's half-extents are a/sqrt2,
// b/sqrt2 -- as a FRACTION of the full a,b it's 1/sqrt2 on each axis
// independently, true for a circle and any oval (the axes are handled
// separately, so aspect ratio doesn't matter here).
const ELLIPSE_SAFE_FRACTION = 1 / Math.SQRT2;

type ShapeSafeRect = { x0: number; y0: number; x1: number; y1: number };

const ELLIPSE_SAFE_RECT: ShapeSafeRect = {
  x0: 0.5 - ELLIPSE_SAFE_FRACTION / 2,
  x1: 0.5 + ELLIPSE_SAFE_FRACTION / 2,
  y0: 0.5 - ELLIPSE_SAFE_FRACTION / 2,
  y1: 0.5 + ELLIPSE_SAFE_FRACTION / 2,
};

/**
 * The guaranteed-safe zone (fractional canvas-space) a generated subject's
 * own bounding box must fit inside for a given canvas shape, or null if the
 * shape doesn't need bbox-fitting (rectangle; brick has no single inscribed
 * rect at all -- see master plan §10 item 1, still open).
 */
function shapeFitSafeRect(shape: CanvasShape): ShapeSafeRect | null {
  if (shape === "circle" || shape === "oval") return ELLIPSE_SAFE_RECT;
  if (shape === "stocking") return STOCKING_SAFE_RECT;
  return null;
}

/**
 * Given a draw rect (dx,dy,dw,dh, all normalised 0..1 canvas-space) and a
 * detected subject bbox (normalised within the IMAGE's own space), return the
 * adjusted rect so the subject's own extent fits inside the given shape's
 * safe zone, centred on THAT ZONE (not necessarily the canvas centre --
 * stocking's safe zone sits down the leg, off-centre). Never magnifies
 * (scale is clamped to <=1) -- a subject that already fits is left alone
 * rather than blown up. Returns the input unchanged if bbox or safeRect is
 * null, or the subject already fits.
 */
function applyBBoxFit(
  dx: number, dy: number, dw: number, dh: number,
  scan: SubjectScan | null,
  safeRect: (ShapeSafeRect & { ellipse?: boolean }) | null,
  ovalRadii: { rx: number; ry: number },
): { dx: number; dy: number; dw: number; dh: number } {
  const bbox = scan?.bbox;
  if (!scan || !bbox || !safeRect) return { dx, dy, dw, dh };
  const subjW = (bbox.maxX - bbox.minX) * dw;
  const subjH = (bbox.maxY - bbox.minY) * dh;
  if (subjW <= 0 || subjH <= 0) return { dx, dy, dw, dh };
  const safeW = safeRect.x1 - safeRect.x0;
  const safeH = safeRect.y1 - safeRect.y0;
  let scale = Math.min(1, safeW / subjW, safeH / subjH);
  // For a circle or oval, fit the subject's real outline to the line actually
  // drawn, so nothing crosses it and a dog isn't shrunk for empty corners.
  if (safeRect === ELLIPSE_SAFE_RECT || safeRect.ellipse) scale = ellipseScale(scan, dw, dh, ovalRadii.rx, ovalRadii.ry);
  if (scale >= 0.999) return { dx, dy, dw, dh };
  const newDw = dw * scale;
  const newDh = dh * scale;
  const bcx = (bbox.minX + bbox.maxX) / 2;
  const bcy = (bbox.minY + bbox.maxY) / 2;
  const safeCx = (safeRect.x0 + safeRect.x1) / 2;
  const safeCy = (safeRect.y0 + safeRect.y1) / 2;
  const newDx = safeCx - bcx * newDw;
  const newDy = safeCy - bcy * newDh;
  return { dx: newDx, dy: newDy, dw: newDw, dh: newDh };
}

function Index() {
  const [openStep, setOpenStep] = useState<string>("canvas-spec");

  // Thread Brand
  const [threadBrand, setThreadBrand] = useState<ThreadBrand | null>(null);
  const palette = threadBrand ? THREAD_PALETTES[threadBrand] : [];

  // Account / My Designs library
  const { user } = useAuth();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [myDesignsOpen, setMyDesignsOpen] = useState(false);
  const [myDesigns, setMyDesigns] = useState<DesignSummary[]>([]);
  const [myDesignsLoading, setMyDesignsLoading] = useState(false);
  // Thread stash, fetched once here (same convention as `designs`) and passed
  // down to ThreadShoppingList for "you already have a close match" hints.
  const [stash, setStash] = useState<StashRow[]>([]);

  const [motifLibraryOpen, setMotifLibraryOpen] = useState(false);
  const [motifsMine, setMotifsMine] = useState<MotifRecord[]>([]);
  const [motifsPreloaded, setMotifsPreloaded] = useState<MotifRecord[]>([]);
  const [motifsLoading, setMotifsLoading] = useState(false);
  const [motifsError, setMotifsError] = useState<string | null>(null);
  const [motifPickMode, setMotifPickMode] = useState(false);
  const [tileFillMotif, setTileFillMotif] = useState<MotifRecord | null>(null);
  const [currentDesignId, setCurrentDesignId] = useState<string | null>(null);
  const [currentDesignName, setCurrentDesignName] = useState<string>("");
  const [currentDesignCategory, setCurrentDesignCategory] = useState<string | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [progressGrid, setProgressGrid] = useState<ProgressGrid | null>(null);

  // Text & Lettering
  const [textValue, setTextValue] = useState<string>("");
  const [textFontId, setTextFontId] = useState<string>(TEXT_FONTS[0].id);
  const [textColor, setTextColor] = useState<string | null>(null);
  const textFont = TEXT_FONTS.find((f) => f.id === textFontId) ?? TEXT_FONTS[0];

  // Monogram
  const [initials, setInitials] = useState<string[]>(["", "", ""]);
  // Lettering the stitcher has edited on the chart (resized, moved, painted)
  // is kept as stitches; these stop the original being drawn again on top.
  const bakedLetteringRef = useRef({ text: false, mono: false });
  useEffect(() => {
    if (textValue.trim()) bakedLetteringRef.current.text = false;
  }, [textValue]);
  useEffect(() => {
    if (initials.some((v) => v)) bakedLetteringRef.current.mono = false;
  }, [initials]);
  const [initialColors, setInitialColors] = useState<(string | null)[]>([null, null, null]);
  const [monogramCount, setMonogramCount] = useState<1 | 2 | 3>(3);
  const [monogramStyle, setMonogramStyle] = useState<MonogramStyleId>("m1");

  // Second thread colour for two-colour fonts (currently only Shadow Serif).
  // Null = render those cells in the main colour instead.
  const [textShadowColor, setTextShadowColor] = useState<string | null>(null);
  const [monogramShadowColor, setMonogramShadowColor] = useState<string | null>(null);

  // Quarter-turn rotation for lettering. Only 90-degree steps exist because
  // stitches are grid-aligned -- any other angle would have to resample the
  // charted cells and could not be stitched cleanly.
  const [textRotation, setTextRotation] = useState<Quarter>(0);
  const [textLetterSpacing, setTextLetterSpacing] = useState<number>(1);
  // Stitches added to or taken off the font's own gaps between words and
  // between lines; 0 is the font's natural spacing.
  const [textWordSpacing, setTextWordSpacing] = useState<number>(0);
  const [textLineSpacing, setTextLineSpacing] = useState<number>(0);
  // What to do when the lettering is too big for the space at its smallest size.
  const [textFit, setTextFit] = useState<"none" | "shrink" | "wrap">("none");
  const [monogramRotation, setMonogramRotation] = useState<Quarter>(0);


  // Independent overlay positions (normalised 0..1, centre point on canvas).
  // Moving image MUST NOT alter these; moving these MUST NOT alter image.
  const [textPos, setTextPos] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.86 });
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("center");
  const [textWrapEnabled, setTextWrapEnabled] = useState(false);
  // Off: lettering and monograms stay inside the border. On: they may overlap it.
  const [lettersOverBorder, setLettersOverBorder] = useState(false);
  const [textBoxWidthFrac, setTextBoxWidthFrac] = useState(0.6);
  const [monogramPos, setMonogramPos] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.14 });

  // A motif placed on the chart that KEEPS its identity -- it stays a live
  // layer (re-composited on every recompose, exactly like text/monogram)
  // rather than being baked into chartBase, so it can be re-selected, moved,
  // reordered, or removed later. Cells are stored verbatim (not just a
  // library id) so a placed motif survives the library row being deleted,
  // and so save/reload restores it without a second fetch.
  type PlacedMotif = {
    instanceId: string;
    name: string;
    cells: string[][];
    width: number;
    height: number;
    offset: { x: number; y: number };
    scale: number;
    // Quarter-turn only (stitches are grid-aligned; any other angle would
    // resample the cells and can't be stitched cleanly). Older saved designs
    // predate this field -- treat a missing rotation as 0 wherever it's read.
    rotation: Quarter;
    /** Shown at 1/shrink size (blocks of shrink x shrink become one stitch). */
    shrink?: number;
    /** Keep the motif's own background colour instead of leaving it out. */
    keepBackground?: boolean;
    /** The sizes a library motif comes in, and the one `cells` holds. */
    sizes?: MotifSizes;
    size?: MotifSizeName;
  };
  const [placedMotifs, setPlacedMotifs] = useState<PlacedMotif[]>([]);
  // Lettering and monograms placed on the chart behave like motifs: moved,
  // resized and stacked as their own layer, never by selecting an area.
  type LetterPlace = { offset?: { x: number; y: number }; sizeStep?: number };
  const [letterPlace, setLetterPlace] = useState<{ text?: LetterPlace; mono?: LetterPlace }>({});
  // Stacking order of motifs and lettering, bottom to top. Items not listed
  // go on top in their default order (motifs, then lettering).
  const [overlayOrder, setOverlayOrder] = useState<string[]>([]);
  const lastLetterNativeRef = useRef<Record<string, { w: number; h: number }>>({});
  // The chart tool in use when an edit was made (Select, Background, ...).
  const chartModeRef = useRef("none");
  const pickedSinceFoldRef = useRef(false);
  const setChartMode = useCallback((m: string) => { chartModeRef.current = m; }, []);
  // Positioning lettering from its own panel takes over from a chart move.
  const moveTextFromPanel: typeof setTextPos = (v) => {
    setLetterPlace((p) => (p.text?.offset ? { ...p, text: { ...p.text, offset: undefined } } : p));
    setTextPos(v);
  };
  const moveMonoFromPanel: typeof setMonogramPos = (v) => {
    setLetterPlace((p) => (p.mono?.offset ? { ...p, mono: { ...p.mono, offset: undefined } } : p));
    setMonogramPos(v);
  };
  // What a placed motif puts on the chart: its stitches only (background
  // left out unless kept), at its chosen size. Native cells are untouched.
  // White, ecru and other near-white threads count as a motif's background.
  function isPaleThread(code: string): boolean {
    const hex = palette.find((t) => t.code === code)?.hex;
    if (!hex || !/^#?[0-9a-f]{6}$/i.test(hex)) return /^(B5200|BLANC|ECRU|BG)$/i.test(code);
    const n = parseInt(hex.replace("#", ""), 16);
    const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return Math.min(r, g, b) >= 210;
  }
  function syncMotifs(chart: ChartData, motifs: PlacedMotif[], order: string[]): PlacedMotif[] {
    // Stack bottom-to-top the way the chart draws them (see orderOverlay).
    const rank = new Map(order.map((k, i) => [k, i]));
    const stacked = [
      ...motifs.filter((m) => rank.has(m.instanceId)).sort((a, b) => rank.get(a.instanceId)! - rank.get(b.instanceId)!),
      ...motifs.filter((m) => !rank.has(m.instanceId)),
    ];
    const synced = syncMotifsToChart(chart, stacked, placedMotifCells, LAYER_SENTINEL, new Set([NOT_STITCHABLE]));
    const byId = new Map(synced.map((m) => [m.instanceId, m]));
    return motifs.map((m) => byId.get(m.instanceId) ?? m);
  }

  function placedMotifCells(m: PlacedMotif): string[][] {
    // The smaller sizes have no background: a pale coat on the edge is the dog.
    const own = m.keepBackground || (m.size && m.size !== "large") ? m.cells : motifWithoutBackground(m.cells, LAYER_SENTINEL, isPaleThread);
    return shrinkMotif(own, m.shrink ?? 1, LAYER_SENTINEL);
  }



  // Border
  const [borderStyle, setBorderStyle] = useState<BorderStyleId>("none");
  const [borderColors, setBorderColors] = useState<Record<BorderStyleId, (string | null)[]>>({
    none: [],
    filled: [],
    simple: [null],
    double: [null, null],
    poppy: [null, null],
    flowers: [null, null, null],
    ladder: [null, null, null],
    interlock: [null, null],
    spades: [null, null],
    "small-flowers": [null, null, null],
    "scandi-double": [null, null],
    "oak-and-acorn": [null, null],
    "scalloped-tulips": [null, null, null],
    "large-waves": [null, null],
    "small-wave": [null, null],
    hellenic: [null, null],
    squiggle: [null, null, null],
    chain: [null],
    scroll: [null],
  });

  // A border filled with a pattern: which one, how wide, and its threads.
  const [borderFill, setBorderFill] = useState<BorderFill>(DEFAULT_BORDER_FILL);

  // Canvas Specification
  const [canvasShape, setCanvasShape] = useState<CanvasShape>("rectangle");
  const [meshCount, setMeshCount] = useState<number>(12);
  const [finishedWidth, setFinishedWidth] = useState<string>("");
  const [finishedHeight, setFinishedHeight] = useState<string>("");
  // Sizes are always kept in inches; this only changes how they're shown and
  // typed. Remembered on this device.
  const [sizeUnit, setSizeUnitState] = useState<SizeUnit>("in");
  useEffect(() => {
    try { if (localStorage.getItem("lanaria-size-unit") === "cm") setSizeUnitState("cm"); } catch { /* ignore */ }
  }, []);
  const setSizeUnit = (u: SizeUnit) => {
    setSizeUnitState(u);
    try { localStorage.setItem("lanaria-size-unit", u); } catch { /* ignore */ }
  };
  const len = (inches: number, dp = 1) => formatLength(inches, sizeUnit, dp);

  // The TRUE canvas dimensions, which differ from the raw inputs for some
  // shapes: a stocking's foot extends ~1.9x past the leg width the user
  // types, and a brick is a fixed 14x10. Declared here so every consumer
  // (aspect ratio, stitch grid, chart payload) uses the same numbers.
  const canvasDims = canvasDimsInches(
    canvasShape,
    parseFloat(finishedWidth) || 0,
    parseFloat(finishedHeight) || 0,
  );

  // ── Filled border ────────────────────────────────────────────────────────
  /** Inches a border adds to each side of the canvas size chosen. */
  const borderAdds = (style: BorderStyleId, fill: BorderFill) =>
    style === "filled" && fill.outside && (canvasShape === "rectangle" || canvasShape === "circle" || canvasShape === "oval") ? fill.widthIn : 0;
  /** Changes the border, growing or shrinking the canvas with it when the
   *  border is added round the outside. */
  const changeBorder = (style: BorderStyleId, fill: BorderFill = borderFill) => {
    const more = 2 * (borderAdds(style, fill) - borderAdds(borderStyle, borderFill));
    if (more) {
      const grow = (v: string) => {
        const n = parseFloat(v);
        return n > 0 ? String(Math.max(0.5, Math.round((n + more) * 100) / 100)) : v;
      };
      setFinishedWidth(grow);
      setFinishedHeight(grow);
    }
    setBorderStyle(style);
    setBorderFill(fill);
  };
  /** What borderToLayer needs to draw a border on a grid this size. */
  const borderSpec = (style: string, colours: (string | null)[], gw: number, gh: number) => ({
    style,
    colors: colours.map((c, i) => c ?? BORDER_DEFAULT_COLOURS[i] ?? "#3B4F35"),
    ...(style === "filled" ? { fill: borderFill, band: borderBand(borderFill.widthIn, meshCount, gw, gh) } : {}),
  });
  /** Changes whenever the filled border would look different. */
  const borderFillKey = borderStyle === "filled" ? JSON.stringify(borderFill) : "";

  // Borders that only close cleanly at certain sizes (border-fit.ts): offer the
  // nearest canvas sizes, smaller and larger, on which they reach the edge.
  const borderFit = useMemo(() => {
    if (canvasShape !== "rectangle" || !CLEAN_SIZE_BORDERS.has(borderStyle)) return null;
    const hb = findHandBorder(borderStyle);
    return hb ? borderFitAdvice(hb, canvasDims.width, canvasDims.height, meshCount) : null;
  }, [canvasShape, borderStyle, canvasDims.width, canvasDims.height, meshCount]);
  const [borderFitOpen, setBorderFitOpen] = useState(false);
  const chooseCanvasOption = (o: CanvasOption) => {
    setFinishedWidth(String(o.widthIn));
    setFinishedHeight(String(o.heightIn));
    setBorderFitOpen(false);
  };
  const borderLabel = BORDER_STYLES.find((b) => b.id === borderStyle)?.label ?? "This border";
  const inches = (w: number, h: number) => `${len(w)} × ${len(h)}`;
  const borderFitChoices = borderFit && (
    <div className="flex flex-col gap-2">
      {borderFit.smaller && (
        <Button variant="outline" onClick={() => chooseCanvasOption(borderFit.smaller!)}>
          Smaller: {inches(borderFit.smaller.widthIn, borderFit.smaller.heightIn)}
        </Button>
      )}
      {borderFit.larger && (
        <Button variant="outline" onClick={() => chooseCanvasOption(borderFit.larger!)}>
          Larger: {inches(borderFit.larger.widthIn, borderFit.larger.heightIn)}
        </Button>
      )}
    </div>
  );

  // Switching shape changes what the dimension fields MEAN, so reconcile them.
  function handleShapeChange(next: CanvasShape) {
    // Leaving brick: its locked 14/10 are not the user's numbers — discard
    // them BEFORE any seeding runs, or brick -> circle would silently seed a
    // 14in diameter the user never chose.
    const leavingBrick = canvasShape === "brick" && next !== "brick";
    const baseW = leavingBrick ? "" : finishedWidth;
    const baseH = leavingBrick ? "" : finishedHeight;

    if (next === "brick") {
      setFinishedWidth(String(BRICK_CANVAS_WIDTH_INCHES));
      setFinishedHeight(String(BRICK_CANVAS_HEIGHT_INCHES));
    } else if (next === "circle") {
      const seed = baseW || baseH || "";
      setFinishedWidth(seed);
      setFinishedHeight(seed);
    } else {
      setFinishedWidth(baseW);
      setFinishedHeight(baseH);
    }
    // A stocking or doorstop has its own fixed proportions, so a border is
    // always taken from inside it.
    if (next === "stocking" || next === "brick") setBorderFill((f) => (f.outside ? { ...f, outside: false } : f));
    setCanvasShape(next);
  }

  // Image generation
  const [imageMode, setImageMode] = useState<"generate" | "upload" | "none">("generate");
  const [userText, setUserText] = useState("");
  const [styleId, setStyleId] = useState<string>(STYLE_PRESETS[0].id);
  const [artStyle, setArtStyle] = useState<ArtStyleId>("classic");
  const [patternLayout, setPatternLayout] = useState<PatternLayout>("halfdrop");
  // The style the current picture was generated in (the picker may change after).
  const [imageArtStyle, setImageArtStyle] = useState<ArtStyleId | null>(null);
  // Brick composition: a mode plus independently-generated artwork slots.
  // Replaces the earlier single "scene wrap" prompt, which asked one
  // generation to lay out all five panels and did not comply in practice.
  const [brickPatternMode, setBrickPatternMode] = useState<BrickPatternMode>("uniform");
  const [brickSlots, setBrickSlots] = useState<Partial<Record<BrickSlotKind, { url: string; repeats: number; contentMode?: BrickSlotContentMode }>>>({});
  // Each brick slot is generated from its own prompt -- one shared prompt
  // can't describe a side pattern and a centre motif at the same time, and
  // having both a shared box and per-slot buttons made it ambiguous which
  // one any given Generate was using.
  const [brickSlotPrompts, setBrickSlotPrompts] = useState<Record<string, string>>({});
  const [brickSlotError, setBrickSlotError] = useState<Partial<Record<BrickSlotKind, string>>>({});
  const [brickSlotGenerating, setBrickSlotGenerating] = useState<BrickSlotKind | null>(null);
  const [generatedImageUrl, setGeneratedImageUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isProcessingUpload, setIsProcessingUpload] = useState(false);
  // null = use whatever auto-detection decided; a value = user overrode it.
  const [inputTypeOverride, setInputTypeOverride] = useState<InputType | null>(null);
  // Patchwork, stars, checks: straighten edges and clear specks from patches.
  const [geometricDesign, setGeometricDesign] = useState(false);
  const [detectedInputType, setDetectedInputType] = useState<DetectionResult | null>(null);
  const sourceImageInputRef = useRef<HTMLInputElement | null>(null);
  const cropFrameRef = useRef<ImageCropFrameHandle | null>(null);
  // Crop frame starts collapsed behind an explicit "Crop image" button --
  // drag handles alone read as resize/reposition, not "this is the crop
  // tool". A clear button makes the action discoverable.
  const [cropOpen, setCropOpen] = useState(false);
  // The image as first uploaded/generated. Cropping physically cuts the
  // image, so without this a second crop would cut the already-cropped
  // result and could never widen again. The crop tool always works from
  // this, never from the cropped output.
  const [uncroppedImageUrl, setUncroppedImageUrl] = useState<string | null>(null);
  // Bumped whenever a new design is started or another design is opened, so
  // a picture still on its way (a generation, an upload, a draft's refreshed
  // link) can't land in the wrong design.
  const designEpochRef = useRef(0);

  // === Single source of truth for image placement ===
  // Normalised (0..1) rect of the image within the canvas frame.
  // null means "fit on first render" (the crop frame seeds it).
  const [imageRect, setImageRect] = useState<NormRect | null>(null);
  // The crop frame's own placement while a scene is being cropped.
  // Where the stitcher has placed a scene in its shape (scene-area.ts);
  // null fills the shape as the picture was made.
  const [scenePlace, setScenePlace] = useState<ScenePlace | null>(null);

  // Reset dialog
  const [showResetDialog, setShowResetDialog] = useState(false);

  // Portrait awareness
  const [isPortrait, setIsPortrait] = useState(false);
  const [orderAcknowledged, setOrderAcknowledged] = useState(false);

  async function detectFaceFromUrl(url: string): Promise<boolean> {
    try {
      // @ts-expect-error - FaceDetector is an experimental browser API
      const FD = typeof window !== "undefined" ? window.FaceDetector : undefined;
      if (!FD) return false;
      const detector = new FD({ fastMode: true, maxDetectedFaces: 3 });
      const img = await loadImage(url, true);
      const faces = await detector.detect(img);
      return Array.isArray(faces) && faces.length > 0;
    } catch {
      return false;
    }
  }

  // Renders the ACTUAL charted stitch data (colour-quantized cells) into a
  // small canvas, for use as a thumbnail -- distinct from buildComposite(),
  // which renders the pre-chart AI-generated source image and is meant for
  // the live design-in-progress preview, not a record of the finished
  // charted result. A design's thumbnail should show what will actually be
  // stitched/printed, not the raw generation input. Walks pixelsRLE directly
  // (chart.width/height runs of palette indices) rather than expanding to a
  // full pixel array first, since this only needs to visit each run once.
  // NOT_STITCHABLE cells (outside a non-rectangular canvas shape's outline)
  // are left transparent, matching how StitchChart's own canvas and the
  // Motif Library's MotifPreview both already treat that sentinel.
  function renderChartThumbnail(chart: ChartData, maxSize: number): HTMLCanvasElement {
    const { width, height, palette, pixelsRLE } = chart;
    const canvas = document.createElement("canvas");
    const scale = Math.max(1, Math.floor(maxSize / Math.max(width, height, 1)));
    canvas.width = Math.max(1, width * scale);
    canvas.height = Math.max(1, height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;
    ctx.imageSmoothingEnabled = false;
    let i = 0;
    for (const [palIdx, len] of pixelsRLE) {
      const entry = palette[palIdx];
      for (let n = 0; n < len; n++) {
        if (i >= width * height) break;
        const x = i % width;
        const y = Math.floor(i / width);
        if (entry && entry.id !== NOT_STITCHABLE) {
          ctx.fillStyle = entry.hex;
          ctx.fillRect(x * scale, y * scale, scale, scale);
        }
        i++;
      }
    }
    return canvas;
  }

  async function loadImage(src: string, crossOrigin = false): Promise<HTMLImageElement> {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not load image"));
      img.src = src;
    });
    return img;
  }

  // Pure flatten: opaque white BEHIND the image, image on top as a 1:1 pixel
  // copy. No filter, no opacity, no blend mode — colour-identical to source.
  function flattenOnWhite(
    img: HTMLImageElement,
    maxSize: number | null,
  ): HTMLCanvasElement {
    const longest = Math.max(img.naturalWidth, img.naturalHeight) || 1024;
    const scale = maxSize && longest > maxSize ? maxSize / longest : 1;
    const w = Math.max(1, Math.round((img.naturalWidth || 1024) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 1024) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not supported");
    // 1) White goes DOWN FIRST, on the empty transparent canvas.
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    // 2) Image drawn on TOP, never the other way round. No filter / opacity.
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  }

  // Tuning pass: white behind, then image on top with the CSS filter applied.
  // Only used when the user has actually moved a slider.
  function flattenWithFilter(
    img: HTMLImageElement,
    filter: string,
  ): HTMLCanvasElement {
    const w = img.naturalWidth || 1024;
    const h = img.naturalHeight || 1024;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not supported");
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(img, 0, 0, w, h);
    // On the pixels, not ctx.filter, which Safari ignores (image-tuning.ts).
    const t = parseTuning(filter);
    if (t) tuneCanvas(canvas, t);
    return canvas;
  }

  // ===== Composite design (image + border + monogram + text) =====

  async function svgToImage(svg: string): Promise<HTMLImageElement> {
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
      return await loadImage(url);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  }

  type ComposeOpts = {
    baseImageUrl: string | null;
    /** Longest side of the output canvas, px. */
    size?: number;
    /** Canvas width / height — controls output aspect (no longer hard-square). */
    aspect: number;
    /** Normalised image placement within the canvas (single source of truth). */
    imageRect: NormRect | null;
    /** The placement came from filling the canvas, not from a crop. */
    imageRectIsFill?: boolean;
    /** CSS filter applied when rasterising the image (brightness/saturation/contrast). */
    imageFilter?: string;
    /** If set, detect the subject's real extent and fit it into this safe zone. Pass shapeFitSafeRect(canvasShape). */
    shapeSafeRect?: ShapeSafeRect | null;
    /** A scene: the picture covers this area (scene-area.ts), trimmed to fit,
     *  and nothing else decides where it goes. */
    sceneArea?: NormRect | null;
    /** Where the stitcher placed the scene in that area; null fills it as made. */
    scenePlace?: ScenePlace | null;
    text: string;
    textFontCss: string;
    textColor: string | null;
    textPos: { x: number; y: number };
    initials: string[];
    initialColors: (string | null)[];
    monogramCount: 1 | 2 | 3;
    monogramFontCss: string;
    monogramPos: { x: number; y: number };
    borderStyle: BorderStyleId;
    borderColors: (string | null)[];
    /** If true, skip border/text/monogram and render image-only on background. */
    imageOnly?: boolean;
    /** Canvas shape — brick has its own multi-slot composition path. */
    canvasShape?: CanvasShape;
    brickPatternMode?: BrickPatternMode;
    brickSlots?: Partial<Record<BrickSlotKind, { url: string; repeats: number; contentMode?: BrickSlotContentMode }>>;
  };


  /** How much of the canvas a filled border takes from each side of a shaped
   *  canvas, with one clear stitch, as fractions of its width and height. */
  function borderInset(style: BorderStyleId, shape: CanvasShape): { x: number; y: number } {
    if (style !== "filled" || shape === "rectangle" || shape === "brick") return { x: 0, y: 0 };
    const gw = Math.max(1, Math.round(canvasDims.width * meshCount));
    const gh = Math.max(1, Math.round(canvasDims.height * meshCount));
    const band = borderBand(borderFill.widthIn, meshCount, gw, gh) + 1;
    return { x: band / gw, y: band / gh };
  }
  function insetSafeRect(r: ShapeSafeRect | null, shape: CanvasShape, by: { x: number; y: number }) {
    if (!r || (!by.x && !by.y)) return r;
    return { x0: r.x0 + by.x, x1: r.x1 - by.x, y0: r.y0 + by.y, y1: r.y1 - by.y, ellipse: shape === "circle" || shape === "oval" };
  }

  /** The part of the canvas inside the border, as fractions of the canvas. */
  function freeArea(style: BorderStyleId, colours: (string | null)[], shape: CanvasShape): { x: number; y: number; w: number; h: number } {
    const all = { x: 0, y: 0, w: 1, h: 1 };
    if (style === "none" || shape !== "rectangle") return all;
    const gw = Math.max(1, Math.round(canvasDims.width * meshCount));
    const gh = Math.max(1, Math.round(canvasDims.height * meshCount));
    const layer = borderToLayer(
      "fit-border",
      borderSpec(style, colours, gw, gh),
      gw, gh, palette, LAYER_SENTINEL,
    );
    const ins = layer ? borderInsets(layer.cells, LAYER_SENTINEL) : null;
    if (!ins || ins.left + ins.right >= gw * 0.6 || ins.top + ins.bottom >= gh * 0.6) return all;
    const gap = 1; // one clear stitch between border and picture
    return {
      x: (ins.left + gap) / gw,
      y: (ins.top + gap) / gh,
      w: 1 - (ins.left + ins.right + 2 * gap) / gw,
      h: 1 - (ins.top + ins.bottom + 2 * gap) / gh,
    };
  }

  async function composeDesignCanvas(opts: ComposeOpts): Promise<HTMLCanvasElement> {
    const longest = opts.size ?? 1024;
    const a = opts.aspect > 0 ? opts.aspect : 1;
    const W = a >= 1 ? longest : Math.round(longest * a);
    const H = a >= 1 ? Math.round(longest / a) : longest;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    // Background.
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, W, H);

    const { mfx, mfy } = outlineMarginFraction("oval", canvasDims.width, canvasDims.height);
    // On a shaped canvas a filled border takes its width off the space the
    // picture is fitted to (on a rectangle, freeArea does).
    const inset = borderInset(opts.borderStyle, opts.canvasShape ?? canvasShape);
    const ovalRadii = { rx: 0.5 - mfx - inset.x, ry: 0.5 - mfy - inset.y };

    // Brick branch: composes independently-generated panel/motif slots.
    // Runs INSTEAD of the single base-image draw. Falls through if no slots
    // are present yet, so an empty brick still renders (blank preview).
    const brickSlotEntries = opts.brickSlots
      ? (Object.entries(opts.brickSlots) as [BrickSlotKind, { url: string; repeats: number; contentMode?: BrickSlotContentMode }][])
        .filter(([, v]) => !!v?.url)
      : [];
    const useBrickBranch = opts.canvasShape === "brick" && brickSlotEntries.length > 0;

    if (useBrickBranch) {
      try {
        const imgEntries = await Promise.all(
          brickSlotEntries.map(async ([slot, v]) => [slot, await loadImage(v.url, true)] as const),
        );
        const images: BrickSlotImages = {};
        const repeatsBy: Record<string, number> = {};
        for (const [slot, img] of imgEntries) {
          images[slot] = img;
        }
        for (const [slot, v] of brickSlotEntries) repeatsBy[slot] = v.repeats;
        const mode = opts.brickPatternMode ?? "uniform";
        // Centre bbox: only relevant when a centre motif is present. The
        // slot prompt asks for a motif on a plain background, so detection
        // has content to trim.
        let centerBBox: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
        if ((mode === "armsPlusCenter" || mode === "pairedArmsPlusCenter") && opts.brickSlots?.center?.url) {
          centerBBox = (await detectSubject(opts.brickSlots.center.url))?.bbox ?? null;
        }
        const contentModesBy: Partial<Record<BrickSlotKind, BrickSlotContentMode>> = {};
        for (const [k, v] of brickSlotEntries) contentModesBy[k] = v.contentMode ?? "pattern";
        drawBrickComposition(ctx, W, H, mode, images, repeatsBy, contentModesBy, centerBBox, "#FFFFFF");
      } catch (e) {
        console.warn("Could not draw brick composition", e);
      }
    } else
    // A scene covers its whole area, like paint on a hand-painted canvas, cut
    // to the shape's outline so nothing of it shows past the edge of the
    // canvas shape (Delaney, 31 Dec 2026); a stocking's cuff stays plain. The
    // copy sent to the chart runs a couple of stitches past the line, so the
    // stitches along it are coloured from the scene, not the white beyond.
    if (opts.baseImageUrl && opts.sceneArea) {
      try {
        const img = await loadImage(opts.baseImageUrl, true);
        const a = opts.sceneArea;
        const tune = parseTuning(opts.imageFilter);
        const src = tune ? tunedCopy(img, tune) : img;
        const sw0 = img.naturalWidth, sh0 = img.naturalHeight;
        const { sx, sy, sw, sh } = placedSource(sw0, sh0, (a.w * W) / Math.max(1, a.h * H), opts.scenePlace);
        const outline = sceneOutlinePx(opts.canvasShape ?? canvasShape, canvasDims.width, canvasDims.height, meshCount, { x: 0, y: 0, w: 1, h: 1 }, W, H);
        if (outline) {
          const layer = document.createElement("canvas");
          layer.width = W; layer.height = H;
          const lc = layer.getContext("2d")!;
          lc.drawImage(src, sx, sy, sw, sh, a.x * W, a.y * H, a.w * W, a.h * H);
          const cut = document.createElement("canvas");
          cut.width = W; cut.height = H;
          const cc = cut.getContext("2d")!;
          cc.beginPath();
          outline.points.forEach(([x, y], i) => (i ? cc.lineTo(x, y) : cc.moveTo(x, y)));
          cc.closePath();
          cc.fill();
          if (opts.imageOnly) {
            cc.lineWidth = outline.bleed * 2;
            cc.lineJoin = "round";
            cc.stroke();
          }
          lc.globalCompositeOperation = "destination-in";
          lc.drawImage(cut, 0, 0);
          ctx.drawImage(layer, 0, 0);
        } else {
          ctx.drawImage(src, sx, sy, sw, sh, a.x * W, a.y * H, a.w * W, a.h * H);
        }
      } catch (e) {
        console.warn("Could not draw scene", e);
      }
    } else
    // 1. Base image — drawn at the EXACT normalised rect, no re-fit.
    if (opts.baseImageUrl && opts.imageRect) {
      try {
        const img = await loadImage(opts.baseImageUrl, true);
        const r = opts.imageRect;
        const tune = parseTuning(opts.imageFilter);
        let dx = r.x, dy = r.y, dw = r.w, dh = r.h;
        if (opts.shapeSafeRect) {
          const scan = await detectSubject(opts.baseImageUrl);
          const fitted = applyBBoxFit(dx, dy, dw, dh, scan, opts.shapeSafeRect, ovalRadii);
          // Shrinking exposes the canvas: carry the image's own pale backdrop
          // across it, so it doesn't sit in a visible square.
          if (fitted.dw < dw && scan?.backdrop) {
            ctx.fillStyle = `rgb(${scan.backdrop.join(",")})`;
            ctx.fillRect(0, 0, W, H);
          }
          ({ dx, dy, dw, dh } = fitted);
        }
        // The same where a motif was enlarged about its own middle and the
        // picture no longer reaches every side.
        if (opts.imageRectIsFill) {
          const backdrop = (await detectSubject(opts.baseImageUrl))?.backdrop;
          if (backdrop) { ctx.fillStyle = `rgb(${backdrop.join(",")})`; ctx.fillRect(0, 0, W, H); }
        }
        ctx.drawImage(tune ? tunedCopy(img, tune) : img, dx * W, dy * H, dw * W, dh * H);
      } catch (e) {
        console.warn("Could not draw base image", e);
      }
    } else if (opts.baseImageUrl) {
      // No rect supplied yet (e.g. brand-new image): fit the WHOLE image
      // inside the canvas (contain), as every preview shows it. This used to
      // cover-fit, which silently cut off the ends of any image whose shape
      // differed from the canvas -- a wide helicopter on a square canvas lost
      // its nose and tail in the chart while the previews showed all of it.
      try {
        const img = await loadImage(opts.baseImageUrl, true);
        const imgAR = img.naturalWidth / img.naturalHeight;
        // Inside the border, if there is one, so the border doesn't stitch
        // over the ends of the picture (rectangles; shaped canvases have
        // their own safe area below).
        const free = freeArea(opts.borderStyle, opts.borderColors, opts.canvasShape ?? canvasShape);
        const inner = { x: free.x * W, y: free.y * H, w: free.w * W, h: free.h * H };
        let dwN = inner.w, dhN = inner.h;
        if (imgAR > inner.w / inner.h) { dwN = inner.w; dhN = dwN / imgAR; }
        else { dhN = inner.h; dwN = dhN * imgAR; }
        let dxN = inner.x + (inner.w - dwN) / 2, dyN = inner.y + (inner.h - dhN) / 2;
        if (opts.shapeSafeRect) {
          const scan = await detectSubject(opts.baseImageUrl);
          const fitted = applyBBoxFit(dxN / W, dyN / H, dwN / W, dhN / H, scan, opts.shapeSafeRect, ovalRadii);
          if (fitted.dw < dwN / W && scan?.backdrop) {
            ctx.fillStyle = `rgb(${scan.backdrop.join(",")})`;
            ctx.fillRect(0, 0, W, H);
          }
          dxN = fitted.dx * W; dyN = fitted.dy * H; dwN = fitted.dw * W; dhN = fitted.dh * H;
        }
        const tune = parseTuning(opts.imageFilter);
        ctx.drawImage(tune ? tunedCopy(img, tune) : img, dxN, dyN, dwN, dhN);
      } catch (e) {
        console.warn("Could not draw base image", e);
      }
    }

    if (opts.imageOnly) return canvas;

    const refSize = Math.min(W, H);

    // Grid-cell math shared by the border, text and monogram layers below.
    const previewGridW = Math.max(1, Math.round(canvasDims.width * meshCount));
    const previewGridH = Math.max(1, Math.round(canvasDims.height * meshCount));
    const pxPerCellX = W / previewGridW;
    const pxPerCellY = H / previewGridH;
    const codeToHex = new Map(palette.map((p) => [p.code, p.hex]));
    const drawLayerCells = (layer: Layer | null) => {
      if (!layer) return;
      const { cells, offset, scale } = layer;
      for (let ry = 0; ry < cells.length; ry++) {
        const row = cells[ry];
        for (let rx = 0; rx < row.length; rx++) {
          const v = row[rx];
          if (v === LAYER_SENTINEL) continue;
          const hex = codeToHex.get(v) ?? "#3B4F35";
          const gx = offset.x + rx * scale;
          const gy = offset.y + ry * scale;
          ctx.fillStyle = hex;
          ctx.fillRect(gx * pxPerCellX, gy * pxPerCellY, scale * pxPerCellX, scale * pxPerCellY);
        }
      }
    };

    // 2. Border — anchored to canvas (independent of image/text/monogram).
    // Uses the SAME borderToLayer geometry the real chart engine's shape-aware
    // border logic is built on (src/lib/border-layers.ts), not a decorative
    // SVG approximation -- this is what makes "This is exactly what will be
    // sent to the chart" (the caption under this preview) actually true for
    // every canvas shape, not just rectangles.
    if (opts.borderStyle !== "none") {
      const borderShapeMask = (opts.canvasShape ?? canvasShape) === "rectangle"
        ? undefined
        : shapeMask(opts.canvasShape ?? canvasShape, previewGridW, previewGridH, canvasDims.width, canvasDims.height);
      const borderLayer = borderToLayer(
        "preview-border",
        borderSpec(opts.borderStyle, opts.borderColors, previewGridW, previewGridH),
        previewGridW, previewGridH, palette, LAYER_SENTINEL,
        borderShapeMask,
      );
      drawLayerCells(borderLayer);
    }

    // 3 & 4. Text and monogram — rendered from the SAME glyph layout the
    // charter uses, so the preview shows exactly what will be stitched. The
    // old CSS-font path drew at an arbitrary pixel size that bore no
    // relation to the charted footprint, so a user could see "tiny text"
    // in the preview, chart it, and get half the letters clipped.

    if (palette.length && previewGridW > 0 && previewGridH > 0) {
      const previewLetterArea = letterAreaFor(
        previewGridW, previewGridH, opts.borderStyle, opts.borderColors, opts.canvasShape ?? canvasShape,
      );
      const monoLayer = monogramToLayer(
        "preview-mono",
        {
          initials: opts.initials,
          colors: opts.initialColors,
          count: opts.monogramCount,
          fontCss: opts.monogramFontCss,
          fontId: monogramStyle === "m1" ? null : monogramStyle,
          shadowColor: monogramShadowColor,
          rotation: monogramRotation,
        },
        previewGridW, previewGridH, palette, LAYER_SENTINEL, opts.monogramPos, previewLetterArea,
      );
      drawLayerCells(monoLayer);

      const textLayer = textToLayer(
        "preview-text",
        {
          text: opts.text,
          fontCss: opts.textFontCss,
          color: opts.textColor,
          align: textAlign,
          boxWidthCells: textWrapEnabled ? Math.round(textBoxWidthFrac * previewGridW) : undefined,
          fontId: textFontId === "default" ? null : textFontId,
          shadowColor: textShadowColor,
          rotation: textRotation,
          letterSpacing: textLetterSpacing,
          wordSpacing: textWordSpacing,
          lineSpacing: textLineSpacing,
          fit: textFit === "none" ? undefined : textFit,
        },
        previewGridW, previewGridH, palette, LAYER_SENTINEL, opts.textPos, previewLetterArea,
      );
      drawLayerCells(textLayer);
    }


    // Display-only finished-shape outline, matching the stitch chart. Drawn last so
    // it sits above image/border/text. Deliberately AFTER the `opts.imageOnly` early
    // return above, so the image sent to the chart engine never contains the line.
    drawShapeOutline(
      ctx,
      opts.canvasShape ?? canvasShape,
      0, 0, W, H,
      canvasDims.width,
      canvasDims.height,
    );

    return canvas;

  }

  const handleSourceImageUpload = async (file: File) => {
    setUploadError(null);
    if (!/^image\/(jpeg|png)$/.test(file.type)) {
      setUploadError("Please upload a JPEG or PNG image.");
      return;
    }
    setIsProcessingUpload(true);
    try {
      const uploadEpoch = designEpochRef.current;
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error("Could not read file"));
        reader.readAsDataURL(file);
      });
      const img = await loadImage(dataUrl);
      const canvas = flattenOnWhite(img, 1024);
      // Classify flat artwork vs photograph — see input-type-detect.ts.
      // A fresh upload always starts from fresh detection, not the last override.
      setDetectedInputType(detectInputType(canvas));
      setInputTypeOverride(null);
      // The same flattened PNG is what the preview shows AND what the chart
      // function receives — they cannot diverge. It stays in the browser and
      // is only stored if the design is saved (see stored-images.ts).
      const signedUrl = canvas.toDataURL("image/png");
      setIsPortrait(false);
      setOrderAcknowledged(false);
      setImageRect(null); // re-fit for new image
      setScenePlace(null);
      setCropOpen(false); // fresh image -- start collapsed behind the Crop button again
      if (designEpochRef.current !== uploadEpoch) return;
      setUncroppedImageUrl(signedUrl);
      setGeneratedImageUrl(signedUrl);
      resetAutoColourCount();
      // Try auto-detecting a face; if found, pre-tick the portrait flag.
      const hasFace = await detectFaceFromUrl(signedUrl);
      if (hasFace) setIsPortrait(true);
    } catch (err) {
      console.error(err);
      setUploadError("Sorry, we couldn't process that image. Try a different file.");
    } finally {
      setIsProcessingUpload(false);
    }
  };




  // Chart generation
  const [maxColours, setMaxColours] = useState<number>(24);
  const [maxColoursTouched, setMaxColoursTouched] = useState<boolean>(false);
  // True when the number shown was filled in from a finished chart rather
  // than typed, so it must not cap the next design.
  const [maxColoursAuto, setMaxColoursAuto] = useState<boolean>(false);
  function resetAutoColourCount() {
    if (!maxColoursAuto) return;
    setMaxColours(24);
    setMaxColoursTouched(false);
    setMaxColoursAuto(false);
  }
  const [pendingColourChange, setPendingColourChange] = useState<{ before: number; after: number } | null>(null);
  const [shading, setShading] = useState<"none" | "light" | "medium" | "heavy">("medium");
  const [chartData, setChartData] = useState<ChartData | null>(null);
  const [isCharting, setIsCharting] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);

  // Image tuning
  const [brightness, setBrightness] = useState<number>(100);
  const [saturation, setSaturation] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const resetTuning = () => {
    setBrightness(100);
    setSaturation(100);
    setContrast(100);
  };

  const handleStartNewDesign = () => {
    designEpochRef.current++;
    setSavedChartKey(null);
    setShowResetDialog(false);
    localStorage.removeItem(DRAFT_KEY);

    // Step / tab
    setOpenStep("canvas-spec");
    setActiveTab("canvas");

    // Thread
    setThreadBrand(null);

    // Text & Lettering
    setTextValue("");
    setTextFontId(TEXT_FONTS[0].id);
    setTextColor(null);
    setTextLetterSpacing(1);
    setTextWordSpacing(0);
    setTextLineSpacing(0);

    // Monogram
    setInitials(["", "", ""]);
    setInitialColors([null, null, null]);
    setMonogramCount(3);
    setMonogramStyle("m1");

    // Independent overlay positions
    setTextPos({ x: 0.5, y: 0.86 });
    setMonogramPos({ x: 0.5, y: 0.14 });


    // Border
    setBorderStyle("none");
    setBorderFill(DEFAULT_BORDER_FILL);
    setBorderColors({
      none: [],
      filled: [],
      simple: [null],
      double: [null, null],
      poppy: [null, null],
      flowers: [null, null, null],
      ladder: [null, null, null],
      interlock: [null, null],
      spades: [null, null],
      "small-flowers": [null, null, null],
      "scandi-double": [null, null],
      "oak-and-acorn": [null, null],
      "scalloped-tulips": [null, null, null],
      "large-waves": [null, null],
      "small-wave": [null, null],
      hellenic: [null, null],
      squiggle: [null, null, null],
      chain: [null],
      scroll: [null],
      });

    // Canvas spec
    setCanvasShape("rectangle");
    setMeshCount(12);
    setFinishedWidth("");
    setFinishedHeight("");

    // Image generation
    setImageMode("generate");
    setUserText("");
    setStyleId(STYLE_PRESETS[0].id);
    setArtStyle("classic");
    setImageArtStyle(null);
    setGeneratedImageUrl(null);
    setImageRect(null);
    setScenePlace(null);
    setIsGenerating(false);
    setGenerateError(null);
    setUploadError(null);
    setIsProcessingUpload(false);
    setIsPortrait(false);
    setOrderAcknowledged(false);

    // Chart generation
    setMaxColours(24);
    setMaxColoursTouched(false);
    setMaxColoursAuto(false);
    setShading("medium");
    setChartData(null);
    setIsCharting(false);
    setChartError(null);
    chartBaseRef.current = null;
    lastCompositeRef.current = null;
    setCurrentDesignId(null);
    setCurrentDesignName("");
    setCurrentDesignCategory(null);
    setOrderPlaced(false);
    setOrderError(null);
    setProgressGrid(null);

    // Image tuning
    setBrightness(100);
    setSaturation(100);
    setContrast(100);

    // Preview
    setPreviewUrl(null);
    setIsBuildingPreview(false);

    // Everything else that belongs to a design: placed motifs, lettering
    // settings, tile fill, brick slots, upload detection, warnings.
    setPlacedMotifs([]);
    setLetterPlace({});
    setOverlayOrder([]);
    bakedLetteringRef.current = { text: false, mono: false };
    lastLayersRef.current = null;
    setTextShadowColor(null);
    setMonogramShadowColor(null);
    setTextRotation(0);
    setMonogramRotation(0);
    setTextAlign("center");
    setTextWrapEnabled(false);
    setTextBoxWidthFrac(0.6);
    setLettersOverBorder(false);
    setTileFillMotif(null);
    setBrickPatternMode("uniform");
    setBrickSlots({});
    setBrickSlotPrompts({});
    setInputTypeOverride(null);
    setGeometricDesign(false);
    setDetectedInputType(null);
    setUncroppedImageUrl(null);
    setPendingColourChange(null);
    setDetailWarning(null);
    setDetailAck(false);
    setThreadChoice(null);

    // Clear file inputs
    if (sourceImageInputRef.current) sourceImageInputRef.current.value = "";
  };
  // Identity tuning must be a genuinely ABSENT filter, not a no-op string.
  // ctx.filter = "brightness(100%) ..." is numerically identity but still
  // routes drawImage through the filter pipeline, which resamples in linear
  // light. Averaging black ink with white paper in linear space yields ~188
  // instead of ~128, so thin anti-aliased dark strokes are lifted to pale
  // grey while large flat areas are unaffected. Measured on a real upload:
  // pixels darker than sum 250 fell from 17,384 to 644 between the browser
  // and the chart engine, and the pure-black bucket (8,100 px) vanished
  // entirely while every olive bucket survived intact. That is why black
  // linework never reached the chart.
  const tuningIsIdentity = brightness === 100 && saturation === 100 && contrast === 100;
  const tuningFilter = tuningIsIdentity
    ? ""
    : `brightness(${brightness}%) saturate(${saturation}%) contrast(${contrast}%)`;

  async function buildAdjustedImage(url: string): Promise<string> {
    // Sliders untouched → use the already-uploaded image AS-IS. No re-flatten,
    // no re-encode — guarantees the chart sees the exact pixels in the preview.
    if (brightness === 100 && saturation === 100 && contrast === 100) return url;
    try {
      const img = await loadImage(url, true);
      const canvas = flattenWithFilter(img, tuningFilter);
      return canvas.toDataURL("image/png");
    } catch (err) {
      console.error("Could not build adjusted image", err);
      return url;
    }
  }

  const [activeTab, setActiveTab] = useState<string>("canvas");
  const [draftSaved, setDraftSaved] = useState(false);

  // Next walks the accordion in designSteps order; only the final step
  // hands off to the chart. Deriving the target from the array means
  // reordering steps can't silently strand a Next button pointing at the
  // wrong place (which is exactly what happened when Canvas Specification
  // moved to first).
  function goToNextStep(currentId: string) {
    const i = designSteps.findIndex((s) => s.id === currentId);
    if (i < 0) return;
    if (i === designSteps.length - 1) {
      setActiveTab("chart");
      return;
    }
    setOpenStep(designSteps[i + 1].id);
  }

  // Deep link from the Account page: /?design=<id> loads that saved design.
  // Runs after the draft-restore effect below (declared later, so it has
  // already flushed by the time this fires) and clears the param so a reload
  // doesn't re-load over any edits.
  const navigate = useNavigate();
  const { design: designParam } = Route.useSearch();
  const designParamLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!designParam || !user) return;
    if (designParamLoadedRef.current === designParam) return;
    designParamLoadedRef.current = designParam;
    loadDesign(designParam).finally(() => {
      navigate({ to: "/", search: {}, replace: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designParam, user]);

  // Restore design draft from localStorage on mount (survives tab eviction /
  // Lovable preview reloads). Runs once; each setter is guarded so missing
  // keys in an older draft are silently skipped.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || typeof d !== "object") return;
      // Discard drafts older than 7 days (signed image URLs expire then).
      if (Date.now() - (d.savedAt ?? 0) > 7 * 24 * 60 * 60 * 1000) {
        localStorage.removeItem(DRAFT_KEY);
        return;
      }
      if (d.openStep !== undefined) setOpenStep(d.openStep);
      if (d.activeTab !== undefined) setActiveTab(d.activeTab);
      if (d.threadBrand !== undefined) setThreadBrand(d.threadBrand);
      if (d.textValue !== undefined) setTextValue(d.textValue);
      if (d.textFontId !== undefined) setTextFontId(d.textFontId);
      if (d.textColor !== undefined) setTextColor(d.textColor);
      if (d.initials !== undefined) setInitials(d.initials);
      if (d.initialColors !== undefined) setInitialColors(d.initialColors);
      if (d.monogramCount !== undefined) setMonogramCount(d.monogramCount);
      if (d.monogramStyle !== undefined) setMonogramStyle(d.monogramStyle);
      if (d.textShadowColor !== undefined) setTextShadowColor(d.textShadowColor);
      if (d.monogramShadowColor !== undefined) setMonogramShadowColor(d.monogramShadowColor);
      if (d.textRotation !== undefined) setTextRotation(d.textRotation as Quarter);
      if (d.textLetterSpacing !== undefined) setTextLetterSpacing(d.textLetterSpacing as number);
    setTextWordSpacing(typeof d.textWordSpacing === "number" ? d.textWordSpacing : 0);
    setTextLineSpacing(typeof d.textLineSpacing === "number" ? d.textLineSpacing : 0);
      setTextFit(d.textFit === "shrink" || d.textFit === "wrap" ? d.textFit : "none");
      if (d.monogramRotation !== undefined) setMonogramRotation(d.monogramRotation as Quarter);

      if (d.textPos !== undefined) setTextPos(d.textPos);
      if (d.textAlign !== undefined) setTextAlign(d.textAlign);
      if (d.textWrapEnabled !== undefined) setTextWrapEnabled(d.textWrapEnabled);
      if (d.lettersOverBorder !== undefined) setLettersOverBorder(!!d.lettersOverBorder);
      if (d.textBoxWidthFrac !== undefined) setTextBoxWidthFrac(d.textBoxWidthFrac);
      if (d.monogramPos !== undefined) setMonogramPos(d.monogramPos);
      if (d.placedMotifs !== undefined) setPlacedMotifs(d.placedMotifs as PlacedMotif[]);
      setLetterPlace((d.letterPlace as typeof letterPlace | undefined) ?? {});
      setOverlayOrder((d.overlayOrder as string[] | undefined) ?? []);
      if (d.borderStyle !== undefined) setBorderStyle(d.borderStyle);
      if (d.borderColors !== undefined) setBorderColors(withAllBorders(d.borderColors));
      if (d.borderFill !== undefined) setBorderFill(readBorderFill(d.borderFill));
      if (d.meshCount !== undefined) setMeshCount(d.meshCount);
      if (d.canvasShape !== undefined) setCanvasShape(d.canvasShape);
      if (d.finishedWidth !== undefined) setFinishedWidth(d.finishedWidth);
      if (d.finishedHeight !== undefined) setFinishedHeight(d.finishedHeight);
      if (d.imageMode !== undefined) setImageMode(d.imageMode);
      if (d.userText !== undefined) setUserText(d.userText);
      if (d.styleId !== undefined) setStyleId(d.styleId);
      if (isArtStyle(d.artStyle)) setArtStyle(d.artStyle);
      if (isArtStyle(d.imageArtStyle)) setImageArtStyle(d.imageArtStyle);
      if (d.patternLayout === "halfdrop" || d.patternLayout === "trellis") setPatternLayout(d.patternLayout);
      if (d.brickPatternMode !== undefined) setBrickPatternMode(d.brickPatternMode as BrickPatternMode);
      else if (d.brickMode !== undefined) setBrickPatternMode("uniform"); // legacy "sceneWrap"/"allOver" both collapse to uniform
      if (d.brickSlots !== undefined) setBrickSlots(d.brickSlots as Partial<Record<BrickSlotKind, { url: string; repeats: number; contentMode?: BrickSlotContentMode }>>);
      if (d.brickSlotPrompts !== undefined) setBrickSlotPrompts(d.brickSlotPrompts as Record<string, string>);
      if (d.generatedImageUrl !== undefined) setGeneratedImageUrl(d.generatedImageUrl);
      if (d.imageRect !== undefined) setImageRect(d.imageRect);
      setScenePlace(d.scenePlace ?? null);
      if (d.isPortrait !== undefined) setIsPortrait(d.isPortrait);
      if (d.orderAcknowledged !== undefined) setOrderAcknowledged(d.orderAcknowledged);
      if (d.maxColours !== undefined) { setMaxColours(d.maxColours); setMaxColoursTouched(d.maxColoursTouched ?? true); setMaxColoursAuto(d.maxColoursAuto ?? true); }
      if (d.shading !== undefined) setShading(d.shading);
      if (d.brightness !== undefined) setBrightness(d.brightness);
      if (d.saturation !== undefined) setSaturation(d.saturation);
      if (d.contrast !== undefined) setContrast(d.contrast);
      // A draft may point at a stored picture whose link has since expired.
      const epoch = designEpochRef.current;
      snapshotWithFreshLinks({ generatedImageUrl: d.generatedImageUrl, brickSlots: d.brickSlots })
        .then((fresh) => {
          if (designEpochRef.current !== epoch) return;
          if (d.generatedImageUrl !== undefined) setGeneratedImageUrl(fresh.generatedImageUrl as string | null);
          if (d.brickSlots !== undefined) setBrickSlots(fresh.brickSlots as Partial<Record<BrickSlotKind, { url: string; repeats: number; contentMode?: BrickSlotContentMode }>>);
        })
        .catch(() => {});
    } catch {
      // Corrupt data — ignore silently.
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave design draft to localStorage (debounced 400 ms).
  // chartData is intentionally excluded — it's always re-generated.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const draft = {
          savedAt: Date.now(),
          openStep, activeTab, threadBrand,
          textValue, textFontId, textColor, textShadowColor, textRotation, textLetterSpacing, textWordSpacing, textLineSpacing, textFit,
          initials, initialColors, monogramCount, monogramStyle, monogramShadowColor, monogramRotation,

          textPos, monogramPos, textAlign, textWrapEnabled, textBoxWidthFrac, lettersOverBorder, placedMotifs, letterPlace, overlayOrder,
          borderStyle, borderColors, borderFill,
          canvasShape, meshCount, finishedWidth, finishedHeight,
          imageMode, userText, styleId, artStyle, imageArtStyle, patternLayout, brickPatternMode, brickSlots, brickSlotPrompts,
          generatedImageUrl, imageRect, scenePlace,
          isPortrait, orderAcknowledged,
          maxColours, maxColoursTouched, maxColoursAuto, shading,
          brightness, saturation, contrast,
        };
        try {
          localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        } catch {
          // Pictures held in the browser can exceed the browser's allowance;
          // keep every other setting rather than losing the whole draft.
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, generatedImageUrl: null, brickSlots: {} }));
        }
        setDraftSaved(true);
        setTimeout(() => setDraftSaved(false), DRAFT_SAVED_DISPLAY_MS);
      } catch {
        // Storage full or unavailable — fail silently.
      }
    }, 400);
    return () => clearTimeout(t);
  }, [
    openStep, activeTab, threadBrand,
    textValue, textFontId, textColor, textShadowColor, textRotation, textLetterSpacing, textWordSpacing, textLineSpacing, textFit,
    initials, initialColors, monogramCount, monogramStyle, monogramShadowColor, monogramRotation,

    textPos, monogramPos, textAlign, textWrapEnabled, textBoxWidthFrac, lettersOverBorder, placedMotifs, letterPlace, overlayOrder,
    borderStyle, borderColors, borderFill,
    canvasShape, meshCount, finishedWidth, finishedHeight,
    imageMode, userText, styleId, artStyle, imageArtStyle, patternLayout, brickPatternMode, brickSlots, brickSlotPrompts,
    generatedImageUrl, imageRect, scenePlace,
    isPortrait, orderAcknowledged,
    maxColours, maxColoursTouched, maxColoursAuto, shading,
    brightness, saturation, contrast,
  ]);
  const canvasStepComplete =
    canvasDims.width > 0 &&
    canvasDims.height > 0 &&
    !!meshCount;

  const canvasComplete =
    !!threadBrand &&
    canvasStepComplete;

  const selectedStyle =
    STYLE_PRESETS.find((s) => s.id === styleId) ?? STYLE_PRESETS[0];

  async function callEdgeFunction<T>(name: string, payload: unknown): Promise<T> {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${accessToken ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
    };
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`,
      { method: "POST", headers, body: JSON.stringify(payload) },
    );
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      let code: string | undefined;
      try {
        const j = await res.json();
        msg = j?.error || j?.message || msg;
        code = j?.code;
      } catch {}
      throw Object.assign(new Error(msg), { code });
    }
    return (await res.json()) as T;
  }

  // Charts are made by the engine in the app's own Cloudflare Worker
  // (/api/chart), which has time for detailed pictures. If it cannot be
  // reached at all, the same engine on Supabase is used instead.
  async function callChartEngine(payload: unknown): Promise<ChartData> {
    let res: Response | null = null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      res = await fetch("/api/chart", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(payload),
      });
    } catch {
      res = null;
    }
    if (!res || res.status === 404 || res.status === 405 || res.status >= 500) {
      return callEdgeFunction<ChartData>("chart", payload);
    }
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try { const j = await res.json(); msg = j?.error || j?.message || msg; } catch {}
      throw new Error(msg);
    }
    return (await res.json()) as ChartData;
  }

  // Images left on this account; null when there is no personal limit.
  const [imagesLeft, setImagesLeft] = useState<number | null>(null);
  useEffect(() => { setImagesLeft(null); }, [user?.id]);

  /** The server's wording for a limit or sign-in refusal, if that is what this is. */
  function limitMessage(err: unknown): string | undefined {
    const { code, message } = err as { code?: string; message?: string };
    if (!code) return undefined;
    if (code === "signin") setAuthModalOpen(true);
    if (code === "allowance") setImagesLeft(0);
    return message;
  }

  const handleGenerate = async () => {
    const epoch = designEpochRef.current;
    setIsGenerating(true);
    setGenerateError(null);
    try {
      // Pattern: the picture is the one motif the app repeats, so words about
      // the repeat (and, for the trellis layout, the trellis the app draws
      // itself) are left out of the description sent to the generator.
      let words = userText.trim();
      if (artStyle === "pattern") {
        const cleaned = words
          .replace(/\b(repeating|repeat(ed)?|all[- ]?over|tiled|seamless|patterns?)\b/gi, " ")
          .replace(patternLayout === "trellis" ? /\b(trellis(es)?|lattices?)\b/gi : /$^/, " ")
          .replace(/^\s*(with|and|of|in)\b/i, " ")
          .replace(/\b(with|and|of|in)\s*$/i, " ")
          .replace(/\s+/g, " ").trim();
        if (cleaned) words = cleaned;
      }
      const preset = artStyle === "pattern" ? STYLE_PRESETS[0] : selectedStyle;
      const positivePrompt = `${words}, ${preset.positive}`;
      const negativePrompt = preset.negative;
      // A scene has one look of its own and is asked for in the proportions
      // of the area it fills, laid out for the canvas shape (scene-area.ts).
      const genStyle: ArtStyleId = artStyle === "pattern" ? "pattern" : styleId === "scene" && canvasShape !== "brick" ? "scene" : artStyle;
      let size = { width: 1024, height: 1024 };
      let composition: string | undefined;
      // On a stocking or a round canvas the model is given the shape itself,
      // so the scene is painted inside it and composed for it (scene-guide.ts).
      let guide: ReturnType<typeof sceneGuide> = null;
      if (genStyle === "scene") {
        const area = sceneArea(canvasShape, canvasDims.width, canvasDims.height, meshCount, freeArea(borderStyle, borderColors[borderStyle] ?? [], canvasShape));
        const aspect = areaAspect(area, canvasDims.width, canvasDims.height);
        size = generationSize(aspect);
        composition = sceneComposition(canvasShape, aspect);
        guide = sceneGuide(canvasShape, canvasDims.width, canvasDims.height, meshCount, area, size.width, size.height);
      }
      const data = await callEdgeFunction<{ imageUrl: string; remaining?: number | null }>("generate", {
        positivePrompt,
        negativePrompt,
        width: size.width,
        height: size.height,
        artStyle: genStyle,
        composition,
        shapeImage: guide?.image,
        shapeMask: guide?.mask,
        shapeRef: guide?.ref,
      });
      if (!data?.imageUrl) throw new Error("No image returned");
      setImagesLeft(data.remaining ?? null);
      setImageArtStyle(genStyle);
      // On a stocking the name goes in the plain cuff above the scene, unless
      // the lettering has already been moved.
      if (genStyle === "scene" && canvasShape === "stocking" && textPos.x === 0.5 && textPos.y === 0.86) {
        const c = cuffCentre(canvasDims.width, canvasDims.height, meshCount);
        if (c) setTextPos(c);
      }
      setIsPortrait(false);
      setOrderAcknowledged(false);
      setImageRect(null); // re-fit for new image
      setScenePlace(null);
      setCropOpen(false); // fresh image -- start collapsed behind the Crop button again
      setUncroppedImageUrl(data.imageUrl);
      if (designEpochRef.current !== epoch) return;
      setGeneratedImageUrl(data.imageUrl);
      resetAutoColourCount();
      const hasFace = await detectFaceFromUrl(data.imageUrl);
      if (hasFace) setIsPortrait(true);
    } catch (err) {
      console.error(err);
      setGenerateError(
        limitMessage(err) ?? "Sorry, we couldn't generate your image. Please try again in a moment.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  async function handleGenerateBrickSlot(slot: BrickSlotKind) {
    const slotPrompt = (brickSlotPrompts[slot] ?? "").trim();
    if (!slotPrompt) {
      setBrickSlotError((cur) => ({ ...cur, [slot]: "Describe this piece first" }));
      return;
    }
    setBrickSlotError((cur) => ({ ...cur, [slot]: undefined }));
    setBrickSlotGenerating(slot);
    setGenerateError(null);
    try {
      // Pattern slots tile, so a square source is ideal. The centre motif
      // fills the centre panel, which is landscape (8.5 x 4.5in) -- 1536x1024
      // is the closest supported ratio, so the model composes to roughly the
      // right shape rather than having a square crop fitted into it.
      const isCenter = slot === "center";
      const data = await callEdgeFunction<{ imageUrl: string; remaining?: number | null }>("generate", {
        positivePrompt: buildBrickSlotPrompt(slot, slotPrompt, meshCount, brickSlots[slot]?.contentMode ?? "pattern"),
        negativePrompt: selectedStyle.negative,
        width: isCenter ? 1536 : 1024,
        height: 1024,
        artStyle,
      });
      if (!data?.imageUrl) throw new Error("No image returned");
      setImagesLeft(data.remaining ?? null);
      setBrickSlots((cur) => ({
        ...cur,
        [slot]: {
          url: data.imageUrl,
          repeats: cur[slot]?.repeats ?? 3,
          // Carry the user's Pattern/Single choice across regeneration —
          // dropping it silently reverted the composition to tiling.
          contentMode: cur[slot]?.contentMode ?? "pattern",
        },
      }));
    } catch (err) {
      console.error(err);
      setBrickSlotError((cur) => ({ ...cur, [slot]: limitMessage(err) ?? "Couldn't generate this piece. Try again." }));
    } finally {
      setBrickSlotGenerating(null);
    }
  }


  // Build the composite design canvas using current state.
  const currentMonogramFont =
    MONOGRAM_STYLES.find((s) => s.id === monogramStyle)?.font ?? "serif";

  // Canvas aspect ratio = single source of truth for output shape.
  // Uses the TRUE dims (see canvasDims) so stocking/brick preview correctly.
  const canvasAspect = (canvasDims.width || 1) / (canvasDims.height || 1);

  // A picture made in the app (Graphic or Heritage) fills the canvas until the stitcher crops
  // it: the generator leaves wide margins, and on a small canvas they cost the
  // motif the stitches its detail needs (subject-fit.ts).
  const isAppPicture = imageMode === "generate" && (imageArtStyle === "classic" || imageArtStyle === "heritage") && canvasShape !== "brick" && !!generatedImageUrl;
  // A scene fills the whole shape instead (scene-area.ts).
  const isScenePicture = imageMode === "generate" && imageArtStyle === "scene" && canvasShape !== "brick" && !!generatedImageUrl;
  const sceneRect = isScenePicture
    ? sceneArea(canvasShape, canvasDims.width, canvasDims.height, meshCount, freeArea(borderStyle, borderColors[borderStyle] ?? [], canvasShape))
    : null;
  async function pictureFill(): Promise<{ rect: NormRect; backdrop: string | null } | null> {
    if (!isAppPicture || !generatedImageUrl) return null;
    try {
      const [img, scan] = await Promise.all([loadImage(generatedImageUrl, true), detectSubject(generatedImageUrl)]);
      if (!scan) return null;
      const rect = fillRect(scan, img.naturalWidth / img.naturalHeight, canvasAspect, freeArea(borderStyle, borderColors[borderStyle] ?? [], canvasShape));
      return rect ? { rect, backdrop: scan.backdrop ? `rgb(${scan.backdrop.join(",")})` : null } : null;
    } catch {
      return null; // shown whole, as before
    }
  }
  // The same placement for the small previews that show the picture itself.
  const [fillPlacement, setFillPlacement] = useState<{ rect: NormRect; backdrop: string | null } | null>(null);
  const fillKey = JSON.stringify([isAppPicture, generatedImageUrl, canvasDims.width, canvasDims.height, meshCount, canvasShape, borderStyle, borderColors[borderStyle] ?? [], threadBrand, borderFillKey]);
  useEffect(() => {
    let cancelled = false;
    pictureFill().then((f) => { if (!cancelled) setFillPlacement(f); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fillKey]);
  const shownRect = imageRect ?? fillPlacement?.rect ?? null;
  const shownBackdrop = imageRect ? undefined : fillPlacement?.backdrop ?? undefined;

  // Image is pre-flattened with the user's tuning baked in at upload time; the
  // crop frame applies the filter live. For the unified pipeline we hand the
  // raw image + filter to composeDesignCanvas so preview and chart match.
  async function buildComposite(size = 1024, imageOnly = false): Promise<HTMLCanvasElement> {
    const fill = imageRect || sceneRect ? null : await pictureFill();
    return composeDesignCanvas({
      baseImageUrl: imageMode === "none" ? null : generatedImageUrl,
      size,
      aspect: canvasAspect,
      imageRect: sceneRect ? null : imageRect ?? fill?.rect ?? null,
      imageRectIsFill: !sceneRect && !imageRect && !!fill,
      imageFilter: tuningFilter,
      shapeSafeRect: sceneRect ? null : insetSafeRect(shapeFitSafeRect(canvasShape), canvasShape, borderInset(borderStyle, canvasShape)),
      sceneArea: sceneRect,
      scenePlace: sceneRect ? scenePlace : null,

      text: textValue,
      textFontCss: textFont.css,
      textColor,
      textPos,
      initials,
      initialColors,
      monogramCount,
      monogramFontCss: currentMonogramFont,
      monogramPos,
      borderStyle,
      borderColors: borderColors[borderStyle] ?? [],
      imageOnly,
      canvasShape,
      brickPatternMode,
      brickSlots,
    });
  }


  // An upload's kind (artwork, or photo or painting) is judged from what will
  // actually be charted, so it follows the crop: a screenshot of artwork,
  // checked whole, reads as a photo (its toolbars and the shrunken artwork),
  // but cropped to the artwork it reads correctly (tested 27 Dec 2026: ten
  // of ten screenshots of artwork once cropped, against none of ten whole).
  useEffect(() => {
    if (imageMode !== "upload" || !generatedImageUrl || canvasShape === "brick") return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const canvas = await buildComposite(1024, true);
        if (!cancelled) setDetectedInputType(detectInputType(canvas));
      } catch {
        // The upload's first check stands.
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageMode, generatedImageUrl, JSON.stringify(imageRect), canvasAspect, canvasShape]);

  // Live preview data URL — recomputed whenever any design input changes,
  // including canvas size / mesh, image crop rect, and tuning.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // The floating preview: small, or large (tapped, or while placing lettering).
  const [previewBig, setPreviewBig] = useState<boolean | null>(null);
  useEffect(() => { setPreviewBig(null); }, [openStep]);
  const previewLarge = previewBig ?? openStep === "text-lettering";
  const [isBuildingPreview, setIsBuildingPreview] = useState(false);
  // Motifs placed on the chart are part of the design too: the preview draws
  // them, so nothing turns up on the chart that the preview didn't show
  // (Delaney, 27 Dec 2026: motifs kept from an earlier session appeared only
  // once the chart was made). The picture's own lifted copy is left out.
  const extraMotifs = placedMotifs.filter((m) => !m.instanceId.startsWith("picture-"));
  function drawPlacedMotifs(canvas: HTMLCanvasElement) {
    if (!extraMotifs.length) return;
    const gw = Math.max(1, Math.round(canvasDims.width * meshCount));
    const gh = Math.max(1, Math.round(canvasDims.height * meshCount));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const sx = canvas.width / gw, sy = canvas.height / gh;
    const hexOf = (code: string) =>
      palette.find((t) => t.code === code)?.hex ??
      Object.values(THREAD_PALETTES).flat().find((t) => t.code === code)?.hex;
    for (const m of extraMotifs) {
      const cells = rotateCells(placedMotifCells(m), m.rotation ?? 0);
      const scale = m.scale || 1;
      cells.forEach((row, cy) => row.forEach((code, cx) => {
        if (code === LAYER_SENTINEL || code === NOT_STITCHABLE) return;
        const hex = hexOf(code);
        if (!hex) return;
        ctx.fillStyle = hex;
        const x = (m.offset.x + cx * scale) * sx, y = (m.offset.y + cy * scale) * sy;
        ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(scale * sx), Math.ceil(scale * sy));
      }));
    }
  }
  const previewDepKey = JSON.stringify({
    placedMotifs: extraMotifs.map((m) => [m.instanceId, m.offset, m.scale, m.rotation, m.shrink, m.keepBackground]),
    generatedImageUrl,
    imageMode,
    imageRect,
    scenePlace,
    textValue,
    textFontId,
    textColor,
    textPos,
    // Every lettering setting the preview draws with, so it moves and
    // changes as they are adjusted.
    textAlign,
    textWrapEnabled,
    textBoxWidthFrac,
    textRotation,
    textLetterSpacing,
    textWordSpacing,
    textLineSpacing,
    textFit,
    textShadowColor,
    monogramRotation,
    monogramShadowColor,
    initials,
    initialColors,
    monogramCount,
    monogramStyle,
    monogramPos,
    borderStyle,
    borderFillKey,
    borderColors: borderColors[borderStyle] ?? [],
    brightness,
    saturation,
    contrast,
    finishedWidth,
    finishedHeight,
    meshCount,
    canvasShape,
    brickPatternMode,
    brickSlots,
  });
  useEffect(() => {
    let cancelled = false;
    const hasContent =
      !!generatedImageUrl ||
      extraMotifs.length > 0 ||
      !!textValue.trim() ||
      initials.slice(0, monogramCount).some((v) => v) ||
      borderStyle !== "none" ||
      (canvasShape === "brick" && Object.values(brickSlots).some((v) => !!v?.url)) ||
      imageMode === "none";
    if (!hasContent) {
      setPreviewUrl(null);
      return;
    }
    setIsBuildingPreview(true);
    const t = setTimeout(async () => {
      try {
        const canvas = await buildComposite(512, false);
        drawPlacedMotifs(canvas);
        if (!cancelled) setPreviewUrl(canvas.toDataURL("image/png"));
      } catch (e) {
        console.warn("Live preview failed", e);
      } finally {
        if (!cancelled) setIsBuildingPreview(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewDepKey]);

  // Pick the closest "ivory/cream" thread from the active brand palette.
  function pickIvoryThread(): typeof palette[number] | null {
    if (!palette.length) return null;
    const preferNames = ["ivory", "cream", "ecru", "off white", "antique white", "white"];
    for (const term of preferNames) {
      const m = palette.find(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.family ?? "").toLowerCase().includes(term),
      );
      if (m) return m;
    }
    // Fall back to nearest hex match to a target ivory.
    const target = { r: 0xf2, g: 0xe9, b: 0xd4 };
    const toRgb = (hex: string) => {
      const h = hex.replace("#", "");
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
      };
    };
    let best = palette[0];
    let bestD = Infinity;
    for (const p of palette) {
      const c = toRgb(p.hex);
      const d =
        (c.r - target.r) ** 2 + (c.g - target.g) ** 2 + (c.b - target.b) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  // ===== My Designs library (save/load/delete) =====
  //
  // buildDesignSnapshot/applyDesignSnapshot deliberately mirror the SAME
  // field list as the existing localStorage draft autosave below (kept as a
  // separate, parallel set of functions rather than refactored to share code
  // with the already-working draft effects, to avoid risking a regression in
  // that working autosave path for the sake of a small amount of duplication).

  // Pictures held only in the browser are stored when a design is saved, and
  // the design keeps their storage paths rather than links that expire.
  const storedImagesRef = useRef(new Map<string, string>());
  async function snapshotForSave<S extends ReturnType<typeof buildDesignSnapshot>>(snap: S, userId: string): Promise<S> {
    const stored = storedImagesRef.current;
    const slots = { ...(snap.brickSlots ?? {}) } as typeof snap.brickSlots;
    for (const [kind, slot] of Object.entries(slots) as [BrickSlotKind, { url: string; repeats: number; contentMode?: BrickSlotContentMode }][]) {
      if (slot?.url) slots[kind] = { ...slot, url: (await referenceForSave(slot.url, userId, stored)) ?? slot.url };
    }
    return {
      ...snap,
      generatedImageUrl: await referenceForSave(snap.generatedImageUrl, userId, stored),
      brickSlots: slots,
    };
  }

  async function snapshotWithFreshLinks(d: Record<string, unknown>): Promise<Record<string, unknown>> {
    const slots = (d.brickSlots ?? {}) as Record<string, { url: string } | undefined>;
    const refs = [d.generatedImageUrl as string | null | undefined, ...Object.values(slots).map((v) => v?.url)];
    const links = await freshLinks(refs);
    const fresh = (ref: unknown) =>
      typeof ref === "string" && !ref.startsWith("blob:") ? (links.get(ref) ?? ref) : null;
    const out: Record<string, unknown> = { ...d };
    if ("generatedImageUrl" in d) out.generatedImageUrl = fresh(d.generatedImageUrl);
    if (d.brickSlots) {
      out.brickSlots = Object.fromEntries(
        Object.entries(slots).flatMap(([k, v]) => {
          const url = v ? fresh(v.url) : null;
          return v && url ? [[k, { ...v, url }]] : [];
        }),
      );
    }
    return out;
  }

  function buildDesignSnapshot() {
    return {
      openStep, activeTab, threadBrand,
      textValue, textFontId, textColor, textShadowColor, textRotation, textLetterSpacing, textWordSpacing, textLineSpacing, textFit,
      initials, initialColors, monogramCount, monogramStyle, monogramShadowColor, monogramRotation,

      textPos, monogramPos, textAlign, textWrapEnabled, textBoxWidthFrac, lettersOverBorder, placedMotifs, letterPlace, overlayOrder,
      borderStyle, borderColors, borderFill,
      canvasShape, meshCount, finishedWidth, finishedHeight,
      imageMode, userText, styleId, artStyle, imageArtStyle, patternLayout, brickPatternMode, brickSlots, brickSlotPrompts,
      generatedImageUrl, imageRect, scenePlace,
      isPortrait, orderAcknowledged,
      maxColours, maxColoursTouched, maxColoursAuto, shading,
      brightness, saturation, contrast,
    };
  }

  function applyDesignSnapshot(d: Record<string, unknown>) {
    designEpochRef.current++;
    if (d.openStep !== undefined) setOpenStep(d.openStep as string);
    if (d.activeTab !== undefined) setActiveTab(d.activeTab as string);
    if (d.threadBrand !== undefined) setThreadBrand(d.threadBrand as ThreadBrand | null);
    if (d.textValue !== undefined) setTextValue(d.textValue as string);
    if (d.textFontId !== undefined) setTextFontId(d.textFontId as string);
    if (d.textColor !== undefined) setTextColor(d.textColor as string | null);
    if (d.initials !== undefined) setInitials(d.initials as string[]);
    if (d.initialColors !== undefined) setInitialColors(d.initialColors as (string | null)[]);
    if (d.monogramCount !== undefined) setMonogramCount(d.monogramCount as 1 | 2 | 3);
    if (d.monogramStyle !== undefined) setMonogramStyle(d.monogramStyle as MonogramStyleId);
    if (d.textShadowColor !== undefined) setTextShadowColor(d.textShadowColor as string | null);
    if (d.monogramShadowColor !== undefined) setMonogramShadowColor(d.monogramShadowColor as string | null);
    if (d.textRotation !== undefined) setTextRotation(d.textRotation as Quarter);
    if (d.textLetterSpacing !== undefined) setTextLetterSpacing(d.textLetterSpacing as number);
    setTextWordSpacing(typeof d.textWordSpacing === "number" ? d.textWordSpacing : 0);
    setTextLineSpacing(typeof d.textLineSpacing === "number" ? d.textLineSpacing : 0);
    setTextFit(d.textFit === "shrink" || d.textFit === "wrap" ? d.textFit : "none");
    if (d.monogramRotation !== undefined) setMonogramRotation(d.monogramRotation as Quarter);

    if (d.textPos !== undefined) setTextPos(d.textPos as { x: number; y: number });
    if (d.textAlign !== undefined) setTextAlign(d.textAlign as "left" | "center" | "right");
    if (d.textWrapEnabled !== undefined) setTextWrapEnabled(d.textWrapEnabled as boolean);
    setLettersOverBorder(!!d.lettersOverBorder);
    if (d.textBoxWidthFrac !== undefined) setTextBoxWidthFrac(d.textBoxWidthFrac as number);
    if (d.monogramPos !== undefined) setMonogramPos(d.monogramPos as { x: number; y: number });
    setPlacedMotifs((d.placedMotifs as PlacedMotif[] | undefined) ?? []);
    setLetterPlace((d.letterPlace as typeof letterPlace | undefined) ?? {});
    setOverlayOrder((d.overlayOrder as string[] | undefined) ?? []);
    if (d.borderStyle !== undefined) setBorderStyle(d.borderStyle as BorderStyleId);
    if (d.borderColors !== undefined) setBorderColors(withAllBorders(d.borderColors as Record<string, (string | null)[]>));
    setBorderFill(readBorderFill(d.borderFill));
    if (d.canvasShape !== undefined) setCanvasShape(d.canvasShape as CanvasShape);
    if (d.meshCount !== undefined) setMeshCount(d.meshCount as number);
    if (d.finishedWidth !== undefined) setFinishedWidth(d.finishedWidth as string);
    if (d.finishedHeight !== undefined) setFinishedHeight(d.finishedHeight as string);
    if (d.imageMode !== undefined) setImageMode(d.imageMode as "generate" | "upload" | "none");
    if (d.userText !== undefined) setUserText(d.userText as string);
    if (d.styleId !== undefined) setStyleId(d.styleId as string);
    setArtStyle(isArtStyle(d.artStyle) ? d.artStyle : "classic");
    setImageArtStyle(isArtStyle(d.imageArtStyle) ? d.imageArtStyle : null);
    setPatternLayout(d.patternLayout === "trellis" ? "trellis" : "halfdrop");
    if (d.brickPatternMode !== undefined) setBrickPatternMode(d.brickPatternMode as BrickPatternMode);
    else if (d.brickMode !== undefined) setBrickPatternMode("uniform"); // legacy "sceneWrap"/"allOver" both collapse to uniform
    if (d.brickSlots !== undefined) setBrickSlots(d.brickSlots as Partial<Record<BrickSlotKind, { url: string; repeats: number; contentMode?: BrickSlotContentMode }>>);
    if (d.brickSlotPrompts !== undefined) setBrickSlotPrompts(d.brickSlotPrompts as Record<string, string>);
    if (d.generatedImageUrl !== undefined) setGeneratedImageUrl(d.generatedImageUrl as string | null);
    if (d.imageRect !== undefined) setImageRect(d.imageRect as NormRect | null);
    setScenePlace((d.scenePlace as ScenePlace | null | undefined) ?? null);
    if (d.isPortrait !== undefined) setIsPortrait(d.isPortrait as boolean);
    if (d.orderAcknowledged !== undefined) setOrderAcknowledged(d.orderAcknowledged as boolean);
    if (d.maxColours !== undefined) { setMaxColours(d.maxColours as number); setMaxColoursTouched((d.maxColoursTouched as boolean) ?? true); setMaxColoursAuto((d.maxColoursAuto as boolean) ?? true); }
    if (d.shading !== undefined) setShading(d.shading as "none" | "light" | "medium" | "heavy");
    if (d.brightness !== undefined) setBrightness(d.brightness as number);
    if (d.saturation !== undefined) setSaturation(d.saturation as number);
    if (d.contrast !== undefined) setContrast(d.contrast as number);
  }

  async function refreshMyDesigns() {
    if (!user) { setMyDesigns([]); return; }
    setMyDesignsLoading(true);
    const { data } = await supabase
      .from("designs")
      .select("id, name, thumbnail_url, updated_at, category")
      .order("updated_at", { ascending: false });
    setMyDesigns(await withFreshThumbnails((data as DesignSummary[]) ?? []));
    setMyDesignsLoading(false);
  }

  function handleOpenMyDesigns() {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setMyDesignsOpen(true);
    refreshMyDesigns();
  }

  async function saveDesign(name: string, forceNew: boolean = false, category: string | null = currentDesignCategory) {
    if (!user) return;
    // Saving under a different name over the loaded design would replace it
    // (Delaney lost a finished fox this way): ask first, and offer a new
    // design instead.
    if (currentDesignId && !forceNew && currentDesignName && name.trim() !== currentDesignName.trim()) {
      const replace = window.confirm(
        `This will replace your saved design "${currentDesignName}" with "${name.trim()}".\n\n` +
          `OK: replace "${currentDesignName}".\nCancel: keep it and save "${name.trim()}" as a new design.`,
      );
      if (!replace) forceNew = true;
    }
    let thumbnail_url: string | null = null;
    try {
      // Thumbnail reflects the actual charted stitch data, not the pre-chart
      // AI-generated source image -- see renderChartThumbnail's own comment.
      // Falls back to the old generated-image composite only in the
      // (shouldn't-happen-but-defensive) case chartData is somehow null when
      // a design is being saved.
      const thumbCanvas = chartData
        ? renderChartThumbnail(chartData, 256)
        : await buildComposite(256, false);
      thumbnail_url = await storeImage(thumbCanvas, user.id);
    } catch (e) {
      console.warn("Could not build design thumbnail", e);
    }
    // The chart as it stands is what gets saved: write any colour changes
    // made on the chart back into the placed motifs first, so reopening the
    // design cannot draw old colours back over it.
    const syncedMotifs = chartData ? syncMotifs(chartData, placedMotifs, overlayOrder) : placedMotifs;
    if (syncedMotifs.some((m, i) => m !== placedMotifs[i])) setPlacedMotifs(syncedMotifs);
    let designMeta: ReturnType<typeof buildDesignSnapshot>;
    try {
      designMeta = await snapshotForSave({ ...buildDesignSnapshot(), placedMotifs: syncedMotifs }, user.id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      window.alert(`Could not save the design's picture: ${msg}`);
      throw e;
    }
    // The stitches under the lettering and motifs are kept as well, so after
    // reopening, moving or changing them never leaves the old ones behind.
    let chartBase: ChartData | null = null;
    if (chartData && chartBaseRef.current && lastCompositeRef.current) {
      try { chartBase = foldManualEdits(syncedMotifs).base; } catch { chartBase = null; }
    }
    const row = {
      user_id: user.id,
      name,
      category,
      chart_data: chartData as unknown as Json,
      design_meta: { ...designMeta, chartBase } as unknown as Json,
      thumbnail_url,
      stitch_progress: progressGrid ? serializeProgress(gridToSnapshot(progressGrid)) : null,
    };
    // forceNew=true is "Save as New" -- always take the INSERT path so the
    // user gets a fresh row, regardless of whether a design is currently
    // loaded. Plain Save (forceNew=false) updates the loaded design when
    // one is loaded, otherwise inserts.
    try {
      if (currentDesignId && !forceNew) {
        const { error } = await supabase
          .from("designs")
          .update(row)
          .eq("id", currentDesignId);
        if (error) throw error;
        progressSync.markSaved(currentDesignId, progressGrid);
      } else {
        const { data, error } = await supabase
          .from("designs")
          .insert(row)
          .select("id")
          .single();
        if (error) throw error;
        if (data) {
          progressSync.markSaved(data.id, progressGrid);
          setCurrentDesignId(data.id);
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      window.alert(`Could not save design: ${msg}`);
      throw e;
    }
    setCurrentDesignName(name);
    setCurrentDesignCategory(category);
    refreshMyDesigns();
  }

  async function loadDesign(id: string) {
    const { data, error } = await supabase.from("designs").select("*").eq("id", id).single();
    if (error || !data) return;
    const loadedChart = data.chart_data as unknown as ChartData | null;
    const meta = { ...((data.design_meta as Record<string, unknown>) ?? {}) };
    // Reopen exactly the chart that was saved: designs saved before motifs
    // were kept in step can hold motifs in their old colours.
    if (loadedChart && Array.isArray(meta.placedMotifs)) {
      meta.placedMotifs = syncMotifs(loadedChart, meta.placedMotifs as PlacedMotif[], (meta.overlayOrder as string[] | undefined) ?? []);
    }
    const savedBase = meta.chartBase as ChartData | null | undefined;
    delete meta.chartBase;
    applyDesignSnapshot(await snapshotWithFreshLinks(meta));
    setChartData(loadedChart);
    const baseFits = !!(savedBase && loadedChart && savedBase.width === loadedChart.width && savedBase.height === loadedChart.height);
    chartBaseRef.current = baseFits ? savedBase! : loadedChart;
    lastCompositeRef.current = loadedChart;
    // Designs saved before the stitches underneath were kept: rebuild them
    // from the surrounding stitches once the lettering and motifs are known.
    recoverBaseRef.current = !!loadedChart && !baseFits;
    noteSavedChartRef.current = !!loadedChart;
    if (!loadedChart) setSavedChartKey(null);
    setCurrentDesignId(data.id);
    setCurrentDesignName(data.name);
    setCurrentDesignCategory(data.category ?? null);
    // Load + reconcile stitch progress against the loaded chart's actual
    // dimensions -- a resize between save and load can't be auto-mapped
    // (positional progress, see progress-persistence.ts), so that case falls
    // back to a fresh empty grid rather than trusting a mis-mapped count.
    if (loadedChart) {
      let nextProgress = makeProgressGrid(loadedChart.width, loadedChart.height);
      if (data.stitch_progress) {
        try {
          const loadedSnapshot = deserializeProgress(data.stitch_progress);
          const result = reconcileProgress(loadedSnapshot, {
            width: loadedChart.width,
            height: loadedChart.height,
          });
          if (result.ok && result.snapshot) nextProgress = snapshotToGrid(result.snapshot);
        } catch (e) {
          console.warn("Could not load stitch progress", e);
        }
      }
      setProgressGrid(progressSync.adopt(data.id, nextProgress));
    } else {
      setProgressGrid(null);
    }
    setMyDesignsOpen(false);
    setActiveTab("canvas");
  }

  /** Move a saved design to another category straight from My Designs. */
  async function setDesignCategory(id: string, category: string | null): Promise<{ error: string | null }> {
    const previous = myDesigns.find((d) => d.id === id)?.category ?? null;
    setMyDesigns((list) => list.map((d) => (d.id === id ? { ...d, category } : d)));
    if (id === currentDesignId) setCurrentDesignCategory(category);
    const { error } = await supabase.from("designs").update({ category }).eq("id", id);
    if (error) {
      setMyDesigns((list) => list.map((d) => (d.id === id ? { ...d, category: previous } : d)));
      if (id === currentDesignId) setCurrentDesignCategory(previous);
      return { error: error.message };
    }
    return { error: null };
  }

  async function deleteDesignById(id: string): Promise<{ error: string | null }> {
    const { error } = await supabase.from("designs").delete().eq("id", id);
    if (error) {
      // ON DELETE RESTRICT on orders.design_id -- surface a clear message
      // rather than a raw Postgres error if this design has an order on it.
      const msg = error.message.includes("foreign key")
        ? "This design has an order on it, so it can't be deleted."
        : error.message;
      return { error: msg };
    }
    if (id === currentDesignId) {
      setCurrentDesignId(null);
      setCurrentDesignName("");
    setCurrentDesignCategory(null);
    }
    refreshMyDesigns();
    return { error: null };
  }

  // An order needs a design_id (the orders table requires one, not null) --
  // so ordering an unsaved design is refused with a clear message rather
  // than silently auto-saving it under a name the user didn't choose.
  // order_details is a snapshot of the finishing spec AT ORDER TIME (shape,
  // size, mesh, brand, portrait acknowledgement) -- deliberately NOT wired to
  // any payment step yet (none exists); this only records order intent/status.
  async function handlePlaceOrder() {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!currentDesignId) {
      setOrderError('Please save your design first -- use "Save design" on the PDF & Threads page, or "My Designs".');
      return;
    }
    setOrderError(null);
    setPlacingOrder(true);
    const { error } = await supabase.from("orders").insert({
      user_id: user.id,
      design_id: currentDesignId,
      order_details: {
        canvasShape,
        meshCount,
        finishedWidthInches: canvasDims.width,
        finishedHeightInches: canvasDims.height,
        threadBrand,
        isPortrait,
        orderAcknowledged,
      } as unknown as Json,
    });
    setPlacingOrder(false);
    if (error) {
      setOrderError(error.message);
      return;
    }
    setOrderPlaced(true);
  }

  // ===== Motif Library layers: non-destructive border/text/monogram =====
  //
  // Replaces the old destructive stampBorderOnChart/stampTextOnChart path.
  // chartBaseRef holds the pre-overlay base (blank ivory fill, or the raw
  // image chart from the edge function -- border still server-baked there,
  // unchanged). lastCompositeRef holds the exact composite StitchChart was
  // last shown/editing. Whenever a layer-affecting input changes (text
  // content/colour/position, monogram, border) AFTER a chart already exists,
  // mergeManualEdit first folds any manual paint/select edits the user made
  // into chartBaseRef, THEN the new layer positions are composited on top --
  // so repositioning text never discards a manual edit, and painting over a
  // letter permanently sticks even after the letter later moves elsewhere.
  //
  // Distinct sentinel from NOT_STITCHABLE on purpose (see canvas-shape-mask.ts):
  // this one means "this layer doesn't touch this cell", not "outside the
  // finished shape" -- the two concerns are unrelated and must never collide.
  const LAYER_SENTINEL = "__LAYER_TRANSPARENT__";
  // Stitches inside the border, for the Background tool's "Inside the border
  // only": up to the border's inner edge, not leaking out between border
  // motifs. Rectangles only.
  const chartInsideBorder = useMemo(() => {
    const w = chartData?.width ?? 0, h = chartData?.height ?? 0;
    if (!w || !h || borderStyle === "none" || canvasShape !== "rectangle" || !palette.length) return null;
    const layer = borderToLayer(
      "inside-border",
      borderSpec(borderStyle, borderColors[borderStyle] ?? [], w, h),
      w, h, palette, LAYER_SENTINEL,
    );
    return layer ? insideBorderMask(layer.cells as string[][], LAYER_SENTINEL) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartData?.width, chartData?.height, borderStyle, borderColors[borderStyle], borderFillKey, canvasShape, palette]);
  const chartBaseRef = useRef<ChartData | null>(null);
  // The exact Layer[] that produced lastCompositeRef. Edit attribution must
  // run against THESE, not freshly-rebuilt layers -- a rebuild would already
  // reflect the new positions and would mis-attribute every moved cell.
  const lastLayersRef = useRef<Layer[] | null>(null);
  // Set when folding chart edits changed a lettering or border colour.
  const foldRecolouredRef = useRef(false);
  const maxColoursBeforeEditRef = useRef<number | null>(null);
  const lastCompositeRef = useRef<ChartData | null>(null);
  const chartDataRef = useRef<ChartData | null>(null);
  useEffect(() => {
    chartDataRef.current = chartData;
  }, [chartData]);

  // Thread stash for shopping-list substitution hints. Same shape of fetch as
  // refreshMyDesigns above (RLS scopes it to the signed-in user).
  useEffect(() => {
    if (!user) {
      setStash([]);
      return;
    }
    let cancelled = false;
    listStash().then(({ rows }) => {
      if (!cancelled) setStash(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);


  // Debounced stitch-progress autosave -- only once a design has actually
  // been saved (progress needs a design_id to attach to, same constraint as
  // orders). A longer debounce than the local draft's 400ms since this is a
  // real database write, not localStorage, and progress can update rapidly
  // during a drag in the Progress tool.
  // Progress sync (progress-sync.ts): merges with marks made on other
  // devices and keeps unsent marks in this browser until they reach the
  // server.
  const progressRemote = useMemo<ProgressRemote>(
    () => ({
      read: async (id) => {
        const { data, error } = await supabase
          .from("designs")
          .select("stitch_progress")
          .eq("id", id)
          .single();
        if (error) throw error;
        return (data?.stitch_progress as string | null) ?? null;
      },
      write: async (id, serialized) => {
        const { error } = await supabase
          .from("designs")
          .update({ stitch_progress: serialized })
          .eq("id", id);
        if (error) throw error;
      },
    }),
    [],
  );
  const progressSync = useProgressSync({
    designId: currentDesignId,
    progress: progressGrid,
    setProgress: setProgressGrid,
    remote: progressRemote,
  });

  // The space inside the border, where lettering goes unless the stitcher
  // lets it overlap. One clear stitch is left next to the border. Shaped
  // canvases and borders too deep to leave real room use the whole canvas.
  const letterAreaCache = useRef(new Map<string, LetterArea | undefined>());
  function letterAreaFor(
    gw: number,
    gh: number,
    style: string,
    colors: (string | null)[],
    shape: string,
  ): LetterArea | undefined {
    if (lettersOverBorder || style === "none" || shape !== "rectangle" || !palette.length) return undefined;
    const key = `${gw}x${gh}|${style}|${colors.join(",")}|${palette.length}|${style === "filled" ? `${borderFillKey}|${meshCount}` : ""}`;
    const cache = letterAreaCache.current;
    if (cache.has(key)) return cache.get(key);
    const layer = borderToLayer(
      "letter-area",
      borderSpec(style, colors, gw, gh),
      gw, gh, palette, LAYER_SENTINEL,
    );
    const area = layer ? letterAreaInsideBorder(layer.cells as string[][], LAYER_SENTINEL) : undefined;
    if (cache.size > 50) cache.clear();
    cache.set(key, area);
    return area;
  }

  // Lettering moved or resized on the chart: same size steps as motifs
  // (1..10 stitches per lettering stitch; 0, -1, -2 = a half, third, quarter).
  function placeLettering(l: Layer, place?: LetterPlace): Layer {
    lastLetterNativeRef.current[l.id] = { w: l.width, h: l.height };
    if (!place) return l;
    let cells = l.cells as string[][];
    let scale = l.scale;
    if (place.sizeStep !== undefined) {
      const s = Math.max(-2, Math.min(10, Math.round(place.sizeStep)));
      if (s >= 1) scale = s;
      else { scale = 1; cells = shrinkMotif(cells, 2 - s, LAYER_SENTINEL); }
    }
    const w = (cells[0]?.length ?? 0) * scale, h = cells.length * scale;
    // Without a moved position, keep the lettering centred where it was.
    const offset = place.offset ?? {
      x: Math.round(l.offset.x + (l.width * l.scale - w) / 2),
      y: Math.round(l.offset.y + (l.height * l.scale - h) / 2),
    };
    return makeLayer({ id: l.id, kind: l.kind, cells, offset, scale });
  }
  function overlayKey(l: Layer): string {
    return l.id.startsWith("placed-") ? l.id.slice(7) : l.id;
  }
  function orderOverlay(stack: Layer[]): Layer[] {
    if (overlayOrder.length === 0) return stack;
    const rank = new Map(overlayOrder.map((k, i) => [k, i]));
    const listed = stack.filter((l) => rank.has(overlayKey(l))).sort((a, b) => rank.get(overlayKey(a))! - rank.get(overlayKey(b))!);
    return [...listed, ...stack.filter((l) => !rank.has(overlayKey(l)))];
  }

  function buildOverlayLayers(
    gridW: number,
    gridH: number,
    includeBorder: boolean,
    motifsOverride?: PlacedMotif[],
  ): Layer[] {
    const layers: Layer[] = [];
    const letterArea = includeBorder
      ? letterAreaFor(gridW, gridH, borderStyle, borderColors[borderStyle] ?? [], canvasShape)
      : undefined;
    if (includeBorder) {
      const supportedBorderStyles = ["filled", "simple", "double", "poppy", "flowers", "ladder", "interlock", "spades", "small-flowers", "scandi-double", "oak-and-acorn", "scalloped-tulips", "large-waves", "small-wave", "hellenic", "squiggle", "chain", "scroll"];
      if (supportedBorderStyles.includes(borderStyle)) {
        // Non-rectangular canvases pass the real shape mask so borderToLayer
        // follows the shape instead of insetting a rectangle. Rectangle
        // passes undefined explicitly -- borderToLayer's internal
        // isUnrestricted() check treats that identically to "no mask", so
        // rectangle behaviour is provably unchanged.
        const borderShapeMask = canvasShape === "rectangle"
          ? undefined
          : shapeMask(canvasShape, gridW, gridH, canvasDims.width, canvasDims.height);
        const bl = borderToLayer(
          "border",
          borderSpec(borderStyle, borderColors[borderStyle] ?? [], gridW, gridH),
          gridW, gridH, palette, LAYER_SENTINEL,
          borderShapeMask,
        );
        if (bl) layers.push(bl);
      }
    }
    // Placed motifs, bottom-to-top in array order. Above the border (§11.7:
    // a motif may render in front of the border; only background sits under
    // it), below text/monogram so lettering stays legible on top.
    const motifList = motifsOverride ?? placedMotifs;
    const stack: Layer[] = [];
    for (const pm of motifList) {
      // Rotation is lossless (rotateCells is pure reindexing). Offset stays
      // as stored -- unlike text there's no centring to redo, but note the
      // footprint width/height swap when the rotation is 90 or 270.
      const rotatedCells = rotateCells(placedMotifCells(pm), pm.rotation ?? 0);
      stack.push(
        makeLayer({
          id: `placed-${pm.instanceId}`,
          kind: "motif",
          cells: rotatedCells,
          offset: pm.offset,
          scale: pm.scale,
        }),
      );
    }
    const tl = textToLayer(
      "text",
      {
        text: textValue,
        fontCss: textFont.css,
        color: textColor,
        align: textAlign,
        boxWidthCells: textWrapEnabled ? Math.round(textBoxWidthFrac * gridW) : undefined,
        fontId: textFontId === "default" ? null : textFontId,
        shadowColor: textShadowColor,
        rotation: textRotation,
        letterSpacing: textLetterSpacing,
          wordSpacing: textWordSpacing,
          lineSpacing: textLineSpacing,
          fit: textFit === "none" ? undefined : textFit,

      },
      gridW, gridH, palette, LAYER_SENTINEL, textPos, letterArea,
    );
    if (tl && !bakedLetteringRef.current.text) stack.push(placeLettering(tl, letterPlace.text));
    const ml = monogramToLayer(
      "mono",
      {
        initials, colors: initialColors, count: monogramCount, fontCss: currentMonogramFont,
        fontId: monogramStyle === "m1" ? null : monogramStyle,
        shadowColor: monogramShadowColor,
        rotation: monogramRotation,
      },

      gridW, gridH, palette, LAYER_SENTINEL, monogramPos, letterArea,
    );
    if (ml && !bakedLetteringRef.current.mono) stack.push(placeLettering(ml, letterPlace.mono));
    layers.push(...orderOverlay(stack));
    return layers;
  }

  // Composite the current layers onto `base` and apply the canvas-shape mask
  // -- the single path both the initial "Generate Chart" click and every
  // subsequent live reposition go through, so they can never disagree.
  // Phase B: ownership-aware fold of manual edits, replacing the bare
  // mergeManualEdit call every recompose site used to make. Each changed
  // cell is attributed to whichever layer owns it -- the same top-down
  // traversal hitTest uses for selection, so selection, rendering and
  // edit-attribution can never disagree.
  //   * owned by a placed motif   -> written into that motif's OWN cells, so
  //                                  the edit travels with it when it moves
  //   * owned by border/text/mono -> counted and dropped. Rebuilt from
  //                                  config every recompose so the edit
  //                                  cannot persist -- but must NOT fall
  //                                  back to the base, which is exactly what
  //                                  destroyed the border stitches.
  //   * owned by nothing          -> written into the base, as before
  function foldManualEdits(motifs: PlacedMotif[]): { base: ChartData; motifs: PlacedMotif[] } {
    const base = chartBaseRef.current!;
    const lastComposite = lastCompositeRef.current!;
    const edited = chartDataRef.current!;
    const layers = lastLayersRef.current;
    if (!layers) {
      // No captured layers (first recompose after load) -- fall back to the
      // original positional merge rather than guessing ownership.
      return { base: mergeManualEdit(base, lastComposite, edited), motifs };
    }
    const result = { ...mergeManualEditAttributed(base, lastComposite, edited, layers, LAYER_SENTINEL) };
    // A border's own stitches are redrawn with it, never kept underneath.
    // A Bargello background carries on beneath the design, unseen.
    if (edited.width === base.width && edited.height === base.height) {
      const { width: w, height: h } = base;
      const marks = withoutBorderStitches(result.base.stitchLayer, base.stitchLayer, w, h);
      result.base = { ...result.base, stitchLayer: restoreBargelloUnder(marks, base.stitchLayer, hiddenMask(layers, w, h, LAYER_SENTINEL), w, h) };
    } else {
      result.base = { ...result.base, stitchLayer: withoutBorderStitches(result.base.stitchLayer, base.stitchLayer, base.width, base.height) };
    }
    // Lettering stays its own layer, like a motif. Edits that pass under it
    // (a background fill, say) go into the stitches beneath it. Only if the
    // stitcher has moved or resized the lettering itself with Select -- its
    // stitches now appear somewhere else -- is it kept as ordinary stitches,
    // so the original isn't drawn back underneath.
    {
      const picked = pickedSinceFoldRef.current;
      pickedSinceFoldRef.current = false;
      const copied = picked ? letteringCopiedElsewhere(lastComposite, edited, layers, LAYER_SENTINEL, ["text", "mono"]) : [];
      if (copied.length) {
        const baked = bakeEditedLettering(result.base, lastComposite, edited, layers, LAYER_SENTINEL, copied);
        result.base = baked.base;
        if (baked.ids.includes("text")) { bakedLetteringRef.current.text = true; setTextValue(""); }
        if (baked.ids.includes("mono")) { bakedLetteringRef.current.mono = true; setInitials(["", "", ""]); }
      }
      const live = ["text", "mono"].filter((id) => !copied.includes(id));
      // Lettering recoloured on the chart takes the new colour itself.
      const rec = letteringRecolours(lastComposite, edited, layers, LAYER_SENTINEL, live);
      // Lettering colours are kept as the thread's hex; the chart uses codes.
      const swapHex = (m: Map<string, string> | undefined, hex: string | null): string | null => {
        if (!m || !hex || !palette.length) return null;
        // The thread the colour was drawn in, found the way the layers find it.
        const from = nearestThread(hex.startsWith("#") ? hex : `#${hex}`, palette).code;
        const to = from ? m.get(from) : undefined;
        if (!to) return null;
        return palette.find((t) => t.code === to)?.hex ?? edited.palette.find((p) => p.id === to)?.hex ?? null;
      };
      const t = rec.swaps.get("text");
      const tc = swapHex(t, textColor), ts = swapHex(t, textShadowColor);
      if (tc) { setTextColor(tc); foldRecolouredRef.current = true; }
      if (ts) { setTextShadowColor(ts); foldRecolouredRef.current = true; }
      // The border recoloured on the chart (in the key, say) takes the new
      // colours itself; otherwise it is rebuilt in its old colours.
      const br = letteringRecolours(lastComposite, edited, layers, LAYER_SENTINEL, ["border"]).swaps.get("border");
      if (br && borderStyle === "filled") {
        const { hexes, edge } = borderThreads(borderFill);
        const next = hexes.map((h) => swapHex(br, h) ?? h), nextEdge = swapHex(br, edge);
        if (nextEdge || next.some((h, i) => h !== hexes[i])) {
          setBorderFill((f) => ({
            ...f,
            threads: { ...f.threads, [f.pattern]: next },
            edgeHex: nextEdge ?? f.edgeHex,
          }));
          foldRecolouredRef.current = true;
        }
      } else if (br) {
        const cur = borderColors[borderStyle] ?? [];
        const n = BORDER_STYLES.find((b) => b.id === borderStyle)?.layers ?? cur.length;
        const next = Array.from({ length: n }, (_, i) => {
          const shown = cur[i] ?? BORDER_DEFAULT_COLOURS[i] ?? "#3B4F35";
          return swapHex(br, shown) ?? cur[i] ?? null;
        });
        if (next.some((c, i) => c !== (cur[i] ?? null))) {
          setBorderColors((prev) => ({ ...prev, [borderStyle]: next }));
          foldRecolouredRef.current = true;
        }
      }
      const mo = rec.swaps.get("mono");
      if (mo) {
        const next = initialColors.map((c) => swapHex(mo, c) ?? c);
        if (next.some((c, i) => c !== initialColors[i])) { setInitialColors(next); foldRecolouredRef.current = true; }
        const ms = swapHex(mo, monogramShadowColor);
        if (ms) { setMonogramShadowColor(ms); foldRecolouredRef.current = true; }
      }
      result.base = editsUnderLettering(result.base, lastComposite, edited, layers, LAYER_SENTINEL, live, rec.cells);
    }
    // Fills and recolours carry on under the motifs and lettering, so moving
    // one never leaves its outline behind in the old background colour.
    if (edited.width === base.width && edited.height === base.height) {
      const nb = chartToCodeGrid(result.base);
      const carried = fillUnderLayers(
        chartToCodeGrid(base), nb, chartToCodeGrid(lastComposite), chartToCodeGrid(edited),
        hiddenMask(layers, base.width, base.height, LAYER_SENTINEL),
      );
      if (carried !== nb) {
        const byCode = new Map<string, ChartPaletteEntry>();
        for (const p of result.base.palette) byCode.set(p.id, p);
        for (const p of edited.palette) if (!byCode.has(p.id)) byCode.set(p.id, p);
        result.base = { ...codeGridToChart(carried, (code) => byCode.get(code)!), stitchLayer: result.base.stitchLayer, backgroundFill: result.base.backgroundFill, backgroundArea: result.base.backgroundArea, lines: result.base.lines, symbolChoices: result.base.symbolChoices };
      }
    }
    let nextMotifs = motifs;
    if (result.layerEdits.size > 0) {
      nextMotifs = motifs.map((pm) => {
        const edits = result.layerEdits.get(`placed-${pm.instanceId}`);
        if (!edits || edits.length === 0) return pm;
        // A shrunk motif's stitches don't map one-to-one onto its own cells.
        if ((pm.shrink ?? 1) > 1) return pm;
        // Layer cells are ROTATED; map each edit back to the motif's native
        // cell before writing.
        const deg = pm.rotation ?? 0;
        const nh = pm.height, nw = pm.width;
        const cells = pm.cells.map((row) => row.slice());
        for (const e of edits) {
          let nr: number, nc: number;
          if (deg === 0) { nr = e.row; nc = e.col; }
          else if (deg === 180) { nr = nh - 1 - e.row; nc = nw - 1 - e.col; }
          else if (deg === 90) { nr = nh - 1 - e.col; nc = e.row; }
          else { nr = e.col; nc = nw - 1 - e.row; }
          if (nr < 0 || nc < 0 || nr >= nh || nc >= nw) continue;
          cells[nr][nc] = e.code;
        }
        return { ...pm, cells };
      });
    }
    if (result.discardedOnRebuiltLayers > 0 || result.refusedOnScaledLayers > 0) {
      console.log("manual-edit attribution:", JSON.stringify({
        touched: result.touched,
        intoLayers: result.layerEdits.size,
        discardedOnRebuiltLayers: result.discardedOnRebuiltLayers,
        refusedOnScaledLayers: result.refusedOnScaledLayers,
      }));
    }
    return { base: result.base, motifs: nextMotifs };
  }

  /** The decorative stitches with a Bargello border's upright stitches added,
   *  where nothing lies over the border. They belong to the border, so any
   *  from before are cleared first. */
  function withBorderStitches(layer: StitchLayer | undefined, layers: Layer[], w: number, h: number): StitchLayer | undefined {
    const clean = withoutBorderStitches(layer, null, w, h);
    if (borderStyle !== "filled" || borderFill.pattern !== "bargello") return clean;
    const border = layers.find((l) => l.kind === "border");
    if (!border) return clean;
    const over = hiddenMask(layers.filter((l) => l !== border), w, h, LAYER_SENTINEL);
    const mask = canvasShape === "rectangle" ? null : shapeMask(canvasShape, w, h, canvasDims.width, canvasDims.height);
    const slots = borderSlots(borderFill, 2, borderBand(borderFill.widthIn, meshCount, w, h), w, h, mask);
    // The edging line along the inner side stays tent stitch.
    const idxs: number[] = [];
    slots.forEach((v, i) => { if (v >= 0 && v !== EDGE_SLOT && !over[i]) idxs.push(i); });
    const { base: pattern, ox, oy, scale } = borderBargello(borderFill, w, h);
    return applyStitch(clean, w, h, idxs, borderBargelloStitchId(pattern, ox, oy, scale));
  }
  /** The decorative stitches without a border's, putting back what was under
   *  them (`under`) where that is known. */
  function withoutBorderStitches(layer: StitchLayer | undefined, under: StitchLayer | undefined | null, w: number, h: number): StitchLayer | undefined {
    if (!layer?.kinds.some((k) => k.startsWith(BORDER_BARGELLO))) return layer;
    const cur = decodeStitchLayer(layer, w, h);
    if (!cur) return layer;
    const old = decodeStitchLayer(under, w, h);
    const kinds = cur.kinds.slice();
    for (let i = 0; i < cur.cells.length; i++) {
      const v = cur.cells[i];
      if (!v || !cur.kinds[v - 1]?.startsWith(BORDER_BARGELLO)) continue;
      const was = old?.cells[i] ? old.kinds[old.cells[i] - 1] : null;
      if (!was || was.startsWith(BORDER_BARGELLO)) { cur.cells[i] = 0; continue; }
      let at = kinds.indexOf(was);
      if (at < 0) { kinds.push(was); at = kinds.length - 1; }
      cur.cells[i] = at + 1;
    }
    return encodeStitchLayer(kinds, cur.cells);
  }

  function recomposeChart(
    base: ChartData,
    includeBorder: boolean,
    motifsOverride?: PlacedMotif[],
  ): ChartData {
    const layers = buildOverlayLayers(base.width, base.height, includeBorder, motifsOverride);
    lastLayersRef.current = layers;
    const composited = applyLayersToChart(base, layers, palette, LAYER_SENTINEL);
    const masked = applyCanvasShapeMask(composited, canvasShape, canvasDims.width, canvasDims.height);
    // Which stitches are Bargello (or other decorative stitches) and the
    // background's fill belong to the chart, not its colours: keep them.
    const w = base.width, h = base.height;
    const marks = hideBargelloUnder(base.stitchLayer, hiddenMask(layers, w, h, LAYER_SENTINEL), w, h);
    return { ...masked, stitchLayer: withBorderStitches(marks, layers, w, h), backgroundFill: base.backgroundFill, backgroundArea: base.backgroundArea, lines: base.lines, symbolChoices: base.symbolChoices };
  }


  async function refreshMotifs() {
    if (!threadBrand) return;
    setMotifsLoading(true);
    setMotifsError(null);
    const { mine, preloaded, error } = await listMotifs(threadBrand);
    setMotifsMine(mine);
    setMotifsPreloaded(preloaded);
    if (error) setMotifsError(error);
    setMotifsLoading(false);
  }

  function handleOpenMotifLibrary() {
    setMotifPickMode(false);
    setMotifLibraryOpen(true);
    refreshMotifs();
  }

  function handleOpenMotifPicker() {
    setMotifPickMode(true);
    setMotifLibraryOpen(true);
    refreshMotifs();
  }

  function handleMotifPicked(motif: MotifRecord) {
    setTileFillMotif(motif);
    setMotifLibraryOpen(false);
    setMotifPickMode(false);
  }

  // Words typed on the chart screen, placed as a motif: drawn once in the
  // chosen font and thread, then moved, sized, stacked and removed like any
  // other placed motif.
  const [addTextOpen, setAddTextOpen] = useState(false);
  const addTextPanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (addTextOpen) addTextPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [addTextOpen]);
  const [addTextValue, setAddTextValue] = useState("");
  const [addTextFont, setAddTextFont] = useState("default");
  const [addTextColor, setAddTextColor] = useState<string | null>(null);
  const [addTextShadow, setAddTextShadow] = useState<string | null>(null);
  const [addTextFit, setAddTextFit] = useState<"none" | "shrink" | "wrap">("none");
  function addTextLayer(w: number, h: number): Layer | null {
    if (!addTextValue.trim() || !addTextColor || !palette.length) return null;
    return textToLayer(
      "add-text",
      {
        text: addTextValue,
        fontCss: "",
        color: addTextColor,
        align: "center",
        fontId: addTextFont === "default" ? null : addTextFont,
        shadowColor: addTextShadow,
        fit: addTextFit === "none" ? undefined : addTextFit,
      },
      w, h, palette, LAYER_SENTINEL,
    );
  }
  function handleAddTextToChart() {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return;
    noteBeforeLayerChange();
    const folded = foldManualEdits(placedMotifs);
    const updatedBase = folded.base;
    const layer = addTextLayer(updatedBase.width, updatedBase.height);
    if (!layer) return;
    const cells = layer.cells as string[][];
    const w = cells[0]?.length ?? 0, h = cells.length;
    const newMotif: PlacedMotif = {
      instanceId: `text-${Date.now()}`,
      name: `Text: ${addTextValue.trim().slice(0, 24)}`,
      cells,
      width: w,
      height: h,
      offset: {
        x: Math.floor((updatedBase.width - w * layer.scale) / 2),
        y: Math.floor((updatedBase.height - h * layer.scale) / 2),
      },
      scale: layer.scale,
      rotation: 0,
      // Empty stitches are already see-through; keeping the "background"
      // stops pale threads (white, ecru) being dropped from the letters.
      keepBackground: true,
    };
    const nextMotifs = [...folded.motifs, newMotif];
    setPlacedMotifs(nextMotifs);
    const next = recomposeChart(updatedBase, true, nextMotifs);
    chartBaseRef.current = updatedBase;
    lastCompositeRef.current = next;
    showLayerChange(next, nextMotifs);
    setAddTextOpen(false);
    setAddTextValue("");
  }

  function handleAddMotifToChart(motif: MotifRecord) {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return;
    noteBeforeLayerChange();
    const includeBorder = true; // borders are stamped client-side in every mode (single authority)
    const folded = foldManualEdits(placedMotifs);
    const updatedBase = folded.base;
    // Place the motif as a live layer rather than baking it in -- keeps its
    // identity so it can be moved/reordered/removed later (§11.7). Centre it
    // by default using the same math insertMotifIntoChart used to.
    const offset = centeredOffset(motif, updatedBase.width, updatedBase.height, 1);
    const newMotif: PlacedMotif = {
      instanceId: `${motif.id}-${Date.now()}`,
      name: motif.name,
      cells: motif.cells,
      width: motif.width,
      height: motif.height,
      offset,
      scale: 1,
      rotation: 0,
      ...(motif.sizes ? { sizes: motif.sizes, size: motif.size ?? "large" } : {}),
    };
    const nextMotifs = [...folded.motifs, newMotif];
    setPlacedMotifs(nextMotifs);
    const next = recomposeChart(updatedBase, includeBorder, nextMotifs);
    chartBaseRef.current = updatedBase;
    lastCompositeRef.current = next;
    showLayerChange(next, nextMotifs);
    setMotifLibraryOpen(false);
  }

  // All four of these mutate the live (unflattened) placed-motif list, which
  // means the visible/saved chart pixels must be re-baked from the SAME base
  // via recomposeChart -- otherwise chartData silently drifts out of sync
  // with placedMotifs. This is exactly the pattern handleAddMotifToChart and
  // flattenPlacedMotif already use; these four were missing it, which is why
  // a move/remove/reorder/rotate looked applied (the live drag-ghost in
  // StitchChart's Motifs-mode canvas render made it LOOK committed) but
  // reverted the instant the chart left Motifs mode, was saved, or reloaded
  // -- chartData, the thing actually persisted, was never updated.
  //
  // mergeManualEdit first folds any manual paint/select/etc. edits already
  // present in chartData into the base, so those aren't lost either -- same
  // reasoning as every other recompose call site in this file.
  function recomposePlacedMotifs(nextMotifs: PlacedMotif[], after?: (m: PlacedMotif) => PlacedMotif) {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) {
      setPlacedMotifs(nextMotifs);
      return;
    }
    noteBeforeLayerChange();
    const includeBorder = true; // borders are stamped client-side in every mode (single authority)
    // Fold against the OLD list (placedMotifs) -- that's what actually
    // produced lastCompositeRef -- then carry any freshly-attributed cell
    // edits onto nextMotifs (the NEW positions/rotation/etc.) by instanceId,
    // since nextMotifs and folded.motifs each hold half of what's needed.
    const folded = foldManualEdits(placedMotifs);
    const updatedBase = folded.base;
    const editedById = new Map(folded.motifs.map((m) => [m.instanceId, m]));
    // `after` changes a motif's own stitches (a flip), on top of any edits
    // just folded into them, so neither is lost.
    const merged = nextMotifs.map((m) => {
      const e = editedById.get(m.instanceId);
      const withEdits = e ? { ...m, cells: e.cells } : m;
      return after ? after(withEdits) : withEdits;
    });
    setPlacedMotifs(merged);
    const next = recomposeChart(updatedBase, includeBorder, merged);
    chartBaseRef.current = updatedBase;
    lastCompositeRef.current = next;
    showLayerChange(next, merged);
  }

  // The lettering's own settings, in the chart's Motifs panel: the same
  // choices as the design page's Text & Lettering step, applied live.
  function renderLetteringSettings(id: string): React.ReactNode {
    const layer = (lastLayersRef.current ?? []).find((l) => l.id === id);
    const gw = chartData?.width ?? 0, gh = chartData?.height ?? 0;
    if (!layer || !gw || !gh) return null;
    const lw = layer.width * layer.scale, lh = layer.height * layer.scale;
    const pos = { x: (layer.offset.x + lw / 2) / gw, y: (layer.offset.y + lh / 2) / gh };
    const placeAt = (fx: number, fy: number) =>
      setLetterPlace((p) => ({
        ...p,
        [id]: { ...p[id as "text" | "mono"], offset: { x: Math.round(fx * gw - lw / 2), y: Math.round(fy * gh - lh / 2) } },
      }));
    const rotation = id === "text" ? textRotation : monogramRotation;
    const setRotation = id === "text" ? setTextRotation : setMonogramRotation;
    const chip = (on: boolean) =>
      `rounded border px-2.5 py-1 text-[11px] ${on ? "border-primary bg-primary/10 font-medium" : "border-border bg-background"}`;
    return (
      <div className="space-y-3 text-xs">
        {id === "text" && (
          <div className="space-y-1">
            <Label htmlFor="chart-text-input" className="text-[11px]">Wording</Label>
            <Input id="chart-text-input" value={textValue} onChange={(e) => setTextValue(e.target.value)} className="h-8 text-xs" />
          </div>
        )}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium">Position on canvas</span>
            <button type="button" className={chip(false)} onClick={() => placeAt(0.5, 0.5)}>Centre</button>
          </div>
          {([["Left ↔ Right", "x"], ["Top ↕ Bottom", "y"]] as const).map(([label, k]) => (
            <div key={k} className="flex items-center gap-3">
              <span className="w-24 shrink-0 text-[11px] text-muted-foreground">{label}</span>
              <Slider
                value={[Math.round(pos[k] * 100)]}
                min={0}
                max={100}
                step={1}
                onValueChange={([v]) => (k === "x" ? placeAt(v / 100, pos.y) : placeAt(pos.x, v / 100))}
                aria-label={`Lettering ${label}`}
              />
              <span className="w-9 shrink-0 text-right tabular-nums text-[11px]">{Math.round(pos[k] * 100)}%</span>
            </div>
          ))}
        </div>
        <div className="space-y-1">
          <span className="text-[11px] font-medium">Rotation</span>
          <div className="flex flex-wrap gap-1">
            {([0, 90, 180, 270] as const).map((q) => (
              <button key={q} type="button" className={chip(rotation === q)} onClick={() => setRotation(q)}>{q}°</button>
            ))}
          </div>
        </div>
        {id === "text" && (
          <>
            <div className="space-y-1">
              <span className="text-[11px] font-medium">Alignment</span>
              <div className="flex flex-wrap gap-1">
                {(["left", "center", "right"] as const).map((a) => (
                  <button key={a} type="button" className={chip(textAlign === a)} onClick={() => setTextAlign(a)}>
                    {a === "center" ? "Centre" : a === "left" ? "Left" : "Right"}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium">Wrap text in a box</span>
              <Checkbox checked={textWrapEnabled} onCheckedChange={(c) => setTextWrapEnabled(!!c)} aria-label="Wrap text in a box" />
            </label>
            {textWrapEnabled && (
              <div className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-[11px] text-muted-foreground">Width</span>
                <Slider
                  value={[Math.round(textBoxWidthFrac * 100)]}
                  min={10}
                  max={95}
                  step={1}
                  onValueChange={([v]) => setTextBoxWidthFrac(v / 100)}
                  aria-label="Text box width"
                />
                <span className="w-9 shrink-0 text-right tabular-nums text-[11px]">{Math.round(textBoxWidthFrac * 100)}%</span>
              </div>
            )}
            {([
              ["Word spacing", textWordSpacing, setTextWordSpacing, -6, 12],
              ["Line spacing", textLineSpacing, setTextLineSpacing, -12, 12],
            ] as const).map(([label, value, set, min, max]) => (
              <div key={label} className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-[11px] text-muted-foreground">{label}</span>
                <Slider value={[value]} min={min} max={max} step={1} onValueChange={([v]) => set(v)} aria-label={label} />
                <span className="w-9 shrink-0 text-right tabular-nums text-[11px]">{value > 0 ? `+${value}` : value}</span>
              </div>
            ))}
          </>
        )}
        <label className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium">Let lettering overlap the border</span>
          <Checkbox checked={lettersOverBorder} onCheckedChange={(c) => setLettersOverBorder(!!c)} aria-label="Let lettering overlap the border" />
        </label>
      </div>
    );
  }
  function movePlacedMotif(instanceId: string, offset: { x: number; y: number }) {
    if (instanceId === "text" || instanceId === "mono") {
      setLetterPlace((p) => ({ ...p, [instanceId]: { ...p[instanceId], offset } }));
      return;
    }
    recomposePlacedMotifs(
      placedMotifs.map((m) => (m.instanceId === instanceId ? { ...m, offset } : m)),
    );
  }
  function removePlacedMotif(instanceId: string) {
    if (instanceId === "text") { setTextValue(""); setLetterPlace((p) => ({ ...p, text: undefined })); return; }
    if (instanceId === "mono") { setInitials(["", "", ""]); setLetterPlace((p) => ({ ...p, mono: undefined })); return; }
    recomposePlacedMotifs(placedMotifs.filter((m) => m.instanceId !== instanceId));
  }
  // Z-order within the placed-motif band. Array order IS stack order (later
  // = on top), matching how buildOverlayLayers pushes them.
  function reorderPlacedMotif(instanceId: string, direction: "forward" | "backward") {
    const cur0 = (lastLayersRef.current ?? []).filter((l) => l.kind === "motif" || l.id === "text" || l.id === "mono").map(overlayKey);
    const k = cur0.indexOf(instanceId);
    if (k >= 0) {
      const t = direction === "forward" ? k + 1 : k - 1;
      if (t < 0 || t >= cur0.length) return;
      const nextOrder = cur0.slice();
      [nextOrder[k], nextOrder[t]] = [nextOrder[t], nextOrder[k]];
      setOverlayOrder(nextOrder);
      return;
    }
    const cur = placedMotifs;
    const i = cur.findIndex((m) => m.instanceId === instanceId);
    if (i < 0) return;
    const j = direction === "forward" ? i + 1 : i - 1;
    if (j < 0 || j >= cur.length) return;
    const next = cur.slice();
    [next[i], next[j]] = [next[j], next[i]];
    recomposePlacedMotifs(next);
  }
  // Quarter-turn rotation: 0 -> 90 -> 180 -> 270 -> 0. Old saves may lack
  // the field entirely; treat missing as 0.
  function rotatePlacedMotif(instanceId: string) {
    const turn = (q: Quarter): Quarter => (q === 0 ? 90 : q === 90 ? 180 : q === 180 ? 270 : 0);
    if (instanceId === "text") { setTextRotation((q) => turn(q)); return; }
    if (instanceId === "mono") { setMonogramRotation((q) => turn(q)); return; }
    recomposePlacedMotifs(
      placedMotifs.map((m) => {
        if (m.instanceId !== instanceId) return m;
        const curRot = (m.rotation ?? 0) as Quarter;
        const next: Quarter = curRot === 0 ? 90 : curRot === 90 ? 180 : curRot === 180 ? 270 : 0;
        return { ...m, rotation: next };
      }),
    );
  }
  // Flip a placed motif across the chart, in place: "h" mirrors it left to
  // right, "v" top to bottom, as it shows. Its own stitches are mirrored, so
  // moving, resizing, saving and flattening all keep the flip. A motif
  // turned a quarter shows its rows as columns, so a flip across the chart
  // is the other flip of its own stitches.
  function flipPlacedMotif(instanceId: string, axis: "h" | "v") {
    if (instanceId === "text" || instanceId === "mono") return;
    recomposePlacedMotifs(placedMotifs, (m) =>
      m.instanceId === instanceId ? everySize(m, (c) => flipMotifCells(c, (m.rotation ?? 0) as Quarter, axis), LAYER_SENTINEL) : m,
    );
  }
  // Small, Medium or Large for a library motif that comes in those sizes.
  function setPlacedMotifSize(instanceId: string, size: MotifSizeName) {
    recomposePlacedMotifs(placedMotifs, (m) => (m.instanceId === instanceId ? atSize(m, size, LAYER_SENTINEL) : m));
  }
  // Integer scale multiplier per placed motif -- same recompose-on-change
  // pattern as move/rotate. Clamped to a sane range; 1 is "as charted", higher
  // values are a simple integer upscale (each source cell becomes an NxN
  // block), matching how scale already works when flattening.
  // Size steps: 1..10 = that many stitches per motif stitch; 0, -1, -2 =
  // a half, a third and a quarter of the motif's own size.
  // A motif grows or shrinks about its own centre, so it stays where it was.
  function resizedAboutCentre(m: PlacedMotif, s: number): PlacedMotif {
    const scale = s >= 1 ? s : 1, shrink = s >= 1 ? 1 : 2 - s;
    const turned = (m.rotation ?? 0) === 90 || (m.rotation ?? 0) === 270;
    const nw = turned ? m.height : m.width, nh = turned ? m.width : m.height;
    const size = (n: number, sc: number, sh: number) => Math.ceil(n / sh) * sc;
    const ow = size(nw, m.scale, m.shrink ?? 1), oh = size(nh, m.scale, m.shrink ?? 1);
    const w = size(nw, scale, shrink), h = size(nh, scale, shrink);
    return {
      ...m, scale, shrink,
      offset: { x: Math.round(m.offset.x + (ow - w) / 2), y: Math.round(m.offset.y + (oh - h) / 2) },
    };
  }

  function resizePlacedMotif(instanceId: string, step: number) {
    const s = Math.max(-2, Math.min(10, Math.round(step)));
    if (instanceId === "text" || instanceId === "mono") {
      // Keep it centred on the same spot while it grows or shrinks.
      const l = lastLayersRef.current?.find((x) => x.id === instanceId);
      setLetterPlace((p) => {
        const cur = p[instanceId] ?? {};
        let offset = cur.offset;
        if (l && offset) {
          const base = (lastLayersRef.current ?? []).find((x) => x.id === instanceId)!;
          const cx = offset.x + (base.width * base.scale) / 2, cy = offset.y + (base.height * base.scale) / 2;
          const nat = lastLetterNativeRef.current[instanceId];
          if (nat) {
            const w = s >= 1 ? nat.w * s : Math.ceil(nat.w / (2 - s));
            const h = s >= 1 ? nat.h * s : Math.ceil(nat.h / (2 - s));
            offset = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2) };
          }
        }
        return { ...p, [instanceId]: { ...cur, sizeStep: s, offset } };
      });
      return;
    }
    recomposePlacedMotifs(
      placedMotifs.map((m) =>
        m.instanceId === instanceId ? resizedAboutCentre(m, s) : m,
      ),
    );
  }

  function toggleMotifBackground(instanceId: string) {
    recomposePlacedMotifs(
      placedMotifs.map((m) => (m.instanceId === instanceId ? { ...m, keepBackground: !m.keepBackground } : m)),
    );
  }

  // Flatten: bake this motif permanently into the base and drop its identity.
  // Deliberately explicit (Delaney's choice) rather than auto-flattening on
  // paint -- until flattened, a live motif always re-composites ON TOP of the
  // base, so painting "over" it would otherwise appear to do nothing.
  function flattenPlacedMotif(instanceId: string) {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return;
    if (instanceId === "text" || instanceId === "mono") {
      const l = lastLayersRef.current?.find((x) => x.id === instanceId);
      if (!l) return;
      const folded = foldManualEdits(placedMotifs);
      const bakedBase = applyLayersToChart(folded.base, [l], palette, LAYER_SENTINEL);
      bakedLetteringRef.current[instanceId] = true;
      chartBaseRef.current = bakedBase;
      if (instanceId === "text") setTextValue(""); else setInitials(["", "", ""]);
      setLetterPlace((p) => ({ ...p, [instanceId]: undefined }));
      return;
    }
    flattenPlacedMotifs([instanceId]);
  }
  // Flatten several placed motifs at once (Select or Lasso moving their
  // stitches), bottom to top as they are stacked, in one fold and one
  // recompose so none is drawn back from a stale list.
  function flattenPlacedMotifs(ids: string[]) {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return;
    const want = new Set(ids.filter((id) => id !== "text" && id !== "mono"));
    if (!placedMotifs.some((m) => want.has(m.instanceId))) return;
    noteBeforeLayerChange();
    const includeBorder = true; // borders are stamped client-side in every mode (single authority)
    const folded = foldManualEdits(placedMotifs);
    const updatedBase = folded.base;
    // Use the post-fold versions of the motifs, so any edit attributed to
    // them a moment ago is included in what gets baked in, not lost.
    const rank = new Map(overlayOrder.map((k, i) => [k, i]));
    const targets = folded.motifs
      .filter((m) => want.has(m.instanceId))
      .sort((a, b) => (rank.get(a.instanceId) ?? 1e6) - (rank.get(b.instanceId) ?? 1e6));
    const layers = targets.map((t) => makeLayer({
      id: `placed-${t.instanceId}`,
      kind: "motif",
      cells: rotateCells(placedMotifCells(t), t.rotation ?? 0),
      offset: t.offset,
      scale: t.scale,
    }));
    const bakedBase = applyLayersToChart(updatedBase, layers, palette, LAYER_SENTINEL);
    const remaining = folded.motifs.filter((m) => !want.has(m.instanceId));
    setPlacedMotifs(remaining);
    // Recompose explicitly with the remaining motif list so the flattened one
    // isn't drawn twice from a stale closure this render.
    const next = recomposeChart(bakedBase, includeBorder, remaining);
    chartBaseRef.current = bakedBase;
    lastCompositeRef.current = next;
    showLayerChange(next, remaining);
  }


  function handleTileFillCanvas(motif: MotifRecord) {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return;
    if (!window.confirm(`Tile-fill the entire canvas with "${motif.name}"? This replaces everything currently on the chart.`)) return;
    handleTileFillApply("all", 1, "grid", undefined, motif);
    setMotifLibraryOpen(false);
  }

  // The last tile fill, kept so a different scale can replace it, or it can
  // be undone, as long as nothing else has changed on the chart since.
  const lastTileFillRef = useRef<{ before: typeof chartBaseRef.current; after: typeof chartBaseRef.current; region: number[] | "all"; motif: MotifRecord; scale: number; layout: TileLayout; shown: typeof chartData } | null>(null);
  // Set to the chart shown before a tile fill, so the chart's Undo can go back to it.
  const undoableChartRef = useRef<typeof chartData | "replace" | null>(null);
  // The layers behind a chart that a layer change (tile fill, Make background)
  // produced or replaced. The chart's Undo and Redo hand back only the chart,
  // so the layers under it -- the base and the placed motifs -- are put back
  // from here too; otherwise the next redraw brings the undone change back.
  // Everything that decides where lettering, the monogram, the border and the
  // motif stacking order sit, so Undo can put a layer change back exactly.
  function layerSettingsNow() {
    return {
      letterPlace, textValue, textColor, textShadowColor, textRotation, textLetterSpacing, textWordSpacing, textLineSpacing, textFit, textPos,
      textAlign, textWrapEnabled, textBoxWidthFrac, lettersOverBorder, initials, initialColors, monogramCount,
      monogramShadowColor, monogramRotation, monogramPos, borderStyle, borderColors, borderFill, overlayOrder,
    };
  }
  type LayerSettings = ReturnType<typeof layerSettingsNow>;
  type LayerState = { base: NonNullable<typeof chartBaseRef.current>; composite: typeof lastCompositeRef.current; layers: Layer[] | null; motifs: PlacedMotif[]; settings?: LayerSettings };
  // The settings and motifs as they were at the last render, read by a layer
  // change to record what Undo should go back to.
  const prevRenderSettingsRef = useRef<LayerSettings | null>(null);
  const prevRenderMotifsRef = useRef<PlacedMotif[] | null>(null);
  const lastLayerUndoAtRef = useRef(0);
  const recoverBaseRef = useRef(false);
  // A reopened saved design brings its chart back. The design-step settings
  // the chart was built from are noted, so Generate Chart becomes "Rebuild
  // chart from design" and only lights up once one of them changes.
  const [savedChartKey, setSavedChartKey] = useState<string | null>(null);
  const noteSavedChartRef = useRef(false);
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  const layerStatesRef = useRef(new WeakMap<object, LayerState>());
  // Set when a layer change has already drawn the chart for new placed motifs,
  // so the live redraw below skips that one run. Redrawing again would hand
  // the editor a chart it did not make, which clears its Undo history.
  const motifsAlreadyDrawnRef = useRef(false);
  function rememberLayers(chart: typeof chartData, motifs: PlacedMotif[], settings: LayerSettings = layerSettingsNow()) {
    if (!chart || !chartBaseRef.current) return;
    layerStatesRef.current.set(chart, {
      base: chartBaseRef.current,
      composite: lastCompositeRef.current,
      layers: lastLayersRef.current,
      motifs,
      settings,
    });
  }
  /** Before a layer change (moving, resizing, adding or removing a motif,
   *  moving lettering): note what the chart on screen was made from. */
  function noteBeforeLayerChange() {
    const shown = chartDataRef.current, base = chartBaseRef.current;
    if (!shown || !base || layerStatesRef.current.has(shown)) return;
    layerStatesRef.current.set(shown, {
      base,
      composite: lastCompositeRef.current,
      layers: lastLayersRef.current,
      motifs: prevRenderMotifsRef.current ?? placedMotifs,
      settings: prevRenderSettingsRef.current ?? layerSettingsNow(),
    });
  }
  /** Show the chart a layer change made, as one Undo step. Quick runs of
   *  changes (dragging a slider) count as a single step. */
  function showLayerChange(next: ChartData, motifs: PlacedMotif[], settings: LayerSettings = layerSettingsNow()) {
    const prev = chartDataRef.current;
    if (prev && prev !== next && layerStatesRef.current.has(prev)) {
      const now = Date.now();
      undoableChartRef.current = now - lastLayerUndoAtRef.current < 600 ? "replace" : prev;
      lastLayerUndoAtRef.current = now;
    }
    rememberLayers(next, motifs, settings);
    setChartData(next);
  }
  /** Undo/Redo landed on this chart: put its layers back if a layer change made it. */
  function restoreLayers(chart: typeof chartData) {
    const state = chart ? layerStatesRef.current.get(chart) : undefined;
    if (!state) return;
    chartBaseRef.current = state.base;
    lastCompositeRef.current = state.composite;
    lastLayersRef.current = state.layers;
    let changed = false;
    if (state.motifs !== placedMotifs) {
      changed = true;
      setPlacedMotifs(state.motifs);
    }
    const st = state.settings;
    if (st) {
      const now = layerSettingsNow();
      if ((Object.keys(st) as (keyof LayerSettings)[]).some((k) => st[k] !== now[k])) {
        changed = true;
        setLetterPlace(st.letterPlace); setTextValue(st.textValue); setTextColor(st.textColor);
        setTextShadowColor(st.textShadowColor); setTextRotation(st.textRotation); setTextLetterSpacing(st.textLetterSpacing); setTextWordSpacing(st.textWordSpacing); setTextLineSpacing(st.textLineSpacing);
        setTextFit(st.textFit); setTextPos(st.textPos); setTextAlign(st.textAlign); setTextWrapEnabled(st.textWrapEnabled);
        setTextBoxWidthFrac(st.textBoxWidthFrac); setLettersOverBorder(st.lettersOverBorder); setInitials(st.initials);
        setInitialColors(st.initialColors); setMonogramCount(st.monogramCount); setMonogramShadowColor(st.monogramShadowColor);
        setMonogramRotation(st.monogramRotation); setMonogramPos(st.monogramPos); changeBorder(st.borderStyle, st.borderFill);
        setBorderColors(st.borderColors); setOverlayOrder(st.overlayOrder);
      }
    }
    // The chart being restored already shows these layers: skip one redraw.
    if (changed) motifsAlreadyDrawnRef.current = true;
  }

  /** A fill or recolour that reaches under motifs or lettering (the inside
   *  of an O, the ground under a motif) is folded in straight away, so the
   *  whole area changes at once. Undo still returns to the chart before it. */
  function carryFillNow(edited: ChartData): boolean {
    const base = chartBaseRef.current, lc = lastCompositeRef.current, layers = lastLayersRef.current, shown = chartDataRef.current;
    if (!base || !lc || !layers || !shown) return false;
    if (edited.width !== base.width || edited.height !== base.height || lc.width !== base.width) return false;
    const w = base.width;
    const hid = hiddenMask(layers, w, base.height, LAYER_SENTINEL);
    const ob = chartToCodeGrid(base), before = chartToCodeGrid(lc), after = chartToCodeGrid(edited);
    const nb = ob.map((r, y) => r.map((v, x) => (hid[y * w + x] || before[y][x] === after[y][x] ? v : after[y][x])));
    if (fillUnderLayers(ob, nb, before, after, hid) === nb) return false;
    layerStatesRef.current.set(shown, { base, composite: lc, layers, motifs: placedMotifs });
    chartDataRef.current = edited;
    const folded = foldManualEdits(placedMotifs);
    chartBaseRef.current = folded.base;
    const next = recomposeChart(folded.base, true, folded.motifs);
    lastCompositeRef.current = next;
    rememberLayers(next, folded.motifs);
    // The editor already added the chart before the fill to its Undo list.
    undoableChartRef.current = "replace";
    // Lettering or border colours the fold changed are drawn by the redraw
    // that follows, so it must not be skipped.
    const recoloured = foldRecolouredRef.current;
    foldRecolouredRef.current = false;
    if (folded.motifs !== placedMotifs) {
      if (!recoloured) motifsAlreadyDrawnRef.current = true;
      setPlacedMotifs(folded.motifs);
    }
    setChartData(next);
    return true;
  }

  function handleTileFillApply(region: number[] | "all", scale: number, layout: TileLayout, from?: NonNullable<typeof chartBaseRef.current>, motifArg?: MotifRecord) {
    const motif = motifArg ?? tileFillMotif;
    if (!motif) return;
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return;
    if (region !== "all" && region.length === 0) return;
    const includeBorder = true; // borders are stamped client-side in every mode (single authority)
    let updatedBase = from;
    if (!from) rememberLayers(chartDataRef.current, placedMotifs);
    let motifsNow = placedMotifs;
    if (!updatedBase) {
      const folded = foldManualEdits(placedMotifs);
      updatedBase = folded.base;
      motifsNow = folded.motifs;
      if (folded.motifs !== placedMotifs) setPlacedMotifs(folded.motifs);
    }
    const layerId = `tile-region-${motif.id}-${Date.now()}`;
    // "all" is the whole canvas shape, never the cells outside it.
    const cellsIn = region === "all" ? stitchableCells(chartToCodeGrid(updatedBase), NOT_STITCHABLE) : new Set(region);
    const layer = layout === "grid"
      ? buildTileFillLayer(layerId, motif, updatedBase.width, updatedBase.height, cellsIn, LAYER_SENTINEL, undefined, scale)
      : buildPatternFillLayer(layerId, motif, updatedBase.width, updatedBase.height, cellsIn, LAYER_SENTINEL, layout, scale,
          layout === "trellis" ? tileFillVineThreads(motif) : undefined);
    const bakedBase = applyLayersToChart(updatedBase, [layer], palette, LAYER_SENTINEL);
    const next = recomposeChart(bakedBase, includeBorder);
    chartBaseRef.current = bakedBase;
    lastCompositeRef.current = next;
    lastTileFillRef.current = { before: updatedBase, after: bakedBase, region, motif, scale, layout, shown: next };
    // A new fill joins Undo; a rescale replaces the fill in place.
    undoableChartRef.current = from ? "replace" : chartDataRef.current;
    rememberLayers(next, motifsNow);
    setChartData(next);
  }

  /** True when the last tile fill is still the latest change on the chart. */
  function lastTileFillCurrent() {
    const last = lastTileFillRef.current;
    return !!last && chartBaseRef.current === last.after && chartDataRef.current === last.shown;
  }

  /** "Make background" on a colour (Delaney, 10 Dec 2026: grass in a placed
   *  motif stayed on a Bargello background). The colour leaves every placed
   *  motif, so the background shows through, and its stitches on the chart
   *  itself take the background fill (in step with the pattern) when there
   *  is one. Returns false to let the chart handle a plain recolour. */
  function handleMakeBackground(code: string, bgFill: FillSpec | null): boolean {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return false;
    const inMotif = placedMotifs.some((m) => m.cells.some((r) => r.includes(code)));
    const before = { chart: chartDataRef.current, motifs: placedMotifs, base: chartBaseRef.current, composite: lastCompositeRef.current, layers: lastLayersRef.current };
    const folded = foldManualEdits(placedMotifs);
    let base = folded.base;
    // The fill used this session, or the Bargello the chart already has.
    const fill = bgFill ?? backgroundFillFromChart(base);
    if (!inMotif && !fill) return false;
    if (fill) {
      // Every stitch showing this colour now, on the chart or in a motif: the
      // ones in a motif uncover the chart beneath, which takes the fill too.
      const shown = chartToCodeGrid(chartDataRef.current);
      const mask = new Set<number>();
      shown.forEach((row, y) => row.forEach((c, x) => { if (c === code) mask.add(y * base.width + x); }));
      if (mask.size) base = applyBackgroundFill(base, mask, fill);
    }
    const motifs = folded.motifs.map((m) =>
      m.cells.some((r) => r.includes(code))
        ? { ...m, cells: m.cells.map((r) => r.map((c) => (c === code ? LAYER_SENTINEL : c))) }
        : m,
    );
    // Undo returns to the chart, motifs and base exactly as they were.
    layerStatesRef.current.set(before.chart, { base: before.base, composite: before.composite, layers: before.layers, motifs: before.motifs });
    undoableChartRef.current = chartDataRef.current;
    chartBaseRef.current = base;
    lastCompositeRef.current = chartDataRef.current; // edits are folded in already
    const next = recomposeChart(base, true, motifs);
    lastCompositeRef.current = next;
    rememberLayers(next, motifs);
    motifsAlreadyDrawnRef.current = true;
    setPlacedMotifs(motifs);
    setChartData(next);
    return true;
  }

  // ── Background tool (background-apply.ts) ─────────────────────────────────
  function readBackground(shown: ChartData): { cells: Set<number>; fill: FillSpec } | null {
    const base = chartBaseRef.current;
    return base ? currentBackground(base, shown, lastLayersRef.current ?? [], LAYER_SENTINEL) : null;
  }
  /** Stitches the Background tool leaves alone: the border and lettering. */
  function backgroundBlocked(shown: ChartData): Uint8Array | null {
    const layers = lastLayersRef.current;
    return layers?.length ? blockedStitches(layers, shown.width, shown.height, LAYER_SENTINEL) : null;
  }
  /** Puts the fill on the stitches underneath the design, and opens a motif
   *  where one of its own gaps was chosen. One step in Undo. */
  function handleApplyBackground(cells: ReadonlySet<number>, fill: FillSpec): boolean {
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return false;
    const before = { chart: chartDataRef.current, motifs: placedMotifs, base: chartBaseRef.current, composite: lastCompositeRef.current, layers: lastLayersRef.current };
    const folded = foldManualEdits(placedMotifs);
    const layers = buildOverlayLayers(folded.base.width, folded.base.height, true, folded.motifs);
    const { base, open } = fillBackground(folded.base, layers, LAYER_SENTINEL, cells, fill);
    const motifs = folded.motifs.map((m) => {
      const holes = open.get(`placed-${m.instanceId}`);
      return holes ? { ...m, cells: openMotif(m.cells, holes, m.rotation ?? 0, m.shrink ?? 1, LAYER_SENTINEL) } : m;
    });
    layerStatesRef.current.set(before.chart, { base: before.base, composite: before.composite, layers: before.layers, motifs: before.motifs });
    undoableChartRef.current = before.chart;
    chartBaseRef.current = base;
    const next = recomposeChart(base, true, motifs);
    lastCompositeRef.current = next;
    rememberLayers(next, motifs);
    // Lettering or border colours the fold changed still need their redraw.
    const recoloured = foldRecolouredRef.current;
    foldRecolouredRef.current = false;
    if (motifs.some((m, i) => m !== placedMotifs[i])) {
      if (!recoloured) motifsAlreadyDrawnRef.current = true;
      setPlacedMotifs(motifs);
    }
    setChartData(next);
    return true;
  }

  /** Vine and leaf threads for a trellis fill: the motif's own greens, else
   *  the nearest greens in the thread brand. */
  function tileFillVineThreads(motif: MotifRecord): { vine?: string; leaf?: string } {
    if (!palette.length) return {};
    const hexByCode = new Map(palette.map((t) => [t.code, t.hex]));
    const codes = [...new Set(motif.cells.flat().filter((c) => c !== LAYER_SENTINEL))];
    const threads = trellisThreads(codes, (c) => hexByCode.get(c));
    const nearest = (hex: string) => {
      const lab = hexToLab(hex);
      return palette.reduce((best, t) => (ciede2000(lab, hexToLab(t.hex)) < ciede2000(lab, hexToLab(best.hex)) ? t : best)).code;
    };
    return { vine: threads.vine ?? nearest("#3E6B3A"), leaf: threads.leaf ?? nearest("#7FA36A") };
  }

  function handleTileFillRescale(scale: number, layout: TileLayout) {
    const last = lastTileFillRef.current;
    if (!last || !lastTileFillCurrent() || !last.before || (last.scale === scale && last.layout === layout)) return;
    handleTileFillApply(last.region, scale, layout, last.before, last.motif);
  }

  function handleTileFillUndo() {
    const last = lastTileFillRef.current;
    if (!last || !lastTileFillCurrent() || !last.before) return;
    const next = recomposeChart(last.before, true);
    chartBaseRef.current = last.before;
    lastCompositeRef.current = next;
    lastTileFillRef.current = null;
    setChartData(next);
  }

  // Save the current Select/Lasso selection to the user's personal Motif
  // Library. StitchChart owns extraction (which cells, in what shape); this
  // function owns everything StitchChart doesn't have: auth, brand context,
  // naming, and the actual Supabase write via saveMotif() (motif-library.ts).
  // Deliberately a plain window.prompt/window.alert flow, not a new dialog
  // component -- consistent with the existing window.confirm used for Tile
  // Fill's "replace the whole canvas" guard just above, and a proper naming
  // UI can replace this later without changing the underlying save path.
  async function handleSaveAsMotif(cells: (ChartPaletteEntry | null)[], w: number, h: number) {
    if (!user) {
      window.alert("Sign in to save motifs to your library.");
      return;
    }
    if (!threadBrand) {
      window.alert("Choose a thread brand first so the motif is saved in the right library.");
      return;
    }
    const name = window.prompt("Name this motif:");
    if (!name || !name.trim()) return;
    const { error } = await saveMotif(name.trim(), threadBrand, w, h, cells, LAYER_SENTINEL, user.id);
    if (error) {
      window.alert(`Couldn't save motif: ${error}`);
      return;
    }
    window.alert(`Saved "${name.trim()}" to your Motif Library.`);
  }

  // Live reposition: fires whenever a layer-affecting input changes AFTER a
  // chart already exists (chartBaseRef is only set once "Generate Chart" has
  // run at least once -- before that, the raster preview already handles the
  // live-updating experience, and this effect stays a no-op).
  useEffect(() => {
    if (motifsAlreadyDrawnRef.current) {
      motifsAlreadyDrawnRef.current = false;
      return;
    }
    if (!chartBaseRef.current || !lastCompositeRef.current || !chartDataRef.current) return;
    const includeBorder = true; // borders are stamped client-side in every mode (single authority)
    if (recoverBaseRef.current) {
      recoverBaseRef.current = false;
      const b = chartBaseRef.current;
      recomposeChart(b, includeBorder); // works out where the layers sit
      const hid = hiddenMask(lastLayersRef.current ?? [], b.width, b.height, LAYER_SENTINEL);
      const uncovered = uncoverBase(chartToCodeGrid(b), hid);
      const byCode = new Map(b.palette.map((p) => [p.id, p] as const));
      chartBaseRef.current = { ...codeGridToChart(uncovered, (c) => byCode.get(c)!), stitchLayer: b.stitchLayer, backgroundFill: b.backgroundFill, backgroundArea: b.backgroundArea, lines: b.lines, symbolChoices: b.symbolChoices };
      lastCompositeRef.current = recomposeChart(chartBaseRef.current, includeBorder);
      // The rebuilt chart is the reopened design: nothing to fold in.
      chartDataRef.current = lastCompositeRef.current;
    }
    noteBeforeLayerChange();
    const folded = foldManualEdits(placedMotifs);
    const updatedBase = folded.base;
    if (folded.motifs !== placedMotifs) setPlacedMotifs(folded.motifs);
    const next = recomposeChart(updatedBase, includeBorder);
    chartBaseRef.current = updatedBase;
    lastCompositeRef.current = next;
    showLayerChange(next, folded.motifs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    textValue, textColor, textShadowColor, textRotation, textLetterSpacing, textWordSpacing, textLineSpacing, textFit, textPos, textAlign, textWrapEnabled, textBoxWidthFrac, lettersOverBorder,
    initials, initialColors, monogramCount, monogramShadowColor, monogramRotation, monogramPos,
    borderStyle, borderColors[borderStyle], borderFillKey, placedMotifs, letterPlace, overlayOrder,
  ]);
  // Runs after every render, after the redraw above: what the settings were,
  // for the next layer change to record.
  useEffect(() => {
    prevRenderSettingsRef.current = layerSettingsNow();
    prevRenderMotifsRef.current = placedMotifs;
  });

  // Apply the non-rectangular canvas mask to a finished chart: writes
  // NOT_STITCHABLE into every cell outside the finished shape. No-op for
  // "rectangle" (shapeMask returns an all-true mask, so applyShapeMask writes
  // nothing) -- existing rectangle-canvas behaviour is completely unaffected.
  function applyCanvasShapeMask(
    chartToMask: ChartData,
    shape: CanvasShape,
    widthInches: number,
    heightInches: number,
  ): ChartData {
    if (shape === "rectangle") return chartToMask;
    const mask = shapeMask(shape, chartToMask.width, chartToMask.height, widthInches, heightInches);
    const grid = chartToCodeGrid(chartToMask);
    applyShapeMask(grid, mask);
    const entryByCode = new Map(chartToMask.palette.map((p) => [p.id, p]));
    if (!entryByCode.has(NOT_STITCHABLE)) {
      entryByCode.set(NOT_STITCHABLE, {
        id: NOT_STITCHABLE,
        name: "Not Stitchable",
        family: "Not Stitchable",
        hex: "#FFFFFF",
      });
    }
    return codeGridToChart(grid, (code) => entryByCode.get(code));
  }

  // Is the canvas large enough for the picture? Asked once per click, before a
  // chart is made (detail-fit.ts). It is advice and never blocks: "Chart it
  // anyway" sets detailAck.
  const [detailWarning, setDetailWarning] = useState<FitWarning | null>(null);
  const [detailAck, setDetailAck] = useState(false);
  // The size typed in, scaled to the canvas advised (a round or stocking canvas
  // is larger than the size typed, by its margin).
  const adviceSize = (a: CanvasAdvice) => {
    const scaled = (typed: string) => Math.round(((parseFloat(typed) || 0) * a.widthIn * 2) / (canvasDims.width || 1)) / 2;
    return { width: scaled(finishedWidth), height: scaled(finishedHeight) };
  };
  const adviceLabel = (a: CanvasAdvice) => { const s = adviceSize(a); return isSingleDimension(canvasShape) ? len(s.width) : `${len(s.width)} × ${len(s.height)}`; };
  const takeCanvasAdvice = (a: CanvasAdvice) => {
    if (a.mesh !== meshCount) setMeshCount(a.mesh);
    else { const s = adviceSize(a); setFinishedWidth(String(s.width)); setFinishedHeight(String(s.height)); }
    setDetailWarning(null);
  };
  // A new image or canvas size deserves a fresh check.
  useEffect(() => { setDetailAck(false); }, [generatedImageUrl, meshCount, canvasDims.width, canvasDims.height]);

  const handleGenerateChart = async (acknowledged = false) => {
    setSavedChartKey(null);
    if (!threadBrand) return;
    const w = Math.round(canvasDims.width * meshCount);
    const h = Math.round(canvasDims.height * meshCount);
    if (!acknowledged && !detailAck && generatedImageUrl && imageMode !== "none" && canvasShape !== "brick" && w > 0 && h > 0) {
      try {
        // Checked as it will be charted: cropped, or filling the canvas.
        const picture = await buildComposite(1024, true), ctx = picture.getContext("2d");
        const warning = ctx && checkCanvasFit(
          { data: ctx.getImageData(0, 0, picture.width, picture.height).data, w: picture.width, h: picture.height },
          { mesh: meshCount, widthIn: canvasDims.width, heightIn: canvasDims.height },
          MESH_COUNTS,
        );
        if (warning) { setDetailWarning(warning); return; }
      } catch {
        // The picture could not be read here: chart it without the check.
      }
    }
    if (!(w > 0) || !(h > 0)) {
      setChartError("Set a finished width, height, and mesh count first.");
      return;
    }

    // Brick artwork lives in brickSlots, not generatedImageUrl — don't fall
    // into the blank-canvas branch when real brick panels exist.
    const hasBrickArt = canvasShape === "brick" && Object.values(brickSlots).some((v) => !!v?.url);

    // Blank-canvas mode: build the chart entirely in the app, no edge call.
    if ((imageMode === "none" || !generatedImageUrl) && !hasBrickArt) {
      const ivory = pickIvoryThread();
      if (!ivory) {
        setChartError("Choose a thread brand first so we can pick an ivory shade.");
        return;
      }
      setIsCharting(true);
      setChartError(null);
      setChartData(null);
      let stage = "starting the blank canvas";
      try {
        const blank = buildBlankChart(w, h, ivory);
        stage = "adding lettering, border and motifs";
        // A picture charted earlier is kept as its own motif ("picture-…").
        // A blank canvas has no picture, and the design preview doesn't draw
        // that copy, so it is left off here too, as charting a new picture
        // does -- nothing turns up on the chart that the preview didn't show.
        const motifsNow = placedMotifs.filter((m) => !m.instanceId.startsWith("picture-"));
        if (motifsNow.length !== placedMotifs.length) setPlacedMotifs(motifsNow);
        const finalChart = recomposeChart(blank, true, motifsNow);
        stage = "showing the chart";
        chartBaseRef.current = blank;
        lastCompositeRef.current = finalChart;
        setChartData(finalChart);
        setProgressGrid(makeProgressGrid(finalChart.width, finalChart.height));
      } catch (err) {
        console.error(err);
        // Say where it stopped and why, as the picture path does, so the
        // cause can be seen from the message alone.
        const detail = err instanceof Error ? err.message : String(err);
        setChartError(`Sorry, we couldn't build your blank chart. Please try again. (Stopped while ${stage}: ${detail})`);
      } finally {
        setIsCharting(false);
      }
      return;
    }


    setIsCharting(true);
    setChartError(null);
    setChartData(null);
    let stage = "sending the picture to the chart engine";
    try {
      const fallbackBorderColor = "#3B4F35";
      // Build the EXACT image (cropped, tuned, at canvas aspect) the live
      // preview is showing — image only, no border/text/monogram (those are
      // stamped client-side after the chart returns). This is the single
      // source of truth: the same `imageRect` drives preview and chart.
      let chartImageUrl = generatedImageUrl;
      try {
        const composed = await buildComposite(1024, true);
        // Sent straight to the engine; nothing is stored per chart.
        chartImageUrl = composed.toDataURL("image/png");
      } catch (e) {
        console.warn("Falling back to raw image URL for chart", e);
      }
      // Brick charts have no generatedImageUrl to fall back on — bail out
      // rather than sending a null imageUrl to the edge function (it 400s).
      if (!chartImageUrl) {
        setChartError("Sorry, we couldn't build your brick composition. Please try again.");
        return;
      }
      // Uploads are classified rather than assumed — see input-type-detect.ts.
      // AI-generated images are always flat art by construction.
      // Geometric designs are always charted as flat artwork: a photo's soft
      // shading would only bring back the specks the geometric pass removes.
      // The Geometric switch is shown only for an upload, so it counts only
      // for an upload: a tick left from an earlier upload must not strip the
      // lines from a generated picture (Delaney, 28 Dec 2026: a Graphic
      // racket lost its frame and strings).
      const geometricUpload = imageMode === "upload" && geometricDesign;
      const inputType: InputType = geometricUpload
        ? "generated"
        : imageMode === "upload"
          ? (inputTypeOverride ?? detectedInputType?.inputType ?? "generated")
          : imageArtStyle && SHADED_ART_STYLES.has(imageArtStyle) ? "photo" : "generated";
      const chartPayload: Record<string, unknown> = {
        imageUrl: chartImageUrl,
        brand: threadBrand,
        mesh: meshCount,
        // TRUE canvas dims (stocking foot extent / fixed brick), plus the shape
        finishedWidthInches: canvasDims.width,
        finishedHeightInches: canvasDims.height,
        shape: canvasShape,
        // Fixed: the Shading choice is gone (see Image Tuning).
        shading: "medium",
        mode: styleId === "motif"
          ? "motif"
          : imageMode === "upload"
            ? "upload"
            : "scene",
        border: null, // border is stamped client-side after the chart returns (single authority; server stamp retired)
        inputType,
        geometric: geometricUpload,
        // The two clean chart routes: flat artwork is drawn for the grid
        // (chart/redraw.ts), and a Heritage picture, a painting or a photograph
        // is charted as a shaded picture (chart/shade.ts). Geometric designs
        // and doorstops keep the engine's main route.
        upload: imageMode === "upload",
        redraw: isAppPicture || isScenePicture || (imageMode === "upload" && !geometricUpload && canvasShape !== "brick"),
      };
      // A Heritage picture keeps all its shades and has its lone stitches
      // tidied (chart/lone-stitches.ts).
      // A scene is charted the same way: its painted shading is kept.
      if (inputType === "photo" && imageMode !== "upload" && (imageArtStyle === "heritage" || imageArtStyle === "scene")) chartPayload.artStyle = "heritage";
      if (maxColoursTouched) chartPayload.maxColours = Math.min(MAX_COLOURS, Math.max(2, Number(maxColours) || 2));
      // Pattern: chart the motif alone, small and square, then repeat it
      // across the whole canvas in the chosen layout (repeat-pattern.ts).
      const isPattern = imageArtStyle === "pattern" && imageMode !== "upload" && canvasShape !== "brick" && !!generatedImageUrl;
      if (isPattern) {
        // The motif's longer side gets as many stitches as its thinnest part
        // needs, within what the canvas holds (repeat-pattern.ts).
        const crop = await cropToSubject(generatedImageUrl!);
        const side = motifSize(patternLayout, w, h, crop.longPx, crop.shortPx, crop.thinPx) / meshCount;
        Object.assign(chartPayload, {
          imageUrl: crop.url,
          finishedWidthInches: crop.aspect >= 1 ? side : side * crop.aspect,
          finishedHeightInches: crop.aspect >= 1 ? side / crop.aspect : side,
          shape: "rectangle",
          mode: "motif",
          geometric: false,
          inputType: "generated",
        });
      }
      let charted = await callChartEngine(chartPayload);
      if (isPattern) {
        stage = "repeating the motif across the canvas";
        const motifGrid = chartToCodeGrid(charted);
        // The picture is cropped close, so the backdrop can be too thin for
        // liftPicture; then the commonest edge colour is the backdrop.
        const lifted = liftPicture(motifGrid, LAYER_SENTINEL, new Set([NOT_STITCHABLE])) ?? (() => {
          const edge = new Map<string, number>();
          const hh = motifGrid.length, ww = motifGrid[0]?.length ?? 0;
          for (let x = 0; x < ww; x++) for (const y of [0, hh - 1]) edge.set(motifGrid[y][x], (edge.get(motifGrid[y][x]) ?? 0) + 1);
          for (let y = 0; y < hh; y++) for (const x of [0, ww - 1]) edge.set(motifGrid[y][x], (edge.get(motifGrid[y][x]) ?? 0) + 1);
          const bgc = [...edge.entries()].sort((p, q) => q[1] - p[1])[0]?.[0];
          if (!bgc) return null;
          return {
            cells: motifGrid.map((r) => r.map((c) => (c === bgc ? LAYER_SENTINEL : c))),
            base: motifGrid.map((r) => r.map(() => bgc)),
            width: ww, height: hh, offset: { x: 0, y: 0 },
          };
        })();
        if (!lifted) throw new Error("the motif couldn't be separated from its background");
        const counts = new Map<string, number>();
        for (const row of lifted.base) for (const c of row) counts.set(c, (counts.get(c) ?? 0) + 1);
        const background = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const motifCodes = [...new Set(lifted.cells.flat().filter((c) => c !== LAYER_SENTINEL))];
        const byCode = new Map(charted.palette.map((p) => [p.id, p]));
        const threads = trellisThreads(motifCodes, (c) => byCode.get(c)?.hex);
        if (patternLayout === "trellis" && (!threads.vine || !threads.leaf)) {
          // No dark (or no pale) green in the motif: take them from the brand.
          const nearest = (hex: string) => {
            const lab = hexToLab(hex);
            let best = palette[0], bestD = Infinity;
            for (const t of palette) { const d = ciede2000(lab, hexToLab(t.hex)); if (d < bestD) { bestD = d; best = t; } }
            return best;
          };
          for (const [key, hex] of [["vine", "#3E6B3A"], ["leaf", "#7FA36A"]] as const) {
            if (threads[key]) continue;
            const t = nearest(hex);
            byCode.set(t.code, byCode.get(t.code) ?? { id: t.code, name: t.name, family: t.family, hex: t.hex });
            threads[key] = t.code;
          }
        }
        const mask = shapeMask(canvasShape, w, h, canvasDims.width, canvasDims.height);
        const grid = composePattern({
          width: w, height: h, mask, notStitchable: NOT_STITCHABLE, background,
          motif: lifted.cells, sentinel: LAYER_SENTINEL, layout: patternLayout,
          vine: threads.vine, leaf: threads.leaf,
        });
        if (!byCode.has(NOT_STITCHABLE)) {
          byCode.set(NOT_STITCHABLE, { id: NOT_STITCHABLE, name: "Not Stitchable", family: "Not Stitchable", hex: "#FFFFFF" });
        }
        charted = codeGridToChart(grid, (code) => byCode.get(code));
      }
      stage = "adding lettering, border and motifs";
      // The picture becomes its own motif so it can be moved and resized
      // without picking up the background around it (lift-picture.ts).
      let data = charted;
      let motifsNow = placedMotifs.filter((m) => !m.instanceId.startsWith("picture-"));
      if (isPattern) setPlacedMotifs(motifsNow);
      else {
        const lifted = liftPicture(chartToCodeGrid(charted), LAYER_SENTINEL, new Set([NOT_STITCHABLE]));
        if (lifted) {
          const byCode = new Map(charted.palette.map((p) => [p.id, p]));
          data = codeGridToChart(lifted.base, (code) => byCode.get(code));
          // Keep every thread in the base's key: the picture's own threads
          // are drawn back from it when the layers are put together.
          const have = new Set(data.palette.map((p) => p.id));
          data = { ...data, palette: [...data.palette, ...charted.palette.filter((p) => !have.has(p.id))] };
          const picture: PlacedMotif = {
            instanceId: `picture-${Date.now()}`,
            name: "Picture",
            cells: lifted.cells,
            width: lifted.width,
            height: lifted.height,
            offset: lifted.offset,
            scale: 1,
            rotation: 0,
            keepBackground: true,
          };
          motifsNow = [picture, ...motifsNow];
        }
        setPlacedMotifs(motifsNow);
      }
      const finalChart = recomposeChart(data, true, motifsNow);
      stage = "showing the chart";
      chartBaseRef.current = data;
      lastCompositeRef.current = finalChart;
      setChartData(finalChart);
      setProgressGrid(makeProgressGrid(finalChart.width, finalChart.height));
      // Reflect the ACTUAL colour count the chart settled on, not just what
      // was requested -- excludes the NOT_STITCHABLE mask sentinel, same as
      // the Colour Key already does. Marking it "touched" keeps the next
      // regenerate consistent with what's displayed.
      const realColourCount = finalChart.palette.filter((p) => p.id !== NOT_STITCHABLE).length;
      setMaxColours(realColourCount);
      if (!maxColoursTouched) setMaxColoursAuto(true);
      setMaxColoursTouched(true);
    } catch (err) {
      console.error(err);
      const detail = err instanceof Error ? err.message : String(err);
      setChartError(
        `Sorry, we couldn't generate your chart. Please try again in a moment. (Stopped while ${stage}: ${detail})`,
      );
    } finally {
      setIsCharting(false);
    }
  };

  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [threadChoice, setThreadChoice] = useState<ThreadChoice | null>(null);
  // A seller's shop details for their chart PDFs, kept on this device.
  // Chart PDF style choices, kept on this device.
  const [pdfStyle, setPdfStyle] = useState<{ large: boolean; boldGrid: boolean; blackAndWhite: boolean; outlinesOnly: boolean; paintingPicture: boolean }>(() => {
    const d = { large: false, boldGrid: false, blackAndWhite: false, outlinesOnly: false, paintingPicture: false };
    try { return { ...d, ...JSON.parse(localStorage.getItem("lanaria.pdfStyle") ?? "{}") }; } catch { return d; }
  });
  useEffect(() => {
    try { localStorage.setItem("lanaria.pdfStyle", JSON.stringify(pdfStyle)); } catch { /* storage unavailable */ }
  }, [pdfStyle]);
  const [pdfShopName, setPdfShopName] = useState(() => {
    try { return localStorage.getItem("lanaria.pdfShopName") ?? ""; } catch { return ""; }
  });
  const [pdfShopContact, setPdfShopContact] = useState(() => {
    try { return localStorage.getItem("lanaria.pdfShopContact") ?? ""; } catch { return ""; }
  });
  useEffect(() => {
    try {
      localStorage.setItem("lanaria.pdfShopName", pdfShopName);
      localStorage.setItem("lanaria.pdfShopContact", pdfShopContact);
    } catch { /* storage unavailable */ }
  }, [pdfShopName, pdfShopContact]);

  // Printing straight onto canvas: calibration per mesh, kept on this device.
  const [printCal, setPrintCal] = useState<PrintCalibration | null>(null);
  const [printSkipBackground, setPrintSkipBackground] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`lanaria.printCal.${meshCount}`);
      setPrintCal(saved ? { ...defaultCalibration(meshCount), ...JSON.parse(saved), mesh: meshCount } : defaultCalibration(meshCount));
    } catch {
      setPrintCal(defaultCalibration(meshCount));
    }
  }, [meshCount]);
  function updatePrintCal(patch: Partial<PrintCalibration>) {
    setPrintCal((c) => {
      const next = { ...(c ?? defaultCalibration(meshCount)), ...patch };
      try { localStorage.setItem(`lanaria.printCal.${meshCount}`, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }
  function downloadBytes(bytes: Uint8Array, name: string) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  async function handleAlignmentTest() {
    if (!printCal) return;
    downloadBytes(await buildAlignmentTest(printCal), `Alignment test ${meshCount} mesh.pdf`);
  }
  async function handlePrintFile() {
    if (!chartData || !printCal) return;
    const title = currentDesignName || "Needlepoint design";
    downloadBytes(
      await buildPrintFile(chartData, printCal, { title, skipBackground: printSkipBackground }),
      `${title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "design"} print file.pdf`,
    );
  }

  // The design as a picture at the canvas's shape, for freehand painters to
  // print at actual size (chart-pdf.ts), showing the design as it is now:
  // the picture it was charted from, with every stitch changed since drawn
  // in its thread colour (painting-picture.ts). A pattern's picture is one
  // motif rather than the repeat, and a blank canvas has none, so those are
  // drawn entirely from the chart.
  const isPatternDesign = imageArtStyle === "pattern" && imageMode !== "upload";
  const hasDesignPicture = (!!generatedImageUrl && imageMode !== "none" && !isPatternDesign) ||
    (canvasShape === "brick" && Object.values(brickSlots).some((v) => !!v?.url));
  const hasPaintingPicture = !!chartData;
  async function paintingPictureForPdf() {
    if (!chartData) return undefined;
    // About 150 pixels an inch, enough to paint by, kept to a sensible size.
    const longest = Math.min(3000, Math.max(600, Math.round(Math.max(canvasDims.width, canvasDims.height) * 150)));
    let canvas: HTMLCanvasElement;
    if (hasDesignPicture) canvas = await buildComposite(longest, false);
    else {
      const a = chartData.width / chartData.height;
      canvas = document.createElement("canvas");
      canvas.width = a >= 1 ? longest : Math.round(longest * a);
      canvas.height = a >= 1 ? Math.round(longest / a) : longest;
      const c = canvas.getContext("2d")!;
      c.fillStyle = "#FFFFFF";
      c.fillRect(0, 0, canvas.width, canvas.height);
    }
    const ctx = canvas.getContext("2d")!;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const total = chartData.width * chartData.height;
    const base = hasDesignPicture ? chartBaseRef.current : null;
    const colourOf = changedColours(
      { width: chartData.width, height: chartData.height, palette: chartData.palette, cells: expandRLE(chartData.pixelsRLE, total) },
      base ? { width: base.width, height: base.height, palette: base.palette, cells: expandRLE(base.pixelsRLE, base.width * base.height) } : null,
      // Never drawn: outside a shaped canvas, or a background not yet chosen.
      (c) => chartData.palette[c]?.id === NOT_STITCHABLE || (!hasDesignPicture && isBackgroundUnchosen(chartData.palette[c])),
    );
    drawStitches(img.data, canvas.width, canvas.height, chartData.width, chartData.height, colourOf);
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    if (!blob) return undefined;
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  }

  async function handleDownloadPdf() {
    if (!chartData) return;
    setIsBuildingPdf(true);
    setPdfError(null);
    try {
      const title = currentDesignName || "Needlepoint chart";
      const paintingPicture = pdfStyle.paintingPicture && hasPaintingPicture ? await paintingPictureForPdf() : undefined;
      const bytes = await buildChartPdf(chartData, {
        title,
        meshCount,
        brandLabel: [brandLabel(threadBrand), threadChoice && threadChoice.label !== "Skein" ? threadChoice.label : undefined]
          .filter(Boolean)
          .join(" "),
        thread: threadChoice ?? undefined,
        shop: { name: pdfShopName, contact: pdfShopContact },
        chartStyle: { large: pdfStyle.large, boldGrid: pdfStyle.boldGrid, blackAndWhite: pdfStyle.blackAndWhite },
        outlinesOnlyPages: pdfStyle.outlinesOnly,
        paintingPicture,
      });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "chart"}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      console.error("chart PDF failed", err);
      setPdfError("The PDF could not be created. Please try again.");
    } finally {
      setIsBuildingPdf(false);
    }
  }

  // What the chart's stitches are built from (lettering, the monogram, the
  // border and motifs are drawn live on top, so they need no rebuild).
  const chartInputsKey = JSON.stringify([
    threadBrand, canvasShape, meshCount, finishedWidth, finishedHeight, imageMode,
    (generatedImageUrl ?? "").split("?")[0], imageRect, isPortrait, imageArtStyle, patternLayout, brickPatternMode,
    Object.fromEntries(Object.entries(brickSlots).map(([k, v]) => [k, (v?.url ?? "").split("?")[0]])),
    maxColours, shading, brightness, saturation, contrast,
    // Only once a scene has been placed, so charts saved before stay current.
    ...(scenePlace && sceneRect ? [scenePlace] : []),
    // The picture is fitted inside a filled border, so its width counts.
    ...(borderStyle === "filled" ? [`border ${borderFill.widthIn}`] : []),
  ]);
  const fromSavedDesign = !!chartData && savedChartKey !== null;
  const savedDesignUnchanged = fromSavedDesign && savedChartKey === chartInputsKey;
  useEffect(() => {
    if (!noteSavedChartRef.current) return;
    noteSavedChartRef.current = false;
    setSavedChartKey(chartInputsKey);
  });
  const widthNum = parseFloat(finishedWidth) || 0;
  const heightNum = parseFloat(finishedHeight) || 0;
  const stitchGridWidth = Math.round(canvasDims.width * meshCount);
  const stitchGridHeight = Math.round(canvasDims.height * meshCount);
  const totalStitches = stitchGridWidth * stitchGridHeight;

  const needsBrandNotice = (
    <div className="rounded-md border border-dashed border-border bg-secondary/40 px-5 py-8 text-center text-sm italic text-muted-foreground">
      Choose a thread brand in Step 01 to unlock the palette for this section.
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <OrnamentFrame>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-2 py-1 sm:px-8 sm:py-2">
          <div className="min-w-0">
            <h1 className="flex items-end gap-3" style={{ color: IVORY, fontFamily: "'IM Fell DW Pica SC', serif" }}>
              <LanariaWordmark color={IVORY} className="h-auto w-[60vw] max-w-[500px] sm:w-[40vw]" />
            </h1>
            <p className="mt-1 text-sm italic" style={{ color: IVORY, opacity: 0.85, fontFamily: "'IM Fell DW Pica SC', serif" }}>
              Design. Print. Create.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <NavMenu />
          </div>


        </div>
      </OrnamentFrame>


      <main className="mx-auto max-w-6xl px-6 py-10">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          {/* Four steps: on a phone the names may take two lines. */}
          <TabsList className="mx-auto mb-10 grid h-auto w-full max-w-3xl grid-cols-4 bg-secondary/60 p-1">
            <TabsTrigger value="canvas" className={STEP_TAB}>Canvas Design</TabsTrigger>
            <TabsTrigger value="chart" disabled={!canvasComplete} className={STEP_TAB}>Stitch Chart</TabsTrigger>
            <TabsTrigger value="download" disabled={!chartData} className={STEP_TAB}>PDF &amp; Threads</TabsTrigger>
            <TabsTrigger value="order" disabled={!chartData} className={STEP_TAB}>Order</TabsTrigger>
          </TabsList>

          <TabsContent value="canvas" className="mt-0">
            <SectionHeading
              eyebrow="Step by step"
              title="Design your canvas"
              description="​"
            />
            <div className="mx-auto mt-4 flex max-w-3xl flex-wrap justify-end gap-x-2 gap-y-2">

              {draftSaved && (
                <span className="text-xs text-muted-foreground animate-fade-in mr-2 self-center">
                  Draft saved ✓
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenMyDesigns}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                My Designs
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenMotifLibrary}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                Browse Motif Library
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowResetDialog(true)}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                Start New Design
              </Button>
            </div>

            {/* Sticky live design preview — visible throughout the design steps.
                Larger while lettering is being placed, so its position, size
                and wrapping can be seen as they change; tap to enlarge. */}
            <div className="mx-auto mt-6 max-w-3xl sticky top-2 z-20">
              <div className="rounded-md border border-border bg-card/95 backdrop-blur p-3 shadow-sm">
                <div className={`flex gap-3 ${previewLarge ? "flex-col items-center" : "items-center"}`}>
                  <button
                    type="button"
                    onClick={() => setPreviewBig(!previewLarge)}
                    aria-label={previewLarge ? "Make the preview smaller" : "Make the preview bigger"}
                    className="overflow-hidden rounded border border-border bg-secondary/40 shrink-0 p-0"
                    style={{
                      width: previewLarge ? "min(100%, 300px)" : 88,
                      aspectRatio: `${canvasAspect}`,
                      maxHeight: previewLarge ? "38vh" : undefined,
                    }}
                  >
                    {previewUrl ? (
                      <img
                        src={previewUrl}
                        alt="Live design preview"
                        className="block h-full w-full object-contain"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] italic text-muted-foreground text-center px-1">
                        {isBuildingPreview ? "…" : "Preview"}
                      </div>
                    )}
                  </button>
                  <div className={previewLarge ? "w-full text-center" : "flex-1 min-w-0"}>
                    <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                      Live design preview
                    </p>
                    <p className="text-xs italic text-muted-foreground truncate">
                      {previewLarge ? "Tap the preview to make it smaller." : "Updates as you edit. Tap to enlarge."}
                    </p>
                  </div>
                </div>
              </div>
            </div>


            <div className="mx-auto mt-8 max-w-3xl rounded-lg border border-border bg-card p-2 shadow-sm">
              <Accordion
                type="single"
                collapsible
                value={openStep}
                onValueChange={(v) => setOpenStep(v)}
                className="w-full"
              >
                {designSteps.map((step) => (
                  <AccordionItem
                    key={step.id}
                    value={step.id}
                    className="border-b border-border/60 last:border-b-0"
                  >
                    <AccordionTrigger className="px-4 py-5 text-base hover:no-underline">
                      <span className="flex items-baseline gap-4">
                        <span className="text-xs tracking-[0.2em] text-muted-foreground">
                          {step.number}
                        </span>
                        <span className="font-serif text-lg">{step.title}</span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="px-4 pb-6">
                      {step.id === "thread-brand" && (
                        <div className="space-y-4">
                          <p className="text-sm text-muted-foreground">
                            Select the thread brand you would like to use for your canvas.
                          </p>
                          <div className="grid grid-cols-2 gap-4">
                            {THREAD_BRANDS.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => setThreadBrand(b.id)}
                                className={`rounded-lg border px-5 py-6 text-left transition-colors ${
                                  threadBrand === b.id
                                    ? "border-primary bg-primary/10"
                                    : "border-border bg-secondary/40 hover:bg-secondary/60"
                                }`}
                              >
                                <span className="block font-serif text-base font-semibold">{b.label}</span>
                                <span className="mt-1 block text-xs text-muted-foreground">{b.blurb}</span>
                              </button>
                            ))}
                          </div>

                          {threadBrand && (() => {
                            const families: Array<{ family: string; colors: ThreadColor[] }> = [];
                            const idx = new Map<string, number>();
                            for (const c of palette) {
                              const key = c.family ?? c.name;
                              let i = idx.get(key);
                              if (i === undefined) {
                                i = families.length;
                                idx.set(key, i);
                                families.push({ family: key, colors: [] });
                              }
                              families[i].colors.push(c);
                            }
                            return (
                              <div className="space-y-3">
                                <p className="text-sm italic text-muted-foreground">
                                  Selected: {brandLabel(threadBrand)} ({families.length} families · {palette.length} colours)
                                </p>
                                <div
                                  className="rounded-md border p-3"
                                  style={{ background: "#F8F4EC", borderColor: "#8B6914", maxHeight: "420px", overflowY: "auto" }}
                                >
                                  {families.map(({ family, colors }) => (
                                    <div key={family} style={{ marginBottom: "10px" }}>
                                      <div
                                        style={{
                                          fontSize: "10px",
                                          letterSpacing: "1px",
                                          textTransform: "uppercase",
                                          color: "#8A7A60",
                                          marginBottom: "5px",
                                        }}
                                      >
                                        {family}
                                      </div>
                                      <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                                        {colors.map((c) => (
                                          <span
                                            key={c.code}
                                            title={`${c.name} · ${c.code}`}
                                            style={{
                                              width: "26px",
                                              height: "26px",
                                              borderRadius: "3px",
                                              background: c.hex,
                                              border: "1px solid rgba(0,0,0,0.15)",
                                              display: "inline-block",
                                            }}
                                          />
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}

                          <div className="flex justify-end pt-2">
                            <Button onClick={() => goToNextStep("thread-brand")} disabled={!threadBrand}>
                              Next
                            </Button>
                          </div>
                        </div>
                      )}

                      {step.id === "text-lettering" && (
                        threadBrand ? (
                          <div className="space-y-5">
                            <div className="space-y-2">
                              <Label htmlFor="text-input" className="font-serif text-base">
                                Text
                              </Label>
                              <Input
                                id="text-input"
                                value={textValue}
                                onChange={(e) => setTextValue(e.target.value)}
                                placeholder="e.g. Home Sweet Home"
                                maxLength={60}
                                className="bg-secondary/40"
                              />
                            </div>

                            {/* Thread colour sits right under the text box, on the right. */}
                            <div className="flex flex-col items-end gap-2">
                              <ColorPicker
                                label="Thread Colour"
                                palette={palette}
                                selectedHex={textColor}
                                onSelect={setTextColor}
                              />
                              {TEXT_FONTS.find((f) => f.id === textFontId)?.hand?.colours === 2 && (
                                <div className="space-y-2">
                                  <ColorPicker
                                    label="Shadow Colour"
                                    palette={palette}
                                    selectedHex={textShadowColor}
                                    onSelect={setTextShadowColor}
                                  />
                                  <p className="text-[11px] italic text-muted-foreground">
                                    This font is charted in two colours. Leave unset to stitch the whole
                                    letter in the main colour.
                                  </p>
                                </div>
                              )}
                            </div>

                            <div className="space-y-2">
                              <Label className="font-serif text-base">Font</Label>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {TEXT_FONTS.map((f) => (
                                  <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setTextFontId(f.id)}
                                    className={`rounded-md border px-4 py-3 text-left transition-colors ${
                                      textFontId === f.id
                                        ? "border-primary bg-primary/10"
                                        : "border-border bg-secondary/40 hover:bg-secondary/60"
                                    }`}
                                  >
                                    <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                      {f.label}
                                    </span>
                                    <span className="mt-1 block overflow-hidden">
                                      <GlyphPreview
                                        fontId={f.id === "default" ? null : f.id}
                                        sample={(textValue || "Abc 123").slice(0, 8)}
                                        hex={textColor || "#3B4F35"}
                                        shadowHex={textShadowColor}
                                        maxPx={200}
                                        letterSpacing={textLetterSpacing}
                                        wordSpacing={textWordSpacing}
                                      />
                                    </span>


                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-2">
                              <Label className="font-serif text-base">Letter spacing</Label>
                              <div className="flex items-center gap-3">
                                <input
                                  type="range"
                                  min={0}
                                  max={4}
                                  step={1}
                                  value={textLetterSpacing}
                                  onChange={(e) => setTextLetterSpacing(Number(e.target.value) || 0)}
                                  className="w-40"
                                />
                                <span className="w-6 text-center text-xs font-medium tabular-nums">
                                  {textLetterSpacing}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  Gap between letters within a word, in stitches. Word spacing is unaffected.
                                </span>
                              </div>
                            </div>

                            {([
                              ["Word spacing", textWordSpacing, setTextWordSpacing, -6, 12, "Gap between words, in stitches more or less than the font's own."],
                              ["Line spacing", textLineSpacing, setTextLineSpacing, -12, 12, "Gap between lines when the wording runs onto more than one, in stitches more or less than usual."],
                            ] as const).map(([label, value, set, min, max, help]) => (
                              <div key={label} className="space-y-2">
                                <Label className="font-serif text-base">{label}</Label>
                                <div className="flex items-center gap-3">
                                  <input
                                    type="range"
                                    min={min}
                                    max={max}
                                    step={1}
                                    value={value}
                                    onChange={(e) => set(Number(e.target.value) || 0)}
                                    className="w-40"
                                    aria-label={label}
                                  />
                                  <span className="w-6 text-center text-xs font-medium tabular-nums">
                                    {value > 0 ? `+${value}` : value}
                                  </span>
                                  <span className="text-xs text-muted-foreground">{help}</span>
                                </div>
                              </div>
                            ))}



                            {textValue && textColor && (() => {
                              const gw = Math.max(1, Math.round(canvasDims.width * meshCount));
                              const gh = Math.max(1, Math.round(canvasDims.height * meshCount));
                              const area = letterAreaFor(gw, gh, borderStyle, borderColors[borderStyle] ?? [], canvasShape);
                              const textSpec = {
                                  text: textValue,
                                  fontCss: textFont.css,
                                  color: textColor,
                                  align: textAlign,
                                  boxWidthCells: textWrapEnabled ? Math.round(textBoxWidthFrac * gw) : undefined,
                                  fontId: textFontId === "default" ? null : textFontId,
                                  shadowColor: textShadowColor,
                                  rotation: textRotation,
                                  letterSpacing: textLetterSpacing,
          wordSpacing: textWordSpacing,
          lineSpacing: textLineSpacing,
          fit: textFit === "none" ? undefined : textFit,
                                };
                              const footprint = measureTextOnCanvas(textSpec, gw, gh, area);
                              const tooBig = palette.length
                                ? letterFit(
                                    textToLayer("fit-text", textSpec, gw, gh, palette, LAYER_SENTINEL, textPos, area),
                                    gw, gh, area, LAYER_SENTINEL,
                                  )
                                : null;
                              return (
                                <>
                                  {footprint && (
                                    <p
                                      className={`text-[11px] ${
                                        "italic text-muted-foreground"
                                      }`}
                                    >
                                      Will chart at {footprint.w} × {footprint.h} stitches on a {gw} × {gh} canvas
                                      {footprint.lines > 1 ? ` (${footprint.lines} lines)` : ""}.
                                    </p>
                                  )}
                                  {tooBig && (
                                    <LetterWarning fit={tooBig} insideBorder={!!area} what="This text" />
                                  )}
                                  {((tooBig && (tooBig.needW > tooBig.haveW || tooBig.needH > tooBig.haveH)) || textFit !== "none") && (
                                    <div className="space-y-1.5" data-testid="text-fit">
                                      <p className="text-[12px] font-medium">If the lettering doesn't fit</p>
                                      <div className="flex flex-wrap gap-1.5">
                                        {([
                                          ["none", "Leave as it is"],
                                          ["shrink", "Shrink to fit"],
                                          ["wrap", "Carry on to the next line"],
                                        ] as const).map(([v, label]) => (
                                          <Button
                                            key={v}
                                            type="button"
                                            size="sm"
                                            variant={textFit === v ? "default" : "outline"}
                                            onClick={() => setTextFit(v)}
                                          >
                                            {label}
                                          </Button>
                                        ))}
                                      </div>
                                      {textFit === "shrink" && (
                                        <p className="text-[11px] italic text-muted-foreground">
                                          Shrunk lettering is redrawn with fewer stitches, so a few may want tidying by hand.
                                        </p>
                                      )}
                                      {textFit === "wrap" && (
                                        <p className="text-[11px] italic text-muted-foreground">
                                          A word too long for one line carries on to the next line between letters.
                                        </p>
                                      )}
                                    </div>
                                  )}
                                  <div className="rounded-md border border-border bg-secondary/40 p-6 text-center">
                                    <GlyphPreview
                                      fontId={textFontId === "default" ? null : textFontId}
                                      sample={textValue}
                                      hex={textColor}
                                      shadowHex={textShadowColor}
                                      maxPx={280}
                                      rotation={textRotation}
                                      letterSpacing={textLetterSpacing}
                                        wordSpacing={textWordSpacing}
                                    />
                                  </div>
                                </>
                              );
                            })()}


                            <div className="space-y-3 rounded-md border border-border bg-secondary/30 p-4">
                              <div className="flex items-center justify-between">
                                <Label className="font-serif text-sm">Text position on canvas</Label>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => moveTextFromPanel({ x: 0.5, y: 0.86 })}
                                >
                                  Reset
                                </Button>
                              </div>
                              <p className="text-[11px] italic text-muted-foreground">
                                Moves only the text. The image and monogram stay put.
                              </p>
                              <div className="flex items-center gap-3">
                                <span className="w-10 text-xs text-muted-foreground">Left↔Right</span>
                                <Slider min={5} max={95} step={1} value={[Math.round(textPos.x * 100)]} onValueChange={(v) => moveTextFromPanel((p) => ({ ...p, x: v[0] / 100 }))} className="flex-1" />
                                <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(textPos.x * 100)}%</span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="w-10 text-xs text-muted-foreground">Top↕Bottom</span>
                                <Slider min={5} max={95} step={1} value={[Math.round(textPos.y * 100)]} onValueChange={(v) => moveTextFromPanel((p) => ({ ...p, y: v[0] / 100 }))} className="flex-1" />
                                <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(textPos.y * 100)}%</span>
                              </div>
                            </div>

                            <div className="space-y-2">
                              <Label className="font-serif text-sm">Rotation</Label>
                              <div className="flex gap-2">
                                {([0, 90, 180, 270] as const).map((deg) => (
                                  <button
                                    key={deg}
                                    type="button"
                                    onClick={() => setTextRotation(deg)}
                                    className={`flex-1 rounded-md border px-3 py-2 text-sm transition-colors ${
                                      textRotation === deg
                                        ? "border-primary bg-primary/10 text-foreground"
                                        : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
                                    }`}
                                  >
                                    {deg}°
                                  </button>
                                ))}
                              </div>
                              <p className="text-[11px] italic text-muted-foreground">
                                Quarter turns only — stitches sit on a grid, so any other angle
                                would have to redraw the letters and couldn't be stitched cleanly.
                              </p>
                            </div>

                            <div className="space-y-3 rounded-md border border-border bg-secondary/30 p-4">
                              <Label className="font-serif text-sm">Text alignment</Label>
                              <div className="flex gap-2">
                                {(["left", "center", "right"] as const).map((a) => (
                                  <button
                                    key={a}
                                    type="button"
                                    onClick={() => setTextAlign(a)}
                                    className={`flex-1 rounded-md border px-3 py-2 text-sm capitalize transition-colors ${
                                      textAlign === a
                                        ? "border-primary bg-primary/10 text-foreground"
                                        : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
                                    }`}
                                  >
                                    {a}
                                  </button>
                                ))}
                              </div>
                              <div className="flex items-center justify-between pt-1">
                                <Label htmlFor="text-wrap-toggle" className="font-serif text-sm">
                                  Wrap text in a box
                                </Label>
                                <Checkbox
                                  id="text-wrap-toggle"
                                  checked={textWrapEnabled}
                                  onCheckedChange={(c) => setTextWrapEnabled(!!c)}
                                />
                              </div>
                              {borderStyle !== "none" && (
                                <LettersOverBorderToggle
                                  id="text-over-border"
                                  checked={lettersOverBorder}
                                  onChange={setLettersOverBorder}
                                />
                              )}
                              {textWrapEnabled && (
                                <>
                                  <p className="text-[11px] italic text-muted-foreground">
                                    Words wrap onto new lines once they don't fit this width — narrow the box to stack words vertically.
                                  </p>
                                  <div className="flex items-center gap-3">
                                    <span className="w-10 text-xs text-muted-foreground">Width</span>
                                    <Slider min={10} max={95} step={1} value={[Math.round(textBoxWidthFrac * 100)]} onValueChange={(v) => setTextBoxWidthFrac(v[0] / 100)} className="flex-1" />
                                    <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(textBoxWidthFrac * 100)}%</span>
                                  </div>
                                </>
                              )}
                            </div>


                            <div className="flex justify-end pt-2">
                              <Button onClick={() => goToNextStep("text-lettering")}>
                                Next
                              </Button>
                            </div>
                          </div>
                        ) : needsBrandNotice
                      )}

                      {step.id === "monogram" && (
                        threadBrand ? (
                          <div className="space-y-5">
                            <div className="space-y-2">
                              <Label className="font-serif text-base">Monogram Style</Label>
                              <p className="text-xs italic text-muted-foreground">
                                Choose an era. Final artwork will use uploaded reference monograms — these previews show the chosen lettering treatment as a stand-in.
                              </p>
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {MONOGRAM_STYLES.map((s) => {
                                  const isSelected = monogramStyle === s.id;

                                  return (
                                    <button
                                      key={s.id}
                                      type="button"
                                      onClick={() => setMonogramStyle(s.id)}
                                      className={`flex flex-col items-center gap-1 rounded-md border px-2 py-3 transition-colors ${
                                        isSelected
                                          ? "border-primary bg-primary/10"
                                          : "border-border bg-secondary/40 hover:bg-secondary/60"
                                      }`}
                                    >
                                      <span className="block overflow-hidden">
                                        <GlyphPreview
                                          fontId={s.id === "m1" ? null : s.id}
                                          sample={
                                            (initials.slice(0, monogramCount).join("") || "ABC")
                                          }
                                          hex={initialColors[0] ?? "#3B4F35"}
                                          shadowHex={monogramShadowColor}
                                          maxPx={120}
                                        />
                                      </span>
                                      <span className="font-serif text-xs">{s.label}</span>

                                    </button>
                                  );
                                })}
                              </div>
                              <p className="mt-1 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                                Upload monogram reference images in chat to replace these placeholders.
                              </p>
                            </div>

                            <div className="space-y-2">
                              <Label className="font-serif text-base">Number of initials</Label>
                              <div className="flex gap-3">
                                {[1, 2, 3].map((n) => (
                                  <button
                                    key={n}
                                    type="button"
                                    onClick={() => setMonogramCount(n as 1 | 2 | 3)}
                                    className={`flex-1 rounded-md border px-4 py-2 font-serif transition-colors ${
                                      monogramCount === n
                                        ? "border-primary bg-primary/10"
                                        : "border-border bg-secondary/40 hover:bg-secondary/60"
                                    }`}
                                  >
                                    {n}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${monogramCount}, minmax(0, 1fr))` }}>
                              {Array.from({ length: monogramCount }).map((_, i) => (
                                <div key={i} className="space-y-3 rounded-md border border-border bg-secondary/30 p-4">
                                  <Label className="font-serif text-sm">Initial {i + 1}</Label>
                                  <Input
                                    value={initials[i] ?? ""}
                                    maxLength={1}
                                    onChange={(e) => {
                                      const next = [...initials];
                                      next[i] = e.target.value.toUpperCase().slice(0, 1);
                                      setInitials(next);
                                    }}
                                    placeholder="A"
                                    className="bg-card text-center font-serif text-2xl uppercase"
                                  />
                                  <ColorPicker
                                    label="Colour"
                                    palette={palette}
                                    selectedHex={initialColors[i]}
                                    onSelect={(hex) => {
                                      const next = [...initialColors];
                                      next[i] = hex;
                                      setInitialColors(next);
                                    }}
                                    compact
                                  />
                                </div>
                              ))}
                            </div>

                            {MONOGRAM_STYLES.find((s) => s.id === monogramStyle)?.hand?.colours === 2 && (
                              <div className="space-y-2">
                                <ColorPicker
                                  label="Shadow Colour"
                                  palette={palette}
                                  selectedHex={monogramShadowColor}
                                  onSelect={setMonogramShadowColor}
                                />
                                <p className="text-[11px] italic text-muted-foreground">
                                  This font is charted in two colours. Leave unset to stitch the whole
                                  letter in the main colour.
                                </p>
                              </div>
                            )}

                            <div className="space-y-2">
                              <Label className="font-serif text-sm">Rotation</Label>
                              <div className="flex gap-2">
                                {([0, 90, 180, 270] as const).map((deg) => (
                                  <button
                                    key={deg}
                                    type="button"
                                    onClick={() => setMonogramRotation(deg)}
                                    className={`flex-1 rounded-md border px-3 py-2 text-sm transition-colors ${
                                      monogramRotation === deg
                                        ? "border-primary bg-primary/10 text-foreground"
                                        : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
                                    }`}
                                  >
                                    {deg}°
                                  </button>
                                ))}
                              </div>
                              <p className="text-[11px] italic text-muted-foreground">
                                Quarter turns only — stitches sit on a grid, so any other angle
                                would have to redraw the letters and couldn't be stitched cleanly.
                              </p>
                            </div>

                            {initials.slice(0, monogramCount).some((v) => v) && (
                              <div className="rounded-md border border-border bg-secondary/40 p-6 text-center">
                                <GlyphPreview
                                  fontId={monogramStyle === "m1" ? null : monogramStyle}
                                  sample={initials.slice(0, monogramCount).map((v) => v || "·").join("")}
                                  hex={initialColors[0] ?? "#3B4F35"}
                                  shadowHex={monogramShadowColor}
                                  maxPx={280}
                                  rotation={monogramRotation}
                                />
                                <p className="mt-3 text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                  {MONOGRAM_STYLES.find((s) => s.id === monogramStyle)?.label}
                                </p>
                              </div>
                            )}

                            {initials.slice(0, monogramCount).some((v) => v) && palette.length > 0 && (() => {
                              const gw = Math.max(1, Math.round(canvasDims.width * meshCount));
                              const gh = Math.max(1, Math.round(canvasDims.height * meshCount));
                              const area = letterAreaFor(gw, gh, borderStyle, borderColors[borderStyle] ?? [], canvasShape);
                              const layer = monogramToLayer(
                                "fit-monogram",
                                {
                                  initials, colors: initialColors, count: monogramCount, fontCss: currentMonogramFont,
                                  fontId: monogramStyle === "m1" ? null : monogramStyle,
                                  shadowColor: monogramShadowColor, rotation: monogramRotation,
                                },
                                gw, gh, palette, LAYER_SENTINEL, monogramPos, area,
                              );
                              const fit = letterFit(layer, gw, gh, area, LAYER_SENTINEL);
                              return (
                                <div className="space-y-2">
                                  {layer && (
                                    <p className="text-[11px] italic text-muted-foreground">
                                      Will chart at {layer.width * layer.scale} × {layer.height * layer.scale} stitches
                                      {area ? ` inside the border (${area.w} × ${area.h} free)` : ` on a ${gw} × ${gh} canvas`}.
                                    </p>
                                  )}
                                  {fit && <LetterWarning fit={fit} insideBorder={!!area} what="This monogram" />}
                                  {borderStyle !== "none" && (
                                    <LettersOverBorderToggle
                                      id="monogram-over-border"
                                      checked={lettersOverBorder}
                                      onChange={setLettersOverBorder}
                                    />
                                  )}
                                </div>
                              );
                            })()}


                            <div className="space-y-3 rounded-md border border-border bg-secondary/30 p-4">
                              <div className="flex items-center justify-between">
                                <Label className="font-serif text-sm">Monogram position on canvas</Label>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => moveMonoFromPanel({ x: 0.5, y: 0.14 })}
                                >
                                  Reset
                                </Button>
                              </div>
                              <p className="text-[11px] italic text-muted-foreground">
                                Moves only the monogram. The image and text stay put.
                              </p>
                              <div className="flex items-center gap-3">
                                <span className="w-10 text-xs text-muted-foreground">Left↔Right</span>
                                <Slider min={5} max={95} step={1} value={[Math.round(monogramPos.x * 100)]} onValueChange={(v) => moveMonoFromPanel((p) => ({ ...p, x: v[0] / 100 }))} className="flex-1" />
                                <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(monogramPos.x * 100)}%</span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="w-10 text-xs text-muted-foreground">Top↕Bottom</span>
                                <Slider min={5} max={95} step={1} value={[Math.round(monogramPos.y * 100)]} onValueChange={(v) => moveMonoFromPanel((p) => ({ ...p, y: v[0] / 100 }))} className="flex-1" />
                                <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(monogramPos.y * 100)}%</span>
                              </div>
                            </div>

                            <div className="flex justify-end pt-2">
                              <Button onClick={() => goToNextStep("monogram")}>
                                Next
                              </Button>
                            </div>
                          </div>

                        ) : needsBrandNotice
                      )}

                      {step.id === "border-frame" && (
                        threadBrand ? (
                          <div className="space-y-5">
                            <div className="space-y-2">
                              <Label className="font-serif text-base">Border Style</Label>
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {BORDER_STYLES.map((b) => (
                                  <button
                                    key={b.id}
                                    type="button"
                                    onClick={() => {
                                      changeBorder(b.id);
                                      if (CLEAN_SIZE_BORDERS.has(b.id)) setBorderFitOpen(true);
                                    }}
                                    className={`rounded-md border px-3 py-3 font-serif text-sm transition-colors ${
                                      borderStyle === b.id
                                        ? "border-primary bg-primary/10"
                                        : "border-border bg-secondary/40 hover:bg-secondary/60"
                                    }`}
                                  >
                                    {b.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {borderFit && (
                              <div
                                role="status"
                                className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
                              >
                                <p>
                                  {borderLabel} only joins cleanly at certain sizes. At{" "}
                                  {inches(canvasDims.width, canvasDims.height)} it will sit{" "}
                                  {Math.ceil(Math.max(borderFit.marginW, borderFit.marginH) / 2)} stitches in
                                  from the edge. For a border that reaches the edge, choose:
                                </p>
                                {borderFitChoices}
                              </div>
                            )}

                            {borderStyle === "filled" && (
                              <FilledBorderPanel
                                fill={borderFill}
                                onChange={(f) => changeBorder("filled", f)}
                                palette={palette}
                                shape={canvasShape}
                                widthIn={canvasDims.width}
                                heightIn={canvasDims.height}
                                mesh={meshCount}
                                len={len}
                                hasPicture={!!generatedImageUrl}
                                hasChart={!!chartData}
                              />
                            )}

                            {borderStyle !== "none" && borderStyle !== "filled" && (
                              <div className="space-y-4 rounded-md border border-border bg-secondary/30 p-4">

                                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                  Border colours
                                </p>
                                {(borderColors[borderStyle] ?? Array(BORDER_STYLES.find((b) => b.id === borderStyle)?.layers ?? 0).fill(null)).map((hex, i) => (
                                  <ColorPicker
                                    key={i}
                                    label={`Layer ${i + 1}`}
                                    palette={palette}
                                    selectedHex={hex}
                                    onSelect={(value) => {
                                      const next = { ...borderColors };
                                      const layers = [...(next[borderStyle] ?? Array(BORDER_STYLES.find((b) => b.id === borderStyle)?.layers ?? 0).fill(null))];
                                      layers[i] = value;
                                      next[borderStyle] = layers;
                                      setBorderColors(next);
                                    }}
                                    compact
                                  />
                                ))}
                              </div>
                            )}

                            {borderStyle !== "none" && borderStyle !== "filled" && (
                              <div className="rounded-md border border-border bg-secondary/40 p-6 text-center">
                                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                  Preview
                                </p>
                                <BorderPreview
                                  styleId={borderStyle}
                                  colors={borderColors[borderStyle] ?? []}
                                />
                                <p className="mt-4 text-sm italic text-muted-foreground">
                                  {BORDER_STYLES.find((b) => b.id === borderStyle)?.label} border
                                </p>
                              </div>
                            )}

                            <div className="flex justify-end pt-2">
                              <Button onClick={() => goToNextStep("border-frame")}>
                                Next
                              </Button>
                            </div>
                          </div>
                        ) : needsBrandNotice
                      )}

                      {step.id === "canvas-spec" && (
                        <div className="space-y-6">
                          <div className="space-y-3">
                            <Label className="font-serif text-base">Canvas Shape</Label>
                            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                              {CANVAS_SHAPES.map((s) => (
                                <button
                                  key={s.value}
                                  type="button"
                                  onClick={() => handleShapeChange(s.value)}
                                  className={`rounded-md border px-3 py-3 text-center font-serif text-sm transition-colors ${
                                    canvasShape === s.value
                                      ? "border-primary bg-primary/10 text-foreground"
                                      : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
                                  }`}
                                >
                                  {s.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-3">
                            <Label className="font-serif text-base">Mesh Count (holes per inch)</Label>
                            <div className="flex gap-3">
                              {MESH_COUNTS.map((count) => (
                                <button
                                  key={count}
                                  type="button"
                                  onClick={() => setMeshCount(count)}
                                  className={`flex-1 rounded-md border px-4 py-3 text-center font-serif text-sm transition-colors ${
                                    meshCount === count
                                      ? "border-primary bg-primary/10 text-foreground"
                                      : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
                                  }`}
                                >
                                  {count}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Measure in</span>
                            <div className="inline-flex overflow-hidden rounded-md border border-border" role="group" aria-label="Measure in">
                              {(["in", "cm"] as const).map((u) => (
                                <button
                                  key={u}
                                  type="button"
                                  aria-pressed={sizeUnit === u}
                                  onClick={() => setSizeUnit(u)}
                                  className={`px-3 py-1.5 text-sm ${sizeUnit === u ? "bg-primary text-primary-foreground" : "bg-secondary/40 text-foreground"}`}
                                >
                                  {u === "in" ? "Inches" : "Centimetres"}
                                </button>
                              ))}
                            </div>
                          </div>
                          {hasFixedDimensions(canvasShape) ? (
                            <div className="rounded-md border border-border bg-secondary/40 p-4">
                              <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                Canvas size
                              </p>
                              <p className="mt-2 font-serif text-sm">
                                Fixed at {len(BRICK_CANVAS_WIDTH_INCHES)} × {len(BRICK_CANVAS_HEIGHT_INCHES)}.
                              </p>
                              <p className="mt-2 text-[11px] italic leading-relaxed text-muted-foreground">
                                {BRICK_BLURB}
                              </p>
                            </div>
                          ) : isSingleDimension(canvasShape) ? (
                            <div className="space-y-2">
                              <Label htmlFor="width" className="font-serif text-base">
                                {unitLabel(widthLabel(canvasShape), sizeUnit)}
                              </Label>
                              <LengthInput
                                id="width"
                                unit={sizeUnit}
                                inches={finishedWidth}
                                onInches={(v) => {
                                  setFinishedWidth(v);
                                  setFinishedHeight(v);
                                }}
                                placeholder={sizeUnit === "cm" ? "e.g. 20" : "e.g. 8"}
                              />
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-4">
                              <div className="space-y-2">
                                <Label htmlFor="width" className="font-serif text-base">
                                  {unitLabel(widthLabel(canvasShape), sizeUnit)}
                                </Label>
                                <LengthInput
                                  id="width"
                                  unit={sizeUnit}
                                  inches={finishedWidth}
                                  onInches={setFinishedWidth}
                                  placeholder={sizeUnit === "cm" ? "e.g. 20" : "e.g. 8"}
                                />
                              </div>
                              <div className="space-y-2">
                                <Label htmlFor="height" className="font-serif text-base">
                                  {unitLabel(heightLabel(canvasShape), sizeUnit)}
                                </Label>
                                <LengthInput
                                  id="height"
                                  unit={sizeUnit}
                                  inches={finishedHeight}
                                  onInches={setFinishedHeight}
                                  placeholder={sizeUnit === "cm" ? "e.g. 25" : "e.g. 10"}
                                />
                              </div>
                            </div>
                          )}

                          {canvasShape === "stocking" && heightNum > 0 && (
                            <p className="text-[11px] italic text-muted-foreground">
                              The finished stocking is about {len(heightNum * STOCKING_ASPECT)} wide at its widest point, scaled from the traced silhouette.
                            </p>
                          )}

                          {(widthNum > 0 && heightNum > 0) && (
                            <div className="rounded-md border border-border bg-secondary/40 p-4">
                              <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                Calculations
                              </p>
                              <div className="mt-3 grid grid-cols-2 gap-4 text-sm">
                                <div>
                                  <span className="text-muted-foreground">Stitch grid:</span>{" "}
                                  <span className="font-semibold">
                                    {stitchGridWidth.toLocaleString()} × {stitchGridHeight.toLocaleString()} stitches
                                  </span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground">Total stitches:</span>{" "}
                                  <span className="font-semibold">
                                    {totalStitches.toLocaleString()}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}

                          <div className="flex justify-end pt-2">
                            <Button
                              onClick={() => goToNextStep("canvas-spec")}
                              disabled={!canvasStepComplete}
                            >
                              Next
                            </Button>
                          </div>
                        </div>
                      )}

                      {step.id === "image" && (
                        <div className="space-y-4">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            {([
                              { value: "generate", label: "Generate with AI", note: "Use a style + prompt to create one." },
                              { value: "upload", label: "Upload my own image", note: "Pick a photo from your phone or computer." },
                              { value: "none", label: "Blank canvas", note: "Skip the image — start with a plain ivory canvas you can add borders or lettering to." },
                            ] as const).map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => setImageMode(opt.value)}
                                className={`rounded-md border px-3 py-3 text-left transition-colors ${
                                  imageMode === opt.value
                                    ? "border-primary bg-primary/10 text-foreground"
                                    : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
                                }`}
                              >
                                <p className="font-serif text-sm font-medium">{opt.label}</p>
                                <p className="mt-1 text-[11px] leading-snug opacity-80">{opt.note}</p>
                              </button>
                            ))}
                          </div>

                          {imageMode === "generate" && (
                            <>
                              {canvasShape === "brick" && (() => {
                                const modeOptions = [
                                  { id: "uniform" as const, label: "Uniform all-over", note: "One pattern across the whole brick, no separate top." },
                                  { id: "armsPlusCenter" as const, label: "Pattern + centre motif", note: "Same pattern on all four sides, with its own motif on the top face." },
                                  { id: "pairedArmsPlusCenter" as const, label: "Paired sides + centre motif", note: "Top/bottom sides share one pattern, left/right share another, plus a top motif." },
                                ];
                                const slotsByMode: Record<BrickPatternMode, { key: BrickSlotKind; label: string; isPattern: boolean }[]> = {
                                  uniform: [{ key: "uniform", label: "Uniform pattern", isPattern: true }],
                                  armsPlusCenter: [
                                    { key: "arms", label: "Side pattern", isPattern: true },
                                    { key: "center", label: "Centre motif", isPattern: false },
                                  ],
                                  pairedArmsPlusCenter: [
                                    { key: "armsTopBottom", label: "Top/bottom pattern", isPattern: true },
                                    { key: "armsLeftRight", label: "Left/right pattern", isPattern: true },
                                    { key: "center", label: "Centre motif", isPattern: false },
                                  ],
                                };
                                const activeSlots = slotsByMode[brickPatternMode];
                                return (
                                  <div className="space-y-3">
                                    <div className="space-y-2">
                                      <Label>Brick layout</Label>
                                      <div className="grid grid-cols-1 gap-2">
                                        {modeOptions.map((opt) => (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => setBrickPatternMode(opt.id)}
                                            className={`rounded-md border px-3 py-2 text-left transition ${
                                              brickPatternMode === opt.id
                                                ? "border-primary bg-primary/10"
                                                : "border-border bg-secondary/30 hover:bg-secondary/60"
                                            }`}
                                          >
                                            <p className="font-serif text-sm font-medium">{opt.label}</p>
                                            <p className="mt-1 text-[11px] leading-snug opacity-80">{opt.note}</p>
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                    <div className="space-y-2">
                                      <p className="text-[11px] leading-snug text-muted-foreground">
                                        Each piece is generated separately, so regenerating one doesn't affect the others.
                                      </p>
                                      {activeSlots.map((s) => {
                                        const cur = brickSlots[s.key];
                                        const busy = brickSlotGenerating === s.key;
                                        const anyBusy = brickSlotGenerating !== null;
                                        const slotPrompt = brickSlotPrompts[s.key] ?? "";
                                        const slotErr = brickSlotError[s.key];
                                        const placeholder = s.isPattern
                                          ? "e.g. small repeating waves"
                                          : "e.g. a single sailboat";
                                        return (
                                          <div key={s.key} className="rounded-md border border-border bg-secondary/30 p-3 space-y-2">
                                            <p className="font-serif text-sm font-medium">{s.label}</p>
                                            <Textarea
                                              value={slotPrompt}
                                              onChange={(e) =>
                                                setBrickSlotPrompts((prev) => ({ ...prev, [s.key]: e.target.value }))
                                              }
                                              placeholder={placeholder}
                                              rows={2}
                                              className="text-sm"
                                            />
                                            {s.isPattern && (
                                              <div className="grid grid-cols-2 gap-2">
                                                {([
                                                  { key: "pattern" as const, label: "Pattern (repeating)", note: "Tiles across the panel." },
                                                  { key: "single" as const, label: "Single motif", note: "One motif, placed once on each side." },
                                                ]).map((opt) => {
                                                  const active = (cur?.contentMode ?? "pattern") === opt.key;
                                                  return (
                                                    <button
                                                      key={opt.key}
                                                      type="button"
                                                      onClick={() =>
                                                        setBrickSlots((prev) => ({
                                                          ...prev,
                                                          [s.key]: {
                                                            url: prev[s.key]?.url ?? "",
                                                            repeats: prev[s.key]?.repeats ?? 3,
                                                            contentMode: opt.key,
                                                          },
                                                        }))
                                                      }
                                                      className={`rounded-md border px-3 py-3 text-left text-xs transition ${active ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-secondary/50"}`}
                                                    >
                                                      <div className="font-medium">{opt.label}</div>
                                                      <div className="text-[10px] text-muted-foreground">{opt.note}</div>
                                                    </button>
                                                  );
                                                })}
                                              </div>
                                            )}
                                            <div className="flex items-center justify-end">
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={anyBusy || !slotPrompt.trim()}
                                                onClick={() => handleGenerateBrickSlot(s.key)}
                                              >
                                                {busy ? (
                                                  <><Loader2 className="mr-2 h-3 w-3 animate-spin" />Generating…</>
                                                ) : cur?.url ? "Regenerate" : "Generate"}
                                              </Button>
                                            </div>
                                            {slotErr && (
                                              <p className="text-xs text-destructive">{slotErr}</p>
                                            )}
                                            {cur?.url && (
                                              <div className="space-y-3">
                                                <div className="flex items-start gap-3">
                                                  <img
                                                    src={cur.url}
                                                    alt={s.label}
                                                    className="h-16 w-16 rounded border border-border object-cover"
                                                  />
                                                  {s.isPattern && (cur.contentMode ?? "pattern") === "pattern" && (
                                                    <div className="flex-1 space-y-1">
                                                      <div className="flex items-center justify-between">
                                                        <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">Repeat</Label>
                                                        <span className="text-xs tabular-nums">{cur.repeats}×</span>
                                                      </div>
                                                      <input
                                                        type="range"
                                                        min={1}
                                                        max={8}
                                                        step={1}
                                                        value={cur.repeats}
                                                        onChange={(e) => {
                                                          const n = parseInt(e.target.value, 10);
                                                          setBrickSlots((prev) => ({
                                                            ...prev,
                                                            [s.key]: { url: prev[s.key]!.url, repeats: n, contentMode: prev[s.key]!.contentMode },
                                                          }));
                                                        }}
                                                        className="w-full"
                                                      />
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })()}
                              {artStyle !== "pattern" && (
                              <div className="space-y-2">
                                <Label htmlFor="design-style">Design style</Label>
                                <Select value={styleId} onValueChange={setStyleId}>
                                  <SelectTrigger id="design-style">
                                    <SelectValue placeholder="Choose a style" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {STYLE_PRESETS.map((s) => (
                                      <SelectItem key={s.id} value={s.id}>
                                        {s.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              )}
                              {styleId === "scene" && artStyle !== "pattern" && canvasShape !== "brick" && (
                                <p className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-[12px] leading-snug text-muted-foreground">
                                  {SCENE_LOOK}{canvasShape === "stocking" ? " The top of the stocking is left as a plain cuff for a name." : ""}
                                </p>
                              )}
                              {ART_STYLES.length > 1 && !(styleId === "scene" && artStyle !== "pattern" && canvasShape !== "brick") && (
                              <div className="space-y-2">
                                <Label>Art style</Label>
                                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Art style">
                                  {ART_STYLES.map((a) => (
                                    <button
                                      key={a.id}
                                      type="button"
                                      role="radio"
                                      aria-checked={artStyle === a.id}
                                      onClick={() => setArtStyle(a.id)}
                                      className={`rounded-md border px-3 py-2 text-left transition-colors ${
                                        artStyle === a.id
                                          ? "border-primary bg-primary/10 text-foreground"
                                          : "border-border bg-card text-muted-foreground hover:bg-secondary"
                                      }`}
                                    >
                                      <span className="block font-serif text-sm font-medium text-foreground">{a.label}</span>
                                      <span className="mt-0.5 block text-[11px] leading-snug">{a.hint}</span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                              )}
                              {artStyle === "pattern" && canvasShape !== "brick" && (
                                <div className="space-y-2">
                                  <Label>Pattern layout</Label>
                                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Pattern layout">
                                    {PATTERN_LAYOUTS.map((l) => (
                                      <button
                                        key={l.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={patternLayout === l.id}
                                        onClick={() => setPatternLayout(l.id)}
                                        className={`rounded-md border px-3 py-2 text-left transition-colors ${
                                          patternLayout === l.id
                                            ? "border-primary bg-primary/10 text-foreground"
                                            : "border-border bg-card text-muted-foreground hover:bg-secondary"
                                        }`}
                                      >
                                        <span className="block font-serif text-sm font-medium text-foreground">{l.label}</span>
                                        <span className="mt-0.5 block text-[11px] leading-snug">{l.note}</span>
                                      </button>
                                    ))}
                                  </div>
                                  <p className="text-[11px] leading-snug text-muted-foreground">
                                    Describe the motif, for example "a sprig of wisteria". The picture shows it once; when you chart it, it repeats across the whole canvas{patternLayout === "trellis" ? " inside a vine trellis" : ""}.
                                  </p>
                                </div>
                              )}
                              {canvasShape !== "brick" && (
                                <>
                                  <div className="space-y-2">
                                    <Label htmlFor="user-text">Describe your design</Label>
                                    <Textarea
                                      id="user-text"
                                      value={userText}
                                      onChange={(e) => setUserText(e.target.value)}
                                      placeholder={selectedStyle.placeholder}
                                      rows={3}
                                    />
                                  </div>
                                  <Button onClick={handleGenerate} disabled={isGenerating || !userText.trim()}>
                                    {isGenerating ? (
                                      <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Generating…
                                      </>
                                    ) : (
                                      "Generate"
                                    )}
                                  </Button>
                                  {/* Prompt preview: internal only, hidden from customers. */}
                                  {false && userText.trim() && (
                                    <div className="space-y-2 rounded-md border border-border bg-secondary/30 p-3">
                                      <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Prompt preview</p>
                                      <div className="space-y-1 text-xs">
                                        <p>
                                          <span className="font-semibold text-muted-foreground">Positive:</span>{" "}
                                          <span className="italic">{`${userText.trim()}, ${selectedStyle.positive}`}</span>
                                        </p>
                                        <p>
                                          <span className="font-semibold text-muted-foreground">Negative:</span>{" "}
                                          <span className="italic">{selectedStyle.negative}</span>
                                        </p>
                                      </div>
                                    </div>
                                  )}
                                </>
                              )}
                              {imagesLeft !== null && (
                                <p className="text-xs text-muted-foreground">
                                  {imagesLeft} free {imagesLeft === 1 ? "image" : "images"} remaining.
                                </p>
                              )}
                              {generateError && (
                                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                                  {generateError}
                                </div>
                              )}
                              {isGenerating && !generatedImageUrl && (
                                <div className="flex aspect-square w-full items-center justify-center rounded-md border border-dashed border-border bg-secondary/40">
                                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                                </div>
                              )}
                            </>
                          )}

                          {imageMode === "upload" && (
                            <div className="space-y-3">
                              <input
                                ref={sourceImageInputRef}
                                type="file"
                                accept="image/jpeg,image/png"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleSourceImageUpload(f);
                                  e.target.value = "";
                                }}
                              />
                              <Button
                                onClick={() => sourceImageInputRef.current?.click()}
                                disabled={isProcessingUpload}
                                variant="outline"
                              >
                                {isProcessingUpload ? (
                                  <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Processing…
                                  </>
                                ) : (
                                  "Choose image (JPEG or PNG)"
                                )}
                              </Button>
                              <p className="text-xs italic text-muted-foreground">
                                Large phone photos are automatically resized to about 1024px on the longest side.
                              </p>
                              {uploadError && (
                                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                                  {uploadError}
                                </div>
                              )}
                              {generatedImageUrl && (() => {
                                const effective: InputType =
                                  inputTypeOverride ?? detectedInputType?.inputType ?? "generated";
                                // Named by what is IN the picture, not how it was taken: most
                                // artwork arrives as a screenshot or a phone photo (Delaney,
                                // 27 Dec 2026).
                                const opts = [
                                  { value: "generated" as InputType, label: "Artwork", note: "Drawings, prints, illustrations, logos and patterns, including a screenshot or photo of one. Charted with clean edges and fewer colours." },
                                  { value: "photo" as InputType, label: "Photo or painting", note: "Real-life photos of people, pets and places, and paintings with soft shading. Keeps the shading, with more colours." },
                                ];
                                return (
                                  <div className="space-y-2">
                                    <div className="grid grid-cols-2 gap-3">
                                      {opts.map((opt) => (
                                        <button
                                          key={opt.value}
                                          type="button"
                                          onClick={() => setInputTypeOverride(opt.value)}
                                          className={`rounded-md border px-3 py-2 text-left transition-colors ${
                                            effective === opt.value
                                              ? "border-primary bg-primary/10 text-foreground"
                                              : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
                                          }`}
                                        >
                                          <p className="font-serif text-sm font-medium">{opt.label}</p>
                                          <p className="mt-0.5 text-xs leading-snug">{opt.note}</p>
                                        </button>
                                      ))}
                                    </div>
                                    <label className="flex items-start gap-2 rounded-md border border-border bg-secondary/40 px-3 py-2" data-geometric-toggle>
                                      <Checkbox
                                        checked={geometricDesign}
                                        onCheckedChange={(c) => setGeometricDesign(!!c)}
                                        className="mt-0.5"
                                      />
                                      <span>
                                        <span className="block font-serif text-sm font-medium">Geometric design</span>
                                        <span className="block text-xs text-muted-foreground">
                                          Patchwork, stars, checks and stripes: straight edges and solid patches,
                                          with fabric print and stitching lines cleared. Fine lines and small
                                          lettering in the picture are removed, so add lettering in the Text or
                                          Monogram step. Charted as flat artwork.
                                        </span>
                                      </span>
                                    </label>
                                    {detectedInputType && (
                                      <p className="text-xs italic text-muted-foreground">
                                        {detectedInputType.inputType === "generated"
                                          ? "This looks like artwork."
                                          : "This looks like a photo or painting."}
                                        {detectedInputType.confidence < 0.35
                                          ? " It was a close call, so choose the other if that suits your picture better."
                                          : " Choose the other if that suits your picture better."}
                                        {" "}If it is a screenshot, crop it to just the picture first: that is what is checked.
                                      </p>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          )}




                          {generatedImageUrl && !cropOpen && imageMode !== "none" && (
                            <div className="space-y-2">
                              <div
                                className="relative mx-auto overflow-hidden rounded-md border-2 border-border bg-secondary/40"
                                style={{ aspectRatio: `${canvasAspect}`, maxWidth: 480, background: shownBackdrop }}
                              >
                                {/* Positioned from imageRect exactly as ImageCropFrame does, so
                                    this preview and the crop frame always agree. object-cover
                                    ignored the crop entirely and showed a centred cover-fit of
                                    the whole image, which is why the two disagreed. */}
                                {sceneRect ? (
                                  // A scene fills its area, cut to the outline and placed as the
                                  // stitcher chose, as on the chart.
                                  <SceneInArea
                                    imageUrl={generatedImageUrl} alt="Current crop" filter={tuningFilter || "none"}
                                    shape={canvasShape} widthIn={canvasDims.width} heightIn={canvasDims.height} mesh={meshCount}
                                    area={sceneRect} place={scenePlace}
                                  />
                                ) : shownRect ? (
                                  <img
                                    src={generatedImageUrl}
                                    alt="Current crop"
                                    draggable={false}
                                    className="absolute max-w-none"
                                    style={{
                                      left: `${shownRect.x * 100}%`,
                                      top: `${shownRect.y * 100}%`,
                                      width: `${shownRect.w * 100}%`,
                                      height: `${shownRect.h * 100}%`,
                                      filter: tuningFilter || "none",
                                    }}
                                  />
                                ) : (
                                  <img
                                    src={generatedImageUrl}
                                    alt="Current crop"
                                    className="h-full w-full object-contain"
                                    style={{ filter: tuningFilter || "none" }}
                                  />
                                )}
                              </div>
                              <div className="flex justify-center">
                                <Button type="button" variant="outline" onClick={() => setCropOpen(true)}>
                                  {sceneRect ? <Move className="mr-2 h-4 w-4" /> : <Crop className="mr-2 h-4 w-4" />}
                                  {sceneRect ? "Position scene" : "Crop image"}
                                </Button>
                              </div>
                            </div>
                          )}

                          {/* A scene is moved and enlarged in its shape, as it will be
                              stitched; nothing is cut from the picture, so it can be
                              moved again at any time. */}
                          {generatedImageUrl && cropOpen && imageMode !== "none" && sceneRect && (
                            <div className="space-y-2">
                              <ScenePositioner
                                imageUrl={generatedImageUrl} alt="Scene position" filter={tuningFilter || "none"}
                                shape={canvasShape} widthIn={canvasDims.width} heightIn={canvasDims.height} mesh={meshCount}
                                area={sceneRect} place={scenePlace} onPlaceChange={setScenePlace}
                              />
                              <div className="flex justify-center">
                                <Button type="button" onClick={() => setCropOpen(false)}>Done</Button>
                              </div>
                            </div>
                          )}

                          {generatedImageUrl && cropOpen && imageMode !== "none" && !sceneRect && (
                            <div className="space-y-2">
                              <ImageCropFrame
                                ref={cropFrameRef}
                                imageUrl={uncroppedImageUrl ?? generatedImageUrl}
                                aspect={canvasAspect}
                                filter={tuningFilter || "none"}
                                rect={imageRect}
                                onRectChange={setImageRect}
                                finishedWidthInches={canvasDims.width}
                                finishedHeightInches={canvasDims.height}
                              />
                              <div className="flex justify-center">
                                <Button
                                  type="button"
                                  onClick={() => {
                                    // Physically cut the image to the chosen region. Everything
                                    // downstream then works on an already-cropped image, so no
                                    // un-cropped remnant can appear at the canvas edges.
                                    const canvas = cropFrameRef.current?.exportCanvas();
                                    if (canvas) {
                                      canvas.toBlob((blob) => {
                                        if (blob) setGeneratedImageUrl(URL.createObjectURL(blob));
                                      }, "image/png");
                                    }
                                    setImageRect(cropFrameRef.current?.getResetRect() ?? null);
                                    setCropOpen(false);
                                  }}
                                >
                                  Done cropping
                                </Button>
                              </div>
                            </div>
                          )}


                          {generatedImageUrl && (
                            <div className="space-y-3">
                              <label className="flex items-start gap-3 rounded-md border border-border bg-secondary/40 px-4 py-3">
                                <Checkbox
                                  checked={isPortrait}
                                  onCheckedChange={(v) => {
                                    setIsPortrait(v === true);
                                    if (v !== true) setOrderAcknowledged(false);
                                  }}
                                  className="mt-0.5"
                                />
                                <span className="text-sm">
                                  This is a portrait of a person
                                </span>
                              </label>

                              {isPortrait && (
                                <div
                                  className="rounded-md border px-5 py-4 text-sm"
                                  style={{
                                    background: "#F8F4EC",
                                    borderColor: "#8B6914",
                                    color: "#4A3508",
                                  }}
                                >
                                  <p className="mb-2 font-serif text-base font-semibold">
                                    Tips for portraits of people
                                  </p>
                                  <p className="leading-relaxed">
                                    Portraits of people are the most challenging subject to stitch well, because skin is made of many subtle tones. They can look beautiful, but to capture a face accurately you'll usually need: a larger canvas, an 18-count (fine) mesh, and a higher number of thread shades (often 40–60) so the skin tones come through. For the best result, use a clear, well-lit photo, crop in close on the face, and consider using 'Remove background' so the stitches focus on the person. Photos with a single clear subject — and pets, flowers and landscapes — tend to chart more easily than group or full-scene photos.
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex justify-end pt-2">
                            <Button onClick={() => goToNextStep("image")}>
                              Next
                            </Button>
                          </div>
                        </div>
                      )}

                      {step.id === "image-tuning" && (
                        <div className="space-y-5 rounded-md border border-border bg-card/60 p-5">
                          {!generatedImageUrl ? (
                            <p className="text-center text-sm italic text-muted-foreground">
                              Generate or upload an image in Step 02 first.
                            </p>
                          ) : (
                            <div className="grid gap-5 sm:grid-cols-[160px_1fr] sm:items-start">
                              {/* Shows the CROPPED result, not the original upload -- the
                                  tuning sliders must be judged against exactly what will be
                                  charted. Positioned from imageRect the same way
                                  ImageCropFrame and the collapsed crop preview do, so all
                                  three always agree. */}
                              <div
                                className="relative overflow-hidden rounded-md border border-border bg-secondary/40"
                                style={{ aspectRatio: `${canvasAspect}`, background: shownBackdrop }}
                              >
                                {sceneRect ? (
                                  // A scene fills its area, cut to the outline and placed as the
                                  // stitcher chose, as on the chart.
                                  <SceneInArea
                                    imageUrl={generatedImageUrl} alt="Tuning preview" filter={tuningFilter || "none"}
                                    shape={canvasShape} widthIn={canvasDims.width} heightIn={canvasDims.height} mesh={meshCount}
                                    area={sceneRect} place={scenePlace}
                                  />
                                ) : shownRect ? (
                                  <img
                                    src={generatedImageUrl}
                                    alt="Tuning preview"
                                    draggable={false}
                                    className="absolute max-w-none"
                                    style={{
                                      left: `${shownRect.x * 100}%`,
                                      top: `${shownRect.y * 100}%`,
                                      width: `${shownRect.w * 100}%`,
                                      height: `${shownRect.h * 100}%`,
                                      filter: tuningFilter || "none",
                                    }}
                                  />
                                ) : (
                                  <img
                                    src={generatedImageUrl}
                                    alt="Tuning preview"
                                    className="absolute inset-0 h-full w-full object-contain"
                                    style={{ filter: tuningFilter || "none" }}
                                  />
                                )}
                              </div>
                              <div className="space-y-4">
                                {([
                                  { label: "Brightness", value: brightness, set: setBrightness },
                                  { label: "Saturation", value: saturation, set: setSaturation },
                                  { label: "Contrast", value: contrast, set: setContrast },
                                ] as const).map((s) => (
                                  <div key={s.label} className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <Label className="font-serif text-sm">{s.label}</Label>
                                      <span className="text-xs tabular-nums text-muted-foreground">{s.value}%</span>
                                    </div>
                                    <Slider
                                      min={50}
                                      max={150}
                                      step={1}
                                      value={[s.value]}
                                      onValueChange={(v) => s.set(v[0])}
                                    />
                                  </div>
                                ))}
                                <Button variant="outline" size="sm" onClick={resetTuning}>
                                  Reset
                                </Button>
                              </div>
                            </div>
                          )}
                          <p className="text-xs italic text-muted-foreground">
                            Adjust the image before charting. Brighter or more saturated images change which thread colours are matched. Regenerate the chart to see the effect.
                          </p>

                          <div className="flex justify-end pt-2">
                            <Button onClick={() => goToNextStep("image-tuning")}>
                              Go to Stitch Chart
                            </Button>
                          </div>
                        </div>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          </TabsContent>

          <TabsContent value="chart" className="mt-0">
            <SectionHeading
              eyebrow="Preview"
              title="Stitch Chart"
              description="A printable, gridded stitch chart of your finished design will appear here."
            />
            <div className="mx-auto mt-4 flex max-w-3xl flex-wrap justify-end gap-x-2 gap-y-2">
              {draftSaved && (
                <span className="text-xs text-muted-foreground animate-fade-in mr-2 self-center">
                  Draft saved ✓
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenMyDesigns}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                My Designs
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowResetDialog(true)}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                Start New Design
              </Button>
            </div>


            <div className="mx-auto mt-8 max-w-3xl space-y-6 rounded-md border border-border bg-card/60 p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="font-serif text-sm">Number of Colours</Label>
                  <Input
                    type="number"
                    min={2}
                    max={MAX_COLOURS}
                    value={maxColours}
                    onFocus={() => {
                      maxColoursBeforeEditRef.current =
                        typeof maxColours === "number" ? maxColours : null;
                    }}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setMaxColoursTouched(true);
                      setMaxColoursAuto(false);
                      if (raw === "") {
                        setMaxColours("" as unknown as number);
                        return;
                      }
                      const n = parseInt(raw);
                      if (!Number.isNaN(n)) setMaxColours(Math.min(MAX_COLOURS, n));
                    }}
                    onBlur={(e) => {
                      const n = parseInt(e.target.value);
                      const clamped = Number.isNaN(n) || n < 2 ? 2 : Math.min(MAX_COLOURS, n);
                      const before = maxColoursBeforeEditRef.current;
                      if (chartData && before !== null && clamped !== before) {
                        setPendingColourChange({ before, after: clamped });
                        return;
                      }
                      setMaxColours(clamped);
                      setMaxColoursTouched(true);
                      maxColoursBeforeEditRef.current = null;
                    }}
                  />
                </div>
                {/* No Shading choice (Delaney, 31 Dec 2026): the charting
                routes keep a picture's own shading in as few threads as it
                needs, so the choice changed almost nothing. Number of Colours
                is what sets how much shading there is room for. */}
              </div>

              <div className="text-xs italic text-muted-foreground">
                Brand: {threadBrand ?? "— choose in Step 01"} · Mesh: {meshCount} ·{" "}
                {canvasShape !== "rectangle" ? `${canvasShape} · ` : ""}
                {canvasDims.width > 0 ? len(canvasDims.width) : "?"} × {canvasDims.height > 0 ? len(canvasDims.height) : "?"}
              </div>

              <div className="space-y-2">
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                  Design preview
                </p>
                <div className="overflow-hidden rounded-md border border-border bg-secondary/40">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Live design preview"
                      className="block h-auto w-full"
                    />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center text-xs italic text-muted-foreground">
                      {isBuildingPreview
                        ? "Building preview…"
                        : "Add an image, text, monogram or border to see a preview."}
                    </div>
                  )}
                </div>
                <p className="text-[11px] italic text-muted-foreground">
                  This is exactly what will be sent to the chart.
                </p>
                {extraMotifs.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
                    <p className="text-xs text-muted-foreground">
                      {extraMotifs.length === 1
                        ? "Also on this design: 1 motif you placed on the chart."
                        : `Also on this design: ${extraMotifs.length} motifs you placed on the chart.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const gone = new Set(extraMotifs.map((m) => m.instanceId));
                        setPlacedMotifs((ms) => ms.filter((m) => !gone.has(m.instanceId)));
                        setOverlayOrder((o) => o.filter((k) => !gone.has(k)));
                      }}
                      className="rounded border border-border bg-background px-3 py-1 text-xs"
                    >
                      {extraMotifs.length === 1 ? "Remove it" : "Remove them"}
                    </button>
                  </div>
                )}
              </div>

              {fromSavedDesign && (
                <p className="text-center text-xs italic text-muted-foreground">
                  {savedDesignUnchanged
                    ? "This is the chart from your saved design. Change something in the design steps above to rebuild it."
                    : "You've changed the design steps. Rebuild the chart to use them."}
                </p>
              )}
              <Button
                onClick={() => (fromSavedDesign ? setConfirmRebuild(true) : void handleGenerateChart())}
                disabled={
                  isCharting ||
                  savedDesignUnchanged ||
                  !threadBrand ||
                  !(canvasDims.width > 0) ||
                  !(canvasDims.height > 0) ||
                  !(
                    imageMode === "none" ||
                    !!generatedImageUrl ||
                    // Brick artwork lives in brickSlots, not generatedImageUrl.
                    (canvasShape === "brick" && Object.values(brickSlots).some((v) => !!v?.url)) ||
                    !!textValue.trim() ||
                    initials.slice(0, monogramCount).some((v) => v) ||
                    borderStyle !== "none"
                  )
                }
                className="w-full"
              >
                {isCharting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Generating chart…
                  </>
                ) : fromSavedDesign ? (
                  "Rebuild chart from design"
                ) : (
                  "Generate Chart"
                )}
              </Button>

              <Dialog open={confirmRebuild} onOpenChange={setConfirmRebuild}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle className="font-serif">Rebuild the chart?</DialogTitle>
                    <DialogDescription>
                      The chart will be built again from your design steps. Anything you changed on
                      the chart itself, such as painting, fills or colour changes, will be replaced.
                      Your saved design isn't changed until you save again.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex flex-col gap-2 pt-2">
                    <Button
                      onClick={() => {
                        setConfirmRebuild(false);
                        setSavedChartKey(null);
                        void handleGenerateChart();
                      }}
                    >
                      Rebuild chart
                    </Button>
                    <Button variant="outline" onClick={() => setConfirmRebuild(false)}>
                      Keep my chart
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {chartError && (
                <p className="text-center text-sm text-destructive">{chartError}</p>
              )}

              <Dialog open={!!pendingColourChange} onOpenChange={(o) => {
                if (!o) {
                  if (pendingColourChange) setMaxColours(pendingColourChange.before);
                  setPendingColourChange(null);
                  maxColoursBeforeEditRef.current = null;
                }
              }}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle className="font-serif">Update number of colours?</DialogTitle>
                    <DialogDescription>
                      Changing the number of colours means regenerating the chart, which will lose
                      any manual edits you've made (paint, moves, fills, etc.) since it was last
                      generated. If you want more colour variety, it's best to decide that before
                      making manual changes.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex flex-col gap-2 pt-2">
                    <Button
                      onClick={() => {
                        if (pendingColourChange) {
                          setMaxColours(pendingColourChange.after);
                          setMaxColoursAuto(false);
                          setMaxColoursTouched(true);
                        }
                        setPendingColourChange(null);
                        maxColoursBeforeEditRef.current = null;
                      }}
                    >
                      Update now
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (pendingColourChange) setMaxColours(pendingColourChange.before);
                        setPendingColourChange(null);
                        maxColoursBeforeEditRef.current = null;
                      }}
                    >
                      Keep current colours
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              <Dialog open={!!detailWarning} onOpenChange={(o) => { if (!o) setDetailWarning(null); }}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle className="font-serif">
                      {detailWarning && !detailWarning.crowded
                        ? "The lettering is too small to read"
                        : "This picture needs a larger canvas"}
                    </DialogTitle>
                    <DialogDescription asChild>
                      <div className="space-y-3 pt-2 text-left">
                        {detailWarning?.crowded && (
                          <p>
                            At {meshCount} mesh on {len(canvasDims.width)} × {len(canvasDims.height)}, parts of
                            this picture are drawn closer together than the stitches can show, so some of its
                            smaller details would run together or be left out.
                          </p>
                        )}
                        {detailWarning?.letteringStitches && (
                          <p>
                            {detailWarning.crowded ? "Its lettering" : `At ${meshCount} mesh on ${len(canvasDims.width)} × ${len(canvasDims.height)}, the lettering`} would
                            be about {Math.max(1, Math.round(detailWarning.letteringStitches))} stitches tall. Capitals
                            need at least {MIN_LETTERING_STITCHES} to be read. You can also leave the words out of the
                            picture and add them with the Text &amp; Lettering step.
                          </p>
                        )}
                        {detailWarning && !detailWarning.larger && !detailWarning.finer && (
                          <p>
                            It would still be so on a much larger canvas. A simpler picture, or a closer crop,
                            will chart more cleanly.
                          </p>
                        )}
                      </div>
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex flex-col gap-2 pt-2">
                    {detailWarning?.larger && (
                      <Button onClick={() => takeCanvasAdvice(detailWarning.larger!)}>
                        Larger canvas: {adviceLabel(detailWarning.larger)}
                      </Button>
                    )}
                    {detailWarning?.finer && (
                      <Button variant={detailWarning.larger ? "outline" : "default"} onClick={() => takeCanvasAdvice(detailWarning.finer!)}>
                        Same size on {detailWarning.finer.mesh} mesh
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() => {
                        setDetailWarning(null);
                        setDetailAck(true);
                        setTimeout(() => { void handleGenerateChart(true); }, 0);
                      }}
                    >
                      Chart it anyway
                    </Button>
                    <Button variant="ghost" onClick={() => setDetailWarning(null)}>
                      Go back and adjust
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </div>

            <div className="mx-auto mt-10 max-w-5xl">
              {isCharting && (
                <div className="flex h-64 items-center justify-center rounded-md border border-dashed border-border">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              )}
              {addTextOpen && (
                      <div ref={addTextPanelRef} role="region" aria-label="Add text" className="mb-4 space-y-4 rounded-md border border-border bg-card p-4">
                        <div>
                          <p className="font-serif text-lg">Add text</p>
                          <p className="text-sm text-muted-foreground">
                            The words go on the chart as a motif you can move, resize and remove.
                          </p>
                        </div>
                        {(() => {
                          const gw = chartData?.width ?? 0, gh = chartData?.height ?? 0;
                          const layer = gw && gh ? addTextLayer(gw, gh) : null;
                          const fit = layer ? letterFit(layer, gw, gh) : null;
                          const tooBig = !!fit && (fit.needW > fit.haveW || fit.needH > fit.haveH);
                          const font = TEXT_FONTS.find((f) => f.id === addTextFont);
                          return (
                            <div className="space-y-4">
                              <div className="space-y-1.5">
                                <Label htmlFor="add-text-input">Text</Label>
                                <Input
                                  id="add-text-input"
                                  value={addTextValue}
                                  onChange={(e) => setAddTextValue(e.target.value)}
                                  placeholder="Type your words"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor="add-text-font">Font</Label>
                                <select
                                  id="add-text-font"
                                  value={addTextFont}
                                  onChange={(e) => setAddTextFont(e.target.value)}
                                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                >
                                  {TEXT_FONTS.map((f) => (
                                    <option key={f.id} value={f.id}>{f.label}</option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex flex-wrap gap-4">
                                <ColorPicker label="Thread Colour" palette={palette} selectedHex={addTextColor} onSelect={setAddTextColor} />
                                {font?.hand?.colours === 2 && (
                                  <ColorPicker label="Shadow Colour" palette={palette} selectedHex={addTextShadow} onSelect={setAddTextShadow} />
                                )}
                              </div>
                              {addTextValue.trim() && (
                                <div className="rounded-md border border-border bg-secondary/40 p-4 text-center">
                                  <GlyphPreview
                                    fontId={addTextFont === "default" ? null : addTextFont}
                                    sample={addTextValue}
                                    hex={addTextColor ?? "#2E3A59"}
                                    shadowHex={addTextShadow}
                                    maxPx={260}
                                    rotation={0}
                                  />
                                </div>
                              )}
                              {layer && (
                                <p className="text-[11px] italic text-muted-foreground">
                                  Will chart at {(layer.cells[0]?.length ?? 0) * layer.scale} × {layer.cells.length * layer.scale} stitches
                                  on a {gw} × {gh} chart.
                                </p>
                              )}
                              {fit && <LetterWarning fit={fit} insideBorder={false} what="This text" />}
                              {(tooBig || addTextFit !== "none") && (
                                <div className="space-y-1.5">
                                  <p className="text-[12px] font-medium">If the lettering doesn't fit</p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {([
                                      ["none", "Leave as it is"],
                                      ["shrink", "Shrink to fit"],
                                      ["wrap", "Carry on to the next line"],
                                    ] as const).map(([v, label]) => (
                                      <Button
                                        key={v}
                                        type="button"
                                        size="sm"
                                        variant={addTextFit === v ? "default" : "outline"}
                                        onClick={() => setAddTextFit(v)}
                                      >
                                        {label}
                                      </Button>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {!addTextColor && addTextValue.trim() && (
                                <p className="text-[11px] italic text-muted-foreground">Choose a thread colour to place the text.</p>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="outline" onClick={() => setAddTextOpen(false)}>Cancel</Button>
                          <Button
                            type="button"
                            onClick={handleAddTextToChart}
                            disabled={!addTextValue.trim() || !addTextColor || !chartData}
                          >
                            Place on chart
                          </Button>
                        </div>
                      </div>
                    )}
              {chartData && !isCharting && (
                <StitchChart
                  chart={chartData}
                  palette={palette}
                  onChange={(c) => {
                    if (chartModeRef.current === "select" || chartModeRef.current === "lasso") pickedSinceFoldRef.current = true;
                    restoreLayers(c);
                    if (carryFillNow(c)) return;
                    setChartData(c);
                  }}
                  canvasShape={canvasShape}
                  canvasWidthInches={canvasDims.width}
                  canvasHeightInches={canvasDims.height}
                  progress={progressGrid ?? undefined}
                  onProgressChange={setProgressGrid}
                  progressSaveState={currentDesignId ? progressSync.state : "unsaved"}
                  tileFillMotifName={tileFillMotif?.name ?? null}
                  onTileFillPickMotif={handleOpenMotifPicker}
                  onTileFillApply={(region, scale, layout) => handleTileFillApply(region, scale, layout)}
                  onTileFillRescale={handleTileFillRescale}
                  onTileFillUndo={handleTileFillUndo}
                  onMakeBackground={handleMakeBackground}
                  background={{ current: readBackground, blocked: backgroundBlocked, apply: handleApplyBackground }}
                  undoableChartRef={undoableChartRef}
                  onSaveAsMotif={handleSaveAsMotif}
                  onAddText={() => setAddTextOpen(true)}
                  traceSourceUrl={previewUrl}
                  placedMotifs={placedMotifs.map((m): PlacedMotifView => {
                    const rot = (m.rotation ?? 0) as Quarter;
                    const cells = rotateCells(placedMotifCells(m), rot);
                    const shrink = m.shrink ?? 1;
                    return {
                      id: m.instanceId,
                      name: m.name,
                      cells,
                      // Footprint of what is actually drawn (after rotation
                      // and any shrinking), so hit-testing matches.
                      width: cells[0]?.length ?? 0,
                      height: cells.length,
                      offset: m.offset,
                      scale: m.scale,
                      sizeStep: shrink > 1 ? 2 - shrink : m.scale,
                      keepBackground: !!m.keepBackground,
                      sizes: m.sizes ? sizeNames(m.sizes) : undefined,
                      size: m.size,
                    };
                  }).concat([...(lastLayersRef.current ?? [])]
                    .filter((l) => l.id === "text" || l.id === "mono")
                    .map((l) => {
                      const place = letterPlace[l.id as "text" | "mono"];
                      return {
                        id: l.id,
                        name: l.id === "text" ? `Lettering: ${textValue.trim().slice(0, 24)}` : `Monogram: ${initials.join("")}`,
                        cells: l.cells as string[][],
                        width: l.width,
                        height: l.height,
                        offset: { ...l.offset },
                        scale: l.scale,
                        sizeStep: place?.sizeStep ?? l.scale,
                        lettering: true,
                      };
                    }))
                    // Same order as drawn, so tapping picks what's on top.
                    .map((v, i, all) => ({ v, r: (lastLayersRef.current ?? []).findIndex((l) => overlayKey(l) === v.id), i, n: all.length }))
                    .sort((a, b) => (a.r < 0 ? 1e6 + a.i : a.r) - (b.r < 0 ? 1e6 + b.i : b.r))
                    .map((x) => x.v)}
                  motifSentinel={LAYER_SENTINEL}
                  onModeChange={setChartMode}
                  onMotifMove={movePlacedMotif}
                  onMotifRemove={removePlacedMotif}
                  onMotifReorder={reorderPlacedMotif}
                  onMotifFlatten={flattenPlacedMotif}
                  onMotifRotate={rotatePlacedMotif}
                  onMotifFlip={flipPlacedMotif}
                  onMotifsFlatten={flattenPlacedMotifs}
                  renderLetteringSettings={renderLetteringSettings}
                  onMotifResize={resizePlacedMotif}
                  onMotifSize={setPlacedMotifSize}
                  onMotifToggleBackground={toggleMotifBackground}

                  onAddMotifFromLibrary={handleOpenMotifLibrary}
                  insideBorder={chartInsideBorder}
                />

              )}
              {!chartData && !isCharting && (
                <PlaceholderPanel label="Stitch chart preview" />
              )}
            </div>

            <div className="mx-auto mt-8 flex max-w-5xl items-center justify-end">
              <Button
                onClick={() => setActiveTab("download")}
                disabled={!chartData}
              >
                Next
              </Button>
            </div>
          </TabsContent>

          {/* After the chart, its own page: the PDF and its options, printing
          at home and the threads to buy, then Save design and on to the
          finishing options (Delaney, 30 Dec 2026). */}
          <TabsContent value="download" className="mt-0">
            <SectionHeading
              eyebrow="Your chart"
              title="PDF & Threads"
              description="Download your chart, print it at home and see the threads to buy."
            />
            <div className="mx-auto mt-4 flex max-w-3xl flex-wrap justify-end gap-x-2 gap-y-2">
              {draftSaved && (
                <span className="text-xs text-muted-foreground animate-fade-in mr-2 self-center">
                  Draft saved ✓
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenMyDesigns}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                My Designs
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowResetDialog(true)}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                Start New Design
              </Button>
            </div>
            <div className="mx-auto mt-8 max-w-3xl space-y-6 rounded-md border border-border bg-card/60 p-6">
              {chartData && (
                <div>
                  <Button
                    onClick={handleDownloadPdf}
                    disabled={isBuildingPdf}
                    variant="outline"
                    className="border-primary/40 text-primary hover:bg-primary/10"
                  >
                    {isBuildingPdf ? "Preparing PDF…" : "Download chart (PDF)"}
                  </Button>
                  <p className="mt-2 text-xs italic text-muted-foreground">
                    Actual-size painting template, symbol chart and thread quantities, on A4.
                  </p>
                  <details className="mt-3 rounded-md border border-border bg-card p-3">
                    <summary className="cursor-pointer text-sm">Chart style</summary>
                    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      {([
                        ["large", "Large print (bigger squares and symbols)"],
                        ["boldGrid", "Bold grid lines"],
                        ["blackAndWhite", "Black and white symbols (saves ink)"],
                        ["outlinesOnly", "Add outline-only pages"],
                      ] as const).map(([k, label]) => (
                        <label key={k} className="flex items-center gap-2">
                          <Checkbox
                            checked={pdfStyle[k]}
                            onCheckedChange={(v) => setPdfStyle((s) => ({ ...s, [k]: !!v }))}
                            aria-label={label}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] italic text-muted-foreground">
                      Choose each colour's symbol in the chart's View panel. Outlines print on every chart page, with
                      their own key.
                    </p>
                  </details>
                  {/* For painters who paint the picture freehand rather than
                  square by square: the picture at actual size to go under the
                  canvas (Delaney, 27 Dec 2026). */}
                  <details className="mt-3 rounded-md border border-border bg-card p-3">
                    <summary className="cursor-pointer text-sm">For freehand canvas painters</summary>
                    <div className="mt-3 space-y-2 text-sm">
                      <label className={`flex items-center gap-2 ${hasPaintingPicture ? "" : "opacity-50"}`}>
                        <Checkbox
                          checked={pdfStyle.paintingPicture && hasPaintingPicture}
                          disabled={!hasPaintingPicture}
                          onCheckedChange={(v) => setPdfStyle((s) => ({ ...s, paintingPicture: !!v }))}
                          aria-label="Add your picture at actual size"
                        />
                        Add your picture at actual size
                      </label>
                      <p className="text-[11px] italic text-muted-foreground">
                        {"Adds your design as a picture, at exactly the size of your canvas, split across A4 pages, with every change you made on the chart drawn in. Print them at 100% (Actual size), tape them together and lay your canvas on top: the mesh is open, so you can see the picture through it and paint straight over it. A lightbox or a bright window helps."}
                      </p>
                    </div>
                  </details>
                  <details className="mt-3 rounded-md border border-border bg-card p-3">
                    <summary className="cursor-pointer text-sm">Selling this chart? Add your shop details</summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="pdf-shop-name" className="text-xs">Shop name</Label>
                        <Input id="pdf-shop-name" value={pdfShopName} onChange={(e) => setPdfShopName(e.target.value)} placeholder="Your shop" />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="pdf-shop-contact" className="text-xs">Website or Instagram</Label>
                        <Input id="pdf-shop-contact" value={pdfShopContact} onChange={(e) => setPdfShopContact(e.target.value)} placeholder="@yourshop" />
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] italic text-muted-foreground">
                      Printed on the cover and at the foot of every page with a copyright line. Choose a thread in the
                      shopping list below to add skeins per colour.
                    </p>
                  </details>
                  {printCal && (
                    <details className="mt-3 rounded-md border border-border bg-card p-3">
                      <summary className="cursor-pointer text-sm">Print on canvas with your own printer</summary>
                      <div className="mt-3 space-y-3 text-xs">
                        <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
                          <li>Download the alignment test and print it at Actual size on a scrap of the same canvas.</li>
                          <li>Check the lines sit on the threads edge to edge. If they drift, count the threads across and down 4 inches of canvas and enter them.</li>
                          <li>Measure the two printed 100 mm rulers and enter what you get.</li>
                          <li>Print the test again until it lines up, then download the print file.</li>
                        </ol>
                        <div className="grid grid-cols-2 gap-3">
                          {([
                            ["threadsAcross4in", "Threads across 4 in", 1],
                            ["threadsDown4in", "Threads down 4 in", 1],
                            ["ruler100X", "100 mm ruler across printed as (mm)", 0.1],
                            ["ruler100Y", "100 mm ruler down printed as (mm)", 0.1],
                            ["offsetXmm", "Nudge right (mm)", 0.1],
                            ["offsetYmm", "Nudge down (mm)", 0.1],
                          ] as const).map(([k, label, step]) => (
                            <div key={k} className="space-y-1">
                              <Label htmlFor={`cal-${k}`} className="text-xs">{label}</Label>
                              <Input
                                id={`cal-${k}`}
                                type="number"
                                step={step}
                                value={printCal[k]}
                                onChange={(e) => updatePrintCal({ [k]: Number(e.target.value) } as Partial<PrintCalibration>)}
                              />
                            </div>
                          ))}
                        </div>
                        {chartData && (() => {
                          const d = driftWithoutCorrection(printCal, chartData.width, chartData.height);
                          const worst = Math.max(d.x, d.y);
                          return worst >= 0.25 ? (
                            <p className="italic text-muted-foreground">
                              Without these corrections the far edge of this design would land about {worst.toFixed(1)} stitches out.
                            </p>
                          ) : null;
                        })()}
                        <label className="flex items-center gap-2">
                          <Checkbox checked={printSkipBackground} onCheckedChange={(v) => setPrintSkipBackground(!!v)} />
                          Leave the background unprinted (bare canvas)
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={handleAlignmentTest}>
                            Download alignment test
                          </Button>
                          <Button type="button" size="sm" onClick={handlePrintFile} disabled={!chartData}>
                            Download print file
                          </Button>
                          <Button type="button" size="sm" variant="ghost" onClick={() => updatePrintCal(defaultCalibration(meshCount))}>
                            Reset
                          </Button>
                        </div>
                        <p className="italic text-muted-foreground">
                          Settings are saved for {meshCount} mesh on this device. Each stitch's colour is centred on its thread crossing.
                        </p>
                      </div>
                    </details>
                  )}
                  {pdfError && <p className="mt-1 text-xs text-destructive">{pdfError}</p>}
                </div>
              )}
              {chartData && (
                <div>
                  <ThreadShoppingList
                    chart={chartData}
                    meshCount={meshCount}
                    threadBrand={threadBrand}
                    stash={stash}
                    onChoiceChange={setThreadChoice}
                  />
                </div>
              )}
              {!chartData && <PlaceholderPanel label="Make your stitch chart first" />}
            </div>
            <div className="mx-auto mt-8 flex max-w-3xl items-center justify-between gap-3">
              <Button
                variant="outline"
                onClick={handleOpenMyDesigns}
                disabled={!chartData}
                className="border-primary/40 text-primary hover:bg-primary/10"
              >
                Save design
              </Button>
              <Button
                onClick={() => setActiveTab("order")}
                disabled={!chartData}
              >
                Next
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="order" className="mt-0">
            <SectionHeading
              eyebrow="Checkout"
              title="Order your canvas"
              description="Review your design, choose finishing options, and place your order."
            />
            <div className="mx-auto mt-8 max-w-3xl space-y-6 rounded-lg border border-border bg-card p-6 shadow-sm">
              <div className="rounded-md border border-border bg-secondary/40 p-6">
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                  Order summary
                </p>
                <div className="mt-3 space-y-1 text-sm">
                  <p>
                    <span className="text-muted-foreground">Design:</span>{" "}
                    <span className="font-medium">{currentDesignName || "Unsaved design"}</span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">Thread brand:</span>{" "}
                    {brandLabel(threadBrand) || "—"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Shape:</span> {canvasShape}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Size:</span>{" "}
                    {canvasDims.width > 0 ? len(canvasDims.width) : "?"} × {canvasDims.height > 0 ? len(canvasDims.height) : "?"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Mesh:</span> {meshCount}
                  </p>
                </div>
                {!currentDesignId && (
                  <p className="mt-3 text-xs italic text-amber-700">
                    Save this design (use "Save design" on the PDF &amp; Threads page, or "My Designs") before placing an order.
                  </p>
                )}
              </div>

              {isPortrait && (
                <label className="flex items-start gap-3 rounded-md border border-border bg-secondary/40 px-4 py-3">
                  <Checkbox
                    checked={orderAcknowledged}
                    onCheckedChange={(v) => setOrderAcknowledged(v === true)}
                    className="mt-0.5"
                  />
                  <span className="text-sm leading-relaxed">
                    I understand that portraits of people are detailed and challenging to stitch, and that the finished chart is a hand-craftable interpretation rather than a photographic likeness.
                  </span>
                </label>
              )}

              {orderPlaced ? (
                <div className="rounded-md border border-primary/40 bg-primary/10 px-4 py-3 text-sm">
                  Order placed -- status: pending. We'll be in touch about next steps (online checkout
                  isn't wired up yet, so nothing has been charged).
                </div>
              ) : (
                <>
                  {orderError && <p className="text-sm text-destructive">{orderError}</p>}
                  <div className="flex justify-end">
                    <Button
                      onClick={handlePlaceOrder}
                      disabled={placingOrder || (isPortrait && !orderAcknowledged)}
                    >
                      {placingOrder ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Placing order…
                        </>
                      ) : (
                        "Place order"
                      )}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </main>

      <OrnamentFrame>
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-1 px-2 py-1 sm:px-8" style={{ color: IVORY }}>
          <LanariaMonogram color={IVORY} className="h-auto w-20 sm:w-24" />
          <span className="text-xs tracking-[0.15em]">EST. 2026</span>
        </div>
      </OrnamentFrame>

      <Dialog open={borderFitOpen && !!borderFit} onOpenChange={setBorderFitOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-serif">Adjust the canvas for a clean border?</DialogTitle>
            <DialogDescription>
              {borderLabel} only joins cleanly at certain sizes, so the pattern meets
              itself evenly at every corner. At{" "}
              {borderFit ? inches(canvasDims.width, canvasDims.height) : ""} it would sit
              about {borderFit ? Math.ceil(Math.max(borderFit.marginW, borderFit.marginH) / 2) : 0}{" "}
              stitches in from the edge. Choose a size where it fits exactly:
            </DialogDescription>
          </DialogHeader>
          {borderFitChoices}
          <Button variant="ghost" onClick={() => setBorderFitOpen(false)}>
            Keep {inches(canvasDims.width, canvasDims.height)}
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a new design?</DialogTitle>
            <DialogDescription>
              This will clear your current design — make sure you’ve saved or ordered it first if you want to keep it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowResetDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleStartNewDesign}>
              Start New Design
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} />
      <MyDesignsDialog
        open={myDesignsOpen}
        onOpenChange={setMyDesignsOpen}
        designs={myDesigns}
        loading={myDesignsLoading}
        currentDesignId={currentDesignId}
        currentDesignName={currentDesignName}
        currentDesignCategory={currentDesignCategory}
        onSave={(name, category) => saveDesign(name, false, category)}
        onSaveAsNew={(name, category) => saveDesign(name, true, category)}
        onLoad={loadDesign}
        onDelete={deleteDesignById}
        onSetCategory={setDesignCategory}
      />
      <MotifLibraryDialog
        open={motifLibraryOpen}
        onOpenChange={setMotifLibraryOpen}
        mine={motifsMine}
        preloaded={motifsPreloaded}
        loading={motifsLoading}
        error={motifsError}
        signedIn={!!user}
        onSignInClick={() => { setMotifLibraryOpen(false); setAuthModalOpen(true); }}
        onAddToChart={handleAddMotifToChart}
        onTileFillCanvas={handleTileFillCanvas}
        sentinel={LAYER_SENTINEL}
        palette={palette}
        disabledReason={!chartData ? "Generate a chart first." : null}
        canvas={chartData ? { width: chartData.width, height: chartData.height } : null}
        mesh={meshCount}
        pickMode={motifPickMode}
        onPick={handleMotifPicked}
      />
    </div>
  );
}

function LetterWarning({
  fit,
  insideBorder,
  what,
}: {
  fit: { needW: number; needH: number; haveW: number; haveH: number; touchesBorder: boolean };
  insideBorder: boolean;
  what: string;
}) {
  const where = insideBorder ? "the space inside the border" : "the canvas";
  if (fit.needW <= fit.haveW && fit.needH <= fit.haveH)
    return (
      <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-[12px] font-medium text-destructive">
        {what} runs into the border's corner pattern. Move it towards the middle, choose a smaller font, or let the
        lettering overlap the border.
      </p>
    );
  return (
    <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-[12px] font-medium text-destructive">
      {what} is too big for {where}: it needs {fit.needW} × {fit.needH} stitches and there are {fit.haveW} × {fit.haveH}.
      Choose a smaller font, use fewer letters, make the canvas larger
      {insideBorder ? ", let the lettering overlap the border" : ""}, or pick one of the options below.
    </p>
  );
}

function LettersOverBorderToggle({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between pt-1">
      <Label htmlFor={id} className="font-serif text-sm">
        Let lettering overlap the border
      </Label>
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(!!c)} />
    </div>
  );
}
