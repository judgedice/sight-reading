// Chord-box model and the text rendering.
import { describe, expect, it } from 'vitest';
import { describeVoicing, fingerText, fretText, outerNotes, toChordDiagram } from './diagram.ts';
import { parseChordSymbol } from './symbol.ts';
import { generateVoicings } from './voicings.ts';
import type { ChordSymbol, Voicing } from './types.ts';

function pick(symbol: string, id: string): { chord: ChordSymbol; voicing: Voicing } {
  const chord = parseChordSymbol(symbol);
  if (chord.kind !== 'chord') throw new Error(symbol);
  const voicing = generateVoicings(chord).find((v) => v.id === id);
  if (!voicing) throw new Error(`${symbol} has no ${id}`);
  return { chord, voicing };
}

describe('toChordDiagram', () => {
  it('draws a shape near the nut from fret 1', () => {
    const { voicing } = pick('Cmaj7', 'x-3-2-4-x-x');
    expect(toChordDiagram(voicing)).toEqual({
      baseFret: 1,
      rows: 5,
      strings: 6,
      dots: [
        { string: 1, row: 3, fret: 3, finger: 2, degree: 'R', note: 'C' },
        { string: 2, row: 2, fret: 2, finger: 1, degree: '3', note: 'E' },
        { string: 3, row: 4, fret: 4, finger: 3, degree: '7', note: 'B' },
      ],
      barres: [],
      mutes: [0, 4, 5],
      opens: [],
      fingers: [null, 2, 1, 3, null, null],
    });
  });

  it('starts the box at the position higher up and places the barre', () => {
    const { voicing } = pick('Gm7', 'x-10-12-10-11-x');
    const d = toChordDiagram(voicing);
    expect(d.baseFret).toBe(10);
    expect(d.dots.map((x) => [x.string, x.row, x.finger])).toEqual([
      [1, 1, 1],
      [2, 3, 3],
      [3, 1, 1],
      [4, 2, 2],
    ]);
    expect(d.barres).toEqual([{ row: 1, fret: 10, fromString: 1, toString: 3, finger: 1 }]);
    expect(d.mutes).toEqual([0, 5]);
  });

  it('marks open strings and gives them no dot', () => {
    const { voicing } = pick('Dm7', 'x-x-0-2-1-1');
    const d = toChordDiagram(voicing);
    expect(d.opens).toEqual([2]);
    expect(d.mutes).toEqual([0, 1]);
    expect(d.dots.map((x) => x.string)).toEqual([3, 4, 5]);
    expect(d.baseFret).toBe(1);
  });

  it('every dot of every shape fits in the five rows', () => {
    for (const symbol of ['Cmaj7', 'F#m7b5', 'Bb7alt', 'Ab13', 'Edim7', 'Gsus']) {
      const chord = parseChordSymbol(symbol);
      if (chord.kind !== 'chord') throw new Error(symbol);
      for (const v of generateVoicings(chord)) {
        const d = toChordDiagram(v);
        expect(d.rows).toBe(5);
        expect(d.dots.length + d.opens.length + d.mutes.length).toBe(6);
        for (const dot of d.dots) {
          expect(dot.row).toBeGreaterThanOrEqual(1);
          expect(dot.row).toBeLessThanOrEqual(5);
          expect(dot.fret).toBe(d.baseFret + dot.row - 1);
        }
      }
    }
  });
});

describe('describeVoicing', () => {
  it('reads frets, fingers, chord, family and position', () => {
    const shell = pick('Cmaj7', 'x-3-2-4-x-x');
    expect(describeVoicing(shell.voicing, shell.chord)).toBe('x 3 2 4 x x, fingers - 2 1 3 - -, C major 7, shell, 2nd position');
    const drop2 = pick('Cm7', 'x-3-5-3-4-x');
    expect(describeVoicing(drop2.voicing, drop2.chord)).toBe('x 3 5 3 4 x, fingers - 1 3 1 2 -, C minor 7, drop 2, finger 1 barre at fret 3, 3rd position');
    const open = pick('Dm7', 'x-x-0-2-1-1');
    expect(describeVoicing(open.voicing, open.chord)).toBe('x x 0 2 1 1, fingers - - 0 2 1 1, D minor 7, drop 2, finger 1 barre at fret 1, 1st position');
    const high = pick('Cmaj7', 'x-x-10-12-12-12');
    expect(describeVoicing(high.voicing, high.chord)).toContain('10th position');
    expect(fretText(shell.voicing)).toBe('x 3 2 4 x x');
    expect(fingerText(shell.voicing)).toBe('- 2 1 3 - -');
  });
});

describe('outerNotes', () => {
  it('names the bottom and the top note of two shapes of one chord', () => {
    // F7 near the 5th fret: E♭ A C F. F7 near the 8th: F C E♭ A.
    expect(outerNotes(pick('F7', 'x-6-7-5-6-x').voicing)).toEqual({ low: 'E♭', high: 'F' });
    expect(outerNotes(pick('F7', 'x-8-10-8-10-x').voicing)).toEqual({ low: 'F', high: 'A' });
    expect(outerNotes(pick('F#m7', 'x-9-11-9-10-x').voicing)).toEqual({ low: 'F♯', high: 'A' });
    expect(outerNotes(pick('Bbmaj7', 'x-x-7-7-6-x').voicing)).toEqual({ low: 'A', high: 'F' });
  });

  it('goes by pitch, not by string, and has nothing to say about a shape with no notes', () => {
    const { voicing } = pick('Cmaj7', 'x-3-2-4-x-x');
    expect(outerNotes({ ...voicing, notes: [...voicing.notes].reverse() })).toEqual({ low: 'C', high: 'B' });
    expect(outerNotes({ ...voicing, notes: [] })).toBeNull();
  });
});
