/** Where the Metronome's window sits once the player has moved it: pure arithmetic, and the device-local copy of it. */
import type { KeyValue } from '../../core/platform.ts';
import { KV_METRONOME_WINDOW } from '../../store/keys.ts';

/** The window's top left corner, in CSS pixels from the top left of the viewport. */
export interface WindowPosition {
  x: number;
  y: number;
}

/** Room kept between a dragged window and the edge of the viewport. */
export const WINDOW_EDGE = 8;

/** The position moved so the whole window is inside the viewport (a window larger than the viewport sits at the edge). */
export function clampPosition(p: WindowPosition, size: { width: number; height: number }, viewport: { width: number; height: number }, edge = WINDOW_EDGE): WindowPosition {
  const clamp = (v: number, span: number, room: number): number => Math.max(edge, Math.min(v, room - span - edge));
  return { x: Math.round(clamp(p.x, size.width, viewport.width)), y: Math.round(clamp(p.y, size.height, viewport.height)) };
}

const isPosition = (v: unknown): v is WindowPosition => {
  const o = v as Partial<WindowPosition> | null;
  return !!o && typeof o.x === 'number' && typeof o.y === 'number' && Number.isFinite(o.x) && Number.isFinite(o.y);
};

/** The saved position, or null (never saved, unreadable, or storage failing). */
export async function loadPosition(kv: Pick<KeyValue, 'get'>): Promise<WindowPosition | null> {
  try {
    const v = await kv.get(KV_METRONOME_WINDOW);
    return isPosition(v) ? { x: v.x, y: v.y } : null;
  } catch {
    return null;
  }
}

/** Remembers the position on this device. A failure to save is not worth telling the player about. */
export async function savePosition(kv: Pick<KeyValue, 'set'>, p: WindowPosition): Promise<void> {
  try {
    await kv.set(KV_METRONOME_WINDOW, { x: p.x, y: p.y });
  } catch {
    /* the window simply opens in its usual place next time */
  }
}
