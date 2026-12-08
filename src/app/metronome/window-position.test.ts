import { describe, expect, it } from 'vitest';
import { clampPosition, loadPosition, savePosition } from './window-position.ts';

const VIEW = { width: 1280, height: 800 };
const SIZE = { width: 384, height: 200 };

describe('clampPosition', () => {
  it('leaves a position inside the viewport alone', () => {
    expect(clampPosition({ x: 100, y: 120 }, SIZE, VIEW)).toEqual({ x: 100, y: 120 });
  });
  it('keeps the whole window inside, with room at every edge', () => {
    expect(clampPosition({ x: -50, y: -9 }, SIZE, VIEW)).toEqual({ x: 8, y: 8 });
    expect(clampPosition({ x: 5000, y: 5000 }, SIZE, VIEW)).toEqual({ x: 1280 - 384 - 8, y: 800 - 200 - 8 });
  });
  it('puts a window larger than the viewport at the top left edge', () => {
    expect(clampPosition({ x: 300, y: 300 }, { width: 2000, height: 1000 }, VIEW)).toEqual({ x: 8, y: 8 });
  });
  it('rounds to whole pixels', () => {
    expect(clampPosition({ x: 10.6, y: 20.4 }, SIZE, VIEW)).toEqual({ x: 11, y: 20 });
  });
});

describe('the saved position', () => {
  const store = (initial?: unknown) => {
    const m = new Map<string, unknown>(initial === undefined ? [] : [['metronomeWindow', initial]]);
    return { m, kv: { get: async (k: string) => m.get(k), set: async (k: string, v: unknown) => void m.set(k, v) } as never };
  };
  it('reads back what was saved', async () => {
    const s = store();
    await savePosition(s.kv, { x: 12, y: 34 });
    expect(await loadPosition(s.kv)).toEqual({ x: 12, y: 34 });
  });
  it('is null when nothing, or something unreadable, was saved', async () => {
    expect(await loadPosition(store().kv)).toBeNull();
    expect(await loadPosition(store('left').kv)).toBeNull();
    expect(await loadPosition(store({ x: 'a', y: 2 }).kv)).toBeNull();
    expect(await loadPosition(store({ x: Number.NaN, y: 2 }).kv)).toBeNull();
  });
  it('survives storage that fails', async () => {
    const broken = { get: async () => Promise.reject(new Error('x')), set: async () => Promise.reject(new Error('x')) } as never;
    expect(await loadPosition(broken)).toBeNull();
    await expect(savePosition(broken, { x: 1, y: 2 })).resolves.toBeUndefined();
  });
});
