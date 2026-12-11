// The output device picker over the real native backend and FakeNativeIpc: what the "Output" setting never did. The
// owner's case: earbuds were the system's default output while the app said "Speakers".
import { describe, expect, it } from 'vitest';
import type { PlatformCapabilities } from '../../core/platform.ts';
import { NativeAudioBackend } from '../../platform/native/audio/native-audio-backend.ts';
import type { OutputDevice } from '../../platform/native/audio/ipc.ts';
import { FakeNativeIpc } from '../../platform/native/audio/testing/fake-native-ipc.ts';
import { isReservedKvKey, KV_AUDIO_OUTPUT } from '../../store/keys.ts';
import { MemoryKv } from '../../store/test-data.ts';
import { FakeAudioBackend } from '../../testkit/fake-backend.ts';
import { bluetoothMismatch } from '../output-picker.tsx';
import { createOutputPicker, restoreOutput } from './output-picker.ts';

const caps: PlatformCapabilities = { platform: 'desktop', outputLatencyReported: true, wakeLock: false, serviceWorker: false, persistentStorage: 'best-effort', osFamily: 'macos', displayMode: 'browser' };
const SPEAKERS: OutputDevice = { id: 'builtin-speakers', name: 'MacBook Pro Speakers', isDefault: false, transport: 'built-in' };
const EARBUDS: OutputDevice = { id: 'earbuds', name: 'Earbuds', isDefault: true, transport: 'bluetooth' };

function setup(outputs: OutputDevice[] = [SPEAKERS, EARBUDS], kv = new MemoryKv()) {
  const ipc = new FakeNativeIpc({ outputs });
  const audio = new NativeAudioBackend({ ipc, capabilities: { ...caps }, perfNow: ipc.perfNow });
  const closed: boolean[] = [];
  const picker = createOutputPicker({ audio, kv, afterChoose: (c) => closed.push(c) })!;
  return { ipc, audio, kv, picker, closed };
}

describe('the output device', () => {
  it('with no choice the system default plays, and the listing names it: earbuds as the default are seen, and warned about on "Speakers"', async () => {
    const { ipc, audio, picker } = setup();
    const l = await picker.list();
    expect(l.selectedId).toBeNull();
    expect(l.defaultLabel).toBe('Earbuds');
    expect(l.inUse).toEqual({ label: 'Earbuds', bluetooth: true });
    expect(l.options.map((o) => o.label)).toEqual(['MacBook Pro Speakers', 'Earbuds']);
    expect(bluetoothMismatch('speakers', l.inUse)).toBe(true);
    expect(bluetoothMismatch('bluetooth', l.inUse)).toBe(false);
    await audio.unlock();
    expect(ipc.openOutputDevices).toEqual([null]);
  });

  it('choosing the speakers opens them, whatever the system default is, remembers the choice, and gives that output its own route key', async () => {
    const { ipc, audio, kv, picker, closed } = setup();
    const onEarbuds = await audio.unlock();
    const l = await picker.choose('builtin-speakers');
    // Open audio was closed for the change: the app lets go, and the next start opens the chosen device.
    expect(closed).toEqual([true]);
    expect(l.selectedId).toBe('builtin-speakers');
    expect(l.inUse).toEqual({ label: 'MacBook Pro Speakers', bluetooth: false });
    expect(bluetoothMismatch('speakers', l.inUse)).toBe(false);
    const onSpeakers = await audio.unlock();
    expect(ipc.openOutputDevices).toEqual([null, 'builtin-speakers']);
    expect(onSpeakers.routeKey).not.toBe(onEarbuds.routeKey);
    expect(await kv.get(KV_AUDIO_OUTPUT)).toEqual({ id: 'builtin-speakers' });
    expect(isReservedKvKey(KV_AUDIO_OUTPUT)).toBe(true);

    // The next launch opens the same device.
    const next = setup([SPEAKERS, EARBUDS], kv);
    await restoreOutput(next.audio, kv);
    await next.audio.unlock();
    expect(next.ipc.openOutputDevices).toEqual(['builtin-speakers']);
    // Back to following the system.
    await next.picker.choose(null);
    expect(await kv.get(KV_AUDIO_OUTPUT)).toBeUndefined();
  });

  it('a chosen device that has gone: the default plays, the screen is told, and the choice is kept for when it returns', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_AUDIO_OUTPUT, { id: 'usb-interface' });
    const { ipc, audio, picker } = setup([SPEAKERS, EARBUDS], kv);
    await restoreOutput(audio, kv);
    await audio.unlock();
    expect(ipc.openOutputDevices).toEqual(['usb-interface', null]);
    expect(audio.outputChoice()).toEqual({ id: 'usb-interface', fellBack: true });
    const l = await picker.list();
    expect(l.gone).toBe(true);
    expect(l.selectedId).toBeNull();
    expect(l.inUse?.label).toBe('Earbuds');
    expect(await kv.get(KV_AUDIO_OUTPUT)).toEqual({ id: 'usb-interface' });
    // It returns: the next open finds it.
    const usb: OutputDevice = { id: 'usb-interface', name: 'USB interface', isDefault: false, transport: 'usb' };
    ipc.setOutputs([SPEAKERS, EARBUDS, usb]);
    await audio.close();
    await audio.unlock();
    expect(ipc.openOutputDevices.at(-1)).toBe('usb-interface');
    expect(audio.outputChoice().fellBack).toBe(false);
    expect((await picker.list()).inUse?.label).toBe('USB interface');
  });

  it('a platform that cannot list its outputs (the web) has no picker', () => {
    expect(createOutputPicker({ audio: new FakeAudioBackend(), kv: new MemoryKv() })).toBeNull();
  });
});
