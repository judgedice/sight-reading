/**
 * Whether the device's screen was really turned (portrait to landscape or back), as opposed to a window that merely
 * changed shape. A resize alone cannot tell: a touchscreen laptop's window dragged from wide to tall looks the same.
 *
 * Two signals, because platforms order them differently around the resize a rotation causes:
 * - the screen's orientation value (`screen.orientation.type`, or the older `window.orientation`) differs from the
 *   one seen last (iOS reports the resize first, with the value already new);
 * - an orientation event (`screen.orientation` `change`, or `orientationchange`) fired a moment ago (Android fires it
 *   before the resize).
 * A platform with neither never reports a turn.
 */

/** How long after an orientation event a resize still counts as that turn, ms. */
export const TURN_WINDOW_MS = 1500;

export interface TurnEnv {
  /** The screen's orientation now, as any stable string; null where the platform does not say. */
  orientation(): string | null;
  nowMs(): number;
  /** Calls `cb` on every orientation event. */
  onTurn(cb: () => void): void;
  later(fn: () => void, ms: number): void;
}

/** Returns the question "was the screen turned since I last asked (or just now)?". Asking moves the baseline. */
export function createTurnWatcher(env: TurnEnv, windowMs = TURN_WINDOW_MS): () => boolean {
  let baseline = env.orientation();
  let lastTurn = -Infinity;
  env.onTurn(() => {
    lastTurn = env.nowMs();
    // A turn nobody asked about (outside a count-in) becomes the baseline once its own resize has passed.
    env.later(() => {
      baseline = env.orientation();
    }, windowMs);
  });
  return () => {
    const now = env.orientation();
    const turned = (now !== null && baseline !== null && now !== baseline) || env.nowMs() - lastTurn <= windowMs;
    baseline = now;
    return turned;
  };
}

interface OrientationLike {
  type?: unknown;
  angle?: unknown;
  addEventListener?(type: 'change', cb: () => void): void;
}

/** The browser (or webview) the page runs in; every member is safe where a global is missing. */
export function browserTurnEnv(): TurnEnv {
  const g = globalThis as { screen?: { orientation?: OrientationLike }; orientation?: unknown; addEventListener?(type: string, cb: () => void): void; performance?: { now(): number } };
  const so = (): OrientationLike | undefined => g.screen?.orientation;
  return {
    orientation() {
      const o = so();
      if (o && typeof o.type === 'string') return o.type;
      // Safari before 16.4 has only the angle on `window`.
      return typeof g.orientation === 'number' ? String(g.orientation) : null;
    },
    nowMs: () => g.performance?.now() ?? 0,
    onTurn(cb) {
      so()?.addEventListener?.('change', cb);
      g.addEventListener?.('orientationchange', cb);
    },
    later: (fn, ms) => void setTimeout(fn, ms),
  };
}

/** The page's own watcher, started when the performance screen's code loads (before any count-in). */
export const screenTurned: () => boolean = createTurnWatcher(browserTurnEnv());
