// Chord tones as note names, written for an instrument.
import { describe, expect, it } from 'vitest';
import { chordNotes, prettyNote } from './chord-notes.ts';
import { parseChordSymbol } from './symbol.ts';
import type { ChordSymbol } from './types.ts';

const CONCERT = { diatonic: 0, chromatic: 0 };
const ALTO = { diatonic: 5, chromatic: 9 };
const TENOR_BB = { diatonic: 8, chromatic: 14 };
const TRUMPET_BB = { diatonic: 1, chromatic: 2 };
const HORN_F = { diatonic: 4, chromatic: 7 };

function chord(text: string): ChordSymbol {
  const c = parseChordSymbol(text);
  if (c.kind !== 'chord') throw new Error(`"${text}" is not a chord`);
  return c;
}
const names = (text: string, iv = CONCERT) => chordNotes(chord(text), iv, 'plain').tones.map((t) => t.name);
const guides = (text: string, iv = CONCERT) =>
  chordNotes(chord(text), iv, 'plain')
    .tones.filter((t) => t.guide)
    .map((t) => t.name);

describe('chord tones by quality (concert)', () => {
  it.each([
    ['C', ['C', 'E', 'G']],
    ['Cmaj7', ['C', 'E', 'G', 'B']],
    ['Cm', ['C', 'Eb', 'G']],
    ['Cm7', ['C', 'Eb', 'G', 'Bb']],
    ['Cmmaj7', ['C', 'Eb', 'G', 'B']],
    ['C7', ['C', 'E', 'G', 'Bb']],
    ['Cm7b5', ['C', 'Eb', 'Gb', 'Bb']],
    ['Cdim', ['C', 'Eb', 'Gb']],
    ['Cdim7', ['C', 'Eb', 'Gb', 'A']],
    ['Caug', ['C', 'E', 'G#']],
    ['C7#5', ['C', 'E', 'G#', 'Bb']],
    ['Csus', ['C', 'F', 'G']],
    ['C7sus4', ['C', 'F', 'G', 'Bb']],
    ['Csus2', ['C', 'D', 'G']],
    ['C6', ['C', 'E', 'G', 'A']],
    ['Cm6', ['C', 'Eb', 'G', 'A']],
    ['C6/9', ['C', 'E', 'G', 'A', 'D']],
    ['Cadd9', ['C', 'E', 'G', 'D']],
  ])('%s', (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it.each([
    ['C9', ['C', 'E', 'G', 'Bb', 'D']],
    ['Cmaj9', ['C', 'E', 'G', 'B', 'D']],
    ['Cm9', ['C', 'Eb', 'G', 'Bb', 'D']],
    ['C11', ['C', 'E', 'G', 'Bb', 'D', 'F']],
    ['Cm11', ['C', 'Eb', 'G', 'Bb', 'D', 'F']],
    ['C13', ['C', 'E', 'G', 'Bb', 'D', 'A']],
    ['Cmaj13', ['C', 'E', 'G', 'B', 'D', 'A']],
    ['Cm13', ['C', 'Eb', 'G', 'Bb', 'D', 'F', 'A']],
  ])('extended: %s', (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it.each([
    ['C7b9', ['C', 'E', 'G', 'Bb', 'Db']],
    ['C7#9', ['C', 'E', 'G', 'Bb', 'D#']],
    ['C7#11', ['C', 'E', 'G', 'Bb', 'F#']],
    ['C7b13', ['C', 'E', 'G', 'Bb', 'Ab']],
    ['C7b5', ['C', 'E', 'Gb', 'Bb']],
    ['C7alt', ['C', 'E', 'Gb', 'Bb', 'Db', 'D#', 'Ab']],
    ['Cmaj7#11', ['C', 'E', 'G', 'B', 'F#']],
  ])('altered: %s', (text, expected) => {
    expect(names(text)).toEqual(expected);
  });
});

describe('guide tones', () => {
  it('are the third and seventh', () => {
    expect(guides('C7')).toEqual(['E', 'Bb']);
    expect(guides('Cm7')).toEqual(['Eb', 'Bb']);
    expect(guides('Cmaj7')).toEqual(['E', 'B']);
    expect(guides('Cdim7')).toEqual(['Eb', 'A']);
    expect(guides('Cm7b5')).toEqual(['Eb', 'Bb']);
  });
  it('are the third only on a plain triad, and the sixth stands in for the seventh', () => {
    expect(guides('C')).toEqual(['E']);
    expect(guides('C6')).toEqual(['E', 'A']);
  });
  it('are the fourth or second, and the seventh, on a suspended chord', () => {
    expect(guides('C7sus4')).toEqual(['F', 'Bb']);
    expect(guides('Csus')).toEqual(['F']);
    expect(guides('Csus2')).toEqual(['D']);
  });
});

describe('written for an instrument', () => {
  it('shows A7 for C7 on alto saxophone, with the concert symbol kept', () => {
    const n = chordNotes(chord('C7'), ALTO, 'plain');
    expect(n.symbol).toBe('A7');
    expect(n.concertSymbol).toBe('C7');
    expect(n.transposed).toBe(true);
    expect(n.tones.map((t) => t.name)).toEqual(['A', 'C#', 'E', 'G']);
    expect(n.tones.filter((t) => t.guide).map((t) => t.name)).toEqual(['C#', 'G']);
  });
  it('does not mark a concert instrument as transposed', () => {
    const n = chordNotes(chord('C7'), CONCERT, 'plain');
    expect(n.transposed).toBe(false);
    expect(n.symbol).toBe('C7');
  });
  it('spells for B flat instruments and the horn in F', () => {
    expect(names('Cmaj7', TRUMPET_BB)).toEqual(['D', 'F#', 'A', 'C#']);
    expect(names('Bb7', TRUMPET_BB)).toEqual(['C', 'E', 'G', 'Bb']);
    expect(chordNotes(chord('Bb7'), TENOR_BB, 'plain').symbol).toBe('C7');
    expect(names('C7', HORN_F)).toEqual(['G', 'B', 'D', 'F']);
  });
  it('uses flats in flat keys', () => {
    expect(names('Eb7', ALTO)).toEqual(['C', 'E', 'G', 'Bb']);
    expect(names('F7', ALTO)).toEqual(['D', 'F#', 'A', 'C']);
    expect(names('Ab7', ALTO)).toEqual(['F', 'A', 'C', 'Eb']);
  });
  it('never writes B sharp, E sharp, C flat, F flat or a double accidental', () => {
    const symbols = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'C#', 'D#', 'G#', 'A#'];
    const suffixes = ['', 'maj7', 'm7', '7', 'm7b5', 'dim7', 'aug', '7alt', '13', '7b9', '7#9', '7#11', 'm11', '6/9', 'maj7#11'];
    for (const iv of [CONCERT, ALTO, TRUMPET_BB, TENOR_BB, HORN_F]) {
      for (const r of symbols) {
        for (const s of suffixes) {
          const tones = names(r + s, iv);
          for (const name of tones) expect(name, `${r}${s}`).toMatch(/^[A-G][#b]?$/);
          // E sharp, B sharp, C flat and F flat appear only where the plain neighbour would repeat a letter.
          if (tones.some((n) => ['E#', 'B#', 'Cb', 'Fb'].includes(n))) {
            const plain = tones.map((n) => (['E#', 'B#', 'Cb', 'Fb'].includes(n) ? { 'E#': 'F', 'B#': 'C', Cb: 'B', Fb: 'E' }[n]! : n));
            expect(new Set(plain.map((n) => n[0])).size, `${r}${s}`).toBeLessThan(plain.length);
          }
        }
      }
    }
  });
  it('writes a diminished seventh with a natural sixth, not a double flat seventh', () => {
    expect(names('Bbdim7')).toEqual(['Bb', 'Db', 'E', 'G']);
  });
  it('writes the E sharp root of G sharp minor as F, and spells the rest from F', () => {
    expect(names('G#m7', ALTO)).toEqual(['F', 'Ab', 'C', 'Eb']);
  });
});

describe('transposed roots are spelled as a chart would print them', () => {
  it('writes concert B major seventh on alto saxophone as A flat major seventh', () => {
    const n = chordNotes(chord('Bmaj7'), ALTO, 'plain');
    expect(n.symbol).toBe('Abmaj7');
    expect(n.tones.map((t) => t.name)).toEqual(['Ab', 'C', 'Eb', 'G']);
  });
  it('prefers flat dominant roots', () => {
    expect(names('B7', ALTO)).toEqual(['Ab', 'C', 'Eb', 'Gb']);
    expect(chordNotes(chord('F#7'), ALTO, 'plain').symbol).toBe('Eb7');
    expect(chordNotes(chord('F#maj7'), TRUMPET_BB, 'plain').symbol).toBe('Abmaj7');
  });
  it('keeps a sharp root where the sharp spelling is clean', () => {
    expect(chordNotes(chord('Bm7'), ALTO, 'plain').symbol).toBe('G#m7');
    expect(names('Bm7', ALTO)).toEqual(['G#', 'B', 'D#', 'F#']);
  });
  it('spells a slash bass like the chord tone it matches', () => {
    const n = chordNotes(chord('Bmaj7/D#'), ALTO, 'plain');
    expect(n.symbol).toBe('Abmaj7/C');
  });
  // 7#9 and 7alt are left out: their sharp ninth is a minor third above the root and can need a double sharp, which the app writes as the natural (B7#9 shows D and D sharp).
  // Two chords are exempt, the one place this and the rule that a root never changes with its extensions cannot both hold:
  // A flat 7 flat 9 (its flat ninth is B double flat, written A beside the root A flat) and C sharp 7 sharp 11 (its sharp
  // eleventh is F double sharp, written G beside the fifth G sharp). Writing either root the other way would move the root of
  // every A flat 7 or C sharp 7 chord, which is what the table test below rules out.
  it('uses distinct letters for every root, common quality and instrument where seven letters allow it', () => {
    const roots = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];
    const qualities = ['', 'm', 'maj7', 'm7', '7', 'm7b5', 'dim', 'dim7', 'aug', 'sus', 'sus2', '7sus4', '6', 'm6', '9', 'maj9', 'm9', '11', 'm11', '13', 'm13', 'maj13', '7b9', '7#11', '7b13', '7b5', '7#5', 'add9', '6/9', 'maj7#11', 'mmaj7'];
    for (const iv of [ALTO, TRUMPET_BB, HORN_F]) {
      for (const r of roots) {
        for (const q of qualities) {
          const n = chordNotes(chord(r + q), iv, 'plain');
          const letters = n.tones.map((t) => t.name[0]);
          if (n.symbol === 'Ab7b9' || n.symbol === 'C#7#11') continue;
          expect(new Set(letters).size, `${r}${q} written ${n.symbol}: ${n.tones.map((t) => t.name).join(' ')}`).toBe(letters.length);
          for (const t of n.tones) expect(t.name).toMatch(/^[A-G][#b]?$/);
        }
      }
    }
  });
});

describe('slash chords', () => {
  it('give the written bass note', () => {
    const n = chordNotes(chord('C/E'), ALTO, 'plain');
    expect(n.symbol).toBe('A/C#');
    expect(n.bass).toBe('C#');
    expect(n.tones.map((t) => t.name)).toEqual(['A', 'C#', 'E']);
  });
  it('have no bass note otherwise', () => {
    expect(chordNotes(chord('C7'), CONCERT, 'plain').bass).toBeNull();
  });
});

describe('symbol style', () => {
  it('follows the chart style', () => {
    const n = chordNotes(chord('Bbmaj7'), ALTO, 'jazz');
    expect(n.symbol).toBe('GΔ');
    expect(n.concertSymbol).toBe('B♭Δ');
  });
});

describe('prettyNote', () => {
  it('shows flats and sharps as symbols', () => {
    expect(prettyNote('Bb')).toBe('B♭');
    expect(prettyNote('F#')).toBe('F♯');
    expect(prettyNote('B')).toBe('B');
  });
});

// ---- one written root per chord family ------------------------------------------------------------------------------

const TENOR = TENOR_BB;
const CONCERT_ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
/** The written root of a symbol: its symbol with the suffix cut off. */
const rootOf = (text: string, iv: typeof ALTO): string => chordNotes(chord(text), iv, 'plain').root;

describe('the written root does not depend on the extensions', () => {
  // Concert dominant roots C Db D Eb E F F# G Ab A Bb B, written for each instrument. The concert row keeps the chart's own spelling.
  const EXPECT: Record<string, readonly string[]> = {
    alto: ['A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab'],
    tenor: ['D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'C', 'C#'],
    concert: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'],
  };
  const IV = { alto: ALTO, tenor: TENOR, concert: CONCERT };
  const SUFFIXES = ['7', '9', '13', '7b9', '7#9', '7#11', '7b13', '7alt', '7sus4', '11', '7b5', '7#5'];

  for (const [inst, roots] of Object.entries(EXPECT)) {
    it(`gives each of the 12 concert dominants one written root on ${inst}, whatever follows the 7`, () => {
      CONCERT_ROOTS.forEach((r, i) => {
        for (const suffix of SUFFIXES) expect(rootOf(r + suffix, IV[inst as keyof typeof IV]), `${r}${suffix} on ${inst}`).toBe(roots[i]);
      });
    });
  }

  it('writes concert E7, E9 and E7b9 on alto saxophone on one root: C sharp', () => {
    expect(['E7', 'E9', 'E7b9', 'E13', 'E7#11'].map((t) => chordNotes(chord(t), ALTO, 'plain').symbol)).toEqual(['C#7', 'C#9', 'C#7b9', 'C#13', 'C#7#11']);
  });

  it('keeps one root across the extensions for the other families too, on every instrument', () => {
    const FAMILIES: Record<string, readonly string[]> = {
      maj: ['maj7', 'maj9', 'maj13', 'maj7#11', '6', '6/9', 'add9', 'maj7#5'],
      min: ['m7', 'm9', 'm11', 'm13', 'm6', 'madd9'],
      mmaj: ['mmaj7', 'mmaj9'],
      hdim: ['m7b5', 'm11b5'],
    };
    for (const iv of [ALTO, TENOR, TRUMPET_BB, HORN_F]) {
      for (const r of CONCERT_ROOTS) {
        for (const [family, suffixes] of Object.entries(FAMILIES)) {
          const roots = new Set(suffixes.map((s) => rootOf(r + s, iv)));
          expect([...roots], `${r} ${family} on ${iv.chromatic}`).toHaveLength(1);
        }
      }
    }
  });

  it('spells the chord tones from the chosen root, with the chart convention (C flat is written B)', () => {
    // Concert B7 on alto is A flat 7: A flat, C, E flat, G flat. Concert E7 is C sharp 7: C sharp, F, G sharp, B.
    expect(names('B7', ALTO)).toEqual(['Ab', 'C', 'Eb', 'Gb']);
    expect(names('E7', ALTO)).toEqual(['C#', 'F', 'G#', 'B']);
    expect(names('E7b9', ALTO)).toEqual(['C#', 'F', 'G#', 'B', 'D']);
  });
});

describe('a chord put in by a reharmonization is spelled from its target', () => {
  const lead = (target: string, by: { diatonic: number; chromatic: number }) => ({ target: chord(target), by });
  const FIFTH = { diatonic: 4, chromatic: 7 };
  const FLAT_SECOND = { diatonic: 1, chromatic: 1 };
  const SECOND = { diatonic: 1, chromatic: 2 };

  it('writes the V7 of F sharp minor as C sharp 7 on alto, where a chart chord E7 is the same pitch class', () => {
    // Concert Am7 is F sharp minor 7 on alto; its V7 is concert E7. Both spellings of one pitch class are right in their place.
    expect(chordNotes(chord('Am7'), ALTO, 'plain').symbol).toBe('F#m7');
    const v = chordNotes(chord('E7'), ALTO, 'plain', lead('Am7', FIFTH));
    expect(v.symbol).toBe('C#7');
    expect(v.tones.map((t) => t.name)).toEqual(['C#', 'F', 'G#', 'B']);
    expect(chordNotes(chord('E7b9'), ALTO, 'plain', lead('Am7', FIFTH)).symbol).toBe('C#7b9');
  });

  it('writes a tritone substitute as the flat second above its written target', () => {
    // Concert Db7 into C: written Bb7 on alto (target A) and Eb7 on tenor (target D).
    expect(chordNotes(chord('Db7'), ALTO, 'plain', lead('Cmaj7', FLAT_SECOND)).symbol).toBe('Bb7');
    expect(chordNotes(chord('Db7'), TENOR, 'plain', lead('Cmaj7', FLAT_SECOND)).symbol).toBe('Eb7');
    // Concert Bb7 into E (alto target C sharp): D, the flat second of C sharp is D.
    expect(chordNotes(chord('Bb7'), ALTO, 'plain', lead('Emaj7', FLAT_SECOND)).symbol).toBe('D7');
  });

  it('writes a ii-V from its target: the two a step above and the five a fifth above', () => {
    // The two is a step above its target and the five a fifth above: into concert Cm7 (alto A minor) the two is B minor 7; into Bm7 the five is D sharp 7.
    expect(chordNotes(chord('Dm7'), ALTO, 'plain', lead('Cm7', SECOND)).symbol).toBe('Bm7');
    expect(chordNotes(chord('F#7'), ALTO, 'plain', lead('Bm7', FIFTH)).symbol).toBe('D#7');
    expect(chordNotes(chord('F#7'), TENOR, 'plain', lead('Bm7', FIFTH)).symbol).toBe('G#7');
  });

  it('is the same for a concert instrument, which keeps the engine spelling, and reports the written root', () => {
    expect(chordNotes(chord('C#7'), CONCERT, 'plain', lead('F#m7', FIFTH)).symbol).toBe('C#7');
    expect(chordNotes(chord('E7'), ALTO, 'plain').root).toBe('C#');
  });
});
