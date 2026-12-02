/**
 * The candidate clips of a movable shape, with what the player decided about them applied (PLAN R87). Pure.
 *
 * The data is `config/chord-videos.json`, trimmed at build time (tools/trim-chord-videos.ts) to what the screen reads: the
 * fret shape, and for each clip its id, title, channel, moment, grade and embed flag. The file is the researcher's; the
 * player's own decisions sit beside it in the key-value store (src/store/chord-videos.ts) and win over it.
 */
import type { ChordVideo } from '../../../core/types.ts';
import type { ChordVideoOverrides } from '../../../store/chord-videos.ts';
import { isVideoId } from './youtube.ts';
import raw from '../../../../config/chord-videos.json';

/** What the screen reads of a clip. */
export type ShippedVideo = Pick<ChordVideo, 'site' | 'videoId' | 'title' | 'channel' | 'startSec' | 'endSec' | 'shownAs' | 'grade' | 'embeddable'>;

/** What the screen reads of a shape. */
export interface ShippedPattern {
  patternId: string;
  quality: string;
  relativeFrets: (number | null)[];
  videos: ShippedVideo[];
}

/** The clips that ship, by shape. */
export const shippedPatterns: readonly ShippedPattern[] = (raw as unknown as { patterns: ShippedPattern[] }).patterns;

/** How a clip is described to the player. The wording is in the copy catalogue (`chords.video.label.*`). */
export type ClipLabel = 'yours' | 'shows' | 'lesson' | 'related';

export interface Clip {
  patternId: string;
  videoId: string;
  /** Null for a link the player pasted: the app knows nothing about it but the id. */
  title: string | null;
  channel: string | null;
  startSec: number | null;
  endSec: number | null;
  shownAs: string | null;
  embeddable: boolean | 'unknown';
  /** A link the player pasted. */
  own: boolean;
  label: ClipLabel;
}

const GRADE_ORDER: Readonly<Record<string, number>> = { A: 0, B: 1, C: 2 };

/**
 * What a grade lets the app say. A clip is "Your pick" only when the player confirmed it or pasted it. Otherwise A with a
 * start moment shows the shape, B with a start moment covers it, and C, or any clip with no start moment, is a related lesson
 * that has not been checked. The app never says more than the data does.
 */
export function labelOf(video: Pick<ShippedVideo, 'grade' | 'startSec'>, confirmed: boolean): ClipLabel {
  if (confirmed) return 'yours';
  if (video.startSec === null || video.grade === 'C') return 'related';
  return video.grade === 'A' ? 'shows' : 'lesson';
}

/** The channel as text, or null when the file says it does not know ("unknown (not shown in search result)"). */
export function channelText(channel: string): string | null {
  const c = channel.trim();
  return c === '' || /^unknown\b/i.test(c) ? null : c;
}

/**
 * The clips to offer for a shape, best first: the player's own link, then clips the player confirmed, then the file's by
 * grade (A, B, C) in the order the file lists them. Hidden clips and clips from other sites are left out.
 */
export function clipsFor(pattern: ShippedPattern, overrides: ChordVideoOverrides | undefined): Clip[] {
  const hidden = new Set(overrides?.hidden ?? []);
  const own = overrides?.own ?? null;
  const out: Clip[] = [];
  if (own) {
    out.push({ patternId: pattern.patternId, videoId: own.videoId, title: null, channel: null, startSec: own.startSec, endSec: null, shownAs: null, embeddable: 'unknown', own: true, label: 'yours' });
  }
  const candidates: (Clip & { rank: number; order: number })[] = [];
  pattern.videos.forEach((v, order) => {
    if (v.site !== 'youtube' || !isVideoId(v.videoId) || hidden.has(v.videoId) || (own && own.videoId === v.videoId)) return;
    const mark = overrides?.marks[v.videoId];
    const startSec = mark?.startSec ?? v.startSec;
    const confirmed = mark?.confirmed === true;
    candidates.push({
      patternId: pattern.patternId,
      videoId: v.videoId,
      title: v.title,
      channel: channelText(v.channel),
      startSec,
      endSec: v.endSec,
      shownAs: v.shownAs.trim() === '' ? null : v.shownAs,
      embeddable: v.embeddable,
      own: false,
      label: labelOf({ grade: v.grade, startSec }, confirmed),
      rank: confirmed ? -1 : (GRADE_ORDER[v.grade] ?? 3),
      order,
    });
  });
  candidates.sort((a, b) => a.rank - b.rank || a.order - b.order);
  for (const { rank: _r, order: _o, ...clip } of candidates) out.push(clip);
  return out;
}

/** "1:32" for 92 seconds. */
export function timeText(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
