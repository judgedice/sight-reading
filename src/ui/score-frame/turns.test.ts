// D3: page-turn plan and timing from the playhead, spans and frozen scale (04 §4.4).
import { describe, expect, it } from 'vitest';
import type { PreparedExcerpt } from '../../core/types.ts';
import { frozenScale, orientationChanged, planPageTurns, slotsAtBeat, systemAtBeat, systemDurationsMs, systemSpans, timeTurns, type SystemSpan } from './turns.ts';

/** A bare excerpt: `bars` full bars of `countsPerBar` quarter beats, optionally with a pickup of `pickupBeats`. */
function excerpt(bars: number, countsPerBar: number, pickupBeats = 0): PreparedExcerpt {
  const unit = 480;
  const pickupTicks = pickupBeats * unit;
  const measures: PreparedExcerpt['measures'] = [];
  if (pickupTicks > 0) measures.push({ index: 0, isPickup: true, startTick: 0, displayBar: 0, events: [] });
  for (let i = 0; i < bars; i++) {
    measures.push({ index: measures.length, isPickup: false, startTick: pickupTicks + i * countsPerBar * unit, displayBar: i + 1, events: [] });
  }
  return {
    meter: { beats: countsPerBar, beatType: 4, countUnitTicks: unit, countsPerBar },
    pickupTicks,
    measures,
  } as unknown as PreparedExcerpt;
}

/** Uniform spans: N systems of `beats` beats each from beat 0. */
const uniform = (n: number, beats: number): SystemSpan[] => Array.from({ length: n }, (_, i) => ({ startBeat: i * beats, beats }));

describe('systemSpans', () => {
  it('splits bars into systems in score beats', () => {
    expect(systemSpans(excerpt(12, 4), [2, 2, 2, 2, 2, 2])).toEqual(uniform(6, 8));
    expect(systemSpans(excerpt(10, 3), [4, 3, 3])).toEqual([
      { startBeat: 0, beats: 12 },
      { startBeat: 12, beats: 9 },
      { startBeat: 21, beats: 9 },
    ]);
  });

  it('counts the pickup as a bar of its own length, starting at a negative beat', () => {
    expect(systemSpans(excerpt(8, 3, 1), [3, 3, 3])).toEqual([
      { startBeat: -1, beats: 7 },
      { startBeat: 6, beats: 9 },
      { startBeat: 15, beats: 9 },
    ]);
  });

  it('gives planSwaps its durations at the take tempo', () => {
    expect(systemDurationsMs(uniform(3, 8), 120)).toEqual([4000, 4000, 4000]);
    expect(() => systemDurationsMs(uniform(1, 8), 0)).toThrow(RangeError);
  });
});

describe('page turns: consecutive lines, top to bottom (owner, 2026-12-08)', () => {
  // 12 bars, 2 per system, 4/4 at 120 bpm: a system lasts 4 s = 8 beats.
  const bpm = 120;
  const plan = (n: number, v: number, sp = uniform(n, 8)) => {
    const p = planPageTurns(n, v, systemDurationsMs(sp, bpm));
    return { p, t: timeTurns(p, sp, bpm), sp };
  };

  it('v = 2, 6 systems: 1-2, then 3-4 at the break after line 2, then 5-6', () => {
    const { p, t } = plan(6, 2);
    expect(p.initialSlots).toEqual([0, 1]);
    expect(t).toEqual([
      { slots: [2, 3], dueBeat: 16 },
      { slots: [4, 5], dueBeat: 32 },
    ]);
    expect(slotsAtBeat(p, t, null)).toEqual([0, 1]);
    expect(slotsAtBeat(p, t, 15.99)).toEqual([0, 1]);
    expect(slotsAtBeat(p, t, 16)).toEqual([2, 3]);
    expect(slotsAtBeat(p, t, 31.99)).toEqual([2, 3]);
    expect(slotsAtBeat(p, t, 32)).toEqual([4, 5]);
    expect(slotsAtBeat(p, t, 99)).toEqual([4, 5]);
  });

  it('an odd last line goes on top with the slot beneath it empty', () => {
    const { p, t } = plan(5, 2);
    expect(slotsAtBeat(p, t, 20)).toEqual([2, 3]);
    expect(slotsAtBeat(p, t, 32)).toEqual([4]);
    const four = plan(7, 3);
    expect(slotsAtBeat(four.p, four.t, 0)).toEqual([0, 1, 2]);
    expect(slotsAtBeat(four.p, four.t, 24)).toEqual([3, 4, 5]);
    expect(slotsAtBeat(four.p, four.t, 48)).toEqual([6]);
  });

  it('v = 5, 6 systems: a page of five, then the sixth line alone on top', () => {
    const { p, t } = plan(6, 5);
    expect(slotsAtBeat(p, t, 39.9)).toEqual([0, 1, 2, 3, 4]);
    expect(slotsAtBeat(p, t, 40)).toEqual([5]);
  });

  it('a pickup system starts at a negative beat and the turn still lands on the next line start', () => {
    const sp = systemSpans(excerpt(8, 3, 1), [3, 3, 3]);
    const p = planPageTurns(3, 2, systemDurationsMs(sp, 90));
    const t = timeTurns(p, sp, 90);
    expect(t).toEqual([{ slots: [2], dueBeat: 15 }]);
    expect(slotsAtBeat(p, t, -1)).toEqual([0, 1]);
    expect(slotsAtBeat(p, t, 14.9)).toEqual([0, 1]);
    expect(slotsAtBeat(p, t, 15)).toEqual([2]);
  });

  it('v = 1: the single slot turns at 75% of the current system (unchanged)', () => {
    const { p, t } = plan(3, 1, uniform(3, 8));
    expect(t.map((s) => s.dueBeat)).toEqual([6, 14]);
    expect(slotsAtBeat(p, t, 5.9)).toEqual([0]);
    expect(slotsAtBeat(p, t, 6)).toEqual([1]);
    expect(slotsAtBeat(p, t, 14)).toEqual([2]);
  });

  it('no turns when the systems fit', () => {
    const { p, t } = plan(3, 4, uniform(3, 16));
    expect(p.turns).toBe(false);
    expect(slotsAtBeat(p, t, 40)).toEqual([0, 1, 2]);
  });

  it('for 3 to 7 systems in 2 to 6 slots: pages are consecutive, the current line is always shown, the line above is never after', () => {
    for (let n = 2; n <= 12; n++)
      for (let v = 2; v <= 6; v++) {
        const sp = uniform(n, 8);
        const { p, t } = plan(n, v, sp);
        const seen = new Set<number>();
        let prev: number[] = [];
        for (let b = 0; b < n * 8; b += 0.25) {
          const cur = slotsAtBeat(p, t, b);
          expect(cur, `${n} systems, ${v} slots, beat ${b}`).toContain(systemAtBeat(sp, b));
          cur.forEach((x, i) => {
            if (i > 0) expect(x).toBe(cur[i - 1]! + 1);
            seen.add(x);
          });
          // The line shown in the first slot only goes forward, and the bottom slot is where the line ends a page.
          if (prev.length) expect(cur[0]).toBeGreaterThanOrEqual(prev[0]!);
          prev = cur;
        }
        expect(seen.size).toBe(n);
      }
  });
});

describe('systemAtBeat', () => {
  it('finds the system of a beat, clamped', () => {
    const s = uniform(3, 8);
    expect(systemAtBeat(s, -2)).toBe(0);
    expect(systemAtBeat(s, 7.99)).toBe(0);
    expect(systemAtBeat(s, 8)).toBe(1);
    expect(systemAtBeat(s, 99)).toBe(2);
  });
});

describe('frozen scale (04 §4.4)', () => {
  it('is min(newW / oldW, newH / oldH)', () => {
    expect(frozenScale({ width: 400, height: 800 }, { width: 400, height: 700 })).toBeCloseTo(0.875);
    expect(frozenScale({ width: 400, height: 800 }, { width: 300, height: 800 })).toBeCloseTo(0.75);
    expect(frozenScale({ width: 400, height: 800 }, { width: 800, height: 400 })).toBeCloseTo(0.5);
    expect(frozenScale({ width: 400, height: 800 }, { width: 500, height: 1000 })).toBeCloseTo(1.25);
    expect(frozenScale({ width: 0, height: 800 }, { width: 500, height: 1000 })).toBe(1);
  });

  it('detects a rotation', () => {
    expect(orientationChanged({ width: 390, height: 844 }, { width: 844, height: 390 })).toBe(true);
    expect(orientationChanged({ width: 390, height: 844 }, { width: 390, height: 700 })).toBe(false);
  });
});
