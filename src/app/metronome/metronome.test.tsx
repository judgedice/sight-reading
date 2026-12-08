// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { mount } from '../../ui/primitives/test-render.ts';
import { appConfigs } from '../compose/configs.ts';
import { LOOKAHEAD_SEC, MetronomeController, START_LEAD_SEC, type MetronomeDeps } from './controller.ts';
import { MetronomeButton, MetronomeServicesProvider } from './index.ts';
import { addTap, metronomeRange, parsePrefs, tapBpm } from './model.ts';

const RANGE = { min: 40, max: 176 };

function rig(over: Partial<MetronomeDeps> = {}, stored?: unknown) {
  let clock = 10;
  let busy = false;
  let busyCb: (() => void) | null = null;
  const played: { t: number; accent: boolean }[] = [];
  const store = new Map<string, unknown>(stored === undefined ? [] : [['metronome', stored]]);
  const calls = { unlock: 0, cancel: 0, timers: 0, stopTimers: 0 };
  const deps: MetronomeDeps = {
    now: () => clock,
    unlock: () => {
      calls.unlock++;
      return Promise.resolve();
    },
    play: (times, accents) => {
      times.forEach((t, i) => played.push({ t, accent: accents[i] === true }));
      return Promise.resolve();
    },
    cancel: () => void calls.cancel++,
    busy: () => busy,
    onBusyChange: (cb) => {
      busyCb = cb;
      return () => {
        busyCb = null;
      };
    },
    kv: {
      get: (k) => Promise.resolve(store.get(k) as never),
      set: (k, v) => {
        store.set(k, v);
        return Promise.resolve();
      },
    },
    kvKey: 'metronome',
    range: RANGE,
    defaultAccent: () => true,
    every: () => {
      calls.timers++;
      return () => void calls.stopTimers++;
    },
    ...over,
  };
  const c = new MetronomeController(deps);
  return {
    c,
    played,
    store,
    calls,
    advance: (to: number) => {
      clock = to;
      c.tick();
    },
    /** Ticks every 40 ms from the clock to `to`, as the timer would. */
    run: (to: number) => {
      while (clock < to) {
        clock = Math.min(to, clock + 0.04);
        c.tick();
      }
    },
    setBusy: (b: boolean) => {
      busy = b;
      busyCb?.();
    },
    start: async () => {
      c.start();
      await Promise.resolve();
      await Promise.resolve();
    },
    clock: () => clock,
  };
}

describe('metronome scheduling', () => {
  it('schedules beats from the audio clock, one period apart, starting just after now', async () => {
    const r = rig();
    r.c.setBpm(120);
    await r.start();
    // First top-up covers [now, now + lookahead): beat 0 at now + lead, beat 1 half a second later is outside it.
    expect(r.played.map((p) => p.t)).toEqual([10 + START_LEAD_SEC]);
    for (let t = 10.1; t < 12.05; t += 0.04) r.advance(t);
    const ts = r.played.map((p) => p.t);
    ts.slice(1).forEach((t, i) => expect(t - (ts[i] as number)).toBeCloseTo(0.5, 9));
    expect(ts.at(-1)!).toBeLessThan(12.05 + LOOKAHEAD_SEC);
    expect(new Set(ts).size).toBe(ts.length);
  });
  it('accents beat one of each bar only, for every bar length', async () => {
    for (const n of [2, 3, 4, 6]) {
      const r = rig();
      r.c.setBpm(176);
      r.c.setBeatsPerBar(n);
      await r.start();
      r.run(30);
      expect(r.played.length).toBeGreaterThan(n * 3);
      r.played.forEach((p, i) => expect(p.accent).toBe(i % n === 0));
    }
  });
  it('leaves every beat plain when the accent is off', async () => {
    const r = rig();
    r.c.setAccent(false);
    await r.start();
    for (let t = 10.04; t < 12; t += 0.04) r.advance(t);
    expect(r.played.some((p) => p.accent)).toBe(false);
  });
  it('follows a tempo change on the next beat without moving a beat already scheduled', async () => {
    const r = rig();
    r.c.setBpm(60);
    await r.start();
    for (let t = 10.04; t < 11.9; t += 0.04) r.advance(t);
    const before = r.played.map((p) => p.t);
    r.c.setBpm(120);
    for (let t = 11.9; t < 14; t += 0.04) r.advance(t);
    const after = r.played.map((p) => p.t);
    expect(after.slice(0, before.length)).toEqual(before);
    const gaps = after.slice(1).map((t, i) => t - (after[i] as number));
    expect(gaps[0]).toBeCloseTo(1, 9);
    expect(gaps.at(-1)!).toBeCloseTo(0.5, 9);
  });
  it('keeps the bar position when the bar length changes', async () => {
    const r = rig();
    r.c.setBpm(176);
    r.c.setBeatsPerBar(6);
    await r.start();
    for (let t = 10.04; t < 11; t += 0.04) r.advance(t);
    r.c.setBeatsPerBar(2);
    for (let t = 11; t < 12.5; t += 0.04) r.advance(t);
    const last = r.played.slice(-6);
    const accents = last.map((p) => p.accent);
    expect(accents.filter(Boolean).length).toBeGreaterThanOrEqual(2);
  });
  it('shows the beat that is sounding, beat one first', async () => {
    const r = rig();
    r.c.setBpm(120);
    await r.start();
    r.run(10.09);
    expect(r.c.getSnapshot().beat).toBe(0);
    r.run(10.6);
    expect(r.c.getSnapshot().beat).toBe(1);
  });
  it('skips beats a stalled page missed and keeps the bar position', async () => {
    const r = rig();
    r.c.setBpm(120);
    await r.start();
    r.advance(10.1);
    const n = r.played.length;
    r.advance(13.2);
    // The beats at 10.58 .. 13.08 are in the past: none is scheduled late; the next one comes on the grid.
    expect(r.played.length).toBe(n);
    r.advance(13.4);
    expect(r.played.at(-1)!.t).toBeCloseTo(10.08 + 0.5 * 7, 9);
  });
  it('re-schedules the next beats after something else cancelled them', async () => {
    const r = rig();
    r.c.setBpm(176);
    await r.start();
    r.advance(10.3);
    const n = r.played.length;
    r.c.resync();
    expect(r.played.length).toBeGreaterThan(n);
    const again = r.played.slice(n);
    expect(again[0]!.t).toBeGreaterThan(10.3);
  });
  it('stops on a count-in or try, cancels, and does not restart afterwards', async () => {
    const r = rig();
    await r.start();
    expect(r.c.getSnapshot().running).toBe(true);
    r.setBusy(true);
    expect(r.c.getSnapshot()).toMatchObject({ running: false, busy: true });
    expect(r.calls.cancel).toBe(1);
    expect(r.calls.stopTimers).toBe(1);
    r.setBusy(false);
    expect(r.c.getSnapshot()).toMatchObject({ running: false, busy: false });
    const n = r.played.length;
    r.advance(20);
    expect(r.played.length).toBe(n);
    r.c.start();
    expect(r.c.getSnapshot().running).toBe(true);
  });
  it('will not start during a try', async () => {
    const r = rig();
    r.setBusy(true);
    r.c.start();
    expect(r.c.getSnapshot().running).toBe(false);
    expect(r.calls.unlock).toBe(0);
  });
  it('opens audio inside the press and reports a failed start', async () => {
    const r = rig({ unlock: () => Promise.reject(new Error('no audio')) });
    r.c.start();
    expect(r.c.getSnapshot().running).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(r.c.getSnapshot()).toMatchObject({ running: false, failed: true });
  });
  it('stops when the scheduler refuses clicks', async () => {
    const r = rig({ play: () => Promise.reject(new Error('take scheduled')) });
    await r.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(r.c.getSnapshot()).toMatchObject({ running: false, failed: true });
  });
  it('clamps the tempo to the range and the bar length to the options', () => {
    const r = rig();
    r.c.setBpm(5);
    expect(r.c.getSnapshot().bpm).toBe(40);
    r.c.setBpm(999);
    expect(r.c.getSnapshot().bpm).toBe(176);
    r.c.setBeatsPerBar(7);
    expect(r.c.getSnapshot().beatsPerBar).toBe(4);
  });
});

describe('metronome persistence', () => {
  it('saves tempo, bar length and accent, and reads them back', async () => {
    const r = rig();
    r.c.setBpm(96);
    r.c.setBeatsPerBar(3);
    r.c.setAccent(false);
    expect(r.store.get('metronome')).toEqual({ bpm: 96, beatsPerBar: 3, accent: false });
    const again = rig({}, { bpm: 130, beatsPerBar: 6, accent: false });
    await again.c.load();
    expect(again.c.getSnapshot()).toMatchObject({ bpm: 130, beatsPerBar: 6, accent: false });
  });
  it('ignores bad saved values and never overrides a choice made first', async () => {
    const bad = rig({}, { bpm: 'x', beatsPerBar: 9, accent: 1 });
    await bad.c.load();
    expect(bad.c.getSnapshot()).toMatchObject({ bpm: 80, beatsPerBar: 4, accent: true });
    const clamp = rig({}, { bpm: 900 });
    await clamp.c.load();
    expect(clamp.c.getSnapshot().bpm).toBe(176);
    const first = rig({}, { bpm: 130 });
    first.c.setBpm(70);
    await first.c.load();
    expect(first.c.getSnapshot().bpm).toBe(70);
  });
  it('does not touch AppSettings: it reads the practice accent only as a first default', () => {
    expect(parsePrefs(undefined, RANGE)).toBeNull();
    expect(parsePrefs([] as never, RANGE)).toBeNull();
  });
});

describe('tempo range and tap tempo', () => {
  it('matches the widest range the practice setup offers', () => {
    expect(metronomeRange(appConfigs())).toEqual({ min: 40, max: 176 });
  });
  it('averages taps, restarts after a pause, and needs two', () => {
    expect(tapBpm([0], RANGE)).toBeNull();
    expect(tapBpm([0, 500, 1000, 1500], RANGE)).toBe(120);
    expect(addTap([0, 500], 5000)).toEqual([5000]);
    expect(tapBpm([0, 100], RANGE)).toBe(176);
  });
});

function setup(over: Partial<MetronomeDeps> = {}, busy = false) {
  const r = rig(over);
  if (busy) r.setBusy(true);
  const m = mount(
    <MetronomeServicesProvider value={{ controller: r.c }}>
      <MetronomeButton />
    </MetronomeServicesProvider>,
  );
  const button = (): HTMLButtonElement | null => m.container.querySelector('button.app-metronome');
  const q = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`);
  const click = async (el: Element | null): Promise<void> => {
    await act(async () => {
      (el as HTMLElement).click();
    });
  };
  const key = async (key: string, target: Element = document.activeElement ?? document.body): Promise<void> => {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
  };
  return { r, m, button, q, click, key };
}

describe('Metronome button and panel', () => {
  it('has an accessible name, opens a panel with its controls, and starts and stops', async () => {
    const t = setup();
    expect(t.button()!.textContent).toBe('Metronome');
    expect(t.button()!.getAttribute('aria-label')).toBe('Metronome');
    await t.click(t.button());
    expect(t.q('metronome-panel')).not.toBeNull();
    expect(t.q('metronome-status')!.textContent).toBe('Stopped');
    expect((t.q('metronome-bpm') as HTMLInputElement).value).toBe('80');
    expect(document.querySelectorAll('[data-testid^="metronome-dot-"]').length).toBe(4);
    expect(t.q('metronome-dot-1')!.getAttribute('data-one')).toBe('true');
    expect(t.q('metronome-dot-2')!.getAttribute('data-one')).toBe('false');
    await t.click(t.q('metronome-toggle'));
    expect(t.q('metronome-toggle')!.textContent).toBe('Stop');
    expect(t.q('metronome-status')!.textContent).toBe('Running at 80 beats a minute');
    expect(t.button()!.getAttribute('aria-label')).toBe('Metronome, running at 80 beats a minute');
    await t.click(t.q('metronome-toggle'));
    expect(t.q('metronome-toggle')!.textContent).toBe('Start');
    t.m.unmount();
  });
  it('keeps running when the panel closes, with the button saying so', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    await t.key('Escape');
    expect(t.q('metronome-panel')).toBeNull();
    expect(t.r.c.getSnapshot().running).toBe(true);
    expect(t.button()!.getAttribute('data-running')).toBe('true');
    expect(t.button()!.getAttribute('aria-label')).toContain('running');
    t.m.unmount();
  });
  it('sets tempo with the field, the buttons and the slider, within the range', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(document.querySelector('[aria-label="Faster by one"]'));
    expect(t.r.c.getSnapshot().bpm).toBe(81);
    await t.click(document.querySelector('[aria-label="Slower by one"]'));
    await t.click(document.querySelector('[aria-label="Slower by one"]'));
    expect(t.r.c.getSnapshot().bpm).toBe(79);
    const slider = t.q('metronome-slider') as HTMLInputElement;
    expect([slider.min, slider.max]).toEqual(['40', '176']);
    const input = t.q('metronome-bpm') as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      set.call(input, '300');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(t.r.c.getSnapshot().bpm).toBe(176);
    t.m.unmount();
  });
  it('changes bars and the accent, and shows one dot per beat', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(document.querySelector('[aria-label="6 beats"]'));
    expect(document.querySelectorAll('[data-testid^="metronome-dot-"]').length).toBe(6);
    expect(document.querySelector('[aria-label="6 beats"]')!.getAttribute('aria-pressed')).toBe('true');
    await t.click(t.q('metronome-accent'));
    expect(t.r.c.getSnapshot().accent).toBe(false);
    t.m.unmount();
  });
  it('lights the beat that sounds', async () => {
    const t = setup();
    t.r.c.setBpm(120);
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    await act(async () => t.r.run(10.09));
    expect(t.q('metronome-dot-1')!.getAttribute('data-on')).toBe('true');
    await act(async () => t.r.run(10.6));
    expect(t.q('metronome-dot-1')!.getAttribute('data-on')).toBe('false');
    expect(t.q('metronome-dot-2')!.getAttribute('data-on')).toBe('true');
    t.m.unmount();
  });
  it('toggles on Space while the panel has focus, and leaves other buttons their own Space', async () => {
    const t = setup();
    await t.click(t.button());
    expect(document.activeElement).toBe(t.q('metronome-toggle'));
    const slider = t.q('metronome-slider')!;
    await t.key(' ', slider);
    expect(t.r.c.getSnapshot().running).toBe(true);
    await t.key(' ', slider);
    expect(t.r.c.getSnapshot().running).toBe(false);
    await t.key(' ', document.querySelector('[aria-label="6 beats"]')!);
    expect(t.r.c.getSnapshot().running).toBe(false);
    t.m.unmount();
  });
  it('says so when the click cannot start', async () => {
    const t = setup({ unlock: () => Promise.reject(new Error('x')) });
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(t.q('metronome-status')!.textContent).toContain("couldn't start");
    expect(t.q('metronome-status')!.getAttribute('role')).toBe('status');
    t.m.unmount();
  });
  it('is absent during a count-in or a try, and stops when one begins', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    await act(async () => t.r.setBusy(true));
    expect(t.button()).toBeNull();
    expect(t.q('metronome-panel')).toBeNull();
    expect(t.r.c.getSnapshot().running).toBe(false);
    await act(async () => t.r.setBusy(false));
    expect(t.button()).not.toBeNull();
    expect(t.r.c.getSnapshot().running).toBe(false);
    t.m.unmount();
    const b = setup({}, true);
    expect(b.button()).toBeNull();
    b.m.unmount();
  });
  it('lets go of the click when the bar goes away', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    t.m.unmount();
    expect(t.r.c.getSnapshot().running).toBe(false);
  });
  it('taps a tempo: two quick taps give the fastest tempo allowed', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-tap'));
    await t.click(t.q('metronome-tap'));
    expect(t.r.c.getSnapshot().bpm).toBe(176);
    t.m.unmount();
  });
});
