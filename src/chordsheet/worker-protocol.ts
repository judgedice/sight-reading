/** Messages between the page-reader client (main thread) and its worker. Plain data only. */
import type { PageReading, ReadStage } from './types.ts';

export type ToWorker =
  | {
      readonly type: 'read';
      readonly id: number;
      readonly pageIndex: number;
      readonly width: number;
      readonly height: number;
      /** Grey pixels, transferred. */
      readonly gray: ArrayBuffer;
    };

export type FromWorker =
  | { readonly type: 'ready' }
  | { readonly type: 'progress'; readonly id: number; readonly stage: ReadStage; readonly fraction: number }
  | { readonly type: 'result'; readonly id: number; readonly reading: PageReading }
  | { readonly type: 'error'; readonly id: number; readonly message: string };
