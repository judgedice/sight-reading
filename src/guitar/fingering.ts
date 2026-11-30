/**
 * Left-hand finger assignment for a fret pattern.
 *
 * The hand is modelled by two rules that hold for every standard chord fingering:
 *   1. A finger on a lower fret is a lower-numbered finger (no crossing along the neck).
 *   2. Two different fingers on the same fret take the strings in order: the lower finger on the lower-pitched string.
 * So with the fretted notes sorted by (fret, string) the fingers never decrease, and the only freedom is which
 * neighbours share a finger (a barre) and which fingers are skipped. All such assignments are enumerated (at most a
 * few dozen) and the one with the least effort wins; ties go to the lower-numbered fingers.
 *
 * Hard limits (the assignment is rejected):
 *   - One finger frets one fret only.
 *   - Fingers i < j are at most (j - i) + 1 frets apart.
 *   - An index barre may not lie over an open string that is played.
 *   - A barre with finger 2, 3 or 4 covers adjacent strings only, all at its fret: at most 2 strings for finger 2 and
 *     3 strings for fingers 3 and 4.
 *
 * Effort (lower is easier):
 *   0.25 per fret that a finger sits away from one-finger-per-fret, measured from the lowest finger
 *   1.5  per fret of stretch between neighbouring used fingers beyond one fret per finger (the index finger gets
 *        one extra fret free: it reaches back easily)
 *   0.4  index barre over neighbouring strings, 0.6 when it spans strings fretted higher by other fingers;
 *        1.0 / 1.2 ring barre over 2 / 3 strings; 1.5 / 2.5 little-finger barre; 2.0 middle-finger barre
 *   2.5  per unplayed string under an index barre (it has to be damped by the barre itself)
 *   0.1  per note on the little finger (the ring finger is preferred when either would do)
 */
import type { Barre, Finger } from './types.ts';

export interface Fingering {
  fingers: (Finger | null)[];
  barres: Barre[];
  effort: number;
  /** Unplayed strings lying under an index barre. */
  mutedUnderBarre: number;
}

interface FrettedNote {
  string: number;
  fret: number;
}

const NON_INDEX_BARRE_COST: Readonly<Record<2 | 3 | 4, readonly number[]>> = {
  2: [0, 0, 2.0],
  3: [0, 0, 1.0, 1.2],
  4: [0, 0, 1.5, 2.5],
};

function evaluate(frets: readonly (number | null)[], notes: readonly FrettedNote[], assigned: readonly Finger[]): Fingering | null {
  let effort = 0;
  let mutedUnderBarre = 0;
  const barres: Barre[] = [];
  const first = notes[0]!;
  const firstFinger = assigned[0]!;
  let prevFinger = 0;
  let prevFret = 0;
  for (let i = 0; i < notes.length; i++) {
    const finger = assigned[i]!;
    const fret = notes[i]!.fret;
    if (finger === 4) effort += 0.1;
    if (finger === prevFinger) continue; // later note of a barre, already counted
    effort += 0.25 * Math.abs(finger - firstFinger - (fret - first.fret));
    if (prevFinger !== 0) {
      const gap = fret - prevFret;
      const fingers = finger - prevFinger;
      if (gap > fingers + 1) return null;
      // The index finger reaches back one fret without strain; the other fingers do not spread as freely.
      const free = fingers + (prevFinger === 1 ? 1 : 0);
      if (gap > free) effort += 1.5 * (gap - free);
    }
    // Pairs that are not neighbours: the same reach limit.
    for (let k = 0; k < i; k++) if (fret - notes[k]!.fret > finger - assigned[k]! + 1) return null;
    prevFinger = finger;
    prevFret = fret;

    let last = i;
    while (last + 1 < notes.length && assigned[last + 1] === finger) last++;
    if (last === i) continue;
    const fromString = notes[i]!.string;
    const toString = notes[last]!.string;
    if (finger === 1) {
      for (let s = fromString + 1; s < toString; s++) {
        const f = frets[s];
        if (f === 0) return null;
        if (f === null || f === undefined) mutedUnderBarre++;
      }
      // A small barre over neighbouring strings is easier than one that reaches across other fingers.
      effort += toString - fromString === last - i ? 0.4 : 0.6;
    } else {
      const count = toString - fromString + 1;
      if (count !== last - i + 1) return null; // strings between are not all at this fret
      const cost = NON_INDEX_BARRE_COST[finger][count];
      if (cost === undefined) return null;
      effort += cost;
    }
    barres.push({ finger, fret, fromString, toString });
  }
  effort += 2.5 * mutedUnderBarre;
  const fingers: (Finger | null)[] = frets.map(() => null);
  notes.forEach((n, i) => {
    fingers[n.string] = assigned[i]!;
  });
  return { fingers, barres, effort: Math.round(effort * 100) / 100, mutedUnderBarre };
}

function search(frets: readonly (number | null)[]): Fingering | null {
  const notes: FrettedNote[] = [];
  frets.forEach((fret, string) => {
    if (fret !== null && fret > 0) notes.push({ string, fret });
  });
  notes.sort((a, b) => a.fret - b.fret || a.string - b.string);

  let best: Fingering | null = null;
  const assigned: Finger[] = [];
  const rec = (i: number): void => {
    if (i === notes.length) {
      const f = evaluate(frets, notes, assigned);
      if (f && (best === null || f.effort < best.effort)) best = f;
      return;
    }
    const prev = i === 0 ? 0 : assigned[i - 1]!;
    const sameFret = i > 0 && notes[i - 1]!.fret === notes[i]!.fret;
    for (let finger = sameFret ? prev : prev + 1; finger <= 4; finger++) {
      if (finger < 1) continue;
      assigned[i] = finger as Finger;
      rec(i + 1);
    }
    assigned.length = i;
  };
  rec(0);
  return best;
}

/** Fingerings by grip: the fret pattern moved down so its lowest fretted note is at fret 1. */
const memo = new Map<string, Fingering | null>();
const MEMO_LIMIT = 8192;

/**
 * Suggests left-hand fingers for a fret pattern (one entry per string, lowest string first; null unplayed, 0 open).
 * Returns null when no hand can play it under the limits above. The answer depends only on the grip, not on where
 * on the neck it is played.
 */
export function assignFingers(frets: readonly (number | null)[]): Fingering | null {
  let lowest = Infinity;
  for (const f of frets) if (f !== null && f > 0 && f < lowest) lowest = f;
  if (lowest === Infinity) return { fingers: frets.map(() => null), barres: [], effort: 0, mutedUnderBarre: 0 };
  const shift = lowest - 1;
  let key = '';
  for (const f of frets) key += f === null ? 'x,' : f === 0 ? '0,' : `${f - shift},`;
  let grip = memo.get(key);
  if (grip === undefined) {
    grip = search(frets.map((f) => (f === null || f === 0 ? f : f - shift)));
    if (memo.size >= MEMO_LIMIT) memo.clear();
    memo.set(key, grip);
  }
  if (grip === null) return null;
  return {
    fingers: [...grip.fingers],
    barres: grip.barres.map((b) => ({ ...b, fret: b.fret + shift })),
    effort: grip.effort,
    mutedUnderBarre: grip.mutedUnderBarre,
  };
}
