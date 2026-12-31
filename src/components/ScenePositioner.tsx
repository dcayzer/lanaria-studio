// A scene in its canvas shape: shown as it will be stitched, and, when
// editable, moved and enlarged by the stitcher (Delaney, 31 Dec 2026: let the
// user choose the part and size of the scene).
//
// The picture is cut to the shape's outline, as on the chart. While it is
// being dragged or resized, the part outside the outline shows faintly, so
// the stitcher can see what they are moving in; it goes when they let go.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import type { CanvasShape } from "@/lib/canvasShapes";
import {
  areaAspect, placedSource, placeFor, SCENE_MAX_ZOOM, sceneMaskSvg, sceneOutlinePx,
  type NormRect, type ScenePlace,
} from "@/lib/scene-area";

interface Props {
  imageUrl: string;
  alt: string;
  filter?: string;
  shape: CanvasShape;
  widthIn: number;
  heightIn: number;
  mesh: number;
  /** The scene's area on the canvas (scene-area.ts). */
  area: NormRect;
  place: ScenePlace | null;
  /** Given only when the stitcher may move and resize the scene. */
  onPlaceChange?: (p: ScenePlace | null) => void;
}

/** The scene inside a box covering its area: the part shown, cut to the outline. */
export function SceneInArea({
  imageUrl, alt, filter, shape, widthIn, heightIn, mesh, area, place, ghost = false,
}: Omit<Props, "onPlaceChange"> & { ghost?: boolean }) {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => { setNat(null); }, [imageUrl]);
  const aspect = areaAspect(area, widthIn, heightIn);
  const mask = sceneMaskSvg(shape, widthIn, heightIn, mesh, area);
  const masked: CSSProperties = mask
    ? { maskImage: mask, WebkitMaskImage: mask, maskSize: "100% 100%", WebkitMaskSize: "100% 100%", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat" }
    : {};
  const s = nat ? placedSource(nat.w, nat.h, aspect, place) : null;
  const imgStyle: CSSProperties = s && nat
    ? {
      position: "absolute",
      width: `${(nat.w / s.sw) * 100}%`,
      height: `${(nat.h / s.sh) * 100}%`,
      left: `${(-s.sx / s.sw) * 100}%`,
      top: `${(-s.sy / s.sh) * 100}%`,
      maxWidth: "none",
      filter: filter || "none",
    }
    : { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", filter: filter || "none" };
  const box: CSSProperties = {
    position: "absolute",
    left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.w * 100}%`, height: `${area.h * 100}%`,
  };
  const img = (extra: CSSProperties, a: string) => (
    <img
      src={imageUrl}
      alt={a}
      draggable={false}
      onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
      style={{ ...imgStyle, ...extra, userSelect: "none", pointerEvents: "none" }}
    />
  );
  return (
    <>
      {ghost && <div style={box}>{img({ opacity: 0.3 }, "")}</div>}
      <div style={{ ...box, overflow: "hidden", ...masked }}>{img({}, alt)}</div>
    </>
  );
}

/** The canvas with its scene, and the controls to move and enlarge it. */
export function ScenePositioner({
  imageUrl, alt, filter, shape, widthIn, heightIn, mesh, area, place, onPlaceChange,
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [moving, setMoving] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ place: ScenePlace; pts: { x: number; y: number }[] } | null>(null);
  const aspect = areaAspect(area, widthIn, heightIn);
  const canvasAspect = widthIn / Math.max(1e-6, heightIn);

  useEffect(() => {
    setNat(null);
    const im = new Image();
    im.onload = () => setNat({ w: im.naturalWidth, h: im.naturalHeight });
    im.src = imageUrl;
  }, [imageUrl]);

  const current = (): ScenePlace => {
    if (place) return place;
    if (!nat) return { zoom: 1, cx: 0.5, cy: 0.5 };
    const s = placedSource(nat.w, nat.h, aspect, null);
    return { zoom: 1, cx: (s.sx + s.sw / 2) / nat.w, cy: (s.sy + s.sh / 2) / nat.h };
  };

  const set = (zoom: number, cx: number, cy: number) => {
    if (!nat || !onPlaceChange) return;
    onPlaceChange(placeFor(nat.w, nat.h, aspect, zoom, cx, cy));
  };

  // A drag of the scene's own area by (dx, dy) of the frame's pixels moves
  // the part shown the opposite way, by the same share of it.
  const areaPx = () => {
    const r = frame.current?.getBoundingClientRect();
    return r ? { w: r.width * area.w, h: r.height * area.h } : null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!onPlaceChange || !nat) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    start.current = { place: current(), pts: [...pointers.current.values()] };
    setMoving(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !start.current || !nat) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const a = areaPx();
    if (!a) return;
    const p0 = start.current.place;
    const s0 = placedSource(nat.w, nat.h, aspect, p0);
    if (pts.length >= 2 && start.current.pts.length >= 2) {
      // Pinch: the size changes by how far the fingers have spread.
      const d = (q: { x: number; y: number }[]) => Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y);
      const k = d(pts) / Math.max(1, d(start.current.pts));
      set(p0.zoom * k, p0.cx, p0.cy);
    } else if (pts.length === 1 && start.current.pts.length === 1) {
      const dx = pts[0].x - start.current.pts[0].x, dy = pts[0].y - start.current.pts[0].y;
      set(p0.zoom, p0.cx - ((dx / a.w) * s0.sw) / nat.w, p0.cy - ((dy / a.h) * s0.sh) / nat.h);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    // Carry on from where the remaining finger is.
    start.current = pointers.current.size ? { place: current(), pts: [...pointers.current.values()] } : null;
    if (!pointers.current.size) setMoving(false);
  };
  // A trackpad pinch arrives as a wheel with the control key held; a plain
  // wheel is left to scroll the page.
  useEffect(() => {
    const el = frame.current;
    if (!el || !onPlaceChange) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const p = current();
      set(p.zoom * Math.exp(-e.deltaY / 200), p.cx, p.cy);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });

  const outline = sceneOutlinePx(shape, widthIn, heightIn, mesh, { x: 0, y: 0, w: 1, h: 1 }, 1000, 1000 / canvasAspect);
  const zoom = place?.zoom ?? 1;

  return (
    <div className="space-y-3">
      <div
        ref={frame}
        className="relative mx-auto overflow-hidden rounded-md border-2 border-border bg-white"
        style={{
          aspectRatio: `${canvasAspect}`, maxWidth: 480,
          touchAction: onPlaceChange ? "none" : undefined,
          cursor: onPlaceChange ? (moving ? "grabbing" : "grab") : undefined,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <SceneInArea
          imageUrl={imageUrl} alt={alt} filter={filter} shape={shape} widthIn={widthIn} heightIn={heightIn}
          mesh={mesh} area={area} place={place} ghost={moving}
        />
        {outline && (
          <svg
            viewBox={`0 0 1000 ${1000 / canvasAspect}`}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <path
              d={outline.points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("") + "Z"}
              fill="none" stroke="#3B4F35" strokeWidth={1.5} vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
      </div>
      {onPlaceChange && (
        <div className="mx-auto max-w-[480px] space-y-2">
          <div className="flex items-center gap-3">
            <span className="w-10 shrink-0 font-serif text-sm">Size</span>
            <Slider
              min={100} max={SCENE_MAX_ZOOM * 100} step={5}
              value={[Math.round(zoom * 100)]}
              onValueChange={([v]) => { const p = current(); set(v / 100, p.cx, p.cy); }}
              aria-label="Scene size"
            />
            <span className="w-12 shrink-0 text-right text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs italic text-muted-foreground">
              Drag the scene to choose the part shown. Pinch, or use Size, to enlarge it. At 100% it fills the shape as it was painted.
            </p>
            <Button type="button" variant="outline" size="sm" disabled={!place} onClick={() => onPlaceChange(null)}>
              Reset
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
