/** The glyph alphabet of a chord symbol, shared by the trainer (tools/chordsheet) and the decoder. */

/** Class label used for everything that is not a chord glyph: noteheads, stems, accents, other letters. */
export const REJECT = '?';

/** Classes in output order. 'b' stands for flat (the ♭ sign or a letter b), '#' for sharp, '-' for any minus or hyphen. */
export const GLYPH_CLASSES: readonly string[] = [
  ...'ABCDEFG',
  ...'0123456789',
  'b',
  '#',
  '-',
  '+',
  '°',
  'ø',
  'Δ',
  '(',
  ')',
  '/',
  '.',
  ',',
  ...'msualtjidgM',
  REJECT,
];
