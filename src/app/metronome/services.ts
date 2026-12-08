/** What the Metronome needs from the composition root: its engine, which lives as long as the app does. */
import type { MetronomeController } from './controller.ts';

export interface MetronomeServices {
  controller: MetronomeController;
}
