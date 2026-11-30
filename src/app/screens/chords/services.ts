/** What the Guitar chords screens need from the composition root. The screens never reach IndexedDB or the page reader directly. */
import { createContext, useContext } from 'react';
import type { ChartStore } from '../../../store/charts.ts';
import type { ReaderPort } from './reader.ts';

export interface ChordsServices {
  charts: ChartStore;
  /** Loads the page reader (its own chunk). Called when the player first adds a page. */
  loadReader(): Promise<ReaderPort>;
  /** A new unique id. */
  newId(): string;
  /** The time now, ISO 8601 UTC. */
  now(): string;
}

export const ChordsServicesContext = createContext<ChordsServices | null>(null);

export function useChordsServices(): ChordsServices {
  const s = useContext(ChordsServicesContext);
  if (!s) throw new Error('Guitar chords needs ChordsServicesContext');
  return s;
}
