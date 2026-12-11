import { describe, expect, it } from 'vitest';
import { exportAll, importAll, parseExportFile } from './export-import.ts';
import { CHART_SCHEMA_VERSION, KV_CHART_PREFIX, createChartStore, memoryPages, parseChartDoc, sanitiseChartEntries, type ChartReharm } from './charts.ts';
import { isReservedKvKey } from './keys.ts';
import { MemoryKv, memoryRepos, sampleChart } from './test-data.ts';
import type { JsonValue } from '../core/types.ts';

describe('chart documents', () => {
  it('round-trips through its own parser', () => {
    const doc = sampleChart('c1');
    expect(parseChartDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it('keeps a tempo marking and drops one that is not a positive number', () => {
    const doc = { ...sampleChart('c1'), tempo: 88 };
    expect(parseChartDoc(doc)!.tempo).toBe(88);
    expect(parseChartDoc({ ...doc, tempo: -3 })).not.toHaveProperty('tempo');
    expect(parseChartDoc({ ...doc, tempo: 'fast' })).not.toHaveProperty('tempo');
  });

  it('rejects what is not a chart this version can read', () => {
    const doc = sampleChart('c1');
    expect(parseChartDoc(null)).toBeNull();
    expect(parseChartDoc({ ...doc, schemaVersion: CHART_SCHEMA_VERSION + 1 })).toBeNull();
    expect(parseChartDoc({ ...doc, schemaVersion: 0 })).toBeNull();
    expect(parseChartDoc({ ...doc, profile: 'jazzy' })).toBeNull();
    expect(parseChartDoc({ ...doc, reading: 'maybe' })).toBeNull();
    expect(parseChartDoc({ ...doc, chords: [{ id: 'a' }] })).toBeNull();
    expect(parseChartDoc({ ...doc, chords: 'no' })).toBeNull();
    expect(parseChartDoc({ ...doc, id: '' })).toBeNull();
  });
});

describe('chart documents with a reharmonized version (schema version 2)', () => {
  const kept: ChartReharm = { id: 'r1', rule: 'secondary-dominant', from: { id: 'a', symbol: 'Em7b5', beats: 4 }, target: { id: 'b', symbol: 'A7' }, to: [{ symbol: 'Em7b5', beats: 2 }, { symbol: 'E7', beats: 2 }] };
  const swap: ChartReharm = { id: 'r2', rule: 'tritone', from: { id: 'b', symbol: 'A7', beats: 4 }, target: null, to: [{ symbol: 'Eb7', beats: 4 }] };
  const json = (v: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(v)) as Record<string, unknown>;

  it('is version 2', () => {
    expect(CHART_SCHEMA_VERSION).toBe(2);
    expect(sampleChart('c1').schemaVersion).toBe(2);
  });

  it('reads a version 1 chart as it was, with no key, nothing kept and the original showing', () => {
    const { key: _key, reharm: _reharm, version: _version, ...old } = json(sampleChart('c1'));
    const v1 = { ...old, schemaVersion: 1 };
    expect(Object.keys(v1)).not.toContain('reharm');
    const read = parseChartDoc(v1);
    expect(read).toEqual({ ...sampleChart('c1'), key: null, reharm: [], version: 'original' });
    expect(read?.schemaVersion).toBe(2);
    expect(read?.chords.map((c) => c.symbol)).toEqual(['Em7b5', 'A7']);
    expect(read?.pins).toEqual({ a: 'x-7-8-5-8-x' });
  });

  it('round-trips the key, the kept substitutions and the version showing', () => {
    const doc = sampleChart('c1', { key: { tonic: 'Bb', mode: 'minor' }, reharm: [kept, swap], version: 'reharm' });
    expect(parseChartDoc(json(doc))).toEqual(doc);
  });

  it('leaves out a kept substitution that is not well formed and keeps the chart and the others', () => {
    const bad: unknown[] = [
      { ...kept, id: 'x1', rule: 'modal-interchange' },
      { ...kept, id: 'x2', to: [] },
      // The new chords must last exactly as long as the chord they stand for.
      { ...kept, id: 'x3', to: [{ symbol: 'Em7b5', beats: 2 }, { symbol: 'E7', beats: 1 }] },
      { ...kept, id: 'x4', to: [{ symbol: 'E7', beats: 0 }, { symbol: 'E7', beats: 4 }] },
      { ...kept, id: 'x5', from: { id: 'a', symbol: 'Em7b5' } },
      { ...kept, id: 'x6', target: { id: 7 } },
      { ...kept, id: '' },
      // The same id twice: the first one stands.
      { ...swap, id: 'r1' },
      'nonsense',
    ];
    const read = parseChartDoc({ ...json(sampleChart('c1')), reharm: [kept, ...bad, swap], version: 'reharm' });
    expect(read?.reharm).toEqual([kept, swap]);
    expect(read?.chords).toHaveLength(2);
  });

  it('falls back to no key for a key it cannot read, and to the original when nothing is kept', () => {
    const base = json(sampleChart('c1'));
    expect(parseChartDoc({ ...base, key: { tonic: 'H', mode: 'major' } })?.key).toBeNull();
    expect(parseChartDoc({ ...base, key: { tonic: 'C', mode: 'dorian' } })?.key).toBeNull();
    expect(parseChartDoc({ ...base, key: { tonic: 'F#', mode: 'minor' } })?.key).toEqual({ tonic: 'F#', mode: 'minor' });
    expect(parseChartDoc({ ...base, version: 'reharm', reharm: [] })?.version).toBe('original');
    expect(parseChartDoc({ ...base, version: 'reharm', reharm: [kept] })?.version).toBe('reharm');
    expect(parseChartDoc({ ...base, version: 'something' })?.version).toBe('original');
  });

  it('a backup carries the reharmonized version to another device, and a version 1 backup still restores', async () => {
    const kvA = new MemoryKv();
    const storeA = createChartStore(kvA, memoryPages());
    await storeA.save(sampleChart('c1', { key: { tonic: 'D', mode: 'minor' }, reharm: [kept, swap], version: 'reharm' }));
    const file = JSON.parse(JSON.stringify(await exportAll(memoryRepos(kvA), kvA))) as { kv: Record<string, Record<string, unknown>> };
    // A chart saved before Reharmonize rides in the same backup.
    const { key: _key, reharm: _reharm, version: _version, ...old } = json(sampleChart('old'));
    file.kv[`${KV_CHART_PREFIX}old`] = { ...old, schemaVersion: 1 };

    const kvB = new MemoryKv();
    await importAll(memoryRepos(kvB), file, kvB);
    const storeB = createChartStore(kvB, memoryPages());
    const back = await storeB.get('c1');
    expect(back?.reharm).toEqual([kept, swap]);
    expect(back?.key).toEqual({ tonic: 'D', mode: 'minor' });
    expect(back?.version).toBe('reharm');
    expect(back?.chords.map((c) => c.symbol)).toEqual(['Em7b5', 'A7']);
    const oldBack = await storeB.get('old');
    expect(oldBack).toMatchObject({ schemaVersion: 2, reharm: [], key: null, version: 'original' });
    expect(oldBack?.chords.map((c) => c.symbol)).toEqual(['Em7b5', 'A7']);
    // Exporting again from the second device gives the same chart back.
    const again = JSON.parse(JSON.stringify(await exportAll(memoryRepos(kvB), kvB))) as { kv: Record<string, unknown> };
    expect(parseChartDoc(again.kv[`${KV_CHART_PREFIX}c1`])).toEqual(back);
  });
});

describe('chart store', () => {
  it('saves, lists newest first, reads back and deletes with the picture', async () => {
    const kv = new MemoryKv();
    const pages = memoryPages();
    const store = createChartStore(kv, pages);
    const older = sampleChart('old', { createdAt: '2026-01-01T00:00:00.000Z' });
    const newer = sampleChart('new', { createdAt: '2026-02-01T00:00:00.000Z' });
    const image = new Blob(['not really a jpeg'], { type: 'image/jpeg' });
    await store.save(older, image);
    await store.save(newer);
    expect((await store.list()).map((c) => c.id)).toEqual(['new', 'old']);
    expect(await store.image('old')).toBe(image);
    expect((await store.get('old'))?.page?.hasImage).toBe(true);
    expect(await kv.keys()).toEqual([`${KV_CHART_PREFIX}old`, `${KV_CHART_PREFIX}new`]);
    await store.remove('old');
    expect(await store.get('old')).toBeUndefined();
    expect(await store.image('old')).toBeUndefined();
    expect((await store.list()).map((c) => c.id)).toEqual(['new']);
  });

  it('keeps a typed chart without a page picture', async () => {
    const store = createChartStore(new MemoryKv(), memoryPages());
    const saved = await store.save(sampleChart('t', { page: null, reading: 'typed' }));
    expect(saved.page).toBeNull();
    expect((await store.get('t'))?.page).toBeNull();
  });

  it('skips a stored entry it cannot read instead of failing the list', async () => {
    const kv = new MemoryKv();
    await kv.set(`${KV_CHART_PREFIX}bad`, { schemaVersion: 99 });
    const store = createChartStore(kv, memoryPages());
    await store.save(sampleChart('ok'));
    expect((await store.list()).map((c) => c.id)).toEqual(['ok']);
  });
});

describe('charts in a backup (PLAN R87)', () => {
  it('are not device-local: a backup carries the chord data and not the page picture', async () => {
    expect(isReservedKvKey(`${KV_CHART_PREFIX}c1`)).toBe(false);
    const kv = new MemoryKv();
    const repos = memoryRepos(kv);
    const store = createChartStore(kv, memoryPages());
    await store.save(sampleChart('c1'), new Blob(['page']));
    const file = await exportAll(repos, kv);
    expect(Object.keys(file.kv)).toEqual([`${KV_CHART_PREFIX}c1`]);
    const text = JSON.stringify(file);
    expect(text).not.toContain('"page"'.concat(':', '{}'));
    // The document says where the picture was; the picture itself is not in the file.
    expect(text.length).toBeLessThan(5000);
  });

  it('restore on another device with the chords, the shapes the player chose and no picture', async () => {
    const kvA = new MemoryKv();
    const storeA = createChartStore(kvA, memoryPages());
    await storeA.save(sampleChart('c1'), new Blob(['page']));
    const file = JSON.parse(JSON.stringify(await exportAll(memoryRepos(kvA), kvA))) as unknown;

    const kvB = new MemoryKv();
    const pagesB = memoryPages();
    await importAll(memoryRepos(kvB), file, kvB);
    const storeB = createChartStore(kvB, pagesB);
    const back = await storeB.get('c1');
    expect(back?.chords.map((c) => c.symbol)).toEqual(['Em7b5', 'A7']);
    expect(back?.pins).toEqual({ a: 'x-7-8-5-8-x' });
    expect(back?.page).toEqual({ width: 1000, height: 1400, hasImage: false });
    expect(await storeB.image('c1')).toBeUndefined();
  });

  it('leave out a chart this version cannot read and still restore the rest', async () => {
    const kv = new MemoryKv();
    const repos = memoryRepos(kv);
    const base = JSON.parse(JSON.stringify(await exportAll(repos, kv))) as { kv: Record<string, JsonValue> };
    base.kv[`${KV_CHART_PREFIX}good`] = JSON.parse(JSON.stringify(sampleChart('good'))) as JsonValue;
    base.kv[`${KV_CHART_PREFIX}newer`] = { ...JSON.parse(JSON.stringify(sampleChart('newer'))), schemaVersion: 7 } as JsonValue;
    base.kv[`${KV_CHART_PREFIX}wrongkey`] = JSON.parse(JSON.stringify(sampleChart('other'))) as JsonValue;
    base.kv['unrelated'] = 'kept';
    const parsed = parseExportFile(base);
    expect(Object.keys(parsed.kv).sort()).toEqual([`${KV_CHART_PREFIX}good`, 'unrelated']);
    const target = new MemoryKv();
    await importAll(memoryRepos(target), base, target);
    expect((await target.keys()).filter((k) => !isReservedKvKey(k)).sort()).toEqual([`${KV_CHART_PREFIX}good`, 'unrelated']);
  });

  it('sanitiseChartEntries reports what it dropped', () => {
    const r = sanitiseChartEntries({ [`${KV_CHART_PREFIX}x`]: 3, other: 'v' });
    expect(r.dropped).toEqual([`${KV_CHART_PREFIX}x`]);
    expect(r.kv).toEqual({ other: 'v' });
  });
});
