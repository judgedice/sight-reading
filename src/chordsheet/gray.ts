/** Pixel helpers shared by the layout and candidate stages. Pure; works on Uint8 arrays in Node and in a worker. */
import type { GrayImage } from './types.ts';

/** Ink mask: 1 where the local brightness is clearly below its neighbourhood (adaptive threshold). */
export function binarize(img: GrayImage, radius = 0, ratio = 0.8): Uint8Array {
  const { width: w, height: h, data } = img;
  const r = radius > 0 ? radius : Math.max(12, Math.round(Math.min(w, h) / 70));
  // Integral image in Uint32: 255 * w * h stays under 2^32 for photos up to about 16 MP.
  const sw = w + 1;
  const integral = new Uint32Array(sw * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x]!;
      integral[(y + 1) * sw + x + 1] = integral[y * sw + x + 1]! + row;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * sw + x1]! - integral[y0 * sw + x1]! - integral[y1 * sw + x0]! + integral[y0 * sw + x0]!;
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const v = data[y * w + x]!;
      // The absolute guard keeps flat dark areas (a photographed table edge) and faint show-through out.
      out[y * w + x] = v < mean * ratio && v < 190 ? 1 : 0;
    }
  }
  return out;
}

/** Bilinear rotation about the image centre by `radians` (positive turns the content clockwise). Fills with white. */
export function rotateGray(img: GrayImage, radians: number): GrayImage {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h).fill(255);
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Inverse map: the destination pixel came from the source rotated the other way.
      const dx = x - cx;
      const dy = y - cy;
      const sx = c * dx + s * dy + cx;
      const sy = -s * dx + c * dy + cy;
      if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) continue;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(h - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const a = data[y0 * w + x0]!;
      const b = data[y0 * w + x1]!;
      const d = data[y1 * w + x0]!;
      const e = data[y1 * w + x1]!;
      out[y * w + x] = Math.round(a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + d * (1 - fx) * fy + e * fx * fy);
    }
  }
  return { width: w, height: h, data: out };
}

/** Maps a point of the rotated image back to the original (inverse of `rotateGray`). */
export function unrotatePoint(x: number, y: number, w: number, h: number, radians: number): { x: number; y: number } {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const dx = x - cx;
  const dy = y - cy;
  // rotateGray reads the source at R(-radians) * (dest - centre) + centre; this is the same map, applied to a point.
  return { x: c * dx + s * dy + cx, y: -s * dx + c * dy + cy };
}

/** Area-average downscale by an integer-free factor, for the glyph classifier and for resizing big photos. */
export function resizeGray(img: GrayImage, outW: number, outH: number): GrayImage {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(outW * outH);
  const sx = w / outW;
  const sy = h / outH;
  for (let y = 0; y < outH; y++) {
    const y0 = y * sy;
    const y1 = Math.min(h, (y + 1) * sy);
    for (let x = 0; x < outW; x++) {
      const x0 = x * sx;
      const x1 = Math.min(w, (x + 1) * sx);
      let acc = 0;
      let wt = 0;
      for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
        const wy = Math.min(yy + 1, y1) - Math.max(yy, y0);
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
          const wx = Math.min(xx + 1, x1) - Math.max(xx, x0);
          const ww = wx * wy;
          acc += data[yy * w + xx]! * ww;
          wt += ww;
        }
      }
      out[y * outW + x] = wt > 0 ? Math.round(acc / wt) : 255;
    }
  }
  return { width: outW, height: outH, data: out };
}

/** Luminance of RGBA pixels (the usual 0.299 / 0.587 / 0.114 weights); transparent pixels count as white paper. */
export function rgbaToGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const a = rgba[i * 4 + 3]! / 255;
    const y = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
    out[i] = Math.round(y * a + 255 * (1 - a));
  }
  return out;
}
