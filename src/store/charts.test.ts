import { describe, expect, it } from 'vitest';
import { exportAll, importAll, parseExportFile } from './export-import.ts';
import { KV_CHART_PREFIX, createChartStore, memoryPages, parseChartDoc, sanitiseChartEntries } from './charts.ts';
import { isReservedKvKey } from './keys.ts';
import { MemoryKv, memoryRepos, sampleChart } from './test-data.ts';
import type { JsonValue } from '../core/types.ts';

describe('chart documents', () => {
  it('round-trips through its own parser', () => {
    const doc = sampleChart('c1');
    expect(parseChartDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it('rejects what is not a chart this version can read', () => {
    const doc = sampleChart('c1');
    expect(parseChartDoc(null)).toBeNull();
    expect(parseChartDoc({ ...doc, schemaVersion: 2 })).toBeNull();
    expect(parseChartDoc({ ...doc, profile: 'jazzy' })).toBeNull();
    expect(parseChartDoc({ ...doc, reading: 'maybe' })).toBeNull();
    expect(parseChartDoc({ ...doc, chords: [{ id: 'a' }] })).toBeNull();
    expect(parseChartDoc({ ...doc, chords: 'no' })).toBeNull();
    expect(parseChartDoc({ ...doc, id: '' })).toBeNull();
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
