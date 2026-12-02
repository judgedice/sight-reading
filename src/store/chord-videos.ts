/**
 * What the player decided about the candidate clips of a movable shape (PLAN R87): clips marked right, a start moment of
 * their own, clips hidden as wrong, and a link of their own. One small JSON document per shape in the key-value store
 * under `chordvideos:<patternId>`, so a backup carries it with no extra code and "Delete all data" removes it. Only video
 * ids and seconds are kept, never a title, a picture or a file: the videos stay with their makers.
 *
 * The same device-local note: `chordVideoNotice` (reserved, see keys.ts) remembers that the player has read the notice
 * that the clips play from the video site. It is not exported.
 *
 * Pure and platform-neutral.
 */
import type { JsonValue } from '../core/types.ts';
import type { KeyValue } from '../core/platform.ts';

export const CHORD_VIDEO_SCHEMA_VERSION = 1;
/** Prefix of the `kv` keys. Not reserved: backups include these entries. */
export const KV_CHORD_VIDEO_PREFIX = 'chordvideos:';
/** A video id as the video site issues it: eleven letters, digits, hyphens and underscores. */
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
/** The latest start moment accepted: under 24 hours. */
export const MAX_START_SEC = 86_399;
const MAX_PATTERN_ID = 120;
const MAX_LIST = 200;

export interface ChordVideoMark {
  /** The start the player set for this clip, in seconds, or null to keep the researcher's. */
  startSec: number | null;
  /** The player watched it and said it shows the shape. */
  confirmed: boolean;
}

export interface OwnVideo {
  videoId: string;
  startSec: number | null;
}

export interface ChordVideoOverrides {
  schemaVersion: typeof CHORD_VIDEO_SCHEMA_VERSION;
  patternId: string;
  /** Video ids the player called the wrong video for this shape. */
  hidden: string[];
  /** By video id. */
  marks: Record<string, ChordVideoMark>;
  /** A link the player pasted; it comes first. */
  own: OwnVideo | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStart = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_START_SEC;
const isVideoId = (v: unknown): v is string => typeof v === 'string' && VIDEO_ID_PATTERN.test(v);

export function emptyOverrides(patternId: string): ChordVideoOverrides {
  return { schemaVersion: CHORD_VIDEO_SCHEMA_VERSION, patternId, hidden: [], marks: {}, own: null };
}

export function isEmptyOverrides(o: ChordVideoOverrides): boolean {
  return o.hidden.length === 0 && Object.keys(o.marks).length === 0 && o.own === null;
}

/** A document from stored or imported JSON, or null when it is not one this version can read. Every id and second is checked. */
export function parseOverrides(v: unknown): ChordVideoOverrides | null {
  if (!isObj(v) || v['schemaVersion'] !== CHORD_VIDEO_SCHEMA_VERSION) return null;
  const patternId = v['patternId'];
  if (typeof patternId !== 'string' || patternId === '' || patternId.length > MAX_PATTERN_ID) return null;
  const hiddenIn = v['hidden'];
  if (!Array.isArray(hiddenIn) || hiddenIn.length > MAX_LIST || !hiddenIn.every(isVideoId)) return null;
  const marksIn = v['marks'];
  if (!isObj(marksIn) || Object.keys(marksIn).length > MAX_LIST) return null;
  const marks: Record<string, ChordVideoMark> = {};
  for (const [id, m] of Object.entries(marksIn)) {
    if (!isVideoId(id) || !isObj(m) || typeof m['confirmed'] !== 'boolean') return null;
    const s = m['startSec'];
    if (s !== null && !isStart(s)) return null;
    marks[id] = { startSec: s, confirmed: m['confirmed'] };
  }
  let own: OwnVideo | null = null;
  if (v['own'] !== null) {
    const o = v['own'];
    if (!isObj(o) || !isVideoId(o['videoId'])) return null;
    const s = o['startSec'];
    if (s !== null && !isStart(s)) return null;
    own = { videoId: o['videoId'], startSec: s };
  }
  return { schemaVersion: CHORD_VIDEO_SCHEMA_VERSION, patternId, hidden: [...new Set(hiddenIn as string[])], marks, own };
}

export function overridesToJson(o: ChordVideoOverrides): JsonValue {
  return JSON.parse(JSON.stringify(o)) as JsonValue;
}

/** The `kv` of an imported backup with its clip entries checked: one that is not readable, or whose key is not its shape's, is left out. */
export function sanitiseChordVideoEntries(kv: Readonly<Record<string, JsonValue>>): { kv: Record<string, JsonValue>; dropped: string[] } {
  const out: Record<string, JsonValue> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(kv)) {
    if (!key.startsWith(KV_CHORD_VIDEO_PREFIX)) {
      out[key] = value;
      continue;
    }
    const doc = parseOverrides(value);
    if (!doc || key !== KV_CHORD_VIDEO_PREFIX + doc.patternId) {
      dropped.push(key);
      continue;
    }
    out[key] = overridesToJson(doc);
  }
  return { kv: out, dropped };
}

// ---- pure edits -----------------------------------------------------------------------------------------------------

/** "This is the right moment": the clip is confirmed, at this start when given (else at the one it had). */
export function markRight(o: ChordVideoOverrides, videoId: string, startSec: number | null): ChordVideoOverrides {
  const prev = o.marks[videoId];
  return { ...o, hidden: o.hidden.filter((h) => h !== videoId), marks: { ...o.marks, [videoId]: { startSec: startSec ?? prev?.startSec ?? null, confirmed: true } } };
}

/** "Start here": the clip starts at this second for this player. Whether it was confirmed stays as it was. */
export function setStartOf(o: ChordVideoOverrides, videoId: string, startSec: number): ChordVideoOverrides {
  const s = Math.min(Math.max(0, Math.round(startSec)), MAX_START_SEC);
  const prev = o.marks[videoId];
  if (o.own && o.own.videoId === videoId) return { ...o, own: { ...o.own, startSec: s } };
  return { ...o, marks: { ...o.marks, [videoId]: { startSec: s, confirmed: prev?.confirmed ?? false } } };
}

/** "Wrong video": hidden for this shape. A hidden clip loses its mark. */
export function hideVideo(o: ChordVideoOverrides, videoId: string): ChordVideoOverrides {
  if (o.own && o.own.videoId === videoId) return { ...o, own: null };
  const { [videoId]: _gone, ...marks } = o.marks;
  return { ...o, hidden: o.hidden.includes(videoId) ? o.hidden : [...o.hidden, videoId], marks };
}

/** "Use my own link". */
export function setOwnVideo(o: ChordVideoOverrides, own: OwnVideo): ChordVideoOverrides {
  return { ...o, own: { videoId: own.videoId, startSec: own.startSec } };
}

// ---- the store ------------------------------------------------------------------------------------------------------

export interface ChordVideoStore {
  /** Every stored document, by pattern id. One that cannot be read is skipped. */
  all(): Promise<Record<string, ChordVideoOverrides>>;
  /** Stores the document; an empty one removes the entry. */
  save(doc: ChordVideoOverrides): Promise<void>;
}

export function createChordVideoStore(kv: KeyValue): ChordVideoStore {
  return {
    async all() {
      const out: Record<string, ChordVideoOverrides> = {};
      for (const key of (await kv.keys()).filter((k) => k.startsWith(KV_CHORD_VIDEO_PREFIX))) {
        const v = await kv.get(key);
        const doc = v === undefined ? null : parseOverrides(v);
        if (doc && key === KV_CHORD_VIDEO_PREFIX + doc.patternId) out[doc.patternId] = doc;
      }
      return out;
    },
    async save(doc) {
      const key = KV_CHORD_VIDEO_PREFIX + doc.patternId;
      if (isEmptyOverrides(doc)) await kv.delete(key);
      else await kv.set(key, overridesToJson(doc));
    },
  };
}
