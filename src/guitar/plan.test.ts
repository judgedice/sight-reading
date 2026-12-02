// Planner: small hand movement on ii-V-I chains and on a real lead-sheet progression (against naive baselines),
// pinning, repeated chords, profiles, determinism, speed, and a seeded property test over random progressions.
import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng.ts';
import { describePlan } from './diagram.ts';
import { moveCost, planFingerings, PROFILES, shapeCost } from './plan.ts';
import { parseChordSymbol } from './symbol.ts';
import { generateVoicings, STANDARD_TUNING } from './voicings.ts';
import type { ChordSymbol, ParsedChord, Plan, ProfileName, Voicing } from './types.ts';

function chords(text: string): ParsedChord[] {
  return text
    .split(/[\s|]+/)
    .filter((t) => t !== '')
    .map((t) => {
      const c = parseChordSymbol(t);
      if (c.kind === 'error') throw new Error(`not a chord: ${t}`);
      return c;
    });
}

const SAMPLE =
  'Eø A7 | C-7 F7 | F-7 B♭7 | D♭7sus D7alt | E♭Δ A♭sus | B♭Δ | Eø A7 | D-7 | B♭-7 E♭7 | FΔ | Eø A7 | Aø D7alt | G7alt | C-7 | A♭7 | B♭° B♭Δ | Eø A7alt | Dø G7alt | C-7 F7 | B♭Δ';

function travelOf(voicings: readonly Voicing[]): { total: number; max: number } {
  let total = 0;
  let max = 0;
  for (let i = 1; i < voicings.length; i++) {
    const d = Math.abs(voicings[i]!.position - voicings[i - 1]!.position);
    total += d;
    max = Math.max(max, d);
  }
  return { total, max };
}

const chosen = (plan: Plan): Voicing[] => plan.steps.flatMap((s) => (s.voicing ? [s.voicing] : []));
const positions = (plan: Plan): number[] => chosen(plan).map((v) => v.position);

/** Naive choice 1: one grip slid along the neck, the root-position shell with its root on the 6th string. */
function naiveRootOnSixth(cs: readonly ParsedChord[]): Voicing[] {
  return cs.map((c) => generateVoicings(c).find((v) => v.family === 'shell' && v.frets[0] !== null && !v.frets.includes(0))!);
}
/** Naive choice 2: the lowest-position root-position shell, root on the 6th or the 5th string. */
function naiveLowestShell(cs: readonly ParsedChord[]): Voicing[] {
  return cs.map((c) => generateVoicings(c).find((v) => v.family === 'shell' && !v.frets.includes(0))!);
}

describe('planFingerings: ii-V-I chains', () => {
  it.each([
    'Dm7 G7 Cmaj7',
    'Gm7 C7 Fmaj7',
    'Cm7 F7 Bbmaj7',
    'Fm7 Bb7 Ebmaj7',
    'F#m7 B7 Emaj7',
    'Dm7b5 G7b9 Cm6',
    'Am7b5 D7alt Gm7',
    'Dm7 G7 Cmaj7 A7 Dm7 G7 C6',
    'Em7 A7 Dm7 G7 Cmaj7',
  ])('%s stays in one hand position', (text) => {
    const cs = chords(text);
    const plan = planFingerings(cs);
    expect(plan.steps.every((s) => s.voicing !== null)).toBe(true);
    // No change moves the hand more than two frets, and the whole chain averages under one fret per change.
    expect(plan.maxShift).toBeLessThanOrEqual(2);
    expect(plan.totalTravel).toBeLessThanOrEqual(cs.length - 1);
    // The top voice moves by step or stays: no leap larger than a major third.
    const tops = chosen(plan).map((v) => v.notes[v.notes.length - 1]!.midi);
    for (let i = 1; i < tops.length; i++) expect(Math.abs(tops[i]! - tops[i - 1]!)).toBeLessThanOrEqual(4);
    // Comping register: every shape sits between the 2nd and the 10th fret.
    for (const p of positions(plan)) {
      expect(p).toBeGreaterThanOrEqual(2);
      expect(p).toBeLessThanOrEqual(10);
    }
  });

  it('plays the textbook drop-2 chain for Dm7 G7 Cmaj7', () => {
    expect(describePlan(planFingerings(chords('Dm7 G7 Cmaj7')), 'plain')).toBe(
      [
        'Dm7: x 5 7 5 6 x, fingers - 1 3 1 2 -, D minor 7, drop 2, finger 1 barre at fret 5, 5th position',
        'G7: x 5 5 4 6 x, fingers - 2 3 1 4 -, G 7, drop 2, 4th position',
        'Cmaj7: x 3 5 4 5 x, fingers - 1 3 2 4 -, C major 7, drop 2, 3rd position',
      ].join('\n'),
    );
  });

  it('keeps natural 9ths and 13ths off the dominant of a minor ii-V', () => {
    for (const profile of ['comping', 'full'] as const) {
      const plan = planFingerings(chords('Dm7b5 G7 Cm7 | Am7b5 D7 Gm6 | F7 Bbm7'), { profile });
      for (const i of [1, 4, 6]) {
        const v = plan.steps[i]!.voicing!;
        expect(v.addedTones.filter((d) => d === '9' || d === '13'), `${profile} ${v.id}`).toEqual([]);
      }
    }
  });
});

describe('planFingerings: the sample lead sheet', () => {
  const cs = chords(SAMPLE);
  const plan = planFingerings(cs);

  it('travels far less than the naive choices', () => {
    const slid = travelOf(naiveRootOnSixth(cs));
    const lowShell = travelOf(naiveLowestShell(cs));
    // Measured: plan 18 frets over 32 changes; root-on-6th shells 135; lowest-position shells 52.
    expect(slid.total).toBe(135);
    expect(lowShell.total).toBe(52);
    expect(plan.totalTravel).toBeLessThanOrEqual(20);
    expect(plan.totalTravel).toBeLessThan(slid.total / 5);
    expect(plan.totalTravel).toBeLessThan(lowShell.total / 2);
    expect(plan.totalTravel).toBe(travelOf(chosen(plan)).total);
    expect(plan.maxShift).toBe(travelOf(chosen(plan)).max);
  });

  it('never moves more than five frets between neighbouring chords (in fact at most two)', () => {
    expect(plan.maxShift).toBeLessThanOrEqual(5);
    expect(plan.maxShift).toBeLessThanOrEqual(2);
    expect(slidMax()).toBeGreaterThan(5);
    function slidMax(): number {
      return travelOf(naiveRootOnSixth(cs)).max;
    }
  });

  it('uses compact shapes on the middle strings in the comping register', () => {
    for (const s of plan.steps) {
      const v = s.voicing!;
      expect(v.notes.length === 3 || v.notes.length === 4).toBe(true);
      expect(v.position).toBeGreaterThanOrEqual(3);
      expect(v.position).toBeLessThanOrEqual(10);
      expect(v.awkward).toBe(false);
      expect(v.frets.includes(0)).toBe(false);
      expect(v.frets[5]).toBeNull(); // the top string is left alone
    }
    const onMiddle = plan.steps.filter((s) => s.voicing!.frets[0] === null).length;
    expect(onMiddle).toBeGreaterThanOrEqual(plan.steps.length - 2);
  });

  it('voices what the symbols name', () => {
    const at = (i: number): Voicing => plan.steps[i]!.voicing!;
    const degrees = (i: number): string[] => at(i).notes.map((n) => n.degree);
    // Eø: the b5. D7alt and G7alt: an altered 9th and an altered 5th. Sus chords: the 4th, no 3rd. B♭°: a diminished 7.
    expect(degrees(0)).toContain('b5');
    for (const i of [7, 20, 21, 27, 29]) {
      expect(cs[i]!.kind === 'chord' && (cs[i] as ChordSymbol).alt).toBe(true);
      expect(degrees(i).some((d) => d === 'b9' || d === '#9')).toBe(true);
      expect(degrees(i).some((d) => d === 'b5' || d === 'b13')).toBe(true);
      expect(at(i).omittedColours).toBe(0);
    }
    for (const i of [6, 9]) {
      expect(degrees(i)).toContain('4');
      expect(degrees(i)).not.toContain('3');
    }
    expect(degrees(24).sort()).toEqual(['R', 'b3', 'b5', 'bb7'].sort());
  });

  it('prints as text', () => {
    const lines = describePlan(plan).split('\n');
    expect(lines).toHaveLength(cs.length);
    expect(lines[0]).toBe('Eø: x 7 8 7 8 x, fingers - 1 2 1 3 -, E half-diminished 7, drop 2, finger 1 barre at fret 7, 7th position');
    expect(lines[13]).toBe('D-7: x 5 7 5 6 x, fingers - 1 3 1 2 -, D minor 7, drop 2, finger 1 barre at fret 5, 5th position');
  });

  it('offers ranked, distinct alternatives for every chord', () => {
    for (const s of plan.steps) {
      expect(s.alternatives.length).toBe(6);
      const ids = s.alternatives.map((v) => v.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).not.toContain(s.voicing!.id);
      const own = new Set(generateVoicings(s.chord).map((v) => v.id));
      for (const id of ids) expect(own.has(id)).toBe(true);
    }
    // Ranked by cost in context: shape plus the moves from and to the chosen neighbours.
    const i = 5;
    const chord = cs[i] as ChordSymbol;
    const before = plan.steps[i - 1]!.voicing!;
    const after = plan.steps[i + 1]!.voicing!;
    const local = (v: Voicing): number => shapeCost(v, chord, PROFILES.comping) + moveCost(before, v) + moveCost(v, after);
    const costs = plan.steps[i]!.alternatives.map(local);
    for (let k = 1; k < costs.length; k++) expect(costs[k]!).toBeGreaterThanOrEqual(costs[k - 1]! - 1e-9);
    expect(local(plan.steps[i]!.voicing!)).toBeLessThanOrEqual(costs[0]! + 1e-9);
    expect(planFingerings(cs, { alternatives: 2 }).steps[0]!.alternatives).toHaveLength(2);
    expect(planFingerings(cs, { alternatives: 0 }).steps[0]!.alternatives).toHaveLength(0);
  });

  it('is deterministic', () => {
    expect(planFingerings(chords(SAMPLE))).toEqual(plan);
  });
});

describe('planFingerings: pinning', () => {
  const cs = chords(SAMPLE);
  const free = planFingerings(cs);

  it('keeps the pinned shape and moves its neighbours towards it', () => {
    // C-7 (index 2) is planned at the 5th fret between A7 and F7; pin it up at the 12th.
    const pinId = 'x-13-13-12-13-x';
    expect(free.steps[2]!.voicing!.position).toBe(5);
    const pinned = planFingerings(cs, { pins: { 2: pinId } });
    expect(pinned.steps[2]!.voicing!.id).toBe(pinId);
    expect(pinned.steps[2]!.pinned).toBe(true);
    expect(pinned.steps.filter((s) => s.pinned)).toHaveLength(1);
    expect(pinned.ignoredPins).toEqual([]);
    for (const i of [1, 3]) {
      const was = Math.abs(free.steps[i]!.voicing!.position - 12);
      const now = Math.abs(pinned.steps[i]!.voicing!.position - 12);
      expect(now).toBeLessThan(was);
      expect(now).toBeLessThanOrEqual(4);
    }
    // The hand walks up to the pin and back: no jump over five frets appears anywhere.
    expect(pinned.maxShift).toBeLessThanOrEqual(5);
    // Far from the pin the plan is unchanged.
    for (let i = 12; i < cs.length; i++) expect(pinned.steps[i]!.voicing!.id).toBe(free.steps[i]!.voicing!.id);
  });

  it('pinning the shapes already chosen changes nothing', () => {
    const pins: Record<number, string> = {};
    free.steps.forEach((s, i) => {
      if (i % 3 === 0) pins[i] = s.voicing!.id;
    });
    const again = planFingerings(cs, { pins });
    expect(again.steps.map((s) => s.voicing!.id)).toEqual(free.steps.map((s) => s.voicing!.id));
  });

  it('a swap from the alternatives can be pinned', () => {
    const alt = free.steps[10]!.alternatives[0]!;
    const swapped = planFingerings(cs, { pins: { 10: alt.id } });
    expect(swapped.steps[10]!.voicing!.id).toBe(alt.id);
    expect(swapped.maxShift).toBeLessThanOrEqual(5);
  });

  it('reports a pin the chord does not have and plans as if it were absent', () => {
    const odd = planFingerings(cs, { pins: { 4: 'x-1-1-1-1-x', 99: 'x-3-2-4-x-x' } });
    expect(odd.ignoredPins).toEqual([4]);
    expect(odd.steps.map((s) => s.voicing!.id)).toEqual(free.steps.map((s) => s.voicing!.id));
    expect(odd.steps[4]!.pinned).toBe(false);
  });
});

describe('planFingerings: rules and profiles', () => {
  it('repeated consecutive chords keep their shape', () => {
    const plan = planFingerings(chords('Dm7 Dm7 G7 G7 G7 Cmaj7 Cmaj7 | Dm7 G7 | Cmaj7 Cmaj7'));
    const ids = plan.steps.map((s) => s.voicing!.id);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[3]).toBe(ids[2]);
    expect(ids[4]).toBe(ids[2]);
    expect(ids[6]).toBe(ids[5]);
    expect(ids[10]).toBe(ids[9]);
    // Spelled differently, still the same chord.
    const mixed = planFingerings(chords('C-7 Cm7 Cmin7 F7'));
    expect(new Set(mixed.steps.slice(0, 3).map((s) => s.voicing!.id)).size).toBe(1);
  });

  it('N.C. has no shape and does not break the chain', () => {
    const plan = planFingerings(chords('Dm7 N.C. G7 Cmaj7 N.C.'));
    expect(plan.steps.map((s) => s.voicing === null)).toEqual([false, true, false, false, true]);
    expect(plan.steps[1]!.alternatives).toEqual([]);
    expect(plan.maxShift).toBeLessThanOrEqual(2);
    expect(planFingerings(chords('N.C.')).steps[0]!.voicing).toBeNull();
    expect(planFingerings([])).toMatchObject({ steps: [], totalTravel: 0, maxShift: 0, totalCost: 0 });
  });

  it('simple plays shells with the root in the bass', () => {
    const plan = planFingerings(chords(SAMPLE), { profile: 'simple' });
    expect(plan.profile).toBe('simple');
    const shells = plan.steps.filter((s) => s.voicing!.family === 'shell');
    expect(shells.length).toBeGreaterThanOrEqual(plan.steps.length - 2);
    for (const s of plan.steps) {
      expect(s.voicing!.rootless).toBe(false);
      expect(s.voicing!.addedTones).toEqual([]);
    }
    expect(plan.maxShift).toBeLessThanOrEqual(5);
  });

  it('full plays four-note drop shapes and adds extensions', () => {
    const plan = planFingerings(chords(SAMPLE), { profile: 'full' });
    for (const s of plan.steps) {
      expect(s.voicing!.notes).toHaveLength(4);
      expect(['drop-2', 'drop-3', 'shell-extended']).toContain(s.voicing!.family);
      expect(s.voicing!.omittedColours).toBe(0);
    }
    const extended = (p: Plan): number => p.steps.filter((s) => s.voicing!.addedTones.length > 0).length;
    expect(extended(plan)).toBeGreaterThan(extended(planFingerings(chords(SAMPLE))));
    expect(plan.maxShift).toBeLessThanOrEqual(5);
  });

  it('a slash chord prefers its bass note at the bottom', () => {
    const plan = planFingerings(chords('Cmaj7/E Fmaj7 | G7/B Cmaj7 | Dm7/C G7'));
    expect(plan.steps[0]!.voicing!.notes[0]!.name).toBe('E');
    expect(plan.steps[2]!.voicing!.notes[0]!.name).toBe('B');
    expect(plan.steps[4]!.voicing!.notes[0]!.name).toBe('C');
  });

  it('respects tuning, fret count and span', () => {
    const cs = chords(SAMPLE);
    const short = planFingerings(cs, { fretCount: 9, maxSpan: 3 });
    for (const s of short.steps) {
      expect(s.voicing!.span).toBeLessThanOrEqual(3);
      expect(Math.max(...s.voicing!.frets.map((f) => f ?? 0))).toBeLessThanOrEqual(9);
    }
    expect(() => planFingerings(cs, { tuning: [1, 2, 3] })).toThrow(RangeError);
  });

  it('the cost reported is the sum of shape and move costs along the plan', () => {
    const cs = chords('Dm7 G7 Cmaj7 A7 Dm7 G7 C6');
    const plan = planFingerings(cs);
    let sum = 0;
    plan.steps.forEach((s, i) => {
      sum += shapeCost(s.voicing!, cs[i] as ChordSymbol, PROFILES.comping);
      if (i > 0) sum += moveCost(plan.steps[i - 1]!.voicing!, s.voicing!);
    });
    expect(plan.totalCost).toBeCloseTo(sum, 2);
  });
});

const ROOTS = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const TYPES = [
  '', 'm', '6', 'm6', '6/9', 'maj7', 'maj9', 'maj7#11', 'm7', 'm9', 'm11', 'mMaj7', '7', '9', '11', '13', 'sus', 'sus2',
  '7sus', '9sus', '13sus', '7b5', '7#5', '7b9', '7#9', '7#11', '7b13', '13b9', '7b9b13', '7#9#5', '7alt', 'm7b5',
  'dim', 'dim7', 'aug', 'add9', 'maj7/E', 'm7/G',
];

describe('planFingerings: property test over random progressions', () => {
  it('never throws and always returns a playable plan (seeded)', () => {
    const rng = createRng(20240611);
    const profiles: ProfileName[] = ['comping', 'simple', 'full'];
    let planned = 0;
    for (let run = 0; run < 150; run++) {
      const length = rng.int(1, 25);
      const cs: ParsedChord[] = [];
      for (let i = 0; i < length; i++) {
        const text = rng.int(0, 20) === 0 ? 'N.C.' : ROOTS[rng.int(0, ROOTS.length)]! + TYPES[rng.int(0, TYPES.length)]!;
        const c = parseChordSymbol(text);
        if (c.kind === 'error') throw new Error(text);
        cs.push(c);
        if (rng.int(0, 4) === 0) cs.push(c); // a repeated chord now and then
      }
      const profile = profiles[rng.int(0, 3)]!;
      const pins: Record<number, string> = {};
      const garbage: number[] = [];
      for (let i = 0; i < cs.length; i++) {
        const roll = rng.int(0, 10);
        const own = generateVoicings(cs[i]!);
        if (roll === 0 && own.length > 0) pins[i] = own[rng.int(0, own.length)]!.id;
        if (roll === 1) {
          pins[i] = 'x-0-0-0-0-99';
          if (cs[i]!.kind === 'chord') garbage.push(i);
        }
      }
      const plan = planFingerings(cs, { profile, pins });
      expect(planFingerings(cs, { profile, pins })).toEqual(plan);
      expect(plan.steps).toHaveLength(cs.length);
      expect(plan.ignoredPins).toEqual(garbage);
      expect(Number.isFinite(plan.totalCost)).toBe(true);
      const voiced: Voicing[] = [];
      plan.steps.forEach((s, i) => {
        expect(s.index).toBe(i);
        expect(s.chord).toBe(cs[i]);
        if (s.chord.kind === 'no-chord') {
          expect(s.voicing).toBeNull();
          return;
        }
        const v = s.voicing;
        expect(v, `${s.chord.symbol} has no shape`).not.toBeNull();
        if (!v) return;
        voiced.push(v);
        planned++;
        // Playable: one of the chord's own generated shapes (each of which the sweep in voicings.test.ts checks).
        expect(generateVoicings(s.chord)).toContain(v);
        expect(v.span).toBeLessThanOrEqual(4);
        expect(new Set(v.fingers.filter((f) => f !== null)).size).toBeLessThanOrEqual(4);
        expect(v.frets.every((f, k) => f === null || v.notes.some((n) => n.string === k && n.midi === STANDARD_TUNING[k]! + f))).toBe(true);
        const pin = pins[i];
        if (pin !== undefined && !garbage.includes(i)) {
          expect(v.id).toBe(pin);
          expect(s.pinned).toBe(true);
        }
        if (i > 0 && cs[i - 1] === cs[i] && pins[i] === undefined && pins[i - 1] === undefined) expect(v.id).toBe(plan.steps[i - 1]!.voicing!.id);
        expect(s.alternatives.length).toBeLessThanOrEqual(6);
        expect(s.alternatives).not.toContain(v);
      });
      expect(plan.totalTravel).toBe(travelOf(voiced).total);
      expect(plan.maxShift).toBe(travelOf(voiced).max);
    }
    expect(planned).toBeGreaterThan(1500);
  });

  it('without pins, random progressions never jump more than five frets', () => {
    const rng = createRng(77);
    let worst = 0;
    for (let run = 0; run < 100; run++) {
      const cs = Array.from({ length: rng.int(4, 33) }, () => parseChordSymbol(ROOTS[rng.int(0, ROOTS.length)]! + TYPES[rng.int(0, TYPES.length)]!) as ChordSymbol);
      worst = Math.max(worst, planFingerings(cs).maxShift);
    }
    expect(worst).toBeLessThanOrEqual(5);
  });
});

describe("planFingerings: one shape for a chord that comes back (repeats: 'same')", () => {
  const cs = chords(SAMPLE);
  const symbolOf = (i: number): string => (cs[i] as ChordSymbol).symbol;
  const shapes = (plan: Plan): number => new Set(plan.steps.map((s, i) => `${symbolOf(i)} ${s.voicing!.id}`)).size;
  const symbols = new Set(cs.map((_, i) => symbolOf(i))).size;
  const free = planFingerings(cs);
  const same = planFingerings(cs, { repeats: 'same' });

  it('the free plan follows the hand, so F7 is played with two shapes', () => {
    // Bar 2 near the 5th fret, with the 7th on the bottom; bar 19 near the 8th, with the root on the bottom.
    expect([free.steps[3]!.voicing!.id, free.steps[31]!.voicing!.id]).toEqual(['x-6-7-5-6-x', 'x-8-10-8-10-x']);
    expect(planFingerings(cs, { repeats: 'free' })).toEqual(free);
    expect(symbols).toBe(21);
    expect(shapes(free)).toBe(29);
  });

  it('gives every repeated symbol one shape for three more frets of travel', () => {
    expect(same.steps[3]!.voicing!.id).toBe('x-6-7-5-6-x');
    expect(same.steps[31]!.voicing!.id).toBe('x-6-7-5-6-x');
    expect(shapes(same)).toBe(symbols);
    // Measured: 18 frets and a biggest move of 2 free; 21 frets and a biggest move of 1 with one shape per chord.
    expect(free.totalTravel).toBe(18);
    expect(same.totalTravel).toBe(21);
    expect(same.maxShift).toBe(1);
    expect(same.totalCost).toBeGreaterThanOrEqual(free.totalCost);
    expect(same.totalCost - free.totalCost).toBeLessThan(3);
    expect(same.steps.every((s) => !s.pinned)).toBe(true);
    expect(planFingerings(cs, { repeats: 'same' })).toEqual(same);
  });

  it('keeps the register, the string set and the cost invariant', () => {
    let sum = 0;
    same.steps.forEach((s, i) => {
      const v = s.voicing!;
      expect(v.position).toBeGreaterThanOrEqual(3);
      expect(v.position).toBeLessThanOrEqual(10);
      expect(v.frets[5]).toBeNull();
      const chord = cs[i] as ChordSymbol;
      const prev = i > 0 ? (cs[i - 1] as ChordSymbol) : null;
      const next = i + 1 < cs.length ? (cs[i + 1] as ChordSymbol) : null;
      const minor =
        chord.quality === 'dominant' &&
        chord.sus === null &&
        ((prev !== null && prev.quality === 'half-diminished' && prev.root.pc === (chord.root.pc + 7) % 12) || (next !== null && next.quality === 'minor' && next.root.pc === (chord.root.pc + 5) % 12));
      sum += shapeCost(v, chord, PROFILES.comping, minor);
      if (i > 0) sum += moveCost(same.steps[i - 1]!.voicing!, v);
    });
    expect(same.totalCost).toBeCloseTo(sum, 2);
  });

  it('stays close to the free plan in the other profiles', () => {
    for (const profile of ['simple', 'full'] as ProfileName[]) {
      const a = planFingerings(cs, { profile });
      const b = planFingerings(cs, { profile, repeats: 'same' });
      expect(shapes(b)).toBeLessThan(shapes(a));
      expect(b.totalTravel - a.totalTravel).toBeLessThanOrEqual(4);
      expect(b.maxShift).toBeLessThanOrEqual(5);
    }
  });

  it('does not force one shape when the tune is far apart on the neck', () => {
    // Pinned up at the 12th fret, the last C-7 keeps its place; the first two still share a shape.
    const pinId = 'x-13-13-12-13-x';
    const plan = planFingerings(cs, { repeats: 'same', pins: { 30: pinId } });
    expect(plan.steps[30]!.voicing!.id).toBe(pinId);
    expect(plan.steps.filter((s) => s.pinned)).toHaveLength(1);
    expect(plan.steps[2]!.voicing!.id).toBe(plan.steps[22]!.voicing!.id);
    expect(plan.maxShift).toBeLessThanOrEqual(5);
  });

  it('never throws on short or odd input', () => {
    expect(planFingerings([], { repeats: 'same' }).steps).toEqual([]);
    const nc = planFingerings(chords('Cm7 N.C. F7 Cm7 N.C. Cm7'), { repeats: 'same' });
    expect(nc.steps.map((s) => s.voicing === null)).toEqual([false, true, false, false, true, false]);
    expect(new Set([0, 3, 5].map((i) => nc.steps[i]!.voicing!.id)).size).toBe(1);
  });
});

describe('planFingerings: speed', () => {
  const now = (): number => Number(process.hrtime.bigint()) / 1e6;

  it('plans 64 chords in well under 50 ms', () => {
    planFingerings(chords('Dm7 G7 Cmaj7')); // load the code paths once
    // A long real progression: the sample sheet twice over, 64 chords.
    const sheet = [...chords(SAMPLE), ...chords(SAMPLE)].slice(0, 64);
    expect(sheet).toHaveLength(64);
    // 64 random chords, mostly different from each other. A new tuning each time means no shape is cached.
    const rng = createRng(5);
    const random = Array.from({ length: 64 }, () => parseChordSymbol(ROOTS[rng.int(0, ROOTS.length)]! + TYPES[rng.int(0, TYPES.length)]!) as ChordSymbol);
    const time = (cs: readonly ParsedChord[], lower: number): number => {
      const tuning = STANDARD_TUNING.map((m) => m - lower);
      const t0 = now();
      const plan = planFingerings(cs, { tuning });
      const ms = now() - t0;
      expect(plan.steps.every((s) => s.voicing !== null)).toBe(true);
      return ms;
    };
    const uncachedSheet = Math.min(time(sheet, 1), time(sheet, 2), time(sheet, 3));
    const uncachedRandom = Math.min(time(random, 4), time(random, 5), time(random, 6));
    const t0 = now();
    for (let i = 0; i < 10; i++) planFingerings(sheet, { tuning: STANDARD_TUNING.map((m) => m - 1) });
    const cached = (now() - t0) / 10;
    const t1 = now();
    for (let i = 0; i < 10; i++) planFingerings(sheet, { tuning: STANDARD_TUNING.map((m) => m - 1), repeats: 'same' });
    expect((now() - t1) / 10).toBeLessThan(25);
    expect(uncachedSheet).toBeLessThan(25);
    expect(uncachedRandom).toBeLessThan(50);
    expect(cached).toBeLessThan(10);
  });
});
