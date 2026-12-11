import { describe, expect, it } from 'vitest';
import type { AttemptRecord, LiveJudgment } from '../../../core/types.ts';
import { rejudgedBanner } from './model.ts';
import { markOf, visibleRejudges } from './rejudge.ts';
import { attemptFrom, cfg } from './test-data.ts';

/** The nine judgments of the owner's 2026-12-11 scale try: every one flagged re-judged, no live view stored. */
function ownerScale(): AttemptRecord {
  const base = attemptFrom('case01-perfect-flute-l4');
  const rows: [string, string, string, number][] = [
    ['on-time', 'in-tune', 'ok', 1],
    ['on-time', 'flat', 'ok', 0.82],
    ['on-time', 'in-tune', 'ok', 0.73],
    ['on-time', 'flat', 'short', 0.65],
    ['on-time', 'in-tune', 'short', 0.69],
    ['on-time', 'in-tune', 'ok', 0.79],
    ['on-time', 'in-tune', 'short', 0.63],
    ['on-time', 'in-tune', 'short', 0.65],
    ['on-time', 'in-tune', 'not-graded', 1.08],
  ];
  const judgments = rows.map(([timing, pitch, duration, heldRatio], i) => ({
    ...base.judgments[0]!,
    expectedIdx: i,
    status: 'matched' as const,
    detectedId: i + 1,
    timing: timing as 'on-time',
    pitch: pitch as 'in-tune',
    duration: duration as 'ok',
    heldRatio,
    rejudged: true,
  }));
  const { debug: _debug, ...rest } = base;
  return { ...rest, judgments } as AttemptRecord;
}

describe('which "changed after the try" flags show', () => {
  it('a try where every note is flagged and no live view was stored shows none: no flag says nothing about the marks', () => {
    const rec = visibleRejudges(ownerScale());
    expect(rec.judgments.filter((j) => j.rejudged)).toHaveLength(0);
    const withSignal = { ...rec, score: { ...rec.score!, diagnostics: { ...rec.score!.diagnostics, signal: { medianClarity: 0.5, clippingFrac: 0 } } } };
    expect(rejudgedBanner(withSignal, cfg)).toBeNull();
  });

  it('flags a few notes carry stand as they are when the live view cannot be compared', () => {
    const rec = ownerScale();
    const some = { ...rec, judgments: rec.judgments.map((j, i) => ({ ...j, rejudged: i < 3 })) };
    expect(visibleRejudges(some)).toBe(some);
  });

  it('with the live view stored, a flag stays only where the mark on the score changed', () => {
    const rec = ownerScale();
    const live: LiveJudgment[] = rec.judgments.map((j, i) => {
      const { credit: _c, rejudged: _r, ...rest } = j;
      // Note 1 was drawn late live and is flat now; every other note had the same mark live (only marginal or the exact ms moved).
      return { ...rest, provisional: false, marginal: !rest.marginal, ...(i === 1 ? { timing: 'late' as const } : {}) };
    });
    const out = visibleRejudges({ ...rec, debug: { live } });
    expect(out.judgments.filter((j) => j.rejudged).map((j) => j.expectedIdx)).toEqual([1]);
  });

  it('names a mark by what the score draws', () => {
    const j = ownerScale().judgments;
    expect(markOf(j[0]!)).toBe('right');
    expect(markOf(j[1]!)).toBe('flat');
    expect(markOf({ status: 'missed', timing: null, pitch: null })).toBe('missed');
  });
});
