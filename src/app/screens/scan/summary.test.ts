// The try screen's summary line: a drill made from a chart is headed with its kind, and one bar is "1 bar".
import { describe, expect, it } from 'vitest';
import type { PreparedExcerpt } from '../../../core/types.ts';
import { scanSummary } from './model.ts';

function prepared(bars: number, scale?: unknown): PreparedExcerpt {
  return {
    levelServed: 3,
    writtenKey: { fifths: 3, mode: 'major' },
    meter: { beats: 4, beatType: 4 },
    measures: Array.from({ length: bars }, () => ({ isPickup: false })),
    selection: { settings: { bpm: 120 } },
    ...(scale ? { scale } : {}),
  } as unknown as PreparedExcerpt;
}

describe('scanSummary', () => {
  it.each([
    ['roots', 'Roots'],
    ['chord-tones', 'Chord tones'],
    ['guide-tones', 'Guide tones'],
  ])('heads a %s drill with its kind, not "Scale"', (drill, kind) => {
    expect(scanSummary(prepared(3, { changes: { drill } }))).toBe(`${kind} · A major · 4/4 · ♩ = 120 · 3 bars`);
  });

  it('still heads a generated scale "Scale" and a piece with its difficulty', () => {
    expect(scanSummary(prepared(3, { pattern: 'octave' }))).toBe('Scale · A major · 4/4 · ♩ = 120 · 3 bars');
    expect(scanSummary(prepared(8))).toContain('Difficulty 3 · A major');
  });

  it('says "1 bar" for one bar, for a drill, a scale and a piece', () => {
    expect(scanSummary(prepared(1, { changes: { drill: 'roots' } }))).toMatch(/· 1 bar$/);
    expect(scanSummary(prepared(1, { pattern: 'octave' }))).toMatch(/· 1 bar$/);
    expect(scanSummary(prepared(1))).toMatch(/· 1 bar$/);
  });
});
