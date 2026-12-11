import './chords.css';
import { createElement } from 'react';
import type { ScreenComponent, ScreenProps } from '../../route-types.ts';
import { ChartScreen } from './ChartScreen.tsx';
import { ListScreen } from './ListScreen.tsx';
import { PlayListScreen } from './PlayListScreen.tsx';
import { ChordsServicesContext, type ChordsServices } from './services.ts';

function ChordsRoute({ route }: ScreenProps) {
  const id = route.params['id'];
  if (id !== undefined && route.def.id === 'charts.chart') return <ChartScreen key={id} id={id} mode="charts" />;
  if (id !== undefined && route.def.id === 'play.chart') return <ChartScreen key={id} id={id} mode="play" />;
  return route.def.id === 'play' ? <PlayListScreen /> : <ListScreen />;
}

/** The two routes, with their services bound. */
export function createChordsRoute(services: ChordsServices): ScreenComponent {
  return function BoundChordsRoute(props: ScreenProps) {
    return createElement(ChordsServicesContext.Provider, { value: services }, createElement(ChordsRoute, props));
  };
}
