/**
 * The worker side of the page reader: answers `read` messages with a page reading. `serveReader` takes the grammar, so an
 * app composition can bind the real parser and matcher; `reader.worker.ts` is the default binding.
 * Cancelling is done by the client terminating the worker; a read is one synchronous run of a few hundred milliseconds
 * to a few seconds per page.
 */
import { glyphModel } from './glyph-model.ts';
import { readPageGray } from './pipeline.ts';
import type { ChordGrammar } from './types.ts';
import type { FromWorker, ToWorker } from './worker-protocol.ts';

/** The slice of a worker global scope the server needs (also satisfied by a MessagePort in tests). */
export interface WorkerScopeLike {
  postMessage(message: FromWorker): void;
  addEventListener(type: 'message', listener: (e: { data: ToWorker }) => void): void;
}

export function serveReader(scope: WorkerScopeLike, grammar: ChordGrammar, now?: () => number): void {
  scope.addEventListener('message', (e) => {
    const msg = e.data;
    if (msg.type !== 'read') return;
    try {
      const gray = { width: msg.width, height: msg.height, data: new Uint8Array(msg.gray) };
      const reading = readPageGray(
        gray,
        msg.pageIndex,
        { grammar, model: glyphModel() },
        {
          onProgress: (p) => scope.postMessage({ type: 'progress', id: msg.id, stage: p.stage, fraction: p.fraction }),
          ...(now ? { now } : {}),
        },
      );
      scope.postMessage({ type: 'result', id: msg.id, reading });
    } catch (err) {
      scope.postMessage({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  });
  scope.postMessage({ type: 'ready' });
}
