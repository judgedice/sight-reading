/**
 * Chord-box model and plain-text rendering of a voicing.
 *
 * `toChordDiagram` gives a renderer everything for a standard chord box, five frets tall: which fret the box starts
 * at, a dot per fretted string with its row, finger and chord degree, barres, and the x and o marks above the box.
 * `describeVoicing` is the one-line text used in tests and as screen-reader text:
 *   "x 3 2 4 x x, fingers - 2 1 3 - -, C major 7, shell, 2nd position"
 */
import { formatChordSymbol, spokenChordName } from './symbol.ts';
import type { ChordDiagram, DiagramBarre, DiagramDot, ParsedChord, Plan, SymbolStyle, Voicing, VoicingFamily } from './types.ts';

export const DIAGRAM_ROWS = 5;

/** The chord box for a voicing. The nut is drawn (`baseFret` 1) whenever the whole shape fits in the first five frets. */
export function toChordDiagram(voicing: Voicing): ChordDiagram {
  let top = 0;
  for (const f of voicing.frets) if (f !== null && f > top) top = f;
  const baseFret = top <= DIAGRAM_ROWS ? 1 : voicing.position;
  const rows = Math.max(DIAGRAM_ROWS, top - baseFret + 1);
  const dots: DiagramDot[] = voicing.notes
    .filter((n) => n.fret > 0)
    .map((n) => ({ string: n.string, row: n.fret - baseFret + 1, fret: n.fret, finger: voicing.fingers[n.string] ?? null, degree: n.degree, note: n.name }));
  const barres: DiagramBarre[] = voicing.barres.map((b) => ({ row: b.fret - baseFret + 1, fret: b.fret, fromString: b.fromString, toString: b.toString, finger: b.finger }));
  const mutes: number[] = [];
  const opens: number[] = [];
  voicing.frets.forEach((f, s) => {
    if (f === null) mutes.push(s);
    else if (f === 0) opens.push(s);
  });
  return { baseFret, rows, strings: voicing.frets.length, dots, barres, mutes, opens, fingers: voicing.fingers };
}

const FAMILY_WORDS: Readonly<Record<VoicingFamily, string>> = {
  shell: 'shell',
  'guide-tone': 'rootless guide tones',
  'drop-2': 'drop 2',
  'drop-3': 'drop 3',
  'shell-extended': 'shell with a colour tone',
};

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
}

/** Frets as text, lowest string first: "x 3 2 4 x x". */
export function fretText(voicing: Voicing): string {
  return voicing.frets.map((f) => (f === null ? 'x' : String(f))).join(' ');
}

/** Fingers as text, lowest string first, "-" for a string with no finger and "0" for an open string: "- 2 1 3 - -". */
export function fingerText(voicing: Voicing): string {
  return voicing.fingers.map((f, s) => (f !== null ? String(f) : voicing.frets[s] === 0 ? '0' : '-')).join(' ');
}

/**
 * The lowest and the highest sounding note of a shape, spelled for its chord with real accidentals ("E♭", "F"). Two
 * shapes of one chord differ most audibly in these two notes, so a screen can say which is which.
 */
export function outerNotes(voicing: Voicing): { low: string; high: string } | null {
  if (voicing.notes.length === 0) return null;
  let low = voicing.notes[0]!;
  let high = low;
  for (const n of voicing.notes) {
    if (n.midi < low.midi) low = n;
    if (n.midi > high.midi) high = n;
  }
  const spell = (name: string): string => name.charAt(0) + name.slice(1).replace(/b/g, '♭').replace(/#/g, '♯');
  return { low: spell(low.name), high: spell(high.name) };
}

/** One line of text for a voicing: frets, fingers, the chord in words, the family, the barre if any and the position. */
export function describeVoicing(voicing: Voicing, chord: ParsedChord): string {
  const parts = [fretText(voicing), `fingers ${fingerText(voicing)}`, spokenChordName(chord), FAMILY_WORDS[voicing.family]];
  for (const b of voicing.barres) parts.push(`finger ${b.finger} barre at fret ${b.fret}`);
  parts.push(voicing.position === 0 ? 'open position' : `${ordinal(voicing.position)} position`);
  return parts.join(', ');
}

/** A plan as text, one chord per line: the symbol, then `describeVoicing`. */
export function describePlan(plan: Plan, style: SymbolStyle = 'jazz'): string {
  return plan.steps
    .map((s) => {
      const name = formatChordSymbol(s.chord, style);
      return s.voicing ? `${name}: ${describeVoicing(s.voicing, s.chord)}` : `${name}: ${s.chord.kind === 'no-chord' ? 'no chord' : 'no playable shape'}`;
    })
    .join('\n');
}
