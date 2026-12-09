/**
 * Reharmonize, first version (roadmap item 5): four named rules that each offer one substitution for one place in a
 * progression. Pure: no DOM, no platform code, no text for the screen (the screen words the rule from `reason`).
 *
 * Every rule looks at one chord of a timed progression and answers with a suggestion or with null. A suggestion always
 * replaces exactly one chord (`at`) with one to three chords whose beats add up to the beats of the chord replaced, so
 * the bar lines of the chart never move. When a precondition is in doubt the rule offers nothing.
 *
 *   tritone             a dominant seventh that resolves down a fifth is replaced by the dominant seventh a tritone away
 *   secondary-dominant  the dominant seventh of a target chord is put before it, in the last part of the chord before
 *   ii-v                the two and the five of a target chord are put before it, in the last part of the chord before
 *   minor-iv            in a major key the IV chord, or the ii chord, is replaced by the minor chord on the fourth degree
 *
 * All chords here are at concert pitch, as a chart stores them. The screen transposes names for the instrument.
 */
import type { Interval } from '../core/types.ts';
import { chordDegrees, transposeNote } from './chord-notes.ts';
import { isParseError, parseChordSymbol } from './symbol.ts';
import { DEGREES } from './tones.ts';
import type { ChordSymbol, NoteName } from './types.ts';

export type ReharmRule = 'tritone' | 'secondary-dominant' | 'ii-v' | 'minor-iv';
export const REHARM_RULES: readonly ReharmRule[] = ['tritone', 'secondary-dominant', 'ii-v', 'minor-iv'];

/** Which sentence explains the suggestion. */
export type ReharmReason = 'tritone' | 'secondary-dominant' | 'ii-v-major' | 'ii-v-minor' | 'minor-iv-for-iv' | 'minor-iv-for-ii';

export type KeyMode = 'major' | 'minor';

/** A key: its tonic as a pitch class (C = 0) and its mode. */
export interface ReharmKey {
  tonic: number;
  mode: KeyMode;
}

/** One chord of the progression with its length in beats. */
export interface ReharmChord {
  chord: ChordSymbol;
  beats: number;
  /** True when something that is not a chord (N.C., a symbol the app cannot read) stands between this chord and the one before. */
  breakBefore?: boolean;
}

export interface ReharmSuggestion {
  rule: ReharmRule;
  reason: ReharmReason;
  /** Index of the one chord that is replaced. */
  at: number;
  /** The chords that stand in its place, in order. Their beats add up to the replaced chord's. */
  with: { chord: ChordSymbol; beats: number }[];
  /** Index of the chord the new chords lead to, or null (minor iv leads nowhere in particular). */
  target: number | null;
  /** True when the first chord of `with` is not the chord replaced (tritone, minor iv); false when the old chord stays, shortened. */
  changesHead: boolean;
}

const FIFTH_UP: Interval = { diatonic: 4, chromatic: 7 };
const SECOND_UP: Interval = { diatonic: 1, chromatic: 2 };
const FLAT_SECOND_UP: Interval = { diatonic: 1, chromatic: 1 };
const MINOR_THIRD_UP: Interval = { diatonic: 2, chromatic: 3 };

/**
 * How far above the chord it leads to a new chord stands, for the `k`th chord that rule puts in (0 is the first), or null
 * for a chord that is not spelled from its target: the old chord kept before an inserted dominant, and minor iv. Used to
 * write a new chord from its target's written name, so the V7 of F sharp minor is C sharp 7 on any instrument.
 */
export function leadInterval(rule: ReharmRule, k: number): Interval | null {
  if (rule === 'tritone') return k === 0 ? FLAT_SECOND_UP : null;
  if (rule === 'secondary-dominant') return k === 1 ? FIFTH_UP : null;
  if (rule === 'ii-v') return k === 1 ? SECOND_UP : k === 2 ? FIFTH_UP : null;
  return null;
}

const mod12 = (n: number): number => ((n % 12) + 12) % 12;
const nameOf = (n: NoteName): string => n.step + (n.alter === 0 ? '' : n.alter > 0 ? '#' : 'b');

/** A chord from a root and a plain suffix ("7", "m7b5"). The suffixes used here always parse. */
function make(root: NoteName, suffix: string): ChordSymbol {
  const parsed = parseChordSymbol(nameOf(root) + suffix);
  if (isParseError(parsed) || parsed.kind !== 'chord') throw new Error(`reharm: ${nameOf(root)}${suffix} is not a chord`);
  return parsed;
}

/** A chord with a plain root: no suspended tone and no slash bass. */
const plain = (c: ChordSymbol): boolean => c.sus === null && c.bass === null;

/** A chord something can resolve to: major, minor or dominant, with a plain root. */
const isTarget = (c: ChordSymbol): boolean => plain(c) && (c.quality === 'major' || c.quality === 'minor' || c.quality === 'dominant' || c.quality === 'minor-major');

const isDominant7 = (c: ChordSymbol): boolean => c.quality === 'dominant' && c.extension >= 7;

/** The chord before `i` when it is next to it with nothing unreadable between; else null. */
function before(chords: readonly ReharmChord[], i: number): ReharmChord | null {
  const t = chords[i];
  const p = chords[i - 1];
  return t && p && t.breakBefore !== true ? p : null;
}

/** A chord before the target that already leads to it as a dominant: its V7 or the dominant a half step above. */
function alreadyDominantOf(p: ChordSymbol, target: ChordSymbol): boolean {
  const up = mod12(p.root.pc - target.root.pc);
  return p.quality === 'dominant' && (up === 7 || up === 1);
}

/**
 * Tritone substitution for the chord at `i`.
 * Offered when the chord is a dominant seventh (any extension or alteration) with no suspended tone and no slash bass,
 * and the next chord follows it directly, is major, minor or dominant with a plain root, and has its root a perfect
 * fifth below. The new chord is the plain dominant seventh a tritone away, spelled as the flat second of the chord it
 * resolves to, for the same beats. When no key is known the chart's first chord is left alone: it is most likely the home chord.
 */
export function tritoneSub(chords: readonly ReharmChord[], i: number, key: ReharmKey | null): ReharmSuggestion | null {
  // With no key known, the first chord is taken for the home chord (a blues I7 that is followed by its IV7): not offered.
  if (!key && i === 0) return null;
  const here = chords[i];
  const next = chords[i + 1];
  if (!here || !next || next.breakBefore === true) return null;
  const c = here.chord;
  if (!isDominant7(c) || !plain(c)) return null;
  if (!isTarget(next.chord) || mod12(c.root.pc - next.chord.root.pc) !== 7) return null;
  const root = transposeNote(next.chord.root, FLAT_SECOND_UP);
  return { rule: 'tritone', reason: 'tritone', at: i, with: [{ chord: make(root, '7'), beats: here.beats }], target: i + 1, changesHead: true };
}

/**
 * A secondary dominant before the target chord at `i`.
 * Offered when the target is major, minor or dominant with a plain root and is not the home chord of the key (that
 * dominant is the key's own, not a secondary one; with no key known, neither is the first or the last chord of the chart, which
 * most likely is home); the chord before it follows directly, lasts at least two beats and is
 * not already a dominant of the target (its V7 or the dominant a half step above). The chord before keeps its first
 * part and the target's dominant seventh takes the rest: half of it, and never more than four beats.
 * The suggestion replaces the chord before the target (`at` is `i - 1`).
 */
export function secondaryDominant(chords: readonly ReharmChord[], i: number, key: ReharmKey | null): ReharmSuggestion | null {
  const target = chords[i];
  const prev = before(chords, i);
  if (!target || !prev || !isTarget(target.chord)) return null;
  if (key && target.chord.root.pc === key.tonic) return null;
  // With no key known the first and the last chord of the chart are taken for the home chord: nothing is offered into them.
  if (!key && (i === 0 || i === chords.length - 1)) return null;
  if (alreadyDominantOf(prev.chord, target.chord)) return null;
  const take = Math.min(4, Math.floor(prev.beats / 2));
  if (take < 1) return null;
  const five = make(transposeNote(target.chord.root, FIFTH_UP), '7');
  return {
    rule: 'secondary-dominant',
    reason: 'secondary-dominant',
    at: i - 1,
    with: [
      { chord: prev.chord, beats: prev.beats - take },
      { chord: five, beats: take },
    ],
    target: i,
    changesHead: false,
  };
}

/**
 * A ii-V into the target chord at `i`.
 * Offered when the target is major, minor or dominant with a plain root; the chord before it follows directly, lasts at
 * least four beats, is not already a dominant of the target and is not already its two chord (a minor or half-diminished
 * chord a whole step above). The chord before keeps its first part; the two and the five share the rest equally: two
 * beats in all for a chord of four to seven beats, four for a longer one. Into a major or dominant target they are
 * iim7 and V7; into a minor target iim7b5 and V7b9.
 * The suggestion replaces the chord before the target (`at` is `i - 1`).
 */
export function twoFive(chords: readonly ReharmChord[], i: number): ReharmSuggestion | null {
  const target = chords[i];
  const prev = before(chords, i);
  if (!target || !prev || !isTarget(target.chord)) return null;
  const p = prev.chord;
  if (alreadyDominantOf(p, target.chord)) return null;
  const alreadyTwo = mod12(p.root.pc - target.chord.root.pc) === 2 && (p.quality === 'minor' || p.quality === 'half-diminished');
  if (alreadyTwo) return null;
  const take = Math.min(4, Math.floor(prev.beats / 4) * 2);
  if (take < 2) return null;
  const minor = target.chord.quality === 'minor' || target.chord.quality === 'minor-major';
  const two = make(transposeNote(target.chord.root, SECOND_UP), minor ? 'm7b5' : 'm7');
  const five = make(transposeNote(target.chord.root, FIFTH_UP), minor ? '7b9' : '7');
  return {
    rule: 'ii-v',
    reason: minor ? 'ii-v-minor' : 'ii-v-major',
    at: i - 1,
    with: [
      { chord: p, beats: prev.beats - take },
      { chord: two, beats: take / 2 },
      { chord: five, beats: take / 2 },
    ],
    target: i,
    changesHead: false,
  };
}

/**
 * Minor iv for the chord at `i`, in a major key.
 * Offered only when the key is known and major, and the chord has no suspended tone and no slash bass and is either
 * the IV chord (a major chord, not a dominant, on the fourth degree) or the ii chord (a minor chord on the second
 * degree). The new chord is the minor chord on the fourth degree for the same beats: a triad for a triad; for the IV
 * chord a minor sixth for a sixth chord and a minor seventh for a seventh chord; for a ii chord with a seventh a minor
 * sixth, which keeps three of its notes.
 */
export function minorFour(chords: readonly ReharmChord[], i: number, key: ReharmKey | null): ReharmSuggestion | null {
  const here = chords[i];
  if (!here || !key || key.mode !== 'major') return null;
  const c = here.chord;
  if (!plain(c)) return null;
  const degree = mod12(c.root.pc - key.tonic);
  if (degree === 5 && c.quality === 'major') {
    const suffix = c.extension === 5 ? 'm' : c.extension === 6 ? 'm6' : 'm7';
    return { rule: 'minor-iv', reason: 'minor-iv-for-iv', at: i, with: [{ chord: make(c.root, suffix), beats: here.beats }], target: null, changesHead: true };
  }
  if (degree === 2 && c.quality === 'minor') {
    const root = transposeNote(c.root, MINOR_THIRD_UP);
    return { rule: 'minor-iv', reason: 'minor-iv-for-ii', at: i, with: [{ chord: make(root, c.extension === 5 ? 'm' : 'm6'), beats: here.beats }], target: null, changesHead: true };
  }
  return null;
}

/** Every suggestion the four rules have for the progression, in order of the chord replaced and then of the rules. */
export function suggestReharm(chords: readonly ReharmChord[], key: ReharmKey | null): ReharmSuggestion[] {
  const out: ReharmSuggestion[] = [];
  for (let i = 0; i < chords.length; i++) {
    const found = [tritoneSub(chords, i, key), secondaryDominant(chords, i + 1, key), twoFive(chords, i + 1), minorFour(chords, i, key)];
    for (const s of found) if (s) out.push(s);
  }
  return out;
}

// ---- the key ---------------------------------------------------------------------------------------

type Family = 'maj' | 'maj7' | 'dom' | 'min' | 'hdim' | 'dim' | 'other';

function family(c: ChordSymbol): Family {
  switch (c.quality) {
    case 'major':
      return c.extension >= 7 ? 'maj7' : 'maj';
    case 'dominant':
      return 'dom';
    case 'minor':
    case 'minor-major':
      return 'min';
    case 'half-diminished':
      return 'hdim';
    case 'diminished':
      return 'dim';
    default:
      return 'other';
  }
}

/** The chords that belong to a key: semitones above the tonic to the families found there. */
const DIATONIC: Readonly<Record<KeyMode, Readonly<Record<number, readonly Family[]>>>> = {
  major: { 0: ['maj', 'maj7'], 2: ['min'], 4: ['min'], 5: ['maj', 'maj7'], 7: ['maj', 'dom'], 9: ['min'], 11: ['hdim', 'dim'] },
  minor: { 0: ['min'], 2: ['hdim', 'dim'], 3: ['maj', 'maj7'], 5: ['min'], 7: ['min', 'dom', 'maj'], 8: ['maj', 'maj7'], 10: ['maj', 'dom'], 11: ['dim'] },
};

const MAJOR_KEY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const MINOR_KEY_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'] as const;

/** The usual name of a key's tonic: "Bb" for B flat major, "F#" for F sharp minor. */
export function keyTonicName(key: ReharmKey): string {
  return (key.mode === 'major' ? MAJOR_KEY_NAMES : MINOR_KEY_NAMES)[mod12(key.tonic)]!;
}

/** The pitch class of a tonic name such as "Bb", or null when it is not a note name. */
export function tonicPc(name: string): number | null {
  if (!/^[A-G][b#]?$/.test(name)) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[name[0] as 'C']!;
  return mod12(base + (name.length === 1 ? 0 : name[1] === '#' ? 1 : -1));
}

/** The share of the beats a guessed key must explain before the guess is offered. */
export const KEY_MIN_SHARE = 0.6;

export interface KeyGuess extends ReharmKey {
  /** The share of the progression's beats spent on chords that belong to the key, 0 to 1. */
  share: number;
}

/**
 * A simple guess at the key of a progression, or null when no key stands out.
 *
 * Each of the 24 keys is scored by the beats spent on chords that belong to it, plus eight beats when the last chord is
 * its home chord, four when the first chord is, and four for every dominant seventh on its fifth degree that goes
 * straight to its home chord. The best score wins. There is no guess when the best key explains under 60 percent of
 * the beats or when two keys tie.
 *
 * It reads one key for the whole chart: a tune that changes key, a blues (all dominant sevenths) and modal tunes are
 * where it is weakest, which is why the player can set the key.
 */
export function inferKey(chords: readonly ReharmChord[]): KeyGuess | null {
  const total = chords.reduce((n, c) => n + c.beats, 0);
  if (chords.length === 0 || total <= 0) return null;
  let best: (KeyGuess & { score: number }) | null = null;
  let tied = false;
  for (const mode of ['major', 'minor'] as const) {
    for (let tonic = 0; tonic < 12; tonic++) {
      const table = DIATONIC[mode];
      const home = (c: ChordSymbol): boolean => c.root.pc === tonic && (table[0] ?? []).includes(family(c));
      let fit = 0;
      let score = 0;
      chords.forEach((c, i) => {
        if ((table[mod12(c.chord.root.pc - tonic)] ?? []).includes(family(c.chord))) fit += c.beats;
        const next = chords[i + 1];
        if (next && next.breakBefore !== true && isDominant7(c.chord) && mod12(c.chord.root.pc - tonic) === 7 && home(next.chord)) score += 4;
      });
      score += fit;
      if (home(chords[chords.length - 1]!.chord)) score += 8;
      if (home(chords[0]!.chord)) score += 4;
      if (best === null || score > best.score) {
        best = { tonic, mode, share: fit / total, score };
        tied = false;
      } else if (score === best.score) tied = true;
    }
  }
  if (!best || tied || best.share < KEY_MIN_SHARE) return null;
  return { tonic: best.tonic, mode: best.mode, share: best.share };
}

// ---- block chords for hearing ------------------------------------------------------------------------

/** The lowest bass note of a block chord (G2) and the lowest of the notes above it (A3). */
const BASS_FROM = 43;
const UPPER_FROM = 57;
/** The most notes above the bass. */
const MAX_UPPER = 5;

/**
 * A chord as a simple block of MIDI notes at concert pitch for hearing it on the piano: the root (or the slash bass) in
 * the octave from G2, and the other tones close together in the octave from A3. With more than five tones above the
 * bass the plain fifth is left out first, then the highest extensions. No voice leading is promised.
 */
export function blockChord(chord: ChordSymbol): number[] {
  const bassPc = (chord.bass ?? chord.root).pc;
  const bass = BASS_FROM + mod12(bassPc - BASS_FROM);
  let degrees = chordDegrees(chord).filter((d) => d !== 'R');
  if (degrees.length > MAX_UPPER) degrees = degrees.filter((d) => d !== '5');
  degrees = degrees.slice(0, MAX_UPPER);
  const upper = degrees.map((d) => UPPER_FROM + mod12(chord.root.pc + DEGREES[d].semitones - UPPER_FROM));
  return [bass, ...[...new Set(upper)].sort((a, b) => a - b)];
}
