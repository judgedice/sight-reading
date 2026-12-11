/**
 * Which "changed after the try" flags are worth showing. The follower flags a note as re-judged when anything in its
 * live outcome differs from its final one (the played note, marginal, the exact timing), but the player only sees a
 * mark: right, early, late, sharp, flat, wrong, wrong octave or missed. A flag shows (the dashed ring, the count, the
 * banner, the "marks changed" step-through, the confidence line) only when the mark on the score differs from the one
 * the live view drew.
 *
 * With the live outcomes stored (`debug.live`, a dev setting) that is compared note by note. Without them nothing can
 * be compared: a flag is taken as it stands, except when every note of a try carries one. A live view that showed
 * nothing at all (no outcome stored for any note) flags every note, so a flag on all of them says nothing about the
 * marks, and none is shown.
 */
import type { AttemptRecord, LiveJudgment, NoteJudgment } from '../../../core/types.ts';

/** Fewer judgments than this and "every note" is too little to tell a missing live view from a bad try. */
const MIN_NOTES_FOR_ALL = 3;

type Outcome = Pick<NoteJudgment, 'status' | 'timing' | 'pitch'>;

/** The mark a note is drawn with, as one word: the same marks the score and its key use. */
export function markOf(j: Outcome): string {
  if (j.status === 'missed') return 'missed';
  const parts: string[] = [];
  if (j.timing === 'early' || j.timing === 'late') parts.push(j.timing);
  if (j.pitch === 'sharp' || j.pitch === 'flat' || j.pitch === 'wrong-pitch' || j.pitch === 'octave') parts.push(j.pitch);
  return parts.length ? parts.join('+') : 'right';
}

/** The record with each re-judged flag kept only where the visible mark changed (see the file comment). */
export function visibleRejudges(record: AttemptRecord): AttemptRecord {
  const flagged = record.judgments.filter((j) => j.rejudged);
  if (flagged.length === 0) return record;
  const live = new Map<number, LiveJudgment>((record.debug?.live ?? []).map((l) => [l.expectedIdx, l]));
  let keep: (j: NoteJudgment) => boolean;
  if (live.size > 0) {
    keep = (j) => {
      const l = live.get(j.expectedIdx);
      return l === undefined || markOf(l) !== markOf(j);
    };
  } else if (record.judgments.length >= MIN_NOTES_FOR_ALL && flagged.length === record.judgments.length) keep = () => false;
  else return record;
  const judgments = record.judgments.map((j) => (j.rejudged && !keep(j) ? { ...j, rejudged: false } : j));
  return judgments.some((j, i) => j !== record.judgments[i]) ? { ...record, judgments } : record;
}
