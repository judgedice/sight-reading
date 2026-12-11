// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppSettings, Configs } from '../../core/types.ts';
import { loadConfigs } from '../../rules/index.ts';
import { defaultAppSettings } from '../../store/defaults.ts';
import { copy } from '../../ui/copy/copy.ts';
import { act, click, mount, type Mounted } from '../../ui/primitives/test-render.ts';
import { App } from '../App.tsx';
import type { LocationSource } from '../router.tsx';
import { chipName, type InstrumentChipServices } from './index.ts';

const read = (rel: string): unknown => JSON.parse(readFileSync(join(process.cwd(), rel), 'utf8')) as unknown;
const cfg: Configs = loadConfigs({
  grading: read('config/grading-config.json'),
  levels: read('config/levels.json'),
  instruments: read('config/instruments.json'),
  progression: read('config/progression.json'),
  tips: read('config/tips.json'),
  budget: read('config/measurement-budget.json'),
  trumpetValves: read('data/trumpet-valves.json'),
} as never);

function value<T>(init: T): { get(): T; set(v: T): void; subscribe(l: () => void): () => void } {
  let v = init;
  const ls = new Set<() => void>();
  return {
    get: () => v,
    set(n) {
      v = n;
      ls.forEach((l) => l());
    },
    subscribe(l) {
      ls.add(l);
      return () => ls.delete(l);
    },
  };
}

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
let stops = 0;
let settings = value<AppSettings>(defaultAppSettings());

function services(instrumentId: string): InstrumentChipServices {
  const base = defaultAppSettings();
  stops = 0;
  settings = value<AppSettings>({ ...base, practice: { ...base.practice, instrumentId, mode: 'practice' } });
  return {
    configs: cfg,
    countEligible: () => 30,
    settings,
    profile: value(undefined),
    stopSounds: () => void stops++,
  };
}

const show = (hash: string, instrumentId = 'sax-alto'): void => {
  mounted = mount(<App location={fakeLocation(hash)} dev={false} instrument={services(instrumentId)} />);
};
const chip = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('[data-testid="instrument-chip"]');

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) });
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
});

describe('the instrument chip (owner, 2026-12-11)', () => {
  it('names the active instrument: "Instrument: Alto saxophone. Change", the key in brackets left out', () => {
    show('');
    expect(chip()?.getAttribute('aria-label')).toBe('Instrument: Alto saxophone. Change');
    expect(chip()?.textContent).toContain('Alto saxophone');
    expect(chip()?.textContent).not.toContain('(');
    expect(chipName('Piano (right hand)')).toBe('Piano (right hand)');
    expect(chipName('Clarinet (B♭)')).toBe('Clarinet');
  });

  it('sits in the bar between the brand and the tabs, on every screen with the bar', () => {
    for (const hash of ['', '#/charts', '#/charts/c1', '#/play', '#/progress', '#/settings', '#/credits']) {
      mounted?.unmount();
      show(hash);
      const order = Array.from(document.querySelector('.app-bar')!.children).map((c) => (c.className.split(' ')[0] || c.tagName.toLowerCase()));
      expect(order.slice(0, 3), hash).toEqual(['app-brand', 'app-chip', 'app-tabs']);
    }
  });

  it('is absent where there is no bar: the try, the read-through, results, Match a note and setup', () => {
    for (const hash of ['#/practice/scan', '#/practice/play', '#/practice/results', '#/match', '#/welcome']) {
      mounted?.unmount();
      show(hash);
      expect(chip(), hash).toBeNull();
    }
  });

  it('is absent when the app has no instrument services', () => {
    mounted = mount(<App location={fakeLocation('')} dev={false} />);
    expect(chip()).toBeNull();
  });

  it('opens the instrument picker; choosing Guitar and Done changes the one setting and stops what sounds', () => {
    show('#/charts');
    click(chip()!);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    // Guitar is in the normal picker: no "Show more instruments" first.
    click(document.querySelector('[data-instrument="guitar"]')!);
    click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent === copy('setup.done'))!);
    expect(settings.get().practice.instrumentId).toBe('guitar');
    expect(stops).toBeGreaterThan(0);
    expect(chip()?.getAttribute('aria-label')).toBe('Instrument: Guitar. Change');
  });

  it('Cancel changes nothing and keeps the chip', () => {
    show('');
    click(chip()!);
    click(document.querySelector('[data-instrument="flute"]')!);
    click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent === copy('action.cancel'))!);
    expect(settings.get().practice.instrumentId).toBe('sax-alto');
    act(() => undefined);
    expect(chip()).not.toBeNull();
  });
});
