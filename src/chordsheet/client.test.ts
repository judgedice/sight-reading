import { describe, expect, it } from 'vitest';
import { createPageReader, ReadCancelled, type WorkerLike } from './client.ts';
import { paintPagePixels } from '../../tools/chordsheet/paint-pixels.ts';
import { planPage } from '../../tools/chordsheet/page-plan.ts';
import { guitarGrammar } from './guitar-grammar.ts';
import type { PageImage } from './types.ts';
import { serveReader, type WorkerScopeLike } from './worker-core.ts';
import type { FromWorker, ToWorker } from './worker-protocol.ts';

/** An in-process worker: the real server on one end of a pair of queues, delivered asynchronously. */
function fakeWorker(grammar = guitarGrammar): { worker: WorkerLike; state: { terminated: number; created: number } } {
  const state = { terminated: 0, created: 0 };
  const inbound: ((e: { data: ToWorker }) => void)[] = [];
  const outbound: ((e: { data: FromWorker }) => void)[] = [];
  let dead = false;
  const scope: WorkerScopeLike = {
    postMessage: (m) => void queueMicrotask(() => !dead && outbound.forEach((l) => l({ data: m }))),
    addEventListener: (_t, l) => void inbound.push(l),
  };
  serveReader(scope, grammar);
  state.created++;
  const worker: WorkerLike = {
    postMessage: (m) => void setTimeout(() => !dead && inbound.forEach((l) => l({ data: structuredClone(m) })), 0),
    terminate: () => {
      dead = true;
      state.terminated++;
    },
    addEventListener: ((type: string, l: never) => {
      if (type === 'message') outbound.push(l);
    }) as WorkerLike['addEventListener'],
  };
  return { worker, state };
}

function pageOf(seed: number, width = 1000): PageImage {
  const plan = planPage({ seed, width });
  const painted = paintPagePixels(plan, { seed, noise: 3 });
  return { index: 0, width: painted.gray.width, height: painted.gray.height, gray: painted.gray, display: new Blob([]), source: 'image' };
}

describe('createPageReader', () => {
  it('reads a page in the worker, reports progress in order and returns the systems and items', async () => {
    const { worker } = fakeWorker();
    const reader = createPageReader({ createWorker: () => worker });
    const seen: number[] = [];
    const page = pageOf(1);
    const reading = await reader.read(page, { onProgress: (p) => seen.push(p.fraction) });
    expect(reading.systems).toHaveLength(6);
    expect(reading.pageIndex).toBe(0);
    expect(seen.length).toBeGreaterThan(3);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(1);
    // The page's own pixels are copied, not detached, so the screen can keep drawing from them.
    expect(page.gray.data.byteLength).toBe(page.width * page.height);
    reader.dispose();
  });

  it('rejects with ReadCancelled when the signal aborts, terminates the worker and starts a new one next time', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const reader = createPageReader({
      createWorker: () => {
        const w = fakeWorker();
        workers.push(w);
        return w.worker;
      },
    });
    const ctl = new AbortController();
    const first = reader.read(pageOf(2), { signal: ctl.signal });
    ctl.abort();
    await expect(first).rejects.toBeInstanceOf(ReadCancelled);
    expect(workers[0]!.state.terminated).toBe(1);
    const second = await reader.read(pageOf(2));
    expect(second.systems).toHaveLength(6);
    expect(workers).toHaveLength(2);
    reader.dispose();
  });

  it('rejects at once when the signal is already aborted, and refuses two reads at a time', async () => {
    const reader = createPageReader({ createWorker: () => fakeWorker().worker });
    const ctl = new AbortController();
    ctl.abort();
    await expect(reader.read(pageOf(3), { signal: ctl.signal })).rejects.toBeInstanceOf(ReadCancelled);
    const running = reader.read(pageOf(3));
    await expect(reader.read(pageOf(3))).rejects.toThrow('already being read');
    await running;
    reader.dispose();
  });

  it('turns an error message from the worker into a rejected read', async () => {
    let listener: ((e: { data: FromWorker }) => void) | undefined;
    const worker: WorkerLike = {
      postMessage: (m) => void queueMicrotask(() => listener?.({ data: { type: 'error', id: m.id, message: 'matcher failed' } })),
      terminate: () => undefined,
      addEventListener: ((type: string, l: never) => {
        if (type === 'message') listener = l;
      }) as WorkerLike['addEventListener'],
    };
    const reader = createPageReader({ createWorker: () => worker });
    await expect(reader.read(pageOf(4))).rejects.toThrow('matcher failed');
    // The reader is free again for the next page.
    await expect(reader.read(pageOf(4))).rejects.toThrow('matcher failed');
    reader.dispose();
  });

  it('the worker server answers a bad message with an error, not silence', async () => {
    const sent: FromWorker[] = [];
    let handler: ((e: { data: ToWorker }) => void) | undefined;
    serveReader({ postMessage: (m) => void sent.push(m), addEventListener: (_t, l) => void (handler = l) }, guitarGrammar);
    handler?.({ data: { type: 'read', id: 7, pageIndex: 0, width: 10, height: 10, gray: -1 as unknown as ArrayBuffer } });
    expect(sent[0]).toEqual({ type: 'ready' });
    expect(sent[1]).toMatchObject({ type: 'error', id: 7 });
  });
});
