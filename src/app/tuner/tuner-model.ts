/**
 * The Tuner's pure model: frames from the shared pitch engine (`MatchNoteService.listenAny`) in, one reading out.
 * Nothing here touches audio or the DOM. Cents are the same for the written and the sounding note: a transposing
 * instrument only moves the name and the octave.
 */
import type { Instrument } from '../../core/types.ts';
import { noteName } from '../../instruments/range.ts';

/** Inside this many cents either way the note is in tune. */
export const IN_TUNE_CENTS = 5;
/** The needle's scale: -50 to +50 cents. */
export const NEEDLE_RANGE_CENTS = 50;
/** Frames this many ms after the last voiced one with no pitch clear the reading. */
export const SIGNAL_HOLD_MS = 500;
/** The needle shows the median of this many voiced frames of one note. */
const MEDIAN_FRAMES = 5;

/** The part of a pitch-engine frame the tuner reads. */
export interface TunerFrame {
  /** Milliseconds on the audio clock. */
  t: number;
  /** Nearest concert MIDI note, null when no pitch is heard. */
  midi: number | null;
  /** Deviation from `midi`, cents, null when none. */
  cents: number | null;
}

export interface TunerState {
  /** Nearest concert MIDI note of the current reading, or null with no signal. */
  midi: number | null;
  /** Median cents over the recent frames of that note. */
  cents: number | null;
  lastVoicedT: number;
  recent: readonly number[];
}

export const initialTuner: TunerState = { midi: null, cents: null, lastVoicedT: -Infinity, recent: [] };

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function tunerStep(s: TunerState, f: TunerFrame): TunerState {
  if (f.midi === null || f.cents === null) {
    return f.t - s.lastVoicedT > SIGNAL_HOLD_MS ? { ...initialTuner } : s;
  }
  const recent = f.midi === s.midi ? [...s.recent, f.cents].slice(-MEDIAN_FRAMES) : [f.cents];
  return { midi: f.midi, cents: median(recent), lastVoicedT: f.t, recent };
}

export type TuneVerdict = 'in-tune' | 'flat' | 'sharp';

export function verdictOf(cents: number): TuneVerdict {
  return Math.abs(cents) <= IN_TUNE_CENTS ? 'in-tune' : cents < 0 ? 'flat' : 'sharp';
}

/** What the panel draws: the player's written note first, the concert note as secondary text. */
export interface TunerReading {
  /** Written note, for example "F♯4". Voices and concert-pitch instruments: the sounding note. */
  written: string;
  /** Concert note; equals `written` for a non-transposing instrument. */
  concert: string;
  transposed: boolean;
  /** Whole cents, -50 to +50. */
  cents: number;
  verdict: TuneVerdict;
  /** Needle position, 0 (-50) to 1 (+50). */
  at: number;
}

export function writtenMidiOf(inst: Pick<Instrument, 'family' | 'writtenMinusSounding'>, concertMidi: number): number {
  return inst.family === 'voice' ? concertMidi : concertMidi + inst.writtenMinusSounding.chromatic;
}

export function tunerReading(inst: Pick<Instrument, 'family' | 'writtenMinusSounding'>, s: TunerState): TunerReading | null {
  if (s.midi === null || s.cents === null) return null;
  const cents = Math.max(-NEEDLE_RANGE_CENTS, Math.min(NEEDLE_RANGE_CENTS, Math.round(s.cents)));
  const concert = noteName(s.midi);
  const written = noteName(writtenMidiOf(inst, s.midi));
  return {
    written,
    concert,
    transposed: written !== concert,
    cents,
    verdict: verdictOf(cents),
    at: (cents + NEEDLE_RANGE_CENTS) / (2 * NEEDLE_RANGE_CENTS),
  };
}
