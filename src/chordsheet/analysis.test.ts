// Layout and candidate segmentation on generated pixel pages (no fonts, no real scores).
import { describe, expect, it } from 'vitest';
import { paintPagePixels } from '../../tools/chordsheet/paint-pixels.ts';
import { planPage } from '../../tools/chordsheet/page-plan.ts';
import { labelBlobs, segmentBand } from './candidates.ts';
import { analyseLayout, boxToPage } from './layout.ts';

interface Variant {
  name: string;
  width: number;
  blur: number;
  noise: number;
  rotateDeg: number;
  shading: number;
  seed: number;
}
const VARIANTS: Variant[] = [
  { name: 'clean 1000 px', width: 1000, blur: 0, noise: 0, rotateDeg: 0, shading: 0, seed: 1 },
  { name: 'phone 2100 px, blur, noise, shading', width: 2100, blur: 1, noise: 6, rotateDeg: 0, shading: 0.25, seed: 2 },
  { name: 'rotated 1.5 degrees', width: 1500, blur: 1, noise: 4, rotateDeg: 1.5, shading: 0.15, seed: 3 },
  { name: 'rotated -2.5 degrees, small', width: 900, blur: 0, noise: 5, rotateDeg: -2.5, shading: 0.2, seed: 4 },
  { name: 'rotated 3 degrees, large', width: 2400, blur: 2, noise: 6, rotateDeg: 3, shading: 0.3, seed: 5 },
];

const centre = (b: { x: number; y: number; w: number; h: number }): { x: number; y: number } => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

describe.each(VARIANTS)('generated page: $name', (v) => {
  const plan = planPage({ seed: v.seed, width: v.width });
  const page = paintPagePixels(plan, v);
  const layout = analyseLayout(page.gray);

  it('finds every system, in reading order, with the right staff spacing', () => {
    expect(layout.staves).toHaveLength(plan.systems.length);
    layout.staves.forEach((st, i) => {
      expect(st.spacing).toBeCloseTo(plan.systems[i]!.spacing, 0);
    });
    const ys = layout.staves.map((s) => s.ys[0]!);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  it('estimates the skew within 0.3 degrees', () => {
    expect(Math.abs(layout.skewDegrees - v.rotateDeg)).toBeLessThan(0.3);
  });

  it('finds the barlines of each system', () => {
    layout.staves.forEach((_, i) => {
      // The plan lists the closing barline too; the detector reports internal ones only.
      const want = plan.systems[i]!.barlines.length - 1;
      expect(layout.bars[i]!.length).toBe(want);
    });
  });

  it('puts every chord symbol inside the band above its staff, and the band clear of the staff', () => {
    const w = page.gray.width;
    const h = page.gray.height;
    for (const t of page.truth) {
      const band = boxToPage(layout.bands[t.systemIndex]!, w, h, layout.correction);
      const c = centre(t.box);
      expect(c.x, t.text).toBeGreaterThan(band.x);
      expect(c.x, t.text).toBeLessThan(band.x + band.w);
      expect(c.y, t.text).toBeGreaterThan(band.y);
      expect(c.y, t.text).toBeLessThan(band.y + band.h);
    }
    layout.bands.forEach((b, i) => expect(b.y + b.h).toBeLessThan(layout.staves[i]!.ys[0]!));
  });

  it('segments at least 95% of the chord symbols as candidates, each box around one symbol', () => {
    let found = 0;
    const cands = layout.staves.map((st, i) => segmentBand(labelBlobs(layout.ink, page.gray.width, page.gray.height, layout.bands[i]!), { spacing: st.spacing }));
    for (const t of page.truth) {
      const mine = cands[t.systemIndex]!.map((c) => boxToPage(c.box, page.gray.width, page.gray.height, layout.correction));
      const tc = centre(t.box);
      const hit = mine.find((b) => Math.abs(centre(b).x - tc.x) < Math.max(6, t.box.w * 0.35) && Math.abs(centre(b).y - tc.y) < Math.max(6, t.box.h));
      if (hit && hit.w < t.box.w * 1.5 + 8) found++;
    }
    expect(found / page.truth.length).toBeGreaterThanOrEqual(0.95);
  });
});

describe('layout edge cases', () => {
  it('returns no systems for a blank page', () => {
    const data = new Uint8Array(400 * 500).fill(245);
    const r = analyseLayout({ width: 400, height: 500, data });
    expect(r.staves).toEqual([]);
  });

  it('ignores a single long rule such as a page header line', () => {
    const w = 600;
    const h = 400;
    const data = new Uint8Array(w * h).fill(245);
    for (let x = 40; x < 560; x++) for (let y = 50; y < 52; y++) data[y * w + x] = 20;
    expect(analyseLayout({ width: w, height: h, data }).staves).toEqual([]);
  });
});
