/**
 * Stored difficulties and the player's ladder (PLAN R91). Before the ladder, a stored difficulty was a level of
 * `config/levels.json` (1 to 10). On the ladder, difficulty 2 is the new harder-scales rung and every sight-reading
 * difficulty sits one higher, so an old number reads as: 1 stays 1, n from 2 becomes n + 1.
 *
 * Every document that holds a difficulty carries `ladder: 2` once it is in the new numbering. A document without it
 * was stored before the ladder and is moved exactly once: the functions here return a marked copy, and a marked
 * document passes through unchanged, so reading twice (a reload half-way through, an import of a new backup) is safe.
 *
 * - Backups: `migrateV1ToV2` (the export file's version 1 to 2) moves the profile, the attempts and the settings.
 * - The device's own store: `ladderRepos` wraps the repositories. Reads return moved documents; writes stamp the
 *   mark. Attempts cannot be rewritten in place (the store only adds them), so they are moved on every read;
 *   `upgradeStoredLadder` rewrites the profile and the settings once at start-up.
 *
 * Nothing but difficulty numbers moves: scores, XP, the level window's entries, streaks and seen pieces are untouched.
 */
import type { StoreRepos } from '../core/platform.ts';
import type { AppSettings, AttemptRecord, AttemptSummary, PlayerProfile } from '../core/types.ts';

/** The numbering every stored difficulty is in once moved. */
export const LADDER_VERSION = 2;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A difficulty stored before the ladder, in the ladder's numbering: 1 stays 1, n from 2 becomes n + 1. */
export function migrateDifficulty(n: number): number {
  return n >= 2 ? n + 1 : n;
}

const moved = (v: unknown): unknown => (typeof v === 'number' && Number.isFinite(v) ? migrateDifficulty(v) : v);
const isMarked = (v: Obj): boolean => v['ladder'] === LADDER_VERSION;

function migrateInstrument(inst: unknown): unknown {
  if (!isObj(inst)) return inst;
  const out: Obj = { ...inst, level: moved(inst['level']) };
  if (isObj(inst['bestByLevel'])) {
    const best: Obj = {};
    for (const [level, score] of Object.entries(inst['bestByLevel'])) best[String(moved(Number(level)))] = score;
    out['bestByLevel'] = best;
  }
  if (isObj(inst['pendingOffer'])) out['pendingOffer'] = { ...inst['pendingOffer'], to: moved(inst['pendingOffer']['to']) };
  if (isObj(inst['autoLevelUpUndo'])) out['autoLevelUpUndo'] = { ...inst['autoLevelUpUndo'], from: moved(inst['autoLevelUpUndo']['from']) };
  if (isObj(inst['placement']) && Array.isArray(inst['placement']['results'])) {
    out['placement'] = { ...inst['placement'], results: inst['placement']['results'].map((r: unknown) => (isObj(r) ? { ...r, level: moved(r['level']) } : r)) };
  }
  return out;
}

/** A stored profile in the ladder's numbering: each instrument's difficulty, bests, pending offer, undo and placement. */
export function migrateProfileDoc(p: unknown): unknown {
  if (!isObj(p) || isMarked(p)) return p;
  const out: Obj = { ...p, ladder: LADDER_VERSION };
  if (isObj(p['instruments'])) {
    const instruments: Obj = {};
    for (const [id, inst] of Object.entries(p['instruments'])) instruments[id] = migrateInstrument(inst);
    out['instruments'] = instruments;
  }
  return out;
}

/** A stored attempt in the ladder's numbering: the difficulty served and the one asked for. */
export function migrateAttemptDoc(a: unknown): unknown {
  if (!isObj(a) || isMarked(a)) return a;
  const out: Obj = { ...a, ladder: LADDER_VERSION, levelServed: moved(a['levelServed']) };
  // `'random'` (the withdrawn "Follow my progress") is not a number and stays as it is.
  if (isObj(a['settingsResolved'])) out['settingsResolved'] = { ...a['settingsResolved'], level: moved(a['settingsResolved']['level']) };
  return out;
}

/** A history row in the ladder's numbering. */
export function migrateSummaryDoc(s: unknown): unknown {
  if (!isObj(s) || isMarked(s)) return s;
  return { ...s, ladder: LADDER_VERSION, levelServed: moved(s['levelServed']) };
}

/** Stored settings in the ladder's numbering: the difficulty Home last showed. */
export function migrateSettingsDoc(s: unknown): unknown {
  if (!isObj(s) || isMarked(s)) return s;
  const out: Obj = { ...s, ladder: LADDER_VERSION };
  if (isObj(s['practice'])) out['practice'] = { ...s['practice'], level: moved(s['practice']['level']) };
  return out;
}

/** Export file version 1 to 2 (PLAN R91): every difficulty in the ladder's numbering, every document marked. */
export function migrateV1ToV2(f: Obj): Obj {
  const out: Obj = { ...f, version: 2 };
  if (f['profile'] !== null && f['profile'] !== undefined) out['profile'] = migrateProfileDoc(f['profile']);
  if (Array.isArray(f['attempts'])) out['attempts'] = f['attempts'].map(migrateAttemptDoc);
  if (f['settings'] !== undefined) out['settings'] = migrateSettingsDoc(f['settings']);
  return out;
}

/**
 * A version 2 file as this build reads it: every document marked. Version 2 means the ladder's numbering, so a
 * document that lost its mark on the way is marked, never moved again.
 */
export function stampV2<T extends { profile: PlayerProfile | null; attempts: AttemptRecord[]; settings: AppSettings }>(f: T): T {
  return { ...f, profile: f.profile ? marked(f.profile) : f.profile, attempts: f.attempts.map(marked), settings: marked(f.settings) };
}

export const migrateProfile = (p: PlayerProfile): PlayerProfile => migrateProfileDoc(p) as PlayerProfile;
export const migrateAttempt = (a: AttemptRecord): AttemptRecord => migrateAttemptDoc(a) as AttemptRecord;
export const migrateSummary = (s: AttemptSummary): AttemptSummary => migrateSummaryDoc(s) as AttemptSummary;
export const migrateSettings = (s: AppSettings): AppSettings => migrateSettingsDoc(s) as AppSettings;

/** A document as it is written: in the ladder's numbering, and saying so. Used for documents the app itself made. */
function marked<T extends { ladder?: 2 }>(doc: T): T {
  return doc.ladder === LADDER_VERSION ? doc : { ...doc, ladder: LADDER_VERSION };
}

/**
 * The repositories as the app reads and writes them (see the module comment). Every read answers in the ladder's
 * numbering whatever is stored; every write is marked. Everything the app writes was read through here or made by
 * the app in the ladder's numbering, so stamping a write never mislabels an old document.
 */
export function ladderRepos(r: StoreRepos): StoreRepos {
  return {
    profile: {
      get: async () => {
        const p = await r.profile.get();
        return p ? migrateProfile(p) : p;
      },
      put: (p) => r.profile.put(marked(p)),
    },
    attempts: {
      add: (a) => r.attempts.add(marked(a)),
      recent: async (n) => (await r.attempts.recent(n)).map(migrateAttempt),
      byId: async (id) => {
        const a = await r.attempts.byId(id);
        return a ? migrateAttempt(a) : a;
      },
      list: async (q) => (await r.attempts.list(q)).map(migrateSummary),
      all: async () => (await r.attempts.all()).map(migrateAttempt),
    },
    calibrations: r.calibrations,
    settings: {
      get: async () => migrateSettings(await r.settings.get()),
      put: (s) => r.settings.put(marked(s)),
    },
    clearAll: () => r.clearAll(),
  };
}

/**
 * Rewrites the stored profile and settings in the ladder's numbering, once (`raw` is the platform's own
 * repositories). A failure leaves the store as it was: the wrapped reads still answer in the new numbering.
 */
export async function upgradeStoredLadder(raw: StoreRepos): Promise<{ profile: boolean; settings: boolean }> {
  const done = { profile: false, settings: false };
  const wrapped = ladderRepos(raw);
  try {
    const p = await raw.profile.get();
    if (p && p.ladder !== LADDER_VERSION) {
      await wrapped.profile.put(migrateProfile(p));
      done.profile = true;
    }
  } catch {
    /* read compatibly instead */
  }
  try {
    const s = await raw.settings.get();
    if ((s as { ladder?: number }).ladder !== LADDER_VERSION) {
      await wrapped.settings.put(migrateSettings(s));
      done.settings = true;
    }
  } catch {
    /* read compatibly instead */
  }
  return done;
}
