/**
 * Fingering planner: one voicing per chord over the whole progression, chosen by dynamic programming (Viterbi).
 *
 * The plan minimises   sum over chords of shape(v)  +  sum over consecutive chords of move(a, b).
 *
 * shape(v), the cost of playing voicing v for its chord at all (weights marked * come from the profile, see PROFILES):
 *   * family           per-family preference
 *     0.7 per fret     position below the profile's preferred range (`positionLow`) or above it (`positionHigh`)
 *     2.0 per string   open strings (not movable, ring on after the change)
 *     0.5 x effort     left-hand effort of the fingering (fingering.ts)
 *     3.0              awkward: an unplayed inner string that cannot be damped cleanly
 *     2.5 each         a minor 9th between two voices, except b9 over the root (the one place it is the sound wanted)
 *   * added            per colour tone beyond the symbol (negative in `full`: extensions are wanted)
 *   * omitted          per colour group the symbol names that the shape leaves out
 *   * rootless         shape without the root
 *   * string1, string6 use of the top and the bottom string (comping sits on the middle strings)
 *     6.0              a natural 9 or 13 added to a dominant inside a minor ii-V (after a half-diminished chord a fifth
 *                      above, or resolving to a minor chord a fifth below), where b9 and b13 are in the key
 *    -4.0              slash chord and the named bass is the lowest note of the shape
 *
 * move(a, b), the cost of changing from a to b, with d = |position(b) - position(a)| in frets:
 *     1.0 x d + 0.6 x max(0, d - 4)^2     hand shift; jumps past four frets grow quadratically
 *     0.3 x min(12, |top(b) - top(a)|)    top-voice movement in semitones
 *     0.2 x inner                         mean distance from each note of b to the nearest note of a, in semitones
 *     0.25 per string                     strings played in one shape and not the other (string-set change)
 *
 * Rules outside the cost:
 *   - Consecutive identical chords are one stage and so keep their shape (unless one of them is pinned).
 *   - A pinned chord has exactly one candidate; its neighbours are optimised around it.
 *   - "N.C." has no shape and does not break the chain: the chords either side of it are still joined by move().
 *   - To bound the work each stage keeps its 16 cheapest shapes by shape() plus the cheapest in every two-fret
 *     position band, so every part of the neck stays reachable. Ties are broken by generation order: the result is
 *     deterministic.
 *
 * One shape per repeated chord (`repeats: 'same'`, off by default): the search above only looks at neighbours, so a
 * symbol that comes back later in the tune is planned afresh from wherever the hand is by then, and a tune ends up
 * with two or three shapes for one chord. With `repeats: 'same'` the free plan is made first; then, for each symbol
 * played with more than one shape (in order of first appearance), the tune is planned again with every unpinned
 * occurrence held to each of those shapes in turn, and the cheapest is kept when it costs at most 3.0 more per shape
 * it saves. Up to three passes, because holding one chord can split another. Pinned chords are never changed.
 *
 * Alternatives for a chord are its other shapes ranked by shape(v) + move(previous choice, v) + move(v, next choice),
 * skipping a shape that is the octave copy of a better-ranked one.
 */
import { generateVoicings, resolveVoicingOptions } from './voicings.ts';
import type { ChordSymbol, ParsedChord, Plan, PlanOptions, PlanStep, ProfileName, Voicing, VoicingFamily } from './types.ts';

export interface Profile {
  /** Preferred range of the position (lowest fretted fret). */
  positionLow: number;
  positionHigh: number;
  family: Readonly<Record<VoicingFamily, number>>;
  added: number;
  omitted: number;
  rootless: number;
  string1: number;
  string6: number;
}

export const PROFILES: Readonly<Record<ProfileName, Profile>> = {
  /** Three and four note shapes on the middle strings, frets about 3 to 10. */
  comping: {
    positionLow: 3,
    positionHigh: 8,
    family: { shell: 0.8, 'guide-tone': 0.4, 'drop-2': 0, 'drop-3': 0.6, 'shell-extended': 0.2 },
    added: 1.2,
    omitted: 2,
    rootless: 0,
    string1: 0.8,
    string6: 0.5,
  },
  /** Shells first: root, 3rd and 7th, with the root in the bass. */
  simple: {
    positionLow: 1,
    positionHigh: 8,
    family: { shell: 0, 'guide-tone': 3.5, 'drop-2': 2.5, 'drop-3': 2.5, 'shell-extended': 1.5 },
    added: 3,
    omitted: 0.4,
    rootless: 3,
    string1: 0.5,
    string6: 0,
  },
  /** Four-note drop-2 and drop-3 shapes with the extensions. */
  full: {
    positionLow: 3,
    positionHigh: 9,
    family: { shell: 3, 'guide-tone': 2.5, 'drop-2': 0, 'drop-3': 0, 'shell-extended': 0.4 },
    added: -0.6,
    omitted: 3,
    rootless: 0,
    string1: 0.2,
    string6: 0.2,
  },
};

const STAGE_KEEP = 16;
const BAND_KEEP = 1;
const DEFAULT_ALTERNATIVES = 6;
/** `repeats: 'same'`: the extra path cost accepted for each shape a repeated symbol no longer needs. */
const SAME_SHAPE_BUDGET = 3;
const SAME_SHAPE_PASSES = 3;

/** What the chords either side tell us about a dominant: is it the V of a minor key? */
function inMinorCadence(chord: ChordSymbol, prev: ChordSymbol | null, next: ChordSymbol | null): boolean {
  if (chord.quality !== 'dominant' || chord.sus !== null) return false;
  const afterHalfDim = prev !== null && prev.quality === 'half-diminished' && prev.root.pc === (chord.root.pc + 7) % 12;
  const toMinor = next !== null && (next.quality === 'minor' || next.quality === 'minor-major') && next.root.pc === (chord.root.pc + 5) % 12;
  return afterHalfDim || toMinor;
}

/** The shape cost of one voicing for one chord (see the file header). Exported for tests and for explaining a choice. */
export function shapeCost(v: Voicing, chord: ChordSymbol, profile: Profile, minorCadence = false): number {
  let cost = profile.family[v.family];
  if (v.position < profile.positionLow) cost += 0.7 * (profile.positionLow - v.position);
  if (v.position > profile.positionHigh) cost += 0.7 * (v.position - profile.positionHigh);
  cost += 0.5 * v.effort;
  if (v.awkward) cost += 3;
  const notes = v.notes;
  for (let i = 0; i < notes.length; i++) {
    const lo = notes[i]!;
    if (lo.fret === 0) cost += 2;
    for (let j = i + 1; j < notes.length; j++) {
      const hi = notes[j]!;
      if (hi.midi - lo.midi === 13 && !(lo.degree === 'R' && hi.degree === 'b9')) cost += 2.5;
    }
  }
  cost += profile.added * v.addedTones.length;
  cost += profile.omitted * v.omittedColours;
  if (v.rootless) cost += profile.rootless;
  if (v.frets[5] !== null) cost += profile.string1;
  if (v.frets[0] !== null) cost += profile.string6;
  if (minorCadence && v.addedTones.some((d) => d === '9' || d === '13')) cost += 6;
  if (chord.bass && notes[0] && notes[0].pc === chord.bass.pc) cost -= 4;
  return cost;
}

interface Cand {
  v: Voicing;
  shape: number;
  position: number;
  top: number;
  midis: readonly number[];
  mask: number;
}

function candidate(v: Voicing, shape: number): Cand {
  let mask = 0;
  v.frets.forEach((f, s) => {
    if (f !== null) mask |= 1 << s;
  });
  const midis = v.notes.map((n) => n.midi);
  return { v, shape, position: v.position, top: midis[midis.length - 1] ?? 0, midis, mask };
}

const POPCOUNT = Array.from({ length: 64 }, (_, n) => {
  let c = 0;
  for (let b = n; b > 0; b >>= 1) c += b & 1;
  return c;
});

function move(a: Cand, b: Cand): number {
  let d = b.position - a.position;
  if (d < 0) d = -d;
  let cost = d + (d > 4 ? 0.6 * (d - 4) * (d - 4) : 0);
  let top = b.top - a.top;
  if (top < 0) top = -top;
  cost += 0.3 * (top > 12 ? 12 : top);
  const am = a.midis;
  const bm = b.midis;
  let inner = 0;
  for (let j = 0; j < bm.length; j++) {
    const m = bm[j]!;
    let nearest = 127;
    for (let i = 0; i < am.length; i++) {
      let dist = m - am[i]!;
      if (dist < 0) dist = -dist;
      if (dist < nearest) nearest = dist;
    }
    inner += nearest;
  }
  cost += (0.2 * inner) / bm.length;
  cost += 0.25 * POPCOUNT[a.mask ^ b.mask]!;
  return cost;
}

/** The move cost between two voicings (see the file header). */
export function moveCost(a: Voicing, b: Voicing): number {
  return move(candidate(a, 0), candidate(b, 0));
}

interface Stage {
  indices: number[];
  chord: ChordSymbol;
  /** Every shape, in generation order, with its shape cost. */
  all: readonly Cand[];
  /** The shapes the search may choose from. */
  live: readonly Cand[];
  pinned: boolean;
}

function prune(all: readonly Cand[]): readonly Cand[] {
  if (all.length <= STAGE_KEEP) return all;
  const order = all.map((_, i) => i).sort((x, y) => all[x]!.shape - all[y]!.shape || x - y);
  const keep = new Set<number>(order.slice(0, STAGE_KEEP));
  const perBand = new Map<number, number>();
  for (const i of order) {
    const band = all[i]!.v.position >> 1;
    const n = perBand.get(band) ?? 0;
    if (n < BAND_KEEP) {
      perBand.set(band, n + 1);
      keep.add(i);
    }
  }
  return all.filter((_, i) => keep.has(i));
}

interface Scored {
  all: readonly Cand[];
  live: readonly Cand[];
}

/** Scored shapes per voicing list (the lists are shared by `generateVoicings`), keyed by what else the score depends on. */
const scoredCache = new WeakMap<readonly Voicing[], Map<string, Scored>>();

function scored(voicings: readonly Voicing[], chord: ChordSymbol, profileName: ProfileName, minor: boolean): Scored {
  let byKey = scoredCache.get(voicings);
  if (!byKey) {
    byKey = new Map();
    scoredCache.set(voicings, byKey);
  }
  const key = `${profileName}|${minor ? 1 : 0}|${chord.bass ? chord.bass.pc : ''}`;
  let hit = byKey.get(key);
  if (!hit) {
    const profile = PROFILES[profileName];
    const all = voicings.map((v) => candidate(v, shapeCost(v, chord, profile, minor)));
    hit = { all, live: prune(all) };
    byKey.set(key, hit);
  }
  return hit;
}

interface Solved {
  /** The shapes each stage may use. */
  lives: readonly (readonly Cand[])[];
  /** The chosen shape of each stage. */
  picks: readonly Cand[];
  total: number;
}

/** Viterbi over the stages: the cheapest path through one shape of each list. */
function solve(lives: readonly (readonly Cand[])[]): Solved {
  const picks: Cand[] = new Array<Cand>(lives.length);
  if (lives.length === 0) return { lives, picks, total: 0 };
  let best: number[] = lives[0]!.map((c) => c.shape);
  const back: Int32Array[] = [];
  for (let s = 1; s < lives.length; s++) {
    const from = lives[s - 1]!;
    const to = lives[s]!;
    const next: number[] = new Array<number>(to.length);
    const ptr = new Int32Array(to.length);
    for (let j = 0; j < to.length; j++) {
      const b = to[j]!;
      let bestCost = Infinity;
      let bestFrom = 0;
      for (let i = 0; i < from.length; i++) {
        // move() is at least the position change: skip a predecessor that cannot win.
        const a = from[i]!;
        const d = a.position > b.position ? a.position - b.position : b.position - a.position;
        if (best[i]! + d >= bestCost) continue;
        const c = best[i]! + move(a, b);
        if (c < bestCost) {
          bestCost = c;
          bestFrom = i;
        }
      }
      next[j] = bestCost + b.shape;
      ptr[j] = bestFrom;
    }
    back.push(ptr);
    best = next;
  }
  let at = 0;
  for (let j = 1; j < best.length; j++) if (best[j]! < best[at]!) at = j;
  const total = best[at]!;
  for (let s = lives.length - 1; s >= 0; s--) {
    picks[s] = lives[s]![at]!;
    if (s > 0) at = back[s - 1]![at]!;
  }
  return { lives, picks, total };
}

/** `repeats: 'same'` (see the file header): one shape for a symbol that comes back, where that costs little. */
function sameShapes(stages: readonly Stage[], free: Solved): Solved {
  const groups = new Map<string, number[]>();
  stages.forEach((stage, s) => {
    const members = groups.get(stage.chord.symbol);
    if (members) members.push(s);
    else groups.set(stage.chord.symbol, [s]);
  });
  const shapesOf = (plan: Solved, members: readonly number[]): string[] => [...new Set(members.map((s) => plan.picks[s]!.v.id))];
  let cur = free;
  for (let pass = 0; pass < SAME_SHAPE_PASSES; pass++) {
    let changed = false;
    for (const members of groups.values()) {
      const ids = shapesOf(cur, members);
      if (ids.length < 2) continue;
      let best: Solved | null = null;
      for (const id of ids) {
        const lives = cur.lives.slice();
        for (const s of members) {
          const held = stages[s]!.pinned ? undefined : stages[s]!.all.find((c) => c.v.id === id);
          if (held) lives[s] = [held];
        }
        const trial = solve(lives);
        if (best === null || trial.total < best.total) best = trial;
      }
      if (best === null) continue;
      const saved = ids.length - shapesOf(best, members).length;
      if (saved > 0 && best.total - cur.total <= SAME_SHAPE_BUDGET * saved) {
        cur = best;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return cur;
}

/** Shapes that are the same grip twelve frets apart share this key. */
function gripKey(v: Voicing): string {
  return v.frets.map((f) => (f === null ? 'x' : f === 0 ? 'o' : String(f - v.position))).join('-') + `@${v.position % 12}`;
}

/**
 * Plans the fingerings for a chord progression. Never throws for any chords and pins; throws RangeError only for
 * invalid options (see `generateVoicings`). Deterministic: the same input gives the same plan.
 */
export function planFingerings(chords: readonly ParsedChord[], options: PlanOptions = {}): Plan {
  const profileName: ProfileName = options.profile ?? 'comping';
  const voicingOptions = resolveVoicingOptions(options);
  const pins = options.pins ?? {};
  const wantAlternatives = Math.max(0, Math.trunc(options.alternatives ?? DEFAULT_ALTERNATIVES));
  const ignoredPins: number[] = [];

  // Neighbouring chords, skipping N.C., for the minor-cadence rule.
  const real: (ChordSymbol | null)[] = chords.map((c) => (c.kind === 'chord' ? c : null));
  const prevReal: (ChordSymbol | null)[] = [];
  const nextReal: (ChordSymbol | null)[] = new Array<ChordSymbol | null>(chords.length).fill(null);
  let seen: ChordSymbol | null = null;
  for (let i = 0; i < real.length; i++) {
    prevReal.push(seen);
    seen = real[i] ?? seen;
  }
  seen = null;
  for (let i = real.length - 1; i >= 0; i--) {
    nextReal[i] = seen;
    seen = real[i] ?? seen;
  }

  const stages: Stage[] = [];
  const stageOf: (Stage | null)[] = [];
  for (let i = 0; i < chords.length; i++) {
    const chord = real[i];
    if (!chord) {
      stageOf.push(null);
      continue;
    }
    const pinId = Object.prototype.hasOwnProperty.call(pins, i) ? pins[i] : undefined;
    const last = stages[stages.length - 1];
    if (pinId === undefined && last && !last.pinned && last.indices[last.indices.length - 1] === i - 1 && last.chord.symbol === chord.symbol) {
      last.indices.push(i);
      stageOf.push(last);
      continue;
    }
    // A run of identical chords is judged by its outer neighbours: look past the run for the next different chord.
    let after = nextReal[i] ?? null;
    for (let k = i + 1; k < chords.length && real[k]?.symbol === chord.symbol; k++) after = nextReal[k] ?? null;
    const minor = inMinorCadence(chord, prevReal[i] ?? null, after);
    const { all, live: pruned } = scored(generateVoicings(chord, voicingOptions), chord, profileName, minor);
    let live: readonly Cand[] | null = null;
    if (pinId !== undefined) {
      const pinned = all.find((c) => c.v.id === pinId);
      if (pinned) live = [pinned];
      else ignoredPins.push(i);
    }
    if (all.length === 0) {
      stageOf.push(null);
      continue;
    }
    const stage: Stage = { indices: [i], chord, all, live: live ?? pruned, pinned: live !== null };
    stages.push(stage);
    stageOf.push(stage);
  }

  let solved = solve(stages.map((s) => s.live));
  if (options.repeats === 'same') solved = sameShapes(stages, solved);
  const chosen = new Map<Stage, Cand>();
  stages.forEach((stage, s) => chosen.set(stage, solved.picks[s]!));
  const totalCost = solved.total;

  const alternativesOf = new Map<Stage, readonly Voicing[]>();
  stages.forEach((stage, s) => {
    const mine = chosen.get(stage)!;
    const before = s > 0 ? chosen.get(stages[s - 1]!)! : null;
    const after = s + 1 < stages.length ? chosen.get(stages[s + 1]!)! : null;
    const grips = new Set<string>([gripKey(mine.v)]);
    const out: Voicing[] = [];
    if (wantAlternatives > 0) {
      const costs = stage.all.map((c) => (c === mine ? Infinity : c.shape + (before ? move(before, c) : 0) + (after ? move(c, after) : 0)));
      // Repeated selection of the cheapest remaining shape; the first of equal costs wins.
      while (out.length < wantAlternatives) {
        let at = -1;
        for (let i = 0; i < costs.length; i++) if (costs[i]! < (at < 0 ? Infinity : costs[at]!)) at = i;
        if (at < 0) break;
        costs[at] = Infinity;
        const v = stage.all[at]!.v;
        const key = gripKey(v);
        if (grips.has(key)) continue;
        grips.add(key);
        out.push(v);
      }
    }
    alternativesOf.set(stage, out);
  });

  let totalTravel = 0;
  let maxShift = 0;
  let lastPosition: number | null = null;
  const steps: PlanStep[] = chords.map((chord, index) => {
    const stage = stageOf[index] ?? null;
    const voicing = stage ? chosen.get(stage)!.v : null;
    if (voicing) {
      if (lastPosition !== null) {
        const d = Math.abs(voicing.position - lastPosition);
        totalTravel += d;
        if (d > maxShift) maxShift = d;
      }
      lastPosition = voicing.position;
    }
    return {
      index,
      chord,
      voicing,
      alternatives: stage ? alternativesOf.get(stage)! : [],
      pinned: stage !== null && stage.pinned,
    };
  });

  return { profile: profileName, steps, totalCost: Math.round(totalCost * 1000) / 1000, totalTravel, maxShift, ignoredPins };
}
