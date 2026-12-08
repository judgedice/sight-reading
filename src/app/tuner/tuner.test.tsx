// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import type { Instrument } from '../../core/types.ts';
import { mount } from '../../ui/primitives/test-render.ts';
import { appConfigs } from '../compose/configs.ts';
import type { MicOutcome } from '../screens/onboarding/services.ts';
import { TunerButton, TunerServicesProvider } from './index.ts';
import type { TunerServices } from './services.ts';
import { IN_TUNE_CENTS, initialTuner, tunerReading, tunerStep, verdictOf, type TunerFrame, type TunerState } from './tuner-model.ts';

const cfg = appConfigs();
const sax = (): Instrument => cfg.instrumentById['sax-alto']!;
const flute = (): Instrument => Object.values(cfg.instrumentById).find((i) => i.writtenMinusSounding.chromatic === 0 && i.family !== 'voice')!;
const feed = (frames: TunerFrame[]): TunerState => frames.reduce(tunerStep, initialTuner);
const A4 = 69;

describe('tuner model', () => {
  it('writes an alto sax concert A4 as written F♯5 with the concert note kept', () => {
    const i = sax();
    expect(i.writtenMinusSounding.chromatic).toBe(9);
    const r = tunerReading(i, feed([{ t: 0, midi: A4, cents: 12 }]))!;
    expect(r.written).toBe('F♯5');
    expect(r.concert).toBe('A4');
    expect(r.transposed).toBe(true);
    expect(r.cents).toBe(12);
    expect(r.verdict).toBe('sharp');
  });
  it('leaves a concert-pitch instrument as it sounds', () => {
    const r = tunerReading(flute(), feed([{ t: 0, midi: A4, cents: -20 }]))!;
    expect(r.written).toBe('A4');
    expect(r.transposed).toBe(false);
    expect(r.verdict).toBe('flat');
  });
  it('calls up to 5 cents either way in tune, and 6 not', () => {
    expect(IN_TUNE_CENTS).toBe(5);
    expect(verdictOf(5)).toBe('in-tune');
    expect(verdictOf(-5)).toBe('in-tune');
    expect(verdictOf(0)).toBe('in-tune');
    expect(verdictOf(5.4)).toBe('sharp');
    expect(verdictOf(-6)).toBe('flat');
  });
  it('places the needle from 0 at -50 to 1 at +50 and clamps', () => {
    const at = (c: number): number => tunerReading(flute(), feed([{ t: 0, midi: A4, cents: c }]))!.at;
    expect(at(-50)).toBe(0);
    expect(at(0)).toBe(0.5);
    expect(at(50)).toBe(1);
    expect(at(49.9)).toBeLessThanOrEqual(1);
  });
  it('steadies the needle with a median and restarts on a new note', () => {
    const s = feed([5, 6, 40, 5, 6].map((c, k) => ({ t: k * 20, midi: A4, cents: c })));
    expect(s.cents).toBe(6);
    const n = tunerStep(s, { t: 120, midi: A4 + 1, cents: -3 });
    expect(n.cents).toBe(-3);
  });
  it('holds the note through a brief gap and clears after the hold', () => {
    const s = feed([{ t: 0, midi: A4, cents: 1 }]);
    expect(tunerStep(s, { t: 300, midi: null, cents: null }).midi).toBe(A4);
    expect(tunerStep(s, { t: 600, midi: null, cents: null }).midi).toBeNull();
    expect(tunerReading(flute(), initialTuner)).toBeNull();
  });
});

// The panel against a stand-in engine: what it shows and when it starts and stops its engine. What stopping the
// engine does to the microphone (nothing, while another feature holds it) is checked on the real wiring and the real
// backends in `compose/audio-ownership.test.ts`.
function setup(access: MicOutcome = { ok: true }, busy = false, reason?: 'try' | 'listening') {
  let sink: ((f: { t: number; midi: number | null; cents: number | null }) => void) | null = null;
  const events: string[] = [];
  let isBusy = busy;
  let busyCb: (() => void) | null = null;
  const services: TunerServices = {
    service: {
      listenAny: vi.fn((_id: string, on: never) => {
        events.push('listen');
        sink = on;
        return Promise.resolve();
      }),
      stop: vi.fn(() => events.push('stop')),
    } as unknown as TunerServices['service'],
    instrument: sax,
    a4Hz: () => 442,
    requestMic: vi.fn(() => {
      events.push('request');
      return Promise.resolve(access);
    }),
    busy: () => isBusy,
    ...(reason ? { busyReason: () => reason } : {}),
    onBusyChange: (cb) => {
      busyCb = cb;
      return () => {
        busyCb = null;
      };
    },
  };
  const m = mount(
    <TunerServicesProvider value={services}>
      <TunerButton />
    </TunerServicesProvider>,
  );
  const button = (): HTMLButtonElement | null => m.container.querySelector('button.app-tuner');
  const click = async (): Promise<void> => {
    await act(async () => {
      button()!.click();
    });
  };
  const text = (id: string): string => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? '';
  const setBusy = async (b: boolean): Promise<void> => {
    isBusy = b;
    await act(async () => busyCb?.());
  };
  return { m, services, events, click, button, text, setBusy, send: (f: { t: number; midi: number | null; cents: number | null }) => act(() => sink?.(f)) };
}

describe('Tuner button and panel', () => {
  it('has a label, asks for no microphone until clicked, and stops its engine on close', async () => {
    const t = setup();
    // An icon with a name and a tooltip, not a text pill.
    expect(t.button()!.textContent).toBe('');
    expect(t.button()!.querySelector('use')!.getAttribute('href')).toBe('#tuning-fork');
    expect(t.button()!.getAttribute('aria-label')).toBe('Tuner');
    expect(t.button()!.getAttribute('title')).toBe('Tuner');
    expect(t.events).toEqual([]);
    await t.click();
    expect(t.events).toEqual(['request', 'listen']);
    expect(t.button()!.getAttribute('aria-expanded')).toBe('true');
    await t.click();
    expect(t.events).toEqual(['request', 'listen', 'stop']);
    expect(document.querySelector('[data-testid="tuner-panel"]')).toBeNull();
    t.m.unmount();
  });
  it('shows Play a note with no signal, then the written note, cents and concert pitch', async () => {
    const t = setup();
    await t.click();
    expect(t.text('tuner-state')).toBe('Play a note');
    await t.send({ t: 0, midi: A4, cents: -12 });
    expect(t.text('tuner-state')).toBe('F♯5, 12 cents flat');
    expect(t.text('tuner-concert')).toBe('Sounds as A4');
    expect(document.body.textContent).toContain('A = 442 Hz');
    await t.send({ t: 20, midi: A4, cents: 2 });
    await t.send({ t: 40, midi: A4, cents: 3 });
    expect(t.text('tuner-state')).toBe('F♯5, In tune');
    expect(document.querySelector('[data-testid="tuner-panel"]')!.getAttribute('data-verdict')).toBe('in-tune');
    await t.click();
    t.m.unmount();
  });
  it('announces the note and whether it is flat, sharp or in tune, not every change in cents', async () => {
    const t = setup();
    await t.click();
    const live = document.querySelector('[data-testid="tuner-announce"]')!;
    expect(live.getAttribute('role')).toBe('status');
    // The visible reading is not itself a live region.
    expect(document.querySelector('[data-testid="tuner-state"]')!.getAttribute('role')).toBeNull();
    expect(live.textContent).toBe('Play a note');
    await t.send({ t: 0, midi: A4, cents: -12 });
    expect(live.textContent).toBe('F♯5, flat');
    await t.send({ t: 20, midi: A4, cents: -20 });
    await t.send({ t: 40, midi: A4, cents: -25 });
    expect(live.textContent).toBe('F♯5, flat');
    for (let i = 0; i < 8; i++) await t.send({ t: 60 + i * 20, midi: A4, cents: 2 });
    expect(live.textContent).toBe('F♯5, In tune');
    await t.click();
    t.m.unmount();
  });
  it('says so when the microphone is blocked and never listens', async () => {
    const t = setup({ ok: false, problem: 'denied' });
    await t.click();
    expect(document.querySelector('[data-testid="tuner-panel"]')!.getAttribute('data-phase')).toBe('denied');
    expect(document.body.textContent).toContain("microphone is blocked");
    expect(t.events).toEqual(['request']);
    await t.click();
    expect(t.events).toContain('stop');
    t.m.unmount();
  });
  it('closes on Escape and stops its engine', async () => {
    const t = setup();
    await t.click();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('[data-testid="tuner-panel"]')).toBeNull();
    expect(t.events.at(-1)).toBe('stop');
    t.m.unmount();
  });
  it('stays visible but disabled during a count-in or a try, and says why', async () => {
    const t = setup({ ok: true }, true);
    expect(t.button()!.getAttribute('aria-disabled')).toBe('true');
    expect(t.button()!.getAttribute('aria-label')).toBe('Tuner: not available during a try');
    expect(t.button()!.getAttribute('title')).toBe('Tuner: not available during a try');
    await t.click();
    expect(t.events).toEqual([]);
    expect(document.querySelector('[data-testid="tuner-panel"]')).toBeNull();
    await t.setBusy(false);
    expect(t.button()!.getAttribute('aria-disabled')).toBeNull();
    expect(t.button()!.getAttribute('aria-label')).toBe('Tuner');
    t.m.unmount();
  });
  it('says why when the app is listening for something else (Match a note, the microphone check, a timing check)', async () => {
    const t = setup({ ok: true }, true, 'listening');
    expect(t.button()!.getAttribute('aria-disabled')).toBe('true');
    expect(t.button()!.getAttribute('aria-label')).toBe('Tuner: not available while the app is listening');
    expect(t.button()!.getAttribute('title')).toBe('Tuner: not available while the app is listening');
    await t.click();
    expect(t.events).toEqual([]);
    t.m.unmount();
  });
  it('closes its panel and stops its engine when another feature starts capturing while it is open', async () => {
    const t = setup();
    await t.click();
    expect(t.events).toEqual(['request', 'listen']);
    await t.setBusy(true);
    expect(document.querySelector('[data-testid="tuner-panel"]')).toBeNull();
    expect(t.events.at(-1)).toBe('stop');
    expect(t.button()!.getAttribute('aria-disabled')).toBe('true');
    // It does not reopen by itself afterwards.
    await t.setBusy(false);
    expect(document.querySelector('[data-testid="tuner-panel"]')).toBeNull();
    expect(t.button()!.getAttribute('aria-expanded')).toBe('false');
    t.m.unmount();
  });
  it('stops its engine when the bar goes away', async () => {
    const t = setup();
    await t.click();
    t.m.unmount();
    expect(t.events.at(-1)).toBe('stop');
  });
});
