/**
 * Stored data and the ladder of difficulties (PLAN R91): a player from before the ladder is not stranded. Old
 * difficulty 1 stays 1; every old difficulty from 2 is one higher. The two backups compared here are made-up data
 * written by `tools/store/make-ladder-fixture.ts`; the "after" file is built from the ruling's table, not by this code.
 */
import { describe, expect, it } from 'vitest';
import type { StoreRepos } from '../core/platform.ts';
import type { AppSettings, AttemptRecord, ExportFileV1, PlayerProfile } from '../core/types.ts';
import before from './fixtures/export-v1-before-ladder.json';
import after from './fixtures/export-v2-after-ladder.json';
import { defaultAppSettings } from './defaults.ts';
import { exportAll, importAll, parseExportFile } from './export-import.ts';
import { ladderRepos, migrateAttempt, migrateDifficulty, migrateProfile, migrateSettings, migrateSummary, upgradeStoredLadder } from './ladder-migration.ts';
import { CURRENT_EXPORT_VERSION, migrateExport } from './migrations.ts';
import { summarizeAttempt } from './summary.ts';
import { MemoryKv, memoryRepos } from './test-data.ts';

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const old = (): { profile: PlayerProfile; attempts: AttemptRecord[]; settings: AppSettings } => copy(before) as unknown as { profile: PlayerProfile; attempts: AttemptRecord[]; settings: AppSettings };
const expected = copy(after) as unknown as ExportFileV1;

/** A device as a build before the ladder left it: the old backup's documents, stored as they were. */
async function oldDevice(): Promise<{ raw: StoreRepos; kv: MemoryKv }> {
  const kv = new MemoryKv();
  const raw = memoryRepos(kv);
  const o = old();
  await raw.profile.put(o.profile);
  for (const a of o.attempts) await raw.attempts.add(a);
  await raw.settings.put(o.settings);
  return { raw, kv };
}

describe('a difficulty stored before the ladder', () => {
  it('1 stays 1 and every difficulty from 2 moves up by one, so the old top 10 is the new top 11', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(migrateDifficulty)).toEqual([1, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe('a backup exported before the ladder still imports correctly', () => {
  it('the version 1 backup reads as the version 2 backup written from the ruling', () => {
    expect(before.version).toBe(1);
    expect(CURRENT_EXPORT_VERSION).toBe(2);
    expect(parseExportFile(copy(before))).toEqual(expected);
  });

  it('nothing but difficulty numbers moved: scores, XP, rank, streak, window entries, seen pieces, calibrations and kv are as they were', () => {
    const f = parseExportFile(copy(before));
    const o = old();
    expect(f.profile!.xp).toBe(o.profile.xp);
    expect(f.profile!.rank).toBe(o.profile.rank);
    expect(f.profile!.streak).toEqual(o.profile.streak);
    expect(f.profile!.seenGroups).toEqual(o.profile.seenGroups);
    expect(f.profile!.instruments['flute']!.window).toEqual(o.profile.instruments['flute']!.window);
    expect(f.profile!.instruments['flute']!.attemptsRanked).toBe(31);
    expect(f.attempts.map((a) => a.score?.score ?? null)).toEqual(o.attempts.map((a) => a.score?.score ?? null));
    expect(f.attempts.map((a) => a.score?.xp.total ?? null)).toEqual(o.attempts.map((a) => a.score?.xp.total ?? null));
    expect(f.attempts.map((a) => a.id)).toEqual(o.attempts.map((a) => a.id));
    expect(f.calibrations).toEqual(before.calibrations);
    expect(f.kv).toEqual(before.kv);
  });

  it('the player keeps their place: flute 4 is 5 with its offer to 6, the tenor stays on 1, the top stays the top', () => {
    const p = parseExportFile(copy(before)).profile!;
    expect(p.instruments['flute']).toMatchObject({ level: 5, pendingOffer: { to: 6 }, bestByLevel: { 1: 97, 3: 93, 4: 90, 5: 91 } });
    expect(p.instruments['voice-tenor']).toMatchObject({ level: 1, bestByLevel: { 1: 88 } });
    expect(p.instruments['cello']).toMatchObject({ level: 4, autoLevelUpUndo: { from: 3 } });
    expect(p.instruments['violin']!.placement).toEqual({ step: 2, results: [{ level: 3, score: 91 }, { level: 5, score: 58 }] });
    expect(p.instruments['trumpet-bb']).toMatchObject({ level: 11, bestByLevel: { 10: 80, 11: 71 } });
  });

  it('every try keeps its place: a difficulty 1 piece and a scale stay at 1, the rest move up, "random" stays as asked', () => {
    const f = parseExportFile(copy(before));
    expect(f.attempts.map((a) => a.levelServed)).toEqual([1, 3, 4, 5, 5, 5, 5, 5, 6, 1, 5, 3, 11, 7]);
    expect(f.attempts.find((a) => a.kind === 'scale')).toMatchObject({ levelServed: 1, settingsResolved: { level: 1 } });
    expect(f.attempts[11]!.settingsResolved.level).toBe('random');
    expect(f.attempts.every((a) => a.ladder === 2)).toBe(true);
    expect(f.settings.practice.level).toBe(5);
  });

  it('imports into a device and exports again as the same version 2 file; a second import changes nothing', async () => {
    const kv = new MemoryKv();
    const r = ladderRepos(memoryRepos(kv));
    await importAll(r, copy(before), kv);
    const out = await exportAll(r, kv);
    expect({ ...out, exportedAt: '', appVersion: '' }).toEqual({ ...expected, exportedAt: '', appVersion: '' });
    // The new backup imports as it is: marked documents are never moved twice.
    const kv2 = new MemoryKv();
    const r2 = ladderRepos(memoryRepos(kv2));
    await importAll(r2, copy(out), kv2);
    expect({ ...(await exportAll(r2, kv2)), exportedAt: '' }).toEqual({ ...out, exportedAt: '' });
    expect(parseExportFile(copy(after))).toEqual(expected);
  });

  it('a version 0 backup goes through both steps', () => {
    const v0 = { ...copy(before), version: 0 } as Record<string, unknown>;
    delete v0['kv'];
    const f = migrateExport(v0) as ExportFileV1;
    expect(f.version).toBe(2);
    expect(f.profile!.instruments['flute']!.level).toBe(5);
  });

  it('a version 2 file whose documents lost their mark is marked, never moved again', () => {
    const stripped = copy(after) as unknown as { profile: Record<string, unknown>; attempts: Record<string, unknown>[]; settings: Record<string, unknown> };
    delete stripped.profile['ladder'];
    for (const a of stripped.attempts) delete a['ladder'];
    delete stripped.settings['ladder'];
    expect(parseExportFile(stripped)).toEqual(expected);
  });

  it('refuses a backup from a newer build', () => {
    expect(() => parseExportFile({ ...copy(after), version: 3 })).toThrow(/newer version/);
  });
});

describe('the device’s own store, left by a build before the ladder', () => {
  it('reads through the app’s repositories in the ladder’s numbering, before anything is rewritten', async () => {
    const { raw } = await oldDevice();
    const r = ladderRepos(raw);
    expect(await r.profile.get()).toEqual(expected.profile);
    expect(await r.settings.get()).toEqual(expected.settings);
    expect(await r.attempts.all()).toEqual([...expected.attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    expect((await r.attempts.recent(3)).map((a) => a.levelServed)).toEqual([7, 11, 3]);
    const id = expected.attempts[1]!.id;
    expect((await r.attempts.byId(id))?.levelServed).toBe(3);
    expect(await r.attempts.byId('no-such-id')).toBeUndefined();
    // History rows: the difficulty shown beside each try.
    const rows = await r.attempts.list({ instrumentId: 'flute' });
    expect(rows.map((x) => x.levelServed)).toEqual([7, 6, 5, 5, 5, 5, 5, 4, 3, 1]);
    expect(rows.every((x) => x.ladder === 2)).toBe(true);
    // The stored attempts themselves are untouched (the store only adds attempts): they are moved on every read.
    expect((await raw.attempts.byId(id))?.levelServed).toBe(2);
  });

  it('start-up rewrites the profile and the settings once; a second start changes nothing', async () => {
    const { raw } = await oldDevice();
    expect(await upgradeStoredLadder(raw)).toEqual({ profile: true, settings: true });
    expect(await raw.profile.get()).toEqual(expected.profile);
    expect(await raw.settings.get()).toEqual(expected.settings);
    // A reload, or a crash between the two writes: marked documents are left alone.
    expect(await upgradeStoredLadder(raw)).toEqual({ profile: false, settings: false });
    expect(await raw.profile.get()).toEqual(expected.profile);
    expect((await ladderRepos(raw).profile.get())!.instruments['flute']!.level).toBe(5);
  });

  it('a first run has nothing to move and starts at difficulty 1', async () => {
    const kv = new MemoryKv();
    const raw = memoryRepos(kv);
    expect(await upgradeStoredLadder(raw)).toEqual({ profile: false, settings: false });
    const s = await ladderRepos(raw).settings.get();
    expect(s.practice.level).toBe(1);
    expect(defaultAppSettings().ladder).toBe(2);
  });

  it('what the app writes is marked: a try, the profile and the settings stored today are never moved later', async () => {
    const { raw } = await oldDevice();
    const r = ladderRepos(raw);
    const p = (await r.profile.get())!;
    // The player moves up; a new try at difficulty 6 is stored (the session writes no mark itself).
    const { ladder: _mark, ...unmarkedTry } = { ...expected.attempts[1]!, id: '00000000-0000-4000-8000-00000000aaaa', createdAt: '2026-12-03T10:00:00.000Z', levelServed: 6 };
    await r.attempts.add(unmarkedTry as AttemptRecord);
    await r.profile.put({ ...p, instruments: { ...p.instruments, flute: { ...p.instruments['flute']!, level: 6 } } });
    await r.settings.put({ ...(await r.settings.get()), practice: { ...(await r.settings.get()).practice, level: 6 } });
    const again = ladderRepos(raw);
    expect((await again.attempts.byId('00000000-0000-4000-8000-00000000aaaa'))?.levelServed).toBe(6);
    expect((await again.profile.get())!.instruments['flute']!.level).toBe(6);
    expect((await again.settings.get()).practice.level).toBe(6);
    expect((await raw.attempts.byId('00000000-0000-4000-8000-00000000aaaa'))?.ladder).toBe(2);
  });

  it('a backup taken from an old store that was never opened by the app is still a correct version 2 file', async () => {
    const { raw, kv } = await oldDevice();
    const out = await exportAll(raw, kv);
    expect(out.version).toBe(2);
    expect(out.profile).toEqual(expected.profile);
    expect(out.attempts.map((a) => a.levelServed).sort((a, b) => a - b)).toEqual(expected.attempts.map((a) => a.levelServed).sort((a, b) => a - b));
    expect(out.settings.practice.level).toBe(5);
  });
});

describe('each document moves once', () => {
  it('a marked profile, try, history row and settings pass through unchanged (the same object)', () => {
    const p = expected.profile!;
    const a = expected.attempts[4]!;
    const s = expected.settings;
    expect(migrateProfile(p)).toBe(p);
    expect(migrateAttempt(a)).toBe(a);
    expect(migrateSettings(s)).toBe(s);
    const row = summarizeAttempt(a);
    expect(row.ladder).toBe(2);
    expect(migrateSummary(row)).toBe(row);
  });

  it('an unmarked history row moves with its try', () => {
    const o = old();
    const row = summarizeAttempt(o.attempts[8]!);
    expect(row.ladder).toBeUndefined();
    expect(migrateSummary(row)).toMatchObject({ levelServed: 6, ladder: 2 });
    expect(migrateSummary(migrateSummary(row))).toMatchObject({ levelServed: 6 });
  });

  it('the input is never changed', () => {
    const o = old();
    const frozen = JSON.stringify(o);
    migrateProfile(o.profile);
    o.attempts.forEach(migrateAttempt);
    migrateSettings(o.settings);
    expect(JSON.stringify(o)).toBe(frozen);
  });
});
