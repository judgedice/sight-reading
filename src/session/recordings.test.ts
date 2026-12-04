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
});
