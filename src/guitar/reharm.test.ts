import { describe, expect, it } from 'vitest';
import { blockChord, inferKey, keyTonicName, minorFour, secondaryDominant, suggestReharm, tonicPc, tritoneSub, twoFive, type ReharmChord, type ReharmKey, type ReharmSuggestion } from './reharm.ts';
import { isParseError, parseChordSymbol } from './symbol.ts';
import type { ChordSymbol } from './types.ts';

const chord = (text: string): ChordSymbol => {
  const p = parseChordSymbol(text);
  if (isParseError(p) || p.kind !== 'chord') throw new Error(`not a chord: ${text}`);
  return p;
};

/** "Dm7:4 G7:4 | Cmaj7:8": chords with beats (4 when not given); "|" marks something unreadable before the next chord. */
function prog(text: string): ReharmChord[] {
  const out: ReharmChord[] = [];
  let broken = false;
  for (const token of text.split(/\s+/)) {
    if (token === '|') {
      broken = true;
      continue;
    }
    const [symbol, beats] = token.split(':');
    out.push({ chord: chord(symbol!), beats: beats ? Number(beats) : 4, ...(broken ? { breakBefore: true } : {}) });
    broken = false;
  }
  return out;
}

const key = (name: string, mode: 'major' | 'minor' = 'major'): ReharmKey => ({ tonic: tonicPc(name)!, mode });
/** "Dm7:2 A7:2": what a suggestion puts in place of the chord it replaces. */
const shown = (s: ReharmSuggestion | null): string | null => (s ? s.with.map((c) => `${c.chord.symbol}:${c.beats}`).join(' ') : null);

describe('tritone substitution', () => {
  it.each([
    // progression, index of the dominant, the chord that replaces it
    ['Dm7 G7 Cmaj7', 1, 'Db7:4'],
    ['G7:2 C:2', 0, 'Db7:2'],
    ['D7 G7 C', 0, 'Ab7:4'],
    ['G13b9 C6', 0, 'Db7:4'],
    ['G7alt Cm7', 0, 'Db7:4'],
    ['E7 Am', 0, 'Bb7:4'],
    ['A7 Dm7', 0, 'Eb7:4'],
    ['C7 Fmaj7', 0, 'Gb7:4'],
    // Spelled as the flat second of the chord it resolves to; C flat, F flat and double flats give way to the plain name.
    ['F7 Bbmaj7', 0, 'B7:4'],
    ['Bb7 Ebmaj7', 0, 'E7:4'],
    ['Ab7 Dbmaj7', 0, 'D7:4'],
    ['Db7 Gbmaj7', 0, 'G7:4'],
    ['C#7 F#m7', 0, 'G7:4'],
    ['F#7 B', 0, 'C7:4'],
    ['B7 Em', 0, 'F7:4'],
  ])('%s: chord %i becomes %s', (text, i, want) => {
    const s = tritoneSub(prog(text), i, key('C'));
    expect(shown(s)).toBe(want);
    expect(s).toMatchObject({ rule: 'tritone', reason: 'tritone', at: i, target: i + 1, changesHead: true });
  });

  it.each([
    ['a dominant that does not resolve down a fifth', 'G7 Am7', 0],
    ['a dominant that is already the tritone substitute', 'Db7 Cmaj7', 0],
    ['the last chord of the progression', 'Dm7 G7', 1],
    ['a major seventh chord', 'Gmaj7 Cmaj7', 0],
    ['a plain triad', 'G C', 0],
    ['a minor seventh chord', 'Gm7 C7', 0],
    ['a suspended dominant', 'G7sus4 C', 0],
    ['a dominant over another bass note', 'G7/B C', 0],
    ['a resolution to a diminished chord', 'G7 Cdim7', 0],
    ['a resolution to a half-diminished chord', 'G7 Cm7b5', 0],
    ['a resolution to a slash chord', 'G7 C/E', 0],
    ['a resolution across something unreadable', 'G7 | C', 0],
    ['an index outside the progression', 'G7 C', 5],
  ])('offers nothing for %s', (_why, text, i) => {
    expect(tritoneSub(prog(text), i, key('C'))).toBeNull();
  });

  it('is not offered for the first chord when no key is known (a blues I7 followed by its IV7), and is offered later', () => {
    expect(tritoneSub(prog('C7 F7 C7 G7'), 0, null)).toBeNull();
    expect(shown(tritoneSub(prog('C7 F7 C7 G7'), 0, key('C')))).toBe('Gb7:4');
    expect(shown(tritoneSub(prog('Dm7 G7 Cmaj7'), 1, null))).toBe('Db7:4');
    expect(suggestReharm(prog('C7 F7 C7 G7'), null).some((s) => s.rule === 'tritone' && s.at === 0)).toBe(false);
  });
});

describe('secondary dominant', () => {
  it.each([
    // progression, key, index of the target, what stands in place of the chord before it
    ['C Dm7', 'C', 1, 'C:2 A7:2'],
    ['Cmaj7:8 Am7', 'C', 1, 'Cmaj7:4 E7:4'],
    ['Cmaj7:12 Am7', 'C', 1, 'Cmaj7:8 E7:4'],
    ['C:2 Dm:2', 'C', 1, 'C:1 A7:1'],
    ['C:3 Dm', 'C', 1, 'C:2 A7:1'],
    ['Am7 D7', 'C', 1, 'Am7:2 A7:2'],
    ['C F', 'G', 1, 'C:2 C7:2'],
    // The dominant's root is a perfect fifth above the target's, letter for letter.
    ['Dmaj7 F#m7', 'D', 1, 'Dmaj7:2 C#7:2'],
    ['Gm7 Bbmaj7', 'F', 1, 'Gm7:2 F7:2'],
    ['Fm7 Dbmaj7', 'Ab', 1, 'Fm7:2 Ab7:2'],
    ['E B', 'E', 1, 'E:2 F#7:2'],
    ['Db Gb', 'Db', 1, 'Db:2 Db7:2'],
    ['Bbmaj7 Ebmaj7', 'Bb', 1, 'Bbmaj7:2 Bb7:2'],
  ])('%s in %s: before chord %i, %s', (text, k, i, want) => {
    const s = secondaryDominant(prog(text), i, key(k));
    expect(shown(s)).toBe(want);
    expect(s).toMatchObject({ rule: 'secondary-dominant', at: i - 1, target: i, changesHead: false });
  });

  it('is offered into an inner target when no key is known', () => {
    expect(shown(secondaryDominant(prog('Dm7 Am7 Cmaj7'), 1, null))).toBe('Dm7:2 E7:2');
  });

  it('is not offered into the first or the last chord when no key is known: that is most likely home', () => {
    expect(secondaryDominant(prog('Dm7 Cmaj7'), 1, null)).toBeNull();
    expect(secondaryDominant(prog('C7 F7 C7'), 2, null)).toBeNull();
    expect(secondaryDominant(prog('C7 F7 C7'), 0, null)).toBeNull();
    // With the key set it is the home-chord rule that applies, as before.
    expect(shown(secondaryDominant(prog('Dm7 Am7'), 1, key('C')))).toBe('Dm7:2 E7:2');
    expect(suggestReharm(prog('C7 C7 F7 C7 G7 C7'), null).filter((x) => x.rule === 'secondary-dominant' && (x.target === 0 || x.target === 5))).toEqual([]);
  });

  it.each([
    ['the home chord of the key (that dominant is the key own)', 'Dm7 Cmaj7', 'C', 1],
    ['a target whose dominant is already there', 'A7 Dm7', 'C', 1],
    ['a target approached by the dominant a half step above', 'Eb7 Dm7', 'C', 1],
    ['a chord before of one beat', 'C:1 Dm7', 'C', 1],
    ['the first chord', 'Dm7 G7', 'C', 0],
    ['a half-diminished target', 'C Bm7b5', 'C', 1],
    ['a diminished target', 'C C#dim7', 'C', 1],
    ['an augmented target', 'C Eaug', 'C', 1],
    ['a suspended target', 'C Dsus4', 'C', 1],
    ['a slash target', 'C Dm/F', 'C', 1],
    ['a target across something unreadable', 'C | Dm7', 'C', 1],
  ])('offers nothing for %s', (_why, text, k, i) => {
    expect(secondaryDominant(prog(text), i, key(k))).toBeNull();
  });
});

describe('ii-V into a target', () => {
  it.each([
    // progression, index of the target, what stands in place of the chord before it
    ['Cmaj7 Fmaj7', 1, 'Cmaj7:2 Gm7:1 C7:1', 'ii-v-major'],
    ['Cmaj7:8 Fmaj7', 1, 'Cmaj7:4 Gm7:2 C7:2', 'ii-v-major'],
    ['Cmaj7:6 Fmaj7', 1, 'Cmaj7:4 Gm7:1 C7:1', 'ii-v-major'],
    ['Cmaj7:16 Fmaj7', 1, 'Cmaj7:12 Gm7:2 C7:2', 'ii-v-major'],
    ['Am7 Cmaj7', 1, 'Am7:2 Dm7:1 G7:1', 'ii-v-major'],
    ['Fmaj7 Bb7', 1, 'Fmaj7:2 Cm7:1 F7:1', 'ii-v-major'],
    // Into a minor chord: a half-diminished two and a five with a flat ninth.
    ['Cmaj7 Am7', 1, 'Cmaj7:2 Bm7b5:1 E7b9:1', 'ii-v-minor'],
    ['Bbmaj7 Gm', 1, 'Bbmaj7:2 Am7b5:1 D7b9:1', 'ii-v-minor'],
    ['Amaj7 F#m7', 1, 'Amaj7:2 G#m7b5:1 C#7b9:1', 'ii-v-minor'],
    ['Eb CmMaj7', 1, 'Eb:2 Dm7b5:1 G7b9:1', 'ii-v-minor'],
    // Roots are a whole step and a fifth above the target, letter for letter.
    ['Bbmaj7 Ebmaj7', 1, 'Bbmaj7:2 Fm7:1 Bb7:1', 'ii-v-major'],
    ['Gm7 Bbmaj7', 1, 'Gm7:2 Cm7:1 F7:1', 'ii-v-major'],
    ['A E', 1, 'A:2 F#m7:1 B7:1', 'ii-v-major'],
    ['Ab Db', 1, 'Ab:2 Ebm7:1 Ab7:1', 'ii-v-major'],
    ['E B', 1, 'E:2 C#m7:1 F#7:1', 'ii-v-major'],
  ])('%s: before chord %i, %s', (text, i, want, reason) => {
    const s = twoFive(prog(text), i);
    expect(shown(s)).toBe(want);
    expect(s).toMatchObject({ rule: 'ii-v', reason, at: i - 1, target: i, changesHead: false });
  });

  it.each([
    ['a chord before of two beats', 'C:2 F:2', 1],
    ['a chord before of three beats', 'C:3 F', 1],
    ['a target whose dominant is already there', 'G7 Cmaj7', 1],
    ['a target approached by the dominant a half step above', 'Db7 Cmaj7', 1],
    ['a target whose two chord is already there', 'Dm7 Cmaj7', 1],
    ['a minor target whose half-diminished two is already there', 'Bm7b5 Am7', 1],
    ['the first chord', 'Cmaj7 Fmaj7', 0],
    ['a half-diminished target', 'C Bm7b5', 1],
    ['a diminished target', 'C Ebdim7', 1],
    ['a suspended target', 'C G7sus4', 1],
    ['a slash target', 'C F/A', 1],
    ['a target across something unreadable', 'C | F', 1],
  ])('offers nothing for %s', (_why, text, i) => {
    expect(twoFive(prog(text), i)).toBeNull();
  });
});

describe('minor iv', () => {
  it.each([
    // key, the chord, what replaces it, which sentence explains it
    ['C', 'F', 'Fm:4', 'minor-iv-for-iv'],
    ['C', 'F6', 'Fm6:4', 'minor-iv-for-iv'],
    ['C', 'Fmaj7', 'Fm7:4', 'minor-iv-for-iv'],
    ['C', 'Fmaj9', 'Fm7:4', 'minor-iv-for-iv'],
    ['C', 'Dm', 'Fm:4', 'minor-iv-for-ii'],
    ['C', 'Dm7', 'Fm6:4', 'minor-iv-for-ii'],
    ['C', 'Dm9', 'Fm6:4', 'minor-iv-for-ii'],
    ['Eb', 'Abmaj7', 'Abm7:4', 'minor-iv-for-iv'],
    ['Eb', 'Fm7', 'Abm6:4', 'minor-iv-for-ii'],
    ['E', 'A', 'Am:4', 'minor-iv-for-iv'],
    ['E', 'F#m7', 'Am6:4', 'minor-iv-for-ii'],
    ['Db', 'Ebm7', 'Gbm6:4', 'minor-iv-for-ii'],
    ['B', 'C#m7', 'Em6:4', 'minor-iv-for-ii'],
    ['Gb', 'G#m7', 'Bm6:4', 'minor-iv-for-ii'],
    ['Gb', 'Abm7', 'Bm6:4', 'minor-iv-for-ii'],
    ['G', 'C:2', 'Cm:2', 'minor-iv-for-iv'],
  ])('in %s major, %s becomes %s', (k, text, want, reason) => {
    const s = minorFour(prog(text), 0, key(k));
    expect(shown(s)).toBe(want);
    expect(s).toMatchObject({ rule: 'minor-iv', reason, at: 0, target: null, changesHead: true });
  });

  it.each([
    ['no key', null, 'Fmaj7'],
    ['a minor key', key('C', 'minor'), 'Fm7'],
    ['a minor key, on its major chord a fourth up', key('A', 'minor'), 'D'],
    ['a dominant on the fourth degree (a blues four)', key('C'), 'F7'],
    ['a suspended four chord', key('C'), 'Fsus4'],
    ['a four chord over another bass note', key('C'), 'F/A'],
    ['a half-diminished chord on the second degree', key('C'), 'Dm7b5'],
    ['a major chord on the second degree', key('C'), 'D'],
    ['a minor chord on the fourth degree already', key('C'), 'Fm6'],
    ['a chord on another degree', key('C'), 'G'],
    ['the home chord', key('C'), 'Cmaj7'],
  ])('offers nothing for %s', (_why, k, text) => {
    expect(minorFour(prog(text), 0, k)).toBeNull();
  });
});

describe('every suggestion', () => {
  const charts: [string, ReharmKey | null][] = [
    ['Dm7 G7 Cmaj7:8', key('C')],
    ['Cmaj7 A7 Dm7 G7 Em7:2 A7:2 Dm7:2 G7:2 Cmaj7:8', key('C')],
    ['Cm7 F7 Bbmaj7 Ebmaj7 Am7b5 D7 Gm6:8', key('G', 'minor')],
    ['F:3 Bb:1 F:6 C7:2 F:1 Dm:1 Gm7:1 C7:1 F:8', key('F')],
    ['Ebmaj7:8 Fm7 Bb7 Gm7:2 C7:2 Fm7:2 Bb7:2 Ebmaj7 | Abmaj7 Ab6 Ebmaj7:8', key('Eb')],
    ['C7 F7 C7:8 F7:8 C7:8 G7 F7 C7 G7', null],
  ];

  it('replaces one chord with whole beats that add up to the beats it had', () => {
    let seen = 0;
    for (const [text, k] of charts) {
      const chords = prog(text);
      for (const s of suggestReharm(chords, k)) {
        seen++;
        const old = chords[s.at]!;
        expect(s.with.reduce((n, c) => n + c.beats, 0), `${text}: ${s.rule} at ${s.at}`).toBe(old.beats);
        for (const c of s.with) expect(Number.isInteger(c.beats) && c.beats >= 1, `${text}: ${s.rule} at ${s.at}`).toBe(true);
        // The chord that stays is the chart's own; the chord that leads on is the next one.
        if (!s.changesHead) expect(s.with[0]!.chord).toEqual(old.chord);
        if (s.target !== null) expect(s.target).toBe(s.at + 1);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('lists the suggestions in order of the chord replaced, rule by rule', () => {
    const out = suggestReharm(prog('Fmaj7 G7 Cmaj7:8'), key('C'));
    expect(out.map((s) => `${s.at} ${s.rule} ${shown(s)}`)).toEqual([
      // V7 of G7 and a ii-V into G7 take time from Fmaj7; Fmaj7 itself is the IV chord of C.
      '0 secondary-dominant Fmaj7:2 D7:2',
      '0 ii-v Fmaj7:2 Am7:1 D7:1',
      '0 minor-iv Fm7:4',
      // G7 resolves to Cmaj7. It is already the dominant of the home chord, so nothing is put before Cmaj7.
      '1 tritone Db7:4',
    ]);
  });

  it('has nothing for an empty progression', () => {
    expect(suggestReharm([], key('C'))).toEqual([]);
  });
});

describe('the key of a progression', () => {
  const named = (text: string): string | null => {
    const k = inferKey(prog(text));
    return k ? `${keyTonicName(k)} ${k.mode}` : null;
  };

  it.each([
    ['Dm7 G7 Cmaj7:8', 'C major'],
    ['Cmaj7 Am7 Dm7 G7', 'C major'],
    ['Em7 A7 Dmaj7 Gmaj7 Dmaj7:8', 'D major'],
    ['Fm7 Bb7 Ebmaj7 Abmaj7 Ebmaj7:8', 'Eb major'],
    ['Am Dm E7 Am', 'A minor'],
    // Autumn Leaves: the same seven chords belong to B flat major and G minor; the cadence onto the last chord decides.
    ['Cm7 F7 Bbmaj7 Ebmaj7 Am7b5 D7 Gm6:8', 'G minor'],
    ['F#m7 B7 Emaj7:8', 'E major'],
  ])('%s is in %s', (text, want) => {
    expect(named(text)).toBe(want);
  });

  it.each([
    ['a blues of dominant sevenths', 'C7 F7 C7:8 F7:8 C7:8 G7 F7 C7 G7'],
    ['two chords that fit a major key and its relative minor alike', 'Dm7 G7'],
    ['chords from keys far apart', 'Cmaj7 Ebmaj7 F#maj7 Amaj7'],
    ['no chords', ''],
  ])('makes no guess for %s', (_why, text) => {
    expect(text === '' ? inferKey([]) : inferKey(prog(text))).toBeNull();
  });

  it('says how much of the progression the key explains', () => {
    expect(inferKey(prog('Dm7 G7 Cmaj7:8'))).toEqual({ tonic: 0, mode: 'major', share: 1 });
    // A7 is not in C major: 12 of 16 beats.
    expect(inferKey(prog('Cmaj7 A7 Dm7 G7'))?.share).toBe(0.75);
  });

  it('names keys the usual way and reads the names back', () => {
    expect(Array.from({ length: 12 }, (_, tonic) => keyTonicName({ tonic, mode: 'major' }))).toEqual(['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']);
    expect(Array.from({ length: 12 }, (_, tonic) => keyTonicName({ tonic, mode: 'minor' }))).toEqual(['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']);
    expect(['C', 'Db', 'C#', 'F#', 'Gb', 'B', 'Cb'].map(tonicPc)).toEqual([0, 1, 1, 6, 6, 11, 11]);
    expect(['H', 'c', 'Bbb', ''].map(tonicPc)).toEqual([null, null, null, null]);
  });
});

describe('block chords for hearing', () => {
  it.each([
    // The bass in the octave from G2, the other tones close together from A3.
    ['Cmaj7', [48, 59, 64, 67]],
    ['Dm7', [50, 57, 60, 65]],
    ['G7', [43, 59, 62, 65]],
    ['Db7', [49, 59, 65, 68]],
    ['C', [48, 64, 67]],
    ['C/E', [52, 64, 67]],
    ['Fm6', [53, 60, 62, 68]],
    ['Bm7b5', [47, 57, 62, 65]],
    ['E7b9', [52, 59, 62, 65, 68]],
  ])('%s sounds as %j', (text, want) => {
    expect(blockChord(chord(text))).toEqual(want);
  });

  it('never plays more than five notes above the bass, and drops the plain fifth first', () => {
    expect(blockChord(chord('C13')).slice(1).some((m) => m % 12 === 7)).toBe(true);
    const notes = blockChord(chord('C13#11'));
    expect(notes.length).toBeLessThanOrEqual(6);
    // Six tones above the bass is one too many: no G.
    expect(notes.slice(1).some((m) => m % 12 === 7)).toBe(false);
    expect(blockChord(chord('G7alt')).length).toBeLessThanOrEqual(6);
  });
});
