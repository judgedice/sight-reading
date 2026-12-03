import { describe, expect, it } from 'vitest';
import type { AudioBackend, AudioRouteInfo } from '../../core/platform.ts';
import { isReservedKvKey, KV_AUDIO_INPUT } from '../../store/keys.ts';
import { MemoryKv } from '../../store/test-data.ts';
import { FakeAudioBackend } from '../../testkit/fake-backend.ts';
import { createInputPicker, readStoredInput, restoreInput } from './input-picker.ts';

const MICS = [
  { id: 'a', label: 'USB microphone', isDefault: true },
  { id: 'b', label: 'USB microphone', isDefault: false },
  { id: 'c', label: 'Built-in microphone', isDefault: false },
];

function setup(inputs = MICS) {
  const kv = new MemoryKv();
  const audio = new FakeAudioBackend({ sampleRate: 48000, route: { routeKey: 'r' }, inputs });
  const after: (AudioRouteInfo | null)[] = [];
  const picker = createInputPicker({ audio, kv, afterChoose: (r) => after.push(r) });
  return { kv, audio, picker, after };
}

describe('listing', () => {
  it('names every microphone, tells equal names apart in what is shown and keeps the ids as they are', async () => {
    const { picker } = setup();
    const l = await picker.list();
    expect(l.named).toBe(true);
    expect(l.options).toEqual([
      { id: 'a', label: 'USB microphone' },
      { id: 'b', label: 'USB microphone (2)' },
      { id: 'c', label: 'Built-in microphone' },
    ]);
    expect(l).toMatchObject({ selectedId: null, only: null, gone: false });
  });

  it('with one microphone gives its name for plain text; with none, or with blank names, there is nothing to name', async () => {
    expect((await setup([MICS[2]!]).picker.list()).only).toBe('Built-in microphone');
    expect(await setup([]).picker.list()).toMatchObject({ named: false, options: [], only: null });
    const blank = await setup(MICS.map((m) => ({ ...m, label: '' }))).picker.list();
    expect(blank).toMatchObject({ named: false, options: [], only: null, gone: false });
  });

  it('a backend with no picker lists nothing', async () => {
    const kv = new MemoryKv();
    const audio = { onInputsChange: undefined } as unknown as AudioBackend;
    expect(await createInputPicker({ audio, kv }).list()).toMatchObject({ named: false, options: [] });
  });
});

describe('choosing', () => {
  it('opens the microphone first, then keeps its id and nothing else', async () => {
    const { picker, kv, audio, after } = setup();
    await picker.choose('c');
    expect(audio.inputChoice().id).toBe('c');
    expect(await kv.get(KV_AUDIO_INPUT)).toEqual({ id: 'c' });
    expect(after).toEqual([null]); // nothing was open: no route to report
    expect(await picker.list()).toMatchObject({ selectedId: 'c', gone: false });
    await picker.choose(null);
    expect(await kv.get(KV_AUDIO_INPUT)).toBeUndefined();
  });

  it('with the engine open reports the new route to the app', async () => {
    const { picker, audio, after } = setup();
    await audio.unlock();
    await picker.choose('c');
    expect(after).toHaveLength(1);
    expect(after[0]?.routeKey).toBe('r:c');
  });

  it('a microphone that does not open leaves the old choice, in use and in the store', async () => {
    const { picker, kv } = setup();
    await picker.choose('c');
    await expect(picker.choose('missing')).rejects.toThrow();
    expect(await kv.get(KV_AUDIO_INPUT)).toEqual({ id: 'c' });
    expect((await picker.list()).selectedId).toBe('c');
  });

  it('is refused while something is capturing, and says it cannot change', async () => {
    const { picker, audio, kv } = setup();
    await audio.startCapture(() => undefined);
    expect(picker.canChange()).toBe(false);
    await expect(picker.choose('c')).rejects.toThrow(/cannot change/);
    expect(await kv.get(KV_AUDIO_INPUT)).toBeUndefined();
    audio.stopCapture();
    expect(picker.canChange()).toBe(true);
  });

  it('a store that fails does not undo the change', async () => {
    const { picker, audio, kv } = setup();
    kv.set = async () => {
      throw new Error('disk full');
    };
    await picker.choose('c');
    expect(audio.inputChoice().id).toBe('c');
  });
});

describe('a microphone that is gone', () => {
  it('the remembered one is kept, the default shows as chosen and the screen is told it is gone', async () => {
    const { picker, kv, audio } = setup();
    await picker.choose('c');
    audio.setInputs(MICS.slice(0, 2));
    const l = await picker.list();
    expect(l).toMatchObject({ selectedId: null, gone: true });
    expect(await kv.get(KV_AUDIO_INPUT)).toEqual({ id: 'c' });
    // It comes back: chosen again, no notice.
    audio.setInputs(MICS);
    expect(await picker.list()).toMatchObject({ selectedId: 'c', gone: false });
  });

  it('does not judge while the platform cannot name devices (a browser before the microphone is allowed)', async () => {
    const { picker, kv, audio } = setup();
    await kv.set(KV_AUDIO_INPUT, { id: 'c' });
    audio.setInputs(MICS.map((m) => ({ ...m, label: '' })));
    expect(await picker.list()).toMatchObject({ named: false, gone: false });
  });

  it('tells the screens when the list changes, and stops when asked', async () => {
    const { picker, audio } = setup();
    let n = 0;
    const off = picker.subscribe(() => (n += 1));
    audio.setInputs(MICS.slice(0, 1));
    off();
    audio.setInputs(MICS);
    expect(n).toBe(1);
  });
});

describe('what is stored', () => {
  it('is read as an id, or as no choice for anything else', async () => {
    const kv = new MemoryKv();
    expect(await readStoredInput(kv)).toBeNull();
    for (const bad of [true, 'c', 4, [], { id: 4 }, { id: '' }, { name: 'c' }]) {
      await kv.set(KV_AUDIO_INPUT, bad as never);
      expect(await readStoredInput(kv)).toBeNull();
    }
    await kv.set(KV_AUDIO_INPUT, { id: 'c' });
    expect(await readStoredInput(kv)).toBe('c');
  });

  it('is device-local: reserved, so a backup does not carry it and an import keeps it', () => {
    expect(isReservedKvKey(KV_AUDIO_INPUT)).toBe(true);
  });

  it('is applied to a backend that has nothing open yet, and a store or backend that fails leaves the default', async () => {
    const { kv } = setup();
    await kv.set(KV_AUDIO_INPUT, { id: 'c' });
    const next = new FakeAudioBackend({ sampleRate: 48000, route: { routeKey: 'r' }, inputs: MICS });
    await restoreInput(next, kv);
    expect((await next.unlock()).routeKey).toBe('r:c');
    await kv.set(KV_AUDIO_INPUT, { id: 'unplugged' });
    const again = new FakeAudioBackend({ sampleRate: 48000, route: { routeKey: 'r' }, inputs: MICS });
    await restoreInput(again, kv);
    expect((await again.unlock()).routeKey).toBe('r');
    await restoreInput({}, kv);
  });
});
