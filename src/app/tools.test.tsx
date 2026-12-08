// @vitest-environment jsdom
// The Tuner and Metronome icons are on every screen: in the app bar where there is one, and in a small fixed cluster
// where there is not (the practice loop, the take, onboarding).
import { afterEach, describe, expect, it } from 'vitest';
import type { Instrument } from '../core/types.ts';
import { act, mount, type Mounted } from '../ui/primitives/test-render.ts';
import { App } from './App.tsx';
import { appConfigs } from './compose/configs.ts';
import { MetronomeController } from './metronome/index.ts';
import type { MetronomeDeps } from './metronome/controller.ts';
import type { LocationSource } from './router.tsx';
import { routeTable } from './routes.tsx';
import type { TunerServices } from './tuner/index.ts';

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

function rig() {
  let busy = false;
  const cbs = new Set<() => void>();
  const deps: MetronomeDeps = {
    now: () => 10,
    unlock: () => Promise.resolve(),
    play: () => Promise.resolve(),
    cancel: () => undefined,
    busy: () => busy,
    onBusyChange: (cb) => {
      cbs.add(cb);
      return () => cbs.delete(cb);
    },
    kv: { get: () => Promise.resolve(undefined), set: () => Promise.resolve() },
    kvKey: 'metronome',
    range: { min: 40, max: 176 },
    defaultAccent: () => true,
    every: () => () => undefined,
  };
  const tuner: TunerServices = {
    service: { listenAny: () => Promise.resolve(), stop: () => undefined } as unknown as TunerServices['service'],
    instrument: () => Object.values(appConfigs().instrumentById)[0] as Instrument,
    a4Hz: () => 440,
    requestMic: () => Promise.resolve({ ok: true }),
    busy: () => busy,
    onBusyChange: (cb: () => void) => {
      cbs.add(cb);
      return () => cbs.delete(cb);
    },
  };
  return {
    controller: new MetronomeController(deps),
    tuner,
    setBusy: async (b: boolean) => {
      busy = b;
      await act(async () => [...cbs].forEach((cb) => cb()));
    },
  };
}

let mounted: Mounted | null = null;
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
});

function open(initial: string) {
  const r = rig();
  const loc = fakeLocation(initial);
  mounted = mount(<App location={loc} dev={false} tuner={r.tuner} metronome={{ controller: r.controller }} />);
  const tools = (): HTMLElement => document.querySelector('[data-testid=app-tools]') as HTMLElement;
  const go = (path: string): void => act(() => loc.navigate(path, false));
  return { r, tools, go };
}

const names = (el: HTMLElement): string[] => [...el.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '');

describe('Tuner and Metronome icons', () => {
  it('sit in the app bar on a screen with the bar, and are not floating', () => {
    const t = open('');
    expect(t.tools().closest('.app-bar')).not.toBeNull();
    expect(t.tools().classList.contains('app-tools-float')).toBe(false);
    expect(t.tools().getAttribute('aria-label')).toBe('Practice tools');
    expect(names(t.tools())).toEqual(['Tuner', 'Metronome']);
    expect(document.querySelectorAll('[data-testid=app-tools]')).toHaveLength(1);
  });

  it('sit in a fixed cluster on every screen without the bar, and there is only ever one cluster', () => {
    const t = open('');
    const noBar = routeTable.filter((r) => r.chrome !== 'full' && r.chrome !== 'onboarding' && !r.redirect && !r.devOnly).map((r) => r.pattern.replace(/:\w+/g, 'x'));
    expect(noBar).toEqual(expect.arrayContaining(['/practice/scan', '/practice/play', '/practice/results', '/match']));
    for (const path of noBar) {
      t.go(path);
      expect(document.querySelectorAll('[data-testid=app-tools]'), path).toHaveLength(1);
      expect(t.tools().classList.contains('app-tools-float'), path).toBe(true);
      expect(t.tools().closest('.app-bar'), path).toBeNull();
      expect(names(t.tools()), path).toEqual(['Tuner', 'Metronome']);
    }
    t.go('/settings');
    expect(t.tools().closest('.app-bar')).not.toBeNull();
  });

  it('are not on the welcome screen or the set-up steps, and come back once set-up is done', () => {
    const t = open('');
    const onboarding = routeTable.filter((r) => r.chrome === 'onboarding').map((r) => r.pattern);
    expect(onboarding).toContain('/welcome');
    for (const path of onboarding) {
      t.go(path);
      expect(document.querySelectorAll('[data-testid=app-tools]'), path).toHaveLength(0);
    }
    t.go('/');
    expect(document.querySelectorAll('[data-testid=app-tools]')).toHaveLength(1);
  });

  it('are disabled, with the reason as their label, during a count-in or a try, on a screen with or without the bar', async () => {
    const t = open('');
    await t.r.setBusy(true);
    expect(names(t.tools())).toEqual(['Tuner: not available during a try', 'Metronome: not available during a try']);
    expect([...t.tools().querySelectorAll('button')].every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    t.go('/practice/play');
    expect(t.tools().classList.contains('app-tools-float')).toBe(true);
    expect(names(t.tools())).toEqual(['Tuner: not available during a try', 'Metronome: not available during a try']);
    await t.r.setBusy(false);
    expect(names(t.tools())).toEqual(['Tuner', 'Metronome']);
  });

  it('open the Tuner popover from the floating cluster too', async () => {
    const t = open('#/practice/scan');
    await act(async () => (t.tools().querySelector('.app-tuner') as HTMLElement).click());
    expect(document.querySelector('[data-testid=tuner-panel]')).not.toBeNull();
    expect(document.querySelector('.app-tuner')!.getAttribute('aria-expanded')).toBe('true');
  });
});
