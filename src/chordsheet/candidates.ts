/**
 * Candidate segmentation (pure): connected blobs in a chord band are grouped into chord-symbol candidates, each a tight
 * horizontal cluster such as "D♭7sus", and each cluster is split into glyphs for the recogniser.
 */
import type { Box } from './types.ts';

export interface Blob {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly area: number;
  /** Row-major 0/1 mask of the bounding box. */
  readonly mask: Uint8Array;
}

/** Connected components (8-neighbourhood) of the ink inside `region`, in region-free page coordinates. */
export function labelBlobs(ink: Uint8Array, imgW: number, imgH: number, region: Box): Blob[] {
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(imgW, Math.ceil(region.x + region.w));
  const y1 = Math.min(imgH, Math.ceil(region.y + region.h));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return [];
  const labels = new Int32Array(w * h);
  const parent: number[] = [0];
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]!]!;
      a = parent[a]!;
    }
    return a;
  };
  let next = 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (ink[(y + y0) * imgW + x + x0] === 0) continue;
      const nb: number[] = [];
      if (x > 0 && labels[y * w + x - 1]) nb.push(labels[y * w + x - 1]!);
      if (y > 0) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w && labels[(y - 1) * w + xx]) nb.push(labels[(y - 1) * w + xx]!);
        }
      }
      if (nb.length === 0) {
        parent.push(next);
        labels[y * w + x] = next++;
      } else {
        let m = find(nb[0]!);
        for (const n of nb) m = Math.min(m, find(n));
        labels[y * w + x] = m;
        for (const n of nb) parent[find(n)] = m;
      }
    }
  }
  const boxes = new Map<number, { x0: number; y0: number; x1: number; y1: number; area: number }>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = labels[y * w + x]!;
      if (!l) continue;
      const r = find(l);
      labels[y * w + x] = r;
      const b = boxes.get(r);
      if (b) {
        if (x < b.x0) b.x0 = x;
        if (x > b.x1) b.x1 = x;
        if (y < b.y0) b.y0 = y;
        if (y > b.y1) b.y1 = y;
        b.area++;
      } else boxes.set(r, { x0: x, y0: y, x1: x, y1: y, area: 1 });
    }
  }
  const out: Blob[] = [];
  for (const [label, b] of boxes) {
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    const mask = new Uint8Array(bw * bh);
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (labels[y * w + x] === label) mask[(y - b.y0) * bw + x - b.x0] = 1;
    out.push({ x: b.x0 + x0, y: b.y0 + y0, w: bw, h: bh, area: b.area, mask });
  }
  return out.sort((a, b) => a.x - b.x);
}

export interface Candidate {
  readonly box: Box;
  /** Blobs of the cluster, left to right (before glyph merging). */
  readonly blobs: readonly Blob[];
}

export interface SegmentOptions {
  /** Staff line spacing in pixels: the unit all size limits are expressed in. */
  readonly spacing: number;
}

const overlap1d = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Filled, roundish and about one staff space tall: a notehead, not a letter. */
function isHeadLike(b: Blob, d: number): boolean {
  const fill = b.area / (b.w * b.h);
  return fill > 0.66 && b.w >= 1.15 * b.h && b.w <= 2 * b.h && b.h >= 0.55 * d && b.h < 1.5 * d;
}

/** Anchors are blobs that look like a letter or digit: tall enough, not a filled notehead, not a long line. */
function isAnchor(b: Blob, d: number): boolean {
  if (b.h < 0.72 * d || b.h > 2.2 * d || b.w > 4.5 * d) return false;
  return !isHeadLike(b, d);
}

/** Small marks that belong to a symbol when beside one: dots, hyphens, degree rings, x-height letters. */
function isAttachable(b: Blob, d: number): boolean {
  return b.w <= 2 * d && b.h <= 1.5 * d && b.w >= 2 && b.h >= 1 && b.area >= 3 && !isHeadLike(b, d);
}

/**
 * Candidates in one band (level frame). Blobs are chained left to right while the gap stays under 0.8 staff spaces and
 * they share the text line; a chain needs at least one letter-sized blob to count.
 */
export function segmentBand(blobs: readonly Blob[], opts: SegmentOptions): Candidate[] {
  const d = opts.spacing;
  const eligible = blobs.filter((b) => isAnchor(b, d) || isAttachable(b, d)).sort((a, b) => a.x - b.x);
  const chains: Blob[][] = [];
  const maxGap = 0.8 * d;
  const edge = (c: Blob[]): number => Math.max(...c.map((q) => q.x + q.w));
  for (const b of eligible) {
    // Join the chain whose right end is nearest and shares the text line; other blobs (a notehead below) may sit between.
    let best: Blob[] | null = null;
    for (const c of chains) {
      const gx = b.x - edge(c);
      if (gx > maxGap || (best && edge(c) <= edge(best))) continue;
      const top = Math.min(...c.map((q) => q.y));
      const bot = Math.max(...c.map((q) => q.y + q.h));
      const ov = isAnchor(b, d)
        ? overlap1d(top, bot, b.y, b.y + b.h) >= 0.5 * Math.min(bot - top, b.h)
        : overlap1d(top - 0.5 * d, bot + 0.3 * d, b.y, b.y + b.h) >= 0.7 * b.h;
      if (ov) best = c;
    }
    if (best) best.push(b);
    else chains.push([b]);
  }
  return chains
    .filter((c) => c.some((b) => isAnchor(b, d)))
    .map((c) => {
      const x0 = Math.min(...c.map((b) => b.x));
      const x1 = Math.max(...c.map((b) => b.x + b.w));
      const y0 = Math.min(...c.map((b) => b.y));
      const y1 = Math.max(...c.map((b) => b.y + b.h));
      return { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, blobs: c };
    });
}

/** A glyph: one blob, or several that belong together (the dot of an i, the pieces of a broken letter). */
export interface Glyph {
  readonly box: Box;
  readonly blobs: readonly Blob[];
}

/** Merges stacked blobs whose horizontal extents overlap (i and j dots, a split ø) into glyphs, left to right. */
export function mergeGlyphs(blobs: readonly Blob[]): Glyph[] {
  const sorted = [...blobs].sort((a, b) => a.x - b.x);
  const groups: Blob[][] = [];
  for (const b of sorted) {
    let placed = false;
    for (const g of groups) {
      const x0 = Math.min(...g.map((q) => q.x));
      const x1 = Math.max(...g.map((q) => q.x + q.w));
      const ov = overlap1d(x0, x1, b.x, b.x + b.w);
      const y0 = Math.min(...g.map((q) => q.y));
      const y1 = Math.max(...g.map((q) => q.y + q.h));
      const vgap = Math.max(y0 - (b.y + b.h), b.y - y1);
      const small = Math.min(b.w, x1 - x0);
      if (ov >= 0.6 * small && vgap <= Math.max(3, 0.35 * Math.max(b.h, y1 - y0)) && vgap >= -0.2 * (y1 - y0 + b.h)) {
        g.push(b);
        placed = true;
        break;
      }
    }
    if (!placed) groups.push([b]);
  }
  return groups
    .map((g) => {
      const x0 = Math.min(...g.map((q) => q.x));
      const x1 = Math.max(...g.map((q) => q.x + q.w));
      const y0 = Math.min(...g.map((q) => q.y));
      const y1 = Math.max(...g.map((q) => q.y + q.h));
      return { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, blobs: g };
    })
    .sort((a, b) => a.box.x - b.box.x);
}

/**
 * Cuts blobs that are too wide to be one glyph (two or three glyphs touching after blur, ink spread or tight spacing) at
 * a valley: the column with the least ink, and only if it carries under 30% of the blob's busiest column. The first blob
 * of a symbol is held to a tighter width, because a root letter that touches its flat or sharp sign is the common case.
 * `cap` is the capital height of the page's chord font. Pieces are cut again while they are still too wide.
 */
export function splitTouching(blobs: readonly Blob[], cap: number): Blob[] {
  const out: Blob[] = [];
  blobs.forEach((b, i) => out.push(...cut(b, cap, i === 0 ? 1.12 : 1.5, 0)));
  return out;
}

function cut(b: Blob, cap: number, limit: number, depth: number): Blob[] {
  if (b.w <= limit * cap || b.h < 0.5 * cap || depth >= 3) return [b];
  const cols = new Float32Array(b.w);
  let max = 0;
  for (let x = 0; x < b.w; x++) {
    for (let y = 0; y < b.h; y++) cols[x]! += b.mask[y * b.w + x]!;
    if (cols[x]! > max) max = cols[x]!;
  }
  const lo = Math.max(2, Math.floor(0.3 * cap));
  let best = -1;
  for (let x = lo; x <= b.w - lo; x++) if (best < 0 || cols[x]! < cols[best]! || (cols[x]! === cols[best]! && Math.abs(x - b.w / 2) < Math.abs(best - b.w / 2))) best = x;
  if (best < 0 || cols[best]! > 0.3 * max) return [b];
  const piece = (x0: number, x1: number): Blob | null => {
    let y0 = b.h;
    let y1 = -1;
    let area = 0;
    for (let y = 0; y < b.h; y++) {
      for (let x = x0; x < x1; x++) {
        if (b.mask[y * b.w + x] === 1) {
          area++;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (area === 0) return null;
    const w = x1 - x0;
    const h = y1 - y0 + 1;
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = b.mask[(y + y0) * b.w + x + x0]!;
    return { x: b.x + x0, y: b.y + y0, w, h, area, mask };
  };
  const left = piece(0, best);
  const right = piece(best, b.w);
  return [...(left ? cut(left, cap, 1.5, depth + 1) : []), ...(right ? cut(right, cap, 1.5, depth + 1) : [])];
}
