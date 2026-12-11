/**
 * Which marks one try's review score draws, for the key under it. Derived from the same notation rules the score uses
 * (`noteVisual` over the final judgments, plus the extras), so a try with only right notes and one wrong note lists
 * "Right" and "Wrong note" and nothing else.
 */
import type { AttemptRecord } from '../../../core/types.ts';
import { noteVisual, visualStateFromJudgment, type LaneGlyphId } from '../../../notation/visual-states.ts';

/** The key's entries in reading order; the label is the `review.legend.*` copy key. */
export const LEGEND_ORDER = [
  { id: 'dot', label: 'review.legend.right' },
  { id: 'early', label: 'review.legend.early' },
  { id: 'late', label: 'review.legend.late' },
  { id: 'sharp', label: 'review.legend.sharp' },
  { id: 'flat', label: 'review.legend.flat' },
  { id: 'short', label: 'review.legend.short' },
  { id: 'wrong', label: 'review.legend.wrong' },
  { id: 'octave', label: 'review.legend.octave' },
  { id: 'missed', label: 'review.legend.missed' },
  { id: 'extra', label: 'review.legend.extra' },
] as const;

export type LegendEntry = (typeof LEGEND_ORDER)[number];

export interface DrawnMarks {
  glyphs: ReadonlySet<LaneGlyphId>;
  /** Some faint ghost note is drawn (an extra, or a note played at another pitch). */
  ghosts: boolean;
}

export function drawnMarks(record: AttemptRecord): DrawnMarks {
  const glyphs = new Set<LaneGlyphId>();
  let ghosts = false;
  for (const j of record.judgments) {
    for (const g of noteVisual(visualStateFromJudgment(j), 'review', false).laneGlyphs) glyphs.add(g);
    if (j.pitch === 'sharp' || j.pitch === 'flat' || j.pitch === 'wrong-pitch' || j.pitch === 'octave') ghosts = true;
  }
  const displaced = new Set(record.displaced.flatMap((d) => d.detectedIds));
  if (record.extras.some((x) => !displaced.has(x.detectedId))) {
    glyphs.add('extra');
    ghosts = true;
  }
  if (displaced.size > 0) ghosts = true;
  return { glyphs, ghosts };
}

export function legendFor(record: AttemptRecord): { entries: LegendEntry[]; ghosts: boolean } {
  const m = drawnMarks(record);
  return { entries: LEGEND_ORDER.filter((l) => m.glyphs.has(l.id)), ghosts: m.ghosts };
}
