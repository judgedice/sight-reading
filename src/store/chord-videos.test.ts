import { describe, expect, it } from 'vitest';
import type { JsonValue } from '../core/types.ts';
import {
  CHORD_VIDEO_SCHEMA_VERSION,
  KV_CHORD_VIDEO_PREFIX,
  createChordVideoStore,
  emptyOverrides,
  hideVideo,
  markRight,
  parseOverrides,
  sanitiseChordVideoEntries,
  setOwnVideo,
  setStartOf,
} from './chord-videos.ts';
import { exportAll, importAll, parseExportFile } from './export-import.ts';
import { KV_CHORD_VIDEO_NOTICE, isReservedKvKey } from './keys.ts';
import { MemoryKv, memoryRepos } from './test-data.ts';

const ID_A = 'PhgZDrnb6D0';
const ID_B = 'YkOuCGH3XhM';
const PATTERN = '7alt-b7-3-b13-#9';

function sample() {
  let o = emptyOverrides(PATTERN);
  o = markRight(o, ID_A, 42);
  o = hideVideo(o, ID_B);
  return setOwnVideo(o, { videoId: 'dQw4w9WgXcQ', startSec: 7 });
}
const json = (v: unknown): JsonValue => JSON.parse(JSON.stringify(v)) as JsonValue;

describe('clip decisions', () => {
  it('edit as asked: right moment, start here, wrong video, own link', () => {
    let o = emptyOverrides('p');
    o = setStartOf(o, ID_A, 30.4);
    expect(o.marks[ID_A]).toEqual({ startSec: 30, confirmed: false });
    o = markRight(o, ID_A, null);
    expect(o.marks[ID_A]).toEqual({ startSec: 30, confirmed: true });
    o = setStartOf(o, ID_A, 12);
    expect(o.marks[ID_A]).toEqual({ startSec: 12, confirmed: true });
    o = hideVideo(o, ID_A);
    expect(o.marks[ID_A]).toBeUndefined();
    expect(o.hidden).toEqual([ID_A]);
    expect(hideVideo(o, ID_A).hidden).toEqual([ID_A]);
    o = setOwnVideo(o, { videoId: ID_B, startSec: null });
    o = setStartOf(o, ID_B, 5);
    expect(o.own).toEqual({ videoId: ID_B, startSec: 5 });
    expect(hideVideo(o, ID_B).own).toBeNull();
  });

  it('round-trip through their own parser', () => {
    const o = sample();
    expect(parseOverrides(json(o))).toEqual(o);
  });

  it('refuse what is not an id or a second', () => {
    const o = sample();
    expect(parseOverrides({ ...json(o) as object, schemaVersion: 2 })).toBeNull();
    expect(parseOverrides({ ...json(o) as object, patternId: '' })).toBeNull();
    expect(parseOverrides({ ...json(o) as object, hidden: ['not an id'] })).toBeNull();
    expect(parseOverrides({ ...json(o) as object, own: { videoId: 'javascript:1', startSec: null } })).toBeNull();
    expect(parseOverrides({ ...json(o) as object, own: { videoId: ID_A, startSec: -1 } })).toBeNull();
    expect(parseOverrides({ ...json(o) as object, own: { videoId: ID_A, startSec: 1.5 } })).toBeNull();
    expect(parseOverrides({ ...json(o) as object, marks: { [ID_A]: { startSec: 1e9, confirmed: true } } })).toBeNull();
    expect(parseOverrides({ ...json(o) as object, marks: { 'x y': { startSec: 1, confirmed: true } } })).toBeNull();
    expect(parseOverrides(null)).toBeNull();
  });
});

describe('clip decisions in the store', () => {
  it('are kept under chordvideos:<patternId>, read back, and an emptied one is removed', async () => {
    const kv = new MemoryKv();
    const store = createChordVideoStore(kv);
    await store.save(sample());
    expect(await kv.keys()).toEqual([`${KV_CHORD_VIDEO_PREFIX}${PATTERN}`]);
    expect(await store.all()).toEqual({ [PATTERN]: sample() });
    await store.save(emptyOverrides(PATTERN));
    expect(await kv.keys()).toEqual([]);
  });

  it('skip a stored entry that cannot be read', async () => {
    const kv = new MemoryKv();
    await kv.set(`${KV_CHORD_VIDEO_PREFIX}bad`, { schemaVersion: CHORD_VIDEO_SCHEMA_VERSION, patternId: 'other' });
    expect(await createChordVideoStore(kv).all()).toEqual({});
  });
});

describe('clip decisions in a backup', () => {
  it('are not device-local, and the notice is', () => {
    expect(isReservedKvKey(`${KV_CHORD_VIDEO_PREFIX}${PATTERN}`)).toBe(false);
    expect(isReservedKvKey(KV_CHORD_VIDEO_NOTICE)).toBe(true);
  });

  it('go into an export, come back on another device, and leave the notice behind', async () => {
    const kvA = new MemoryKv();
    await createChordVideoStore(kvA).save(sample());
    await kvA.set(KV_CHORD_VIDEO_NOTICE, true);
    const file = json(await exportAll(memoryRepos(kvA), kvA));
    expect(Object.keys((file as { kv: object }).kv)).toEqual([`${KV_CHORD_VIDEO_PREFIX}${PATTERN}`]);

    const kvB = new MemoryKv();
    await importAll(memoryRepos(kvB), file, kvB);
    expect(await createChordVideoStore(kvB).all()).toEqual({ [PATTERN]: sample() });
    expect(await kvB.get(KV_CHORD_VIDEO_NOTICE)).toBeUndefined();
  });

  it('leave out an entry this version cannot read, a hostile one, or one under another shape, and restore the rest', async () => {
    const base = json(await exportAll(memoryRepos(new MemoryKv()), new MemoryKv())) as { kv: Record<string, JsonValue> };
    base.kv[`${KV_CHORD_VIDEO_PREFIX}${PATTERN}`] = json(sample());
    base.kv[`${KV_CHORD_VIDEO_PREFIX}newer`] = { ...(json(emptyOverrides('newer')) as object), schemaVersion: 9 } as JsonValue;
    base.kv[`${KV_CHORD_VIDEO_PREFIX}evil`] = { ...(json(emptyOverrides('evil')) as object), own: { videoId: '<script>alert(1)</script>', startSec: 0 } } as JsonValue;
    base.kv[`${KV_CHORD_VIDEO_PREFIX}wrongkey`] = json(sample());
    base.kv['unrelated'] = 'kept';
    expect(Object.keys(parseExportFile(base).kv).sort()).toEqual([`${KV_CHORD_VIDEO_PREFIX}${PATTERN}`, 'unrelated']);
    const target = new MemoryKv();
    await importAll(memoryRepos(target), base, target);
    expect((await target.keys()).filter((k) => !isReservedKvKey(k)).sort()).toEqual([`${KV_CHORD_VIDEO_PREFIX}${PATTERN}`, 'unrelated']);
  });

  it('sanitiseChordVideoEntries reports what it dropped', () => {
    const r = sanitiseChordVideoEntries({ [`${KV_CHORD_VIDEO_PREFIX}x`]: 3, other: 'v' });
    expect(r.dropped).toEqual([`${KV_CHORD_VIDEO_PREFIX}x`]);
    expect(r.kv).toEqual({ other: 'v' });
  });
});
