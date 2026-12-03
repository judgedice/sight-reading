import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioRouteInfo, MessagePortLike, PlatformCapabilities, RouteChangeCause } from '../../../core/platform.ts';
import type { Calibration } from '../../../core/types.ts';
import { calibrationStatus } from '../../../app/compose/calibration-status.ts';
import { NativeAudioBackend } from './native-audio-backend.ts';
import { FakeNativeIpc, type FakeNativeIpcOptions } from './testing/fake-native-ipc.ts';

const caps = (): PlatformCapabilities => ({
  platform: 'desktop', outputLatencyReported: false, wakeLock: true, serviceWorker: false, persistentStorage: 'best-effort', osFamily: 'linux', displayMode: 'browser',
});

const INPUTS = [
  { id: 'dev:a', name: 'Fake microphone A', isDefault: true },
  { id: 'dev:b', name: 'Fake microphone B', isDefault: false },
  { id: 'dev:c', name: 'Fake microphone A', isDefault: false },
];

const open: (() => void)[] = [];
afterEach(() => {
  for (const c of open.splice(0)) c();
});

function setup(o: FakeNativeIpcOptions = {}): { ipc: FakeNativeIpc; be: NativeAudioBackend } {
  const ipc = new FakeNativeIpc({ inputs: INPUTS, route: { inputUid: 'dev:a' }, ...o });
  const be = new NativeAudioBackend({ ipc, capabilities: caps(), perfNow: ipc.perfNow });
  return { ipc, be };
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('listing the microphones', () => {
  it('lists what the engine lists, by id, with the name as the label and the default marked', async () => {
    const { ipc, be } = setup();
    expect(await be.listInputs()).toEqual([
      { id: 'dev:a', label: 'Fake microphone A', isDefault: true },
      { id: 'dev:b', label: 'Fake microphone B', isDefault: false },
      { id: 'dev:c', label: 'Fake microphone A', isDefault: false },
    ]);
    expect(ipc.calls).toEqual(['inputDevices']);
  });

  it('asks again on a timer while someone listens, calls back only when the list changed, and stops when asked', async () => {
    vi.useFakeTimers();
    try {
      const { ipc, be } = setup();
      let n = 0;
      const off = be.onInputsChange(() => (n += 1));
      await vi.advanceTimersByTimeAsync(4000);
      expect(n).toBe(0); // the first answer is the baseline
      await vi.advanceTimersByTimeAsync(4000);
      expect(n).toBe(0); // unchanged: silent
      ipc.setInputs(INPUTS.slice(0, 2));
      await vi.advanceTimersByTimeAsync(4000);
      expect(n).toBe(1);
      off();
      const asked = ipc.calls.length;
      await vi.advanceTimersByTimeAsync(20000);
      expect(ipc.calls).toHaveLength(asked);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('opening and changing the microphone', () => {
  it('opens the chosen device, sending its id and not its name, and reports the route that holds that id', async () => {
    const { ipc, be } = setup();
    await be.chooseInput('dev:c');
    const route = await be.unlock();
    expect(ipc.openInputDevices).toEqual(['dev:c']);
    const plain = setup();
    const first = await plain.be.unlock();
    expect(plain.ipc.openInputDevices).toEqual([null]);
    expect(route.routeKey).not.toBe(first.routeKey);
  });

  it('two devices that share a name have different route keys: the key follows the id', async () => {
    const { be } = setup();
    const a = await be.unlock();
    const c = await be.chooseInput('dev:c');
    expect(INPUTS[0]?.name).toBe(INPUTS[2]?.name);
    expect(c?.routeKey).not.toBe(a.routeKey);
  });

  it('with the engine open, switches the input without opening a new engine, and reports the change as chosen', async () => {
    const { ipc, be } = setup();
    const first = await be.unlock();
    const seen: [AudioRouteInfo, RouteChangeCause | undefined][] = [];
    const latency: string[] = [];
    be.onRouteChange((r, cause) => seen.push([r, cause]));
    be.onLatency((r) => latency.push(r.routeKey));
    const next = await be.chooseInput('dev:b');
    expect(ipc.setInputDeviceCalls).toEqual(['dev:b']);
    expect(ipc.openCalls).toHaveLength(1);
    expect(next?.routeKey).not.toBe(first.routeKey);
    expect(seen).toEqual([[next, 'chosen']]);
    expect(latency).toEqual([next?.routeKey]);
    expect(be.inputChoice()).toEqual({ id: 'dev:b', fellBack: false });
    // Choosing the same device again is not a change.
    await be.chooseInput('dev:b');
    expect(seen).toHaveLength(1);
    // Back to the default: the first route's key again.
    const back = await be.chooseInput(null);
    expect(back?.routeKey).toBe(first.routeKey);
    expect(seen.map(([, c]) => c)).toEqual(['chosen', 'chosen']);
  });

  it('with no engine open, remembers the choice for the next open and calls the engine for nothing', async () => {
    const { ipc, be } = setup();
    expect(await be.chooseInput('dev:b')).toBeNull();
    expect(ipc.calls).toEqual([]);
    await be.unlock();
    expect(ipc.openInputDevices).toEqual(['dev:b']);
    await be.close();
    await be.unlock();
    expect(ipc.openInputDevices).toEqual(['dev:b', 'dev:b']);
  });

  it('a microphone the engine no longer has opens the default, says so, and keeps the choice', async () => {
    const { ipc, be } = setup({ inputs: INPUTS.slice(0, 2) });
    await be.chooseInput('dev:gone');
    const route = await be.unlock();
    expect(ipc.openInputDevices).toEqual([null]);
    expect(be.inputChoice()).toEqual({ id: 'dev:gone', fellBack: true });
    expect(route.routeKey).toBe((await setup({ inputs: INPUTS.slice(0, 2) }).be.unlock()).routeKey);
  });

  it('a device that does not open leaves the old microphone and the choice as they were', async () => {
    const { ipc, be } = setup();
    await be.unlock();
    await be.chooseInput('dev:b');
    await expect(be.chooseInput('dev:gone')).rejects.toThrow('audio input device not found');
    expect(be.inputChoice()).toEqual({ id: 'dev:b', fellBack: false });
    expect(ipc.chosenInput).toBe('dev:b');
  });

  it('enabling the input after it was released tries the default once when the chosen one has gone', async () => {
    const { ipc, be } = setup();
    be.setInputEnabled(false);
    await be.unlock();
    await be.chooseInput('dev:b');
    ipc.failNext('setInput', 'audio input device not found: dev:b');
    be.setInputEnabled(true);
    await be.unlock();
    expect(ipc.setInputDeviceCalls).toEqual(['dev:b', null]);
    expect(be.inputChoice()).toEqual({ id: 'dev:b', fellBack: true });
  });

  it('is refused while a take is capturing and while the engine measures, and says it is busy', async () => {
    const { ipc, be } = setup();
    await be.unlock();
    const ch = new MessageChannel();
    open.push(() => {
      ch.port1.close();
      ch.port2.close();
    });
    await be.startCapture(ch.port1 as unknown as MessagePortLike);
    expect(be.inputBusy()).toBe(true);
    await expect(be.chooseInput('dev:b')).rejects.toThrow(/capturing/);
    expect(ipc.setInputDeviceCalls).toEqual([]);
    be.stopCapture();
    await tick();
    expect(be.inputBusy()).toBe(false);
    await be.chooseInput('dev:b');
    expect(ipc.setInputDeviceCalls).toEqual(['dev:b']);
  });
});

describe('a changed microphone is a changed route: timing is not calibrated until it is calibrated', () => {
  const measured = (routeKey: string): Calibration =>
    ({ routeKey, outputMode: 'speakers', method: 'loopback', roundTripMs: 24, measuredAt: '2026-12-03T10:00:00.000Z', stale: false, clicksDetected: 10, spreadMs: 0.1 }) as unknown as Calibration;
  const facts = (routeKey: string | null, calibrations: Calibration[]) => ({
    calibrations,
    routeKey,
    outputMode: 'speakers' as const,
    lastFailure: null,
    now: Date.parse('2026-12-03T12:00:00.000Z'),
    localDay: (ms: number) => new Date(ms).toISOString().slice(0, 10),
  });

  it('the new route reads as not calibrated, the old one stays calibrated, and an already stored one is used', async () => {
    const { be } = setup();
    const a = await be.unlock();
    const cals = [measured(a.routeKey)];
    expect(calibrationStatus(facts(a.routeKey, cals)).state).toBe('ok');

    const b = await be.chooseInput('dev:b');
    expect(b).not.toBeNull();
    // Another microphone: the stored calibration belongs to the first route, so this one is not calibrated.
    expect(calibrationStatus(facts(b?.routeKey ?? null, cals)).state).toBe('changed');

    // Calibrated on the second microphone: it is calibrated there and the first is still calibrated on its own.
    const both = [...cals, { ...measured(b?.routeKey ?? ''), measuredAt: '2026-12-03T10:05:00.000Z' }];
    expect(calibrationStatus(facts(b?.routeKey ?? null, both)).state).toBe('ok');

    // Back to the first: its stored calibration is found again, nothing was thrown away.
    const back = await be.chooseInput('dev:a');
    expect(back?.routeKey).toBe(a.routeKey);
    expect(calibrationStatus(facts(back?.routeKey ?? null, both)).state).toBe('ok');
  });
});


class SlowIpc extends FakeNativeIpc {
  release: (() => void) | null = null;
  fail: string | null = null;
  override async setInputDevice(a: { device: string | null }) {
    await new Promise<void>((r) => (this.release = r)); // the engine is closing and reopening the input stream
    if (this.fail) throw new Error(this.fail);
    return super.setInputDevice(a);
  }
}

describe('a microphone change in flight', () => {
  it('is busy until it settles; unlock and a capture wait for it, so a run holds the new route, never the old one', async () => {
    const ipc = new SlowIpc({ inputs: INPUTS, route: { inputUid: 'dev:a' } });
    const be = new NativeAudioBackend({ ipc, capabilities: caps(), perfNow: ipc.perfNow });
    const a = await be.unlock();
    const choosing = be.chooseInput('dev:b');
    await tick();
    expect(be.inputBusy()).toBe(true);
    await expect(be.chooseInput('dev:a')).rejects.toThrow(/cannot change/);
    let unlocked: string | null = null;
    void be.unlock().then((r) => (unlocked = r.routeKey));
    const ch = new MessageChannel();
    open.push(() => {
      ch.port1.close();
      ch.port2.close();
    });
    const started = be.startCapture(ch.port1 as unknown as MessagePortLike);
    await tick();
    expect(unlocked).toBeNull(); // still waiting for the change
    expect(ipc.captureRunning).toBe(false);
    ipc.release?.();
    const b = await choosing;
    await started;
    expect(b?.routeKey).not.toBe(a.routeKey);
    expect(unlocked).toBe(b?.routeKey);
    expect(ipc.chosenInput).toBe('dev:b');
    expect(ipc.captureRunning).toBe(true);
    expect(be.inputBusy()).toBe(true); // now because it captures
  });

  it('a change that leaves the engine without its input says so, and the next unlock opens the input again', async () => {
    const ipc = new SlowIpc({ inputs: INPUTS, route: { inputUid: 'dev:a' } });
    const be = new NativeAudioBackend({ ipc, capabilities: caps(), perfNow: ipc.perfNow });
    await be.unlock();
    ipc.fail = 'audio backend error: the input stream did not hand the capture half back';
    const choosing = be.chooseInput('dev:b');
    await tick();
    ipc.release?.();
    await expect(choosing).rejects.toMatchObject({ name: 'InputLostError' });
    expect(be.inputBusy()).toBe(false);
    ipc.fail = null;
    await be.unlock();
    expect(ipc.setInputCalls.at(-1)).toBe(true);
  });

  it('a refusal that changed nothing (not found, busy) is passed on as it is and the input stays open', async () => {
    const ipc = new SlowIpc({ inputs: INPUTS, route: { inputUid: 'dev:a' } });
    const be = new NativeAudioBackend({ ipc, capabilities: caps(), perfNow: ipc.perfNow });
    await be.unlock();
    ipc.fail = 'audio input device not found: dev:z';
    const choosing = be.chooseInput('dev:z');
    await tick();
    ipc.release?.();
    await expect(choosing).rejects.toThrow('not found');
    const before = ipc.setInputCalls.length;
    await be.unlock();
    expect(ipc.setInputCalls).toHaveLength(before);
  });
});
