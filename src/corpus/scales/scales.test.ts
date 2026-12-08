// Scales (PLAN ruling 68): the generator writes every scale in config/scales.json with the right pitches, spelling,
// key signature, range and rhythm, and as a prepared excerpt the practice pipeline takes unchanged.
import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PreparedExcerpt, ScalesConfig, SpelledPitch } from '../../core/types.ts';
import { configs } from '../../../fixtures/follow/gen/io.ts';
import { toMidi } from '../../theory/index.ts';
import { buildExpectedNotes } from '../expected/index.ts';
import { planTake } from '../../session/take-plan.ts';
import scalesJson from '../../../config/scales.json';
import scalesSchema from '../../../schemas/scales.schema.json';
import {
  isScaleExcerptId,
  loadScales,
  nextScaleId,
  parsePitchName,
  prepareScale,
  scaleBpm,
  scaleExcerpt,
  scaleExcerptId,
  scaleProblems,
  scaleKey,
  scaleRange,
  scaleLevels,
  scalePitches,
  scaleRefOf,
  scaleSetFor,
  scaleSetLevel,
  scaleSetOf,
  scaleSetsFor,
  ScalesConfigError,
} from './index.ts';

const cfg = configs();
const scales = loadScales(scalesJson, cfg);
const SIGN: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 0: '', 1: '#', 2: '##' };
const nameOf = (p: SpelledPitch): string => `${p.step}${SIGN[p.alter]}${p.octave}`;
const notesOf = (p: PreparedExcerpt) => p.measures.flatMap((m) => m.events).filter((e) => e.kind === 'note');
/** Written note names in order, a tied continuation not repeated. */
const written = (p: PreparedExcerpt): string[] => notesOf(p).filter((e) => e.kind === 'note' && !e.tieStop).map((e) => (e.kind === 'note' ? nameOf(e.writtenPitch) : ''));
const clone = (): ScalesConfig => JSON.parse(JSON.stringify(scalesJson)) as ScalesConfig;

/** The baritone's scales as a singer reads them, easy to harder. */
const BARITONE: Record<string, { notes: string; fifths: number; mode: 'major' | 'minor'; bars: number; range: [string, string] }> = {
  'five-note-c': { notes: 'C3 D3 E3 F3 G3 F3 E3 D3 C3', fifths: 0, mode: 'major', bars: 3, range: ['C3', 'G3'] },
  'five-note-d': { notes: 'D3 E3 F#3 G3 A3 G3 F#3 E3 D3', fifths: 2, mode: 'major', bars: 3, range: ['D3', 'A3'] },
  'five-note-bb': { notes: 'Bb2 C3 D3 Eb3 F3 Eb3 D3 C3 Bb2', fifths: -2, mode: 'major', bars: 3, range: ['Bb2', 'F3'] },
  'octave-c': { notes: 'C3 D3 E3 F3 G3 A3 B3 C4 B3 A3 G3 F3 E3 D3 C3', fifths: 0, mode: 'major', bars: 4, range: ['C3', 'C4'] },
  'octave-bb': { notes: 'Bb2 C3 D3 Eb3 F3 G3 A3 Bb3 A3 G3 F3 Eb3 D3 C3 Bb2', fifths: -2, mode: 'major', bars: 4, range: ['Bb2', 'Bb3'] },
  'arpeggio-c': { notes: 'C3 E3 G3 C4 G3 E3 C3', fifths: 0, mode: 'major', bars: 2, range: ['C3', 'C4'] },
  'octave-a-minor': { notes: 'A2 B2 C3 D3 E3 F3 G3 A3 G3 F3 E3 D3 C3 B2 A2', fifths: 0, mode: 'minor', bars: 4, range: ['A2', 'A3'] },
};

const midi = (name: string): number => toMidi(parsePitchName(name));

describe('the scale sets of the launch instruments and voices (R89)', () => {
  const launch = cfg.instruments.instruments.filter((i) => i.status === 'launch' && i.id !== 'voice-baritone');

  it('keep every note inside the instrument tier B, the set span, and at difficulty 1 allow one accidental at most', () => {
    for (const inst of launch) {
      const set = scaleSetFor(scales, inst.id)!;
      expect(set, inst.id).not.toBeNull();
      expect([midi(set.span[0]), midi(set.span[1])], inst.id).toEqual(inst.tiers.B);
      for (const def of set.scales) {
        expect(Math.abs(scaleKey(scaleRefOf(scales, def)).fifths), `${inst.id} ${def.id}`).toBeLessThanOrEqual(1);
        expect(def.mode).toBe('major');
      }
    }
  });

  it('start with a five-note scale inside tier A, the difficulty 1 band, at the middle of its tempo range', () => {
    const [min, max] = [cfg.levelByNumber[1]!.tempo.minBpm, cfg.levelByNumber[1]!.tempo.maxBpm];
    for (const inst of launch) {
      const def = scaleSetFor(scales, inst.id)!.scales[0]!;
      expect(def.pattern, inst.id).toBe('five-note');
      const [lo, hi] = scaleRange(scaleRefOf(scales, def));
      expect(lo, inst.id).toBeGreaterThanOrEqual(inst.tiers.A[0]);
      expect(hi, inst.id).toBeLessThanOrEqual(inst.tiers.A[1]);
      // A kept try counts towards the level window only at or above the middle tempo.
      expect(def.bpm, inst.id).toBeGreaterThanOrEqual((min + max) / 2);
    }
  });
});

describe('config/scales.json', () => {
  it('validates against schemas/scales.schema.json (Ajv strict) and loads', () => {
    const ajv = new Ajv({ strict: true, allowUnionTypes: true, allErrors: true });
    const validate = ajv.compile(scalesSchema);
    expect(validate(JSON.parse(readFileSync(new URL('../../../config/scales.json', import.meta.url), 'utf8'))), JSON.stringify(validate.errors)).toBe(true);
    expect(Object.isFrozen(scales)).toBe(true);
    expect(scaleProblems(scales, cfg)).toEqual([]);
  });

  it('offers scales for every launch instrument and voice (R89), the baritone first, in the order easy to harder', () => {
    const launch = cfg.instruments.instruments.filter((i) => i.status === 'launch').map((i) => i.id);
    expect(scales.sets[0]!.instrumentId).toBe('voice-baritone');
    // One set of simple scales (difficulty 1) and, since R91, one of harder scales (difficulty 2) for each.
    for (const level of [1, 2]) expect(scales.sets.filter((s) => scaleSetLevel(scales, s) === level).map((s) => s.instrumentId).sort(), `difficulty ${level}`).toEqual([...launch].sort());
    expect(scaleLevels(scales)).toEqual([1, 2]);
    expect(scaleSetFor(scales, 'voice-baritone')?.scales.map((s) => s.id)).toEqual(Object.keys(BARITONE));
    expect(scaleSetFor(scales, 'voice-baritone', 1)).toBe(scaleSetFor(scales, 'voice-baritone'));
    // Beta instruments keep difficulty 1 pieces: no set.
    expect(scaleSetFor(scales, 'sax-tenor')).toBeNull();
    expect(scaleSetFor(scales, 'sax-tenor', 2)).toBeNull();
    expect(scaleSetsFor(scales, 'sax-tenor')).toEqual([]);
    expect(scaleSetFor(scales, 'voice-baritone', 3)).toBeNull();
    expect(scaleSetFor(null, 'voice-baritone')).toBeNull();
  });

  it('is graded at difficulty 1, in 4/4, with default tempos from 60 to 72', () => {
    expect(scales.level).toBe(1);
    expect(scales.rhythm.meter).toBe('4/4');
    for (const s of scaleSetFor(scales, 'voice-baritone')!.scales) {
      expect(s.bpm).toBeGreaterThanOrEqual(60);
      expect(s.bpm).toBeLessThanOrEqual(72);
    }
  });
});

// PLAN R91, the owner: "Difficulty 2 is more complicated scales (like jazz scales)".
describe('harder scales, difficulty 2 (R91)', () => {
  const launch = cfg.instruments.instruments.filter((i) => i.status === 'launch');
  /** The baritone's harder scales as a singer reads them. */
  const HARDER: Record<string, { notes: string; fifths: number; mode: 'major' | 'minor'; bars: number }> = {
    'octave-d': { notes: 'D3 E3 F#3 G3 A3 B3 C#4 D4 C#4 B3 A3 G3 F#3 E3 D3', fifths: 2, mode: 'major', bars: 4 },
    'octave-a': { notes: 'A2 B2 C#3 D3 E3 F#3 G#3 A3 G#3 F#3 E3 D3 C#3 B2 A2', fifths: 3, mode: 'major', bars: 4 },
    'pentatonic-c': { notes: 'C3 D3 E3 G3 A3 C4 A3 G3 E3 D3 C3', fifths: 0, mode: 'major', bars: 3 },
    'octave-d-minor': { notes: 'D3 E3 F3 G3 A3 Bb3 C4 D4 C4 Bb3 A3 G3 F3 E3 D3', fifths: -1, mode: 'minor', bars: 4 },
    'pentatonic-a-minor': { notes: 'A2 C3 D3 E3 G3 A3 G3 E3 D3 C3 A2', fifths: 0, mode: 'minor', bars: 3 },
    // Mixolydian: C major's signature, the seventh lowered to B-flat both ways.
    'mixolydian-c': { notes: 'C3 D3 E3 F3 G3 A3 Bb3 C4 Bb3 A3 G3 F3 E3 D3 C3', fifths: 0, mode: 'major', bars: 4 },
    // Dorian: D minor's signature (one flat), the sixth raised to B natural both ways.
    'dorian-d': { notes: 'D3 E3 F3 G3 A3 B3 C4 D4 C4 B3 A3 G3 F3 E3 D3', fifths: -1, mode: 'minor', bars: 4 },
    // Blues: the blue note is D-sharp on the way up and E-flat on the way down.
    'blues-a': { notes: 'A2 C3 D3 D#3 E3 G3 A3 G3 E3 Eb3 D3 C3 A2', fifths: 0, mode: 'minor', bars: 4 },
  };

  it('every launch instrument and voice has a set: two more major keys, both pentatonics, natural minor, mixolydian, dorian and blues', () => {
    for (const inst of launch) {
      const set = scaleSetFor(scales, inst.id, 2)!;
      expect(set, inst.id).not.toBeNull();
      const kinds = set.scales.map((d) => `${d.pattern}/${d.mode}`);
      expect(kinds, inst.id).toEqual(['octave/major', 'octave/major', 'pentatonic-major/major', 'octave/minor', 'pentatonic-minor/minor', 'mixolydian/major', 'dorian/minor', 'blues/minor']);
      // The two major scales are in keys the simple scales do not use.
      const simple = new Set(scaleSetFor(scales, inst.id, 1)!.scales.filter((d) => d.pattern === 'octave' && d.mode === 'major').map((d) => d.tonic));
      for (const d of set.scales.slice(0, 2)) expect(simple.has(d.tonic), `${inst.id} ${d.id}`).toBe(false);
      expect(new Set(set.scales.slice(0, 2).map((d) => d.tonic)).size, inst.id).toBe(2);
    }
  });

  it('every note of every harder scale is inside the set span (tier C) and the instrument’s full range, one octave each', () => {
    for (const inst of launch) {
      const set = scaleSetFor(scales, inst.id, 2)!;
      expect([midi(set.span[0]), midi(set.span[1])], inst.id).toEqual(inst.tiers.C);
      for (const def of set.scales) {
        const ref = scaleRefOf(scales, def);
        const [lo, hi] = scaleRange(ref);
        expect(hi - lo, `${inst.id} ${def.id}`).toBe(12);
        expect(lo, `${inst.id} ${def.id}`).toBeGreaterThanOrEqual(Math.max(inst.tiers.C[0], inst.fullWrittenRange[0]));
        expect(hi, `${inst.id} ${def.id}`).toBeLessThanOrEqual(Math.min(inst.tiers.C[1], inst.fullWrittenRange[1]));
        // Spelled with single sharps and flats only, in a real key signature.
        for (const p of scalePitches(ref)) expect(Math.abs(p.alter), `${inst.id} ${def.id}`).toBeLessThanOrEqual(1);
        expect(Math.abs(scaleKey(ref).fifths), `${inst.id} ${def.id}`).toBeLessThanOrEqual(3);
      }
    }
  });

  it('no scale id is used twice by one instrument, so a stored try names one scale', () => {
    for (const inst of launch) {
      const ids = scaleSetsFor(scales, inst.id).flatMap((s) => s.scales.map((d) => d.id));
      expect(new Set(ids).size, inst.id).toBe(ids.length);
      for (const id of ids) expect(scaleSetOf(scales, inst.id, id)?.scales.some((d) => d.id === id)).toBe(true);
    }
    expect(scaleSetOf(scales, 'voice-baritone', 'blues-a')).toBe(scaleSetFor(scales, 'voice-baritone', 2));
    expect(scaleSetOf(scales, 'voice-baritone', 'five-note-c')).toBe(scaleSetFor(scales, 'voice-baritone', 1));
  });

  it('default tempo 72: the middle of difficulty 2’s range, so a kept try counts towards moving up (R68 as amended by R90)', () => {
    const t = cfg.levelByNumber[2]!.tempo;
    for (const inst of launch) for (const def of scaleSetFor(scales, inst.id, 2)!.scales) expect(def.bpm, `${inst.id} ${def.id}`).toBeGreaterThanOrEqual((t.minBpm + t.maxBpm) / 2);
  });

  it.each(Object.entries(HARDER))('baritone %s: pitches, spelling, key signature, bars, served at difficulty 2', (id, want) => {
    const p = prepareScale(scales, cfg, 'voice-baritone', id);
    expect(written(p).join(' ')).toBe(want.notes);
    expect(p.writtenKey).toEqual({ fifths: want.fifths, mode: want.mode });
    expect(p.levelServed).toBe(2);
    expect(p.selection.settings.level).toBe(2);
    expect(p.selection.settings.bpm).toBe(72);
    expect(p.clef).toBe('bass');
    expect(p.measures).toHaveLength(want.bars);
    const bar = p.meter.countUnitTicks * p.meter.countsPerBar;
    for (const m of p.measures) expect(m.events.reduce((t, e) => t + e.dur, 0)).toBe(bar);
    // Quarter notes like the simple scales, the last note held.
    const expected = buildExpectedNotes(p, 72, cfg);
    expect(expected).toHaveLength(want.notes.split(' ').length);
    for (const e of expected.slice(0, -1)) expect(e.durBeats).toBe(1);
    expect(expected.at(-1)!.durBeats).toBeGreaterThanOrEqual(2);
    const plan = planTake(p, cfg);
    expect(plan.countInBeats).toBe(8); // two bars of 4/4
    expect(plan.tolerances).toHaveLength(plan.expected.length);
    expect(p.source).toMatchObject({ composer: '', corpus: 'generated' });
  });

  it('the stored reference writes the same notes again: alterations travel with the try', () => {
    const blues = prepareScale(scales, cfg, 'voice-baritone', 'blues-a');
    expect(blues.scale?.alters).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0]);
    const again = scaleExcerpt(JSON.parse(JSON.stringify(blues.scale)) as NonNullable<PreparedExcerpt['scale']>, cfg.instrumentById['voice-baritone']!, cfg, { level: 2, bpm: 72, tempo: scales.tempo });
    expect(written(again)).toEqual(written(blues));
    // A scale with no altered note stores none, as every try before R91 did.
    expect(prepareScale(scales, cfg, 'voice-baritone', 'octave-d').scale?.alters).toBeUndefined();
    expect(prepareScale(scales, cfg, 'voice-baritone', 'five-note-c').scale?.alters).toBeUndefined();
  });

  it('a transposing instrument reads the written scale and sounds it at concert pitch (clarinet dorian)', () => {
    const p = prepareScale(scales, cfg, 'clarinet-bb', 'dorian-d');
    expect(written(p).slice(0, 8).join(' ')).toBe('D4 E4 F4 G4 A4 B4 C5 D5');
    const concert = notesOf(p).filter((e) => e.kind === 'note' && !e.tieStop).map((e) => (e.kind === 'note' ? nameOf(e.concertPitch) : ''));
    expect(concert.slice(0, 8).join(' ')).toBe('C4 D4 Eb4 F4 G4 A4 Bb4 C5');
  });

  it('refuses a pattern whose alterations do not line up with its degrees, and a second set at one difficulty', () => {
    const c = clone();
    c.patterns.push({ id: 'bad', degrees: [1, 2, 3], alters: [0, 1] });
    expect(scaleProblems(c, cfg).join(' ')).toMatch(/pattern bad: alters needs one entry per degree/);
    const d = clone();
    d.sets.push({ ...d.sets.find((s) => s.instrumentId === 'flute' && s.level === 2)! });
    expect(scaleProblems(d, cfg).join(' ')).toMatch(/set flute \(difficulty 2\): listed twice/);
    const e = clone();
    e.sets.find((s) => s.instrumentId === 'flute' && s.level === 2)!.scales[0]!.id = 'octave-f';
    expect(scaleProblems(e, cfg).join(' ')).toMatch(/duplicate id/);
  });
});

describe('every baritone scale', () => {
  const set = scaleSetFor(scales, 'voice-baritone')!;
  const inst = cfg.instrumentById['voice-baritone']!;
  const span = set.span.map((n) => toMidi(parsePitchName(n))) as [number, number];

  it.each(Object.entries(BARITONE))('%s: pitches, spelling, key signature, range, rhythm', (id, want) => {
    const p = prepareScale(scales, cfg, 'voice-baritone', id);
    // Pitches and spelling, through the key's own letters (B-flat major has E-flat, never D-sharp).
    expect(written(p).join(' ')).toBe(want.notes);
    expect(p.writtenKey).toEqual({ fifths: want.fifths, mode: want.mode });
    expect(p.concertKey).toEqual(p.writtenKey);
    for (const e of notesOf(p)) if (e.kind === 'note') expect(e.concertPitch).toEqual(e.writtenPitch);
    // No note needs an accidental against its key signature.
    for (const e of notesOf(p)) {
      if (e.kind !== 'note') continue;
      const sharps = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
      const inKey = want.fifths > 0 ? (sharps.indexOf(e.writtenPitch.step) < want.fifths ? 1 : 0) : want.fifths < 0 ? ([...sharps].reverse().indexOf(e.writtenPitch.step) < -want.fifths ? -1 : 0) : 0;
      expect(e.writtenPitch.alter, `${id} ${nameOf(e.writtenPitch)}`).toBe(inKey);
    }
    // Range: inside the set's span (A2 to D4), the full range (G2 to G4), and reported as written.
    expect([p.rangeWritten.min, p.rangeWritten.max]).toEqual(want.range.map((n) => toMidi(parsePitchName(n))));
    expect(p.rangeWritten.min).toBeGreaterThanOrEqual(span[0]);
    expect(p.rangeWritten.max).toBeLessThanOrEqual(span[1]);
    expect(p.rangeWritten.min).toBeGreaterThanOrEqual(inst.fullWrittenRange[0]);
    expect(p.rangeWritten.max).toBeLessThanOrEqual(inst.fullWrittenRange[1]);
    // Bass clef, difficulty 1, 4/4, bars filled exactly.
    expect(p.clef).toBe('bass');
    expect(p.levelServed).toBe(1);
    expect(p.meter).toMatchObject({ beats: 4, beatType: 4, countsPerBar: 4 });
    expect(p.measures).toHaveLength(want.bars);
    const bar = p.meter.countUnitTicks * p.meter.countsPerBar;
    for (const m of p.measures) {
      expect(m.events.reduce((t, e) => t + e.dur, 0)).toBe(bar);
      expect(m.startTick).toBe(m.index * bar);
    }
    // Quarter notes, the last note held to the end of the last bar for at least two beats.
    const expected = buildExpectedNotes(p, p.selection.settings.bpm, cfg);
    expect(expected).toHaveLength(want.notes.split(' ').length);
    for (const e of expected.slice(0, -1)) expect(e.durBeats).toBe(1);
    const last = expected.at(-1)!;
    expect(last.durBeats).toBeGreaterThanOrEqual(2);
    expect(last.onsetBeat + last.durBeats).toBe(want.bars * 4);
    // The source is generated: no composer, nothing credited to anyone.
    expect(p.source).toMatchObject({ composer: '', corpus: 'generated', license: 'PD' });
    expect(p.scale).toMatchObject({ id, mode: want.mode });
    expect(p.excerptId).toBe(scaleExcerptId('voice-baritone', id));
    expect(isScaleExcerptId(p.excerptId)).toBe(true);
  });

  it('every scale goes through the take plan: count-in of two bars, as every try, tolerances for every note', () => {
    for (const id of Object.keys(BARITONE)) {
      const p = prepareScale(scales, cfg, 'voice-baritone', id);
      const plan = planTake(p, cfg);
      expect(plan.inst.id).toBe('voice-baritone');
      expect(plan.countInBeats).toBe(8);
      expect(plan.tolerances).toHaveLength(plan.expected.length);
      expect(plan.bpm).toBe(p.selection.settings.bpm);
    }
  });
});

describe('tempo', () => {
  const set = scaleSetFor(scales, 'voice-baritone')!;
  const def = set.scales[0]!;
  it('uses the scale default, or the tempo asked for inside the range', () => {
    expect(prepareScale(scales, cfg, 'voice-baritone', def.id).selection.settings.bpm).toBe(def.bpm);
    expect(prepareScale(scales, cfg, 'voice-baritone', def.id, 80).selection.settings.bpm).toBe(80);
    expect(scaleBpm(scales, def, 10)).toBe(scales.tempo.minBpm);
    expect(scaleBpm(scales, def, 400)).toBe(scales.tempo.maxBpm);
    expect(scaleBpm(scales, def, 63.6)).toBe(64);
  });
});

describe('the generator beyond the shipped scales', () => {
  it('ties a last note across the barline when its bar has less than the minimum left', () => {
    const c = clone();
    c.patterns.push({ id: 'four', degrees: [1, 2, 3, 1] });
    const ref = scaleRefOf(c, { id: 'x', pattern: 'four', tonic: 'C3', mode: 'major', bpm: 60 });
    const p = scaleExcerpt(ref, cfg.instrumentById['voice-baritone']!, cfg, { level: 1, bpm: 60, tempo: c.tempo });
    expect(p.measures).toHaveLength(2);
    const last = p.measures.flatMap((m) => m.events).slice(-2);
    expect(last.map((e) => [e.dur, e.kind === 'note' && e.tieStart === true, e.kind === 'note' && e.tieStop === true])).toEqual([
      [480, true, false],
      [1920, false, true],
    ]);
    const expected = buildExpectedNotes(p, 60, cfg);
    expect(expected).toHaveLength(4);
    expect(expected.at(-1)).toMatchObject({ durBeats: 5, eventIds: [last[0]!.id, last[1]!.id] });
  });

  it('writes a transposing voice at its written pitch and sounds it an octave down (tenor)', () => {
    // The shipped tenor set (R89) starts with this scale.
    expect(scaleSetFor(scales, 'voice-tenor')?.scales[0]?.id).toBe('five-note-f');
    const p = prepareScale(scales, cfg, 'voice-tenor', 'five-note-f');
    expect(written(p).join(' ')).toBe('F4 G4 A4 Bb4 C5 Bb4 A4 G4 F4');
    expect(p.clef).toBe('treble-8vb');
    const first = notesOf(p)[0]!;
    expect(first.kind === 'note' && toMidi(first.writtenPitch) - toMidi(first.concertPitch)).toBe(12);
  });

  it('spells a B-flat clarinet scale in its written key, concert a tone lower', () => {
    // The shipped clarinet set (R89) has G major from G3.
    const p = prepareScale(scales, cfg, 'clarinet-bb', 'octave-g');
    expect(p.writtenKey).toEqual({ fifths: 1, mode: 'major' });
    expect(p.concertKey).toEqual({ fifths: -1, mode: 'major' });
    expect(written(p)).toContain('F#4');
  });

  it('refuses scales that leave the span, unknown patterns and instruments, and bad names', () => {
    const c = clone();
    c.sets[0]!.scales.push({ id: 'octave-g', pattern: 'octave', tonic: 'G3', mode: 'major', bpm: 66 });
    c.sets[0]!.scales.push({ id: 'nope', pattern: 'nope', tonic: 'C3', mode: 'major', bpm: 66 });
    c.sets[0]!.scales.push({ id: 'bad', pattern: 'five-note', tonic: 'H3', mode: 'major', bpm: 66 });
    c.sets[0]!.scales.push({ id: 'five-note-c', pattern: 'five-note', tonic: 'C3', mode: 'major', bpm: 30 });
    c.sets.push({ _source: 'test', instrumentId: 'kazoo', span: ['C3', 'C4'], scales: [] });
    const problems = scaleProblems(c, cfg).join('\n');
    expect(problems).toMatch(/octave-g: notes 55-67 leave the span/);
    expect(problems).toMatch(/nope: unknown pattern/);
    expect(problems).toMatch(/bad: .*not a pitch name/);
    expect(problems).toMatch(/five-note-c: duplicate id/);
    expect(problems).toMatch(/five-note-c: bpm 30/);
    expect(problems).toMatch(/kazoo: unknown instrument/);
    expect(() => loadScales(c, cfg)).toThrow(ScalesConfigError);
  });

  it('refuses a span outside the full range and a document that fails the schema', () => {
    const c = clone();
    c.sets[0]!.span = ['E2', 'D4'];
    expect(scaleProblems(c, cfg).join('\n')).toMatch(/span E2-D4 is outside the full range/);
    expect(() => loadScales({ ...clone(), extra: 1 }, cfg)).toThrow(/unknown property/);
  });

  it('next scale goes down the list and wraps round', () => {
    const set = scaleSetFor(scales, 'voice-baritone')!;
    const ids = set.scales.map((s) => s.id);
    expect(nextScaleId(set, ids[0]!)).toBe(ids[1]);
    expect(nextScaleId(set, ids.at(-1)!)).toBe(ids[0]);
  });

  it('parses pitch names with flats and sharps', () => {
    expect(parsePitchName('Bb2')).toEqual({ step: 'B', alter: -1, octave: 2 });
    expect(parsePitchName('F#3')).toEqual({ step: 'F', alter: 1, octave: 3 });
    expect(() => parsePitchName('b2')).toThrow(RangeError);
  });
});
