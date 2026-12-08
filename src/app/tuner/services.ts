/**
 * What the Tuner needs from the composition root: the shared pitch engine (the one Match a note and "Hear you" use),
 * the player's instrument and tuning pitch, and the microphone gate. It never drives audio itself.
 */
import type { Instrument } from '../../core/types.ts';
import type { MatchNoteService } from '../../session/index.ts';
import type { MicOutcome } from '../screens/onboarding/services.ts';

export interface TunerServices {
  /** A service of its own, so the Tuner never stops Match a note's listening or the other way round. */
  service: Pick<MatchNoteService, 'listenAny' | 'stop'>;
  /** The practice instrument now (read when the panel opens). */
  instrument(): Instrument;
  /** Settings tuning pitch, Hz (440 when none). */
  a4Hz(): number;
  /** Runs unlock and `getUserMedia`. Call synchronously from the click. */
  requestMic(): Promise<MicOutcome>;
  /** True during a count-in and a try: the session owns the microphone then. */
  busy(): boolean;
  /** Calls `cb` whenever `busy()` may have changed. Returns the way to stop. */
  onBusyChange(cb: () => void): () => void;
}
