import { describe, expect, it } from 'vitest';
import type { KeyValue } from '../core/platform.ts';
import type { JsonValue } from '../core/types.ts';
import { decodeWav, encodeWav, normalised, REC_KEEP, RecordingStore, type RecordingBytes } from './recordings.ts';

function memory(): { kv: KeyValue; bytes: RecordingBytes; files: Map<string, Uint8Array> } {
  const m = new Map<string, JsonValue>();
  const files = new Map<string, Uint8Array>();
  const kv = {
    get: async (k: string) => m.get(k),
    set: async (k: string, v: JsonValue) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
    keys: async () => [...m.keys()],
  } as unknown as KeyValue;
  const bytes: RecordingBytes = {
    get: async (id) => files.get(id),
    put: async (id, b) => void files.set(id, b),
    delete: async (id) => void files.delete(id),
  };
  return { kv, bytes, files };
}

describe('recordings', () => {
  it('a WAV file reads back as it was written', () => {
    const x = Float32Array.from([0, 0.5, -0.5, 0.25]);
    const back = decodeWav(encodeWav(x, 48000));
    expect(back?.sampleRate).toBe(48000);
    expect(Array.from(back?.samples ?? []).map((v) => Math.round(v * 100) / 100)).toEqual([0, 0.5, -0.5, 0.25]);
    expect(decodeWav(new Uint8Array(50))).toBeNull();
  });

  it('brings the peak to 0.8 and leaves silence alone', () => {
    expect(Math.max(...normalised(Float32Array.from([0.1, -0.2])).map(Math.abs))).toBeCloseTo(0.8, 5);
    expect(Array.from(normalised(new Float32Array(3)))).toEqual([0, 0, 0]);
  });

  it('keeps the last tries and reads one back from storage', async () => {
    const { kv, bytes, files } = memory();
    const store = new RecordingStore(kv, bytes);
    for (let i = 0; i < REC_KEEP + 2; i++) await store.put({ attemptId: `a${i}`, musicAtSec: i, bpm: 60 }, 48000, Float32Array.from([0.5]));
    expect(files.size).toBe(REC_KEEP);
    expect(files.has('a0')).toBe(false);
    const again = await new RecordingStore(kv, bytes).get('a5');
    expect(again).toMatchObject({ attemptId: 'a5', musicAtSec: 5, bpm: 60, sampleRate: 48000 });
    expect(await store.get('a0')).toBeNull();
  });

  it('counts what is kept and clears all of it', async () => {
    const { kv, bytes, files } = memory();
    const store = new RecordingStore(kv, bytes);
    expect(await store.count()).toBe(0);
    for (let i = 0; i < 3; i++) await store.put({ attemptId: `a${i}`, musicAtSec: i, bpm: 60 }, 48000, Float32Array.from([0.5]));
    expect(await store.count()).toBe(3);
    await store.clear();
    expect(await store.count()).toBe(0);
    expect(files.size).toBe(0);
    expect(await store.get('a2')).toBeNull();
    expect(await new RecordingStore(kv, bytes).get('a1')).toBeNull();
    await store.clear();
    expect(await store.count()).toBe(0);
  });

  it('keeps clearing when one file will not delete, keeps that file in the index and reports it', async () => {
    const { kv, bytes, files } = memory();
    const store = new RecordingStore(kv, { ...bytes, delete: async (id) => (id === 'a0' ? Promise.reject(new Error('x')) : bytes.delete(id)) });
    for (let i = 0; i < 3; i++) await store.put({ attemptId: `a${i}`, musicAtSec: i, bpm: 60 }, 48000, Float32Array.from([0.5]));
    await expect(store.clear()).rejects.toThrow('1 of 3');
    expect(await store.count()).toBe(1);
    expect([...files.keys()]).toEqual(['a0']);
    // The file is still known, so deleting again (once it can) clears it.
    const healed = new RecordingStore(kv, bytes);
    await healed.clear();
    expect(await healed.count()).toBe(0);
    expect(files.size).toBe(0);
  });

  it('drops the recording already loaded when cleared, even one whose file would not delete', async () => {
    const { kv, bytes } = memory();
    let reads = 0;
    const store = new RecordingStore(kv, {
      ...bytes,
      get: async (id) => (reads++, bytes.get(id)),
      delete: async () => Promise.reject(new Error('x')),
    });
    await store.put({ attemptId: 'a0', musicAtSec: 0, bpm: 60 }, 48000, Float32Array.from([0.5]));
    expect(await store.get('a0')).not.toBeNull();
    expect(reads).toBe(0);
    await expect(store.clear()).rejects.toThrow();
    expect(await store.get('a0')).not.toBeNull();
    expect(reads).toBe(1);
  });

  it('does not keep a recording that was read while it was cleared', async () => {
    const { kv, bytes } = memory();
    const store = new RecordingStore(kv, bytes);
    await store.put({ attemptId: 'a0', musicAtSec: 0, bpm: 60 }, 48000, Float32Array.from([0.5]));
    const other = new RecordingStore(kv, { ...bytes, get: async (id) => (await Promise.resolve(), bytes.get(id)) });
    const reading = other.get('a0');
    await other.clear();
    expect(await reading).toBeNull();
    expect(await other.get('a0')).toBeNull();
  });

  it('keeps an evicted file in the index when it will not delete', async () => {
    const { kv, bytes } = memory();
    const store = new RecordingStore(kv, { ...bytes, delete: async (id) => (id === 'a0' ? Promise.reject(new Error('x')) : bytes.delete(id)) });
    for (let i = 0; i < REC_KEEP + 1; i++) await store.put({ attemptId: `a${i}`, musicAtSec: i, bpm: 60 }, 48000, Float32Array.from([0.5]));
    expect(await store.count()).toBe(REC_KEEP + 1);
  });
});
