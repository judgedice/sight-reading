// "Play the changes" (roadmap item 4) on the fake backend: a drill made from chart chords runs through the scale try
// (count-in, follower, grading, the record, Listen from history), practice only, and leaves the profile as it was.
import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import attemptSchema from '../../schemas/attempt-record.schema.json';
import scalesJson from '../../config/scales.json';
import type { PlatformServices, WorkerLike, WorkerMessage, WorkerReply } from '../core/platform.ts';
import type { AttemptRecord, Configs, CorpusManifest, PlayerProfile, PracticeSettings, SessionEvent } from '../core/types.ts';
import { configs } from '../../fixtures/follow/gen/io.ts';
import { perform } from '../../fixtures/follow/gen/perform.ts';
import { buildExpectedNotes, changesScaleRef, loadManifest, loadScales, scaleExcerptId } from '../corpus/index.ts';
import { buildChangesDrill } from '../guitar/changes.ts';
import { isParseError, parseChordSymbol } from '../guitar/symbol.ts';
import type { ChordSymbol } from '../guitar/types.ts';
import { toMidi } from '../theory/index.ts';
import { createRng } from '../core/rng.ts';
import { createEmitter } from '../core/events.ts';
import { DspWorkerCore } from '../platform/shared/audio/dsp-worker-core.ts';
import { FakeAudioBackend } from '../testkit/fake-backend.ts';
import { renderPerformance, type SynthNoteSpec } from '../testkit/synth/index.ts';
import { MemoryKv, makeCalibration, memoryRepos } from '../store/test-data.ts';
import { summarizeAttempt } from '../store/summary.ts';
import { PracticeSession, type PracticeSessionOptions } from './index.ts';

const cfg = configs();
const scales = loadScales(scalesJson, cfg);
const RATE = 48000;
const ROUTE = 'fake-route';
const DAY = '2026-11-20';
const FIXTURE_DIR = new URL('../../fixtures/corpus/', import.meta.url);
const assets: PlatformServices['assets'] = {
  getJson: <T,>(rel: string) => Promise.resolve(JSON.parse(readFileSync(new URL(rel.slice(rel.lastIndexOf('/') + 1), FIXTURE_DIR), 'utf8')) as T),
};
let manifestP: Promise<CorpusManifest> | null = null;
const manifest = (): Promise<CorpusManifest> => (manifestP ??= loadManifest(assets));
const validAttempt = addFormats(new Ajv({ strict: false, allErrors: true })).compile(attemptSchema);
const flush = (): Promise<void> => new Promise((r) => setImmediate(r));

class TestBackend extends FakeAudioBackend {
  captureClock = 0;
  override async startCapture(sink: Parameters<FakeAudioBackend['startCapture']>[0]): Promise<void> {
    this.captureClock = this.now() as number;
    return super.startCapture(sink);
  }
}

/** The DSP worker's logic in-process (relay mode); replies arrive asynchronously like a real worker's. */
class NodeWorker implements WorkerLike {
  onmessage: ((ev: { data: WorkerReply }) => void) | null = null;
  terminated = false;
  readonly core = new DspWorkerCore({
    post: (reply) => queueMicrotask(() => !this.terminated && this.onmessage?.({ data: reply })),
    nowMs: () => performance.now(),
    setTimer: (ms, fn) => {
      const h = setTimeout(fn, ms);
      return () => clearTimeout(h);
    },
    endWaitMs: 50,
  });
  postMessage(m: WorkerMessage): void {
    if (!this.terminated) this.core.onMessage(m);
  }
  terminate(): void {
    this.terminated = true;
  }
}

async function harness(options: PracticeSessionOptions = {}, configsOverride: Configs = cfg, seed?: PlayerProfile) {
  const be = new TestBackend({ sampleRate: RATE, route: { routeKey: ROUTE, outputMode: 'wired', reportedLatencySec: 0.02 } });
  const kv = new MemoryKv();
  const repos = memoryRepos(kv);
  await repos.calibrations.put({ ...makeCalibration(ROUTE), method: 'play-along', outputMode: 'wired', roundTripMs: 40, spreadMs: 4, clicksDetected: 8, templates: {} });
  if (seed) await repos.profile.put(seed);
  let ids = 0;
  let wall = Date.parse(`${DAY}T09:00:00.000Z`);
  const platform: PlatformServices = {
    audio: be,
    repos,
    kv,
    keepAwake: async () => undefined,
    clockWall: () => new Date((wall += 1000)).toISOString(),
    localDay: () => DAY,
    idGen: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    assets,
    lifecycle: { onVisibility: (cb) => createEmitter<boolean>().on(cb) },
  };
  const session = new PracticeSession(
    { platform, configs: configsOverride, manifest: await manifest(), workerFactory: () => new NodeWorker() },
    { pollMs: 'manual', rng: createRng(7), finishTimeoutMs: 2000, scales, ...options },
  );
  const events: SessionEvent[] = [];
  session.events.on((e) => events.push(e));
  return { be, session, repos, events };
}
type H = Awaited<ReturnType<typeof harness>>;

const settings = (p: Partial<PracticeSettings> = {}): PracticeSettings => ({
  instrumentId: 'voice-baritone',
  level: 4,
  writtenKey: 'random',
  meter: 'random',
  bpm: 'random',
  bars: 'random',
  mode: 'ranked',
  listening: true,
  metronome: 'audible',
  clickTimbre: 'tick',
  outputMode: 'wired',
  a4Hz: 440,
  ...p,
});

async function drive(h: H, sec: number, until: () => boolean): Promise<void> {
  const end = (h.be.now() as number) + sec;
  while ((h.be.now() as number) < end - 1e-9 && !until()) {
    h.be.advance(0.02);
    h.session.poll();
    await flush();
  }
  for (let i = 0; i < 50 && !until(); i++) await flush();
}

/** Sings the scale on screen with the testkit's sung "ah", at t0 + RTL. */
function sing(h: H, rtlSec: number): void {
  const prepared = h.session.prepared!;
  const bpm = prepared.selection.settings.bpm;
  const expected = buildExpectedNotes(prepared, bpm, cfg);
  const offset = (h.be.log.scheduledTakes.at(-1)!.t0 as number) - h.be.captureClock + rtlSec;
  const notes: SynthNoteSpec[] = perform(expected, prepared.meter.countsPerBar, bpm, {}).map((p, k) => {
    const midi = Math.round(p.midi);
    return { midi, cents: Math.round((p.midi - midi) * 100 * 1000) / 1000, onsetSec: offset + p.onset, durSec: Math.max(0.02, p.dur), slur: p.legato, ref: k };
  });
  const last = notes.at(-1)!;
  h.be.setSource(renderPerformance({ timbre: 'voice', notes, sampleRate: RATE, durationSec: last.onsetSec + last.durSec + 2, seed: 5 }).samples);
}

const lastRecord = (h: H): AttemptRecord => {
  const r = [...h.events].reverse().find((e) => e.type === 'record');
  if (!r || r.type !== 'record') throw new Error('no record');
  return r.record;
};

const chord = (text: string): ChordSymbol => {
  const c = parseChordSymbol(text);
  if (isParseError(c) || c.kind !== 'chord') throw new Error(text);
  return c;
};
const drillRef = (instrumentId: string, drill: 'roots' | 'chord-tones' | 'guide-tones') => {
  const inst = cfg.instrumentById[instrumentId]!;
  const changes = buildChangesDrill({
    chords: [['Dm7', 4], ['G7', 4], ['Cmaj7', 4]].map(([c, beats]) => ({ chord: chord(c as string), beats: beats as number })),
    drill,
    written: inst.writtenMinusSounding,
    range: inst.tiers['C'],
    chartId: 'chart-1',
    chartTitle: 'Autumn',
    fromBar: 1,
    toBar: 3,
  });
  return changesScaleRef(changes);
};

describe('a "Play the changes" drill on the fake backend', () => {
  it('goes to the read-through, is sung to a graded, persisted, unranked result that names its chart, and leaves the profile alone', async () => {
    const h = await harness();
    const ref = drillRef('voice-baritone', 'chord-tones');
    const pending = h.session.prepareChanges(ref, settings({ listening: true }), 60);
    expect(h.session.state).toBe('scanning');
    const prepared = await pending;
    expect(prepared.excerptId).toBe(scaleExcerptId('voice-baritone', ref.id));
    expect(prepared.scale?.changes?.chartId).toBe('chart-1');
    expect(prepared.measures).toHaveLength(3);
    expect(h.session.scale).toEqual({ scaleId: ref.id, bpm: 60 });
    expect(h.session.pending).toMatchObject({ mode: 'practice', revealed: true });
    const before = await h.repos.profile.get();
    await h.session.ensureAudio();
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    // Two bars of count-in at 60 beats a minute.
    expect(h.session.takeClock?.countInBeats).toBe(8);
    sing(h, 0.04);
    await drive(h, 80, () => h.session.state === 'results');
    const rec = lastRecord(h);
    expect(validAttempt(rec), JSON.stringify(validAttempt.errors?.slice(0, 3))).toBe(true);
    expect(rec).toMatchObject({ kind: 'scale', excerptBurned: false, countsAsSkip: false, bpm: 60 });
    expect(rec.scale?.changes).toMatchObject({ drill: 'chord-tones', chartId: 'chart-1', fromBar: 1, toBar: 3 });
    expect(rec.judgments).toHaveLength(12);
    expect(rec.score!.ranked).toBe(false);
    expect(rec.score!.xp.total).toBe(0);
    expect(rec.score!.score).toBeGreaterThanOrEqual(70);
    const after = await h.repos.profile.get();
    expect(after?.xp ?? 0).toBe(before?.xp ?? 0);
    expect(Object.keys(after?.seenGroups ?? {})).toEqual([]);
    // History writes the same notes again from the record, and the summary carries the drill.
    const again = await h.session.preparedForRecord(rec);
    expect(again?.scale?.changes?.notes).toEqual(rec.scale!.changes!.notes);
    expect(again?.measures.flatMap((m) => m.events).length).toBe(12);
    expect(summarizeAttempt(rec)).toMatchObject({ kind: 'scale' });
    expect(summarizeAttempt(rec).scale?.changes?.chartTitle).toBe('Autumn');
    // The next try of a drill is the same drill again; there is no next scale in a set.
    await h.session.nextScale();
    expect(h.session.scale).toEqual({ scaleId: ref.id, bpm: 60 });
  }, 90_000);

  it('runs a drill at the tempo chosen, anywhere from 40 to 176, in the plan, the record and the next try', async () => {
    const h = await harness();
    const ref = drillRef('voice-baritone', 'chord-tones');
    const prepared = await h.session.prepareChanges(ref, settings({ listening: true }), 120);
    expect(prepared.selection.settings.bpm).toBe(120);
    expect(h.session.scale).toEqual({ scaleId: ref.id, bpm: 120 });
    await h.session.ensureAudio();
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    // Two bars of count-in, counted in beats, at the chosen tempo.
    expect(h.session.takeClock).toMatchObject({ bpm: 120, countInBeats: 8 });
    sing(h, 0.04);
    await drive(h, 80, () => h.session.state === 'results');
    expect(lastRecord(h)).toMatchObject({ kind: 'scale', bpm: 120 });
    // The same drill again, and a History replay, keep the tempo.
    await h.session.nextScale();
    expect(h.session.scale).toEqual({ scaleId: ref.id, bpm: 120 });
    const again = await h.session.preparedForRecord(lastRecord(h));
    expect(again?.selection.settings.bpm).toBe(120);
  }, 90_000);

  it('does not bring a drill tempo into the scales range, only into the Metronome range', async () => {
    const h = await harness();
    const ref = drillRef('voice-baritone', 'roots');
    expect((await h.session.prepareChanges(ref, settings(), 176)).selection.settings.bpm).toBe(176);
    expect((await h.session.prepareChanges(ref, settings(), 40)).selection.settings.bpm).toBe(40);
    expect((await h.session.prepareChanges(ref, settings(), 300)).selection.settings.bpm).toBe(176);
    expect((await h.session.prepareChanges(ref, settings(), 5)).selection.settings.bpm).toBe(40);
  });

  it('writes an alto saxophone drill in written pitch with the concert pitch the chart has, for the follower to hear', async () => {
    const h = await harness();
    const ref = drillRef('sax-alto', 'guide-tones');
    const prepared = await h.session.prepareChanges(ref, settings({ instrumentId: 'sax-alto', listening: false }), 60);
    const notes = prepared.measures.flatMap((m) => m.events).filter((e) => e.kind === 'note');
    expect(notes).toHaveLength(6);
    for (const e of notes) {
      if (e.kind !== 'note') continue;
      expect(toMidi(e.writtenPitch) - toMidi(e.concertPitch)).toBe(9);
    }
    expect(prepared.rangeWritten.min).toBeGreaterThanOrEqual(58);
    expect(prepared.rangeWritten.max).toBeLessThanOrEqual(84);
    expect(prepared.writtenKey).toEqual({ fifths: 3, mode: 'major' });
    expect(prepared.concertKey).toEqual({ fifths: 0, mode: 'major' });
  });
});

describe('chord backing behind a "Play the changes" try', () => {
  const BACKING = [
    { midis: [38, 53, 57, 60], beat: 0, beats: 4 },
    { midis: [43, 53, 59], beat: 4, beats: 4 },
    { midis: [36, 52, 55, 59], beat: 8, beats: 4 },
  ];
  const withBacking = (ref: ReturnType<typeof drillRef>) => ({ ...ref, changes: { ...ref.changes!, backing: BACKING } });
  const startTake = async (h: H, ref: ReturnType<typeof drillRef>): Promise<number> => {
    // No sung starting pitch here: the only notes the backend is asked to play are the backing's.
    await h.session.prepareChanges(ref, settings({ listening: true, autoReference: false }), 60);
    await h.session.ensureAudio();
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    for (let i = 0; i < 5; i++) await flush();
    return h.be.log.scheduledTakes.at(-1)!.t0 as number;
  };

  it('plays the drill\'s chords on the piano from the first beat of the music, on the click\'s own clock, quietly, and not in the count-in', async () => {
    const h = await harness();
    const t0 = await startTake(h, withBacking(drillRef('voice-baritone', 'roots')));
    expect(h.be.log.notePlays).toHaveLength(1);
    const play = h.be.log.notePlays[0]!;
    expect(h.be.log.noteSounds).toEqual(['piano']);
    // One origin for chords and clicks: the take's t0. Each chord starts on its beat (60 beats a minute: 1 s a beat).
    expect(play.opts.at).toBe(t0);
    const clicks = h.be.log.scheduledTakes[0]!.clicks.filter((k) => !k.countIn).map((k) => (k.t as number) - t0);
    for (const chord of BACKING) {
      const notes = play.notes.filter((n) => n.startSec === chord.beat);
      expect(notes.map((n) => Math.round(69 + 12 * Math.log2(n.hz / 440)))).toEqual(chord.midis);
      expect(clicks.some((c) => Math.abs(c - chord.beat) < 1e-6)).toBe(true);
      expect(notes.every((n) => n.durSec > 3.5 && n.durSec < 4)).toBe(true);
    }
    // Nothing sounds before the music (two bars of count-in come first), and it sits under the player: well below "Hear".
    expect(Math.min(...play.notes.map((n) => n.startSec))).toBe(0);
    expect(h.be.log.scheduledTakes[0]!.clicks.filter((k) => k.countIn)).toHaveLength(8);
    expect(play.opts.peak).toBeLessThanOrEqual(0.25);
    // The stored try says the backing sounded.
    await h.session.stop();
    expect(h.be.log.stopSounds).toBeGreaterThanOrEqual(1);
    expect(lastRecord(h).scale?.changes?.backing).toEqual(BACKING);
    expect(validAttempt(lastRecord(h)), JSON.stringify(validAttempt.errors?.slice(0, 3))).toBe(true);
  });

  it('a drill without backing plays nothing but the click', async () => {
    const h = await harness();
    await startTake(h, drillRef('voice-baritone', 'roots'));
    expect(h.be.log.notePlays).toHaveLength(0);
    const stops = h.be.log.stopSounds;
    await h.session.stop();
    expect(h.be.log.stopSounds).toBe(stops);
  });

  it('with headphones the backing does not change the marks: the same singing scores the same with and without it', async () => {
    const run = async (backing: boolean): Promise<AttemptRecord> => {
      const h = await harness();
      const ref = drillRef('voice-baritone', 'chord-tones');
      await startTake(h, backing ? withBacking(ref) : ref);
      sing(h, 0.04);
      await drive(h, 80, () => h.session.state === 'results');
      return lastRecord(h);
    };
    const [plain, backed] = [await run(false), await run(true)];
    expect(backed.score!.score).toBe(plain.score!.score);
    expect(backed.judgments.map((j) => j.status)).toEqual(plain.judgments.map((j) => j.status));
  });
});

