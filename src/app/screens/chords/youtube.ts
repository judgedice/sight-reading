/**
 * The video site's addresses, in one place: the embed address of a clip, the watch address to open in the browser, the
 * strict reading of a link the player pastes, and the player's message protocol. Pure; nothing here loads anything.
 *
 * Only the site's own embedded player is used (PLAN R87): the app never downloads, keeps or re-hosts a video.
 */
import { MAX_START_SEC, VIDEO_ID_PATTERN } from '../../../store/chord-videos.ts';

/** The one host the app embeds from. The shell's CSP allows exactly this in `frame-src`. */
export const EMBED_HOST = 'www.youtube-nocookie.com';
export const EMBED_ORIGIN = `https://${EMBED_HOST}`;
/** The host "Open on YouTube" goes to. */
export const WATCH_HOST = 'www.youtube.com';

/** True for a video id as the site issues it. */
export const isVideoId = (s: string): boolean => VIDEO_ID_PATTERN.test(s);

export interface ClipWindow {
  startSec: number | null;
  endSec: number | null;
}

const whole = (n: number | null): number | null => (n === null || !Number.isFinite(n) || n < 0 ? null : Math.min(Math.floor(n), MAX_START_SEC));

/** The end that is kept: only one after the start counts. */
export function usableEnd(w: ClipWindow): number | null {
  const s = whole(w.startSec) ?? 0;
  const e = whole(w.endSec);
  return e !== null && e > s ? e : null;
}

/**
 * The address of the embedded player: `https://www.youtube-nocookie.com/embed/<id>?start&end&autoplay=1&rel=0&playsinline=1`.
 * `enablejsapi=1` lets the player report errors and its time by message (no script is loaded for it); `origin` is added for
 * an ordinary web origin only, as the player asks.
 */
export function embedUrl(videoId: string, w: ClipWindow, pageOrigin: string | null): string {
  if (!isVideoId(videoId)) throw new Error('not a video id');
  const q: string[] = [];
  const start = whole(w.startSec);
  const end = usableEnd(w);
  if (start !== null) q.push(`start=${start}`);
  if (end !== null) q.push(`end=${end}`);
  q.push('autoplay=1', 'rel=0', 'playsinline=1', 'enablejsapi=1');
  if (pageOrigin !== null && /^https?:\/\/[^/]+$/.test(pageOrigin)) q.push(`origin=${encodeURIComponent(pageOrigin)}`);
  return `${EMBED_ORIGIN}/embed/${videoId}?${q.join('&')}`;
}

/** The one path the shell's loopback player page answers (`PAGE_PATH` in src-tauri/src/video.rs). */
export const LOOPBACK_PLAYER_PATH = '/player.html';
/** What the shell's `video_host` command may return: the loopback address and a port, nothing else. */
const LOOPBACK_BASE = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/;

/** True for `http://127.0.0.1:<port>` with a usable port. */
export function isLoopbackBase(base: string): boolean {
  const m = LOOPBACK_BASE.exec(base);
  return m !== null && Number(m[1]) >= 1 && Number(m[1]) <= 65535;
}

/**
 * The address of the shell's player page: `<base>/player.html?v=<id>&start=<s>&end=<e>`. The page (src-tauri/src/video.rs) holds
 * only the site's player frame, so the player sees an http origin as its parent, which a `tauri://` page cannot give it.
 * The same checks run on the Rust side. Throws for an address that is not the loopback one or an id the site could not issue.
 */
export function loopbackPlayerUrl(base: string, videoId: string, w: ClipWindow): string {
  if (!isLoopbackBase(base)) throw new Error('not the loopback player address');
  if (!isVideoId(videoId)) throw new Error('not a video id');
  const q = [`v=${videoId}`];
  const start = whole(w.startSec);
  const end = usableEnd(w);
  if (start !== null) q.push(`start=${start}`);
  if (end !== null) q.push(`end=${end}`);
  return `${base}${LOOPBACK_PLAYER_PATH}?${q.join('&')}`;
}

/** The watch page at the start moment, for "Open on YouTube". */
export function watchUrl(videoId: string, startSec: number | null): string {
  if (!isVideoId(videoId)) throw new Error('not a video id');
  const s = whole(startSec);
  return `https://${WATCH_HOST}/watch?v=${videoId}${s !== null && s > 0 ? `&t=${s}s` : ''}`;
}

const LINK_HOSTS: readonly string[] = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com'];

/** "90", "90s", "1m30s", "1h2m3s" to seconds, or null. */
export function parseTimeText(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (/^\d{1,6}$/.test(t)) return Number(t);
  const m = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/.exec(t);
  if (!m || t === '') return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export interface ParsedLink {
  videoId: string;
  startSec: number | null;
}

/**
 * A pasted YouTube link, or null. Strict: an https address with no user name, password or port, whose host is exactly
 * youtube.com, youtu.be or youtube-nocookie.com (with the usual www. or m.), naming a video id the site could have issued.
 * Nothing else is accepted, so a look-alike host, a `javascript:` address or a plain http link is refused.
 */
export function parseVideoLink(input: string): ParsedLink | null {
  const text = input.trim();
  // Whitespace or control characters inside the address, or a backslash (which a browser reads as a slash), mean it is not a link to trust.
  if (text === '' || text.length > 300 || [...text].some((ch) => ch <= ' ' || /\s/.test(ch) || ch === '\u007f' || ch === '\\')) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') return null;
  if (!LINK_HOSTS.includes(url.hostname)) return null;
  const segments = url.pathname.split('/').filter((s) => s !== '');
  let id: string | null = null;
  if (url.hostname === 'youtu.be') id = segments[0] ?? null;
  else if (segments[0] === 'watch') id = url.searchParams.get('v');
  else if (segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'live' || segments[0] === 'v') id = segments[1] ?? null;
  if (id === null || !isVideoId(id)) return null;
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const raw = url.searchParams.get('t') ?? url.searchParams.get('start') ?? hash.get('t') ?? hash.get('start');
  const start = raw === null ? null : parseTimeText(raw);
  return { videoId: id, startSec: start !== null && start <= MAX_START_SEC ? start : null };
}

// ---- the player's messages -------------------------------------------------------------------------------------------

/** What a message from the embedded player tells the app. */
export type PlayerMessage =
  /** The player is there and talking. */
  | { kind: 'alive' }
  | { kind: 'time'; sec: number }
  | { kind: 'error'; code: number | null };

/** Reads a message the embedded player posted; null when it is not one (other senders and shapes are ignored). */
export function readPlayerMessage(data: unknown): PlayerMessage | null {
  let m: unknown = data;
  if (typeof data === 'string') {
    try {
      m = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (typeof m !== 'object' || m === null) return null;
  const o = m as { event?: unknown; info?: unknown };
  if (o.event === 'onError') return { kind: 'error', code: typeof o.info === 'number' ? o.info : null };
  if (o.event === 'infoDelivery' || o.event === 'initialDelivery') {
    const info = o.info as { currentTime?: unknown } | null | undefined;
    if (info && typeof info === 'object' && typeof info.currentTime === 'number' && Number.isFinite(info.currentTime) && info.currentTime >= 0) {
      return { kind: 'time', sec: info.currentTime };
    }
    return { kind: 'alive' };
  }
  if (o.event === 'onReady' || o.event === 'onStateChange' || o.event === 'onApiChange') return { kind: 'alive' };
  return null;
}

/** The message that asks the player to start reporting: posted to the frame, addressed to the embed origin only. */
export const LISTENING_MESSAGE = JSON.stringify({ event: 'listening', id: 1, channel: 'widget' });
