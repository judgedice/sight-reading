/**
 * `guitar/` public surface: chord symbols to optimised guitar fingerings. Pure: no DOM, no platform code.
 *   symbol.ts     parseChordSymbol, formatChordSymbol, the token set
 *   suggest.ts    fuzzy matcher for misread symbols
 *   voicings.ts   generateVoicings (shells, guide tones, drop 2, drop 3)
 *   fingering.ts  assignFingers
 *   plan.ts       planFingerings (Viterbi over the progression) and its cost function
 *   diagram.ts    chord-box model and text rendering
 *   strum.ts      a shape as timed notes (frequency, start, duration) for an audio backend
 *   reharm.ts     the four reharmonization rules, a simple key guess, and block chords for hearing a progression
 *   shape-pattern.ts  the movable shape of a voicing and its match against known patterns
 */
export type * from './types.ts';
export { CHORD_TOKENS, formatChordSymbol, isParseError, normaliseChordText, parseChordSymbol, spokenChordName, type ChordToken, type ChordTokenKind } from './symbol.ts';
export { CONFUSIONS, misreadDistance, rankChordSymbols, suggestChordSymbols, SUGGEST_ROOTS, SUGGEST_SUFFIXES, type ChordSuggestion } from './suggest.ts';
export { chordDegrees, chordNotes, prettyNote, transposeNote, type ChordNotes, type ChordToneNote, type SpellLead } from './chord-notes.ts';
export {
  blockChord,
  inferKey,
  KEY_MIN_SHARE,
  keyTonicName,
  leadInterval,
  minorFour,
  REHARM_RULES,
  secondaryDominant,
  suggestReharm,
  tonicPc,
  tritoneSub,
  twoFive,
  type KeyGuess,
  type KeyMode,
  type ReharmChord,
  type ReharmKey,
  type ReharmReason,
  type ReharmRule,
  type ReharmSuggestion,
} from './reharm.ts';
export { chordTones, DEGREES, type ChordTones, type DegreeInfo, type Substitute, type ToneStatus } from './tones.ts';
export { assignFingers, type Fingering } from './fingering.ts';
export { DEFAULT_FRET_COUNT, DEFAULT_MAX_SPAN, degreeNoteName, generateVoicings, STANDARD_TUNING, VOICING_FAMILIES, voicingId } from './voicings.ts';
export { moveCost, planFingerings, PROFILES, shapeCost, type Profile } from './plan.ts';
export { describePlan, describeVoicing, DIAGRAM_ROWS, fingerText, fretText, outerNotes, toChordDiagram } from './diagram.ts';
export { STRUM_RING_SEC, STRUM_SPREAD_SEC, strumNotes, type StrumNote, type StrumOptions } from './strum.ts';
export { chordFamily, findShapePattern, parseFretText, relativeFretKey, shapePatternKey, type ShapePatternLike } from './shape-pattern.ts';
