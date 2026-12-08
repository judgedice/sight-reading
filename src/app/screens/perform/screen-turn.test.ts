// A real turn of the screen, told apart from a window that only changed shape (the count-in restarts for the first only).
import { describe, expect, it } from 'vitest';
import { browserTurnEnv, createTurnWatcher, TURN_WINDOW_MS, type TurnEnv } from './screen-turn.ts';

function env(initial: string | null) {
  const s = { orientation: initial, now: 0, turn: (() => undefined) as () => void, timers: [] as { at: number; fn: () => void }[] };
  const e: TurnEnv = {
    orientation: () => s.orientation,
    nowMs: () => s.now,
    onTurn: (cb) => void (s.turn = cb),
    later: (fn, ms) => void s.timers.push({ at: s.now + ms, fn }),
  };
  const advance = (ms: number): void => {
    s.now += ms;
    for (const t of s.timers.filter((x) => x.at <= s.now)) t.fn();
    s.timers = s.timers.filter((x) => x.at > s.now);
  };
  return { s, e, advance };
}

describe('screen turn', () => {
  it('a window that changes shape with the screen where it was is not a turn (a touchscreen laptop, split view)', () => {
    const { e, advance } = env('landscape-primary');
    const turned = createTurnWatcher(e);
    expect(turned()).toBe(false);
    advance(5000);
    expect(turned()).toBe(false);
  });

  it('sees a turn when the resize comes first with the new orientation already set (iOS)', () => {
    const { s, e } = env('portrait-primary');
    const turned = createTurnWatcher(e);
    s.orientation = 'landscape-primary';
    expect(turned()).toBe(true);
    // The same orientation asked again is not another turn.
    s.now += TURN_WINDOW_MS + 1;
    expect(turned()).toBe(false);
  });

  it('sees a turn when the orientation event comes before the resize (Android)', () => {
    const { s, e, advance } = env('portrait-primary');
    const turned = createTurnWatcher(e);
    s.orientation = 'landscape-primary';
    s.turn();
    advance(200);
    expect(turned()).toBe(true);
  });

  it('a turn made earlier, outside a count-in, does not make a later resize a turn', () => {
    const { s, e, advance } = env('portrait-primary');
    const turned = createTurnWatcher(e);
    s.orientation = 'landscape-primary';
    s.turn();
    advance(TURN_WINDOW_MS + 500);
    expect(turned()).toBe(false);
  });

  it('a platform that says nothing about its screen never reports a turn', () => {
    const { e, advance } = env(null);
    const turned = createTurnWatcher(e);
    advance(100);
    expect(turned()).toBe(false);
  });

  it('reads the browser without one: no screen, no events, no turn', () => {
    const b = browserTurnEnv();
    expect(b.orientation()).toBeNull();
    expect(createTurnWatcher(b)()).toBe(false);
  });
});
