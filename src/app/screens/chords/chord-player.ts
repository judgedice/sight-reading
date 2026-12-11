/**
 * Plays a chord shape from its own notes with the app's guitar sample set (PLAN R87). One chord sounds at a time: a new
 * one stops the last. Nothing starts without a press. Audio is unlocked output only, as the sound controls elsewhere do
 * it, so playing a chord never asks for the microphone.
 */
import type { AudioBackend } from '../../../core/platform.ts';
import { strumNotes, type StrumNote, type Voicing } from '../../../guitar/index.ts';

/** The part of the audio backend a chord needs. `setInputEnabled` exists on the shell backends and is absent on others. */
export type ChordAudio = Pick<AudioBackend, 'unlock' | 'now' | 'playNotes' | 'prepareSound' | 'stopSounds'> & { setInputEnabled?(on: boolean): void };

export interface ChordsSound {
  audio: ChordAudio;
  /** The player's microphone setting, restored after the output-only unlock (it is what the next take starts with). */
  listening(): boolean;
}

/** The level every note the app plays uses (the Listen bus ceiling). */
export const CHORD_PEAK = 1;
/** Seconds between one chord and the next in "Play all". */
export const PLAY_ALL_STEP_SEC = 1.6;
/** Seconds from the press to the first string, so scheduling never clips it. */
const LEAD_SEC = 0.05;
/** Longest wait for the samples before the first chord plays with the fallback voice, ms. */
const READY_WAIT_MS = 3000;

export interface PlayState {
  /** What sounds now: `chord id` for a chord's own shape, `chord id#shape id` for an alternative; null when idle. */
  key: string | null;
  /** Counts every strum, so a chord pressed twice restarts its highlight. */
  run: number;
  /** "Play all" is running. */
  all: boolean;
  /** The last press could not start a sound. */
  failed: boolean;
}

export interface PlayItem {
  key: string;
  voicing: Voicing;
}

const IDLE: PlayState = { key: null, run: 0, all: false, failed: false };

/** The strum a chord plays and its box lights: one definition for both. */
export const chordStrum = (voicing: Voicing): StrumNote[] => strumNotes(voicing);

export class ChordPlayer {
  private state: PlayState = IDLE;
  private readonly listeners = new Set<() => void>();
  private ticket = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly sound: ChordsSound) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getSnapshot = (): PlayState => this.state;

  private set(next: Partial<PlayState>): void {
    this.state = { ...this.state, ...next };
    for (const fn of [...this.listeners]) fn();
  }

  /** Starts loading the guitar samples (the section opens a chart). Never rejects, never unlocks audio. */
  prepare(): void {
    try {
      void this.sound.audio.prepareSound('guitar').catch(() => undefined);
    } catch {
      // The additive voice plays instead.
    }
  }

  /**
   * A press on a play button: stops when this chord sounds (also while "Play all" is on it: the button then reads Stop, and
   * a Stop that played the chord again was the bug), else plays it. Call from the gesture handler.
   */
  toggle(item: PlayItem): void {
    if (this.state.key === item.key) this.stop();
    else this.play(item);
  }

  /** Stops what sounds and plays this shape. Call synchronously from the gesture. */
  play(item: PlayItem): void {
    this.clearTimer();
    const ticket = ++this.ticket;
    this.silence();
    this.set({ key: item.key, all: false, failed: false, run: this.state.run + 1 });
    void this.unlock().then(
      () => this.strum(item, ticket, true),
      () => this.fail(ticket),
    );
  }

  /** The chords in order, one every 1.6 seconds, each stopped as the next starts. Call from the gesture. */
  playAll(items: readonly PlayItem[]): void {
    if (items.length === 0) return;
    this.clearTimer();
    const ticket = ++this.ticket;
    this.silence();
    this.set({ key: items[0]!.key, all: true, failed: false, run: this.state.run + 1 });
    const step = (i: number): void => {
      if (ticket !== this.ticket) return;
      const item = items[i]!;
      if (i > 0) {
        this.silence();
        this.set({ key: item.key, run: this.state.run + 1 });
      }
      void this.strum(item, ticket, i + 1 >= items.length);
      if (i + 1 < items.length) this.timer = setTimeout(() => step(i + 1), PLAY_ALL_STEP_SEC * 1000);
    };
    void this.unlock().then(
      () => step(0),
      () => this.fail(ticket),
    );
  }

  stop(): void {
    this.ticket++;
    this.clearTimer();
    this.silence();
    this.set({ key: null, all: false });
  }

  /** The screen is going away. */
  dispose(): void {
    if (this.state.key !== null) this.stop();
  }

  private silence(): void {
    try {
      this.sound.audio.stopSounds();
    } catch {
      // Nothing was sounding.
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Output only: the input is off while audio is built, then goes back to the player's setting. */
  private unlock(): Promise<unknown> {
    const audio = this.sound.audio;
    const toggle = typeof audio.setInputEnabled === 'function';
    if (toggle) audio.setInputEnabled?.(false);
    let p: Promise<unknown>;
    try {
      p = audio.unlock();
    } catch (e) {
      p = Promise.reject(e);
    }
    if (toggle) audio.setInputEnabled?.(this.sound.listening());
    return p;
  }

  private fail(ticket: number): void {
    if (ticket !== this.ticket) return;
    this.clearTimer();
    this.set({ key: null, all: false, failed: true });
  }

  /** Waits for the samples (up to a few seconds), schedules the strum, and goes idle when it has rung out. */
  private async strum(item: PlayItem, ticket: number, last: boolean): Promise<void> {
    const audio = this.sound.audio;
    const notes = chordStrum(item.voicing);
    try {
      await this.ready();
      if (ticket !== this.ticket) return;
      await audio.playNotes(notes, { at: (audio.now() + LEAD_SEC) as ReturnType<typeof audio.now>, peak: CHORD_PEAK, sound: 'guitar' });
      // Stop was pressed while the notes were being scheduled: they land after the cut, so cut again (only when nothing newer sounds).
      if (ticket !== this.ticket && this.state.key === null) this.silence();
    } catch {
      // A take is running, or the output is gone: say so once, quietly.
      this.fail(ticket);
      return;
    }
    if (ticket !== this.ticket || !last) return;
    const ring = Math.max(...notes.map((n) => n.startSec + n.durSec), 0);
    this.clearTimer();
    this.timer = setTimeout(() => {
      if (ticket === this.ticket) this.set({ key: null, all: false });
    }, (LEAD_SEC + ring) * 1000);
  }

  private ready(): Promise<unknown> {
    let loading: Promise<unknown>;
    try {
      loading = this.sound.audio.prepareSound('guitar');
    } catch {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const h = setTimeout(resolve, READY_WAIT_MS);
      const done = (): void => {
        clearTimeout(h);
        resolve();
      };
      loading.then(done, done);
    });
  }
}
