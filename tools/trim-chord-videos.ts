/**
 * Trims `config/chord-videos.json` to what the Guitar chords screen reads (PLAN R87). The file is the researcher's: it
 * carries evidence, sources and notes for the people who grade it, which the app never shows. The build (vite.config.ts)
 * ships this trimmed copy, so none of that text is in the bundle; the repository keeps the whole file.
 *
 * Kept per shape: its id, quality and relative frets. Kept per clip: site, id, title, channel, start, end, what it shows,
 * grade and the embed flag. Dropped: names, degrees, appliesTo, notes, the watch address (rebuilt from the id), evidence
 * and source.
 */

const PATTERN_KEYS = ['patternId', 'quality', 'relativeFrets'] as const;
const VIDEO_KEYS = ['site', 'videoId', 'title', 'channel', 'startSec', 'endSec', 'shownAs', 'grade', 'embeddable'] as const;

type Rec = Record<string, unknown>;

const pick = (from: Rec, keys: readonly string[]): Rec => Object.fromEntries(keys.filter((k) => k in from).map((k) => [k, from[k]]));

/** The trimmed JSON text for the file's text. Throws when the file is not the shape the screen reads. */
export function trimChordVideos(text: string): string {
  const doc = JSON.parse(text) as { patterns?: unknown };
  if (!doc || !Array.isArray(doc.patterns)) throw new Error('chord-videos.json: patterns must be a list');
  const patterns = doc.patterns.map((p: Rec) => ({ ...pick(p, PATTERN_KEYS), videos: (Array.isArray(p['videos']) ? (p['videos'] as Rec[]) : []).map((v) => pick(v, VIDEO_KEYS)) }));
  return JSON.stringify({ patterns });
}
