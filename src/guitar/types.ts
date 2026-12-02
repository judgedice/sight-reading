/**
 * Shared types of the `guitar/` package: chord symbols, voicings, plans and chord diagrams.
 *
 * Conventions used everywhere in this package:
 * - Strings are indexed 0 to 5 from the lowest-pitched string (string 6, low E) to the highest (string 1, high E),
 *   so a fret list reads left to right exactly like a chord box or the text "x 3 2 4 x x".
 * - A fret of `null` is an unplayed (muted) string and `0` is an open string.
 * - Pitch classes are 0 to 11 with C = 0.
 */
import type { Step } from '../core/types.ts';

/** A note name without octave. Chord roots and basses carry at most one accidental. */
export interface NoteName {
  step: Step;
  alter: -1 | 0 | 1;
  /** Pitch class, C = 0. */
  pc: number;
}

/**
 * The chord family. `augmented` is only the plain augmented triad: "C+7" is `dominant` with a `#5` alteration and
 * "Cmaj7#5" is `major` with a `#5` alteration.
 */
export type ChordQuality = 'major' | 'minor' | 'minor-major' | 'dominant' | 'half-diminished' | 'diminished' | 'augmented';

/** The alterations the grammar accepts, in canonical order. */
export type Alteration = 'b5' | '#5' | 'b9' | '#9' | '#11' | 'b13';

/** Highest unaltered chord member named by the symbol: 5 is a plain triad, 6 a sixth chord. */
export type Extension = 5 | 6 | 7 | 9 | 11 | 13;

/** A parsed chord in canonical form. Two symbols that mean the same chord parse to deeply equal values. */
export interface ChordSymbol {
  kind: 'chord';
  root: NoteName;
  quality: ChordQuality;
  extension: Extension;
  /** Suspended chord: the 4th or the 2nd replaces the 3rd. */
  sus: 2 | 4 | null;
  /** Added tones that are not implied by `extension` (add9, the 9 of a 6/9 chord), ascending. */
  adds: readonly (9 | 11 | 13)[];
  /** Alterations in canonical order. Empty when `alt` is set. */
  alterations: readonly Alteration[];
  /** Altered dominant ("7alt"): both the 9th and the 5th are altered, the player picks which. */
  alt: boolean;
  /** Slash bass, or null. */
  bass: NoteName | null;
  /** Canonical plain-text display string, for example "Bbmaj7", "Em7b5", "D7alt", "C6/9", "C/E". */
  symbol: string;
}

/** "N.C.": no chord is played. */
export interface NoChord {
  kind: 'no-chord';
  symbol: 'N.C.';
}

export type ParsedChord = ChordSymbol | NoChord;

export interface ParseError {
  kind: 'error';
  /** The text as given. */
  input: string;
  /** Index into the whitespace-stripped, normalised text where parsing stopped. */
  position: number;
  message: string;
}

/** `jazz` is the lead-sheet style (B♭Δ, C-7, Eø, B♭°); `plain` is typed text (Bbmaj7, Cm7, Em7b5, Bbdim). */
export type SymbolStyle = 'jazz' | 'plain';

/** A chord member as a guitarist names it, relative to the root. `2` and `4` are the suspended tones. */
export type Degree =
  | 'R'
  | 'b9'
  | '9'
  | '#9'
  | '2'
  | 'b3'
  | '3'
  | '4'
  | '11'
  | '#11'
  | 'b5'
  | '5'
  | '#5'
  | 'b13'
  | '6'
  | '13'
  | 'bb7'
  | 'b7'
  | '7';

export type VoicingFamily = 'shell' | 'guide-tone' | 'drop-2' | 'drop-3' | 'shell-extended';

export type Finger = 1 | 2 | 3 | 4;

export interface VoicingNote {
  /** String index, 0 = lowest string. */
  string: number;
  fret: number;
  midi: number;
  pc: number;
  degree: Degree;
  /** Spelled from the chord root, ASCII accidentals: "Bb", "F#", "Cb". */
  name: string;
}

/** One finger held flat across two or more strings. */
export interface Barre {
  finger: Finger;
  fret: number;
  /** Lowest and highest string index the finger frets. Strings between them at a higher fret are stopped by other fingers. */
  fromString: number;
  toString: number;
}

export interface Voicing {
  /** Stable identity within one tuning: the frets joined with "-", for example "x-3-2-4-x-x". */
  id: string;
  /** One entry per string, lowest string first. */
  frets: readonly (number | null)[];
  /** Sounding notes, lowest string first. */
  notes: readonly VoicingNote[];
  /** Left-hand finger per string (null for open and unplayed strings). */
  fingers: readonly (Finger | null)[];
  barres: readonly Barre[];
  /** Lowest fretted fret (0 when only open strings sound). */
  position: number;
  /** Frets covered by the fretted notes, counting both ends (x 3 2 4 x x covers 3). 0 when nothing is fretted. */
  span: number;
  family: VoicingFamily;
  /** True when the root is not in the voicing. */
  rootless: boolean;
  /** Colour tones in the voicing that the symbol does not name (a 9 on a plain 7 chord, say). */
  addedTones: readonly Degree[];
  /** How many of the colours the symbol names (its 9th group, its 13th or altered-5th group) the voicing leaves out. */
  omittedColours: number;
  /** Unplayed strings between the lowest and highest played string. */
  innerMutes: number;
  /** True when an inner unplayed string is hard to damp: it lies under a barre or above an open string. */
  awkward: boolean;
  /** Left-hand effort of the suggested fingering; 0 is a relaxed one-finger-per-fret shape. See fingering.ts. */
  effort: number;
}

export interface VoicingOptions {
  /** Open-string MIDI numbers, lowest string first. Exactly six strings. Default standard tuning E2 A2 D3 G3 B3 E4. */
  tuning?: readonly number[];
  /** Highest usable fret. Default 15. */
  fretCount?: number;
  /** Most frets a shape may cover, counting both ends. Default 4. */
  maxSpan?: number;
}

export type ProfileName = 'comping' | 'simple' | 'full';

export interface PlanOptions extends VoicingOptions {
  /** Preference profile. Default `comping`. */
  profile?: ProfileName;
  /** Chord index to voicing id: these chords keep the given shape and the rest are planned around them. */
  pins?: Readonly<Record<number, string>>;
  /** How many alternatives to return per chord. Default 6. */
  alternatives?: number;
  /**
   * A chord symbol that comes back later in the tune: `free` (the default) plans each occurrence from where the hand
   * is; `same` gives every occurrence one shape where that costs little hand movement (see plan.ts).
   */
  repeats?: 'free' | 'same';
}

export interface PlanStep {
  index: number;
  chord: ParsedChord;
  /** The chosen shape; null for N.C. and for a chord with no playable shape under the given options. */
  voicing: Voicing | null;
  /** Other shapes for this chord, best first, given the shapes chosen for its neighbours. */
  alternatives: readonly Voicing[];
  pinned: boolean;
}

export interface Plan {
  profile: ProfileName;
  steps: readonly PlanStep[];
  /** Sum of the cost function over the chosen path (see plan.ts). */
  totalCost: number;
  /** Sum of |position change| in frets between consecutive voiced chords. */
  totalTravel: number;
  /** Largest single position change in frets. */
  maxShift: number;
  /** Indices whose pin named a shape the chord does not have; they were planned as if unpinned. */
  ignoredPins: readonly number[];
}

export interface DiagramDot {
  /** String index, 0 = lowest string = leftmost column. */
  string: number;
  /** Row inside the box, 1 = the fret space at `baseFret`. */
  row: number;
  fret: number;
  finger: Finger | null;
  degree: Degree;
  note: string;
}

export interface DiagramBarre {
  row: number;
  fret: number;
  fromString: number;
  toString: number;
  finger: Finger;
}

/** A standard chord box. */
export interface ChordDiagram {
  /** Fret number of the first row; 1 means the nut is drawn. */
  baseFret: number;
  /** Fret rows in the box (5). */
  rows: number;
  strings: number;
  dots: readonly DiagramDot[];
  barres: readonly DiagramBarre[];
  /** String indices drawn with an x above the box. */
  mutes: readonly number[];
  /** String indices drawn with an o above the box. */
  opens: readonly number[];
  /** Finger per string, as in the voicing. */
  fingers: readonly (Finger | null)[];
}
