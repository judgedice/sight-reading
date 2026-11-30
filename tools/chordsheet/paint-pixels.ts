/**
 * Pixel painter for a page plan (pure, no fonts): staff lines, barlines, clef-sized blob, noteheads with stems, and the
 * chord symbols drawn as block glyphs of the right size and spacing. It exercises layout and candidate segmentation in
 * Vitest without a canvas. Text recognition is tested in the browser with real fonts (make-fixture.ts).
 */
import { createRng } from '../../src/core/rng.ts';
import { rotateGray } from '../../src/chordsheet/gray.ts';
import type { Box, GrayImage } from '../../src/chordsheet/types.ts';
import type { PagePlan } from './page-plan.ts';

export interface PaintOptions {
  readonly seed: number;
  /** Blur radius in pixels (box blur applied twice). */
  readonly blur?: number;
  readonly noise?: number;
  /** Page rotation in degrees (positive clockwise). */
  readonly rotateDeg?: number;
  /** Strength of the uneven lighting, 0..0.4 of white. */
  readonly shading?: number;
}

export interface TruthItem {
  readonly systemIndex: number;
  readonly text: string;
  readonly box: Box;
}

export interface PaintedPage {
  readonly gray: GrayImage;
  readonly truth: readonly TruthItem[];
  /** y of every system's top staff line after rotation, measured at the left end of the staff. */
  readonly staffTops: readonly number[];
}

class Canvas {
  readonly data: Float32Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Float32Array(w * h);
  }
  rect(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, Math.ceil(y1)); y++) {
      const cy = Math.min(y + 1, y1) - Math.max(y, y0);
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.w, Math.ceil(x1)); x++) {
        const cx = Math.min(x + 1, x1) - Math.max(x, x0);
        const v = this.data[y * this.w + x]! + cx * cy;
        this.data[y * this.w + x] = Math.min(1, v);
      }
    }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, tilt: number): void {
    const c = Math.cos(tilt);
    const s = Math.sin(tilt);
    for (let y = Math.floor(cy - rx - 1); y <= Math.ceil(cy + rx + 1); y++) {
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const u = (c * dx + s * dy) / rx;
        const v = (-s * dx + c * dy) / ry;
        if (u * u + v * v <= 1) this.data[y * this.w + x] = 1;
      }
    }
  }
}

/** Draws one chord symbol; returns its box. Block glyphs: boxes for letters and digits, bars, dots, rings. */
function paintChord(cv: Canvas, text: string, x: number, baseline: number, fontPx: number): Box {
  const cap = fontPx * 0.72;
  const stroke = Math.max(1.4, cap / 6.5);
  let cx = x;
  let minY = baseline;
  let maxX = x;
  const gap = fontPx * 0.3;
  for (const ch of text) {
    if (ch === '-' || ch === '+') {
      const w = cap * 0.55;
      cv.rect(cx, baseline - cap * 0.42, cx + w, baseline - cap * 0.42 + stroke);
      if (ch === '+') cv.rect(cx + w / 2 - stroke / 2, baseline - cap * 0.42 - w / 2, cx + w / 2 + stroke / 2, baseline - cap * 0.42 + w / 2);
      cx += w + gap;
    } else if (ch === '.') {
      cv.rect(cx, baseline - stroke * 1.4, cx + stroke * 1.4, baseline);
      cx += stroke * 1.4 + gap;
    } else if (ch === '°') {
      const r = cap * 0.2;
      cv.ellipse(cx + r, baseline - cap + r, r, r, 0);
      minY = Math.min(minY, baseline - cap);
      cx += 2 * r + gap;
    } else if (ch === '♭' || ch === '♯') {
      const w = cap * 0.4;
      cv.rect(cx + w * 0.3, baseline - cap * 1.2, cx + w * 0.3 + stroke, baseline);
      cv.rect(cx + w * 0.3, baseline - cap * 0.5, cx + w + stroke, baseline - cap * 0.5 + stroke);
      minY = Math.min(minY, baseline - cap * 1.2);
      cx += w + gap + stroke;
    } else {
      const lower = /[a-z]/.test(ch);
      const w = cap * (lower ? 0.5 : 0.62);
      const h = lower ? cap * 0.7 : cap;
      cv.rect(cx, baseline - h, cx + w, baseline - h + stroke);
      cv.rect(cx, baseline - stroke, cx + w, baseline);
      cv.rect(cx, baseline - h, cx + stroke, baseline);
      cv.rect(cx + w - stroke, baseline - h, cx + w, baseline);
      if (ch === 'ø' || ch === 'Δ' || /[0-9A-G]/.test(ch)) cv.rect(cx + w * 0.45, baseline - h * 0.6, cx + w * 0.45 + stroke, baseline - h * 0.2);
      minY = Math.min(minY, baseline - h);
      cx += w + gap;
    }
    maxX = cx - gap;
  }
  return { x: Math.round(x), y: Math.round(minY), w: Math.round(maxX - x), h: Math.round(baseline - minY) };
}

export function paintPagePixels(plan: PagePlan, o: PaintOptions): PaintedPage {
  const { width: w, height: h } = plan;
  const cv = new Canvas(w, h);
  const rng = createRng(o.seed);
  const raw: TruthItem[] = [];
  for (const [si, s] of plan.systems.entries()) {
    const d = s.spacing;
    const line = Math.max(1.5, d / 7);
    for (let k = 0; k < 5; k++) cv.rect(s.left, s.top + k * d - line / 2, s.right, s.top + k * d + line / 2);
    const bottom = s.top + 4 * d;
    for (const bx of [s.left, ...s.barlines]) cv.rect(bx - line / 2, s.top - line / 2, bx + line / 2, bottom + line / 2);
    // A clef-sized blob and a time signature, as clutter at the start of the staff.
    cv.ellipse(s.left + 2 * d, s.top + 2 * d, 0.5 * d, 1.7 * d, 0.2);
    for (const n of s.notes) {
      const y = s.top + (n.pos * d) / 2;
      cv.ellipse(n.x, y, 0.72 * d, 0.5 * d, -0.35);
      const stemLen = 3.3 * d;
      if (n.stemUp) cv.rect(n.x + 0.62 * d, y - stemLen, n.x + 0.62 * d + line, y);
      else cv.rect(n.x - 0.7 * d, y, n.x - 0.7 * d + line, y + stemLen);
      // Ledger lines for notes beyond the staff.
      if (n.pos < 0) for (let p = -2; p >= n.pos - 1; p -= 2) cv.rect(n.x - d, s.top + (p * d) / 2 - line / 2, n.x + d, s.top + (p * d) / 2 + line / 2);
      if (n.pos > 8) for (let p = 10; p <= n.pos + 1; p += 2) cv.rect(n.x - d, s.top + (p * d) / 2 - line / 2, n.x + d, s.top + (p * d) / 2 + line / 2);
    }
    for (const c of s.chords) {
      const baseline = s.top - 2.2 * d;
      raw.push({ systemIndex: si, text: c.text, box: paintChord(cv, c.text, c.x, baseline, plan.chordFontPx) });
    }
  }
  // Page values: paper 1 - coverage, then blur, shading, noise.
  const radius = Math.round(o.blur ?? 0);
  let cov: Float32Array = cv.data;
  for (let pass = 0; pass < (radius > 0 ? 2 : 0); pass++) cov = boxBlur(cov, w, h, radius);
  const out = new Uint8Array(w * h);
  const shade = o.shading ?? 0;
  const noise = o.noise ?? 0;
  const ink = 25;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const light = 1 - shade * (0.5 * (x / w) + 0.5 * (y / h));
      const paper = 250 * light;
      const v = paper + (ink - paper) * cov[y * w + x]! + (rng.next() - 0.5) * 2 * noise;
      out[y * w + x] = Math.max(0, Math.min(255, Math.round(v)));
    }
  }
  let gray: GrayImage = { width: w, height: h, data: out };
  const deg = o.rotateDeg ?? 0;
  let truth = raw;
  let staffTops = plan.systems.map((s) => s.top);
  if (deg !== 0) {
    const r = (deg * Math.PI) / 180;
    gray = rotateGray(gray, r);
    const c = Math.cos(r);
    const sn = Math.sin(r);
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const map = (px: number, py: number): { x: number; y: number } => ({ x: c * (px - cx) - sn * (py - cy) + cx, y: sn * (px - cx) + c * (py - cy) + cy });
    truth = raw.map((t) => {
      const pts = [map(t.box.x, t.box.y), map(t.box.x + t.box.w, t.box.y), map(t.box.x, t.box.y + t.box.h), map(t.box.x + t.box.w, t.box.y + t.box.h)];
      const x0 = Math.min(...pts.map((p) => p.x));
      const x1 = Math.max(...pts.map((p) => p.x));
      const y0 = Math.min(...pts.map((p) => p.y));
      const y1 = Math.max(...pts.map((p) => p.y));
      return { ...t, box: { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) } };
    });
    staffTops = plan.systems.map((s) => map(s.left, s.top).y);
  }
  return { gray, truth, staffTops };
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))]!;
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / n;
      acc += src[y * w + Math.min(w - 1, x + r + 1)]! - src[y * w + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x]! - tmp[Math.max(0, y - r) * w + x]!;
    }
  }
  return out;
}
