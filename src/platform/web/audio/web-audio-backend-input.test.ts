import { afterEach, describe, expect, it } from 'vitest';
import type { AudioRouteInfo, MessagePortLike, PlatformCapabilities, RouteChangeCause } from '../../../core/platform.ts';
import { WebAudioBackend } from './web-audio-backend.ts';
import { FakeAudioWorld, type FakeDevice, type WorldOptions } from './testing/fake-web-audio.ts';
import { routeKeyOf } from '../../shared/audio/route.ts';

const caps: PlatformCapabilities = {
  platform: 'web', outputLatencyReported: true, wakeLock: true, serviceWorker: true, persistentStorage: 'best-effort', osFamily: 'linux', displayMode: 'browser',
};

const MIC_A: FakeDevice = { deviceId: 'id-a', label: 'Built-in Microphone', groupId: 'g1' };
const MIC_B: FakeDevice = { deviceId: 'id-b', label: 'USB Microphone', groupId: 'g2' };
const DEFAULT: FakeDevice = { deviceId: 'default', label: 'Default - Built-in Microphone', groupId: 'g1' };

const open: (() => void)[] = [];
afterEach(() => {
  for (const c of open.splice(0)) c();
});

function setup(w: WorldOptions = {}): { world: FakeAudioWorld; be: WebAudioBackend } {
  const world = new FakeAudioWorld({ devices: [DEFAULT, { deviceId: 'communications', label: 'Communications - Built-in Microphone', groupId: 'g1' }, MIC_A, MIC_B], ...w });
  const be = new WebAudioBackend({ capabilities: caps, workletUrl: 'capture.worklet.js', deps: world.deps });
  open.push(() => {
    for (const c of world.contexts) for (const n of c.workletNodes) n.closePorts();
  });
  return { world, be };
}

describe('listing the microphones', () => {
  it('lists the real devices with their names, never the "default" and "communications" entries, and marks the default one', async () => {
    const { be } = setup();
    expect(await be.listInputs()).toEqual([
      { id: 'id-a', label: 'Built-in Microphone', isDefault: true },
      { id: 'id-b', label: 'USB Microphone', isDefault: false },
    ]);
  });

  it('lists nothing for a browser that has not been allowed the microphone (blank ids), and nothing without enumerateDevices', async () => {
    const blank = setup({ devices: [{ deviceId: '', label: '' }] });
    expect(await blank.be.listInputs()).toEqual([]);
    const none = setup();
    delete (none.world.mediaDevices as { enumerateDevices?: unknown }).enumerateDevices;
    expect(await none.be.listInputs()).toEqual([]);
  });

  it('tells the page when the list may have changed (devicechange), and stops when asked', () => {
    const { world, be } = setup();
    let n = 0;
    const off = be.onInputsChange(() => (n += 1));
    world.devicechange();
    off();
    world.devicechange();
    expect(n).toBe(1);
    expect(world.mediaDevices.listenerCount('devicechange')).toBe(0);
  });
});

describe('opening the chosen microphone', () => {
  it('asks for the chosen device exactly, and for no device when none was chosen', async () => {
    const { world, be } = setup();
    expect(await be.chooseInput('id-b')).toBeNull();
    const route = await be.unlock();
    expect(world.constraints.at(-1)).toMatchObject({ deviceId: { exact: 'id-b' }, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    expect(route.routeKey).toBe(routeKeyOf('USB Microphone', 'speakers', 48000, 'linux'));
    expect(be.inputChoice()).toEqual({ id: 'id-b', fellBack: false });
    const other = setup();
    await other.be.unlock();
    expect(other.world.constraints.at(-1)).not.toHaveProperty('deviceId');
  });

  it('a chosen device that is not there opens the default, says so, and keeps the choice for when it returns', async () => {
    const { world, be } = setup();
    await be.chooseInput('id-gone');
    const route = await be.unlock();
    expect(be.inputChoice()).toEqual({ id: 'id-gone', fellBack: true });
    expect(world.constraints.map((c) => (c['deviceId'] as { exact: string } | undefined)?.exact)).toEqual(['id-gone', undefined]);
    expect(route.routeKey).toBe(routeKeyOf('Built-in Microphone', 'speakers', 48000, 'linux'));
    // It is plugged in again: the next open uses it and the notice is gone.
    world.devices = [...world.devices, { deviceId: 'id-gone', label: 'Headset', groupId: 'g3' }];
    await be.reopenInput();
    expect(be.inputChoice()).toEqual({ id: 'id-gone', fellBack: false });
  });

  it('a refusal that is not a missing device is not turned into a fallback', async () => {
    const { world, be } = setup();
    await be.chooseInput('id-b');
    world.mediaDevices.getUserMedia = async () => {
      throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    };
    await expect(be.unlock()).rejects.toThrow('denied');
  });
});

describe('changing the microphone while it is open', () => {
  it('reopens on the new device, keeps the context, changes the route key and reports it as chosen', async () => {
    const { world, be } = setup();
    const first = await be.unlock();
    expect(first.routeKey).toBe(routeKeyOf('Built-in Microphone', 'speakers', 48000, 'linux'));
    const seen: [AudioRouteInfo, RouteChangeCause | undefined][] = [];
    be.onRouteChange((r, cause) => seen.push([r, cause]));
    const contexts = world.contexts.length;
    const next = await be.chooseInput('id-b');
    expect(next?.routeKey).toBe(routeKeyOf('USB Microphone', 'speakers', 48000, 'linux'));
    expect(next?.routeKey).not.toBe(first.routeKey);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.[1]).toBe('chosen');
    expect(seen[0]?.[0].routeKey).toBe(next?.routeKey);
    expect(world.contexts).toHaveLength(contexts);
    expect(world.tracks[0]?.readyState).toBe('ended');
    expect(world.tracks[1]?.readyState).toBe('live');
    // Back again: the first route's key is the same one as before, so its stored calibration is found.
    const back = await be.chooseInput('id-a');
    expect(back?.routeKey).toBe(first.routeKey);
    expect(seen.map(([, c]) => c)).toEqual(['chosen', 'chosen']);
  });

  it('a device that does not open leaves the old microphone running and the choice as it was', async () => {
    const { world, be } = setup();
    await be.unlock();
    await be.chooseInput('id-b');
    const seen: string[] = [];
    be.onRouteChange((r) => seen.push(r.routeKey));
    await expect(be.chooseInput('id-gone')).rejects.toThrow();
    expect(be.inputChoice()).toEqual({ id: 'id-b', fellBack: false });
    expect(world.tracks.at(-1)?.readyState).toBe('live');
    expect(seen).toEqual([]);
  });

  it('is refused while a take is capturing, and says it is busy', async () => {
    const { world, be } = setup();
    await be.unlock();
    const ch = new MessageChannel();
    open.push(() => {
      ch.port1.close();
      ch.port2.close();
    });
    void be.startCapture(ch.port1 as unknown as MessagePortLike);
    for (let i = 0; i < 30 && !be.inputBusy(); i++) await world.advance(6);
    expect(be.inputBusy()).toBe(true);
    await expect(be.chooseInput('id-b')).rejects.toThrow(/capturing/);
    expect(be.inputChoice().id).toBeNull();
    be.stopCapture();
    expect(be.inputBusy()).toBe(false);
  });

  it('with the microphone released the choice waits for the next unlock', async () => {
    const { world, be } = setup();
    await be.unlock();
    be.releaseInput();
    expect(await be.chooseInput('id-b')).toBeNull();
    const route = await be.unlock();
    expect(route.routeKey).toBe(routeKeyOf('USB Microphone', 'speakers', 48000, 'linux'));
    expect(world.constraints.at(-1)).toMatchObject({ deviceId: { exact: 'id-b' } });
  });
});
