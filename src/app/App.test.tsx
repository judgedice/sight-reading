// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { Configs } from '../core/types.ts';
import { copy } from '../ui/copy/copy.ts';
import { act, click, mount, type Mounted } from '../ui/primitives/test-render.ts';
import { App } from './App.tsx';
import { applyAppearance, appearanceFromSettings, DEFAULT_APPEARANCE } from './appearance.tsx';
import type { LocationSource } from './router.tsx';
import type { ProgressBubbleServices } from './progress-bubble/index.ts';
/** A bubble for a new player: no profile, so the configs are never read. */
const bubbleServices = (): ProgressBubbleServices => ({ configs: {} as Configs, profile: { get: () => undefined, subscribe: () => () => undefined } });

function fakeLocation(initial = ''): LocationSource & { hash: string } {
  const listeners = new Set<() => void>();
  const loc = {
    hash: initial,
    getHash: () => loc.hash,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    navigate(path: string) {
      loc.hash = `#${path}`;
      listeners.forEach((l) => l());
    },
  };
  return loc;
}

let mounted: Mounted | null = null;
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-contrast');
  document.documentElement.removeAttribute('data-motion');
  document.documentElement.removeAttribute('data-paper');
});

const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';

describe('App shell', () => {
  it('renders Learn with the app bar, three tabs (Learn, Charts, Play) and a settings link', () => {
    mounted = mount(<App location={fakeLocation('')} dev={false} />);
    expect(document.querySelector('[data-testid=screen-home]')).not.toBeNull();
    const tabs = Array.from(document.querySelectorAll('.app-tab'));
    expect(tabs.map((t) => t.textContent)).toEqual(['Learn', 'Charts', 'Play']);
    expect(tabs.map((t) => t.getAttribute('href'))).toEqual(['#/', '#/charts', '#/play']);
    expect(tabs[0]?.getAttribute('aria-current')).toBe('page');
    expect(tabs[1]?.hasAttribute('aria-current')).toBe(false);
    expect(tabs[2]?.hasAttribute('aria-current')).toBe(false);
    expect(document.querySelector('.app-gear')?.getAttribute('aria-label')).toBe(copy('nav.settings'));
    expect(document.querySelector('.app-gear use')?.getAttribute('href')).toBe('#settings');
    expect(document.title).toBe(`${copy('nav.home')} | ${copy('app.name')}`);
  });

  it('follows hash changes: Progress and History are the bubble, not a tab', () => {
    const loc = fakeLocation('#/progress');
    mounted = mount(<App location={loc} dev={false} progress={bubbleServices()} />);
    expect(document.querySelector('[data-testid=screen-progress]')).not.toBeNull();
    expect(document.querySelector('.app-tab[aria-current=page]')).toBeNull();
    expect(document.querySelector('.app-bubble')?.getAttribute('aria-current')).toBe('page');
    act(() => loc.navigate('/progress/history/abc', false));
    expect(document.querySelector('[data-route-id="history.attempt"]')).not.toBeNull();
    expect(document.querySelector('.app-bubble')?.getAttribute('aria-current')).toBe('page');
    expect(text('section p')).toBe('/progress/history/abc');
    act(() => loc.navigate('/charts', false));
    expect(document.querySelector('.app-bubble')?.hasAttribute('aria-current')).toBe(false);
    expect(document.querySelector('.app-tab[aria-current=page]')?.textContent).toBe(copy('nav.charts'));
  });

  it('Charts and Play are their own tabs: a chart in either keeps its own tab current', () => {
    const loc = fakeLocation('#/charts/c1');
    mounted = mount(<App location={loc} dev={false} />);
    expect(document.querySelector('.app-tab[aria-current=page]')?.textContent).toBe('Charts');
    for (const [path, id] of [['/play', 'play'], ['/play/c1', 'play.chart'], ['/charts', 'charts']] as const) {
      act(() => loc.navigate(path, false));
      expect(document.querySelector(`[data-route-id="${id}"]`), path).not.toBeNull();
      expect(document.querySelector('.app-tab[aria-current=page]')?.textContent, path).toBe(id.startsWith('play') ? 'Play' : 'Charts');
    }
    expect(document.title).toBe(`${copy('nav.charts')} | ${copy('app.name')}`);
    act(() => loc.navigate('/play/c1', false));
    expect(document.title).toBe(`${copy('nav.play')} | ${copy('app.name')}`);
  });

  it('the old History addresses land inside Progress, filters and try ids kept', () => {
    const loc = fakeLocation('#/history?piece=ex-1&ranked=1');
    mounted = mount(<App location={loc} dev={false} />);
    expect(document.querySelector('[data-route-id=history]')).not.toBeNull();
    expect(loc.hash).toBe('#/progress/history?piece=ex-1&ranked=1');
    act(() => loc.navigate('/history', false));
    expect(loc.hash).toBe('#/progress/history');
    act(() => loc.navigate('/history/a%20b', false));
    expect(document.querySelector('[data-route-id="history.attempt"]')).not.toBeNull();
    expect(loc.hash).toBe('#/progress/history/a%20b');
  });

  it('the bubble is in the bar between the brand and the tools, and not in the floating cluster', () => {
    mounted = mount(<App location={fakeLocation('')} dev={false} progress={bubbleServices()} />);
    const bar = document.querySelector('.app-bar')!;
    const order = Array.from(bar.children).map((c) => c.className.split(' ')[0]);
    expect(order).toEqual(['app-brand', 'app-tabs', 'app-bubble', 'app-tools', 'app-gear']);
    mounted.unmount();
    mounted = mount(<App location={fakeLocation('#/practice/scan')} dev={false} progress={bubbleServices()} />);
    expect(document.querySelector('.app-bubble')).toBeNull();
  });

  it('moves focus to main after a navigation but not on first render', () => {
    const loc = fakeLocation('');
    mounted = mount(<App location={loc} dev={false} />);
    expect(document.activeElement).toBe(document.body);
    act(() => loc.navigate('/credits', false));
    expect(document.activeElement).toBe(document.querySelector('main'));
  });

  it('chrome per route: full, onboarding (brand only), loop (no bar, no tabs) and none', () => {
    const chromeAt = (hash: string): { chrome: string | null; header: boolean; tabs: number; gear: boolean } => {
      mounted?.unmount();
      mounted = mount(<App location={fakeLocation(hash)} dev={false} />);
      return {
        chrome: document.querySelector('.app-shell')?.getAttribute('data-chrome') ?? null,
        header: document.querySelector('header') !== null,
        tabs: document.querySelectorAll('.app-tab').length,
        gear: document.querySelector('.app-gear') !== null,
      };
    };
    for (const hash of ['', '#/progress', '#/progress/history', '#/charts', '#/charts/c1', '#/play', '#/play/c1', '#/chords', '#/chords/c1', '#/settings', '#/credits', '#/calibrate']) {
      expect(chromeAt(hash), hash).toEqual({ chrome: 'full', header: true, tabs: 3, gear: true });
    }
    // Onboarding: the brand and nothing else (Back belongs to the screen's steps).
    expect(chromeAt('#/welcome')).toEqual({ chrome: 'onboarding', header: true, tabs: 0, gear: false });
    expect(document.querySelector('.app-bar .app-brand')?.textContent).toBe(copy('app.name'));
    expect(document.querySelector('.app-bar a')).toBeNull();
    // The loop: no tabs, no settings gear, no app bar; the screen's toolbar carries Home.
    for (const hash of ['#/practice/scan', '#/practice/results']) {
      expect(chromeAt(hash), hash).toEqual({ chrome: 'loop', header: false, tabs: 0, gear: false });
    }
    expect(chromeAt('#/practice/play')).toEqual({ chrome: 'none', header: false, tabs: 0, gear: false });
  });

  it('the brand links to Practice on full chrome and the tabs carry an icon for the phone bar', () => {
    mounted = mount(<App location={fakeLocation('#/progress')} dev={false} />);
    expect(document.querySelector('a.app-brand')?.getAttribute('href')).toBe('#/');
    expect(document.querySelectorAll('.app-tab svg')).toHaveLength(3);
  });

  it('wraps each screen in the change-motion container, keyed by route', () => {
    const loc = fakeLocation('');
    mounted = mount(<App location={loc} dev={false} />);
    const first = document.querySelector('.app-screen');
    expect(first?.querySelector('[data-testid=screen-home]')).not.toBeNull();
    act(() => loc.navigate('/progress', false));
    expect(document.querySelector('.app-screen')).not.toBe(first);
  });

  it('#/practice/tips goes to results when one is open', () => {
    const loc = fakeLocation('#/practice/tips');
    mounted = mount(<App location={loc} dev={false} resultOpen={() => true} />);
    expect(document.querySelector('[data-route-id="practice.results"]')).not.toBeNull();
    expect(loc.hash).toBe('#/practice/results');
  });

  it('#/practice/tips goes to Practice when no result is open, and never shows a tips screen', () => {
    const loc = fakeLocation('#/practice/tips');
    mounted = mount(<App location={loc} dev={false} />);
    expect(document.querySelector('[data-route-id=home]')).not.toBeNull();
    expect(document.querySelector('[data-route-id="practice.tips"]')).toBeNull();
    expect(loc.hash).toBe('#/');
    expect(document.querySelector('.app-tab[aria-current=page]')?.textContent).toBe('Learn');
  });

  it('Page not found keeps the app bar, tells the cause and links to Practice', () => {
    mounted = mount(<App location={fakeLocation('#/zzz')} dev={false} />);
    expect(document.querySelector('.app-bar')).not.toBeNull();
    expect(text('h1')).toBe('Page not found');
    expect(text('.err-screen-body')).toBe("There's nothing at this address.");
    const link = document.querySelector('.not-found a');
    expect(link?.textContent).toBe('Go to Practice');
    expect(link?.getAttribute('href')).toBe('#/');
    expect(document.title).toBe(`${copy('notFound.title')} | ${copy('app.name')}`);
  });

  it('hides the app bar and tab bar during the take', () => {
    mounted = mount(<App location={fakeLocation('#/practice/play')} dev={false} />);
    expect(document.querySelector('header')).toBeNull();
    expect(document.querySelector('.app-tabs')).toBeNull();
    expect(document.querySelector('main')).not.toBeNull();
  });

  it('shows the not-found screen for an unknown route and for dev routes in production', () => {
    mounted = mount(<App location={fakeLocation('#/dev/components')} dev={false} />);
    expect(document.querySelector('[data-route-id=not-found]')).not.toBeNull();
    mounted.render(<App location={fakeLocation('#/zzz')} dev={false} />);
    expect(document.querySelector('[data-route-id=not-found]')).not.toBeNull();
  });

  it('offers the Start practice skip link first on Home and it focuses Start', () => {
    mounted = mount(<App location={fakeLocation('')} dev={false} />);
    const skip = document.querySelector<HTMLElement>('.app-skip-link');
    expect(skip?.textContent).toBe(copy('nav.skipToStart'));
    const focusables = document.querySelectorAll('button, a[href]');
    expect(focusables[0]).toBe(skip);
    click(skip as HTMLElement);
    expect(document.activeElement?.id).toBe('start-practice');
  });

  it('renders the component fixtures on /dev/components in dev and opens a modal that traps focus', () => {
    mounted = mount(<App location={fakeLocation('#/dev/components')} dev />);
    const first = document.querySelector<HTMLElement>('[data-testid=screen-dev-components] button');
    expect(first).not.toBeNull();
    click(first as HTMLElement);
    expect(document.querySelector('[role=dialog]')?.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.textContent).toBe(copy('action.keepReading'));
  });

  it('shows a toast from the fixtures page', () => {
    mounted = mount(<App location={fakeLocation('#/dev/components')} dev />);
    const buttons = document.querySelectorAll<HTMLElement>('[data-testid=screen-dev-components] button');
    click(buttons[4] as HTMLElement);
    expect(text('.ui-toast-region')).toContain(copy('toast.saved'));
  });
});

describe('appearance', () => {
  const root = (): HTMLElement => document.createElement('html');

  it('system theme leaves data-theme off and resolves paper from the system', () => {
    const el = root();
    expect(applyAppearance(el, DEFAULT_APPEARANCE, true)).toBe('dark');
    expect(el.hasAttribute('data-theme')).toBe(false);
    expect(el.getAttribute('data-paper')).toBe('dark');
    expect(applyAppearance(el, DEFAULT_APPEARANCE, false)).toBe('light');
    expect(el.getAttribute('data-paper')).toBe('light');
  });

  it('explicit themes win over the system', () => {
    const el = root();
    applyAppearance(el, { ...DEFAULT_APPEARANCE, theme: 'dark' }, false);
    expect(el.getAttribute('data-theme')).toBe('dark');
    expect(el.getAttribute('data-paper')).toBe('dark');
    applyAppearance(el, { ...DEFAULT_APPEARANCE, theme: 'light' }, true);
    expect(el.getAttribute('data-theme')).toBe('light');
    expect(el.getAttribute('data-paper')).toBe('light');
  });

  it('sets and clears high contrast and reduced motion', () => {
    const el = root();
    applyAppearance(el, { theme: 'system', highContrast: true, reduceMotion: 'on' }, false);
    expect(el.getAttribute('data-contrast')).toBe('high');
    expect(el.getAttribute('data-motion')).toBe('reduced');
    applyAppearance(el, { theme: 'system', highContrast: false, reduceMotion: 'off' }, false);
    expect(el.hasAttribute('data-contrast')).toBe(false);
    expect(el.getAttribute('data-motion')).toBe('full');
    applyAppearance(el, DEFAULT_APPEARANCE, false);
    expect(el.hasAttribute('data-motion')).toBe(false);
  });

  it('sets data-note-colours only while note colours are on (PLAN R69)', () => {
    const el = root();
    applyAppearance(el, DEFAULT_APPEARANCE, false);
    expect(el.hasAttribute('data-note-colours')).toBe(false);
    applyAppearance(el, { ...DEFAULT_APPEARANCE, noteColours: true }, false);
    expect(el.getAttribute('data-note-colours')).toBe('on');
    applyAppearance(el, { ...DEFAULT_APPEARANCE, noteColours: false }, false);
    expect(el.hasAttribute('data-note-colours')).toBe(false);
    const base = { display: { theme: 'light' as const, liveFeedback: 'full' as const, showCentsMs: true }, accessibility: { reduceMotion: 'system' as const, highContrast: false, keyboardShortcuts: true, announceResults: false } };
    expect(appearanceFromSettings(base).noteColours).toBe(false);
    expect(appearanceFromSettings({ ...base, display: { ...base.display, noteColours: true } }).noteColours).toBe(true);
  });

  it('applies settings to <html> through the provider and updates on change', () => {
    const settings = {
      display: { theme: 'dark' as const, liveFeedback: 'full' as const, showCentsMs: false },
      accessibility: { reduceMotion: 'on' as const, highContrast: true, keyboardShortcuts: true, announceResults: false },
    };
    mounted = mount(<App location={fakeLocation('')} dev={false} appearance={appearanceFromSettings(settings)} />);
    const html = document.documentElement;
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(html.getAttribute('data-contrast')).toBe('high');
    expect(html.getAttribute('data-motion')).toBe('reduced');
    mounted.render(<App location={fakeLocation('')} dev={false} appearance={DEFAULT_APPEARANCE} />);
    expect(html.hasAttribute('data-theme')).toBe(false);
    expect(html.hasAttribute('data-motion')).toBe(false);
  });
});
