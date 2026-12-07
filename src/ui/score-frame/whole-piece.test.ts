import { describe, expect, it } from 'vitest';
import { planLayout } from '../layout-table.ts';
import { purposePlan } from './controller.ts';

// A desktop window about 1000 by 620 with a 440 px frame: one system fits at the try's staff space.
const base = (bars: number) => planLayout({ width: 1000, height: 620 }, { top: 0, bottom: 0 }, bars, undefined, 900);

describe('a try shows the whole piece when it can', () => {
  it('two systems step the staff down and both show, with no page turns', () => {
    const b = base(8);
    expect(b.barsPerSystem.length).toBe(2);
    const p = purposePlan(b, 'take', 1000, 900, 440);
    expect(p.slots).toBe(2);
    expect(p.systemHeightPx * 2).toBeLessThanOrEqual(440);
    expect(p.spPx).toBeGreaterThanOrEqual(b.row.spMinPx);
  });

  it('a piece that fits already keeps its staff space', () => {
    const b = base(8);
    const roomy = purposePlan(b, 'take', 1000, 900, 900);
    const tight = purposePlan(b, 'take', 1000, 900, 440);
    expect(roomy.slots).toBeGreaterThanOrEqual(2);
    expect(roomy.spPx).toBeGreaterThan(tight.spPx);
  });

  it('a piece that cannot fit at the smallest staff still turns pages', () => {
    const b = base(8);
    const p = purposePlan(b, 'take', 1000, 900, 200);
    expect(p.slots).toBe(1);
  });

  it('the read-through is not changed', () => {
    const b = base(8);
    expect(purposePlan(b, 'read', 1000, 900, 300).slots).toBe(1);
  });
});
