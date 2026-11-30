/**
 * Layout analysis on the grey page (pure): skew estimate, staff systems, barlines and the chord band above each staff.
 * All numbers inside this file work in the deskewed frame; `analyseLayout` maps the output back to page pixels.
 */
import { binarize, rotateGray, unrotatePoint } from './gray.ts';
import type { Box, GrayImage, Point, SystemGeometry } from './types.ts';

export interface RawStaff {
  /** y of the five staff lines (deskewed frame), top first. */
  readonly ys: readonly number[];
  readonly spacing: number;
  readonly xMin: number;
  readonly xMax: number;
  /** Mean line thickness in pixels. */
  readonly thickness: number;
}

export interface LayoutResult {
  /** The page rotated so the staff lines are level: what the later stages read. */
  readonly level: GrayImage;
  /** Ink mask of `level`. */
  readonly ink: Uint8Array;
  /** Correction applied, in radians (rotation of `level` relative to the original). */
  readonly correction: number;
  readonly skewDegrees: number;
  readonly staves: readonly RawStaff[];
  /** Per staff: bar boundary x positions and the chord band, in the level frame. */
  readonly bars: readonly (readonly number[])[];
  readonly bands: readonly Box[];
}

interface Runs {
  rowScore: Float64Array;
  rowMin: Int32Array;
  rowMax: Int32Array;
}

function horizontalRuns(ink: Uint8Array, w: number, h: number, minRun: number): Runs {
  const rowScore = new Float64Array(h);
  const rowMin = new Int32Array(h).fill(w);
  const rowMax = new Int32Array(h).fill(-1);
  for (let y = 0; y < h; y++) {
    let x = 0;
    const o = y * w;
    while (x < w) {
      if (ink[o + x] === 0) {
        x++;
        continue;
      }
      let e = x;
      while (e < w && ink[o + e] === 1) e++;
      if (e - x >= minRun) {
        rowScore[y]! += e - x;
        if (x < rowMin[y]!) rowMin[y] = x;
        if (e - 1 > rowMax[y]!) rowMax[y] = e - 1;
      }
      x = e;
    }
  }
  return { rowScore, rowMin, rowMax };
}

/** Skew in radians: the angle phi such that rotating the page by -phi makes the long horizontal strokes level. */
export function estimateSkew(ink: Uint8Array, w: number, h: number): number {
  const minRun = Math.max(20, Math.round(w * 0.012));
  const xs: number[] = [];
  const ys: number[] = [];
  const step = Math.max(4, Math.round(w / 400));
  for (let y = 0; y < h; y++) {
    let x = 0;
    const o = y * w;
    while (x < w) {
      if (ink[o + x] === 0) {
        x++;
        continue;
      }
      let e = x;
      while (e < w && ink[o + e] === 1) e++;
      if (e - x >= minRun) {
        for (let k = x; k < e; k += step) {
          xs.push(k);
          ys.push(y);
        }
      }
      x = e;
    }
  }
  if (xs.length < 50) return 0;
  const n = xs.length;
  const offset = Math.ceil(w * 0.2) + 2;
  const bins = new Float64Array(h + 2 * offset);
  const score = (phi: number): number => {
    bins.fill(0);
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    for (let i = 0; i < n; i++) bins[Math.round(ys[i]! * c - xs[i]! * s) + offset]! += 1;
    let acc = 0;
    for (let i = 0; i < bins.length; i++) acc += bins[i]! * bins[i]!;
    return acc;
  };
  const deg = Math.PI / 180;
  let best = 0;
  let bestScore = -1;
  for (let a = -8; a <= 8.0001; a += 0.25) {
    const sc = score(a * deg);
    if (sc > bestScore) {
      bestScore = sc;
      best = a;
    }
  }
  const coarse = best;
  for (let a = coarse - 0.25; a <= coarse + 0.2501; a += 0.025) {
    const sc = score(a * deg);
    if (sc > bestScore) {
      bestScore = sc;
      best = a;
    }
  }
  return best * deg;
}

/** Finds the staves in a level ink mask: five long horizontal lines at nearly equal distances. */
export function detectStaves(ink: Uint8Array, w: number, h: number): RawStaff[] {
  const minRun = Math.max(24, Math.round(w * 0.02));
  const { rowScore, rowMin, rowMax } = horizontalRuns(ink, w, h, minRun);
  const floor = w * 0.15;
  interface Line {
    y: number;
    score: number;
    thick: number;
    xMin: number;
    xMax: number;
  }
  const lines: Line[] = [];
  let y = 0;
  while (y < h) {
    if (rowScore[y]! < floor) {
      y++;
      continue;
    }
    let e = y;
    let gap = 0;
    let last = y;
    while (e < h && gap <= 3) {
      if (rowScore[e]! >= floor) {
        last = e;
        gap = 0;
      } else gap++;
      e++;
    }
    let sw = 0;
    let sy = 0;
    let top = 0;
    let xMin = w;
    let xMax = -1;
    for (let k = y; k <= last; k++) {
      sw += rowScore[k]!;
      sy += rowScore[k]! * k;
      top = Math.max(top, rowScore[k]!);
      if (rowMax[k]! >= 0) {
        xMin = Math.min(xMin, rowMin[k]!);
        xMax = Math.max(xMax, rowMax[k]!);
      }
    }
    lines.push({ y: sy / sw, score: top, thick: last - y + 1, xMin, xMax });
    y = last + 1;
  }
  const staves: RawStaff[] = [];
  let i = 0;
  while (i + 4 < lines.length) {
    const five = lines.slice(i, i + 5);
    const gaps = [1, 2, 3, 4].map((k) => five[k]!.y - five[k - 1]!.y);
    const sorted = [...gaps].sort((a, b) => a - b);
    const m = sorted[1]! * 0.5 + sorted[2]! * 0.5;
    const thick = five.reduce((a, l) => a + l.thick, 0) / 5;
    const ok = m >= 4 && gaps.every((g) => Math.abs(g - m) <= 0.28 * m) && thick <= 0.6 * m;
    if (ok) {
      const xs = five.map((l) => l.xMin).sort((a, b) => a - b);
      const xe = five.map((l) => l.xMax).sort((a, b) => a - b);
      // Median ends: a stem or a slur touching one line must not stretch the staff.
      staves.push({ ys: five.map((l) => l.y), spacing: (five[4]!.y - five[0]!.y) / 4, xMin: xs[1]!, xMax: xe[3]!, thickness: thick });
      i += 5;
    } else i++;
  }
  return staves;
}

/** Barline x positions inside one staff (system start and end excluded). */
export function detectBarlines(ink: Uint8Array, w: number, h: number, st: RawStaff): number[] {
  const d = st.spacing;
  const top = Math.round(st.ys[0]!);
  const bot = Math.round(st.ys[4]!);
  const full: boolean[] = new Array(w).fill(false);
  const span = bot - top;
  for (let x = Math.max(0, st.xMin); x <= Math.min(w - 1, st.xMax); x++) {
    // A barline is ink from the top line to the bottom line. A stem from a note on the bottom line stops inside the staff.
    let missing = 0;
    for (let y = top; y <= bot; y++) if (ink[y * w + x] === 0) missing++;
    if (missing <= Math.max(1, 0.05 * span) && !inkGap(ink, w, x, top, 2) && !inkGap(ink, w, x, bot, 2)) {
      // It stops at the staff: a long stem or a brace runs on both sides.
      const up = inkFraction(ink, w, h, x, top - Math.round(1.4 * d), top - Math.round(0.6 * d));
      const down = inkFraction(ink, w, h, x, bot + Math.round(0.6 * d), bot + Math.round(1.4 * d));
      full[x] = !(up > 0.6 && down > 0.6);
    }
  }
  // Rows inside the staff that are not a staff line: the spaces. A stem with its notehead leaves ink beside it there.
  const lineRows = new Set<number>();
  for (const ly of st.ys) for (let k = -Math.ceil(st.thickness / 2) - 1; k <= Math.ceil(st.thickness / 2) + 1; k++) lineRows.add(Math.round(ly) + k);
  const spaceRows: number[] = [];
  for (let y = top; y <= bot; y++) if (!lineRows.has(y)) spaceRows.push(y);
  const sideInk = (x0: number, x1: number): number => {
    let c = 0;
    let n = 0;
    for (const y of spaceRows) {
      for (let k = Math.max(0, x0); k <= Math.min(w - 1, x1); k++) {
        n++;
        if (ink[y * w + k] === 1) c++;
      }
    }
    return n === 0 ? 0 : c / n;
  };
  const out: number[] = [];
  let x = 0;
  while (x < w) {
    if (!full[x]) {
      x++;
      continue;
    }
    let e = x;
    while (e < w && (full[e] || (e + 1 < w && full[e + 1] && e - x < 1.2 * d))) e++;
    const near = Math.max(2, Math.round(0.25 * d));
    const far = Math.max(near + 2, Math.round(0.6 * d));
    const noteBeside = Math.max(sideInk(x - far, x - near), sideInk(e - 1 + near, e - 1 + far)) > 0.1;
    if (!noteBeside) {
      const width = e - x;
      if (width <= 0.75 * d + 2) out.push((x + e - 1) / 2);
      else out.push((x + x + Math.min(width, 3)) / 2); // a thick block: take its left edge (a final or double bar)
    }
    x = e + Math.max(0, Math.round(1.2 * d)); // a double barline counts once
  }
  return out.filter((bx) => bx > st.xMin + 1.5 * d && bx < st.xMax - 1.5 * d);
}

/** True when the pixels within `tol` rows of y are all paper (a hole in the line, not ink). */
function inkGap(ink: Uint8Array, w: number, x: number, y: number, tol: number): boolean {
  for (let k = -tol; k <= tol; k++) if (ink[(y + k) * w + x] === 1) return false;
  return true;
}

function inkFraction(ink: Uint8Array, w: number, h: number, x: number, y0: number, y1: number): number {
  let c = 0;
  let n = 0;
  for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
    n++;
    if (ink[y * w + x] === 1) c++;
  }
  return n === 0 ? 0 : c / n;
}

/** The chord band of each staff in the level frame. */
export function chordBands(staves: readonly RawStaff[], w: number, h: number): Box[] {
  return staves.map((st, i) => {
    const d = st.spacing;
    const prevBottom = i > 0 ? staves[i - 1]!.ys[4]! + 2.4 * d : 0;
    const top = Math.max(prevBottom, st.ys[0]! - 9 * d, 0);
    const bottom = Math.min(h - 1, st.ys[0]! - 0.7 * d);
    const x = Math.max(0, st.xMin);
    return { x, y: Math.round(top), w: Math.min(w, st.xMax) - x, h: Math.max(0, Math.round(bottom - top)) };
  });
}

/** Whole layout stage. */
export function analyseLayout(gray: GrayImage): LayoutResult {
  const { width: w, height: h } = gray;
  const ink0 = binarize(gray);
  const phi = estimateSkew(ink0, w, h);
  const skewed = Math.abs(phi) > (0.1 * Math.PI) / 180;
  const correction = skewed ? -phi : 0;
  const level = skewed ? rotateGray(gray, correction) : gray;
  const ink = skewed ? binarize(level) : ink0;
  const staves = detectStaves(ink, w, h);
  const bars = staves.map((s) => detectBarlines(ink, w, h, s));
  return { level, ink, correction, skewDegrees: (phi * 180) / Math.PI, staves, bars, bands: chordBands(staves, w, h) };
}

/** Axis-aligned box in page pixels around a box of the level frame. */
export function boxToPage(box: Box, w: number, h: number, correction: number): Box {
  if (correction === 0) return box;
  const pts = [
    unrotatePoint(box.x, box.y, w, h, correction),
    unrotatePoint(box.x + box.w, box.y, w, h, correction),
    unrotatePoint(box.x, box.y + box.h, w, h, correction),
    unrotatePoint(box.x + box.w, box.y + box.h, w, h, correction),
  ];
  const x0 = Math.min(...pts.map((p) => p.x));
  const x1 = Math.max(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y));
  const y1 = Math.max(...pts.map((p) => p.y));
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

/** System geometry in page pixels from the level-frame results. */
export function systemsToPage(layout: LayoutResult, w: number, h: number): SystemGeometry[] {
  let bar = 1;
  return layout.staves.map((st, index) => {
    const c = layout.correction;
    const lines = st.ys.map((y) => ({
      left: unrotatePoint(st.xMin, y, w, h, c) as Point,
      right: unrotatePoint(st.xMax, y, w, h, c) as Point,
    }));
    const staff = boxToPage({ x: st.xMin, y: Math.round(st.ys[0]!), w: st.xMax - st.xMin, h: Math.round(st.ys[4]! - st.ys[0]!) }, w, h, c);
    const bars = layout.bars[index]!;
    const barlines = bars.map((bx) => unrotatePoint(bx, st.ys[2]!, w, h, c).x);
    const geometry: SystemGeometry = {
      index,
      lines,
      spacing: st.spacing,
      staff,
      band: boxToPage(layout.bands[index]!, w, h, c),
      barlines,
      firstBar: bar,
    };
    bar += bars.length + 1;
    return geometry;
  });
}
