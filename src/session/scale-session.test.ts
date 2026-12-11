// A scale try (PLAN ruling 68) on the fake backend: the same try pipeline as an excerpt (starting pitch, count-in, the
// DSP worker, live follower, final alignment, grading, the record, diagnostics, Listen from history), always practice,
// and nothing changes in the profile: no XP, rank, streak, level window or difficulty.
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
import { buildExpectedNotes, loadManifest, loadScales, scaleExcerptId } from '../corpus/index.ts';
import { createRng } from '../core/rng.ts';
import { createEmitter } from '../core/events.ts';
import { createProfile, setInstrumentLevel } from '../grade/index.ts';
import { ladderConfigs } from '../rules/index.ts';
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

async function harness(options: PracticeSessionOptions = {}, configsOverride: Configs = cfg, seed?: PlayerProfile, outputMode: 'wired' | 'speakers' = 'wired') {
  const be = new TestBackend({ sampleRate: RATE, route: { routeKey: ROUTE, outputMode, reportedLatencySec: 0.02 } });
  const kv = new MemoryKv();
  const repos = memoryRepos(kv);
  await repos.calibrations.put({ ...makeCalibration(ROUTE), method: 'play-along', outputMode, roundTripMs: 40, spreadMs: 4, clicksDetected: 8, templates: {} });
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

describe('a kept scale try at difficulty 1 (R90, amending R68)', () => {
  it('is ranked like any try: XP, a level-window entry, no seen group, and the record says ranked', async () => {
    const h = await harness();
    await h.session.prepareScale('five-note-c', settings({ level: 1 }), 68, { keep: true });
    await h.session.ensureAudio();
    expect(h.session.pending).toMatchObject({ mode: 'ranked', revealed: true });
    expect(h.session.scale).toEqual({ scaleId: 'five-note-c', bpm: 68, kept: true });
    const before = await h.repos.profile.get();
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    sing(h, 0.04);
    await drive(h, 60, () => h.session.state === 'results');
    const rec = lastRecord(h);
    expect(validAttempt(rec), JSON.stringify(validAttempt.errors?.slice(0, 3))).toBe(true);
    expect(rec).toMatchObject({ kind: 'scale', levelServed: 1, placement: false, excerptBurned: false, countsAsSkip: false });
    expect(rec.settingsResolved.mode).toBe('ranked');
    expect(rec.score!.ranked).toBe(true);
    expect(rec.score!.xp.total).toBeGreaterThan(0);
    // The profile moved as for any ranked try: XP, the ranked count and one entry in the level window.
    const after = (await h.repos.profile.get())!;
    expect(after.xp).toBe(rec.score!.xp.total);
    expect(after.rankedIndex).toBe((before?.rankedIndex ?? 0) + 1);
    expect(after.instruments['voice-baritone']?.window).toHaveLength(1);
    expect(after.instruments['voice-baritone']?.window[0]).toMatchObject({ attemptId: rec.id, atMidTempo: true });
    expect(after.instruments['voice-baritone']?.level).toBe(1);
    // A scale is never "seen" (R68).
    expect(Object.keys(after.seenGroups)).toEqual([]);
    const progress = [...h.events].reverse().find((e) => e.type === 'progress');
    expect(progress?.type === 'progress' ? progress.events.map((e) => e.type) : []).toContain('xp');
    // "Next scale" keeps the score; "Same scale again" is practice by choice, as for an excerpt.
    await h.session.nextScale();
    expect(h.session.pending?.mode).toBe('ranked');
    expect(h.session.scale).toMatchObject({ scaleId: 'five-note-d', kept: true });
  }, 90_000);

  it('a kept scale the grader refuses after the take (the count-in recheck cannot be measured) stores no XP and leaves the profile alone, as its results say (round 4)', async () => {
    // Speakers with a measured calibration: the take starts as a kept score, and no click reaches the microphone.
    const h = await harness({}, cfg, undefined, 'speakers');
    await h.session.prepareScale('five-note-c', settings({ level: 1, outputMode: 'speakers' }), 68, { keep: true });
    for (let i = 0; i < 10; i++) await flush();
    expect(h.session.pending?.mode).toBe('ranked');
    await h.session.ensureAudio();
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    sing(h, 0.04);
    await drive(h, 60, () => h.session.state === 'results');
    const rec = lastRecord(h);
    expect(rec.settingsResolved.mode).toBe('ranked');
    expect(rec.score!.ranked).toBe(false);
    expect(rec.score!.rankedReasons.length).toBeGreaterThan(0);
    expect(rec.score!.rankedReasons).not.toContain('practice-mode');
    // The record stores what the screen says: a scale that is not kept earns nothing.
    expect(rec.score!.xp).toEqual({ total: 0, base: 0, factors: [] });
    const after = (await h.repos.profile.get())!;
    expect(after.xp ?? 0).toBe(0);
    expect(after.instruments['voice-baritone']?.window ?? []).toEqual([]);
  }, 90_000);

  it('becomes practice with its reason when the shared check refuses (no timing measured for the output)', async () => {
    const h = await harness();
    await h.session.prepareScale('five-note-c', settings({ level: 1, outputMode: 'speakers' }), 68, { keep: true });
    for (let i = 0; i < 10 && h.session.pending?.mode !== 'practice'; i++) await flush();
    expect(h.session.pending?.mode).toBe('practice');
    await h.session.ensureAudio();
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    sing(h, 0.04);
    await drive(h, 60, () => h.session.state === 'results');
    const rec = lastRecord(h);
    expect(rec.score!.ranked).toBe(false);
    expect(rec.score!.xp.total).toBe(0);
    expect(rec.score!.rankedReasons).toContain('calibration');
    const after = (await h.repos.profile.get())!;
    expect(after.xp ?? 0).toBe(0);
    expect(after.instruments['voice-baritone']?.window ?? []).toEqual([]);
  }, 90_000);
});

// PLAN R91, the owner: "Difficulty 2 is more complicated scales (like jazz scales)". On the configs the app runs on.
describe('a kept harder scale at difficulty 2, on the player\'s ladder (R91)', () => {
  const ladder = ladderConfigs(cfg);
  const ladderScales = loadScales(scalesJson, ladder);
  const at2 = (): PlayerProfile => setInstrumentLevel(createProfile('11111111-1111-4111-8111-111111111111', 'Player', `${DAY}T08:00:00.000Z`, 'voice-baritone', ladder), 'voice-baritone', 2, ladder);

  it('the blues scale is sung, graded with difficulty 2\'s rules, ranked, and enters the level window at 2', async () => {
    const h = await harness({ scales: ladderScales }, ladder, at2());
    await h.session.prepareScale('blues-a', settings({ level: 2 }), undefined, { keep: true });
    await h.session.ensureAudio();
    expect(h.session.pending).toMatchObject({ mode: 'ranked', revealed: true });
    // Its own tempo, 72: the middle of difficulty 2's range.
    expect(h.session.scale).toEqual({ scaleId: 'blues-a', bpm: 72, kept: true });
    expect(h.session.prepared).toMatchObject({ levelServed: 2, excerptId: scaleExcerptId('voice-baritone', 'blues-a') });
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    sing(h, 0.04);
    await drive(h, 60, () => h.session.state === 'results');
    const rec = lastRecord(h);
    expect(validAttempt(rec), JSON.stringify(validAttempt.errors?.slice(0, 3))).toBe(true);
    expect(rec).toMatchObject({ kind: 'scale', levelServed: 2, bpm: 72, excerptBurned: false });
    // The stored reference carries the blue note both ways, so History writes the same scale again.
    expect(rec.scale).toMatchObject({ id: 'blues-a', pattern: 'blues', mode: 'minor', alters: [0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0] });
    expect(rec.judgments).toHaveLength(13);
    expect(rec.score!.ranked).toBe(true);
    expect(rec.score!.score).toBeGreaterThanOrEqual(70);
    // XP base is level 2's own (6 x 2 + 4), the same base a difficulty 3 piece has: nothing about scoring moved.
    expect(rec.score!.xp.base).toBe(16);
    const after = (await h.repos.profile.get())!;
    expect(after.instruments['voice-baritone']).toMatchObject({ level: 2, attemptsRanked: 1 });
    expect(after.instruments['voice-baritone']!.window).toEqual([{ attemptId: rec.id, score: rec.score!.score, atMidTempo: true }]);
    expect(after.instruments['voice-baritone']!.bestByLevel).toEqual({ 2: rec.score!.score });
    expect(Object.keys(after.seenGroups)).toEqual([]);
    // History writes it again from the record.
    const again = await h.session.preparedForRecord(rec);
    expect(again?.scale?.alters).toEqual(rec.scale!.alters);
    expect(summarizeAttempt(rec)).toMatchObject({ kind: 'scale', levelServed: 2 });
    // "Next scale" stays inside the harder set and wraps to its first scale.
    await h.session.nextScale();
    expect(h.session.scale).toMatchObject({ scaleId: 'octave-d', kept: true });
    expect(h.session.prepared?.levelServed).toBe(2);
  }, 90_000);

  it('a Warm up harder scale (not kept) stays practice at any player difficulty', async () => {
    const h = await harness({ scales: ladderScales }, ladder, at2());
    await h.session.prepareScale('dorian-d', settings({ level: 5, listening: false }));
    expect(h.session.pending).toMatchObject({ mode: 'practice' });
    expect(h.session.prepared?.levelServed).toBe(2);
    expect(h.session.scale).toEqual({ scaleId: 'dorian-d', bpm: 72 });
  });
});

describe('a scale try on the fake backend (PLAN ruling 68)', () => {
  it('goes straight to the read-through, sings to a graded, persisted, unranked result labelled as the scale', async () => {
    const h = await harness();
    const pending = h.session.prepareScale('five-note-c', settings(), 72);
    // Synchronous up to the read-through, so the chooser's click can open audio in the same gesture.
    expect(h.session.state).toBe('scanning');
    const prepared = await pending;
    // The new player's profile, as the read-through left it.
    const before = await h.repos.profile.get();
    expect(before).toBeDefined();
    // Straight to the read-through: no cover, practice whatever the setting asked.
    expect(h.session.state).toBe('scanning');
    expect(h.session.pending).toMatchObject({ mode: 'practice', revealed: true });
    expect(h.session.scale).toEqual({ scaleId: 'five-note-c', bpm: 72 });
    expect(prepared.excerptId).toBe(scaleExcerptId('voice-baritone', 'five-note-c'));
    expect(h.session.plan!.bpm).toBe(72);
    expect(h.session.plan!.countInBeats).toBe(8); // two bars of 4/4, as every try

    await h.session.ensureAudio();
    await h.session.startTake();
    for (let i = 0; i < 20 && h.be.log.scheduledTakes.length === 0; i++) await flush();
    // The starting pitch played first (voice: the key chord, then the first note), in the baritone's own sound.
    expect(h.be.log.noteSounds).toEqual(['voice-baritone']);
    sing(h, 0.04);
    await drive(h, 60, () => h.session.state === 'results');
    expect(h.session.state).toBe('results');

    const rec = lastRecord(h);
    expect(validAttempt(rec), JSON.stringify(validAttempt.errors?.slice(0, 3))).toBe(true);
    // Graded with the same pipeline: every note heard, a score and a grade.
    expect(rec.score).not.toBeNull();
    expect(rec.score!.status).toBe('ok');
    expect(rec.score!.score).toBeGreaterThanOrEqual(80);
    expect(rec.judgments.filter((j) => j.status === 'matched')).toHaveLength(9);
    // Labelled as the scale and always practice: never ranked, no XP.
    expect(rec).toMatchObject({ kind: 'scale', scale: { id: 'five-note-c', pattern: 'five-note', mode: 'major' }, excerptId: 'scale:voice-baritone:five-note-c', levelServed: 1, bpm: 72, placement: false, excerptBurned: false });
    expect(rec.settingsResolved.mode).toBe('practice');
    expect(rec.score!.ranked).toBe(false);
    expect(rec.score!.rankedReasons).toContain('practice-mode');
    expect(rec.score!.xp).toEqual({ total: 0, base: 0, factors: [] });
    expect(rec.credit).toMatchObject({ composer: '', corpus: 'generated' });
    // Persisted, and the history row says it is a scale.
    expect(await h.repos.attempts.byId(rec.id)).toEqual(rec);
    expect(summarizeAttempt(rec)).toMatchObject({ kind: 'scale', ranked: false, xp: 0 });
    // The profile did not move: no XP, rank, streak, window, seen group or difficulty change.
    const after = await h.repos.profile.get();
    expect(after).toEqual(before);
    expect(after?.xp ?? 0).toBe(0);
    expect(after?.instruments['voice-baritone']?.window ?? []).toEqual([]);
    expect(Object.keys(after?.seenGroups ?? {})).toEqual([]);
    const progress = [...h.events].reverse().find((e) => e.type === 'progress');
    expect(progress?.type === 'progress' ? progress.events : null).toEqual([]);
    // Diagnostics are kept as for any try.
    const diag = await h.session.exportAttempt(rec.id);
    expect(diag?.file.tries[0]?.attemptId).toBe(rec.id);
    // History's Listen and marked score: the scale is written again from the record.
    const again = await h.session.preparedForRecord({ ...rec, id: 'other' });
    expect(again?.excerptId).toBe(prepared.excerptId);
    expect(again?.measures).toEqual(prepared.measures);
  }, 90_000);

  it('Same scale again and Next scale; a skip moves to the next scale; a failed prepare retries the scale', async () => {
    const h = await harness();
    await h.session.prepareScale('arpeggio-c', settings({ listening: false }));
    expect(h.session.plan!.bpm).toBe(60);
    await h.session.ensureAudio();
    await h.session.startTake();
    await drive(h, 40, () => h.session.state === 'results');
    expect(lastRecord(h)).toMatchObject({ kind: 'scale', score: null, listening: false });
    h.session.tryAgain();
    expect(h.session.state).toBe('scanning');
    expect(h.session.scale?.scaleId).toBe('arpeggio-c');
    await h.session.nextScale();
    expect(h.session.scale).toEqual({ scaleId: 'octave-a-minor', bpm: 60 });
    await h.session.skip();
    // The last scale wraps round to the first.
    expect(h.session.scale?.scaleId).toBe('five-note-c');
    expect(h.session.prepared?.scale?.id).toBe('five-note-c');
    await expect(h.session.prepareScale('no-such-scale', settings())).rejects.toThrow(/no scale/);
    expect(h.session.state).toBe('error');
    expect(h.session.retry()).toBe(true);
  }, 60_000);

  it('refuses without a scales config, and an excerpt try after a scale is a normal excerpt', async () => {
    const h = await harness({ scales: null });
    await expect(h.session.prepareScale('five-note-c', settings())).rejects.toThrow(/no scales/);
    const h2 = await harness();
    await h2.session.prepareScale('five-note-c', settings());
    const p = await h2.session.prepare(settings({ instrumentId: 'flute', level: 3 }));
    expect(p.scale).toBeUndefined();
    expect(h2.session.scale).toBeNull();
    expect(h2.session.state).toBe('covered');
  });
});
