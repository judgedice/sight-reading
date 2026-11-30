// Voicing generator: textbook shapes by exact fret pattern (notes recomputed here from the tuning, not trusted), and a
// sweep over 12 roots times every chord type for chord tones, span, fingers and string patterns.
import { describe, expect, it } from 'vitest';
import { parseChordSymbol } from './symbol.ts';
import { DEGREES } from './tones.ts';
import { generateVoicings, STANDARD_TUNING, voicingId } from './voicings.ts';
import type { ChordSymbol, Voicing, VoicingFamily } from './types.ts';

function chord(text: string): ChordSymbol {
  const c = parseChordSymbol(text);
  if (c.kind !== 'chord') throw new Error(`not a chord: ${text}`);
  return c;
}

const LETTER_PC: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Pitch class of a note name such as "Bb" or "F#", computed independently of the package. */
function namePc(name: string): number {
  let pc = LETTER_PC[name.charAt(0)]!;
  for (const ch of name.slice(1)) pc += ch === '#' ? 1 : -1;
  return ((pc % 12) + 12) % 12;
}
const parseFrets = (text: string): (number | null)[] => text.split(' ').map((t) => (t === 'x' ? null : Number(t)));
/** Pitch classes sounded by a fret pattern in standard tuning (E A D G B E), lowest string first. */
function soundedPcs(frets: readonly (number | null)[]): number[] {
  const open = [40, 45, 50, 55, 59, 64];
  return frets.flatMap((f, s) => (f === null ? [] : [(open[s]! + f) % 12]));
}

/** [symbol, frets, family, notes low to high]. Standard shapes, each checked against its own note names below. */
const TEXTBOOK: readonly (readonly [string, string, VoicingFamily, string])[] = [
  // shells, root on string 6 or 5
  ['Cmaj7', 'x 3 2 4 x x', 'shell', 'C E B'],
  ['Cmaj7', '8 x 9 9 x x', 'shell', 'C B E'],
  ['C7', '8 x 8 9 x x', 'shell', 'C Bb E'],
  ['Cm7', '8 x 8 8 x x', 'shell', 'C Bb Eb'],
  ['G7', '3 2 3 x x x', 'shell', 'G B F'],
  ['Gmaj7', '3 2 4 x x x', 'shell', 'G B F#'],
  ['Gm7', '3 1 3 x x x', 'shell', 'G Bb F'],
  ['Dm7', 'x 5 3 5 x x', 'shell', 'D F C'],
  ['C7', 'x 3 2 3 x x', 'shell', 'C E Bb'],
  ['Cm7', 'x 3 x 3 4 x', 'shell', 'C Bb Eb'],
  ['C6', 'x 3 2 2 x x', 'shell', 'C E A'],
  ['Bdim7', '7 x 6 7 x x', 'shell', 'B Ab D'],
  // drop 2 on strings 5-4-3-2
  ['Dm7', 'x 5 7 5 6 x', 'drop-2', 'D A C F'],
  ['G7', 'x 5 5 4 6 x', 'drop-2', 'D G B F'],
  ['Cmaj7', 'x 3 5 4 5 x', 'drop-2', 'C G B E'],
  ['Em7b5', 'x 7 8 7 8 x', 'drop-2', 'E Bb D G'],
  ['C7', 'x 3 5 3 5 x', 'drop-2', 'C G Bb E'],
  ['Cm7', 'x 3 5 3 4 x', 'drop-2', 'C G Bb Eb'],
  ['Dm7b5', 'x 5 6 5 6 x', 'drop-2', 'D Ab C F'],
  ['Bbmaj7', 'x 1 3 2 3 x', 'drop-2', 'Bb F A D'],
  // drop 2 on strings 4-3-2-1
  ['Cmaj7', 'x x 10 12 12 12', 'drop-2', 'C G B E'],
  ['Dm7', 'x x 0 2 1 1', 'drop-2', 'D A C F'],
  ['G7', 'x x 3 4 3 3', 'drop-2', 'F B D G'],
  ['Cmaj7', 'x x 5 5 5 7', 'drop-2', 'G C E B'],
  ['Am7', 'x x 5 5 5 5', 'drop-2', 'G C E A'],
  ['C#dim7', 'x x 2 3 2 3', 'drop-2', 'E Bb C# G'],
  // drop 3 on strings 6-4-3-2 and 5-3-2-1
  ['Gmaj7', '3 x 4 4 3 x', 'drop-3', 'G F# B D'],
  ['G7', '3 x 3 4 3 x', 'drop-3', 'G F B D'],
  ['Gm7', '3 x 3 3 3 x', 'drop-3', 'G F Bb D'],
  ['Gm7b5', '3 x 3 3 2 x', 'drop-3', 'G F Bb Db'],
  ['G6', '3 x 2 4 3 x', 'drop-3', 'G E B D'],
  ['Gdim7', '3 x 2 3 2 x', 'drop-3', 'G Fb Bb Db'],
  ['Cmaj7', 'x 3 x 4 5 3', 'drop-3', 'C B E G'],
  ['Cm7', 'x 3 x 3 4 3', 'drop-3', 'C Bb Eb G'],
  // substitutions: 13 for 5, altered 5, sus for 3
  ['G13', '3 x 3 4 5 x', 'drop-3', 'G F B E'],
  ['G7b13', '3 x 3 4 4 x', 'drop-3', 'G F B Eb'],
  ['G7sus', '3 x 3 5 3 x', 'drop-3', 'G F C D'],
  ['G13', 'x x 3 4 5 5', 'drop-2', 'F B E A'],
  ['Cmaj9', 'x x 2 4 3 3', 'drop-2', 'E B D G'],
  ['A7alt', 'x x 5 6 6 6', 'drop-2', 'G C# F Bb'],
  // shells with a colour tone
  ['C9', 'x 3 2 3 3 x', 'shell-extended', 'C E Bb D'],
  ['C7#9', 'x 3 2 3 4 x', 'shell-extended', 'C E Bb D#'],
  ['C7b9', 'x 3 2 3 2 x', 'shell-extended', 'C E Bb Db'],
  ['Cmaj9', 'x 3 2 4 3 x', 'shell-extended', 'C E B D'],
  ['Cm9', 'x 3 1 3 3 x', 'shell-extended', 'C Eb Bb D'],
  ['C6/9', 'x 3 2 2 3 x', 'shell-extended', 'C E A D'],
  // rootless three-note guide-tone shapes
  ['G13', 'x x 3 4 5 x', 'guide-tone', 'F B E'],
  ['G7', 'x x 3 4 3 x', 'guide-tone', 'F B D'],
  ['C9', 'x x 2 3 3 x', 'guide-tone', 'E Bb D'],
  ['Dm9', 'x x 3 5 5 x', 'guide-tone', 'F C E'],
  ['G7#9', 'x x 9 10 11 x', 'guide-tone', 'B F A#'],
];

describe('generateVoicings: textbook shapes', () => {
  it('covers at least 25 shapes across all five families', () => {
    expect(TEXTBOOK.length).toBeGreaterThanOrEqual(25);
    expect(new Set(TEXTBOOK.map((t) => t[2])).size).toBe(5);
  });

  it.each(TEXTBOOK)('%s as %s (%s: %s)', (symbol, fretText, family, noteText) => {
    const c = chord(symbol);
    const frets = parseFrets(fretText);
    const names = noteText.split(' ');
    // The table itself: the frets really sound these notes, and they all belong to the chord as written here.
    expect(soundedPcs(frets)).toEqual(names.map(namePc));
    const v = generateVoicings(c).find((x) => x.id === voicingId(frets));
    expect(v, `${symbol} should have ${fretText}`).toBeDefined();
    expect(v!.family).toBe(family);
    expect(v!.frets).toEqual(frets);
    expect(v!.notes.map((n) => n.name)).toEqual(names);
    expect(v!.notes.map((n) => n.pc)).toEqual(names.map(namePc));
  });

  it('names the chord degrees', () => {
    const find = (symbol: string, fretText: string): Voicing => generateVoicings(chord(symbol)).find((x) => x.id === voicingId(parseFrets(fretText)))!;
    expect(find('Cmaj7', 'x 3 2 4 x x').notes.map((n) => n.degree)).toEqual(['R', '3', '7']);
    expect(find('Dm7', 'x 5 7 5 6 x').notes.map((n) => n.degree)).toEqual(['R', '5', 'b7', 'b3']);
    expect(find('G13', 'x x 3 4 5 x').notes.map((n) => n.degree)).toEqual(['b7', '3', '13']);
    expect(find('A7alt', 'x x 5 6 6 6').notes.map((n) => n.degree)).toEqual(['b7', '3', 'b13', 'b9']);
    expect(find('G7sus', '3 x 3 5 3 x').notes.map((n) => n.degree)).toEqual(['R', 'b7', '4', '5']);
    expect(find('Gdim7', '3 x 2 3 2 x').notes.map((n) => n.degree)).toEqual(['R', 'bb7', 'b3', 'b5']);
  });

  it('describes position, span, mutes and substitutions', () => {
    const all = generateVoicings(chord('G7'));
    const shell = all.find((v) => v.id === '3-x-3-4-x-x')!;
    expect(shell).toMatchObject({ position: 3, span: 2, innerMutes: 1, awkward: false, rootless: false, omittedColours: 0 });
    expect(shell.addedTones).toEqual([]);
    const thirteenth = all.find((v) => v.id === 'x-x-3-4-5-x')!;
    expect(thirteenth).toMatchObject({ rootless: true, family: 'guide-tone' });
    expect(thirteenth.addedTones).toEqual(['13']); // plain G7 does not name the 13
    expect(generateVoicings(chord('G13')).find((v) => v.id === 'x-x-3-4-5-x')!.addedTones).toEqual([]);
    // G7b9 names the b9: a shell leaves it out, the x 5 6 4 6 x diminished shape has it.
    const b9 = generateVoicings(chord('G7b9'));
    expect(b9.find((v) => v.id === '3-2-3-x-x-x')!.omittedColours).toBe(1);
    expect(b9.find((v) => v.notes.some((n) => n.degree === 'b9'))!.omittedColours).toBe(0);
  });

  it('a diminished 7 repeats the same grip every three frets', () => {
    const ids = new Set(generateVoicings(chord('C#dim7')).map((v) => v.id));
    for (const base of [2, 5, 8, 11]) expect(ids.has(`x-x-${base}-${base + 1}-${base}-${base + 1}`)).toBe(true);
  });

  it('flags an unplayed string above an open string as awkward', () => {
    const v = generateVoicings(chord('Cmaj7')).filter((x) => x.awkward);
    expect(v.length).toBeGreaterThan(0);
    for (const x of v) expect(x.innerMutes).toBe(1);
    expect(v.some((x) => x.id === '0-x-0-0-0-x')).toBe(true);
  });

  it('N.C. has no voicings', () => {
    expect(generateVoicings({ kind: 'no-chord', symbol: 'N.C.' })).toEqual([]);
  });

  it('honours tuning, fret count and span', () => {
    const c = chord('Cmaj7');
    for (const v of generateVoicings(c, { fretCount: 7 })) expect(Math.max(...v.frets.map((f) => f ?? 0))).toBeLessThanOrEqual(7);
    for (const v of generateVoicings(c, { maxSpan: 3 })) expect(v.span).toBeLessThanOrEqual(3);
    expect(generateVoicings(c, { maxSpan: 3 }).length).toBeLessThan(generateVoicings(c).length);
    // A whole step down: every shape moves two frets up.
    const down = generateVoicings(c, { tuning: STANDARD_TUNING.map((m) => m - 2) });
    expect(down.some((v) => v.id === 'x-5-4-6-x-x')).toBe(true);
    expect(() => generateVoicings(c, { tuning: [40, 45, 50, 55] })).toThrow(RangeError);
    expect(() => generateVoicings(c, { fretCount: 0 })).toThrow(RangeError);
    expect(() => generateVoicings(c, { maxSpan: 9 })).toThrow(RangeError);
  });

  it('is deterministic and sorted by position', () => {
    const a = generateVoicings(chord('F#m7b5'));
    const b = generateVoicings(chord('F♯ø'));
    expect(b.map((v) => v.id)).toEqual(a.map((v) => v.id));
    for (let i = 1; i < a.length; i++) expect(a[i]!.position).toBeGreaterThanOrEqual(a[i - 1]!.position);
  });
});

const ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const TYPES = [
  '', 'm', '6', 'm6', '6/9', 'm6/9', 'add9', 'madd9', 'maj7', 'maj9', 'maj13', 'maj7#11', 'maj7#5', 'maj9#11',
  'm7', 'm9', 'm11', 'm13', 'mMaj7', 'mMaj9', '7', '9', '11', '13', 'sus', 'sus2', '7sus', '9sus', '13sus', '7sus2',
  '7b5', '7#5', '7b9', '7#9', '7#11', '7b13', '9#11', '9b13', '13b9', '13#11', '7b9b13', '7#9b13', '7b5b9', '7#5#9',
  '7b9#11', '7b5#5', '7b9#9', '7alt', 'm7b5', 'm9b5', 'm11b5', 'dim', 'dim7', 'aug', 'maj7/E', '7/Bb',
];

/** The 3rd (or the tone standing in for it) and the 7th or 6th the symbol asks for, worked out here from the symbol. */
function requiredPcs(c: ChordSymbol): number[] {
  const minorThird = c.quality === 'minor' || c.quality === 'minor-major' || c.quality === 'half-diminished' || c.quality === 'diminished';
  // A dominant 11 is played as a sus chord: the 4th stands in for the 3rd.
  const third = c.sus === 4 || (c.quality === 'dominant' && c.extension === 11) ? 5 : c.sus === 2 ? 2 : minorThird ? 3 : 4;
  const out = [third];
  if (c.extension === 6) out.push(9);
  else if (c.extension >= 7) out.push(c.quality === 'major' || c.quality === 'minor-major' ? 11 : c.quality === 'diminished' ? 9 : 10);
  return out.map((s) => (c.root.pc + s) % 12);
}

describe('generateVoicings: every voicing of every chord', () => {
  const stats = { chords: 0, voicings: 0 };

  // Plain checks collected into a list (one assertion per root) keep the sweep over some 50,000 voicings fast.
  it.each(ROOTS)('root %s, all chord types', (root) => {
    const problems: string[] = [];
    for (const type of TYPES) {
      const c = chord(root + type);
      const all = generateVoicings(c);
      stats.chords++;
      stats.voicings += all.length;
      const check = (ok: boolean, what: string, v?: Voicing): void => {
        if (!ok) problems.push(`${c.symbol}${v ? ` ${v.id}` : ''}: ${what}`);
      };
      check(all.length >= 10, 'fewer than 10 voicings');
      check(new Set(all.map((v) => v.id)).size === all.length, 'duplicate ids');
      for (const family of ['shell', 'guide-tone', 'drop-2', 'drop-3'] as const) check(all.some((v) => v.family === family), `no ${family} voicing`);
      const need = requiredPcs(c);

      for (const v of all) {
        // Notes are what the frets sound, and each is the degree it claims to be.
        check(v.notes.map((n) => n.pc).join() === soundedPcs(v.frets).join(), 'notes are not what the frets sound', v);
        for (const n of v.notes) {
          check(n.midi === STANDARD_TUNING[n.string]! + n.fret && v.frets[n.string] === n.fret, 'wrong midi', v);
          check(n.pc === (c.root.pc + DEGREES[n.degree].semitones) % 12, `degree ${n.degree} is not pc ${n.pc}`, v);
        }
        // Required chord tones: 3rd or sus tone, and the 7th or 6th where the symbol has one.
        for (const pc of need) check(v.notes.some((n) => n.pc === pc), `lacks required pc ${pc}`, v);
        check(v.notes.length === 3 || v.notes.length === 4, 'not 3 or 4 notes', v);
        check(new Set(v.notes.map((n) => n.pc)).size === v.notes.length, 'doubled pitch class', v);
        check(v.rootless === !v.notes.some((n) => n.pc === c.root.pc), 'rootless flag', v);

        // Span and position.
        const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
        check(Math.max(...v.frets.map((f) => f ?? 0)) <= 15, 'past fret 15', v);
        if (fretted.length > 0) {
          check(v.span === Math.max(...fretted) - Math.min(...fretted) + 1, 'span', v);
          check(v.position === Math.min(...fretted), 'position', v);
        }
        check(v.span <= 4, 'span over 4 frets', v);

        // String pattern: at most one unplayed string between played ones, and only in shells and drop 3.
        const played = v.frets.flatMap((f, s) => (f === null ? [] : [s]));
        const inner = played[played.length - 1]! - played[0]! + 1 - played.length;
        check(v.innerMutes === inner, 'innerMutes', v);
        check(inner <= 1, 'more than one inner mute', v);
        if (v.family === 'drop-2' || v.family === 'guide-tone') check(inner === 0, 'inner mute in an adjacent-string family', v);
        if (v.awkward) check(inner === 1, 'awkward without an inner mute', v);

        // Fingers: one per fretted string, at most four, none on two frets, no crossing.
        const fingerFret = new Map<number, number>();
        v.frets.forEach((f, s) => {
          const finger = v.fingers[s] ?? null;
          if (f === null || f === 0) {
            check(finger === null, 'finger on an open or unplayed string', v);
            return;
          }
          check(finger !== null && finger >= 1 && finger <= 4, 'fretted string without a finger', v);
          if (finger === null) return;
          check(!fingerFret.has(finger) || fingerFret.get(finger) === f, `finger ${finger} on two frets`, v);
          fingerFret.set(finger, f);
        });
        check(fingerFret.size <= 4, 'more than four fingers', v);
        for (let a = 0; a < 6; a++) {
          for (let b = 0; b < 6; b++) {
            const fa = v.frets[a];
            const fb = v.frets[b];
            if (!fa || !fb) continue;
            // A lower fret takes a lower finger; on one fret the lower string takes the lower (or the same) finger.
            if (fa < fb) check(v.fingers[a]! < v.fingers[b]!, 'fingers cross along the neck', v);
            if (fa === fb && a < b) check(v.fingers[a]! <= v.fingers[b]!, 'fingers cross on one fret', v);
          }
        }
        // Barres: the finger really frets both ends, and never lies over a sounding open string.
        for (const barre of v.barres) {
          check(v.fingers[barre.fromString] === barre.finger && v.fingers[barre.toString] === barre.finger, 'barre ends', v);
          check(v.frets[barre.fromString] === barre.fret && v.frets[barre.toString] === barre.fret, 'barre fret', v);
          for (let s = barre.fromString; s <= barre.toString; s++) check(v.frets[s] !== 0, 'barre over an open string', v);
        }
        const barred = new Set(v.barres.map((b) => b.finger));
        for (const [finger] of fingerFret) {
          const strings = v.fingers.filter((f) => f === finger).length;
          check(strings === 1 || barred.has(finger as 1 | 2 | 3 | 4), `finger ${finger} on ${strings} strings without a barre`, v);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('swept 12 roots times every chord type', () => {
    expect(stats.chords).toBe(ROOTS.length * TYPES.length);
    expect(stats.voicings).toBeGreaterThan(40000);
  });
});
