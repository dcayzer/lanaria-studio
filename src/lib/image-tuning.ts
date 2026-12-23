// Brightness, saturation and contrast applied to the pixels themselves.
//
// The canvas `filter` property does the same job in Chrome, but Safari (every
// browser on an iPhone or iPad) ignores it, so on a phone the tuning showed
// on the picture (an <img> with a CSS filter) but never reached the design
// preview or the chart. Working on the pixels gives the same result on every
// device. The maths follows the CSS filter functions, in this order:
// brightness, then saturate, then contrast.

export type Tuning = { brightness: number; saturation: number; contrast: number };

/** "brightness(110%) saturate(150%) contrast(100%)" -> numbers; null if absent. */
export function parseTuning(filter: string | undefined | null): Tuning | null {
  if (!filter) return null;
  const n = (name: string) => {
    const m = filter.match(new RegExp(`${name}\\(([\\d.]+)%\\)`));
    return m ? parseFloat(m[1]) : 100;
  };
  const t = { brightness: n("brightness"), saturation: n("saturate"), contrast: n("contrast") };
  return t.brightness === 100 && t.saturation === 100 && t.contrast === 100 ? null : t;
}

/** Applies the tuning to RGBA pixels in place (alpha untouched). */
export function tunePixels(d: Uint8ClampedArray, t: Tuning): void {
  const b = t.brightness / 100, s = t.saturation / 100, c = t.contrast / 100;
  const m = [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ];
  const off = 255 * (0.5 - 0.5 * c);
  for (let i = 0; i < d.length; i += 4) {
    let r = Math.min(255, d[i] * b), g = Math.min(255, d[i + 1] * b), bl = Math.min(255, d[i + 2] * b);
    const r2 = Math.min(255, Math.max(0, m[0] * r + m[1] * g + m[2] * bl));
    const g2 = Math.min(255, Math.max(0, m[3] * r + m[4] * g + m[5] * bl));
    const b2 = Math.min(255, Math.max(0, m[6] * r + m[7] * g + m[8] * bl));
    d[i] = r2 * c + off;
    d[i + 1] = g2 * c + off;
    d[i + 2] = b2 * c + off;
  }
}

/** Applies the tuning to everything already drawn on a canvas. */
export function tuneCanvas(canvas: HTMLCanvasElement, t: Tuning): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  tunePixels(img.data, t);
  ctx.putImageData(img, 0, 0);
}

/** A tuned copy of an image at its own size, to draw in its place. */
export function tunedCopy(img: HTMLImageElement, t: Tuning): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth || 1024;
  c.height = img.naturalHeight || 1024;
  c.getContext("2d")?.drawImage(img, 0, 0);
  tuneCanvas(c, t);
  return c;
}
