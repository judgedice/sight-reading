// Finger assignment against fingerings every guitarist knows, plus the hard limits.
import { describe, expect, it } from 'vitest';
import { assignFingers } from './fingering.ts';

const parse = (text: string): (number | null)[] => text.split(' ').map((t) => (t === 'x' ? null : Number(t)));
const show = (fingers: readonly (number | null)[]): string => fingers.map((f) => f ?? '-').join(' ');

describe('assignFingers', () => {
  it.each([
    // jazz grips
    ['x 3 2 4 x x', '- 2 1 3 - -', 'Cmaj7 shell'],
    ['3 2 3 x x x', '2 1 3 - - -', 'G7 shell'],
    ['x 3 2 3 3 x', '- 2 1 3 4 -', 'C9'],
    ['x 3 2 3 2 x', '- 2 1 3 1 -', 'C7b9'],
    ['x 3 2 3 4 x', '- 2 1 3 4 -', 'C7#9'],
    ['x 3 2 4 3 x', '- 2 1 4 3 -', 'Cmaj9'],
    ['x 3 2 2 3 x', '- 2 1 1 3 -', 'C6/9'],
    ['3 x 4 4 3 x', '1 - 3 4 2 -', 'Gmaj7 drop 3'],
    ['3 x 3 3 3 x', '2 - 3 3 3 -', 'Gm7 drop 3'],
    ['x 5 7 5 6 x', '- 1 3 1 2 -', 'Dm7 drop 2'],
    ['x 3 5 4 5 x', '- 1 3 2 4 -', 'Cmaj7 drop 2'],
    ['x 7 7 5 8 x', '- 2 3 1 4 -', 'Am7 drop 2'],
    ['x x 5 5 5 5', '- - 1 1 1 1', 'Am7 drop 2 barre'],
    // open-position and barre chords
    ['0 2 2 1 0 0', '- 2 3 1 - -', 'E'],
    ['x 0 2 2 1 0', '- - 2 3 1 -', 'Am'],
    ['x 3 2 0 1 0', '- 3 2 - 1 -', 'C'],
    ['x x 0 2 3 2', '- - - 1 3 2', 'D'],
    ['3 2 0 0 0 3', '2 1 - - - 3', 'G'],
    ['x x 0 2 1 2', '- - - 2 1 3', 'D7'],
    ['x 2 1 2 0 2', '- 2 1 3 - 4', 'B7'],
    ['1 3 3 2 1 1', '1 3 4 2 1 1', 'F barre'],
    ['x 2 4 4 3 2', '- 1 3 4 2 1', 'Bm barre'],
    ['5 7 5 5 5 5', '1 3 1 1 1 1', 'Am7 barre'],
  ])('%s -> %s (%s)', (frets, fingers) => {
    const f = assignFingers(parse(frets));
    expect(f).not.toBeNull();
    expect(show(f!.fingers)).toBe(fingers);
  });

  it('marks barres with their finger, fret and strings', () => {
    expect(assignFingers(parse('x 5 7 5 6 x'))!.barres).toEqual([{ finger: 1, fret: 5, fromString: 1, toString: 3 }]);
    expect(assignFingers(parse('1 3 3 2 1 1'))!.barres).toEqual([{ finger: 1, fret: 1, fromString: 0, toString: 5 }]);
    expect(assignFingers(parse('3 x 3 3 3 x'))!.barres).toEqual([{ finger: 3, fret: 3, fromString: 2, toString: 4 }]);
    expect(assignFingers(parse('x 3 2 4 x x'))!.barres).toEqual([]);
  });

  it('does not depend on where the grip is on the neck', () => {
    const low = assignFingers(parse('x 3 5 3 4 x'))!;
    const high = assignFingers(parse('x 10 12 10 11 x'))!;
    expect(high.fingers).toEqual(low.fingers);
    expect(high.effort).toBe(low.effort);
    expect(high.barres).toEqual(low.barres.map((b) => ({ ...b, fret: b.fret + 7 })));
  });

  it('rejects what a hand cannot reach', () => {
    expect(assignFingers(parse('1 x x x x 7'))).toBeNull(); // six frets apart
    expect(assignFingers(parse('x 1 2 3 4 5'))).toBeNull(); // five fingers
    expect(assignFingers(parse('1 x 3 x 5 6'))).toBeNull(); // index to little finger over five frets
  });

  it('prefers separate fingers to a barre that would have to damp a string', () => {
    const f = assignFingers(parse('3 x 3 4 x x'))!; // G7 shell
    expect(show(f.fingers)).toBe('1 - 2 3 - -');
    expect(f.mutedUnderBarre).toBe(0);
  });

  it('handles open strings and silence', () => {
    expect(assignFingers(parse('0 0 0 0 0 0'))).toEqual({ fingers: [null, null, null, null, null, null], barres: [], effort: 0, mutedUnderBarre: 0 });
    expect(assignFingers(parse('x x x x x x'))!.fingers).toEqual([null, null, null, null, null, null]);
  });

  it('effort grows with stretch', () => {
    const relaxed = assignFingers(parse('x 3 2 4 x x'))!.effort;
    const stretched = assignFingers(parse('x 3 x 2 5 x'))!.effort;
    expect(relaxed).toBe(0);
    expect(stretched).toBeGreaterThan(relaxed);
  });
});
