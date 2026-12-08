// One owner for the microphone, and a Metronome that is independent of every other sound: the real wiring
// (`composeApp`: the session, Match a note, the Tuner's engine, the Metronome's controller, the close gate) on the
// real backends. The web one runs on `FakeAudioWorld`, the native one on `FakeNativeIpc` (a model of the Rust engine).
// Nothing here asserts that a fake was called: every check is on what the backend ended up doing (a capture running
// and delivering blocks, a live microphone track, a scheduled click that was or was not cancelled).
// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlatformCapabilities, PlatformServices, WorkerLike, WorkerMessage } from '../../core/platform.ts';
import type { CorpusManifest, PracticeSettings } from '../../core/types.ts';
import { createRng } from '../../core/rng.ts';
import { createEmitter } from '../../core/events.ts';
import { loadManifest } from '../../corpus/index.ts';
import { NativeAudioBackend } from '../../platform/native/audio/native-audio-backend.ts';
import { FakeNativeIpc } from '../../platform/native/audio/testing/fake-native-ipc.ts';
import { FakeAudioWorld, flush, type WorldOptions } from '../../platform/web/audio/testing/fake-web-audio.ts';
import { WebAudioBackend } from '../../platform/web/audio/web-audio-backend.ts';
import { defaultAppSettings } from '../../store/defaults.ts';
import { MemoryKv, memoryRepos } from '../../store/test-data.ts';
import { composeApp, type AppBackend, type AppRuntime, type ComposedApp } from './app-services.ts';
import { appConfigs } from './configs.ts';

const FIXTURES = join(process.cwd(), 'fixtures', 'corpus');
const assets: PlatformServices['assets'] = {
  getJson: <T>(rel: string) => Promise.resolve(JSON.parse(readFileSync(join(FIXTURES, rel.slice(rel.lastIndexOf('/') + 1)), 'utf8')) as T),
};
let manifestP: Promise<CorpusManifest> | null = null;
const manifest = (): Promise<CorpusManifest> => (manifestP ??= loadManifest(assets));

/** The app's timers (the session's poll, the Metronome's top-up) on a clock the test moves. */
class ManualTimers {
  private now = 0;
  private id = 0;
  private items: { id: number; at: number; every: number | null; fn: () => void }[] = [];
  setTimeout = (fn: () => void, ms: number): unknown => this.add(fn, ms, null);
  setInterval = (fn: () => void, ms: number): unknown => this.add(fn, ms, ms);
  clearTimeout = (h: unknown): void => {
    this.items = this.items.filter((t) => t.id !== h);
  };
  clearInterval = this.clearTimeout;
  private add(fn: () => void, ms: number, every: number | null): number {
    const id = ++this.id;
    this.items.push({ id, at: this.now + ms, every, fn });
    return id;
  }
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      this.items.sort((a, b) => a.at - b.at);
      const t = this.items[0];
      if (!t || t.at > end + 1e-9) break;
      this.now = t.at;
      if (t.every === null) this.items.shift();
      else t.at += t.every;
      t.fn();
    }
    this.now = end;
  }
}

/** One scheduled sound on the backend: when it sounds, and whether it was cancelled before it had. */
interface Scheduled {
  t: number;
  cancelled: boolean;
}

/** A backend under test with the few things the checks read off it. */
interface Bench {
  audio: AppBackend;
  /** Moves the audio clock (and what hangs off it) by `ms`. */
  step(ms: number): Promise<void>;
  /** The microphone is open (a live track; the engine's input stream). */
  micOpen(): boolean;
  /** A capture is running on the backend. */
  capturing(): boolean;
  /** Every click and note handed to the backend so far, in order. */
  scheduled(): Scheduled[];
  /** The audio context or engine is still open. */
  outputOpen(): boolean;
  dispose(): void;
}

const caps = (platform: PlatformCapabilities['platform']): PlatformCapabilities => ({
  platform,
  outputLatencyReported: true,
  wakeLock: false,
  serviceWorker: false,
  persistentStorage: 'best-effort',
  osFamily: 'linux',
  displayMode: 'browser',
});

function webBench(w: WorldOptions = {}): Bench {
  const world = new FakeAudioWorld(w);
  const be = new WebAudioBackend({ capabilities: caps('web'), workletUrl: 'capture.worklet.js', deps: world.deps });
  return {
    audio: be,
    step: (ms) => world.advance(ms, { flushEvery: 4 }),
    micOpen: () => world.tracks.some((t) => t.readyState === 'live'),
    capturing: () => be.captureOrigin() !== null,
    scheduled: () => world.contexts.flatMap((c) => c.bufferSources.filter((b) => b.startedAt !== null).map((b) => ({ t: b.startedAt as number, cancelled: b.stopped }))),
    outputOpen: () => world.contexts.length > 0 && world.ctx.state !== 'closed',
    dispose: () => {
      for (const c of world.contexts) for (const n of c.workletNodes) n.closePorts();
    },
  };
}

function nativeBench(): Bench {
  const ipc = new FakeNativeIpc();
  const be = new NativeAudioBackend({ ipc, capabilities: caps('desktop'), perfNow: ipc.perfNow });
  return {
    audio: be,
    step: async (ms) => {
      ipc.advance(ms / 1000);
      await flush(1);
    },
    micOpen: () => ipc.inputIsOpen,
    capturing: () => ipc.captureRunning,
    scheduled: () => ipc.voices.map((v) => ({ t: v.spec.t, cancelled: v.endReason === 'cancelled' && v.startedAtFrame === null })),
    outputOpen: () => ipc.isOpen,
    dispose: () => undefined,
  };
}

const open: (() => void)[] = [];
afterEach(() => {
  for (const c of open.splice(0)) c();
});

interface Rig {
  app: ComposedApp;
  bench: Bench;
  /** Every DSP worker the app made, with what it was sent. */
  workers: { messages: WorkerMessage[]; terminated: boolean }[];
  /** Runs the app for `ms` of audio time: the backend, then the app's timers, in 20 ms steps. */
  run(ms: number): Promise<void>;
  setVisible(visible: boolean): void;
  practice(): PracticeSettings;
  /** Blocks the worker at `i` (default the newest) has been sent. */
  blocks(i?: number): number;
}

async function rig(bench: Bench, over: Partial<AppRuntime> = {}): Promise<Rig> {
  const kv = new MemoryKv();
  const repos = memoryRepos(kv);
  const timers = new ManualTimers();
  const vis = createEmitter<boolean>();
  let ids = 0;
  const platform: PlatformServices & { audio: AppBackend } = {
    audio: bench.audio,
    repos,
    kv,
    keepAwake: async () => undefined,
    clockWall: () => '2026-11-18T09:00:00.000Z',
    localDay: () => '2026-11-18',
    idGen: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    assets,
    lifecycle: { onVisibility: (cb) => vis.on(cb) },
  };
  const workers: Rig['workers'] = [];
  const workerFactory = (): WorkerLike => {
    const w = { messages: [] as WorkerMessage[], terminated: false };
    workers.push(w);
    return { onmessage: null, postMessage: (m) => void w.messages.push(m), terminate: () => void (w.terminated = true) };
  };
  const rt: AppRuntime = {
    platform,
    capabilities: bench.audio.capabilities,
    configs: appConfigs(),
    manifest: await manifest(),
    workerFactory,
    settings: defaultAppSettings(),
    profile: undefined,
    storageLost: false,
    acknowledgeStorageLoss: async () => undefined,
    attemptCompleted: () => undefined,
    pruneDebug: () => undefined,
    localDayOf: (iso) => iso.slice(0, 10),
    rng: createRng(5),
    timers,
    idle: () => undefined,
    micBrowser: 'chrome',
    download: () => undefined,
    keepAwake: { enterResults: () => undefined, leaveResults: () => undefined, leavePractice: () => undefined, touch: () => undefined },
    versions: { app: 'test', build: 'test', core: 'test' },
    iosBeta: false,
    // The test clock lets a ranked read-through run without a stored calibration (01 §13.4); nothing else differs.
    testClock: true,
    dev: false,
    ...over,
  };
  const app = composeApp(rt);
  await app.services.onboarding.finish({ displayName: 'D', instrumentId: 'flute', showBeta: false, micAllowed: true, calibration: 'calibrated', hear: 'heard', start: 'home' });
  open.push(() => {
    app.dispose();
    bench.dispose();
  });
  const run = async (ms: number): Promise<void> => {
    for (let left = ms; left > 1e-9; left -= 20) {
      const d = Math.min(20, left);
      await bench.step(d);
      timers.advance(d);
      await flush(1);
    }
  };
  return {
    app,
    bench,
    workers,
    run,
    setVisible: (v) => vis.emit(v),
    practice: () => app.settings.get().practice,
    blocks: (i = workers.length - 1) => (workers[i]?.messages ?? []).filter((m) => m.type === 'block').length,
  };
}

/** An excerpt on its read-through, the microphone opened by the press that showed it (as "Show the music" does). */
async function onReadThrough(r: Rig, mode: 'practice' | 'ranked'): Promise<void> {
  // Difficulty 3: the first with pieces (1 and 2 are scales, which have no read-through timer and are never ranked).
  await r.app.session.prepare({ ...r.practice(), mode, level: 3 });
  expect(r.app.session.state).toBe('covered');
  expect(r.app.session.pending!.mode).toBe(mode);
  r.app.session.revealScan();
  const opened = r.app.session.ensureAudio();
  await r.run(100);
  await opened;
  expect(r.app.session.state).toBe('scanning');
}

/** Opens the Tuner as its button does: the microphone request in the press, then listening once it is allowed. */
async function openTuner(r: Rig): Promise<void> {
  const t = r.app.tuner;
  expect(t.busy()).toBe(false);
  const access = t.requestMic();
  await r.run(60);
  expect(await access).toEqual({ ok: true });
  const listening = t.service.listenAny('flute', () => undefined);
  await r.run(100);
  await listening;
  expect(r.bench.capturing()).toBe(true);
}

/** Presses Start as the screen does: `ensureAudio` and `startTake` in the same gesture, nothing awaited between. */
async function pressStart(r: Rig): Promise<void> {
  r.app.session.ensureAudio().catch(() => undefined);
  const started = r.app.session.startTake();
  await r.run(400);
  await started;
}

/** The try is running on the microphone: counting in or playing, a capture open, and blocks reaching its worker. */
async function expectTryCapturing(r: Rig): Promise<void> {
  expect(r.app.session.lastError).toBeNull();
  expect(['count-in', 'performing']).toContain(r.app.session.state);
  expect(r.bench.micOpen()).toBe(true);
  expect(r.bench.capturing()).toBe(true);
  const worker = r.workers.length - 1;
  const before = r.blocks(worker);
  await r.run(300);
  expect(r.blocks(worker)).toBeGreaterThan(before + 5);
  expect(r.workers[worker]!.messages.some((m) => m.type === 'config')).toBe(true);
}

const BENCHES: [string, () => Bench][] = [
  ['web backend', webBench],
  ['native backend', nativeBench],
];

describe.each(BENCHES)('one owner for the microphone (%s)', (_name, bench) => {
  it('the Tuner opened and closed on the read-through leaves the microphone to the try: Start then captures', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    await openTuner(r);
    r.app.tuner.service.stop();
    await r.run(40);
    // The Tuner's capture is over; the microphone is still the session's.
    expect(r.bench.capturing()).toBe(false);
    expect(r.bench.micOpen()).toBe(true);
    await pressStart(r);
    await expectTryCapturing(r);
  });

  it('the Tuner still open when Start is pressed gives way at once and never stops the try afterwards', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    await openTuner(r);
    const tunerWorker = r.workers.length - 1;
    await pressStart(r);
    expect(r.app.tuner.busy()).toBe(true);
    expect(r.workers[tunerWorker]!.terminated).toBe(true);
    // The panel closes because the Tuner is busy, and its cleanup stops the engine: long after the try's capture began.
    r.app.tuner.service.stop();
    await expectTryCapturing(r);
  });

  it('a Tuner opened and closed with nothing else open closes the microphone; the next Start opens it and captures', async () => {
    const r = await rig(bench());
    await r.app.session.prepare({ ...r.practice(), mode: 'practice', level: 3 });
    await openTuner(r);
    r.app.tuner.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    // "Show the music", then Start: each press opens audio itself, and the try waits for the microphone.
    r.app.session.revealScan();
    await pressStart(r);
    await expectTryCapturing(r);
  });

  it('an earlier try left the route known; the Tuner then closed the microphone; Start in one press still captures', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    // Practice was left between tries: the session let go, and the Tuner is then the only user of the microphone.
    await r.app.closeAudio('idle');
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    await openTuner(r);
    r.app.tuner.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    await pressStart(r);
    await expectTryCapturing(r);
  });

  it('a ranked read-through makes the Tuner unavailable, stops one that is open, and its try starts by itself and captures', async () => {
    const r = await rig(bench());
    await r.app.session.prepare({ ...r.practice(), mode: 'ranked', level: 3 });
    expect(r.app.session.pending!.mode).toBe('ranked');
    // Open on the cover, before the read-through.
    await openTuner(r);
    const tunerWorker = r.workers.length - 1;
    r.app.session.revealScan();
    const opened = r.app.session.ensureAudio();
    await r.run(100);
    await opened;
    expect(r.app.session.state).toBe('scanning');
    // Unavailable from the first moment of the read-through, with the reason; the open one has stopped.
    expect(r.app.tuner.busy()).toBe(true);
    expect(r.app.tuner.busyReason!()).toBe('try');
    expect(r.workers[tunerWorker]!.terminated).toBe(true);
    expect(r.bench.capturing()).toBe(false);
    // Its panel closes a moment later and stops the engine again: the microphone stays the session's.
    r.app.tuner.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(true);
    await expect(r.app.tuner.service.listenAny('flute', () => undefined)).rejects.toThrow(/using the microphone/);
    // No press from here: the read-through runs out and the try starts by itself.
    const scanMs = r.app.session.pending!.scanSec * 1000;
    await r.run(scanMs + 500);
    await expectTryCapturing(r);
    expect(r.app.tuner.busy()).toBe(true);
  }, 60_000);

  it('a practice read-through leaves the Tuner available; a count-in does not', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    expect(r.app.tuner.busy()).toBe(false);
    await pressStart(r);
    expect(r.app.tuner.busy()).toBe(true);
    expect(r.app.tuner.busyReason!()).toBe('try');
  });

  it('the Tuner cannot open while Match a note listens, and Match a note keeps hearing', async () => {
    const r = await rig(bench());
    const match = r.app.services.match;
    const mic = match.requestMic();
    await r.run(60);
    await mic;
    const played = match.service.playTarget(69, 'flute');
    // Unavailable from the note on: the round is Match a note's, not only the listening after it.
    expect(r.app.tuner.busy()).toBe(true);
    expect(r.app.tuner.busyReason!()).toBe('listening');
    await r.run(2500);
    await played;
    const listening = match.service.listen(() => undefined);
    await r.run(600);
    await listening;
    const matchWorker = r.workers.length - 1;
    expect(r.bench.capturing()).toBe(true);
    expect(r.app.tuner.busy()).toBe(true);
    await expect(r.app.tuner.service.listenAny('flute', () => undefined)).rejects.toThrow(/using the microphone/);
    // A Tuner panel closing now (it was closed for being busy) stops nothing of Match a note's.
    r.app.tuner.service.stop();
    const before = r.blocks(matchWorker);
    await r.run(300);
    expect(r.bench.capturing()).toBe(true);
    expect(r.blocks(matchWorker)).toBeGreaterThan(before + 5);
    // Match a note ends its round: the microphone closes, and the Tuner is available again.
    match.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    expect(r.app.tuner.busy()).toBe(false);
  });

  it('Match a note still listens after the Tuner was opened and closed before its round', async () => {
    const r = await rig(bench());
    const match = r.app.services.match;
    const mic = match.requestMic();
    await r.run(60);
    await mic;
    // The Tuner comes and goes before the first note: it was the only holder, so the microphone closed with it.
    await openTuner(r);
    r.app.tuner.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    const played = match.service.playTarget(69, 'flute');
    await r.run(2500);
    await played;
    const listening = match.service.listen(() => undefined);
    await r.run(600);
    await listening;
    expect(r.bench.micOpen()).toBe(true);
    expect(r.bench.capturing()).toBe(true);
    await r.run(300);
    expect(r.blocks()).toBeGreaterThan(5);
  });

  it('the microphone check ("Hear you") makes the Tuner unavailable while it listens', async () => {
    const r = await rig(bench());
    const hear = r.app.services.onboarding.match!;
    const mic = hear.requestMic();
    await r.run(60);
    await mic;
    const listening = hear.service.listenAny('flute', () => undefined);
    await r.run(100);
    await listening;
    expect(r.app.tuner.busy()).toBe(true);
    expect(r.app.tuner.busyReason!()).toBe('listening');
    hear.service.stop();
    await r.run(40);
    expect(r.app.tuner.busy()).toBe(false);
    expect(r.bench.micOpen()).toBe(false);
  });

  it('a quick open and close of the Tuner, before the microphone has opened, leaves it closed', async () => {
    const r = await rig(bench());
    const access = r.app.tuner.requestMic();
    // Escape before the stream opens (a permission prompt is up): nothing has been awaited yet.
    r.app.tuner.service.stop();
    await r.run(100);
    await access;
    expect(r.bench.micOpen()).toBe(false);
    expect(r.bench.capturing()).toBe(false);
    // And it opens normally the next time.
    await openTuner(r);
    expect(r.bench.micOpen()).toBe(true);
    r.app.tuner.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
  });

  it('a timing check makes the Tuner unavailable and stops the Metronome for as long as it runs', async () => {
    const r = await rig(bench());
    const m = r.app.metronome.controller;
    m.start();
    await r.run(300);
    expect(m.getSnapshot().running).toBe(true);
    const cal = r.app.services.calibration;
    const unlocked = cal.unlock();
    await r.run(60);
    await unlocked;
    let settled = false;
    const done = cal.runLoopback({ onStage: () => undefined, onSound: () => undefined, onClick: () => undefined } as never).then(
      () => (settled = true),
      () => (settled = true),
    );
    await r.run(40);
    expect(settled).toBe(false);
    expect(r.app.tuner.busy()).toBe(true);
    expect(r.app.tuner.busyReason!()).toBe('listening');
    expect(m.getSnapshot()).toMatchObject({ running: false, busy: true, busyReason: 'listening', failed: false });
    m.start();
    expect(m.getSnapshot().running).toBe(false);
    for (let i = 0; i < 400 && !settled; i++) await r.run(200);
    await done;
    expect(settled).toBe(true);
    expect(r.app.tuner.busy()).toBe(false);
    expect(m.getSnapshot()).toMatchObject({ running: false, busy: false, busyReason: null });
  }, 60_000);

  it('leaving Practice or sitting idle closes the microphone only when nobody holds it', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    await openTuner(r);
    const tunerWorker = r.workers.length - 1;
    // The session's reasons to keep audio are gone, but the Tuner is open: it keeps listening.
    await r.app.closeAudio('idle');
    await r.run(200);
    expect(r.bench.micOpen()).toBe(true);
    expect(r.bench.capturing()).toBe(true);
    expect(r.blocks(tunerWorker)).toBeGreaterThan(5);
    // The Tuner closes: now nobody holds the microphone.
    r.app.tuner.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    // With nothing using audio at all, the same close shuts the output too.
    await r.app.closeAudio('idle');
    expect(r.bench.outputOpen()).toBe(false);
  });

  it('leaving Practice in the middle of a ranked read-through closes the microphone: nothing keeps it for a try that cannot start', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'ranked');
    expect(r.app.tuner.busy()).toBe(true);
    await r.app.closeAudio('idle');
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    expect(r.app.tuner.busy()).toBe(false);
  });

  it('a hidden page closes the microphone whoever holds it, and the Tuner is unavailable until the page is back', async () => {
    const r = await rig(bench());
    await openTuner(r);
    r.setVisible(false);
    await r.app.closeAudio('hidden');
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    expect(r.bench.capturing()).toBe(false);
    expect(r.app.tuner.busy()).toBe(true);
    r.app.tuner.service.stop();
    r.setVisible(true);
    expect(r.app.tuner.busy()).toBe(false);
    await openTuner(r);
    expect(r.bench.micOpen()).toBe(true);
  });
});

describe.each(BENCHES)('the Metronome is independent of every other sound (%s)', (_name, bench) => {
  /** The beats the Metronome has handed to the backend, by the times its controller asked for. */
  const beatsOf = (r: Rig, from = 0): Scheduled[] => r.bench.scheduled().slice(from);
  const expectSteady = (beats: Scheduled[], bpm: number): void => {
    expect(beats.length).toBeGreaterThan(3);
    expect(beats.filter((b) => b.cancelled)).toEqual([]);
    const ts = beats.map((b) => b.t).sort((a, b) => a - b);
    ts.slice(1).forEach((t, i) => expect(t - (ts[i] as number)).toBeCloseTo(60 / bpm, 6));
  };

  it('opening and closing the Tuner while it runs loses no beat', async () => {
    const r = await rig(bench());
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(1500);
    // Output only so far: the Tuner's press is what opens the microphone.
    expect(r.bench.micOpen()).toBe(false);
    await openTuner(r);
    await r.run(1500);
    r.app.tuner.service.stop();
    await r.run(40);
    expect(r.bench.micOpen()).toBe(false);
    await r.run(1500);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    const beats = beatsOf(r);
    expectSteady(beats, 120);
    // About nine seconds at two beats a second, none missing at either edge.
    expect(beats.length).toBeGreaterThanOrEqual(9);
    const last = Math.max(...beats.map((b) => b.t));
    expect(last).toBeGreaterThan((r.bench.audio.now() as number) - 0.5);
  });

  it('a quick open and close of the Tuner while it runs loses no beat either', async () => {
    const r = await rig(bench());
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(1000);
    const access = r.app.tuner.requestMic();
    r.app.tuner.service.stop();
    await r.run(100);
    await access;
    await r.run(1500);
    expect(r.bench.micOpen()).toBe(false);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    expectSteady(beatsOf(r), 120);
  });

  it('its Stop leaves another sound playing', async () => {
    const r = await rig(bench());
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(1000);
    const before = r.bench.scheduled().length;
    // A note from a sound control (the range picture) and a chord from the chart player, straight on the backend.
    const note = r.app.services.home.playNote!(60);
    await r.run(40);
    await note;
    await r.bench.audio.playNotes([{ hz: 220, startSec: 0, durSec: 2 }, { hz: 277, startSec: 0, durSec: 2 }], { at: ((r.bench.audio.now() as number) + 0.1) as never, peak: 1 });
    const others = r.bench.scheduled().length - before;
    expect(others).toBeGreaterThanOrEqual(3);
    m.stop();
    await r.run(40);
    expect(m.getSnapshot()).toMatchObject({ running: false, failed: false });
    const all = r.bench.scheduled();
    const now = r.bench.audio.now() as number;
    // Every beat still to come is gone; nothing of the other sounds is.
    const notes = all.slice(before).filter((s) => !all.slice(0, before).some((b) => b === s));
    expect(notes.filter((s) => s.cancelled)).toEqual([]);
    expect(all.slice(0, before).filter((b) => b.t > now && !b.cancelled)).toEqual([]);
  });

  it("another feature's Stop leaves its beats", async () => {
    const r = await rig(bench());
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(1000);
    // Every way a screen stops its own sound: the shared sound control, the session, the backend itself (the chart
    // player and Match a note's target go straight to it).
    r.app.services.home.stopSounds!();
    await r.run(500);
    r.app.session.stopSounds();
    await r.run(500);
    r.bench.audio.stopSounds();
    await r.run(1000);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    const beats = beatsOf(r);
    expectSteady(beats, 120);
    expect(beats.length).toBeGreaterThanOrEqual(6);
  });

  it('Match a note playing and stopping its target leaves its beats', async () => {
    const r = await rig(bench());
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(1000);
    const match = r.app.services.match;
    const mic = match.requestMic();
    await r.run(60);
    await mic;
    const beatsSoFar = r.bench.scheduled().length;
    void match.service.playTarget(69, 'flute');
    await r.run(500);
    match.service.stop();
    await r.run(1000);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    // The target note is the one sound that is not a beat: it sits where it was scheduled and was cut by its own Stop.
    const all = r.bench.scheduled();
    const target = all.slice(beatsSoFar).find((s) => Math.abs(((s.t - (all[0] as Scheduled).t) / 0.5) % 1) > 1e-6);
    expectSteady(all.filter((s) => s !== target), 120);
  });

  it('it stops when Hear the tempo starts its own clicks, and does not come back by itself', async () => {
    const r = await rig(bench());
    const m = r.app.metronome.controller;
    m.start();
    await r.run(600);
    expect(m.getSnapshot().running).toBe(true);
    const heard = r.app.services.home.hearTempo!(96, 4);
    await r.run(100);
    expect(m.getSnapshot()).toMatchObject({ running: false, failed: false, busy: false });
    await r.run(4000);
    await heard.catch(() => undefined);
    expect(m.getSnapshot().running).toBe(false);
  });

  it('started while Hear the tempo plays, it stops that sound: the two never click together', async () => {
    const r = await rig(bench());
    const heard = r.app.services.home.hearTempo!(60, 4);
    await r.run(300);
    expect(r.app.services.home.sounds!.getState().playing).toBe('tempo');
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(40);
    expect(r.app.services.home.sounds!.getState().playing).toBeNull();
    await heard.catch(() => undefined);
    await r.run(1500);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    // What is left to sound is the Metronome's beats alone, half a second apart.
    const now = r.bench.audio.now() as number;
    const ahead = r.bench.scheduled().filter((x) => !x.cancelled && x.t > now - 1).map((x) => x.t).sort((a, b) => a - b);
    expect(ahead.length).toBeGreaterThanOrEqual(2);
    ahead.slice(1).forEach((t, i) => expect(t - (ahead[i] as number)).toBeCloseTo(0.5, 6));
  });

  it('it stops for a try and never clicks into it; the try captures', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(600);
    expect(m.getSnapshot().running).toBe(true);
    const beats = r.bench.scheduled().length;
    await pressStart(r);
    expect(m.getSnapshot()).toMatchObject({ running: false, busy: true, busyReason: 'try', failed: false });
    await expectTryCapturing(r);
    // Nothing of the Metronome's is left to sound once the try has begun.
    const now = r.bench.audio.now() as number;
    expect(r.bench.scheduled().slice(0, beats).filter((b) => b.t > now && !b.cancelled)).toEqual([]);
  });

  it('it keeps steady time through a hidden page: the microphone closes, the output and the beats stay', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(1000);
    r.setVisible(false);
    await r.app.closeAudio('hidden');
    expect(r.bench.micOpen()).toBe(false);
    expect(r.bench.outputOpen()).toBe(true);
    // A hidden page's timers wake about once a second: the audio clock runs on, the app's timers fire late.
    for (let i = 0; i < 8; i++) {
      await r.bench.step(1100);
      await r.run(20);
    }
    r.setVisible(true);
    await r.run(1000);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    const beats = beatsOf(r);
    expectSteady(beats, 120);
    expect(beats.length).toBeGreaterThanOrEqual(20);
  });

  it('where a hidden page loses its sound (iPhone, iPad) it stops cleanly and shows Stopped', async () => {
    const b = bench();
    const r = await rig(b, { capabilities: { ...b.audio.capabilities, osFamily: 'ios' } });
    const m = r.app.metronome.controller;
    m.start();
    await r.run(600);
    r.setVisible(false);
    await r.app.closeAudio('hidden');
    expect(m.getSnapshot()).toMatchObject({ running: false, failed: false, beat: null });
    expect(r.bench.outputOpen()).toBe(false);
    r.setVisible(true);
    await r.run(200);
    expect(m.getSnapshot()).toMatchObject({ running: false, failed: false });
    // And it starts again when asked.
    m.start();
    await r.run(600);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
  });

  it('leaving Practice while it runs keeps it running', async () => {
    const r = await rig(bench());
    await onReadThrough(r, 'practice');
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    await r.run(1000);
    await r.app.closeAudio('idle');
    expect(r.bench.micOpen()).toBe(false);
    await r.run(2000);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    expectSteady(beatsOf(r), 120);
  });
});

describe('the Metronome when the browser replaces the audio context under it (web)', () => {
  it('a microphone at another sample rate makes the first open build a new context: the Metronome picks the bar up on it and keeps going', async () => {
    // A 44.1 kHz microphone under a 48 kHz output: the first unlock that opens it recreates the context (05 W3).
    const bench = webBench({ contextRate: 48000, trackSettings: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: 44100, channelCount: 1 } });
    const r = await rig(bench);
    const m = r.app.metronome.controller;
    m.setBpm(120);
    m.start();
    // Long enough that the old context's clock is far ahead of where the new one starts.
    await r.run(6000);
    const before = r.bench.scheduled().length;
    expect(before).toBeGreaterThanOrEqual(11);
    await openTuner(r);
    await r.run(2000);
    expect(r.bench.audio.audioInfo()).toMatchObject({ contextRecreated: true, contextSampleRate: 44100 });
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
    // The beats on the new context are steady again, up to now. (The beats already handed to the old context went
    // with it: that gap cannot be avoided, and happens once in the life of the page.)
    const now = r.bench.audio.now() as number;
    const after = r.bench.scheduled().slice(before).filter((b) => b.t <= now + 0.3).map((b) => b.t).sort((a, b) => a - b);
    const onNew = after.filter((t) => t < now + 0.3 && t > 0).slice(-4);
    expect(onNew.length).toBe(4);
    onNew.slice(1).forEach((t, i) => expect(t - (onNew[i] as number)).toBeCloseTo(0.5, 6));
    expect(onNew.at(-1)!).toBeGreaterThan(now - 0.5);
    r.app.tuner.service.stop();
    await r.run(1000);
    expect(m.getSnapshot()).toMatchObject({ running: true, failed: false });
  });
});
