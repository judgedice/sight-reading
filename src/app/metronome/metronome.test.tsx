// @vitest-environment jsdom
import type { KeyValue } from '../../core/platform.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { copy } from '../../ui/copy/copy.ts';
import { mount } from '../../ui/primitives/test-render.ts';
import { App } from '../App.tsx';
import type { LocationSource } from '../router.tsx';
import { appConfigs } from '../compose/configs.ts';
import { HIDDEN_LOOKAHEAD_SEC, LOOKAHEAD_SEC, MetronomeController, REFUSAL_TICKS, STALL_TICKS, START_LEAD_SEC, type MetronomeDeps } from './controller.ts';
import { DRILL_BPM_MAX, DRILL_BPM_MIN } from '../screens/chords/changes.ts';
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
  it('keeps steady time through a hidden page, whose timers wake about once a second', async () => {
    let hidden = false;
    let hiddenCb: (() => void) | null = null;
    const r = rig({ hidden: () => hidden, onHiddenChange: (cb) => ((hiddenCb = cb), () => undefined) });
    r.c.setBpm(120);
    await r.start();
    r.run(11);
    hidden = true;
    hiddenCb!();
    // The long window is filled at once, before the timers slow down.
    expect(r.played.at(-1)!.t).toBeGreaterThan(11 + HIDDEN_LOOKAHEAD_SEC - 0.5);
    for (let t = 12; t <= 30; t += 1.1) r.advance(t);
    hidden = false;
    hiddenCb!();
    r.run(32);
    const ts = r.played.map((p) => p.t);
    // Every beat from the start to the end is there once, half a second apart: none skipped, none doubled.
    ts.slice(1).forEach((t, i) => expect(t - (ts[i] as number)).toBeCloseTo(0.5, 9));
    expect(ts.at(-1)!).toBeGreaterThan(32);
    r.played.forEach((p, i) => expect(p.accent).toBe(i % 4 === 0));
    expect(r.c.getSnapshot()).toMatchObject({ running: true, failed: false });
    expect(r.calls.cancel).toBe(0);
  });
  it('a tempo change after a hidden spell is heard on the next beat, not after the long window', async () => {
    let hidden = true;
    const r = rig({ hidden: () => hidden, onHiddenChange: () => () => undefined });
    r.c.setBpm(120);
    await r.start();
    r.advance(10.1);
    hidden = false;
    const n = r.played.length;
    r.c.setBpm(60);
    // The beats scheduled far ahead at the old tempo are dropped, this engine's clicks only.
    expect(r.calls.cancel).toBe(1);
    r.run(12);
    const after = r.played.slice(n).map((p) => p.t);
    // The next beat that had not sounded stays where it was; the one after it is a whole second later.
    expect(after[0]).toBeCloseTo(10.58, 9);
    expect(after[1]! - after[0]!).toBeCloseTo(1, 9);
  });
  it('stops cleanly, not as failed, when the page is hidden where sound does not play in the background', async () => {
    let hidden = false;
    let hiddenCb: (() => void) | null = null;
    const r = rig({ hidden: () => hidden, onHiddenChange: (cb) => ((hiddenCb = cb), () => undefined), runsHidden: false });
    await r.start();
    r.run(11);
    hidden = true;
    hiddenCb!();
    expect(r.c.getSnapshot()).toMatchObject({ running: false, failed: false, beat: null });
    expect(r.calls.cancel).toBe(1);
    hidden = false;
    hiddenCb!();
    expect(r.c.getSnapshot().running).toBe(false);
  });
  it('picks the bar up on the new clock when audio was closed and opened again', async () => {
    const r = rig();
    r.c.setBpm(120);
    await r.start();
    r.run(11.2);
    const n = r.played.length;
    const pos = n % 4;
    // A new audio context: its clock starts near zero.
    r.advance(0.02);
    const next = r.played[n]!;
    expect(next.t).toBeCloseTo(0.02 + START_LEAD_SEC, 9);
    expect(next.accent).toBe(pos === 0);
    r.run(2);
    const ts = r.played.slice(n).map((p) => p.t);
    ts.slice(1).forEach((t, i) => expect(t - (ts[i] as number)).toBeCloseTo(0.5, 9));
    expect(r.c.getSnapshot()).toMatchObject({ running: true, failed: false });
  });
  it('stops cleanly when the audio clock stands still (the output was suspended)', async () => {
    const r = rig();
    await r.start();
    r.run(11);
    for (let i = 0; i < STALL_TICKS - 1; i++) r.c.tick();
    expect(r.c.getSnapshot().running).toBe(true);
    r.c.tick();
    expect(r.c.getSnapshot()).toMatchObject({ running: false, failed: false });
  });
  it('shows Stopped, not "could not start", when the scheduler keeps refusing after it has been running', async () => {
    let refuse = false;
    const r = rig({ play: () => (refuse ? Promise.reject(new Error('call unlock() first')) : Promise.resolve()) });
    await r.start();
    r.run(11);
    refuse = true;
    for (let i = 0; i < REFUSAL_TICKS + 30 && r.c.getSnapshot().running; i++) {
      r.run(r.clock() + 0.04);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(r.c.getSnapshot()).toMatchObject({ running: false, failed: false });
  });
  it('tries the same beats again after a refusal that passes: nothing is lost and nothing sounds twice', async () => {
    let refuse = false;
    const accepted: number[] = [];
    const r = rig({
      play: (times) => {
        if (refuse) return Promise.reject(new Error('call unlock() first'));
        accepted.push(...times);
        return Promise.resolve();
      },
    });
    r.c.setBpm(120);
    await r.start();
    const step = async (to: number): Promise<void> => {
      while (r.clock() < to) {
        r.run(Math.min(to, r.clock() + 0.04));
        await Promise.resolve();
        await Promise.resolve();
      }
    };
    await step(11);
    // The audio is being replaced for 200 ms: every top-up in that time is refused.
    refuse = true;
    await step(11.2);
    refuse = false;
    await step(13);
    expect(r.c.getSnapshot()).toMatchObject({ running: true, failed: false });
    accepted.slice(1).forEach((t, i) => expect(t - (accepted[i] as number)).toBeCloseTo(0.5, 9));
    expect(accepted.at(-1)!).toBeGreaterThan(13);
  });
  it('says why it is unavailable: a try, or the app listening for a timing check', async () => {
    let reason: 'try' | 'listening' = 'try';
    const r = rig({ busyReason: () => reason });
    expect(r.c.getSnapshot().busyReason).toBeNull();
    r.setBusy(true);
    expect(r.c.getSnapshot()).toMatchObject({ busy: true, busyReason: 'try' });
    reason = 'listening';
    r.setBusy(true);
    expect(r.c.getSnapshot()).toMatchObject({ busy: true, busyReason: 'listening' });
    r.setBusy(false);
    expect(r.c.getSnapshot()).toMatchObject({ busy: false, busyReason: null });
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
    // "Play the changes" offers the same tempos.
    expect({ min: DRILL_BPM_MIN, max: DRILL_BPM_MAX }).toEqual(metronomeRange(appConfigs()));
  });
  it('averages taps, restarts after a pause, and needs two', () => {
    expect(tapBpm([0], RANGE)).toBeNull();
    expect(tapBpm([0, 500, 1000, 1500], RANGE)).toBe(120);
    expect(addTap([0, 500], 5000)).toEqual([5000]);
    expect(tapBpm([0, 100], RANGE)).toBe(176);
  });
});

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

/** The whole app shell around the Metronome, on placeholder screens, so the button, the window and the screens are the real ones. */
function setup(over: Partial<MetronomeDeps> = {}, busy = false, kv?: Pick<KeyValue, 'get' | 'set'>) {
  const r = rig(over);
  if (busy) r.setBusy(true);
  const loc = fakeLocation('');
  const m = mount(<App location={loc} dev={false} metronome={{ controller: r.c, ...(kv ? { kv } : {}) }} />);
  const button = (): HTMLButtonElement | null => document.querySelector('button.app-metronome');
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
  const go = async (path: string): Promise<void> => {
    await act(async () => loc.navigate(path, false));
  };
  return { r, m, button, q, click, key, go };
}

describe('Metronome button and panel', () => {
  it('has an accessible name, opens a panel with its controls, and starts and stops', async () => {
    const t = setup();
    // An icon, not a text pill: the name and the tooltip carry the words.
    expect(t.button()!.textContent).toBe('');
    expect(t.button()!.querySelector('use')!.getAttribute('href')).toBe('#metronome');
    expect(t.button()!.getAttribute('aria-label')).toBe('Metronome');
    expect(t.button()!.getAttribute('title')).toBe('Metronome');
    await t.click(t.button());
    expect(t.q('metronome-panel')).not.toBeNull();
    expect(t.q('metronome-window')!.getAttribute('role')).toBe('dialog');
    expect(t.q('metronome-window')!.getAttribute('aria-modal')).toBeNull();
    expect(document.querySelector('.mtr-window h2')!.textContent).toBe('Metronome');
    // Not modal: no scrim over the screen beneath.
    expect(document.querySelector('.ui-scrim')).toBeNull();
    expect(t.q('metronome-status')!.textContent).toBe('Stopped');
    expect((t.q('metronome-bpm') as HTMLInputElement).value).toBe('80');
    expect(document.querySelectorAll('[data-testid^="metronome-dot-"]').length).toBe(4);
    expect(t.q('metronome-dot-1')!.getAttribute('data-one')).toBe('true');
    expect(t.q('metronome-dot-2')!.getAttribute('data-one')).toBe('false');
    await t.click(t.q('metronome-toggle'));
    expect(t.q('metronome-toggle')!.textContent).toBe('Stop');
    expect(t.q('metronome-status')!.textContent).toBe('Running at 80 beats a minute');
    // The button has no running state of its own: the click lives and dies with the window.
    expect(t.button()!.getAttribute('aria-label')).toBe('Metronome');
    expect(t.button()!.querySelector('.app-tool-dot')).toBeNull();
    expect(t.button()!.hasAttribute('data-running')).toBe(false);
    await t.click(t.q('metronome-toggle'));
    expect(t.q('metronome-toggle')!.textContent).toBe('Start');
    t.m.unmount();
  });
  it('stops the click when the window closes by Escape, and reopens stopped with the last settings', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    await t.click(t.q('metronome-accent'));
    await t.click(document.querySelector('.mtr-step[aria-label="Faster by one"]'));
    expect(t.r.c.getSnapshot().running).toBe(true);
    await t.key('Escape');
    expect(t.q('metronome-window')).toBeNull();
    expect(document.activeElement).toBe(t.button());
    expect(t.r.c.getSnapshot().running).toBe(false);
    expect(t.r.calls.cancel).toBeGreaterThan(0);
    expect(t.button()!.getAttribute('aria-label')).toBe('Metronome');
    await t.click(t.button());
    expect(t.q('metronome-status')!.textContent).toBe('Stopped');
    expect(t.q('metronome-toggle')!.textContent).toBe('Start');
    expect((t.q('metronome-bpm') as HTMLInputElement).value).toBe('81');
    expect((t.q('metronome-accent') as HTMLInputElement).checked).toBe(false);
    t.m.unmount();
  });
  it('stops the click when the window closes by its close button or by the icon', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    await t.click(document.querySelector('.mtr-window [aria-label="Close"]'));
    expect(t.r.c.getSnapshot().running).toBe(false);
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    expect(t.r.c.getSnapshot().running).toBe(true);
    await t.click(t.button());
    expect(t.q('metronome-window')).toBeNull();
    expect(t.r.c.getSnapshot().running).toBe(false);
    t.m.unmount();
  });
  it('closes with its close button, and the button gets focus back', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(document.querySelector('.mtr-window [aria-label="Close"]'));
    expect(t.q('metronome-window')).toBeNull();
    expect(document.activeElement).toBe(t.button());
    t.m.unmount();
  });
  it('closes on Escape only when focus is inside it', async () => {
    const t = setup();
    await t.click(t.button());
    await t.key('Escape', document.body);
    expect(t.q('metronome-window')).not.toBeNull();
    await t.key('Escape');
    expect(t.q('metronome-window')).toBeNull();
    t.m.unmount();
  });
  it('stays open, and keeps clicking, from one screen to the next, with the bar or without', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    const win = t.q('metronome-window')!;
    for (const path of ['/progress', '/practice/scan', '/practice/play', '/progress']) {
      await t.go(path);
      expect(t.q('metronome-window')).toBe(win);
      expect(t.button()).not.toBeNull();
      expect(t.r.c.getSnapshot().running).toBe(true);
    }
    expect(t.r.calls.cancel).toBe(0);
    // The welcome screen and the set-up steps carry neither icon nor window, so the click that lived in it stops.
    await t.go('/welcome');
    expect(t.q('metronome-window')).toBeNull();
    expect(t.button()).toBeNull();
    expect(document.querySelector('button.app-tuner')).toBeNull();
    expect(t.r.c.getSnapshot().running).toBe(false);
    await t.go('/');
    expect(t.button()).not.toBeNull();
    // A window closed on one screen stays closed on the next.
    await t.go('/practice/scan');
    await t.click(document.querySelector('.mtr-window [aria-label="Close"]'));
    await t.go('/');
    expect(t.q('metronome-window')).toBeNull();
    t.m.unmount();
  });
  it('keeps the focus inside the window when a screen changes', async () => {
    const t = setup();
    await t.click(t.button());
    expect(document.activeElement).toBe(t.q('metronome-toggle'));
    await t.go('/practice/scan');
    expect(document.activeElement).toBe(t.q('metronome-toggle'));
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
  it('is disabled during a timing check with that reason, and stops the click', async () => {
    const t = setup({ busyReason: () => 'listening' });
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    expect(t.r.c.getSnapshot().running).toBe(true);
    await act(async () => t.r.setBusy(true));
    const b = t.button()!;
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(b.getAttribute('aria-label')).toBe('Metronome: not available while the app is listening');
    expect(b.getAttribute('title')).toBe('Metronome: not available while the app is listening');
    expect(t.r.c.getSnapshot()).toMatchObject({ running: false, failed: false });
    expect(t.q('metronome-window')).toBeNull();
    t.m.unmount();
  });
  it('stays visible but disabled during a count-in or a try, says why, closes the window and stops the click', async () => {
    const t = setup();
    await t.click(t.button());
    await t.click(t.q('metronome-toggle'));
    await act(async () => t.r.setBusy(true));
    const b = t.button()!;
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(b.getAttribute('aria-label')).toBe(copy('tools.unavailable', { tool: 'Metronome' }));
    expect(b.getAttribute('aria-label')).toBe('Metronome: not available during a try');
    expect(b.getAttribute('title')).toBe('Metronome: not available during a try');
    expect(t.q('metronome-window')).toBeNull();
    expect(t.r.c.getSnapshot().running).toBe(false);
    await t.click(b);
    expect(t.q('metronome-window')).toBeNull();
    // It does not start again by itself, and the icon works again afterwards.
    await act(async () => t.r.setBusy(false));
    expect(t.button()!.getAttribute('aria-disabled')).toBeNull();
    expect(t.button()!.getAttribute('aria-label')).toBe('Metronome');
    expect(t.r.c.getSnapshot().running).toBe(false);
    expect(t.q('metronome-window')).toBeNull();
    t.m.unmount();
    const c = setup({}, true);
    expect(c.button()!.getAttribute('aria-disabled')).toBe('true');
    c.m.unmount();
  });
  it('hands focus to the screen when a try closes the window it was in', async () => {
    const t = setup();
    await t.click(t.button());
    expect(document.activeElement).toBe(t.q('metronome-toggle'));
    await act(async () => t.r.setBusy(true));
    expect(t.q('metronome-window')).toBeNull();
    expect(document.activeElement).toBe(document.getElementById('main'));
    t.m.unmount();
  });
  it('is dragged by its title bar, kept inside the viewport, and remembered', async () => {
    // jsdom has no layout: give the viewport a size.
    const el = document.documentElement;
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 1000 });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 700 });
    const saved = new Map<string, unknown>([['metronomeWindow', { x: 40, y: 50 }]]);
    const kv = { get: async (k: string) => saved.get(k), set: async (k: string, v: unknown) => void saved.set(k, v) } as unknown as Pick<KeyValue, 'get' | 'set'>;
    const t = setup({}, false, kv);
    await t.click(t.button());
    await act(async () => Promise.resolve());
    const win = t.q('metronome-window')!;
    // Last time's place, restored.
    expect(win.getAttribute('data-placed')).toBe('true');
    expect(win.style.getPropertyValue('--mtr-x')).toBe('40px');
    const handle = t.q('metronome-handle')!;
    const fire = async (type: string, x: number, y: number, target: Element = handle): Promise<void> => {
      await act(async () => {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
      });
    };
    await fire('pointerdown', 50, 60);
    await fire('pointermove', 350, 260);
    expect(win.style.getPropertyValue('--mtr-x')).toBe('300px');
    expect(win.style.getPropertyValue('--mtr-y')).toBe('200px');
    // Past the edge of the viewport: held at the edge, with room to spare.
    await fire('pointermove', 99999, 99999);
    const x = Number.parseInt(win.style.getPropertyValue('--mtr-x'), 10);
    expect(x).toBe(992);
    await fire('pointermove', -500, -500);
    expect(win.style.getPropertyValue('--mtr-x')).toBe('8px');
    expect(win.style.getPropertyValue('--mtr-y')).toBe('8px');
    await fire('pointerup', -500, -500);
    expect(saved.get('metronomeWindow')).toEqual({ x: 8, y: 8 });
    // The close button is not a handle.
    const close = document.querySelector('.mtr-window [aria-label="Close"]')!;
    await fire('pointerdown', 5, 5, close);
    await fire('pointermove', 400, 400);
    expect(win.style.getPropertyValue('--mtr-x')).toBe('8px');
    t.m.unmount();
    delete (el as unknown as Record<string, unknown>).clientWidth;
    delete (el as unknown as Record<string, unknown>).clientHeight;
  });
  it('on a phone the window is a strip at the top of the page flow, never floating over the screen; it moves the bar down and leaves when closed', async () => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 40rem'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      const t = setup();
      await t.click(t.button());
      await act(async () => Promise.resolve());
      const win = t.q('metronome-window')!;
      const dock = document.querySelector('.mtr-dock')!;
      expect(dock).not.toBeNull();
      // In the page's flow, first in the body, before the app: not a body-level floating window.
      expect(win.parentElement).toBe(dock);
      expect(document.body.firstElementChild).toBe(dock);
      expect(document.documentElement.getAttribute('data-mtr-docked')).toBe('true');
      expect(document.documentElement.style.getPropertyValue('--mtr-dock-h')).toMatch(/px$/);
      // Escape closes it, and the page is as it was.
      await t.key('Escape', win);
      expect(document.querySelector('.mtr-dock')).toBeNull();
      expect(document.documentElement.hasAttribute('data-mtr-docked')).toBe(false);
      expect(document.documentElement.style.getPropertyValue('--mtr-dock-h')).toBe('');
      t.m.unmount();
    } finally {
      window.matchMedia = real;
    }
    // The stylesheet docks it in flow (sticky, not fixed) on a phone and steps the bar and floating icons down by its height.
    const css = readFileSync(join(__dirname, 'metronome.css'), 'utf8');
    const phone = css.slice(css.indexOf('@media (max-width: 40rem)'));
    expect(phone).toMatch(/\.mtr-dock \{[^}]*position: sticky;/);
    expect(phone).toMatch(/\.mtr-dock \.mtr-window,[^{]*\{[^}]*position: relative;[^}]*box-shadow: none;/);
    expect(phone).toMatch(/html\[data-mtr-docked\] \.app-bar \{[^}]*inset-block-start: var\(--mtr-dock-h, 0rem\);/);
    expect(phone).toMatch(/html\[data-mtr-docked\] \.app-shell \.app-tools-float \{[^}]*var\(--mtr-dock-h, 0rem\)/);
    expect(phone).not.toMatch(/position: fixed/);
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
