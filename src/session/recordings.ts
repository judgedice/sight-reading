/**
 * The player's own recordings (owner's ruling, 2026-12-04): every listening try keeps its microphone signal at the
 * input's full band, on this device only, so Listen after a try plays what was played. The last REC_KEEP tries are
 * kept; older ones are deleted. Never part of a backup, never uploaded.
 *
 * Storage: a WAV file (16-bit mono) per attempt in a byte store, and an index in the device-local `kv` under `rec:`.
 */
import type { KeyValue } from '../core/platform.ts';
import type { JsonValue } from '../core/types.ts';

export const REC_KEEP = 20;
export const KV_REC_INDEX = 'rec:index';

/** Where the WAV files live (the app: IndexedDB). */
export interface RecordingBytes {
  get(id: string): Promise<Uint8Array | undefined>;
  put(id: string, bytes: Uint8Array): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface RecordingMeta {
  attemptId: string;
  /** Recording seconds at which bar 1 beat 1 sounds (the take's t0, moved by the round trip). */
  musicAtSec: number;
  /** The take's tempo. */
  bpm: number;
}

export interface StoredRecording extends RecordingMeta {
  sampleRate: number;
  samples: Float32Array;
}

/** Peak the stored signal is brought to, and the most gain used to get there (a quiet room is not made loud). */
const PEAK = 0.8;
const MAX_GAIN = 30;

/** The signal scaled so its peak is PEAK (at most MAX_GAIN). */
export function normalised(x: Float32Array): Float32Array {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i] as number));
  const g = peak > 0 ? Math.min(MAX_GAIN, PEAK / peak) : 1;
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = (x[i] as number) * g;
  return out;
}

/** A 16-bit mono WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string): void => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  tag(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, Math.round(sampleRate), true);
  v.setUint32(28, Math.round(sampleRate) * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + 2 * i, Math.max(-32768, Math.min(32767, Math.round((samples[i] as number) * 32767))), true);
  return out;
}

/** Reads a file `encodeWav` wrote; null for anything else. */
export function decodeWav(bytes: Uint8Array): { sampleRate: number; samples: Float32Array } | null {
  if (bytes.length < 44) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, false) !== 0x52494646 || v.getUint32(8, false) !== 0x57415645 || v.getUint16(20, true) !== 1 || v.getUint16(22, true) !== 1 || v.getUint16(34, true) !== 16) return null;
  const n = Math.min(v.getUint32(40, true), bytes.length - 44) >> 1;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = v.getInt16(44 + 2 * i, true) / 32767;
  return { sampleRate: v.getUint32(24, true), samples };
}

const isMeta = (m: unknown): m is RecordingMeta => {
  const o = m as Partial<RecordingMeta> | null;
  return !!o && typeof o.attemptId === 'string' && typeof o.musicAtSec === 'number' && typeof o.bpm === 'number';
};

export class RecordingStore {
  private last: StoredRecording | null = null;
  /** Bumped by `clear`, so a recording read before it is never kept after it. */
  private epoch = 0;

  constructor(
    private readonly kv: KeyValue,
    private readonly bytes: RecordingBytes,
  ) {}

  private async index(): Promise<RecordingMeta[]> {
    const v = await this.kv.get(KV_REC_INDEX);
    return Array.isArray(v) ? (v as unknown[]).filter(isMeta) : [];
  }

  /** Stores a try's recording (its WAV file is returned) and forgets the ones beyond REC_KEEP. */
  async put(meta: RecordingMeta, sampleRate: number, samples: Float32Array): Promise<Uint8Array> {
    const wav = encodeWav(samples, sampleRate);
    await this.bytes.put(meta.attemptId, wav);
    const idx = (await this.index()).filter((m) => m.attemptId !== meta.attemptId);
    idx.push({ attemptId: meta.attemptId, musicAtSec: meta.musicAtSec, bpm: meta.bpm });
    // A file that will not delete stays in the index, so it is counted, shown and tried again, never orphaned.
    const stuck = await this.deleteAll(idx.splice(0, Math.max(0, idx.length - REC_KEEP)));
    await this.kv.set(KV_REC_INDEX, [...stuck, ...idx] as unknown as JsonValue);
    this.last = { ...meta, sampleRate, samples };
    return wav;
  }

  /** How many recordings are kept now. */
  async count(): Promise<number> {
    return (await this.index()).length;
  }

  /** Deletes the files of these recordings; returns the ones that would not delete. */
  private async deleteAll(metas: readonly RecordingMeta[]): Promise<RecordingMeta[]> {
    const results = await Promise.all(metas.map((m) => this.bytes.delete(m.attemptId).then(() => true, () => false)));
    return metas.filter((_, i) => !results[i]);
  }

  /**
   * Deletes every kept recording, and forgets the one already loaded for Listen. A file that will not delete does not
   * stop the rest, stays in the index (so the count is true and a later delete tries it again), and makes this reject.
   */
  async clear(): Promise<void> {
    const idx = await this.index();
    this.last = null;
    this.epoch++;
    const stuck = await this.deleteAll(idx);
    if (stuck.length === 0) await this.kv.delete(KV_REC_INDEX);
    else await this.kv.set(KV_REC_INDEX, stuck as unknown as JsonValue);
    if (stuck.length > 0) throw new Error(`${stuck.length} of ${idx.length} recordings could not be deleted`);
  }

  async get(attemptId: string): Promise<StoredRecording | null> {
    if (this.last?.attemptId === attemptId) return this.last;
    const epoch = this.epoch;
    const meta = (await this.index()).find((m) => m.attemptId === attemptId);
    const file = meta ? await this.bytes.get(attemptId) : undefined;
    const wav = file ? decodeWav(file) : null;
    if (!meta || !wav || epoch !== this.epoch) return null;
    this.last = { ...meta, ...wav };
    return this.last;
  }
}
