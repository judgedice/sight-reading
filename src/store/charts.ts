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

/** Version of the chart document. A reader drops a document with a higher version instead of guessing. */
export const CHART_SCHEMA_VERSION = 1;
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

/** A chart document from stored or imported JSON, or null when it is not one this version can read. */
export function parseChartDoc(v: unknown): ChartDoc | null {
  if (!isObj(v) || v['schemaVersion'] !== CHART_SCHEMA_VERSION) return null;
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
