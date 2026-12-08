/**
 * What the Tuner needs from the composition root: a pitch engine (of the kind Match a note and "Hear you" use), the
 * player's instrument and tuning pitch, and the microphone gate. It never drives audio itself, and it never closes the
 * microphone itself: its engine holds a lease (`session/input-leases.ts`) and lets go of it.
 */
import type { Instrument } from '../../core/types.ts';
import type { MatchNoteService } from '../../session/index.ts';
import type { MicOutcome } from '../screens/onboarding/services.ts';

export interface TunerServices {
  /**
   * The Tuner's own engine. `stop` ends its capture and its lease only: the microphone closes when no other feature
   * holds it, and no sound is stopped.
   */
  service: Pick<MatchNoteService, 'listenAny' | 'stop'>;
  /** The practice instrument now (read when the panel opens). */
  instrument(): Instrument;
  /** Settings tuning pitch, Hz (440 when none). */
  a4Hz(): number;
  /** Runs unlock and `getUserMedia`. Call synchronously from the click. */
  requestMic(): Promise<MicOutcome>;
  /**
   * True while another feature is capturing (a count-in or a try, a ranked read-through that starts its try by itself,
   * Match a note or the microphone check listening, a timing check) and while the page is hidden.
   */
  busy(): boolean;
  /** Which, for the button's label: a try, or the app listening for something else. Default `try`. */
  busyReason?(): 'try' | 'listening';
  /** Calls `cb` whenever `busy()` may have changed. Returns the way to stop. */
  onBusyChange(cb: () => void): () => void;
}
