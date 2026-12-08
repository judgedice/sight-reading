/**
 * The standalone metronome's engine. It tops up a short window of beats ahead of the audio clock and hands each batch
 * to the backend's Metronome scheduler (`AudioBackend.playMetronomeClicks`, through `deps.play`): the backend plays
 * the Metronome's own Tick and Bell (not a try's click sounds), on a scheduler of their own, so no other feature's Stop drops a beat and this one's Stop cuts
 * no other sound. The timer only wakes it to top up; every click's time comes from the audio clock, so a late wake-up
 * moves nothing that is already scheduled.
 *
 * A hidden page throttles timers to about one a second. Where the platform keeps playing sound in the background
 * (`runsHidden`), the window is `HIDDEN_LOOKAHEAD_SEC` long while hidden, so the time stays steady; where it does not,
 * the engine stops cleanly when the page is hidden. It never restarts by itself.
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
/**
 * The window while the page is hidden, seconds: browsers and webviews wake a hidden page's timers about once a
 * second (sometimes later), so the beats of several wake-ups are always scheduled.
 */
export const HIDDEN_LOOKAHEAD_SEC = 4;
/** The audio clock fell back by more than this, seconds: audio was closed and opened again, its clock starts anew. */
const CLOCK_RESET_SEC = 0.5;
/** Top-ups in a row with the audio clock standing still before the engine gives up (the output was suspended). */
export const STALL_TICKS = 50;
/**
 * Top-ups (about a second of them) through which the scheduler may go on refusing, once the click has been running,
 * before the engine gives up. A short refusal is the audio being replaced under it (the browser builds a new context
 * when a microphone opens at another sample rate): the same beats are tried again at the next top-up.
 */
export const REFUSAL_TICKS = 25;

/** Why the Metronome is unavailable: a count-in or a try, or the app listening for a timing check. */
export type MetronomeBusyReason = 'try' | 'listening';

export interface MetronomeDeps {
  /** The audio clock, seconds. */
  now(): number;
  /** Opens audio for sound. Called synchronously from the Start press (a gesture). */
  unlock(): Promise<void>;
  /** Schedules clicks at audio-clock times, in the player's click sound and output settings. */
  play(times: number[], accents: boolean[]): Promise<void>;
  /** Drops this engine's clicks scheduled but not yet sounded, and nothing else. */
  cancel(): void;
  /** True during a count-in and a try, and during a timing check. */
  busy(): boolean;
  /** Which of the two, for the button's label (default `try`). */
  busyReason?(): MetronomeBusyReason;
  onBusyChange(cb: () => void): () => void;
  /** True while the page is hidden. Absent: never. */
  hidden?(): boolean;
  /** Calls `cb` whenever `hidden()` may have changed. */
  onHiddenChange?(cb: () => void): () => void;
  /** The platform keeps playing sound while the page is hidden (default true; false on iPhone and iPad). */
  runsHidden?: boolean;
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
  /** Why, while `busy`; null otherwise. */
  busyReason: MetronomeBusyReason | null;
  /** Start failed (audio would not open or the scheduler refused). */
  failed: boolean;
  range: TempoRange;
}

export class MetronomeController {
  private snap: MetronomeSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly offBusy: () => void;
  private readonly offHidden: () => void;
  /** The audio clock at the last top-up, and how many top-ups in a row it has stood still. */
  private lastNow: number | null = null;
  private stalls = 0;
  /** A batch has been accepted since Start: a later refusal is the audio going away, not a failed start. */
  private sounded = false;
  /** Top-ups since Start, and the one at which the scheduler began refusing (null: it is not refusing). */
  private ticks = 0;
  private refusedAt: number | null = null;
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
      busyReason: deps.busy() ? (deps.busyReason?.() ?? 'try') : null,
      failed: false,
      range: deps.range,
    };
    this.offBusy = deps.onBusyChange(() => this.onBusy());
    this.offHidden = deps.onHiddenChange?.(() => this.onHidden()) ?? (() => undefined);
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
        this.lastNow = null;
        this.stalls = 0;
        this.sounded = false;
        this.ticks = 0;
        this.refusedAt = null;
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

  dispose(): void {
    this.disposed = true;
    this.offBusy();
    this.offHidden();
    if (this.snap.running) this.halt(false);
    this.listeners.clear();
  }

  /** One top-up: show the beat now sounding, then schedule every beat inside the window. Public for tests. */
  tick(): void {
    if (!this.snap.running || !this.stopTimer) return;
    const now = this.deps.now();
    const last = this.lastNow;
    this.lastNow = now;
    if (last !== null && now < last - CLOCK_RESET_SEC) {
      // Audio was closed and opened again (a new context): its clock starts anew and the scheduled clicks went with
      // the old one. Pick the bar up where it was, on the new clock.
      this.scheduled = [];
      this.nextT = now + START_LEAD_SEC;
    }
    // The clock stands still: the output was suspended under the engine. Stop cleanly, not with an error.
    this.stalls = last !== null && now === last ? this.stalls + 1 : 0;
    this.ticks++;
    if (this.stalls >= STALL_TICKS || (this.refusedAt !== null && this.ticks - this.refusedAt >= REFUSAL_TICKS)) {
      this.halt(false);
      return;
    }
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
    const window = this.deps.hidden?.() ? HIDDEN_LOOKAHEAD_SEC : LOOKAHEAD_SEC;
    while (this.nextT < now + window) {
      times.push(this.nextT);
      accents.push(this.snap.accent && this.pos === 0);
      this.scheduled.push({ t: this.nextT, pos: this.pos });
      this.advance();
    }
    if (times.length === 0) return;
    const gen = this.gen;
    const first = this.scheduled[this.scheduled.length - times.length] as { t: number; pos: number };
    const batchEnd = this.nextT;
    // "The click couldn't start" is for a start that failed. Once it has run, a refusal means the audio went away:
    // for a moment (it is being replaced: these beats are tried again at the next top-up, and the grid holds if
    // the clock is the same), or for good (it was closed: the engine stops and shows Stopped).
    const fail = (): void => {
      if (gen !== this.gen || !this.snap.running) return;
      if (!this.sounded) {
        this.halt(!this.deps.hidden?.());
        return;
      }
      this.refusedAt ??= this.ticks;
      this.scheduled = this.scheduled.filter((b) => b.t < first.t);
      // Unless a later batch went out meanwhile: then these beats are lost, and nothing is scheduled twice.
      if (this.nextT === batchEnd) {
        this.nextT = first.t;
        this.pos = first.pos;
      }
    };
    try {
      this.deps.play(times, accents).then(() => {
        if (gen !== this.gen) return;
        this.sounded = true;
        this.refusedAt = null;
      }, fail);
    } catch {
      fail();
    }
  }

  /** The page was hidden or shown. */
  private onHidden(): void {
    if (!this.snap.running) return;
    if (this.deps.hidden?.() && this.deps.runsHidden === false) {
      this.halt(false);
      return;
    }
    // Hidden: fill the long window at once, before the timers slow down. Shown: nothing to do, the window shrinks as
    // the beats already scheduled sound.
    this.tick();
  }

  /**
   * After a change of tempo, bar length or accent: beats scheduled far ahead while the page was hidden are dropped
   * and scheduled again with the new choice, so the change is heard within a beat as usual.
   */
  private retime(): void {
    if (!this.snap.running || !this.stopTimer) return;
    const now = this.deps.now();
    if (!this.scheduled.some((b) => b.t > now + 2 * LOOKAHEAD_SEC)) return;
    const next = this.scheduled.find((b) => b.t > now);
    if (!next) return;
    try {
      this.deps.cancel();
    } catch {
      // Nothing to cancel.
    }
    this.scheduled = this.scheduled.filter((b) => b.t <= now);
    this.nextT = next.t;
    this.pos = next.pos % this.snap.beatsPerBar;
    this.tick();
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
    const busyReason = busy ? (this.deps.busyReason?.() ?? 'try') : null;
    if (busy && this.snap.running) this.halt(false);
    if (busy !== this.snap.busy || busyReason !== this.snap.busyReason) this.set({ busy, busyReason });
  }

  private change(p: Partial<MetronomeSnapshot>): void {
    this.touched = true;
    if (p.beatsPerBar !== undefined) this.pos %= p.beatsPerBar;
    this.set(p);
    const { bpm, beatsPerBar, accent } = this.snap;
    this.deps.kv.set(this.deps.kvKey, { bpm, beatsPerBar, accent }).catch(() => undefined);
    this.retime();
  }

  private set(p: Partial<MetronomeSnapshot>): void {
    this.snap = { ...this.snap, ...p };
    for (const l of [...this.listeners]) l();
  }
}
