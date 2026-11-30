/**
 * Plan of a synthetic lead-sheet page (pure, seeded): where the staves, barlines, noteheads and chord symbols go, with
 * the ground truth. Two painters draw a plan: the pixel painter here (Node, for unit tests) and the canvas painter in
 * make-fixture.ts (Chromium, real fonts). No page from a real book is used anywhere.
 */
import { createRng } from '../../src/core/rng.ts';

export interface PlanOptions {
  readonly seed: number;
  /** Page width in pixels; the height follows A4. */
  readonly width: number;
  readonly systems?: number;
  readonly barsPerSystem?: number;
}

export interface PlannedChord {
  readonly text: string;
  /** Left edge in plan pixels and bar index inside its system. */
  readonly x: number;
  readonly bar: number;
}

export interface PlannedSystem {
  /** y of the top staff line. */
  readonly top: number;
  readonly spacing: number;
  readonly left: number;
  readonly right: number;
  /** x of every barline including the closing one, left to right. */
  readonly barlines: readonly number[];
  readonly chords: readonly PlannedChord[];
  /** Noteheads as clutter: centre and staff position (0 = top line, 8 = bottom line, steps of half a space). */
  readonly notes: readonly { readonly x: number; readonly pos: number; readonly stemUp: boolean }[];
}

export interface PagePlan {
  readonly width: number;
  readonly height: number;
  readonly systems: readonly PlannedSystem[];
  /** Chord font size in px (capital height is about 0.72 of it). */
  readonly chordFontPx: number;
}

const ROOTS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ACC = ['', '', '', '♭', '♯'];
const QUAL = ['', '7', '-7', 'Δ', 'ø', '7alt.', '7sus', 'sus', '°', '-7', '7', '6', '-', '9', 'Δ7', '7♭9', '+', 'dim', '-6', '9sus'];

/** Seeded jazz-like progression of `n` chord symbols (display strings). */
export function randomProgression(seed: number, n: number): string[] {
  const rng = createRng(seed);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const root = ROOTS[rng.int(0, ROOTS.length)]!;
    const acc = ACC[rng.int(0, ACC.length)]!;
    const q = QUAL[rng.int(0, QUAL.length)]!;
    // Avoid B♯ and E♯, which no lead sheet prints.
    out.push(`${root}${acc === '♯' && (root === 'B' || root === 'E') ? '' : acc}${q}`);
  }
  return out;
}

export function planPage(o: PlanOptions): PagePlan {
  const rng = createRng(o.seed);
  const width = o.width;
  const height = Math.round(width * 1.414);
  const nSys = o.systems ?? 6;
  const bars = o.barsPerSystem ?? 4;
  const spacing = Math.round(width / 133);
  const chordFontPx = Math.round(spacing * 1.55);
  const left = Math.round(width * 0.055);
  const right = Math.round(width * 0.93);
  const pitch = Math.round((height - 0.2 * height) / nSys);
  const progression = randomProgression(o.seed + 1000, nSys * bars * 2);
  let pi = 0;
  const systems: PlannedSystem[] = [];
  for (let s = 0; s < nSys; s++) {
    const top = Math.round(0.14 * height + s * pitch + (s === 0 ? 0.03 * height : 0));
    const clefW = 6 * spacing;
    const usable = right - left - clefW;
    const barW = usable / bars;
    const barlines = Array.from({ length: bars }, (_, i) => Math.round(left + clefW + (i + 1) * barW));
    const chords: PlannedChord[] = [];
    const notes: PlannedSystem['notes'][number][] = [];
    for (let b = 0; b < bars; b++) {
      const x0 = left + clefW + b * barW;
      // One or two chords per bar, left aligned to a note.
      const count = rng.next() < 0.7 || pi >= progression.length ? 1 : 2;
      for (let c = 0; c < count && pi < progression.length; c++) {
        const x = Math.round(x0 + 0.9 * spacing + c * barW * 0.5);
        chords.push({ text: progression[pi++]!, x, bar: b });
      }
      const nNotes = rng.int(4, 8);
      for (let k = 0; k < nNotes; k++) {
        const pos = rng.int(-2, 12); // a few above or below the staff (engravers keep chord symbols clear of them)
        notes.push({ x: Math.round(x0 + 0.8 * spacing + ((k + 0.5) * (barW - 1.6 * spacing)) / nNotes), pos, stemUp: pos > 4 });
      }
    }
    systems.push({ top, spacing, left, right, barlines, chords, notes });
  }
  return { width, height, systems, chordFontPx };
}
