/**
 * What the progress screen needs from the composition root. Progress reads the profile only; the composition root
 * keeps the profile store current after every attempt (04 section 5.7).
 */
import type { Configs, PlayerProfile } from '../../../core/types.ts';
import type { Readable } from '../home/services.ts';

export interface ProgressServices {
  configs: Configs;
  profile: Readable<PlayerProfile | undefined>;
  /**
   * The difficulties that are scales for an instrument (PLAN R91): its card then reads "Difficulty 1 · Simple scales".
   * Omitted: every difficulty reads as sight reading.
   */
  scaleLevels?(instrumentId: string): readonly number[];
  /** A range-picture note on the per-instrument card: that sounding MIDI note for 1 s. Call from the click. */
  playNote?(concertMidi: number): Promise<void>;
  /** Stops any sound at once (leaving the screen). */
  stopSounds?(): void;
}
