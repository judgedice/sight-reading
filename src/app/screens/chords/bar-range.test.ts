import { describe, expect, it } from 'vitest';
import { moveEnd, nearestBar } from './bar-range.ts';

const BARS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

describe('moving one end of a bar range', () => {
  it('moves the first bar and leaves the last where it is', () => {
    expect(moveEnd(BARS, { from: 1, to: 8 }, 'from', 3)).toEqual({ from: 3, to: 8 });
  });
  it('pushes the other end along when the ends would cross', () => {
    expect(moveEnd(BARS, { from: 2, to: 4 }, 'from', 7)).toEqual({ from: 7, to: 7 });
    expect(moveEnd(BARS, { from: 6, to: 9 }, 'to', 2)).toEqual({ from: 2, to: 2 });
  });
  it('draws the other end in when the range would be longer than the limit', () => {
    expect(moveEnd(BARS, { from: 1, to: 8 }, 'to', 12, 8)).toEqual({ from: 5, to: 12 });
    expect(moveEnd(BARS, { from: 5, to: 12 }, 'from', 2, 8)).toEqual({ from: 2, to: 9 });
  });
  it('takes the nearest bar the chart has when asked for one it does not', () => {
    const gappy = [1, 2, 5, 6];
    expect(nearestBar(gappy, 4)).toBe(5);
    expect(moveEnd(gappy, { from: 1, to: 6 }, 'from', 3)).toEqual({ from: 2, to: 6 });
  });
  it('leaves the range alone for a chart with no bars', () => {
    expect(moveEnd([], { from: 1, to: 2 }, 'to', 5)).toEqual({ from: 1, to: 2 });
  });
});
