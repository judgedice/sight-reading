// @vitest-environment jsdom
// Video clips of a shape (PLAN R87): nothing loads before a press and the notice, the frame is the embed's and nothing
// else, one player at a time, the player's decisions are stored, applied and exported, offline and failing frames fall
// back to the strum. The frame is jsdom's own empty one: no request to any site is made.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shapePatternKey } from '../../../guitar/index.ts';
import { KV_CHORD_VIDEO_PREFIX } from '../../../store/chord-videos.ts';
import { createChartStore, memoryPages } from '../../../store/charts.ts';
import { exportAll } from '../../../store/export-import.ts';
import { KV_CHART_VIEW, KV_CHORD_VIDEO_NOTICE } from '../../../store/keys.ts';
import { MemoryKv, memoryRepos } from '../../../store/test-data.ts';
import { act, click, mount, type Mounted } from '../../../ui/primitives/test-render.ts';
import { RouterProvider, type LocationSource } from '../../router.tsx';
import { routeTable } from '../../routes.tsx';
import { deleteAllData } from '../settings/data-io.ts';
import { ChartScreen } from './ChartScreen.tsx';
import { appendTyped, buildPlan, emptyChart, parseTyped } from './model.ts';
import { ChordsServicesContext, type ChordsServices } from './services.ts';
import { channelText, clipsFor, labelOf, type ShippedPattern, type ShippedVideo } from './videos.ts';
import { EMBED_ORIGIN } from './youtube.ts';

const GUITAR = { id: 'guitar', label: 'Guitar', written: { diatonic: 7, chromatic: 12 }, guitar: true };

let current: Mounted | null = null;
let n = 0;
const source: LocationSource = { getHash: () => '#/charts', subscribe: () => () => undefined, navigate: () => undefined };

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  current?.unmount();
  current = null;
});

const ID_1 = 'AAAAAAAAAA1';
const ID_2 = 'BBBBBBBBBB2';
const ID_3 = 'CCCCCCCCCC3';
const video = (over: Partial<ShippedVideo> & { videoId: string }): ShippedVideo => ({
  site: 'youtube',
  title: `Lesson ${over.videoId}`,
  channel: 'A teacher',
  startSec: 62,
  endSec: 74,
  shownAs: 'the shape at the neck',
  grade: 'A',
  embeddable: true,
  ...over,
});

function fakeAudio() {
  return {
    unlock: vi.fn(() => Promise.resolve({} as never)),
    setInputEnabled: vi.fn(),
    now: vi.fn(() => 10 as never),
    playNotes: vi.fn((..._a: unknown[]) => Promise.resolve()),
    prepareSound: vi.fn(() => Promise.resolve('ready' as const)),
    stopSounds: vi.fn(),
  };
}

interface Opts {
  patterns?: (rows: ReturnType<typeof buildPlan>['rows']) => ShippedPattern[];
  online?: () => boolean;
  origin?: string | null;
  loadTimeoutMs?: number;
  loopbackPlayer?: () => Promise<string>;
  kv?: MemoryKv;
  text?: string;
}

/** A chart of typed chords, and the patterns the test names for the shapes it shows. */
async function setup(o: Opts = {}) {
  const audio = fakeAudio();
  const kv = o.kv ?? new MemoryKv();
  // These tests are about the page and its rows: a guitarist's default is the shapes, so remember Page.
  await kv.set(KV_CHART_VIEW, 'page');
  const charts = createChartStore(kv, memoryPages());
  const doc = appendTyped(emptyChart({ id: 'c1', title: 'Seed', now: '2026-03-01T00:00:00.000Z' }), parseTyped(o.text ?? 'Em7b5 A7 Cm7 F7').chords, () => `k${++n}`);
  await charts.save(doc);
  const rows = buildPlan(doc).rows;
  const svc: ChordsServices = {
    charts,
    loadReader: () => Promise.reject(new Error('no reader')),
    sound: { audio, listening: () => true },
    videos: {
      kv,
      online: o.online ?? (() => true),
      pageOrigin: () => (o.origin === undefined ? 'http://localhost:5173' : o.origin),
      patterns: o.patterns ? o.patterns(rows) : [],
      ...(o.loadTimeoutMs !== undefined ? { loadTimeoutMs: o.loadTimeoutMs } : {}),
      ...(o.loopbackPlayer ? { loopbackPlayer: o.loopbackPlayer } : {}),
    },
    instrument: { get: () => GUITAR, subscribe: () => () => undefined },
    newId: () => `id${++n}`,
    now: () => '2026-03-02T00:00:00.000Z',
  };
  return { svc, kv, audio, rows, doc };
}

/** A pattern for the shape a row shows, with these clips. */
function patternOf(rows: ReturnType<typeof buildPlan>['rows'], i: number, videos: ShippedVideo[]): ShippedPattern {
  const frets = rows[i]!.step!.voicing!.frets;
  const key = shapePatternKey({ frets })!;
  const relativeFrets = key.split('-').map((t) => (t === 'x' ? null : Number(t)));
  return { patternId: `shape-${i}`, quality: 'x', relativeFrets, videos };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await act(async () => void (await Promise.resolve()));
};
async function render(svc: ChordsServices): Promise<void> {
  current = mount(
    <RouterProvider table={routeTable} source={source} dev={false}>
      <ChordsServicesContext.Provider value={svc}>
        <ChartScreen id="c1" mode="charts" />
      </ChordsServicesContext.Provider>
    </RouterProvider>,
  );
  await flush();
}
const all = <T extends Element>(sel: string): T[] => [...document.querySelectorAll<T>(sel)];
const q = <T extends Element>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const byText = (sel: string, text: string): HTMLElement => {
  const el = all<HTMLElement>(sel).find((e) => e.textContent?.trim() === text);
  if (!el) throw new Error(`no ${sel} with text ${text}`);
  return el;
};
const frames = (): HTMLIFrameElement[] => all<HTMLIFrameElement>('iframe');
const videoButtons = (): HTMLElement[] => all('[data-testid=chord-video]');
const rowVideoButton = (i: number): HTMLElement => document.querySelectorAll('[data-testid=chord-row]')[i]!.querySelector<HTMLElement>('[data-testid=chord-video]')!;
const panel = (): HTMLElement => q('[data-testid=clip-panel]');
const label = (): string => q('[data-testid=clip-label]').textContent!;
const frameUrl = (): URL => new URL(frames()[0]!.getAttribute('src')!);

/** The embedded player speaks: a message from the frame's own window, from the embed's origin. */
function playerSays(data: unknown, over: { origin?: string; source?: Window | null } = {}): void {
  const f = frames()[0]!;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: typeof data === 'string' ? data : JSON.stringify(data), origin: over.origin ?? EMBED_ORIGIN, source: over.source === undefined ? f.contentWindow : over.source }));
  });
}
const alive = { event: 'onReady' };
const tick = (sec: number) => ({ event: 'infoDelivery', info: { currentTime: sec, playerState: 1 } });

/** The first three chords each get a shape with one clip of this grade. */
const threeShapes =
  (grades: [ShippedVideo[], ShippedVideo[], ShippedVideo[]]) =>
  (rows: ReturnType<typeof buildPlan>['rows']): ShippedPattern[] =>
    [patternOf(rows, 0, grades[0]), patternOf(rows, 2, grades[2])].filter((p) => p.videos.length > 0);
const oneClip = [video({ videoId: ID_1 })];

describe('before a press', () => {
  it('loads nothing: no frame, no notice, and a video button only for a shape that has a clip', async () => {
    const { svc } = await setup({ patterns: threeShapes([oneClip, [], oneClip]) });
    await render(svc);
    expect(frames()).toHaveLength(0);
    expect(document.querySelector('[data-testid=clip-panel]')).toBeNull();
    expect(document.querySelector('[data-testid=clip-notice]')).toBeNull();
    expect(videoButtons()).toHaveLength(2);
    expect(rowVideoButton(1)).toBeNull();
    expect(rowVideoButton(0).getAttribute('aria-label')).toBe('Watch chord 1, E half-diminished 7, on video');
    // The strum button stays beside it.
    expect(document.querySelectorAll('[data-testid=chord-row]')[0]!.querySelector('[data-testid=chord-play]')).not.toBeNull();
  });

  it('shows no video button at all when no shape has a clip', async () => {
    const { svc } = await setup({ patterns: () => [] });
    await render(svc);
    expect(videoButtons()).toHaveLength(0);
  });

  it('is on the Other shapes and on the Chart view as well', async () => {
    const { svc, rows } = await setup({
      patterns: (r) => {
        const alt = r[0]!.step!.alternatives[0]!;
        const key = shapePatternKey({ frets: alt.frets })!;
        return [{ patternId: 'alt', quality: 'x', relativeFrets: key.split('-').map((t) => (t === 'x' ? null : Number(t))), videos: oneClip }];
      },
    });
    expect(rows[0]!.step!.alternatives.length).toBeGreaterThan(0);
    await render(svc);
    click(q('button[aria-label^="Other shapes for chord 1"]'));
    await flush();
    expect(document.querySelectorAll('[data-testid=chord-alt] [data-testid=chord-video]').length).toBeGreaterThan(0);
  });

  it('is on the chart grid too', async () => {
    const { svc } = await setup({ patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(q('input[type=radio][value=chart]'));
    await flush();
    expect(document.querySelectorAll('[data-testid=chart-chord]')).toHaveLength(4);
    expect(document.querySelectorAll('[data-testid=chart-chord] [data-testid=chord-video]')).toHaveLength(1);
    click(q('[data-testid=chart-chord] [data-testid=chord-video]'));
    await flush();
    expect(all('[data-testid=clip-panel]')).toHaveLength(1);
    expect(panel().dataset['placement']).toBe('float');
  });
});

describe('the first press', () => {
  it('says the clip plays from YouTube, with a button, and still loads nothing', async () => {
    const { svc, kv } = await setup({ patterns: threeShapes([oneClip, [], oneClip]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(q('[data-testid=clip-notice]').textContent).toBe('This plays from YouTube and needs the internet. YouTube will see that this device played the clip. Your page and your chords are not sent.');
    expect(frames()).toHaveLength(0);
    expect(await kv.get(KV_CHORD_VIDEO_NOTICE)).toBeUndefined();
  });

  it('the button remembers the acknowledgement on the device, loads the embed and nothing else, with the sandbox and the clip window', async () => {
    const { svc, kv } = await setup({ patterns: threeShapes([oneClip, [], oneClip]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    click(q('[data-testid=clip-accept]'));
    await flush();
    expect(await kv.get(KV_CHORD_VIDEO_NOTICE)).toBe(true);
    expect(frames()).toHaveLength(1);
    const f = frames()[0]!;
    const u = frameUrl();
    expect(u.origin).toBe('https://www.youtube-nocookie.com');
    expect(u.pathname).toBe(`/embed/${ID_1}`);
    expect(u.searchParams.get('start')).toBe('62');
    expect(u.searchParams.get('end')).toBe('74');
    expect(u.searchParams.get('autoplay')).toBe('1');
    expect(u.searchParams.get('rel')).toBe('0');
    expect(u.searchParams.get('playsinline')).toBe('1');
    expect(f.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-presentation');
    expect(f.getAttribute('allow')).toBe('autoplay; encrypted-media; picture-in-picture');
    expect(f.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(f.getAttribute('loading')).toBe('lazy');
    expect(f.title).toBe(`Video clip: Lesson ${ID_1}`);
    // The panel names the clip in plain text and links to the site at the start moment.
    expect(q('[data-testid=clip-title]').textContent).toBe(`Lesson ${ID_1}`);
    expect(panel().textContent).toContain('From A teacher');
    const open = q<HTMLAnchorElement>('[data-testid=clip-open]');
    expect(open.textContent).toBe('Open on YouTube');
    expect(open.href).toBe(`https://www.youtube.com/watch?v=${ID_1}&t=62s`);
    expect(open.target).toBe('_blank');
    expect(open.rel).toBe('noopener noreferrer');
    // The chord box stays in view in the panel.
    expect(panel().querySelector('svg.ch-box')).not.toBeNull();
  });

  it('is not asked again: the next press, and a fresh screen on the same device, go straight to the frame', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, patterns: threeShapes([oneClip, [], oneClip]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(document.querySelector('[data-testid=clip-notice]')).toBeNull();
    expect(frames()).toHaveLength(1);
  });

  it('leaves out the end when none is known, and the start', async () => {
    const { svc } = await setup({ patterns: threeShapes([[video({ videoId: ID_1, startSec: null, endSec: null, grade: 'C' })], [], []]) });
    await svc.videos.kv.set(KV_CHORD_VIDEO_NOTICE, true);
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(frameUrl().searchParams.has('start')).toBe(false);
    expect(frameUrl().searchParams.has('end')).toBe(false);
    expect(panel().textContent).toContain('No start moment is known for this clip.');
    expect(q<HTMLAnchorElement>('[data-testid=clip-open]').href).toBe(`https://www.youtube.com/watch?v=${ID_1}`);
  });
});

describe('one player at a time', () => {
  it('opening a second clip replaces the first, and closing removes the frame', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, patterns: threeShapes([[video({ videoId: ID_1 })], [], [video({ videoId: ID_2 })]]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(frames()).toHaveLength(1);
    expect(frameUrl().pathname).toBe(`/embed/${ID_1}`);
    click(rowVideoButton(2));
    await flush();
    expect(frames()).toHaveLength(1);
    expect(all('[data-testid=clip-panel]')).toHaveLength(1);
    expect(frameUrl().pathname).toBe(`/embed/${ID_2}`);
    click(byText('[data-testid=clip-close]', 'Close'));
    await flush();
    expect(frames()).toHaveLength(0);
    expect(document.querySelector('[data-testid=clip-panel]')).toBeNull();
  });

  it('the video button closes its own panel, and Escape does too', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(rowVideoButton(0).getAttribute('aria-expanded')).toBe('true');
    click(rowVideoButton(0));
    await flush();
    expect(frames()).toHaveLength(0);
    click(rowVideoButton(0));
    await flush();
    act(() => void panel().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await flush();
    expect(frames()).toHaveLength(0);
  });

  it('opening a clip stops a strum, and a strum closes the clip', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc, audio } = await setup({ kv, patterns: threeShapes([oneClip, [], oneClip]) });
    await render(svc);
    click(q('button[aria-label="Play chord 2, A 7"]'));
    await flush();
    expect(all('[data-testid=chord-play][data-playing=true]')).toHaveLength(1);
    const stops = audio.stopSounds.mock.calls.length;
    click(rowVideoButton(0));
    await flush();
    expect(audio.stopSounds.mock.calls.length).toBeGreaterThan(stops);
    expect(all('[data-testid=chord-play][data-playing=true]')).toHaveLength(0);
    expect(frames()).toHaveLength(1);
    click(q('button[aria-label="Play chord 2, A 7"]'));
    await flush();
    expect(frames()).toHaveLength(0);
    expect(all('[data-testid=chord-play][data-playing=true]')).toHaveLength(1);
  });

  it('"Play all" closes a clip too', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    click(byText('button', 'Play all'));
    await flush();
    expect(frames()).toHaveLength(0);
  });
});

describe('what the label says', () => {
  const labelOfClip = async (v: ShippedVideo): Promise<string> => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, patterns: threeShapes([[v], [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    return label();
  };
  it('A with a start moment shows this shape', async () => {
    expect(await labelOfClip(video({ videoId: ID_1, grade: 'A', startSec: 12 }))).toBe('Shows this shape');
  });
  it('B is a lesson whose moment is not confirmed', async () => {
    expect(await labelOfClip(video({ videoId: ID_1, grade: 'B', startSec: 12 }))).toBe('Lesson that covers this shape (exact moment not confirmed)');
  });
  it('C is a related lesson that was not checked', async () => {
    expect(await labelOfClip(video({ videoId: ID_1, grade: 'C', startSec: 12 }))).toBe('Related lesson (not checked)');
  });
  it('any grade without a start moment is a related lesson that was not checked', async () => {
    expect(await labelOfClip(video({ videoId: ID_1, grade: 'A', startSec: null }))).toBe('Related lesson (not checked)');
  });
});

describe('labels and order from the data (pure)', () => {
  const pattern: ShippedPattern = { patternId: 'p', quality: 'm7', relativeFrets: [], videos: [video({ videoId: ID_3, grade: 'C' }), video({ videoId: ID_2, grade: 'B' }), video({ videoId: ID_1, grade: 'A' })] };
  it('best grade first, the file order within a grade', () => {
    expect(clipsFor(pattern, undefined).map((c) => c.videoId)).toEqual([ID_1, ID_2, ID_3]);
  });
  it('labelOf never claims more than the grade and the start moment', () => {
    expect(labelOf({ grade: 'A', startSec: 3 }, false)).toBe('shows');
    expect(labelOf({ grade: 'A', startSec: null }, false)).toBe('related');
    expect(labelOf({ grade: 'B', startSec: 3 }, false)).toBe('lesson');
    expect(labelOf({ grade: 'C', startSec: 3 }, false)).toBe('related');
    expect(labelOf({ grade: 'C', startSec: null }, true)).toBe('yours');
  });
  it('skips another site and a bad id', () => {
    const odd = { ...pattern, videos: [{ ...video({ videoId: ID_1 }), site: 'vimeo' as 'youtube' }, video({ videoId: 'bad id' })] };
    expect(clipsFor(odd, undefined)).toEqual([]);
  });
  it('a channel the file does not know is not shown as one', () => {
    expect(channelText('unknown (not shown in search result; page fetch blocked)')).toBeNull();
    expect(channelText('Move Forward Guitar')).toBe('Move Forward Guitar');
  });
});

describe('the player\'s own decisions', () => {
  const twoClips = [video({ videoId: ID_1, grade: 'C', startSec: null, endSec: null }), video({ videoId: ID_2, grade: 'B', startSec: 20, endSec: null })];
  async function open(kvIn?: MemoryKv) {
    const kv = kvIn ?? new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const s = await setup({ kv, patterns: threeShapes([twoClips, [], []]) });
    await render(s.svc);
    click(rowVideoButton(0));
    await flush();
    return { ...s, kv };
  }
  const stored = async (kv: MemoryKv) => kv.get(`${KV_CHORD_VIDEO_PREFIX}shape-0`);

  it('"This is the right moment" stores a confirmed mark and the clip becomes Your pick', async () => {
    const { kv } = await open();
    // B comes before C.
    expect(frameUrl().pathname).toBe(`/embed/${ID_2}`);
    expect(label()).toBe('Lesson that covers this shape (exact moment not confirmed)');
    click(q('[data-testid=clip-right]'));
    await flush();
    expect(await stored(kv)).toMatchObject({ patternId: 'shape-0', marks: { [ID_2]: { startSec: 20, confirmed: true } } });
    expect(label()).toBe('Your pick');
  });

  it('is applied the next time the screen opens, on this device', async () => {
    const kv = new MemoryKv();
    const first = await open(kv);
    click(q('[data-testid=clip-wrong]'));
    await flush();
    expect(frameUrl().pathname).toBe(`/embed/${ID_1}`);
    click(q('[data-testid=clip-right]'));
    await flush();
    current?.unmount();
    current = null;
    await render(first.svc);
    click(rowVideoButton(0));
    await flush();
    expect(frameUrl().pathname).toBe(`/embed/${ID_1}`);
    expect(label()).toBe('Your pick');
  });

  it('"Wrong video" hides that clip for the shape and shows the next one; the last one takes the button away', async () => {
    const { kv } = await open();
    expect(frameUrl().pathname).toBe(`/embed/${ID_2}`);
    click(q('[data-testid=clip-wrong]'));
    await flush();
    expect(await stored(kv)).toMatchObject({ hidden: [ID_2] });
    expect(frames()).toHaveLength(1);
    expect(frameUrl().pathname).toBe(`/embed/${ID_1}`);
    expect(q('[data-testid=clip-title]').textContent).toBe(`Lesson ${ID_1}`);
    click(q('[data-testid=clip-wrong]'));
    await flush();
    expect(document.querySelector('[data-testid=clip-panel]')).toBeNull();
    expect(frames()).toHaveLength(0);
    expect(videoButtons()).toHaveLength(0);
    expect(q('[data-testid=clip-status]').textContent).toBe('That was the last clip for this shape.');
  });

  it('"Use my own link" refuses a link that is not the site\'s, and says why', async () => {
    await open();
    click(q('[data-testid=clip-own]'));
    await flush();
    const input = q<HTMLInputElement>('.ch-clip-link');
    const type = (v: string): void => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    const submit = (): void => click(byText('button', 'Use this link'));
    for (const bad of ['https://youtube.com.evil.example/watch?v=PhgZDrnb6D0', 'javascript:alert(1)', 'https://user@www.youtube.com/watch?v=PhgZDrnb6D0', 'http://youtu.be/PhgZDrnb6D0', 'https://youtu.be/not-an-id', 'https://evil.example/https://youtu.be/PhgZDrnb6D0']) {
      type(bad);
      submit();
      await flush();
      expect(q('[data-testid=clip-own-error]').textContent, bad).toBe("That isn't a YouTube link. Use an https address from youtube.com or youtu.be.");
      expect(frameUrl().pathname).toBe(`/embed/${ID_2}`);
    }
  });

  it('"Use my own link" stores the id and the start from t=, plays it first, and calls it Your pick', async () => {
    const { kv } = await open();
    click(q('[data-testid=clip-own]'));
    await flush();
    const input = q<HTMLInputElement>('.ch-clip-link');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'https://youtu.be/dQw4w9WgXcQ?t=1m5s');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(byText('button', 'Use this link'));
    await flush();
    expect(await stored(kv)).toMatchObject({ own: { videoId: 'dQw4w9WgXcQ', startSec: 65 } });
    expect(frames()).toHaveLength(1);
    expect(frameUrl().pathname).toBe('/embed/dQw4w9WgXcQ');
    expect(frameUrl().searchParams.get('start')).toBe('65');
    expect(label()).toBe('Your pick');
    expect(q('[data-testid=clip-title]').textContent).toBe('A link you chose');
  });

  it('"Start here" appears once the player reports its time, and stores the second; messages from elsewhere are ignored', async () => {
    const { kv } = await open();
    expect(document.querySelector('[data-testid=clip-start-here]')).toBeNull();
    // Wrong origin, and a window that is not the frame: neither counts.
    playerSays(tick(33), { origin: 'https://www.youtube.com' });
    playerSays(tick(33), { source: window });
    expect(document.querySelector('[data-testid=clip-start-here]')).toBeNull();
    expect(panel().dataset['phase']).toBe('loading');
    playerSays(tick(37.8));
    expect(panel().dataset['phase']).toBe('ready');
    click(q('[data-testid=clip-start-here]'));
    await flush();
    expect(await stored(kv)).toMatchObject({ marks: { [ID_2]: { startSec: 37, confirmed: false } } });
    expect(panel().textContent).toContain('Starts at 0:37');
    // The clip is not reloaded under the player's feet.
    expect(frameUrl().searchParams.get('start')).toBe('20');
    click(q('[data-testid=clip-again]'));
    await flush();
    expect(frameUrl().searchParams.get('start')).toBe('37');
  });

  it('without a time to read there is a seconds field with -5 and +5, and "Use this start" plays from there', async () => {
    const { kv } = await open();
    const field = q<HTMLInputElement>('.ch-clip-sec');
    expect(field.value).toBe('20');
    click(q('button[aria-label="Start 5 seconds later"]'));
    click(q('button[aria-label="Start 5 seconds later"]'));
    expect(field.value).toBe('30');
    click(q('button[aria-label="Start 5 seconds earlier"]'));
    expect(field.value).toBe('25');
    for (let i = 0; i < 8; i++) click(q('button[aria-label="Start 5 seconds earlier"]'));
    expect(field.value).toBe('0');
    click(q('button[aria-label="Start 5 seconds later"]'));
    click(byText('button', 'Use this start'));
    await flush();
    expect(await stored(kv)).toMatchObject({ marks: { [ID_2]: { startSec: 5 } } });
    expect(frameUrl().searchParams.get('start')).toBe('5');
  });

  it('are in a backup, and "Delete all data" takes them and the notice away', async () => {
    const { kv } = await open();
    click(q('[data-testid=clip-right]'));
    await flush();
    const file = await exportAll(memoryRepos(kv), kv);
    expect(Object.keys(file.kv).sort()).toEqual(['chords:c1', `${KV_CHORD_VIDEO_PREFIX}shape-0`]);
    expect(file.kv[`${KV_CHORD_VIDEO_PREFIX}shape-0`]).toMatchObject({ marks: { [ID_2]: { confirmed: true } } });
    await deleteAllData(memoryRepos(kv), kv);
    expect(await kv.keys()).toEqual([]);
  });
});

describe('when the video cannot play', () => {
  it('offline: no frame is tried, the strum plays instead, with one quiet line, and no notice is needed', async () => {
    const { svc, audio } = await setup({ online: () => false, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(frames()).toHaveLength(0);
    expect(document.querySelector('[data-testid=clip-notice]')).toBeNull();
    expect(q('[data-testid=clip-failed]').textContent).toBe("You're offline, so the video could not load. The strum plays instead.");
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
    expect(panel().querySelector('svg.ch-box')?.getAttribute('data-lit')).not.toBeNull();
  });

  it('a frame that stays silent for a few seconds is taken away and the strum plays', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc, audio } = await setup({ kv, loadTimeoutMs: 3000, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    vi.useFakeTimers();
    click(rowVideoButton(0));
    expect(frames()).toHaveLength(1);
    act(() => void vi.advanceTimersByTime(2900));
    expect(frames()).toHaveLength(1);
    expect(audio.playNotes).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(200));
    expect(frames()).toHaveLength(0);
    expect(q('[data-testid=clip-failed]').textContent).toBe('The video could not load. The strum plays instead.');
    vi.useRealTimers();
    await flush();
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
  });

  it('a frame that speaks in time is left alone', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc, audio } = await setup({ kv, loadTimeoutMs: 3000, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    vi.useFakeTimers();
    click(rowVideoButton(0));
    playerSays(alive);
    act(() => void vi.advanceTimersByTime(10_000));
    expect(frames()).toHaveLength(1);
    expect(panel().dataset['phase']).toBe('ready');
    expect(document.querySelector('[data-testid=clip-failed]')).toBeNull();
    vi.useRealTimers();
    expect(audio.playNotes).not.toHaveBeenCalled();
  });

  it('a player error is the same: the frame goes, the strum plays', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc, audio } = await setup({ kv, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    playerSays({ event: 'onError', info: 153 });
    await flush();
    expect(frames()).toHaveLength(0);
    expect(q('[data-testid=clip-failed]').textContent).toBe('The video could not load. The strum plays instead.');
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
    // Open on YouTube is still there, and Play again tries again.
    expect(q('[data-testid=clip-open]')).not.toBeNull();
    click(q('[data-testid=clip-again]'));
    await flush();
    expect(frames()).toHaveLength(1);
  });

  it('in the shell (no http origin) a failure says the clip could not play inside the app and puts Open on YouTube first', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, origin: null, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    // The frame carries no origin parameter there.
    expect(frameUrl().searchParams.has('origin')).toBe(false);
    expect(q<HTMLElement>('[data-testid=clip-open]').dataset['prominent']).toBeUndefined();
    playerSays({ event: 'onError', info: 153 });
    await flush();
    expect(q('[data-testid=clip-failed]').textContent).toBe('This clip could not play inside the app. The strum plays instead. Open it on YouTube to watch it.');
    expect(q<HTMLElement>('[data-testid=clip-open]').dataset['prominent']).toBe('true');
  });

  it('a video the maker does not allow in an embed is not framed', async () => {
    const { svc } = await setup({ patterns: threeShapes([[video({ videoId: ID_1, embeddable: false })], [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(frames()).toHaveLength(0);
    expect(q('[data-testid=clip-failed]').textContent).toBe("The maker doesn't let this video play outside YouTube. The strum plays instead.");
  });

  it('on the web the frame is told the page origin', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, origin: 'https://app.example', patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(frameUrl().searchParams.get('origin')).toBe('https://app.example');
    expect(frameUrl().searchParams.get('enablejsapi')).toBe('1');
  });
});

describe('print', () => {
  it('hides the video buttons and the panel, as it does the strum buttons', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/screens/chords/chords.css'), 'utf8');
    const block = css.slice(css.lastIndexOf('@media print'));
    expect(block).toMatch(/\.ch-play,[\s\S]*\.ch-video,[\s\S]*\.ch-clip,[\s\S]*display: none/);
  });
});

describe('in the shell: the player goes through the engine\'s loopback page (a tauri:// page sends the site no Referer)', () => {
  const BASE = 'http://127.0.0.1:49152';
  const shell = async (host: () => Promise<string> = () => Promise.resolve(BASE), more: Partial<Opts> = {}) => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    return setup({ kv, origin: null, loopbackPlayer: host, patterns: threeShapes([oneClip, [], []]), ...more });
  };

  it('asks the engine for the address only after the notice, then frames the loopback page with the id and the moments', async () => {
    const host = vi.fn(() => Promise.resolve(BASE));
    const { svc } = await setup({ origin: null, loopbackPlayer: host, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    expect(host).not.toHaveBeenCalled();
    click(rowVideoButton(0));
    await flush();
    expect(q('[data-testid=clip-notice]')).not.toBeNull();
    expect(host).not.toHaveBeenCalled();
    expect(frames()).toHaveLength(0);
    click(q('[data-testid=clip-accept]'));
    await flush();
    expect(host).toHaveBeenCalledTimes(1);
    expect(frames()).toHaveLength(1);
    expect(frames()[0]!.getAttribute('src')).toBe(`${BASE}/player.html?v=${ID_1}&start=62&end=74`);
    expect(frames()[0]!.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-presentation');
    expect(frames()[0]!.getAttribute('allow')).toContain('autoplay');
  });

  it('shows the loading line and no frame while the address is awaited', async () => {
    let give: (v: string) => void = () => undefined;
    const { svc } = await shell(() => new Promise<string>((r) => (give = r)));
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(panel().dataset['phase']).toBe('loading');
    expect(frames()).toHaveLength(0);
    expect(q('[role=status].ch-clip-wait').textContent).toBe('Loading the clip');
    give(BASE);
    await flush();
    expect(frames()).toHaveLength(1);
  });

  it('takes the player\'s messages from the loopback page only, not from the site or another address', async () => {
    const { svc } = await shell();
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    expect(panel().dataset['phase']).toBe('loading');
    playerSays(alive); // from the site's own origin: not what the frame is
    playerSays(alive, { origin: 'http://127.0.0.1:49153' });
    playerSays(alive, { origin: BASE, source: window });
    expect(panel().dataset['phase']).toBe('loading');
    playerSays(JSON.stringify({ event: 'onReady', info: null }), { origin: BASE });
    expect(panel().dataset['phase']).toBe('ready');
    playerSays(JSON.stringify({ event: 'infoDelivery', info: { currentTime: 70.5 } }), { origin: BASE });
    expect(q('[data-testid=clip-start-here]')).not.toBeNull();
  });

  it('an error the page passes on (the real one is 153) takes the frame away and the strum plays, with the shell\'s line', async () => {
    const { svc, audio } = await shell();
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    playerSays(JSON.stringify({ event: 'onError', info: 153 }), { origin: BASE });
    await flush();
    expect(frames()).toHaveLength(0);
    expect(q('[data-testid=clip-failed]').textContent).toBe('This clip could not play inside the app. The strum plays instead. Open it on YouTube to watch it.');
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
  });

  it('an engine that cannot start the page, or answers with another address, falls back at once', async () => {
    for (const host of [() => Promise.reject(new Error('address in use')), () => Promise.resolve('http://evil.example:80'), () => Promise.resolve('')]) {
      const { svc, audio } = await shell(host);
      await render(svc);
      click(rowVideoButton(0));
      await flush();
      expect(frames()).toHaveLength(0);
      expect(panel().dataset['phase']).toBe('failed');
      expect(audio.playNotes).toHaveBeenCalledTimes(1);
      current?.unmount();
      current = null;
    }
  });

  it('is patient with a slow first load: it says it is still loading, then falls back only after the long wait', async () => {
    const { svc, audio } = await shell(undefined, { loadTimeoutMs: 15_000 });
    await render(svc);
    vi.useFakeTimers();
    click(rowVideoButton(0));
    await act(async () => void (await Promise.resolve()));
    act(() => void vi.advanceTimersByTime(4000));
    expect(q('[role=status].ch-clip-wait').textContent).toBe('Loading the clip');
    act(() => void vi.advanceTimersByTime(1500));
    expect(q('[role=status].ch-clip-wait').textContent).toBe('Still loading. A slow connection can take a while.');
    act(() => void vi.advanceTimersByTime(8000));
    expect(panel().dataset['phase']).toBe('loading');
    expect(audio.playNotes).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(2000));
    expect(panel().dataset['phase']).toBe('failed');
  });

  it('the default wait is long enough for a slow first load (the real player took about 2 s through a proxy)', async () => {
    const { svc } = await shell();
    expect(svc.videos.loadTimeoutMs).toBeUndefined();
    await render(svc);
    vi.useFakeTimers();
    click(rowVideoButton(0));
    await act(async () => void (await Promise.resolve()));
    act(() => void vi.advanceTimersByTime(14_000));
    expect(panel().dataset['phase']).toBe('loading');
    act(() => void vi.advanceTimersByTime(1500));
    expect(panel().dataset['phase']).toBe('failed');
  });
});

describe('on the web the player\'s own address is framed, and the same page can be told a moment is known', () => {
  it('has no loopback request, and posts the listening message only once its frame has loaded', async () => {
    const kv = new MemoryKv();
    await kv.set(KV_CHORD_VIDEO_NOTICE, true);
    const { svc } = await setup({ kv, patterns: threeShapes([oneClip, [], []]) });
    await render(svc);
    click(rowVideoButton(0));
    await flush();
    const f = frames()[0]!;
    expect(f.getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\//);
    const spy = vi.spyOn(f.contentWindow!, 'postMessage');
    vi.useFakeTimers();
    act(() => void vi.advanceTimersByTime(1100));
    expect(spy).not.toHaveBeenCalled();
    act(() => void f.dispatchEvent(new Event('load')));
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('"listening"'), EMBED_ORIGIN);
  });
});
