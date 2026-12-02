/**
 * A chord shape as a strum: one note per sounding string, in the order a pick crosses them. Pure data for an audio
 * backend (`hz`, `startSec`, `durSec`, the shape of `PlayNote`); this package has no audio code.
 */
import type { Voicing } from './types.ts';

export interface StrumOptions {
  /** `down` crosses the strings from the lowest to the highest, `up` the other way. Default `down`. */
  direction?: 'down' | 'up';
  /** Seconds between one string and the next. Default 0.028. */
  spreadSec?: number;
  /** Seconds from the start of the strum to the end of every note. Default 2.2. */
  ringSec?: number;
}

export interface StrumNote {
  /** Sounding frequency, equal temperament with A4 = 440 Hz. */
  hz: number;
  /** Seconds after the start of the strum. */
  startSec: number;
  durSec: number;
  /** String index, 0 = lowest string, so a chord box can light the dot of the string that is sounding. */
  string: number;
}

export const STRUM_SPREAD_SEC = 0.028;
export const STRUM_RING_SEC = 2.2;

/** Frequency of a MIDI note number, A4 (69) = 440 Hz. */
const hzOfMidi = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** The notes of a strum: muted strings are skipped, open strings sound, and every note rings to the same end time. */
export function strumNotes(voicing: Voicing, opts: StrumOptions = {}): StrumNote[] {
  const { direction = 'down', spreadSec = STRUM_SPREAD_SEC, ringSec = STRUM_RING_SEC } = opts;
  const sounding = [...voicing.notes].sort((a, b) => a.string - b.string);
  if (direction === 'up') sounding.reverse();
  return sounding.map((n, i) => {
    const startSec = i * spreadSec;
    return { hz: hzOfMidi(n.midi), startSec, durSec: Math.max(0, ringSec - startSec), string: n.string };
  });
}
