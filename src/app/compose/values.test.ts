import { describe, expect, it } from 'vitest';
import { createValue, derived, jsonEqual } from './values.ts';

describe('derived', () => {
  it('reads a source that changed between the last read and the first subscription (R90: the timing icon)', () => {
    const source = createValue(0);
    const twice = derived([source], () => source.get() * 2, jsonEqual);
    // A screen renders and reads while nothing listens.
    expect(twice.get()).toBe(0);
    // The data loads before the screen subscribes.
    source.replace(21);
    let seen = -1;
    const off = twice.subscribe(() => undefined);
    // `useSyncExternalStore` reads again right after subscribing.
    seen = twice.get();
    expect(seen).toBe(42);
    off();
  });

  it('notifies listeners of later changes once, and recomputes when no one listens', () => {
    const source = createValue(1);
    const label = derived([source], () => `n${source.get()}`, jsonEqual);
    const calls: string[] = [];
    const off = label.subscribe(() => calls.push(label.get()));
    source.replace(2);
    source.replace(2);
    expect(calls).toEqual(['n2']);
    off();
    source.replace(3);
    expect(label.get()).toBe('n3');
  });
});
