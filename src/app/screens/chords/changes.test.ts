import { describe, expect, it } from 'vitest';
import { appendTyped, buildPlan, emptyChart, parseTyped } from './model.ts';
import { barSplit, drillBars, drillSectionFor, drillSections, timedRows } from './changes.ts';

let n = 0;
const rowsOf = (text: string) => buildPlan(appendTyped(emptyChart({ id: 'c', title: 'T', now: '2026-03-01T00:00:00.000Z' }), parseTyped(text).chords, () => `k${++n}`)).rows;
const shape = (text: string) => drillSections(rowsOf(text)).map((s) => ({ bars: [s.fromBar, s.toBar], beats: s.chords.map((c) => c.beats), symbols: s.chords.map((c) => c.chord.symbol) }));

describe('bar lengths', () => {
  it('shares a bar of four beats between the chords in it', () => {
    expect([1, 2, 3, 4, 5].map(barSplit)).toEqual([[4], [2, 2], [1, 1, 2], [1, 1, 1, 1], [1, 1, 1, 1, 1]]);
  });
});

describe('the parts of a chart', () => {
  it('makes one part of a short chart, a bar a chord and two chords in a bar half each', () => {
    expect(shape('Dm7 | G7 C | Cmaj7')).toEqual([{ bars: [1, 3], beats: [4, 2, 2, 4], symbols: ['Dm7', 'G7', 'C', 'Cmaj7'] }]);
  });

  it('leaves out N.C. and gives a chord with no barline a bar of its own', () => {
    expect(shape('Dm7 N.C. G7')).toEqual([{ bars: [1, 2], beats: [4, 4], symbols: ['Dm7', 'G7'] }]);
  });

  it('cuts a chart of more than eight bars at the end of a line', () => {
    const line = (c: string) => Array.from({ length: 6 }, () => c).join(' | ');
    const parts = shape(`${line('C')}\n${line('F')}\n${line('G')}`);
    expect(parts.map((p) => p.bars)).toEqual([[1, 6], [7, 12], [13, 18]]);
  });

  it('cuts a single line of more than eight bars every eight', () => {
    const parts = shape(Array.from({ length: 10 }, () => 'C').join(' | '));
    expect(parts.map((p) => p.bars)).toEqual([[1, 8], [9, 10]]);
  });

  it('has no part for a chart with nothing it can play', () => {
    expect(drillSections(rowsOf('N.C.'))).toEqual([]);
  });
});

describe('every chord with its length', () => {
  const timed = (text: string) => timedRows(rowsOf(text)).map((t) => `${t.chord.symbol}:${t.beats}@${t.bar}${t.breakBefore ? '!' : ''}`);

  it('times the chords as the drill does', () => {
    expect(timed('Dm7 | G7 C | Cmaj7')).toEqual(['Dm7:4@1', 'G7:2@2', 'C:2@2', 'Cmaj7:4@3']);
  });

  it('marks a chord that follows N.C., so nothing is said to lead across it', () => {
    expect(timed('Dm7 N.C. G7 | C')).toEqual(['Dm7:2@1', 'G7:2@1!', 'C:4@2']);
    // A bar of N.C. is an empty bar to the drill: the chord before is held over it, as before.
    expect(timed('Dm7 | N.C. | G7')).toEqual(['Dm7:8@1', 'G7:4@3!']);
  });

  it('keeps the beats a row carries (a version with kept substitutions) instead of sharing the bar', () => {
    const rows = rowsOf('Dm7 A7 G7 | C').map((r, i) => ({ ...r, beats: [2, 1, 1, 4][i]! }));
    expect(timedRows(rows).map((t) => t.beats)).toEqual([2, 1, 1, 4]);
    expect(drillSections(rows).map((s) => ({ bars: [s.fromBar, s.toBar], beats: s.chords.map((c) => c.beats), total: s.beats }))).toEqual([{ bars: [1, 2], beats: [2, 1, 1, 4], total: 8 }]);
    // Without them the three chords of the bar are 1, 1 and 2 beats.
    expect(timedRows(rowsOf('Dm7 A7 G7 | C')).map((t) => t.beats)).toEqual([1, 1, 2, 4]);
  });
});

describe('a range of bars', () => {
  const chart = rowsOf(['C', 'F', 'G', 'C', 'F', 'G', 'C', 'F', 'Dm7', 'G7', 'Cmaj7', 'Am7'].join(' | '));
  it('names the bars a chord starts in', () => {
    expect(drillBars(chart)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(drillBars(rowsOf('Dm7 N.C. G7'))).toEqual([1, 2]);
  });
  it('is the chords that start in the bars chosen, timed as the whole chart is', () => {
    const s = drillSectionFor(chart, 9, 11)!;
    expect([s.fromBar, s.toBar]).toEqual([9, 11]);
    expect(s.chords.map((c) => c.chord.symbol)).toEqual(['Dm7', 'G7', 'Cmaj7']);
    expect(drillSectionFor(chart, 20, 30)).toBeNull();
  });
  it('never runs past eight bars: the chords at its end are left out until it fits', () => {
    const s = drillSectionFor(chart, 1, 12)!;
    expect([s.fromBar, s.toBar]).toEqual([1, 8]);
  });
});
