import './chords.css';
import { createElement } from 'react';
import type { ScreenComponent, ScreenProps } from '../../route-types.ts';
import { ChartScreen } from './ChartScreen.tsx';
import { ListScreen } from './ListScreen.tsx';
import { ChordsServicesContext, type ChordsServices } from './services.ts';

function ChordsRoute({ route }: ScreenProps) {
  const id = route.params['id'];
  return route.def.id === 'charts.chart' && id !== undefined ? <ChartScreen key={id} id={id} /> : <ListScreen />;
}

/** The two routes, with their services bound. */
export function createChordsRoute(services: ChordsServices): ScreenComponent {
  return function BoundChordsRoute(props: ScreenProps) {
    return createElement(ChordsServicesContext.Provider, { value: services }, createElement(ChordsRoute, props));
  };
}
