import { describe, expect, it } from 'vitest';
import { paintPagePixels } from './paint-pixels.ts';
import { planPage, randomProgression } from './page-plan.ts';

describe('page plan', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    expect(planPage({ seed: 5, width: 1200 })).toEqual(planPage({ seed: 5, width: 1200 }));
    expect(randomProgression(5, 20)).not.toEqual(randomProgression(6, 20));
  });

  it('lays out systems top to bottom with chords inside their bars and none that real sheets never print', () => {
    const plan = planPage({ seed: 9, width: 1500 });
    expect(plan.systems).toHaveLength(6);
    for (const s of plan.systems) {
      expect(s.chords.length).toBeGreaterThan(2);
      for (const c of s.chords) {
        const left = c.bar === 0 ? s.left : s.barlines[c.bar - 1]!;
        expect(c.x).toBeGreaterThan(left);
        expect(c.x).toBeLessThan(s.barlines[c.bar]!);
      }
    }
    const tops = plan.systems.map((s) => s.top);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    const all = plan.systems.flatMap((s) => s.chords.map((c) => c.text));
    expect(all.some((t) => /^[BE]♯/.test(t))).toBe(false);
  });

  it('draws one truth box per chord, on dark pixels, in the band above the staff', () => {
    const plan = planPage({ seed: 9, width: 1500 });
    const page = paintPagePixels(plan, { seed: 9 });
    expect(page.truth).toHaveLength(plan.systems.reduce((a, s) => a + s.chords.length, 0));
    for (const t of page.truth) {
      let dark = 0;
      for (let y = t.box.y; y < t.box.y + t.box.h; y++) for (let x = t.box.x; x < t.box.x + t.box.w; x++) if (page.gray.data[y * page.gray.width + x]! < 128) dark++;
      expect(dark, t.text).toBeGreaterThan(4);
      expect(t.box.y + t.box.h).toBeLessThan(plan.systems[t.systemIndex]!.top);
    }
  });
});
