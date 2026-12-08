/** What the Metronome needs from the composition root: its engine, which lives as long as the app does. */
import type { KeyValue } from '../../core/platform.ts';
import type { MetronomeController } from './controller.ts';

export interface MetronomeServices {
  controller: MetronomeController;
  /** Device-local storage for where the player left the window. Omitted: the window always opens in its usual place. */
  kv?: Pick<KeyValue, 'get' | 'set'>;
}
