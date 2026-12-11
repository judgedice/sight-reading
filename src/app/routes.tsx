import type { CopyKey } from '../ui/copy/copy.ts';
import type { GlyphId } from '../ui/glyph-ids.ts';
import { SETTINGS_SECTIONS, type RouteId, type TabId } from './route-match.ts';
import type { RouteDef, ScreenComponent } from './route-types.ts';
import { DevComponentsScreen } from './screens/DevComponents.tsx';
import { NotFoundScreen, PlaceholderScreen } from './screens/Placeholder.tsx';

type Spec = Omit<RouteDef, 'Screen'>;

const specs: readonly Spec[] = [
  { id: 'welcome', pattern: '/welcome', titleKey: 'welcome.headline', tab: null, chrome: 'onboarding', devOnly: false },
  { id: 'home', pattern: '/', titleKey: 'nav.home', tab: 'practice', chrome: 'full', devOnly: false },
  { id: 'practice.scan', pattern: '/practice/scan', titleKey: 'nav.home', tab: 'practice', chrome: 'loop', devOnly: false },
  { id: 'practice.play', pattern: '/practice/play', titleKey: 'nav.home', tab: 'practice', chrome: 'none', devOnly: false },
  { id: 'practice.results', pattern: '/practice/results', titleKey: 'nav.home', tab: 'practice', chrome: 'loop', devOnly: false },
  {
    id: 'practice.tips',
    pattern: '/practice/tips',
    titleKey: 'nav.home',
    tab: 'practice',
    chrome: 'loop',
    devOnly: false,
    // Tips live inside results now (05 section 3.1, decision 13): back to the open result, else Practice.
    redirect: ({ resultOpen }) => (resultOpen ? '/practice/results' : '/'),
  },
  { id: 'progress', pattern: '/progress', titleKey: 'nav.progress', tab: 'progress', chrome: 'full', devOnly: false },
  // History lives inside Progress (NAVIGATION 9): the second section of the Progress screen, and one try under it.
  { id: 'history', pattern: '/progress/history', titleKey: 'nav.history', tab: 'progress', chrome: 'full', devOnly: false },
  { id: 'history.attempt', pattern: '/progress/history/:attemptId', titleKey: 'nav.history', tab: 'progress', chrome: 'full', devOnly: false },
  // The old addresses of History: a link or bookmark to /history, with its filters or a try id, lands inside Progress.
  { id: 'history.legacy', pattern: '/history', titleKey: 'nav.history', tab: 'progress', chrome: 'full', devOnly: false, redirect: ({ query }) => `/progress/history${query ?? ''}` },
  {
    id: 'history.legacy.attempt',
    pattern: '/history/:attemptId',
    titleKey: 'nav.history',
    tab: 'progress',
    chrome: 'full',
    devOnly: false,
    redirect: ({ params, query }) => `/progress/history/${encodeURIComponent(params['attemptId'] ?? '')}${query ?? ''}`,
  },
  // Charts (R87, renamed from Guitar chords): its own section, loaded as its own lazy chunk by the composition root.
  { id: 'charts', pattern: '/charts', titleKey: 'nav.charts', tab: 'charts', chrome: 'full', devOnly: false },
  { id: 'charts.chart', pattern: '/charts/:id', titleKey: 'nav.charts', tab: 'charts', chrome: 'full', devOnly: false },
  // Play (owner, 2026-12-11): play over a chart. The list of the player's charts, and one chart with its Play panels.
  { id: 'play', pattern: '/play', titleKey: 'nav.play', tab: 'play', chrome: 'full', devOnly: false },
  { id: 'play.chart', pattern: '/play/:id', titleKey: 'nav.play', tab: 'play', chrome: 'full', devOnly: false },
  // The old address of Charts: any link or bookmark to /chords, with or without a chart id, lands on /charts.
  { id: 'chords.legacy', pattern: '/chords', titleKey: 'nav.charts', tab: 'charts', chrome: 'full', devOnly: false, redirect: () => '/charts' },
  {
    id: 'chords.legacy.chart',
    pattern: '/chords/:id',
    titleKey: 'nav.charts',
    tab: 'charts',
    chrome: 'full',
    devOnly: false,
    redirect: ({ params }) => `/charts/${encodeURIComponent(params['id'] ?? '')}`,
  },
  { id: 'settings', pattern: '/settings', titleKey: 'settings.title', tab: null, chrome: 'full', devOnly: false },
  {
    id: 'settings',
    pattern: '/settings/:section',
    titleKey: 'settings.title',
    tab: null,
    chrome: 'full',
    devOnly: false,
    validate: (p) => (SETTINGS_SECTIONS as readonly string[]).includes(p['section'] ?? ''),
  },
  // Match a note (01-ux §3.2): focused chrome, as the practice loop: no app bar and no tabs; the screen's own bar has back, title and dots.
  { id: 'match', pattern: '/match', titleKey: 'match.title', tab: 'practice', chrome: 'loop', devOnly: false },
  { id: 'calibrate', pattern: '/calibrate', titleKey: 'action.calibrate', tab: null, chrome: 'full', devOnly: false },
  { id: 'credits', pattern: '/credits', titleKey: 'common.credits', tab: null, chrome: 'full', devOnly: false },
  { id: 'dev.components', pattern: '/dev/components', titleKey: null, tab: null, chrome: 'full', devOnly: true },
  { id: 'dev.replay', pattern: '/dev/replay', titleKey: null, tab: null, chrome: 'full', devOnly: true },
];

/** Shown for a path no route matches. Never listed in the table. */
export const notFoundRoute: RouteDef = {
  id: 'not-found',
  pattern: '/*',
  titleKey: 'notFound.title',
  tab: 'practice',
  chrome: 'full',
  devOnly: false,
  Screen: NotFoundScreen,
};

export type { RouteDef, ScreenComponent, ScreenProps } from './route-types.ts';

export type ScreenOverrides = Partial<Record<RouteId, ScreenComponent>>;

/**
 * The typed route table. Later packages replace placeholders by passing overrides keyed by route id
 * (the composition root does this), never by editing this file.
 */
export function createRouteTable(overrides: ScreenOverrides = {}): readonly RouteDef[] {
  return specs.map((spec) => ({
    ...spec,
    // The component fixtures are a dev route: a production build leaves them out (round 3, size budget R66).
    Screen: overrides[spec.id] ?? (spec.id === 'dev.components' && import.meta.env.DEV ? DevComponentsScreen : PlaceholderScreen),
  }));
}

export const routeTable: readonly RouteDef[] = createRouteTable();

/**
 * Routes that appear in the app bar tabs, in order: Learn (the old Home), Charts (add and read a chart) and Play (play over a chart). Progress is the bubble at the
 * right of the bar, and History is its second section.
 */
export const TABS: readonly { id: TabId; path: string; labelKey: CopyKey; glyph: GlyphId }[] = [
  { id: 'practice', path: '/', labelKey: 'nav.home', glyph: 'practice' },
  { id: 'charts', path: '/charts', labelKey: 'nav.charts', glyph: 'chords' },
  { id: 'play', path: '/play', labelKey: 'nav.play', glyph: 'play' },
];
