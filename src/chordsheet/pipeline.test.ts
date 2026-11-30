import { describe, expect, it } from 'vitest';
import { paintPagePixels } from '../../tools/chordsheet/paint-pixels.ts';
import { planPage } from '../../tools/chordsheet/page-plan.ts';
import { guitarGrammar } from './guitar-grammar.ts';
import { glyphModel } from './glyph-model.ts';
import { ReadCancelled, readPageGray } from './pipeline.ts';
import { LOW_CONFIDENCE } from './types.ts';

const model = glyphModel();
/** The block glyphs of the pixel painter are not letters, so the items test reads every glyph as a confident C. */
const allC = (): Float32Array => {
  const v = new Float32Array(model.classes.length).fill(0.001);
  v[model.classes.indexOf('C')] = 0.95;
  return v;
};
const deps = { grammar: guitarGrammar, model, classify: allC };

describe('readPageGray on a generated page', () => {
  const plan = planPage({ seed: 21, width: 1600 });
  const page = paintPagePixels(plan, { seed: 21, noise: 3, shading: 0.1 });
  const tilted = paintPagePixels(plan, { seed: 21, noise: 3, shading: 0.1, rotateDeg: 0.8 });

  it('returns systems in reading order with geometry a screen can draw', () => {
    const r = readPageGray(page.gray, 0, deps);
    expect(r.systems).toHaveLength(plan.systems.length);
    r.systems.forEach((s, i) => {
      expect(s.index).toBe(i);
      expect(s.lines).toHaveLength(5);
      expect(s.band.y + s.band.h).toBeLessThan(s.staff.y);
      expect(s.barlines.length).toBe(plan.systems[i]!.barlines.length - 1);
      expect(s.spacing).toBeGreaterThan(8);
    });
    expect(r.systems.map((s) => s.firstBar)).toEqual([1, 5, 9, 13, 17, 21]);
  });

  it('estimates the skew of a tilted photo and maps boxes back to the original pixels', () => {
    const r = readPageGray(tilted.gray, 0, deps);
    expect(r.skewDegrees).toBeGreaterThan(0.6);
    expect(r.skewDegrees).toBeLessThan(1.0);
    expect(r.systems).toHaveLength(plan.systems.length);
    // The first system's staff in page pixels sits where the tilted page drew it.
    expect(Math.abs(r.systems[0]!.lines[0]!.left.y - tilted.staffTops[0]!)).toBeLessThan(4);
    expect(r.systems[0]!.lines[0]!.right.y).toBeGreaterThan(r.systems[0]!.lines[0]!.left.y);
  });

  it('gives each item a box inside the page, a bar index and a confidence, in reading order', () => {
    const r = readPageGray(page.gray, 0, deps);
    expect(r.items.length).toBeGreaterThan(plan.systems.length * 2);
    for (const it of r.items) {
      expect(it.box.x).toBeGreaterThanOrEqual(0);
      expect(it.box.x + it.box.w).toBeLessThanOrEqual(page.gray.width);
      expect(it.barIndex).not.toBeNull();
      expect(it.confidence).toBeGreaterThanOrEqual(0);
      expect(it.confidence).toBeLessThanOrEqual(1);
      expect(new Set(r.items.map((i) => i.id)).size).toBe(r.items.length);
    }
    const order = r.items.map((i) => i.systemIndex * 1e6 + i.box.x);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('never leaves a symbol without a choice unless it is flagged as doubtful', () => {
    const r = readPageGray(page.gray, 0, deps);
    for (const it of r.items.filter((i) => i.chosen === null)) expect(it.confidence).toBeLessThan(LOW_CONFIDENCE);
  });

  it('reports progress and stops when cancelled', () => {
    const stages: string[] = [];
    readPageGray(page.gray, 0, deps, { onProgress: (p) => stages.push(p.stage) });
    expect(stages[0]).toBe('prepare');
    expect(stages.at(-1)).toBe('done');
    let polls = 0;
    expect(() => readPageGray(page.gray, 0, deps, { cancelled: () => ++polls > 3 })).toThrow(ReadCancelled);
  });

  it('times the stages when given a clock', () => {
    let t = 0;
    const r = readPageGray(page.gray, 0, deps, { now: () => (t += 10) });
    expect(r.timings['layout']).toBeGreaterThan(0);
    expect(Object.keys(r.timings)).toEqual(['layout', 'candidates', 'recognise']);
  });

  it('gives an empty reading, not an error, for a page with no staves', () => {
    const data = new Uint8Array(500 * 700).fill(240);
    const r = readPageGray({ width: 500, height: 700, data }, 3, deps);
    expect(r).toMatchObject({ pageIndex: 3, systems: [], items: [], candidateCount: 0 });
  });
});
