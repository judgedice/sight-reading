/**
 * Glyph features for the chord alphabet classifier (pure). One glyph becomes a fixed-length vector: its shape stretched
 * onto a small grid, plus a few numbers that say how big and how high it sits on the text line.
 */
import type { Blob, Glyph } from './candidates.ts';

export const GRID_W = 14;
export const GRID_H = 18;
export const FEATURE_LENGTH = GRID_W * GRID_H + 5;

/** The text line a glyph sits on, in pixels: the height of a capital letter and the y of the baseline. */
export interface TextLine {
  readonly capHeight: number;
  readonly baseline: number;
}

/** Rasterises the blobs of one glyph into a single mask over their joint bounding box. */
export function glyphMask(g: Glyph): { mask: Uint8Array; w: number; h: number } {
  const w = g.box.w;
  const h = g.box.h;
  const mask = new Uint8Array(w * h);
  for (const b of g.blobs) {
    for (let y = 0; y < b.h; y++) {
      for (let x = 0; x < b.w; x++) {
        if (b.mask[y * b.w + x] === 1) mask[(y + b.y - g.box.y) * w + (x + b.x - g.box.x)] = 1;
      }
    }
  }
  return { mask, w, h };
}

/** Feature vector of one glyph on a known text line. */
export function glyphFeatures(g: Glyph, line: TextLine): Float32Array {
  const { mask, w, h } = glyphMask(g);
  const f = new Float32Array(FEATURE_LENGTH);
  // Area-averaged stretch onto the grid.
  let ink = 0;
  for (let gy = 0; gy < GRID_H; gy++) {
    const y0 = (gy * h) / GRID_H;
    const y1 = ((gy + 1) * h) / GRID_H;
    for (let gx = 0; gx < GRID_W; gx++) {
      const x0 = (gx * w) / GRID_W;
      const x1 = ((gx + 1) * w) / GRID_W;
      let acc = 0;
      let wt = 0;
      for (let y = Math.floor(y0); y < Math.min(h, Math.ceil(y1)); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.min(w, Math.ceil(x1)); x++) {
          const wx = Math.min(x + 1, x1) - Math.max(x, x0);
          acc += mask[y * w + x]! * wx * wy;
          wt += wx * wy;
        }
      }
      const v = wt > 0 ? acc / wt : 0;
      f[gy * GRID_W + gx] = v;
      ink += v;
    }
  }
  const cap = Math.max(1, line.capHeight);
  const n = GRID_W * GRID_H;
  f[n] = Math.max(-2, Math.min(2, Math.log(w / h))) * 0.5;
  f[n + 1] = Math.min(2, h / cap);
  f[n + 2] = Math.max(-1, Math.min(2, (line.baseline - g.box.y) / cap)); // top above the baseline, in capitals
  f[n + 3] = Math.max(-1, Math.min(2, (line.baseline - (g.box.y + g.box.h)) / cap)); // bottom above the baseline
  f[n + 4] = ink / n;
  return f;
}

/**
 * The text line of a run of glyphs. `pageCap` is the page-wide capital height (see `estimatePageCap`); the baseline is
 * the median bottom of the glyphs that are at least 0.6 capitals tall, so hyphens, dots and rings do not pull it up.
 */
export function textLine(glyphs: readonly Glyph[], pageCap: number): TextLine {
  const tall = glyphs.filter((g) => g.box.h >= 0.6 * pageCap);
  const pool = tall.length > 0 ? tall : glyphs;
  const bottoms = pool.map((g) => g.box.y + g.box.h).sort((a, b) => a - b);
  return { capHeight: pageCap, baseline: bottoms[Math.floor(bottoms.length / 2)]! };
}

/**
 * Page-wide capital height: the most common height among the first blobs of the candidates (the first symbol of a chord is
 * a capital letter). Tall noise such as stems falls outside the histogram's peak.
 */
export function estimatePageCap(candidates: readonly { blobs: readonly Blob[] }[], spacing: number): number {
  const heights = candidates.map((c) => c.blobs[0]!.h).filter((h) => h >= 0.6 * spacing && h <= 2.2 * spacing);
  if (heights.length === 0) return 1.2 * spacing;
  const bin = Math.max(1, Math.round(spacing / 16));
  const hist = new Map<number, number>();
  for (const h of heights) hist.set(Math.round(h / bin), (hist.get(Math.round(h / bin)) ?? 0) + 1);
  let bestK = 0;
  let bestV = -1;
  for (const [k, v] of hist) {
    const score = v + 0.5 * ((hist.get(k - 1) ?? 0) + (hist.get(k + 1) ?? 0));
    if (score > bestV) ((bestV = score), (bestK = k));
  }
  const near = heights.filter((h) => Math.abs(h / bin - bestK) <= 1.5);
  return near.reduce((a, h) => a + h, 0) / near.length;
}
