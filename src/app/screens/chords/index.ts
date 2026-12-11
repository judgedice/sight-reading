import { createElement, lazy, Suspense } from 'react';
import type { ScreenOverrides } from '../../routes.tsx';
import type { ScreenComponent, ScreenProps } from '../../route-types.ts';
import type { ChordsServices } from './services.ts';

export type { ChartInstrument, ChordsServices, ChordVideoServices, ProgressionSound, ProgressionState } from './services.ts';
export type { ChordAudio, ChordsSound } from './chord-player.ts';

/**
 * Route overrides for the charts (`#/charts`, `#/charts/:id`: add and read) and Play (`#/play`, `#/play/:id`: play over a chart). The section is one lazy chunk: nothing of it loads until the player
 * opens it, and the page reader (src/chordsheet) loads only when a page is added.
 */
export function chordsScreenOverrides(services: ChordsServices): ScreenOverrides {
  const Lazy = lazy(() => import('./ChordsRoute.tsx').then((m) => ({ default: m.createChordsRoute(services) })));
  const Route: ScreenComponent = (props: ScreenProps) => createElement(Suspense, { fallback: null }, createElement(Lazy, props));
  return { charts: Route, 'charts.chart': Route, play: Route, 'play.chart': Route };
}
