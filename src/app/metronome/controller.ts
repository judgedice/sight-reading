/**
 * The standalone metronome's engine. It owns no scheduler of its own: it tops up a short window of beats ahead of the
 * audio clock and hands each batch to the shared click scheduler (`AudioBackend.playClicks`, through `deps.play`), so
 * the clicks and their sounds are the ones a try uses. The timer only wakes it to top up; every click's time comes from
 * the audio clock, so a late wake-up moves nothing that is already scheduled.
 */
import type { KeyValue } from '../../core/platform.ts';
import type { JsonValue } from '../../core/types.ts';
import { BEATS_OPTIONS, clampBpm, DEFAULT_BEATS, DEFAULT_BPM, parsePrefs, type TempoRange } from './model.ts';

/** How far ahead of the audio clock beats are scheduled, seconds. Short, so a tempo change is heard within a beat. */
export const LOOKAHEAD_SEC = 0.25;
/** The first click after Start, seconds after the audio clock. */
export const START_LEAD_SEC = 0.08;
/** How often the engine tops up, ms. */
export const TICK_MS = 40;

export interface MetronomeDeps {
  /** The audio clock, seconds. */
  now(): number;
  /** Opens audio for sound. Called synchronously from the Start press (a gesture). */
  unlock(): Promise<void>;
  /** Schedules clicks at audio-clock times, in the player's click sound and output settings. */
  play(times: number[], accents: boolean[]): Promise<void>;
  /** Drops clicks scheduled but not yet sounded. */
  cancel(): void;
  /** True during a count-in and a try. */
  busy(): boolean;
  onBusyChange(cb: () => void): () => void;
  kv: Pick<KeyValue, 'get' | 'set'>;
  kvKey: string;
  range: TempoRange;
  /** The accent choice before the player has made one. */
  defaultAccent(): boolean;
  /** Calls `fn` every `ms` until the returned function is called. */
  every(fn: () => void, ms: number): () => void;
}

export interface MetronomeSnapshot {
  running: boolean;
  bpm: number;
  beatsPerBar: number;
  accent: boolean;
  /** The beat now sounding, 0 for beat one; null before the first click and when stopped. */
  beat: number | null;
  /** Counts clicks, so a repeat of the same beat number still pulses. */
  pulse: number;
  busy: boolean;
  /** Start failed (audio would not open or the scheduler refused). */
  failed: boolean;
  range: TempoRange;
}

export class MetronomeController {
  private snap: MetronomeSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly offBusy: () => void;
  private stopTimer: (() => void) | null = null;
  private gen = 0;
  private nextT = 0;
  private pos = 0;
  private scheduled: { t: number; pos: number }[] = [];
  private touched = false;
  private disposed = false;

  constructor(private readonly deps: MetronomeDeps) {
    this.snap = {
      running: false,
      bpm: clampBpm(DEFAULT_BPM, deps.range),
      beatsPerBar: DEFAULT_BEATS,
      accent: deps.defaultAccent(),
      beat: null,
      pulse: 0,
      busy: deps.busy(),
      failed: false,
      range: deps.range,
    };
    this.offBusy = deps.onBusyChange(() => this.onBusy());
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };
  getSnapshot = (): MetronomeSnapshot => this.snap;

  /** Reads the saved choices. A choice made before this returns wins. */
  async load(): Promise<void> {
    let v: JsonValue | undefined;
    try {
      v = await this.deps.kv.get(this.deps.kvKey);
    } catch {
      return;
    }
    const p = parsePrefs(v, this.deps.range);
    if (!p || this.touched || this.disposed) return;
    this.set(p);
  }

  /** Start now. Call from the press itself: audio is opened inside the gesture. */
  start(): void {
    if (this.snap.running || this.snap.busy || this.disposed) return;
    const gen = ++this.gen;
    let unlocked: Promise<void>;
    try {
      unlocked = this.deps.unlock();
    } catch (e) {
      unlocked = Promise.reject(e);
    }
    this.set({ running: true, failed: false, beat: null });
    unlocked.then(
      () => {
        if (gen !== this.gen || !this.snap.running) return;
        this.nextT = this.deps.now() + START_LEAD_SEC;
        this.pos = 0;
        this.scheduled = [];
        this.stopTimer = this.deps.every(() => this.tick(), TICK_MS);
        this.tick();
      },
      () => {
        if (gen === this.gen) this.halt(true);
      },
    );
  }

  /** Stop and drop the clicks not yet sounded. Never restarts by itself. */
  stop(): void {
    if (!this.snap.running) return;
    this.halt(false);
  }

  toggle(): void {
    if (this.snap.running) this.stop();
    else this.start();
  }

  setBpm(v: number): void {
    if (!Number.isFinite(v)) return;
    this.change({ bpm: clampBpm(v, this.deps.range) });
  }
  setBeatsPerBar(n: number): void {
    if (BEATS_OPTIONS.includes(n)) this.change({ beatsPerBar: n });
  }
  setAccent(on: boolean): void {
    this.change({ accent: on });
  }

  /**
   * Something else cancelled the scheduled clicks (any `stopSounds`, for example the Tuner letting go of the
   * microphone). Goes back to the first beat that had not sounded yet and schedules it again, so the grid holds.
   */
  resync(): void {
    if (!this.snap.running || !this.stopTimer) return;
    const now = this.deps.now();
    const next = this.scheduled.find((b) => b.t > now + 0.005);
    if (next) {
      this.nextT = next.t;
      this.pos = next.pos;
      this.scheduled = this.scheduled.filter((b) => b.t <= now + 0.005);
    }
    this.tick();
  }

  dispose(): void {
    this.disposed = true;
    this.offBusy();
    if (this.snap.running) this.halt(false);
    this.listeners.clear();
  }

  /** One top-up: show the beat now sounding, then schedule every beat inside the window. Public for tests. */
  tick(): void {
    if (!this.snap.running || !this.stopTimer) return;
    const now = this.deps.now();
    let sounding: { t: number; pos: number } | null = null;
    for (const b of this.scheduled) if (b.t <= now) sounding = b;
    this.scheduled = this.scheduled.filter((b) => b.t > now - 1);
    if (sounding && (this.snap.beat !== sounding.pos || this.lastShown !== sounding.t)) {
      this.lastShown = sounding.t;
      this.set({ beat: sounding.pos, pulse: this.snap.pulse + 1 });
    }
    const times: number[] = [];
    const accents: boolean[] = [];
    // A stalled page can leave the next beat in the past: skip past beats, keeping the bar position.
    while (this.nextT < now) this.advance();
    while (this.nextT < now + LOOKAHEAD_SEC) {
      times.push(this.nextT);
      accents.push(this.snap.accent && this.pos === 0);
      this.scheduled.push({ t: this.nextT, pos: this.pos });
      this.advance();
    }
    if (times.length === 0) return;
    const gen = this.gen;
    const fail = (): void => {
      if (gen === this.gen && this.snap.running) this.halt(true);
    };
    try {
      this.deps.play(times, accents).catch(fail);
    } catch {
      fail();
    }
  }

  private lastShown = -1;

  private advance(): void {
    this.nextT += 60 / this.snap.bpm;
    this.pos = (this.pos + 1) % this.snap.beatsPerBar;
  }

  private halt(failed: boolean): void {
    this.gen++;
    this.stopTimer?.();
    this.stopTimer = null;
    this.scheduled = [];
    this.lastShown = -1;
    try {
      this.deps.cancel();
    } catch {
      // Nothing to cancel.
    }
    this.set({ running: false, beat: null, failed });
  }

  private onBusy(): void {
    const busy = this.deps.busy();
    if (busy && this.snap.running) this.halt(false);
    if (busy !== this.snap.busy) this.set({ busy });
  }

  private change(p: Partial<MetronomeSnapshot>): void {
    this.touched = true;
    if (p.beatsPerBar !== undefined) this.pos %= p.beatsPerBar;
    this.set(p);
    const { bpm, beatsPerBar, accent } = this.snap;
    this.deps.kv.set(this.deps.kvKey, { bpm, beatsPerBar, accent }).catch(() => undefined);
  }

  private set(p: Partial<MetronomeSnapshot>): void {
    this.snap = { ...this.snap, ...p };
    for (const l of [...this.listeners]) l();
  }
}
