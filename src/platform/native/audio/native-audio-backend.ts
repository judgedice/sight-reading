/**
 * `NativeAudioBackend` (docs/native/AUDIO-DESIGN.md section 4): the `AudioBackend` over the Rust engine. It mirrors
 * `WebAudioBackend` wherever the seam is concerned: the take schedule comes from the shared `Metronome` (on a
 * `NativeVoiceContext` in group `take`), previews, tones and Listen notes go to group `sounds` and are refused while a
 * take is scheduled, `stopSounds` never touches a take, capture is relayed through the main thread
 * (`captureRelay` is true) and faults, route changes and interruptions reach the same callbacks.
 *
 * Differences from the web backend, all deliberate:
 * - `unlock` needs no gesture. It opens the engine once (`audio_open`) and reuses it; a later `unlock` that finds the
 *   input wanted but closed (`setInputEnabled`, `releaseInput`) switches it on with `audio_set_input`: the output keeps
 *   running, engine time continues and no buffer or voice is lost. Only `close` followed by `unlock` opens a new
 *   engine session, which restarts engine time at 0 and drops every buffer and voice, as recreating an `AudioContext`
 *   does on the web.
 * - Commands that change what the engine's capture reader is doing (`audio_capture_start`, `audio_capture_stop`,
 *   `audio_release_input`, `audio_set_input`) run one after another: the engine refuses an input switch while a
 *   capture runs and a capture start while one is still stopping.
 * - The clock is the engine's: `now()` follows the engine's anchors (`EngineClock`), `audibleNow()` subtracts the
 *   reported output latency.
 * - The clock-rate check is the engine's own (`audio_clock_check`); it never recreates anything.
 * - Permission: before opening the input the backend asks the engine (`audio_permission`); `denied` rejects `unlock`
 *   with an error named `NotAllowedError`, which the session reads as `mic-denied`.
 */
import type {
  AudioOutputDevice,
  AudioBackend,
  AudioInputDevice,
  AudioRouteInfo,
  ClickSpec,
  ClickTimbre,
  ClockSeconds,
  TakeRecording,
  MessagePortLike,
  MetronomeSound,
  OutputMode,
  PlatformCapabilities,
  PlayNote,
  PlayNotesOptions,
  RouteChangeCause,
  SoundSetId,
  TakeSchedule,
  WorkerMessage,
} from '../../../core/platform.ts';
import budgetJson from '../../../../config/measurement-budget.json';
import { CALIBRATION_ACCENT_DB, METRONOME_BELL_DB, Metronome } from '../../shared/audio/metronome.ts';
import { ListenVoiceCache, LISTEN_BUS_GAIN } from '../../shared/audio/listen-voice.ts';
import { renderTone } from '../../shared/audio/render-tone.ts';
import { CUT_FADE_SEC, midiOfHz, playSampledNotes, Sampler, SAMPLE_GAIN, type Decoder, type FetchLike } from '../../shared/audio/sampler.ts';
import { NativeCaptureFeed, type CaptureFault, type CaptureStats } from './capture-feed.ts';
import { EngineClock, syncHostClock, type PerfNow } from './engine-clock.ts';
import type { AudioEvent, LatencyReport, LoopbackEstimate, NativeIpc, OpenInfo } from './ipc.ts';
import { nativeAudioRoute } from './route.ts';
import { PACKET_HEADER_BYTES } from './wire.ts';
import { NativeVoiceContext, NativeVoiceHost, type NativeGain, type VoiceHostStats } from './voice-context.ts';

/** How often the page asks the engine for its input devices while a microphone picker is on screen, ms. */
const INPUT_POLL_MS = 4000;

/** The engine's refusal of an input device it does not have (`DeviceError::InputNotFound`). */
function isInputNotFound(e: unknown): boolean {
  return e instanceof Error && e.message.startsWith('audio input device not found');
}

function isOutputNotFound(e: unknown): boolean {
  return e instanceof Error && e.message.includes('audio output device not found');
}

/** The engine's refusal of a change while a capture or loopback measurement runs. */
function isBusyRefusal(e: unknown): boolean {
  return e instanceof Error && /capture or loopback measurement is running/.test(e.message);
}

/** The most packet delays kept (about 3 hours at 512 frames per packet). */
const MAX_PACKET_DELAYS = 1_000_000;

export type InterruptionReason = 'interrupted' | 'hidden' | 'track-ended' | 'device-change';

export type { CaptureFault, CaptureStats };

export interface CaptureBudget {
  backlogVoidMs: number;
  clockRateMaxError: number;
}

/** Defaults from config/measurement-budget.json (R32). */
export const DEFAULT_CAPTURE_BUDGET: CaptureBudget = {
  backlogVoidMs: budgetJson.capture.backlogVoidMs,
  clockRateMaxError: budgetJson.calibration.clockRateMaxError,
};

/** Packet size asked of the engine, frames (512 is 10.7 ms at 48 kHz; the design allows 256 to 2048). */
export const DEFAULT_PACKET_FRAMES = 512;
/** Fade of a take's click cancel, seconds. */
export const TAKE_CANCEL_FADE_SEC = 0.005;
/** Default `checkClockRate` window, seconds. */
export const CLOCK_CHECK_SEC = 2;

export interface NativeAudioBackendOptions {
  ipc: NativeIpc;
  capabilities: PlatformCapabilities;
  /** Declared output mode, part of the route key (default speakers). */
  outputMode?: OutputMode;
  /** Linear gain of a normal click. */
  clickGain?: number;
  budget?: Partial<CaptureBudget>;
  packetFrames?: number;
  /** `performance.now()` (tests drive it by hand). */
  perfNow?: PerfNow;
  /** `audio_clock_sync` round trips at open (the shortest wins). */
  syncRounds?: number;
  /** URL of the sounds folder, ending in '/' (default `sounds/`, relative to the page like every asset). */
  soundsBase?: string;
  /** Fetch for the sample sets (default the global `fetch`; tests inject one). */
  fetchSound?: FetchLike;
}

/** Result of `checkClockRate`: the shape `WebAudioBackend` returns, with the engine's single measurement. */
export interface NativeClockRateCheck {
  ok: boolean;
  error: number | null;
  recreated: boolean;
  measured: boolean;
  diagnostics: { error: number | null; source: 'engine' | null; outcome: 'ok' | 'inconsistent'; inputDropFraction: number | null };
}

const defaultSoundFetch: FetchLike = (url) => {
  if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
  return fetch(url);
};

interface CaptureState {
  feed: NativeCaptureFeed;
  /** From the engine's reply to `audio_capture_start`; the first packet's `firstFrame` replaces it if it differs. */
  originFrame: number | null;
  /** Calibration clicks were scheduled during this capture: a void capture then makes `stopCapture` throw. */
  calibration: boolean;
}

export class NativeAudioBackend implements AudioBackend {
  readonly capabilities: PlatformCapabilities;
  /** The main thread relays every block (the engine's channel ends there). */
  readonly captureRelay = true;
  private readonly ipc: NativeIpc;
  private readonly opts: NativeAudioBackendOptions;
  private readonly budget: CaptureBudget;
  private readonly clock: EngineClock;
  private readonly perfNow: PerfNow;
  private readonly host: NativeVoiceHost;
  private readonly takeCtx: NativeVoiceContext;
  private readonly soundCtx: NativeVoiceContext;
  /** The standalone Metronome's voices: group `metronome`, which `stopSounds` and `cancelTake` never cancel. */
  private readonly beatCtx: NativeVoiceContext;
  private readonly sampler: Sampler;
  private readonly listenVoice = new ListenVoiceCache();
  /** Take clicks, and previews, lead-ins and calibration clicks: separate schedulers, so `stopSounds` cannot cancel a take. */
  private metronome!: Metronome;
  private soundMetronome!: Metronome;
  private beatMetronome!: Metronome;
  /** The Listen voice's own gain (about -12 dBFS peak); click volume is set per click. */
  private readonly listenBus: NativeGain;

  private info: OpenInfo | null = null;
  private route: AudioRouteInfo | null = null;
  private outputMode: OutputMode;
  private opened = false;
  private inputEnabled = true;
  private inputOpen = false;
  private closing = false;
  private unlocking: Promise<AudioRouteInfo> | null = null;
  /** The `unlock` in flight is opening the microphone (false: output only). */
  private unlockingInput = false;
  /** `releaseInput` ran while an `unlock` was still opening the microphone: it is released as soon as it has opened. */
  private abandonOpen = false;
  /** Bumped at every open and close: events of an older engine session are ignored. */
  private session = 0;
  private takeEndsAt = 0;
  private clockRateError: number | null = null;
  private xruns = 0;
  /** A click of the scheduled take started late (see `onLate` in the constructor). */
  private takeLate = false;
  /** The microphone chosen in the app (the engine's id of it), or null for the system default. Kept when it is gone. */
  private inputId: string | null = null;
  /** The last open asked for `inputId`, the engine did not have it, and the default opened instead. */
  private inputFellBack = false;
  /** The output the player chose (an id of `listOutputs`), or null to follow the system's default. */
  private outputId: string | null = null;
  /** The chosen output was not there at the last open: the default plays, and the choice is kept in case it returns. */
  private outputFellBack = false;
  /** The engine's own loopback measurement is running (it holds the capture reader). */
  private measuring = false;
  /** A microphone change in flight: `unlock` and `startCapture` wait for it, and `inputBusy` is true until it settles. */
  private switching: Promise<AudioRouteInfo> | null = null;

  private cap: CaptureState | null = null;
  /** The feed of the capture that ended last (its recording stays until the next capture ends). */
  private lastFeed: NativeCaptureFeed | null = null;
  /** Delivery delay of every capture packet since `resetPacketDelays`, ms (diagnostics; capped). */
  private packetDelays: number[] = [];
  /** Tail of the serialised capture and input commands (see `serial`). */
  private ops: Promise<unknown> = Promise.resolve();
  private lastStats: CaptureStats = { postedBlocks: 0, droppedBlocks: 0, maxQueueMs: 0, relay: true };

  private readonly routeCbs = new Set<(r: AudioRouteInfo, cause?: RouteChangeCause) => void>();
  private readonly latencyCbs = new Set<(r: AudioRouteInfo) => void>();
  private readonly interruptCbs = new Set<(r: InterruptionReason) => void>();
  private readonly faultCbs = new Set<(f: CaptureFault) => void>();

  constructor(opts: NativeAudioBackendOptions) {
    this.opts = opts;
    this.ipc = opts.ipc;
    this.capabilities = opts.capabilities;
    this.budget = { ...DEFAULT_CAPTURE_BUDGET, ...opts.budget };
    this.outputMode = opts.outputMode ?? 'speakers';
    this.perfNow = opts.perfNow ?? (() => performance.now());
    this.clock = new EngineClock(this.perfNow);
    this.host = new NativeVoiceHost(this.ipc, () => this.clock.now());
    // A take click the engine started late sounded at another time than the grader holds for it: the take is
    // void, by the same fault as a gap in the capture (the session voids on it).
    this.host.onLate = (_ids, group) => {
      if (group !== 'take') return;
      this.takeLate = true;
      this.cap?.feed.voidCapture();
    };
    this.takeCtx = new NativeVoiceContext(this.host, 'take');
    this.soundCtx = new NativeVoiceContext(this.host, 'sounds');
    this.beatCtx = new NativeVoiceContext(this.host, 'metronome');
    this.buildMetronomes();
    this.listenBus = this.soundCtx.createGain();
    this.listenBus.gain.value = LISTEN_BUS_GAIN;
    this.sampler = new Sampler({
      base: opts.soundsBase ?? 'sounds/',
      fetch: opts.fetchSound ?? defaultSoundFetch,
      decoder: (): Decoder | null => (this.opened ? this.soundCtx : null),
    });
  }

  // ---- unlock and session --------------------------------------------------------------------------

  unlock(): Promise<AudioRouteInfo> {
    // A microphone change in flight: the route is the new one once it has settled, so a caller never gets the old route
    // for a capture that will run on the new microphone.
    if (this.switching) return this.switching.then(() => this.unlock(), () => this.unlock());
    // Someone wants the microphone again: an open in flight that `releaseInput` abandoned is kept after all.
    if (this.inputEnabled) this.abandonOpen = false;
    if (this.unlocking) {
      // The unlock in flight is output only and this one wants the microphone: open it after that one.
      if (this.inputEnabled && !this.unlockingInput) {
        const again = (): Promise<AudioRouteInfo> => this.unlock();
        return this.unlocking.then(again, again);
      }
      return this.unlocking;
    }
    if (this.opened && (this.inputOpen || !this.inputEnabled)) return Promise.resolve(this.currentRoute());
    this.unlockingInput = this.inputEnabled;
    const p = (this.opened ? this.enableInput() : this.openEngine())
      .then((route) => (this.abandonOpen ? this.dropAbandonedInput() : route))
      .finally(() => {
        this.unlocking = null;
        this.unlockingInput = false;
      });
    this.unlocking = p;
    return p;
  }

  /** `releaseInput` ran while this unlock was opening the microphone (the Tuner closed at once): let it go again. */
  private async dropAbandonedInput(): Promise<AudioRouteInfo> {
    this.abandonOpen = false;
    if (this.opened && this.inputOpen) {
      this.inputOpen = false;
      await this.serial(() => this.ipc.releaseInput()).catch(() => undefined);
    }
    return this.currentRoute();
  }

  /** `audio_permission({ request: true })`; a denial rejects with `NotAllowedError` (the session reads `mic-denied`). */
  private async requireMicPermission(): Promise<void> {
    const perm = await this.ipc.permission({ request: true }).catch(() => 'unknown' as const);
    if (perm === 'denied') throw Object.assign(new Error('microphone permission denied'), { name: 'NotAllowedError' });
  }

  private async openEngine(): Promise<AudioRouteInfo> {
    this.closing = false;
    const wantInput = this.inputEnabled;
    if (wantInput) await this.requireMicPermission();
    if (this.cap) this.endCapture();
    // The engine drops its buffers and voices when it is reopened; so does every handle here.
    const session = ++this.session;
    this.host.newGeneration();
    this.clock.reset();
    this.takeEndsAt = 0;
    this.opened = false;
    const info = await this.openWithChosenInput(wantInput, session);
    if (session !== this.session) throw new Error('NativeAudioBackend: closed while opening');
    this.host.newGeneration(info.engineRate);
    this.info = info;
    this.clock.setAnchor(info.clock);
    const sync = await syncHostClock(() => this.ipc.clockSync(), this.perfNow, this.opts.syncRounds ?? 5);
    this.clock.setHostOffset(sync.offsetMs);
    this.clock.setAnchor({ engineSec: sync.engineSec, hostMs: sync.hostMs, rate: info.clock.rate });
    this.buildMetronomes();
    this.opened = true;
    this.inputOpen = wantInput;
    this.capabilities.outputLatencyReported = info.latency.trust !== 'C';
    return this.currentRoute();
  }

  /**
   * `audio_open` on the chosen microphone. A chosen microphone the engine no longer has opens the default instead
   * (`inputFellBack`; the choice is kept in case it returns). Any other failure is the open's own.
   */
  private async openWithChosenInput(wantInput: boolean, session: number): Promise<OpenInfo> {
    const openOn = (inputDevice: string | null, outputDevice: string | null): Promise<OpenInfo> =>
      this.ipc.open({ input: wantInput, outputMode: this.outputMode, onEvent: (e) => this.onEvent(session, e), inputDevice, outputDevice });
    // A chosen output the system no longer has (earbuds back in their case) opens the default instead; the choice is kept.
    let output = this.outputId;
    this.outputFellBack = false;
    const open = async (inputDevice: string | null): Promise<OpenInfo> => {
      try {
        return await openOn(inputDevice, output);
      } catch (e) {
        if (output === null || !isOutputNotFound(e)) throw e;
        output = null;
        this.outputFellBack = true;
        return openOn(inputDevice, null);
      }
    };
    if (this.inputId === null) return open(null);
    try {
      const info = await open(this.inputId);
      this.inputFellBack = false;
      return info;
    } catch (e) {
      if (!isInputNotFound(e)) throw e;
      this.inputFellBack = true;
      return open(null);
    }
  }

  // ---- the output the player chose -------------------------------------------------------------------

  async listOutputs(): Promise<AudioOutputDevice[]> {
    const all = await this.ipc.outputDevices();
    return all.map((d) => ({ id: d.id, label: d.name, isDefault: d.isDefault, bluetooth: d.transport === 'bluetooth' }));
  }

  /**
   * The engine opens its output once, at `audio_open`, so an open engine is closed here and the next `unlock` opens the
   * chosen device (engine time, voices and buffers start again, as after any close). The output device is part of the
   * route key, so each output keeps its own calibration.
   */
  async chooseOutput(id: string | null): Promise<boolean> {
    if (this.inputBusy()) throw new Error('NativeAudioBackend: the output cannot change while a take or a calibration run is capturing');
    if (id === this.outputId && !this.outputFellBack) return false;
    this.outputId = id;
    this.outputFellBack = false;
    if (!this.opened) return false;
    await this.close();
    return true;
  }

  outputChoice(): { id: string | null; fellBack: boolean } {
    return { id: this.outputId, fellBack: this.outputFellBack };
  }

  /** The engine is open without its input: `audio_set_input` opens it. Voices, buffers and engine time are untouched. */
  private async enableInput(): Promise<AudioRouteInfo> {
    await this.requireMicPermission();
    const session = this.session;
    const info = await this.serial(async () => {
      try {
        return await this.ipc.setInput({ enabled: true });
      } catch (e) {
        // The engine still holds a choice that has since gone: take the default, once.
        if (!isInputNotFound(e) || this.inputId === null) throw e;
        this.inputFellBack = true;
        await this.ipc.setInputDevice({ device: null });
        return this.ipc.setInput({ enabled: true });
      }
    });
    if (session !== this.session || !this.opened) throw new Error('NativeAudioBackend: closed while opening the input');
    this.takeInfo(info);
    this.inputOpen = true;
    return this.currentRoute();
  }

  /** Adopts the engine's reply to `audio_set_input`: route, buffer sizes and latency of the stream set, and a fresh clock anchor. */
  private takeInfo(info: OpenInfo): void {
    this.info = info;
    this.clock.setAnchor(info.clock);
    this.capabilities.outputLatencyReported = info.latency.trust !== 'C';
  }

  /**
   * Runs `fn` after every earlier serialised command has settled (whether it succeeded or not). A rejection reaches
   * only this call's caller.
   */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.ops.then(fn, fn);
    this.ops = p.catch(() => undefined);
    return p;
  }

  /** Fresh schedulers (and click buffers at the engine's rate) for each engine session, as the web builds them per graph. */
  private buildMetronomes(): void {
    const mo = this.opts.clickGain !== undefined ? { clickGain: this.opts.clickGain } : {};
    this.metronome = new Metronome(this.takeCtx, null, mo);
    this.soundMetronome = new Metronome(this.soundCtx, null, mo);
    this.beatMetronome = new Metronome(this.beatCtx, null, mo);
    // The accent recipe of the new sounds follows the declared output (06 section 9.5): offbeat recipe on speakers.
    this.metronome.setOutputMode(this.outputMode);
    this.soundMetronome.setOutputMode(this.outputMode);
    this.beatMetronome.setOutputMode(this.outputMode);
  }

  private currentRoute(): AudioRouteInfo {
    const info = this.info as OpenInfo;
    this.route = nativeAudioRoute(info, this.outputMode, this.capabilities.osFamily);
    return this.route;
  }

  /** Practise without listening (R13): with input off, `unlock` opens the output only. Takes effect at the next `unlock`. */
  setInputEnabled(on: boolean): void {
    this.inputEnabled = on;
  }

  // ---- the microphone the player chose ----------------------------------------------------------------

  async listInputs(): Promise<AudioInputDevice[]> {
    const all = await this.ipc.inputDevices();
    return all.map((d) => ({ id: d.id, label: d.name, isDefault: d.isDefault }));
  }

  /**
   * Identity is the engine's device id, not the name: two microphones of one make share a name and not an id, and the
   * route key (which holds the id) tells them apart. With the engine open the input is reopened on the new device
   * (`audio_set_input_device`; the output, engine time, buffers and voices go on) and the route change is reported as
   * `chosen`; with it closed the choice goes to the next `audio_open`.
   */
  async chooseInput(id: string | null): Promise<AudioRouteInfo | null> {
    if (this.inputBusy()) throw new Error('NativeAudioBackend: the microphone cannot change while a take or a calibration run is capturing');
    if (!this.opened) {
      this.inputId = id;
      this.inputFellBack = false;
      return null;
    }
    const switching = this.switchInput(id);
    this.switching = switching;
    try {
      return await switching;
    } finally {
      if (this.switching === switching) this.switching = null;
    }
  }

  private async switchInput(id: string | null): Promise<AudioRouteInfo> {
    const session = this.session;
    let info: OpenInfo;
    try {
      info = await this.serial(() => this.ipc.setInputDevice({ device: id }));
    } catch (e) {
      // Not found or busy: the engine changed nothing. Anything else may have left the engine without its input (the old
      // device did not reopen): the next `unlock` opens it again, and the caller is told the microphone is not in use.
      if (session === this.session && this.opened && !isInputNotFound(e) && !isBusyRefusal(e)) {
        this.inputOpen = false;
        throw Object.assign(new Error(`NativeAudioBackend: the microphone stopped while changing it (${e instanceof Error ? e.message : String(e)})`), { name: 'InputLostError' });
      }
      throw e;
    }
    if (session !== this.session || !this.opened) throw new Error('NativeAudioBackend: closed while changing the microphone');
    this.inputId = id;
    this.inputFellBack = false;
    const before = this.route?.routeKey;
    this.takeInfo(info);
    const next = this.currentRoute();
    if (next.routeKey !== before) {
      this.routeCbs.forEach((cb) => cb(next, 'chosen'));
      this.latencyCbs.forEach((cb) => cb(next));
    }
    return next;
  }

  inputChoice(): { id: string | null; fellBack: boolean } {
    return { id: this.inputId, fellBack: this.inputFellBack };
  }

  inputBusy(): boolean {
    return this.cap !== null || this.measuring || this.switching !== null;
  }

  /** The engine sends no event when a device is plugged in or out, so the page asks again every few seconds while someone listens. */
  onInputsChange(cb: () => void): () => void {
    let last: string | null = null;
    let busy = false;
    const timer = setInterval(() => {
      if (busy || this.inputBusy()) return;
      busy = true;
      this.ipc
        .inputDevices()
        .then((list) => {
          const now = JSON.stringify(list);
          if (last !== null && now !== last) cb();
          last = now;
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    }, INPUT_POLL_MS);
    return () => clearInterval(timer);
  }

  /** The player's declared output mode changes the route key (W7). */
  setOutputMode(mode: OutputMode): void {
    this.outputMode = mode;
    this.metronome.setOutputMode(mode);
    this.soundMetronome.setOutputMode(mode);
    this.beatMetronome.setOutputMode(mode);
    if (!this.info || !this.route) return;
    const before = this.route.routeKey;
    const next = this.currentRoute();
    // The player declared it in the app: no device changed, and the calibration of the other mode is still right for it.
    if (next.routeKey !== before) this.routeCbs.forEach((cb) => cb(next, 'chosen'));
  }

  async permissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
    try {
      return await this.ipc.permission({ request: false });
    } catch {
      return 'unknown';
    }
  }

  /**
   * Stops capture and releases the microphone, keeping the output (core/platform `releaseInput`). The next `unlock`
   * opens the input again (`audio_set_input`, no new engine session). An `unlock` still opening the microphone
   * releases it as soon as it has opened.
   */
  releaseInput(): void {
    if (this.cap) this.endCapture();
    if (this.unlocking && this.unlockingInput) this.abandonOpen = true;
    this.inputOpen = false;
    void this.serial(() => this.ipc.releaseInput()).catch(() => undefined);
  }

  /**
   * Stops capture and opens the input stream afresh (test clock and diagnostics). Engine time continues; with the
   * input already open it is closed and opened again, so a device that restarts its source does so.
   */
  async reopenInput(): Promise<AudioRouteInfo> {
    if (this.cap) this.endCapture();
    this.inputEnabled = true;
    if (this.opened && this.inputOpen) {
      this.inputOpen = false;
      await this.serial(() => this.ipc.releaseInput());
    }
    return this.unlock();
  }

  /** Closes the engine: stops capture, forgets voices and buffers (leaving practice, page hide, idle; W2). */
  async close(): Promise<void> {
    this.closing = true;
    this.session++;
    this.endCapture();
    this.takeEndsAt = 0;
    this.takeCtx.cancelGroupLocal();
    this.soundCtx.cancelGroupLocal();
    this.beatCtx.cancelGroupLocal();
    this.metronome.cancel();
    this.soundMetronome.cancel();
    this.beatMetronome.cancel();
    this.host.newGeneration();
    this.clock.reset();
    this.opened = false;
    this.inputOpen = false;
    this.route = null;
    this.info = null;
    await this.ipc.close().catch(() => undefined);
  }

  // ---- events --------------------------------------------------------------------------------------

  private onEvent(session: number, e: AudioEvent): void {
    if (session !== this.session) return;
    switch (e.type) {
      case 'clock':
        this.clock.setAnchor(e.anchor);
        break;
      case 'route': {
        if (!this.info) break;
        this.info = { ...this.info, route: e.route, latency: e.latency, engineRate: e.engineRate };
        this.capabilities.outputLatencyReported = e.latency.trust !== 'C';
        const before = this.route?.routeKey;
        const next = this.currentRoute();
        // The key holds the OS device ids: the key left behind still names its own devices (`identified`).
        if (next.routeKey !== before) this.routeCbs.forEach((cb) => cb(next, 'identified'));
        // Every route event, whether or not the key moved: the latency report may have (the stale guard, AUDIO-DESIGN section 5).
        this.latencyCbs.forEach((cb) => cb(next));
        // W7: a device change while capturing voids the take, whatever the new key.
        if (this.cap) this.fireInterruption('device-change');
        break;
      }
      case 'interruption':
        this.fireInterruption(e.reason);
        break;
      case 'ended':
        this.host.voicesEnded(e.ids);
        break;
      case 'late':
        this.host.voicesLate(e.ids);
        break;
      case 'rejected':
        this.host.voicesRejected(e.ids);
        this.host.voicesEnded(e.ids);
        break;
      case 'xrun':
        this.xruns += e.count;
        // Frames were lost or a stream slipped against its clock: what is being captured cannot be placed.
        this.cap?.feed.voidCapture();
        break;
    }
  }

  onRouteChange(cb: (r: AudioRouteInfo, cause?: RouteChangeCause) => void): () => void {
    this.routeCbs.add(cb);
    return () => void this.routeCbs.delete(cb);
  }

  /** Called on every engine route event (after the key and the latency report are updated), also when the key did not change. */
  onLatency(cb: (r: AudioRouteInfo) => void): () => void {
    this.latencyCbs.add(cb);
    return () => void this.latencyCbs.delete(cb);
  }

  onInterruption(cb: (reason: InterruptionReason) => void): () => void {
    this.interruptCbs.add(cb);
    return () => void this.interruptCbs.delete(cb);
  }

  private fireInterruption(reason: InterruptionReason): void {
    if (this.closing) return;
    this.interruptCbs.forEach((cb) => cb(reason));
  }

  onCaptureFault(cb: (f: CaptureFault) => void): () => void {
    this.faultCbs.add(cb);
    return () => void this.faultCbs.delete(cb);
  }

  // ---- clocks --------------------------------------------------------------------------------------

  now(): ClockSeconds {
    return this.clock.now() as ClockSeconds;
  }

  audibleNow(): ClockSeconds {
    return (this.clock.now() - (this.info?.latency.outputSec ?? 0)) as ClockSeconds;
  }

  /** Engine time of the first captured frame of the current capture, or null. */
  captureOrigin(): ClockSeconds | null {
    const cap = this.cap;
    const frame = cap?.feed.originFrame ?? cap?.originFrame ?? null;
    if (!this.info || frame === null) return null;
    return (frame / this.info.engineRate) as ClockSeconds;
  }

  /** Engine seconds per host second, the last anchor's (diagnostics). */
  clockRate(): number {
    return this.clock.rate;
  }

  // ---- metronome (W9, W10) -------------------------------------------------------------------------

  async scheduleTake(p: TakeSchedule): Promise<{ t0: ClockSeconds; clicks: ClickSpec[] }> {
    this.requireOpen();
    this.takeLate = false;
    const r = this.metronome.scheduleTake(p);
    this.takeEndsAt = Math.max(0, ...r.clicks.map((c) => c.t)) + 0.1;
    try {
      await this.takeCtx.flush();
    } catch (e) {
      // A take whose clicks the engine did not take is not scheduled: leave nothing half-scheduled behind.
      this.cancelTake();
      throw e;
    }
    return r;
  }

  cancelTake(): void {
    this.takeEndsAt = 0;
    void this.takeCtx.cancelGroup(TAKE_CANCEL_FADE_SEC);
    this.metronome.cancel();
  }

  async playCalibrationClicks(times: ClockSeconds[], timbre: ClickTimbre): Promise<void> {
    this.requireOpen();
    this.soundMetronome.scheduleClicks(times, timbre);
    if (this.cap) this.cap.calibration = true;
    await this.soundCtx.flush();
  }

  async playTone(hz: number, durSec: number, at: ClockSeconds): Promise<void> {
    this.requireOpen();
    this.requireIdle();
    const rate = this.host.engineRate;
    const src = this.soundCtx.createBufferSource();
    src.buffer = this.soundCtx.bufferFor(renderTone(hz, durSec, rate, 0.5), rate, true);
    src.start(at);
    await this.soundCtx.flush();
  }

  /**
   * Listen and every other note the app plays, on the Listen bus: sampled when `opts.sound` is loaded, else the
   * pre-rendered additive tone (a set that is not loaded yet starts loading for the next call). Same branches as the web
   * backend.
   */
  async playNotes(notes: readonly PlayNote[], opts: PlayNotesOptions): Promise<void> {
    this.requireOpen();
    this.requireIdle();
    const origin = opts.at ?? (this.now() as ClockSeconds);
    const peak = Math.min(1, Math.max(0, opts.peak));
    const set = opts.sound !== undefined ? this.sampler.ready(opts.sound) : null;
    if (opts.sound !== undefined && !set) void this.sampler.prepare(opts.sound);
    if (set) {
      const run = notes.filter((n) => n.hz > 0 && n.durSec > 0).map((n) => ({ midi: midiOfHz(n.hz), when: origin + n.startSec, durSec: n.durSec }));
      playSampledNotes(this.soundCtx, this.listenBus, set, run, {
        gain: peak * SAMPLE_GAIN,
        ...(opts.attackSec !== undefined ? { attackSec: opts.attackSec } : {}),
      });
      await this.soundCtx.flush();
      return;
    }
    const rate = this.host.engineRate;
    for (const n of notes) {
      const src = this.soundCtx.createBufferSource();
      src.buffer = this.soundCtx.bufferFor(this.listenVoice.get(n.hz, n.durSec, rate, peak), rate);
      src.connect(this.listenBus);
      src.start(origin + n.startSec);
    }
    await this.soundCtx.flush();
  }

  /** The microphone signal of the running capture, else of the one that ended last. */
  takeRecording(): TakeRecording | null {
    const r = (this.cap?.feed ?? this.lastFeed)?.recording() ?? null;
    return r ? { sampleRate: r.sampleRate, startT: (r.firstFrame / r.sampleRate) as ClockSeconds, samples: r.samples } : null;
  }

  /** The player's recording, at the level it was stored with (not through the Listen bus, which is 12 dB down). */
  async playRecording(r: Pick<TakeRecording, 'sampleRate' | 'samples'>, o: { at: ClockSeconds; offsetSec: number; rate: number }): Promise<void> {
    this.requireOpen();
    this.requireIdle();
    const src = this.soundCtx.createBufferSource();
    src.buffer = this.soundCtx.bufferFor(r.samples, r.sampleRate);
    src.playbackRate.value = o.rate;
    src.start(o.at, Math.max(0, o.offsetSec));
    await this.soundCtx.flush();
  }

  /** Starts loading a sample set. Needs the engine open (it decodes there); before that the answer is `fallback`. */
  prepareSound(id: SoundSetId): Promise<'ready' | 'fallback'> {
    return this.sampler.prepare(id);
  }

  /** Where a set's load stands (diagnostics and tests). */
  soundState(id: SoundSetId): ReturnType<Sampler['state']> {
    return this.sampler.state(id);
  }

  /** Previews and lead-ins through the metronome's click recipes, on a scheduler a take never shares. */
  async playClicks(times: ClockSeconds[], sound: MetronomeSound, accents: boolean[]): Promise<void> {
    this.requireOpen();
    this.requireIdle();
    this.soundMetronome.playClicks(times, sound, accents, CALIBRATION_ACCENT_DB);
    await this.soundCtx.flush();
  }

  /**
   * Cancels everything from playNotes, playClicks, playTone and playCalibrationClicks at once; a running take and the
   * standalone Metronome's clicks are not touched.
   */
  stopSounds(): void {
    void this.soundCtx.cancelGroup(CUT_FADE_SEC);
    this.soundMetronome.cancel();
  }

  /** The standalone Metronome's clicks: engine group `metronome`, which only `stopMetronomeClicks` cancels. */
  async playMetronomeClicks(times: ClockSeconds[], sound: MetronomeSound, accents: boolean[]): Promise<void> {
    this.requireOpen();
    this.requireIdle();
    this.beatMetronome.playBeatClicks(times, sound, accents, METRONOME_BELL_DB);
    await this.beatCtx.flush();
  }

  stopMetronomeClicks(): void {
    void this.beatCtx.cancelGroup(CUT_FADE_SEC);
    this.beatMetronome.cancel();
  }

  /** Sounds never overlap a take: the microphone would hear them (05 §9.1). */
  private requireIdle(): void {
    if (this.takeEndsAt > 0 && this.clock.now() < this.takeEndsAt) throw new Error('NativeAudioBackend: a take is scheduled; no sound may start');
  }

  private requireOpen(): void {
    if (!this.opened) throw new Error('NativeAudioBackend: call unlock() first');
  }

  /** Clicks scheduled since unlock (diagnostics and tests). */
  clickHistory(): readonly { t: number; accent: boolean; timbre: ClickTimbre }[] {
    return this.metronome.history;
  }

  /** Voice counters of the engine session: late, rejected, uploads, schedule calls (diagnostics). */
  voiceStats(): Readonly<VoiceHostStats> & { xruns: number } {
    return { ...this.host.stats, xruns: this.xruns };
  }

  // ---- capture (01 §7.2, section 3) ----------------------------------------------------------------

  async startCapture(sink: MessagePortLike | ((m: WorkerMessage) => void)): Promise<void> {
    this.requireOpen();
    if (this.switching) {
      await this.switching.catch(() => undefined);
      this.requireOpen();
    }
    // The engine outlives the microphone: without one there is nothing to capture (as the web backend refuses).
    if (!this.inputOpen) throw new Error('NativeAudioBackend: the microphone is not open; call unlock() first');
    if (this.cap) this.endCapture();
    const info = this.info as OpenInfo;
    const feed = new NativeCaptureFeed({
      engineRate: info.engineRate,
      sink,
      now: () => this.clock.now(),
      backlogVoidMs: this.budget.backlogVoidMs,
      onFault: (f) => this.faultCbs.forEach((cb) => cb(f)),
    });
    const cap: CaptureState = { feed, originFrame: null, calibration: false };
    this.cap = cap;
    // A click of the take still to be played was already started late before this capture began.
    if (this.takeLate && this.clock.now() < this.takeEndsAt) feed.voidCapture();
    try {
      const r = await this.serial(() => this.ipc.captureStart({ packetFrames: this.opts.packetFrames ?? DEFAULT_PACKET_FRAMES, onPacket: (b) => this.onPacket(feed, b) }));
      cap.originFrame = r.originFrame;
    } catch (e) {
      if (this.cap === cap) this.cap = null;
      feed.stop();
      throw e;
    }
  }

  private onPacket(feed: NativeCaptureFeed, buf: ArrayBuffer): void {
    if (this.packetDelays.length < MAX_PACKET_DELAYS && buf.byteLength >= PACKET_HEADER_BYTES && this.info) {
      const v = new DataView(buf);
      const endSec = (v.getFloat64(8, true) + v.getUint32(16, true)) / this.info.engineRate;
      this.packetDelays.push((this.clock.now() - endSec) * 1000);
    }
    feed.push(buf);
  }

  /**
   * Delivery delay of each capture packet since the last reset: the engine clock at its arrival here minus the engine
   * time of its last frame, ms (diagnostics: the engine's input buffer, its poll period, the channel and the main
   * thread, plus the clock's own error of about 1 ms).
   */
  packetDelaysMs(): readonly number[] {
    return this.packetDelays;
  }

  resetPacketDelays(): void {
    this.packetDelays = [];
  }

  /**
   * Ends the capture. A calibration run does not listen for capture faults; it only calls this. A capture whose
   * frame stamps the engine withdrew (gap, drift, clock step, xrun) must not become a calibration, so for a
   * capture in which calibration clicks were scheduled this throws when the capture is void, and the run fails.
   */
  stopCapture(): void {
    const cap = this.endCapture();
    if (cap?.calibration && cap.feed.voided) throw new Error('NativeAudioBackend: the calibration capture was interrupted (frames lost or a stream clock slipped); run it again');
  }

  private endCapture(): CaptureState | null {
    const cap = this.cap;
    if (!cap) return null;
    this.cap = null;
    this.lastFeed = cap.feed;
    this.lastStats = cap.feed.stop();
    const stats = this.lastStats;
    // After a capture start still in flight and before the next start or input switch: the engine refuses them while a capture runs.
    void this.serial(() => this.ipc.captureStop())
      .then((r) => {
        // Frames the engine dropped before they reached the feed count as dropped blocks too.
        if (this.lastStats === stats) this.lastStats = { ...stats, droppedBlocks: Math.max(stats.droppedBlocks, Math.ceil(r.droppedFrames / 256)) };
      })
      .catch(() => undefined);
    return cap;
  }

  /** Counters of the current capture, or of the last one after `stopCapture` (AudioEnv.droppedBlocks, maxQueueMs). */
  captureStats(): CaptureStats {
    return this.cap ? this.cap.feed.stats() : { ...this.lastStats };
  }

  // ---- clock checks and latency (01 §7.8, section 5) -----------------------------------------------

  /** `AudioBackend.measureClockRate`: the engine's check as frames per wall second; NaN when it could not measure. */
  async measureClockRate(durSec: number): Promise<{ framesPerSec: number; expected: number }> {
    const r = await this.ipc.clockCheck({ durSec });
    this.clockRateError = r.error;
    return { framesPerSec: r.error === null ? NaN : r.expected * (1 + r.error), expected: r.expected };
  }

  /**
   * The clock-rate check: an error above `clockRateMaxError` fails (`ok: false`); a clock that could not be measured is
   * `ok` with `error: null`. Nothing is recreated on native.
   */
  async checkClockRate(durSec: number = CLOCK_CHECK_SEC): Promise<NativeClockRateCheck> {
    this.requireOpen();
    const r = await this.ipc.clockCheck({ durSec });
    this.clockRateError = r.error;
    return {
      ok: r.error === null || Math.abs(r.error) <= this.budget.clockRateMaxError,
      error: r.error,
      recreated: false,
      measured: r.error !== null,
      diagnostics: { error: r.error, source: r.error === null ? null : 'engine', outcome: r.consistent ? 'ok' : 'inconsistent', inputDropFraction: null },
    };
  }

  /** The engine's latency report of the open session (parts, trust), or null before `unlock`. */
  latencyReport(): LatencyReport | null {
    return this.info?.latency ?? null;
  }

  /** The engine's own loopback measurement (8 clicks, about 2 s). It is a cross-check and writes no calibration. */
  async measureLoopback(): Promise<LoopbackEstimate> {
    this.requireOpen();
    this.requireIdle();
    this.measuring = true;
    try {
      return await this.ipc.measureLoopback({ clicks: 8, timbre: 'tick' });
    } finally {
      this.measuring = false;
    }
  }

  audioInfo(): { contextSampleRate: number; contextRecreated: boolean; audioSessionType: string | null; clockRateError: number | null } {
    return {
      contextSampleRate: this.info?.engineRate ?? 0,
      contextRecreated: false,
      audioSessionType: this.info?.sessionType ?? null,
      clockRateError: this.clockRateError,
    };
  }
}
