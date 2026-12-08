import { describe, expect, it } from 'vitest';
import { appendTyped, buildPlan, emptyChart, parseTyped } from './model.ts';
import { barSplit, drillSections } from './changes.ts';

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
