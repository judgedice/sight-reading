/**
 * Main-thread client of the page reader: runs the heavy analysis in a worker, with progress callbacks and cancellation
 * (an AbortSignal terminates the worker; the next read starts a fresh one).
 */
import { ReadCancelled } from './pipeline.ts';
import type { PageImage, PageReading, ReadProgress } from './types.ts';
import type { FromWorker, ToWorker } from './worker-protocol.ts';

export { ReadCancelled };

export interface WorkerLike {
  postMessage(message: ToWorker, transfer: Transferable[]): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (e: { data: FromWorker }) => void): void;
  addEventListener(type: 'error', listener: (e: { message?: string }) => void): void;
}

export interface PageReaderOptions {
  /** Creates the worker. The default is the bundled worker with the guitar grammar. */
  readonly createWorker?: () => WorkerLike;
}

export interface ReadOptions {
  readonly onProgress?: (p: ReadProgress) => void;
  readonly signal?: AbortSignal;
}

export interface PageReader {
  read(page: PageImage, options?: ReadOptions): Promise<PageReading>;
  /** Stops any read in progress and releases the worker. */
  dispose(): void;
}

const defaultWorker = (): WorkerLike => new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

export function createPageReader(options: PageReaderOptions = {}): PageReader {
  const create = options.createWorker ?? defaultWorker;
  let worker: WorkerLike | null = null;
  let nextId = 1;
  let pending: { id: number; resolve: (r: PageReading) => void; reject: (e: Error) => void; onProgress: ((p: ReadProgress) => void) | undefined } | null = null;

  const drop = (reason: Error): void => {
    const p = pending;
    pending = null;
    worker?.terminate();
    worker = null;
    p?.reject(reason);
  };

  const ensure = (): WorkerLike => {
    if (worker) return worker;
    const w = create();
    w.addEventListener('message', (e) => {
      const m = e.data;
      if (m.type === 'ready' || !pending || m.id !== pending.id) return;
      if (m.type === 'progress') pending.onProgress?.({ stage: m.stage, fraction: m.fraction });
      else if (m.type === 'result') {
        const p = pending;
        pending = null;
        p.resolve(m.reading);
      } else {
        const p = pending;
        pending = null;
        p.reject(new Error(m.message));
      }
    });
    w.addEventListener('error', (e) => drop(new Error(e.message ?? 'The page reader stopped unexpectedly.')));
    worker = w;
    return w;
  };

  return {
    read(page, opts = {}) {
      if (opts.signal?.aborted) return Promise.reject(new ReadCancelled());
      if (pending) return Promise.reject(new Error('A page is already being read.'));
      const w = ensure();
      const id = nextId++;
      return new Promise<PageReading>((resolve, reject) => {
        pending = { id, resolve, reject, onProgress: opts.onProgress };
        opts.signal?.addEventListener('abort', () => drop(new ReadCancelled()), { once: true });
        const copy = page.gray.data.slice().buffer as ArrayBuffer;
        w.postMessage({ type: 'read', id, pageIndex: page.index, width: page.width, height: page.height, gray: copy }, [copy]);
      });
    },
    dispose() {
      drop(new ReadCancelled());
    },
  };
}
