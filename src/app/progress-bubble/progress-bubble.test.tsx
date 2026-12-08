// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeProfile } from '../../store/test-data.ts';
import { act, mount, type Mounted } from '../../ui/primitives/test-render.ts';
import { App } from '../App.tsx';
import type { LocationSource } from '../router.tsx';
import { bubbleView } from './model.ts';
import type { Configs, PlayerProfile } from '../../core/types.ts';
import { loadConfigs } from '../../rules/index.ts';
import type { ProgressBubbleServices } from './ProgressBubble.tsx';

const read = (rel: string): unknown => JSON.parse(readFileSync(join(process.cwd(), rel), 'utf8')) as unknown;
const bubbleConfigs: Configs = loadConfigs({
  grading: read('config/grading-config.json'),
  levels: read('config/levels.json'),
  instruments: read('config/instruments.json'),
  progression: read('config/progression.json'),
  tips: read('config/tips.json'),
  budget: read('config/measurement-budget.json'),
  trumpetValves: read('data/trumpet-valves.json'),
} as never);

/** A profile store the test can replace, as the composition root does after a try. */
function bubbleStore(initial?: PlayerProfile): ProgressBubbleServices & { replace(p: PlayerProfile | undefined): void } {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    configs: bubbleConfigs,
    profile: {
      get: () => value,
      subscribe(l) {
        listeners.add(l);
        return () => void listeners.delete(l);
      },
    },
    replace(p) {
      value = p;
      listeners.forEach((l) => l());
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

describe('bubbleView', () => {
  it('is a plain empty ring for a new player', () => {
    for (const p of [undefined, makeProfile({ xp: 0, rank: 1 })]) {
      expect(bubbleView(bubbleConfigs, p)).toEqual({ rank: null, fraction: 0, gated: false, label: 'Progress: no tries yet' });
    }
  });
  it('shows the rank and how far it is to the next one, in words', () => {
    // Rank 3 starts at 1,000 XP and rank 4 at 2,500: 1,900 XP is 60% of the way.
    const v = bubbleView(bubbleConfigs, makeProfile({ xp: 1900, rank: 3 }));
    expect(v.rank).toBe(3);
    expect(v.fraction).toBeCloseTo(0.6, 6);
    expect(v.label).toBe('Progress: rank 3 of 10, 60% to rank 4');
  });
  it('says so when the ring is full but the next rank also asks for a difficulty', () => {
    const v = bubbleView(bubbleConfigs, makeProfile({ xp: 2600, rank: 3 }));
    expect(v).toMatchObject({ rank: 3, fraction: 1, gated: true, label: 'Progress: rank 3 of 10, ready for rank 4 at difficulty 4' });
  });
  it('names the top rank', () => {
    const v = bubbleView(bubbleConfigs, makeProfile({ xp: 60000, rank: 10 }));
    expect(v).toMatchObject({ rank: 10, fraction: 1, label: 'Progress: rank 10 of 10, the top rank' });
  });
});

let mounted: Mounted | null = null;
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
});

describe('the Progress bubble in the app bar', () => {
  it('is an empty ring for a new player, links to Progress and has an accessible name', () => {
    mounted = mount(<App location={fakeLocation('')} dev={false} progress={bubbleStore()} />);
    const b = document.querySelector('a.app-bubble')!;
    expect(b.getAttribute('href')).toBe('#/progress');
    expect(b.getAttribute('aria-label')).toBe('Progress: no tries yet');
    expect(b.getAttribute('title')).toBe('Progress: no tries yet');
    expect(b.querySelector('.app-bubble-track')).not.toBeNull();
    expect(b.querySelector('.app-bubble-arc')).toBeNull();
    expect(b.querySelector('.app-bubble-rank')).toBeNull();
  });

  it('draws the ring and the rank for a player part way, and follows the profile after a try', () => {
    const store = bubbleStore(makeProfile({ xp: 1900, rank: 3 }));
    mounted = mount(<App location={fakeLocation('')} dev={false} progress={store} />);
    const b = (): Element => document.querySelector('a.app-bubble')!;
    expect(b().getAttribute('aria-label')).toBe('Progress: rank 3 of 10, 60% to rank 4');
    expect(b().querySelector('.app-bubble-rank')?.textContent).toBe('3');
    const circ = 2 * Math.PI * 17;
    expect(b().querySelector('.app-bubble-arc')?.getAttribute('stroke-dasharray')).toBe(`${circ * 0.6} ${circ}`);
    // A try earns XP: the ring moves, and so does the name.
    act(() => store.replace(makeProfile({ xp: 2200, rank: 3 })));
    expect(b().getAttribute('aria-label')).toBe('Progress: rank 3 of 10, 80% to rank 4');
    expect(b().getAttribute('data-fraction')).toBe('0.8');
    // The rank-up shows the new rank.
    act(() => store.replace(makeProfile({ xp: 2600, rank: 4 })));
    expect(b().querySelector('.app-bubble-rank')?.textContent).toBe('4');
    expect(b().getAttribute('aria-label')).toBe('Progress: rank 4 of 10, 4% to rank 5');
  });

  it('is absent without services', () => {
    mounted = mount(<App location={fakeLocation('')} dev={false} />);
    expect(document.querySelector('.app-bubble')).toBeNull();
  });
});
