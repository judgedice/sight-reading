// The count-in rule: every try counts in exactly two full bars of clicks in the piece's metre and tempo, whatever the
// difficulty, the tempo or the settings, with beat one of each count-in bar accented when the accent is on. Checked on
// the take plan (4/4, 3/4, 6/8 in dotted beats and in eighths, a pickup) and on the clicks both audio backends
// schedule from it (`planTakeClicks`, `takeT0`).
import { describe, expect, it } from 'vitest';
import type { TakeSchedule } from '../core/platform.ts';
import type { PreparedEvent, PreparedExcerpt, PreparedMeasure, SpelledPitch, Step } from '../core/types.ts';
import { configs } from '../../fixtures/follow/gen/io.ts';
import { planTakeClicks, takeT0 } from '../platform/shared/audio/metronome.ts';
import { COUNT_IN_BARS, countInBarsFor, planTake } from './take-plan.ts';

const cfg = configs();
const Q = 480;

const pitch = (name: string): SpelledPitch => {
  const m = /^([A-G])(\d)$/.exec(name);
  if (!m) throw new Error(name);
  return { step: m[1] as Step, alter: 0, octave: Number(m[2]) } as SpelledPitch;
};

/** A flute excerpt of one or more bars of equal notes in a metre, with an optional pickup of one count. */
function excerpt(o: { beats: number; beatType: 4 | 8; countUnitTicks: number; bpm: number; level?: number; pickup?: boolean }): PreparedExcerpt {
  const barTicks = o.beats * (4 / o.beatType) * Q;
  const measures: PreparedMeasure[] = [];
  let tick = 0;
  let id = 0;
  const note = (dur: number): PreparedEvent => {
    const p = pitch('A4');
    const e = { id: `e${++id}`, tick, dur, kind: 'note', concertPitch: p, writtenPitch: p } as PreparedEvent;
    tick += dur;
    return e;
  };
  if (o.pickup) measures.push({ index: 0, isPickup: true, startTick: 0, displayBar: 0, events: [note(o.countUnitTicks)] });
  for (let b = 0; b < 2; b++) {
    const start = tick;
    const events = Array.from({ length: barTicks / o.countUnitTicks }, () => note(o.countUnitTicks));
    measures.push({ index: measures.length, isPickup: false, startTick: start, displayBar: b + 1, events });
  }
  return {
    instrumentId: 'flute',
    excerptId: 'hand',
    levelServed: o.level ?? 3,
    meter: { beats: o.beats, beatType: o.beatType, countUnitTicks: o.countUnitTicks, countsPerBar: barTicks / o.countUnitTicks },
    pickupTicks: o.pickup ? o.countUnitTicks : 0,
    writtenKey: { fifths: 0, mode: 'major' },
    concertKey: { fifths: 0, mode: 'major' },
    clef: 'treble',
    measures,
    selection: { settings: { bpm: o.bpm } },
  } as unknown as PreparedExcerpt;
}

const schedule = (plan: ReturnType<typeof planTake>, p: Partial<TakeSchedule> = {}): TakeSchedule => ({
  leadSec: 0.6,
  bpm: plan.bpm,
  beatsPerBar: plan.beatsPerBar,
  countInBeats: plan.countInBeats,
  totalBeats: plan.totalBeats,
  mode: 'audible',
  timbre: 'classic',
  accentDb: 5,
  ...p,
});

const METRES = [
  { name: '4/4', beats: 4, beatType: 4, unit: Q, clicks: 8, accents: [0, 4] },
  { name: '3/4', beats: 3, beatType: 4, unit: Q, clicks: 6, accents: [0, 3] },
  { name: '2/4', beats: 2, beatType: 4, unit: Q, clicks: 4, accents: [0, 2] },
  // 6/8 counted in dotted quarters: two clicks a bar, as the existing count-in counts it.
  { name: '6/8 in dotted beats', beats: 6, beatType: 8, unit: 3 * (Q / 2), clicks: 4, accents: [0, 2] },
  // 6/8 counted in eighths (the slow form): six clicks a bar.
  { name: '6/8 in eighths', beats: 6, beatType: 8, unit: Q / 2, clicks: 12, accents: [0, 6] },
  { name: '9/8 in dotted beats', beats: 9, beatType: 8, unit: 3 * (Q / 2), clicks: 6, accents: [0, 3] },
] as const;

describe('every try counts in two full bars', () => {
  it('is two bars at every difficulty and every tempo: no level or tempo rule changes it', () => {
    expect(COUNT_IN_BARS).toBe(2);
    for (const level of Object.keys(cfg.levelByNumber).map(Number)) {
      for (let bpm = 30; bpm <= 240; bpm += 1) expect(countInBarsFor(cfg, level, bpm)).toBe(2);
    }
    // A level the config does not know (an edited ladder) still counts in two bars, never one.
    expect(countInBarsFor(cfg, 99, 60)).toBe(2);
    // The config holds the same number, so nothing that reads it directly disagrees.
    expect(cfg.levels.levels.every((l) => l.countInBars === COUNT_IN_BARS)).toBe(true);
    expect(cfg.levels.countIn.slowBars).toBe(COUNT_IN_BARS);
  });

  for (const m of METRES) {
    it(`${m.name}: ${m.clicks} count-in clicks, beat one of each bar accented, at the piece's tempo`, () => {
      const bpm = 90;
      const plan = planTake(excerpt({ beats: m.beats, beatType: m.beatType, countUnitTicks: m.unit, bpm }), cfg);
      expect(plan.countInBars).toBe(2);
      expect(plan.countInBeats).toBe(m.clicks);
      expect(plan.countInBeats).toBe(2 * plan.beatsPerBar);

      const now = 10;
      const t0 = takeT0(schedule(plan), now);
      const clicks = planTakeClicks(schedule(plan), t0);
      const countIn = clicks.filter((c) => c.countIn);
      expect(countIn).toHaveLength(m.clicks);
      // The first click after the lead; one beat apart at the tempo; the last one beat before bar 1 beat 1.
      const beat = 60 / bpm;
      expect(countIn[0]!.t as number).toBeCloseTo(now + 0.6, 9);
      countIn.forEach((c, i) => expect(c.t as number).toBeCloseTo(t0 - (m.clicks - i) * beat, 9));
      expect(t0 - (countIn[0]!.t as number)).toBeCloseTo(2 * plan.beatsPerBar * beat, 9);
      expect(countIn.flatMap((c, i) => (c.accent ? [i] : []))).toEqual([...m.accents]);
      // The music's first click is bar 1 beat 1, accented, exactly at t0.
      const first = clicks[m.clicks]!;
      expect(first.countIn).toBe(false);
      expect(first.accent).toBe(true);
      expect(first.t as number).toBeCloseTo(t0, 9);
    });
  }

  it('accent off: two bars still, no click accented', () => {
    const plan = planTake(excerpt({ beats: 3, beatType: 4, countUnitTicks: Q, bpm: 72 }), cfg);
    const clicks = planTakeClicks(schedule(plan, { accent: false }), 20);
    expect(clicks.filter((c) => c.countIn)).toHaveLength(6);
    expect(clicks.some((c) => c.accent)).toBe(false);
  });

  it('"Count-in only" plays the same two bars and then no click', () => {
    const plan = planTake(excerpt({ beats: 4, beatType: 4, countUnitTicks: Q, bpm: 100 }), cfg);
    const clicks = planTakeClicks(schedule(plan, { mode: 'countInOnly' }), 20);
    expect(clicks).toHaveLength(8);
    expect(clicks.every((c) => c.countIn)).toBe(true);
  });

  it('a slow tempo and a fast one, an easy difficulty and a hard one: two bars each', () => {
    for (const [level, bpm] of [[1, 40], [1, 60], [3, 65], [3, 66], [10, 176]] as const) {
      const plan = planTake(excerpt({ beats: 4, beatType: 4, countUnitTicks: Q, bpm, level }), cfg);
      expect(plan.countInBeats).toBe(8);
    }
  });

  it('a pickup: still two full bars of clicks; the pickup sounds inside the second', () => {
    const plan = planTake(excerpt({ beats: 3, beatType: 4, countUnitTicks: Q, bpm: 60, pickup: true }), cfg);
    expect(plan.countInBeats).toBe(6);
    // The first note is one beat before bar 1 beat 1: on the last count-in click.
    expect(plan.firstNoteSec).toBeCloseTo(-1, 9);
    const clicks = planTakeClicks(schedule(plan), 50).filter((c) => c.countIn);
    expect(clicks).toHaveLength(6);
    expect(clicks.at(-1)!.t as number).toBeCloseTo(50 + plan.firstNoteSec, 9);
  });
});
