// The "Chord backing" switch of Play the changes: its default by output, and the player's remembered choice.
import { describe, expect, it } from 'vitest';
import type { OutputMode } from '../../core/types.ts';
import { KV_CHART_BACKING } from '../../store/keys.ts';
import { MemoryKv } from '../../store/test-data.ts';
import { createChangesBacking } from './changes-backing.ts';
import { createValue } from './values.ts';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

describe('chord backing: default and memory', () => {
  it('is on with headphones and off on speakers until the player sets it, and follows a change of output', async () => {
    const mode = createValue<OutputMode>('wired');
    const b = createChangesBacking({ kv: new MemoryKv(), outputMode: mode });
    await settle();
    expect(b.get()).toEqual({ on: true, speakers: false });
    let calls = 0;
    b.subscribe(() => calls++);
    mode.set('speakers');
    expect(b.get()).toEqual({ on: false, speakers: true });
    expect(calls).toBe(1);
    mode.set('bluetooth');
    expect(b.get()).toEqual({ on: true, speakers: false });
    // The same object until something changes (a React store reads it on every render).
    expect(b.get()).toBe(b.get());
  });

  it('on speakers it is off whatever was chosen, and the choice made with headphones comes back with them', async () => {
    const kv = new MemoryKv();
    const mode = createValue<OutputMode>('wired');
    const b = createChangesBacking({ kv, outputMode: mode });
    await settle();
    b.set(true);
    await settle();
    expect(await kv.get(KV_CHART_BACKING)).toEqual({ on: true });
    mode.set('speakers');
    expect(b.get()).toEqual({ on: false, speakers: true });
    // Turning it on on speakers (a stale caller) changes nothing the player hears.
    b.set(true);
    expect(b.get()).toEqual({ on: false, speakers: true });
    mode.set('wired');
    expect(b.get()).toEqual({ on: true, speakers: false });
    // The next launch reads the choice back, on speakers too (still off there).
    const again = createChangesBacking({ kv, outputMode: createValue<OutputMode>('speakers') });
    await settle();
    expect(again.get()).toEqual({ on: false, speakers: true });
    const wired = createChangesBacking({ kv, outputMode: createValue<OutputMode>('wired') });
    await settle();
    expect(wired.get().on).toBe(true);
    again.set(false);
    await settle();
    const third = createChangesBacking({ kv, outputMode: createValue<OutputMode>('wired') });
    await settle();
    expect(third.get()).toEqual({ on: false, speakers: false });
  });
});
