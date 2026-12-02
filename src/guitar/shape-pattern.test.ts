// The movable-shape key and the match against config/chord-videos.json: the 29 shapes the file lists, transposed copies,
// other inversions, and the same fret shape under two chord readings.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ChordVideosConfig } from '../core/types.ts';
import { chordFamily, findShapePattern, parseFretText, relativeFretKey, shapePatternKey, type ShapePatternLike } from './shape-pattern.ts';
import { parseChordSymbol } from './symbol.ts';
import type { ParsedChord } from './types.ts';
import { generateVoicings } from './voicings.ts';

const config = JSON.parse(readFileSync(new URL('../../config/chord-videos.json', import.meta.url), 'utf8')) as ChordVideosConfig;
const chord = (s: string): ParsedChord => {
  const c = parseChordSymbol(s);
  if (c.kind === 'error') throw new Error(`not a chord: ${s}`);
  return c;
};
const v = (text: string) => ({ frets: parseFretText(text)! });

describe('shapePatternKey', () => {
  it('subtracts the lowest fretted fret and keeps the string set', () => {
    expect(shapePatternKey(v('x 7 8 7 8 x'))).toBe('x-0-1-0-1-x');
    expect(shapePatternKey(v('x 5 6 5 6 x'))).toBe('x-0-1-0-1-x');
    expect(shapePatternKey(v('x 10 11 10 11 x'))).toBe('x-0-1-0-1-x');
  });
  it('tells strings sets apart: the same frets on other strings are another shape', () => {
    expect(shapePatternKey(v('x 7 8 7 8 x'))).not.toBe(shapePatternKey(v('7 8 7 8 x x')));
  });
  it('has no key for a shape with an open string or no sounding string', () => {
    expect(shapePatternKey(v('x 0 2 2 2 0'))).toBeNull();
    expect(shapePatternKey({ frets: [null, null, null, null, null, null] })).toBeNull();
  });
  it('reads the printed frets', () => {
    expect(parseFretText('x 7 8 7 8 x')).toEqual([null, 7, 8, 7, 8, null]);
    expect(parseFretText('6 x 5 7 5 x')).toEqual([6, null, 5, 7, 5, null]);
    expect(parseFretText('x 7 8')).toBeNull();
    expect(parseFretText('x 7 8 7 8 q')).toBeNull();
  });
});

describe('the pattern file', () => {
  const shapes = config.patterns.flatMap((p) => p.appliesTo.map((a) => ({ pattern: p, applies: a })));

  it('lists 29 shapes in the file this test was written against, or more', () => {
    expect(shapes.length).toBeGreaterThanOrEqual(29);
  });

  it.each(shapes.map((s) => [s.applies.chord, s.applies.frets, s.pattern.patternId] as const))('%s at %s resolves to %s', (name, frets, id) => {
    const found = findShapePattern(config.patterns, { frets: parseFretText(frets)! }, null);
    expect(found?.patternId, name).toBe(id);
  });

  it('has patterns that are each their own key, or tells the chord family apart', () => {
    const keys = new Map<string, string[]>();
    for (const p of config.patterns) keys.set(relativeFretKey(p.relativeFrets), [...(keys.get(relativeFretKey(p.relativeFrets)) ?? []), p.quality]);
    for (const [key, qualities] of keys) expect(new Set(qualities).size, key).toBe(qualities.length);
  });

  it('resolves a shape moved up or down the neck to the same pattern', () => {
    for (const p of config.patterns) {
      for (const shift of [1, 2, 5, 9]) {
        const moved = p.relativeFrets.map((f) => (f === null ? null : f + shift));
        expect(findShapePattern(config.patterns, { frets: moved }, null)?.patternId).toBe(p.patternId);
      }
    }
  });

  it('resolves voicings the engine makes for other roots', () => {
    const hits = new Set<string>();
    for (const root of ['C', 'Db', 'E', 'F#', 'Ab', 'B']) {
      for (const suffix of ['m7', '7', 'maj7', 'm7b5']) {
        const c = chord(root + suffix);
        for (const voicing of generateVoicings(c)) {
          const p = findShapePattern(config.patterns, voicing, c);
          if (!p) continue;
          hits.add(p.patternId);
          // Whatever it is matched to, the shape is the pattern's shape.
          expect(shapePatternKey(voicing)).toBe(relativeFretKey(p.relativeFrets));
        }
      }
    }
    expect(hits.size).toBeGreaterThan(8);
  });

  it('does not match a different inversion on the same strings', () => {
    // A7 as 7-d2-b7-3-5-R is x 10 11 9 10 x; the next inversion of the same chord has other relative frets.
    const a7 = findShapePattern(config.patterns, v('x 10 11 9 10 x'), chord('A7'));
    expect(a7?.patternId).toBe('7-d2-b7-3-5-R');
    const otherInversion = findShapePattern(config.patterns, v('x 7 7 6 8 x'), chord('A7'));
    expect(otherInversion?.patternId).toBe('7-d2-5-R-3-b7');
    expect(otherInversion?.patternId).not.toBe(a7?.patternId);
    // A shape no pattern has: one fret changed.
    expect(findShapePattern(config.patterns, v('x 10 11 9 14 x'), chord('A7'))).toBeNull();
    // The same frets one string over are not it either.
    expect(findShapePattern(config.patterns, v('10 11 9 10 x x'), chord('A7'))).toBeNull();
  });
});

describe('two readings of one fret shape', () => {
  const pattern = (id: string, quality: string, rel: (number | null)[]): ShapePatternLike => ({ patternId: id, quality, relativeFrets: rel });
  const half = pattern('half', 'm7b5', [null, 0, 1, 0, 1, null]);
  const dom = pattern('dom', '7', [null, 0, 1, 0, 1, null]);

  it('prefers the entry whose quality fits the chord', () => {
    expect(findShapePattern([half, dom], v('x 5 6 5 6 x'), chord('Bb9'))?.patternId).toBe('dom');
    expect(findShapePattern([half, dom], v('x 7 8 7 8 x'), chord('Em7b5'))?.patternId).toBe('half');
    expect(findShapePattern([dom, half], v('x 7 8 7 8 x'), chord('Em7b5'))?.patternId).toBe('half');
  });
  it('takes the first entry when none fits, and the only entry whatever the chord', () => {
    expect(findShapePattern([half, dom], v('x 5 6 5 6 x'), chord('Cmaj7'))?.patternId).toBe('half');
    expect(findShapePattern([half], v('x 5 6 5 6 x'), chord('Bb9'))?.patternId).toBe('half');
    expect(findShapePattern([half, dom], v('x 5 6 5 6 x'), null)?.patternId).toBe('half');
  });
  it('finds a shape of the real file under the chord it is taught for and the reading it is also used for', () => {
    const asDominant = findShapePattern(config.patterns, v('x 5 6 5 6 x'), chord('Bb9'));
    const asHalfDim = findShapePattern(config.patterns, v('x 7 8 7 8 x'), chord('Em7b5'));
    expect(asDominant?.patternId).toBe(asHalfDim?.patternId);
  });
});

describe('chordFamily', () => {
  it.each([
    ['Cmaj7', 'maj7'],
    ['C9', '7'],
    ['Cm7', 'm7'],
    ['Cm9', 'm7'],
    ['C7sus4', '7sus'],
    ['C7alt', '7alt'],
    ['C7b9', '7alt'],
    ['Cm7b5', 'm7b5'],
    ['Cdim7', 'dim7'],
    ['Cdim', 'dim'],
    ['C6', '6'],
    ['Cm6', 'm6'],
    ['C', 'major'],
    ['Cm', 'm'],
    ['Cm(maj7)', 'mMaj7'],
    ['C+', 'aug'],
  ])('%s is %s', (symbol, family) => {
    expect(chordFamily(chord(symbol))).toBe(family);
  });
  it('N.C. is none', () => {
    expect(chordFamily(chord('N.C.'))).toBe('none');
  });
});
