// The small part of ImageScript the chart engine uses, in plain JavaScript so
// it runs on Cloudflare Workers (ImageScript's npm build needs Node's file
// system and native code). Same pixel layout and the same 1-based
// getPixelAt/setPixelAt, so the engine runs unchanged.

import { decode as decodePng, encode as encodePng, convertIndexedToRgb } from "fast-png";
import jpeg from "jpeg-js";

export class Image {
  width: number;
  height: number;
  bitmap: Uint8ClampedArray;

  constructor(width: number, height: number, bitmap?: Uint8ClampedArray) {
    this.width = width;
    this.height = height;
    this.bitmap = bitmap ?? new Uint8ClampedArray(width * height * 4);
  }

  /** RGBA packed as 0xRRGGBBAA, 1-based coordinates (as ImageScript). */
  getPixelAt(x: number, y: number): number {
    const i = ((y - 1) * this.width + (x - 1)) * 4, b = this.bitmap;
    return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  }

  setPixelAt(x: number, y: number, c: number): this {
    const i = ((y - 1) * this.width + (x - 1)) * 4, b = this.bitmap;
    b[i] = (c >>> 24) & 0xff; b[i + 1] = (c >>> 16) & 0xff; b[i + 2] = (c >>> 8) & 0xff; b[i + 3] = c & 0xff;
    return this;
  }

  fill(c: number): this {
    const r = (c >>> 24) & 0xff, g = (c >>> 16) & 0xff, bl = (c >>> 8) & 0xff, a = c & 0xff, b = this.bitmap;
    for (let i = 0; i < b.length; i += 4) { b[i] = r; b[i + 1] = g; b[i + 2] = bl; b[i + 3] = a; }
    return this;
  }

  clone(): Image {
    return new Image(this.width, this.height, new Uint8ClampedArray(this.bitmap));
  }

  /** Source-over: draws `src` with its top-left at (x, y), 0-based. */
  composite(src: Image, x = 0, y = 0): this {
    const d = this.bitmap, s = src.bitmap;
    for (let sy = 0; sy < src.height; sy++) {
      const ty = sy + y;
      if (ty < 0 || ty >= this.height) continue;
      for (let sx = 0; sx < src.width; sx++) {
        const tx = sx + x;
        if (tx < 0 || tx >= this.width) continue;
        const si = (sy * src.width + sx) * 4, di = (ty * this.width + tx) * 4;
        const a = s[si + 3] / 255;
        if (a >= 1) { d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = 255; continue; }
        const da = d[di + 3] / 255, oa = a + da * (1 - a);
        for (let k = 0; k < 3; k++) d[di + k] = oa ? (s[si + k] * a + d[di + k] * da * (1 - a)) / oa : 0;
        d[di + 3] = oa * 255;
      }
    }
    return this;
  }

  /** Area-average resize; used only to make a small copy for the eye check. */
  resize(w: number, h: number): this {
    const out = new Uint8ClampedArray(w * h * 4), b = this.bitmap;
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor((y * this.height) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * this.height) / h));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor((x * this.width) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * this.width) / w));
        let r = 0, g = 0, bl = 0, a = 0, n = 0;
        for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
          const i = (sy * this.width + sx) * 4; r += b[i]; g += b[i + 1]; bl += b[i + 2]; a += b[i + 3]; n++;
        }
        const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = bl / n; out[o + 3] = a / n;
      }
    }
    this.width = w; this.height = h; this.bitmap = out;
    return this;
  }

  async encode(): Promise<Uint8Array> {
    return encodePng({ width: this.width, height: this.height, data: new Uint8Array(this.bitmap.buffer), channels: 4, depth: 8 });
  }
}

function pngToImage(bytes: Uint8Array): Image {
  const p = decodePng(bytes);
  let data = p.data as Uint8Array | Uint16Array;
  let channels = p.channels;
  if (p.palette) { data = convertIndexedToRgb(p); channels = p.palette[0].length; }
  const n = p.width * p.height, out = new Uint8ClampedArray(n * 4);
  const scale = p.depth === 16 ? 1 / 257 : p.depth < 8 && !p.palette ? 255 / ((1 << p.depth) - 1) : 1;
  for (let i = 0; i < n; i++) {
    const v = (k: number) => data[i * channels + k] * scale;
    if (channels === 1) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v(0); out[i * 4 + 3] = 255; }
    else if (channels === 2) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v(0); out[i * 4 + 3] = v(1); }
    else { out[i * 4] = v(0); out[i * 4 + 1] = v(1); out[i * 4 + 2] = v(2); out[i * 4 + 3] = channels === 4 ? v(3) : 255; }
  }
  return new Image(p.width, p.height, out);
}

export async function decode(bytes: Uint8Array): Promise<Image> {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return pngToImage(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const j = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 100 });
    return new Image(j.width, j.height, new Uint8ClampedArray(j.data.buffer, j.data.byteOffset, j.data.length));
  }
  throw new Error("Unsupported image format (PNG or JPEG only)");
}
