/**
 * Saved Guitar chords charts (PLAN R87). A chart is a small JSON document kept in the key-value store under
 * `chords:<id>`, so a backup carries it with no extra code. The page picture is a Blob in a store of its own
 * (`pages`, see platform/web/store); it is never exported, because it is the player's own file and large.
 *
 * Pure and platform-neutral: the document type, its validator and the store over a `KeyValue` and a page-blob store.
 */
import type { JsonValue } from '../core/types.ts';
import type { KeyValue } from '../core/platform.ts';
import { KV_CHART_TEMPO_PREFIX } from './keys.ts';

/**
 * Version of the chart document. A reader drops a document with a higher version instead of guessing.
 *   1  the chart: systems, chords, pins
 *   2  adds `key`, `reharm` and `version` (Reharmonize, roadmap item 5). A version 1 document is read as a chart with
 *      no key set, nothing kept and the original showing.
 */
export const CHART_SCHEMA_VERSION = 2;
/** The versions `parseChartDoc` reads. */
const READABLE_VERSIONS: readonly unknown[] = [1, 2];
/** Prefix of the `kv` keys. Not reserved: backups include these entries. */
export const KV_CHART_PREFIX = 'chords:';

export type ChartProfile = 'comping' | 'simple' | 'full';
export type ChartSymbolStyle = 'jazz' | 'plain';

export type ChartReading = 'done' | 'empty' | 'failed' | 'cancelled' | 'typed';
const READINGS: readonly string[] = ['done', 'empty', 'failed', 'cancelled', 'typed'];

export interface ChartBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ChartChord {
  id: string;
  /** The chord as plain text ("Bbmaj7"), or '' while the player has not said what the box holds. */
  symbol: string;
  /** Line of the sheet, from 0. Typed chords keep 0 unless the player lays them out. */
  systemIndex: number;
  /** Bar inside the line, from 0, or null when unknown. */
  barIndex: number | null;
  /** Where the symbol is on the page, in page pixels; null for a typed chord. */
  box: ChartBox | null;
  /** The reader's confidence, 0 to 1; null for a chord the player typed or confirmed. */
  confidence: number | null;
  /** What the reader saw, for the editor. */
  raw: string;
  /** The reader's other guesses, best first. */
  suggestions: { display: string; score: number }[];
}

/** Layout of one line of the sheet, kept so a new box can be placed on the right line and bar. */
export interface ChartSystem {
  index: number;
  band: ChartBox;
  /** x of each barline inside the line, left to right. */
  barlines: number[];
  /** Bar number (from 1) of the first bar of the line, or null when the reader had no count. */
  firstBar: number | null;
}

/** The key the player set for a chart: the tonic as a note name ("Bb", "F#") and the mode. */
export interface ChartKey {
  tonic: string;
  mode: 'major' | 'minor';
}

export type ChartReharmRule = 'tritone' | 'secondary-dominant' | 'ii-v' | 'minor-iv';
const REHARM_RULES: readonly string[] = ['tritone', 'secondary-dominant', 'ii-v', 'minor-iv'];

/**
 * One kept substitution. It stands for one chord of the chart (`from`) and says what is played in its place (`to`,
 * whose beats add up to `from.beats`). It applies only while the chart still has that chord with that symbol and
 * length, and while the chord it leads to (`target`) is unchanged; the chart's own chords are never altered by it.
 */
export interface ChartReharm {
  id: string;
  rule: ChartReharmRule;
  /** The chord replaced; `bar` is the bar it stood in when this was kept (absent in older charts), so an out of date entry can say where. */
  from: { id: string; symbol: string; beats: number; bar?: number };
  /** The chord the new chords lead to, or null. */
  target: { id: string; symbol: string } | null;
  /** Plain chord symbols at concert pitch with their beats, in order. */
  to: { symbol: string; beats: number }[];
}

export type ChartVersion = 'original' | 'reharm';

export interface ChartDoc {
  schemaVersion: typeof CHART_SCHEMA_VERSION;
  id: string;
  title: string;
  /** ISO 8601 UTC. */
  createdAt: string;
  updatedAt: string;
  profile: ChartProfile;
  /** How symbols are drawn: lead-sheet marks (B♭Δ, C-7) or typed text (Bbmaj7, Cm7). */
  style: ChartSymbolStyle;
  /** The picture the boxes sit on: its size in pixels, and whether this device holds it. Null for a typed chart. */
  page: { width: number; height: number; hasImage: boolean } | null;
  /** How the chords got here: read from a page (`done`), nothing found, the reader failed, the player cancelled, or typed. */
  reading: ChartReading;
  systems: ChartSystem[];
  chords: ChartChord[];
  /** Chord id to voicing id: the shapes the player chose. */
  pins: Record<string, string>;
  /** The key the player set, or null while the app works it out from the chords. */
  key: ChartKey | null;
  /** The kept substitutions: the chart's reharmonized version. Empty when nothing is kept. */
  reharm: ChartReharm[];
  /** Which version the chart shows and drills: its own chords, or those with the kept substitutions. */
  version: ChartVersion;
  /** The tempo marking the page reader found on the page, in beats a minute. Absent when the chart has none. */
  tempo?: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function box(v: unknown): ChartBox | null {
  if (!isObj(v) || !isNum(v['x']) || !isNum(v['y']) || !isNum(v['w']) || !isNum(v['h'])) return null;
  return { x: v['x'], y: v['y'], w: v['w'], h: v['h'] };
}

function chord(v: unknown): ChartChord | null {
  if (!isObj(v) || !isStr(v['id']) || !isStr(v['symbol']) || !isNum(v['systemIndex'])) return null;
  const barIndex = v['barIndex'];
  if (barIndex !== null && !isNum(barIndex)) return null;
  const b = v['box'] === null ? null : box(v['box']);
  if (v['box'] !== null && b === null) return null;
  const conf = v['confidence'];
  if (conf !== null && !isNum(conf)) return null;
  const suggestions = Array.isArray(v['suggestions'])
    ? v['suggestions'].filter((s): s is { display: string; score: number } => isObj(s) && isStr(s['display']) && isNum(s['score'])).map((s) => ({ display: s.display, score: s.score }))
    : [];
  return { id: v['id'], symbol: v['symbol'], systemIndex: v['systemIndex'], barIndex, box: b, confidence: conf, raw: isStr(v['raw']) ? v['raw'] : '', suggestions };
}

function chartKey(v: unknown): ChartKey | null {
  if (!isObj(v) || !isStr(v['tonic']) || !/^[A-G][b#]?$/.test(v['tonic'])) return null;
  const mode = v['mode'];
  return mode === 'major' || mode === 'minor' ? { tonic: v['tonic'], mode } : null;
}

const isBeats = (v: unknown): v is number => isNum(v) && v > 0;

function reharm(v: unknown): ChartReharm | null {
  if (!isObj(v) || !isStr(v['id']) || v['id'] === '' || !isStr(v['rule']) || !REHARM_RULES.includes(v['rule'])) return null;
  const from = v['from'];
  if (!isObj(from) || !isStr(from['id']) || !isStr(from['symbol']) || !isBeats(from['beats'])) return null;
  let target: ChartReharm['target'] = null;
  if (v['target'] !== null && v['target'] !== undefined) {
    const t = v['target'];
    if (!isObj(t) || !isStr(t['id']) || !isStr(t['symbol'])) return null;
    target = { id: t['id'], symbol: t['symbol'] };
  }
  if (!Array.isArray(v['to']) || v['to'].length === 0) return null;
  const to: ChartReharm['to'] = [];
  for (const c of v['to']) {
    if (!isObj(c) || !isStr(c['symbol']) || c['symbol'] === '' || !isBeats(c['beats'])) return null;
    to.push({ symbol: c['symbol'], beats: c['beats'] });
  }
  // The new chords take exactly the time of the chord they stand for.
  if (to.reduce((n, c) => n + c.beats, 0) !== from['beats']) return null;
  return { id: v['id'], rule: v['rule'] as ChartReharmRule, from: { id: from['id'], symbol: from['symbol'], beats: from['beats'], ...(isNum(from['bar']) ? { bar: from['bar'] } : {}) }, target, to };
}

/**
 * A chart document from stored or imported JSON, or null when it is not one this version can read. A version 1
 * document is brought up to date: no key set, nothing kept, the original showing. In a version 2 document a kept
 * substitution that is not well formed is left out; the chart and its other substitutions still load.
 */
export function parseChartDoc(v: unknown): ChartDoc | null {
  if (!isObj(v) || !READABLE_VERSIONS.includes(v['schemaVersion'])) return null;
  if (!isStr(v['id']) || v['id'] === '' || !isStr(v['title']) || !isStr(v['createdAt']) || !isStr(v['updatedAt'])) return null;
  const profile = v['profile'];
  if (profile !== 'comping' && profile !== 'simple' && profile !== 'full') return null;
  const style = v['style'];
  if (style !== 'jazz' && style !== 'plain') return null;
  let page: ChartDoc['page'] = null;
  if (v['page'] !== null) {
    const p = v['page'];
    if (!isObj(p) || !isNum(p['width']) || !isNum(p['height']) || typeof p['hasImage'] !== 'boolean') return null;
    page = { width: p['width'], height: p['height'], hasImage: p['hasImage'] };
  }
  if (!Array.isArray(v['chords']) || !Array.isArray(v['systems']) || !isObj(v['pins'])) return null;
  const chords: ChartChord[] = [];
  for (const c of v['chords']) {
    const parsed = chord(c);
    if (!parsed) return null;
    chords.push(parsed);
  }
  const systems: ChartSystem[] = [];
  for (const s of v['systems']) {
    const b = isObj(s) ? box(s['band']) : null;
    if (!isObj(s) || !isNum(s['index']) || !b || !Array.isArray(s['barlines']) || !s['barlines'].every(isNum)) return null;
    const fb = s['firstBar'];
    systems.push({ index: s['index'], band: b, barlines: [...(s['barlines'] as number[])], firstBar: isNum(fb) ? fb : null });
  }
  const reading = v['reading'];
  if (!isStr(reading) || !READINGS.includes(reading)) return null;
  const pins: Record<string, string> = {};
  for (const [k, p] of Object.entries(v['pins'])) if (isStr(p)) pins[k] = p;
  const kept: ChartReharm[] = [];
  if (Array.isArray(v['reharm'])) {
    for (const r of v['reharm']) {
      const parsed = reharm(r);
      if (parsed && !kept.some((k) => k.id === parsed.id)) kept.push(parsed);
    }
  }
  return {
    schemaVersion: CHART_SCHEMA_VERSION,
    id: v['id'],
    title: v['title'],
    createdAt: v['createdAt'],
    updatedAt: v['updatedAt'],
    profile,
    style,
    page,
    reading: reading as ChartReading,
    systems,
    chords,
    pins,
    key: chartKey(v['key']),
    reharm: kept,
    version: v['version'] === 'reharm' && kept.length > 0 ? 'reharm' : 'original',
    ...(isNum(v['tempo']) && v['tempo'] > 0 ? { tempo: Math.round(v['tempo']) } : {}),
  };
}

/**
 * The `kv` of an imported backup with its chart entries checked. An entry that is not a chart this version can read is
 * left out (the rest of the backup still restores), and every kept chart says it has no picture: pictures are not backed up.
 */
export function sanitiseChartEntries(kv: Readonly<Record<string, JsonValue>>): { kv: Record<string, JsonValue>; dropped: string[] } {
  const out: Record<string, JsonValue> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(kv)) {
    if (!key.startsWith(KV_CHART_PREFIX)) {
      out[key] = value;
      continue;
    }
    const doc = parseChartDoc(value);
    if (!doc || key !== KV_CHART_PREFIX + doc.id) {
      dropped.push(key);
      continue;
    }
    out[key] = chartToJson({ ...doc, page: doc.page ? { ...doc.page, hasImage: false } : null });
  }
  return { kv: out, dropped };
}

export function chartToJson(doc: ChartDoc): JsonValue {
  return JSON.parse(JSON.stringify(doc)) as JsonValue;
}

/** A page picture. A browser `Blob` is one; this package is built without DOM types, so it asks only for what it needs. */
export interface PageBlob {
  readonly size: number;
  readonly type: string;
}

/** The picture store the charts need: one Blob per chart id. */
export interface PageBlobs {
  get(id: string): Promise<PageBlob | undefined>;
  put(id: string, page: PageBlob): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface ChartStore {
  /** Newest first. */
  list(): Promise<ChartDoc[]>;
  get(id: string): Promise<ChartDoc | undefined>;
  /** Saves the document; `image` replaces the picture when given. `page.hasImage` follows what is stored. */
  save(doc: ChartDoc, image?: PageBlob): Promise<ChartDoc>;
  remove(id: string): Promise<void>;
  image(id: string): Promise<PageBlob | undefined>;
}

export function createChartStore(kv: KeyValue, pages: PageBlobs): ChartStore {
  const key = (id: string): string => KV_CHART_PREFIX + id;
  const get = async (id: string): Promise<ChartDoc | undefined> => {
    const v = await kv.get(key(id));
    return (v === undefined ? null : parseChartDoc(v)) ?? undefined;
  };
  return {
    async list() {
      const keys = (await kv.keys()).filter((k) => k.startsWith(KV_CHART_PREFIX));
      const docs = await Promise.all(keys.map((k) => get(k.slice(KV_CHART_PREFIX.length))));
      return docs.filter((d): d is ChartDoc => d !== undefined).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    get,
    async save(doc, image) {
      if (image) await pages.put(doc.id, image);
      const hasImage = image ? true : doc.page?.hasImage === true;
      const next: ChartDoc = { ...doc, page: doc.page ? { ...doc.page, hasImage } : null };
      await kv.set(key(doc.id), chartToJson(next));
      return next;
    },
    async remove(id) {
      await kv.delete(key(id));
      await kv.delete(KV_CHART_TEMPO_PREFIX + id);
      await pages.delete(id);
    },
    image: (id) => pages.get(id),
  };
}

/** In-memory picture store, for tests and for a runtime without IndexedDB. */
export function memoryPages(): PageBlobs {
  const m = new Map<string, PageBlob>();
  return {
    get: (id) => Promise.resolve(m.get(id)),
    put: (id, b) => {
      m.set(id, b);
      return Promise.resolve();
    },
    delete: (id) => {
      m.delete(id);
      return Promise.resolve();
    },
  };
}
