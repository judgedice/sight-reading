/**
 * `FakeAudioBackend` (01 section 14 item 13): an `AudioBackend` that streams a Float32Array or WAV as
 * `CaptureBlock`s at real time or faster, on a virtual clock, with scripted clicks, `t0`, interruptions and
 * route changes. No Web Audio, no timers unless `run({ realtime: true })` is used.
 *
 * Time model: the backend owns a virtual clock (`now()`), moved only by `advance(sec)` / `run()`. Source sample
 * `i` is heard at clock time `sourceStartClock + i / sampleRate` (default: the clock time of `startCapture`).
 * Capture blocks follow the real worklet shape (01 section 7.2): every 2 render quanta (256 input frames),
 * 3 kHz 8th-order low-pass, decimation by `round(rate / 16000)` with phase carried across blocks, and `hiEnergy`
 * as energy per 1 ms sub-block of a 5 kHz 4th-order high-pass, using the production primitives in src/dsp/
 * (PhaseDecimator, HiBandEnergy). Blocks are contiguous: `startT[n+1] = startT[n] +
 * lowband[n].length / analysisRate` exactly, and `seq` counts up by one (except for scripted drops).
 */
import type {
  AudioBackend,
  AudioInputDevice,
  AudioRouteInfo,
  CaptureBlock,
  ClickSpec,
  ClickTimbre,
  ClockSeconds,
  MessagePortLike,
  MetronomeSound,
  PlatformCapabilities,
  PlayNote,
  PlayNotesOptions,
  RouteChangeCause,
  SoundSetId,
  TakeSchedule,
  WorkerMessage,
} from '../core/platform.ts';
import { PhaseDecimator } from '../dsp/decimator.ts';
import { HiBandEnergy } from '../dsp/hiband.ts';
import { clickBurst } from './synth-min.ts';
import { decodeWav, toMono, type WavData } from './wav.ts';

export type InterruptionReason = 'interrupted' | 'hidden' | 'track-ended' | 'device-change';

export interface FakeBackendOptions {
  /** Capture source. A WAV is downmixed to mono. */
  source?: Float32Array | WavData | Uint8Array;
  /** Context sample rate, Hz. Required with a Float32Array source (default 48000); a WAV supplies its own. */
  sampleRate?: number;
  /** Initial clock value, seconds (default 10). */
  startClockSec?: number;
  /** Clock time of source sample 0. Default: the clock when `startCapture` is called. */
  sourceStartClock?: number;
  /**
   * Test-clock mode (01 section 13.4 `?testClock=1`): `scheduleTake` returns `t0 = captureOrigin + t0AfterCaptureSec`,
   * where captureOrigin is `sourceStartClock` if set, else the clock at the call.
   */
  t0AfterCaptureSec?: number;
  capabilities?: Partial<PlatformCapabilities>;
  route?: Partial<AudioRouteInfo>;
  /**
   * The microphones `listInputs` lists. With some, the route key follows the chosen one (`<key>:<id>`; the default has the
   * plain key), as a real route key follows its microphone, and `chooseInput` works like the real backends'.
   */
  inputs?: AudioInputDevice[];
  /**
   * Room bleed of the app's own playback: scheduled and calibration clicks, and with `toneGainDb` the `playTone`
   * tones (the voice starting-pitch reference), arrive in the capture `rtlSec` after their scheduled time. Tones are
   * rendered as the real backend plays them (a sine at peak 0.5 with 10 ms fades), scaled by `toneGainDb`. A sound
   * scheduled before `startCapture` is still heard if it is still sounding once capture runs.
   *
   * `toneGainDb` also mixes `playNotes` notes into the capture, sampled or not: a harmonic tone (fundamental, 2nd at
   * -8 dB, 3rd at -16 dB) peaking at no more than `0.5 * opts.peak` before `toneGainDb`, with the call's `attackSec` (default
   * 30 ms) and a 250 ms linear release. `stopSounds` cuts the notes still sounding at the clock of the call.
   */
  loopback?: { rtlSec: number; gainDb: number; timbre?: ClickTimbre; toneGainDb?: number };
  /** Reported by `measureClockRate`; default exact. */
  clockRateError?: number;
  /** Report the main-thread relay as in use. */
  captureRelay?: boolean;
  /** Seqs to skip posting (the seq counter still advances), to test gap detection. */
  dropSeqs?: readonly number[];
  permission?: 'granted' | 'denied' | 'prompt' | 'unknown';
  /** What `prepareSound` answers: `ready` for the listed sets (default every set), `fallback` for the rest. */
  readySounds?: readonly SoundSetId[];
}

/** Release of a played note in the fake's loopback, seconds. */
export const FAKE_NOTE_RELEASE_SEC = 0.25;
/** Attack of a played note in the fake's loopback when the call gives none, seconds. */
export const FAKE_NOTE_ATTACK_SEC = 0.03;
const NOTE_HARMONICS_DB = [0, -8, -16];

const QUANTUM = 128;
const FRAMES_PER_BLOCK = 2 * QUANTUM;

/** The legacy synth knows two timbres; the new sounds map onto them until `metronome` lands. */
const synthTimbre = (t: ClickTimbre): 'tick' | 'wood' => (t === 'wood' || t === 'woodblock' ? 'wood' : 'tick');

const clock = (s: number): ClockSeconds => s as ClockSeconds;

/** Backend methods recorded in call order (`log.calls`), so tests can check what ran between two calls. */
export type FakeBackendMethod =
  | 'unlock'
  | 'scheduleTake'
  | 'cancelTake'
  | 'startCapture'
  | 'stopCapture'
  | 'playCalibrationClicks'
  | 'playTone'
  | 'playNotes'
  | 'playClicks'
  | 'prepareSound'
  | 'stopSounds'
  | 'playMetronomeClicks'
  | 'stopMetronomeClicks'
  | 'releaseInput';

interface ScriptedEvent { at: number; fire: () => void }

export class FakeAudioBackend implements AudioBackend {
  readonly capabilities: PlatformCapabilities;
  captureRelay: boolean;
  /** Everything the session asked of the backend, for assertions. */
  readonly log = {
    unlocks: 0,
    scheduledTakes: [] as { params: TakeSchedule; t0: ClockSeconds; clicks: ClickSpec[] }[],
    cancelledTakes: 0,
    calibrationClicks: [] as { times: ClockSeconds[]; timbre: ClickTimbre }[],
    tones: [] as { hz: number; durSec: number; at: ClockSeconds }[],
    notePlays: [] as { notes: PlayNote[]; opts: PlayNotesOptions }[],
    /** The sound id of each `playNotes` call, in order (null: the additive voice). */
    noteSounds: [] as (SoundSetId | null)[],
    /** Every `prepareSound` call, in order. */
    soundPrepares: [] as SoundSetId[],
    clickPlays: [] as { times: ClockSeconds[]; sound: MetronomeSound; accents: boolean[] }[],
    stopSounds: 0,
    /** The standalone Metronome's batches (`playMetronomeClicks`), in order. */
    metronomePlays: [] as { times: ClockSeconds[]; sound: MetronomeSound; accents: boolean[] }[],
    stopMetronomeClicks: 0,
    releaseInputs: 0,
    /** Every call above in order, with the clock at the call. */
    calls: [] as { method: FakeBackendMethod; at: number }[],
    captureStarts: 0,
    captureStops: 0,
    closed: false,
    postedBlocks: 0,
  };

  readonly sampleRate: number;
  readonly analysisRate: number;
  private readonly decim: number;
  private readonly opts: FakeBackendOptions;
  private source: Float32Array;
  private clockSec: number;
  private route: AudioRouteInfo;
  private sink: ((m: WorkerMessage) => void) | MessagePortLike | null = null;
  private events: ScriptedEvent[] = [];
  private routeCbs = new Set<(r: AudioRouteInfo, cause?: RouteChangeCause) => void>();
  private interruptCbs = new Set<(r: InterruptionReason) => void>();
  private clickBuffers: { startFrame: number; samples: Float32Array }[] = [];
  private pendingClicks: { t: number; accent: boolean; timbre: ClickTimbre }[] = [];
  /** Tones played so far (clock times), for the tone bleed. */
  private playedTones: { hz: number; durSec: number; at: number }[] = [];
  /** Notes played so far, for the note bleed; `cutAt` is the clock of a `stopSounds` that cut them. */
  private playedNotes: { hz: number; durSec: number; at: number; peak: number; attack: number; cutAt: number | null }[] = [];
  /** The rendered note bleed, apart from the click buffers so `cancelTake` keeps it. */
  private noteBuffers: { startFrame: number; samples: Float32Array }[] = [];
  private dropSeqs: Set<number>;

  // capture state
  private capturing = false;
  private captureOrigin = 0;
  private sourceOrigin = 0;
  private inFrame = 0; // next input frame index (from capture start)
  private seq = 0;
  // The real worklet primitives (01 section 7.2, P4a): same filters, phase carry and sub-block edges as production.
  private readonly decimator: PhaseDecimator;
  private readonly hiBand: HiBandEnergy;
  private readonly inBuf = new Float32Array(FRAMES_PER_BLOCK);
  private readonly lowBuf: Float32Array;
  private readonly hiBuf: Float32Array;

  constructor(opts: FakeBackendOptions = {}) {
    this.opts = opts;
    let rate = opts.sampleRate ?? 48000;
    const src = opts.source;
    if (src instanceof Float32Array) this.source = src;
    else if (src instanceof Uint8Array) {
      const w = decodeWav(src);
      rate = w.sampleRate;
      this.source = toMono(w);
    } else if (src) {
      rate = src.sampleRate;
      this.source = toMono(src);
    } else this.source = new Float32Array(0);
    if (opts.sampleRate !== undefined && opts.sampleRate !== rate && !(src instanceof Float32Array)) {
      throw new RangeError(`FakeAudioBackend: source is ${rate} Hz but sampleRate option is ${opts.sampleRate}`);
    }
    this.sampleRate = rate;
    this.decimator = new PhaseDecimator(rate);
    this.hiBand = new HiBandEnergy(rate);
    this.decim = this.decimator.factor;
    this.analysisRate = this.decimator.analysisRate;
    this.lowBuf = new Float32Array(Math.ceil(FRAMES_PER_BLOCK / this.decim) + 1);
    this.hiBuf = new Float32Array(this.hiBand.maxSubBlocks(FRAMES_PER_BLOCK));
    this.clockSec = opts.startClockSec ?? 10;
    this.captureRelay = opts.captureRelay ?? false;
    this.dropSeqs = new Set(opts.dropSeqs ?? []);
    this.capabilities = {
      platform: 'web', outputLatencyReported: true, wakeLock: true, serviceWorker: true,
      persistentStorage: 'best-effort', osFamily: 'linux', displayMode: 'browser', ...opts.capabilities,
    };
    this.route = {
      routeKey: 'fake-route', inputKind: 'built-in', outputMode: 'speakers', sampleRate: rate,
      appliedProcessing: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      reportedLatencySec: 0.02, ...opts.route,
    };
  }

  // ---- control surface for tests -------------------------------------------------------------

  /** Replace the source (for example between calibration and a take). Takes effect at the next `startCapture`. */
  setSource(samples: Float32Array): void {
    this.source = samples;
  }

  /** Script an interruption at a clock time. */
  scriptInterruption(atClock: number, reason: InterruptionReason): void {
    this.addEvent(atClock, () => this.interruptCbs.forEach((cb) => cb(reason)));
  }

  /** The player picks another microphone in the app: the route changes now, with the cause `chosen`. */
  chooseRoute(patch: Partial<AudioRouteInfo>): void {
    this.route = { ...this.route, ...patch };
    this.routeCbs.forEach((cb) => cb(this.route, 'chosen'));
  }

  /** The system changed a device on a backend whose route key names the devices by their OS ids (native): cause `identified`. */
  identifiedRouteChange(patch: Partial<AudioRouteInfo>): void {
    this.route = { ...this.route, ...patch };
    this.routeCbs.forEach((cb) => cb(this.route, 'identified'));
  }

  /** Script a route change at a clock time. */
  scriptRouteChange(atClock: number, patch: Partial<AudioRouteInfo>): void {
    this.addEvent(atClock, () => {
      this.route = { ...this.route, ...patch };
      this.routeCbs.forEach((cb) => cb(this.route));
    });
  }

  /** Move the clock forward, emitting capture blocks and firing scripted events in time order. */
  advance(sec: number): void {
    const target = this.clockSec + sec;
    for (;;) {
      const nextEv = this.events[0]?.at ?? Infinity;
      const nextBlock = this.capturing ? this.blockEndClock() : Infinity;
      const t = Math.min(nextEv, nextBlock);
      if (!(t <= target + 1e-12)) break;
      this.clockSec = Math.max(this.clockSec, t);
      if (nextEv <= nextBlock) (this.events.shift() as ScriptedEvent).fire();
      else this.emitBlock();
    }
    this.clockSec = Math.max(this.clockSec, target);
  }

  /** Advance the clock to an absolute time. */
  advanceTo(clockSec: number): void {
    if (clockSec > this.clockSec) this.advance(clockSec - this.clockSec);
  }

  /**
   * Stream until `untilClock` (default: the end of the source plus `tailSec`). `realtime: true` paces one block
   * per 5.33 ms of wall time with `setTimeout`; otherwise it runs as fast as possible.
   */
  async run(o: { realtime?: boolean; untilClock?: number; tailSec?: number } = {}): Promise<void> {
    const end = o.untilClock ?? (this.capturing ? this.sourceOrigin : this.clockSec) + this.source.length / this.sampleRate + (o.tailSec ?? 0);
    const step = FRAMES_PER_BLOCK / this.sampleRate;
    while (this.clockSec < end - 1e-12) {
      this.advance(Math.min(step, end - this.clockSec));
      if (o.realtime) await new Promise<void>((r) => setTimeout(r, step * 1000));
    }
  }

  // ---- AudioBackend ----------------------------------------------------------------------------

  async unlock(): Promise<AudioRouteInfo> {
    this.log.unlocks++;
    this.call('unlock');
    this.unlocked = true;
    this.inputOpen = true;
    this.inputReleased = false;
    this.route = this.routeFor(this.inputId);
    return this.route;
  }

  // ---- the microphone picker (with `opts.inputs`) ----------------------------------------------------------
  private unlocked = false;
  private inputId: string | null = null;
  private inputCbs = new Set<() => void>();
  private baseKey = '';

  private routeFor(id: string | null): AudioRouteInfo {
    if (!this.opts.inputs) return this.route;
    this.baseKey ||= this.route.routeKey;
    return { ...this.route, routeKey: id === null ? this.baseKey : `${this.baseKey}:${id}` };
  }

  /** Plug or unplug microphones: what `listInputs` lists from now on, and the page is told. */
  setInputs(list: AudioInputDevice[]): void {
    this.opts.inputs = list;
    this.inputCbs.forEach((cb) => cb());
  }

  async listInputs(): Promise<AudioInputDevice[]> {
    return (this.opts.inputs ?? []).map((d) => ({ ...d }));
  }

  async chooseInput(id: string | null): Promise<AudioRouteInfo | null> {
    if (this.capturing) throw new Error('FakeAudioBackend: the microphone cannot change while capturing');
    if (id !== null && !(this.opts.inputs ?? []).some((d) => d.id === id)) throw new Error(`FakeAudioBackend: no microphone ${id}`);
    this.inputId = id;
    if (!this.unlocked) return null;
    this.route = this.routeFor(id);
    this.routeCbs.forEach((cb) => cb(this.route, 'chosen'));
    return this.route;
  }

  inputChoice(): { id: string | null; fellBack: boolean } {
    return { id: this.inputId, fellBack: false };
  }

  inputBusy(): boolean {
    return this.capturing;
  }

  onInputsChange(cb: () => void): () => void {
    this.inputCbs.add(cb);
    return () => void this.inputCbs.delete(cb);
  }

  async permissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
    return this.opts.permission ?? 'granted';
  }

  now(): ClockSeconds {
    return clock(this.clockSec);
  }

  audibleNow(): ClockSeconds {
    return clock(this.clockSec - (this.route.reportedLatencySec ?? 0));
  }

  async scheduleTake(p: TakeSchedule): Promise<{ t0: ClockSeconds; clicks: ClickSpec[] }> {
    this.call('scheduleTake');
    const beatSec = 60 / p.bpm;
    const first = this.clockSec + p.leadSec;
    let t0 = first + p.countInBeats * beatSec;
    if (this.opts.t0AfterCaptureSec !== undefined) {
      t0 = (this.opts.sourceStartClock ?? this.clockSec) + this.opts.t0AfterCaptureSec;
    }
    const firstClick = t0 - p.countInBeats * beatSec;
    const clicks: ClickSpec[] = [];
    const total = p.countInBeats + Math.ceil(p.totalBeats);
    for (let i = 0; i < total; i++) {
      const countIn = i < p.countInBeats;
      if (p.mode === 'countInOnly' && !countIn) break;
      clicks.push({ beatIndex: i, accent: (p.accent ?? true) && i % p.beatsPerBar === 0, t: clock(firstClick + i * beatSec), countIn });
    }
    this.log.scheduledTakes.push({ params: p, t0: clock(t0), clicks });
    for (const c of clicks) this.pendingClicks.push({ t: c.t, accent: c.accent, timbre: p.timbre });
    this.mixClicks();
    return { t0: clock(t0), clicks };
  }

  cancelTake(): void {
    this.log.cancelledTakes++;
    this.call('cancelTake');
    this.pendingClicks = [];
    this.clickBuffers = [];
  }

  async startCapture(sink: MessagePortLike | ((m: WorkerMessage) => void)): Promise<void> {
    if (this.inputReleased) throw new Error('FakeAudioBackend: the microphone was released; call unlock() first');
    this.log.captureStarts++;
    this.call('startCapture');
    this.sink = sink;
    this.capturing = true;
    this.captureOrigin = this.clockSec;
    this.sourceOrigin = this.opts.sourceStartClock ?? this.clockSec;
    this.inFrame = 0;
    this.seq = 0;
    this.decimator.reset();
    this.hiBand.reset();
    this.clickBuffers = [];
    this.mixClicks();
    for (const t of this.playedTones) this.mixTone(t);
    this.noteBuffers = [];
    for (const n of this.playedNotes) this.mixNote(n);
  }

  stopCapture(): void {
    if (this.capturing) this.log.captureStops++;
    this.call('stopCapture');
    this.capturing = false;
    this.sink = null;
  }

  async playCalibrationClicks(times: ClockSeconds[], timbre: ClickTimbre): Promise<void> {
    this.log.calibrationClicks.push({ times: [...times], timbre });
    this.call('playCalibrationClicks');
    for (const t of times) this.pendingClicks.push({ t, accent: true, timbre });
    this.mixClicks();
  }

  async playTone(hz: number, durSec: number, at: ClockSeconds): Promise<void> {
    this.log.tones.push({ hz, durSec, at });
    this.call('playTone');
    const tone = { hz, durSec, at: at as number };
    this.playedTones.push(tone);
    if (this.capturing) this.mixTone(tone);
  }

  async playNotes(notes: readonly PlayNote[], opts: PlayNotesOptions): Promise<void> {
    this.log.notePlays.push({ notes: notes.map((n) => ({ ...n })), opts: { ...opts } });
    this.log.noteSounds.push(opts.sound ?? null);
    this.call('playNotes');
    const origin = (opts.at as number | undefined) ?? this.clockSec;
    const peak = Math.min(1, Math.max(0, opts.peak));
    for (const n of notes) {
      const note = { hz: n.hz, durSec: n.durSec, at: origin + n.startSec, peak, attack: opts.attackSec ?? FAKE_NOTE_ATTACK_SEC, cutAt: null };
      this.playedNotes.push(note);
      if (this.capturing) this.mixNote(note);
    }
  }

  async prepareSound(id: SoundSetId): Promise<'ready' | 'fallback'> {
    this.log.soundPrepares.push(id);
    this.call('prepareSound');
    const ready = this.opts.readySounds;
    return ready === undefined || ready.includes(id) ? 'ready' : 'fallback';
  }

  async playClicks(times: ClockSeconds[], sound: MetronomeSound, accents: boolean[]): Promise<void> {
    this.log.clickPlays.push({ times: [...times], sound, accents: [...accents] });
    this.call('playClicks');
  }

  /** Cancels everything scheduled by the play methods; a running take is untouched. */
  stopSounds(): void {
    this.log.stopSounds++;
    this.call('stopSounds');
    const now = this.clockSec;
    let cut = false;
    for (const n of this.playedNotes) {
      if (n.cutAt === null && now < n.at + n.durSec + FAKE_NOTE_RELEASE_SEC) {
        n.cutAt = now;
        cut = true;
      }
    }
    if (cut && this.capturing) {
      this.noteBuffers = [];
      for (const n of this.playedNotes) this.mixNote(n);
    }
  }

  /** The standalone Metronome's clicks: logged apart, since `stopSounds` never cancels them. */
  async playMetronomeClicks(times: ClockSeconds[], sound: MetronomeSound, accents: boolean[]): Promise<void> {
    this.log.metronomePlays.push({ times: [...times], sound, accents: [...accents] });
    this.call('playMetronomeClicks');
  }

  stopMetronomeClicks(): void {
    this.log.stopMetronomeClicks++;
    this.call('stopMetronomeClicks');
  }

  /** Lets go of the microphone: capture stops, and `inputOpen` is false until the next `unlock`. */
  releaseInput(): void {
    this.log.releaseInputs++;
    this.call('releaseInput');
    if (this.capturing) this.stopCapture();
    this.inputOpen = false;
    this.inputReleased = true;
  }

  /** True between an `unlock` and the next `releaseInput` or `close`. */
  inputOpen = false;
  /** `releaseInput` ran and no `unlock` has since: a capture cannot start (as on the real backends). */
  private inputReleased = false;

  async measureClockRate(durSec: number): Promise<{ framesPerSec: number; expected: number }> {
    this.advance(durSec);
    return { framesPerSec: this.sampleRate * (1 + (this.opts.clockRateError ?? 0)), expected: this.sampleRate };
  }

  onRouteChange(cb: (r: AudioRouteInfo, cause?: RouteChangeCause) => void): () => void {
    this.routeCbs.add(cb);
    return () => void this.routeCbs.delete(cb);
  }

  onInterruption(cb: (reason: InterruptionReason) => void): () => void {
    this.interruptCbs.add(cb);
    return () => void this.interruptCbs.delete(cb);
  }

  async close(): Promise<void> {
    this.log.closed = true;
    this.unlocked = false;
    this.inputOpen = false;
    this.stopCapture();
  }

  audioInfo(): { contextSampleRate: number; contextRecreated: boolean; audioSessionType: string | null; clockRateError: number | null } {
    return { contextSampleRate: this.sampleRate, contextRecreated: false, audioSessionType: null, clockRateError: this.opts.clockRateError ?? null };
  }

  // ---- internals --------------------------------------------------------------------------------

  private call(method: FakeBackendMethod): void {
    this.log.calls.push({ method, at: this.clockSec });
  }

  private addEvent(at: number, fire: () => void): void {
    this.events.push({ at, fire });
    this.events.sort((a, b) => a.at - b.at);
  }

  /** Clock time at which the next block's last frame has been heard. */
  private blockEndClock(): number {
    return this.captureOrigin + (this.inFrame + FRAMES_PER_BLOCK) / this.sampleRate;
  }

  /** Render pending loopback clicks into buffers positioned on the input frame axis. */
  private mixClicks(): void {
    const lb = this.opts.loopback;
    if (!lb || !this.capturing) {
      if (!lb) this.pendingClicks = [];
      return;
    }
    for (const c of this.pendingClicks) {
      const burst = clickBurst(synthTimbre(c.timbre ?? lb.timbre ?? 'tick'), c.accent, this.sampleRate);
      const g = 10 ** (lb.gainDb / 20) * (c.accent ? 10 ** (5 / 20) : 1);
      const samples = new Float32Array(burst.length);
      for (let i = 0; i < burst.length; i++) samples[i] = (burst[i] as number) * g;
      this.clickBuffers.push({ startFrame: Math.round((c.t + lb.rtlSec - this.captureOrigin) * this.sampleRate), samples });
    }
    this.pendingClicks = [];
  }

  /** Renders one played tone's bleed into a buffer on the input frame axis (`loopback.toneGainDb`). */
  private mixTone(t: { hz: number; durSec: number; at: number }): void {
    const lb = this.opts.loopback;
    if (!lb || lb.toneGainDb === undefined) return;
    const sr = this.sampleRate;
    const n = Math.max(1, Math.round(t.durSec * sr));
    const startFrame = Math.round((t.at + lb.rtlSec - this.captureOrigin) * sr);
    if (startFrame + n <= 0) return;
    const fade = Math.min(Math.round(0.01 * sr), Math.floor(n / 2));
    const g = 0.5 * 10 ** (lb.toneGainDb / 20);
    const w = (2 * Math.PI * t.hz) / sr;
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let env = 1;
      if (i < fade) env = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
      else if (i >= n - fade) env = 0.5 - 0.5 * Math.cos((Math.PI * (n - 1 - i)) / fade);
      samples[i] = g * env * Math.sin(w * i);
    }
    this.clickBuffers.push({ startFrame, samples });
  }

  /**
   * Renders one played note's bleed (`loopback.toneGainDb`): harmonics, linear attack, hold, linear release, cut by
   * `stopSounds` at `cutAt` (a 15 ms fade, as the sampler does).
   */
  private mixNote(n: { hz: number; durSec: number; at: number; peak: number; attack: number; cutAt: number | null }): void {
    const lb = this.opts.loopback;
    if (!lb || lb.toneGainDb === undefined || !(n.hz > 0)) return;
    const sr = this.sampleRate;
    const hold = Math.max(n.attack, n.durSec);
    let endSec = hold + FAKE_NOTE_RELEASE_SEC;
    const cutRel = n.cutAt === null ? null : n.cutAt - n.at;
    if (cutRel !== null) endSec = Math.min(endSec, Math.max(0, cutRel) + 0.015);
    const len = Math.max(0, Math.round(endSec * sr));
    const startFrame = Math.round((n.at + lb.rtlSec - this.captureOrigin) * sr);
    if (len === 0 || startFrame + len <= 0) return;
    const g = 0.5 * n.peak * 10 ** (lb.toneGainDb / 20);
    const amps = NOTE_HARMONICS_DB.map((db) => 10 ** (db / 20));
    const norm = 1 / amps.reduce((a, b) => a + b, 0);
    const nyquist = sr / 2;
    const samples = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let env = n.attack > 0 ? Math.min(1, t / n.attack) : 1;
      if (t > hold) env *= Math.max(0, 1 - (t - hold) / FAKE_NOTE_RELEASE_SEC);
      if (cutRel !== null && t > cutRel) env *= Math.max(0, 1 - (t - cutRel) / 0.015);
      let x = 0;
      for (let h = 0; h < amps.length; h++) {
        const f = n.hz * (h + 1);
        if (f < nyquist) x += (amps[h] as number) * Math.sin(2 * Math.PI * f * t);
      }
      samples[i] = g * env * norm * x;
    }
    this.noteBuffers.push({ startFrame, samples });
  }

  private inputSample(frame: number): number {
    const si = frame - Math.round((this.sourceOrigin - this.captureOrigin) * this.sampleRate);
    let x = si >= 0 && si < this.source.length ? (this.source[si] as number) : 0;
    for (const b of this.clickBuffers) {
      const k = frame - b.startFrame;
      if (k >= 0 && k < b.samples.length) x += b.samples[k] as number;
    }
    for (const b of this.noteBuffers) {
      const k = frame - b.startFrame;
      if (k >= 0 && k < b.samples.length) x += b.samples[k] as number;
    }
    return x;
  }

  private emitBlock(): void {
    for (let k = 0; k < FRAMES_PER_BLOCK; k++) this.inBuf[k] = this.inputSample(this.inFrame + k);
    // startT is the input position of the block's first decimated sample (an exact integer frame index).
    const startT = this.captureOrigin + this.decimator.nextOutputInputPos / this.sampleRate;
    const nLow = this.decimator.process(this.inBuf, this.lowBuf, 0);
    const nHi = this.hiBand.process(this.inBuf, this.hiBuf, 0);
    const low = this.lowBuf.subarray(0, nLow);
    const hi = this.hiBuf.subarray(0, nHi);
    this.inFrame += FRAMES_PER_BLOCK;
    const block: CaptureBlock = {
      v: 1, startT: clock(startT), lowband: Float32Array.from(low), hiEnergy: Float32Array.from(hi),
      analysisRate: this.analysisRate, seq: this.seq,
    };
    const drop = this.dropSeqs.has(this.seq);
    this.seq++;
    if (drop || !this.sink) return;
    this.log.postedBlocks++;
    const msg: WorkerMessage = { v: 1, type: 'block', block };
    if (typeof this.sink === 'function') this.sink(msg);
    else this.sink.postMessage(msg);
  }
}
