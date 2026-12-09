// @vitest-environment jsdom
// Guitar chords screens with an in-memory store and a fake page reader. Typed content only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChartStore, memoryPages } from '../../../store/charts.ts';
import { STANDARD_TUNING } from '../../../guitar/index.ts';
import { KV_CHART_TEMPO_PREFIX, KV_CHART_VIEW } from '../../../store/keys.ts';
import { MemoryKv } from '../../../store/test-data.ts';
import { setNativePagePrinter } from '../../../ui/print-page.ts';
import { act, click, mount, type Mounted } from '../../../ui/primitives/test-render.ts';
import { RouterProvider, type LocationSource } from '../../router.tsx';
import { routeTable } from '../../routes.tsx';
import { ChartScreen } from './ChartScreen.tsx';
import { ListScreen } from './ListScreen.tsx';
import { ReaderError, ReadStopped, type PickedPage, type ReaderPort } from './reader.ts';
import { ChordsServicesContext, type ChartInstrument, type ChordsServices } from './services.ts';

let current: Mounted | null = null;
let n = 0;
const nav = vi.fn();
const source: LocationSource = { getHash: () => '#/charts', subscribe: () => () => undefined, navigate: (p) => nav(p) };

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  setNativePagePrinter(null);
  vi.restoreAllMocks();
  current?.unmount();
  current = null;
  nav.mockReset();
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

const GUITAR: ChartInstrument = { id: 'guitar', label: 'Guitar', written: { diatonic: 7, chromatic: 12 }, guitar: true };
const ALTO: ChartInstrument = { id: 'sax-alto', label: 'Alto saxophone', written: { diatonic: 5, chromatic: 9 }, guitar: false };
const fixed = (i: ChartInstrument) => ({ get: () => i, subscribe: () => () => undefined });

/**
 * `view` is the remembered choice: most tests here are about the page and its list, so a guitarist's setup remembers
 * Page unless a test passes `null` to see the default (Guitar shapes).
 */
function setup(reader?: ReaderPort, instrument: ChartInstrument = GUITAR, view: 'page' | null = instrument.guitar ? 'page' : null) {
  const audio = fakeAudio();
  const kv = new MemoryKv();
  if (view) void kv.set(KV_CHART_VIEW, view);
  const charts = createChartStore(kv, memoryPages());
  const svc: ChordsServices = {
    charts,
    instrument: fixed(instrument),
    loadReader: () => (reader ? Promise.resolve(reader) : Promise.reject(new Error('no reader'))),
    sound: { audio, listening: () => true },
    videos: { kv, online: () => true, pageOrigin: () => 'http://localhost:5173', patterns: [] },
    newId: () => `id${++n}`,
    now: () => '2026-03-02T00:00:00.000Z',
  };
  return { svc, charts, kv, audio };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await act(async () => void (await Promise.resolve()));
};

async function render(svc: ChordsServices, node: React.ReactNode): Promise<void> {
  current = mount(
    <RouterProvider table={routeTable} source={source} dev={false}>
      <ChordsServicesContext.Provider value={svc}>{node}</ChordsServicesContext.Provider>
    </RouterProvider>,
  );
  await flush();
}

const q = <T extends Element>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const byText = (sel: string, text: string): HTMLElement => {
  const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text);
  if (!el) throw new Error(`no ${sel} with text ${text}`);
  return el;
};
function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function seedChart(charts: ReturnType<typeof setup>['charts'], text = 'Em7b5 A7 Cm7 F7') {
  const { emptyChart, appendTyped, parseTyped } = await import('./model.ts');
  const doc = appendTyped(emptyChart({ id: 'c1', title: 'Seed', now: '2026-03-01T00:00:00.000Z' }), parseTyped(text).chords, () => `k${++n}`);
  await charts.save(doc);
  return doc;
}

describe('list', () => {
  it('says the page stays on this device, offers typing, and shows no charts yet', async () => {
    const { svc } = setup();
    await render(svc, <ListScreen />);
    expect(q('[data-testid=chords-privacy]').textContent).toBe('The page stays on this device. Nothing is uploaded.');
    byText('button', 'Type the chords instead');
    expect(document.body.textContent).toContain('No charts yet.');
  });

  it('"Type the chords instead" saves an empty chart and opens it', async () => {
    const { svc, charts } = setup();
    await render(svc, <ListScreen />);
    click(byText('button', 'Type the chords instead'));
    await flush();
    expect((await charts.list()).map((c) => c.reading)).toEqual(['typed']);
    expect(nav).toHaveBeenCalledWith(expect.stringMatching(/^\/charts\/id\d+$/));
  });

  it('lists saved charts and deletes one after asking', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ListScreen />);
    expect(document.querySelectorAll('[data-testid=chords-saved] li')).toHaveLength(1);
    expect(document.body.textContent).toContain('4 chords');
    click(q('button[aria-label="Delete Seed"]'));
    await flush();
    click(byText('[role=dialog] button', 'Delete chart'));
    await flush();
    expect(await charts.list()).toHaveLength(0);
    expect(document.body.textContent).toContain('No charts yet.');
  });

  it('an unsupported file is refused in words and nothing is saved', async () => {
    const reader: ReaderPort = { open: () => Promise.reject(new ReaderError('unsupported', 'no')), read: vi.fn(), dispose: vi.fn() };
    const { svc, charts } = setup(reader);
    await render(svc, <ListScreen />);
    const input = q<HTMLInputElement>('[data-testid=chords-file]');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.txt')], configurable: true });
    act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await flush();
    expect(q('[role=alert]').textContent).toBe("That file isn't a PDF, JPEG or PNG.");
    expect(await charts.list()).toHaveLength(0);
  });
});

describe('add a page', () => {
  const page: PickedPage = { index: 0, width: 1000, height: 1400, image: new Blob(['jpeg'], { type: 'image/jpeg' }), handle: {} };
  const pick = async (): Promise<void> => {
    const input = q<HTMLInputElement>('[data-testid=chords-file]');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'Test page.jpg', { type: 'image/jpeg' })], configurable: true });
    act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await flush();
  };

  it('reads the page, saves the chart with its picture and opens it', async () => {
    const reader: ReaderPort = {
      open: () => Promise.resolve([page]),
      read: (_p, o) => {
        o?.onProgress?.('recognise', 0.5);
        return Promise.resolve({ systems: [], chords: [{ id: 'r1', systemIndex: 0, barIndex: null, box: { x: 10, y: 10, w: 40, h: 20 }, raw: 'Cm7', suggestions: [], chosen: 'Cm7', confidence: 0.9 }] });
      },
      dispose: vi.fn(),
    };
    const { svc, charts } = setup(reader);
    await render(svc, <ListScreen />);
    await pick();
    const [saved] = await charts.list();
    expect(saved?.title).toBe('Test page');
    expect(saved?.reading).toBe('done');
    expect(saved?.chords.map((c) => c.symbol)).toEqual(['Cm7']);
    expect(await charts.image(saved!.id)).toBe(page.image);
    expect(nav).toHaveBeenCalledWith(`/charts/${saved!.id}`);
  });

  it('shows progress with a Cancel, and a cancelled reading still saves the page for typing', async () => {
    const reader: ReaderPort = {
      open: () => Promise.resolve([page]),
      read: (_p, o) =>
        new Promise((_ok, fail) => {
          o?.onProgress?.('layout', 0.25);
          o?.signal?.addEventListener('abort', () => fail(new ReadStopped()));
        }),
      dispose: vi.fn(),
    };
    const { svc, charts } = setup(reader);
    await render(svc, <ListScreen />);
    await pick();
    expect(q('progress').getAttribute('value')).toBe('25');
    expect(document.body.textContent).toContain('first guess');
    click(byText('button', 'Cancel'));
    await flush();
    const [saved] = await charts.list();
    expect(saved?.reading).toBe('cancelled');
    expect(saved?.page?.hasImage).toBe(true);
    expect(saved?.chords).toEqual([]);
  });

  it('a failed reading still saves the page', async () => {
    const reader: ReaderPort = { open: () => Promise.resolve([page]), read: () => Promise.reject(new Error('boom')), dispose: vi.fn() };
    const { svc, charts } = setup(reader);
    await render(svc, <ListScreen />);
    await pick();
    expect((await charts.list())[0]?.reading).toBe('failed');
  });
});

describe('chart', () => {
  it('shows a diagram with a text alternative for every chord, and the fret pattern as text', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    const rows = document.querySelectorAll('[data-testid=chord-row]');
    expect(rows).toHaveLength(4);
    const labels = [...document.querySelectorAll('svg.ch-box')].map((s) => s.getAttribute('aria-label'));
    expect(labels).toHaveLength(4);
    expect(labels[0]).toMatch(/^x \d+ .*E half-diminished 7/);
    expect(labels[3]).toMatch(/F 7/);
    expect(document.querySelector('svg.ch-box')!.getAttribute('role')).toBe('img');
    expect(q('[data-testid=chord-frets]').textContent).toMatch(/^x [\dx ]+$/);
    expect([...document.querySelectorAll('[data-testid=chord-symbol]')].map((e) => e.textContent)).toEqual(['Eø', 'A7', 'C-7', 'F7']);
  });

  it('says in words which note is on the bottom and on top, and plays a chord that comes back with the shape it had', async () => {
    const { svc, charts } = setup();
    await seedChart(charts, 'Cm7 F7 | Bbmaj7 | Bbm7 Eb7 | Fmaj7 | Cm7 F7');
    await render(svc, <ChartScreen id="c1" />);
    const rows = [...document.querySelectorAll('[data-testid=chord-row]')];
    const text = (i: number, id: string): string => rows[i]!.querySelector(`[data-testid=${id}]`)!.textContent!;
    expect(rows).toHaveLength(8);
    for (let i = 0; i < rows.length; i++) expect(text(i, 'chord-ends')).toMatch(/^[A-G][♭♯]? on the bottom, [A-G][♭♯]? on top$/);
    expect(text(7, 'chord-symbol')).toBe('F7');
    expect(text(7, 'chord-frets')).toBe(text(1, 'chord-frets'));
    expect(text(7, 'chord-ends')).toBe(text(1, 'chord-ends'));
    expect(text(6, 'chord-frets')).toBe(text(0, 'chord-frets'));
  });

  it('changes profile and symbol style, and saves both', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(q('input[type=radio][value=simple]'));
    click(q('input[type=radio][value=plain]'));
    await flush();
    const doc = await charts.get('c1');
    expect(doc?.profile).toBe('simple');
    expect(doc?.style).toBe('plain');
    expect(q('[data-testid=chord-symbol]').textContent).toBe('Em7b5');
  });

  it('pins a shape from Other shapes, re-plans, and Unpin restores the first choice', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    const frets = (i: number): string => document.querySelectorAll('[data-testid=chord-row]')[i]!.querySelector('[data-testid=chord-frets]')!.textContent!;
    const first = [0, 1, 2, 3].map(frets);
    click(q('button[aria-label^="Other shapes for chord 3"]'));
    const alts = document.querySelectorAll('[data-testid=chord-alt]');
    expect(alts.length).toBeGreaterThan(0);
    expect(alts[0]!.querySelector('svg')!.getAttribute('aria-label')).toMatch(/C minor 7/);
    click(alts[0]!.querySelector('button:not([data-testid=chord-play])')!);
    await flush();
    expect(frets(2)).not.toBe(first[2]);
    expect(document.body.textContent).toContain('Your choice');
    expect(Object.keys((await charts.get('c1'))!.pins)).toHaveLength(1);
    expect(q('[role=status][aria-live=polite]').textContent).toMatch(/Chord 3 now uses shape/);
    click(q('button[aria-label^="Unpin chord 3"]'));
    await flush();
    expect([0, 1, 2, 3].map(frets)).toEqual(first);
    expect((await charts.get('c1'))!.pins).toEqual({});
  });

  it('reorders with Earlier and Later, and says where the chord went', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(q('button[aria-label^="Move chord 2 later"]'));
    await flush();
    expect([...document.querySelectorAll('[data-testid=chord-symbol]')].map((e) => e.textContent)).toEqual(['Eø', 'C-7', 'A7', 'F7']);
    expect((await charts.get('c1'))!.chords.map((c) => c.symbol)).toEqual(['Em7b5', 'Cm7', 'A7', 'F7']);
    expect(q('[role=status][aria-live=polite]').textContent).toBe('Chord moved to place 3.');
    expect(q('button[aria-label^="Move chord 1 earlier"]').getAttribute('aria-disabled')).toBe('true');
  });

  it('edits a chord in the editor: parsed as you type, errors in words, a correction offered, Enter applies', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(q('button[aria-label^="Edit chord 2"]'));
    const dialog = q('[role=dialog]');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    const field = dialog.querySelector<HTMLInputElement>('input[type=text]')!;
    expect(document.activeElement).toBe(field);
    typeInto(field, 'Zm7');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(dialog.textContent).toContain('A chord symbol starts with a note name from A to G.');
    typeInto(field, 'Cmai7');
    expect(dialog.textContent).toContain('Did you mean');
    typeInto(field, 'Bb-7');
    expect(dialog.textContent).toContain('Reads as B♭-7, B flat minor 7.');
    act(() => void field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await flush();
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect((await charts.get('c1'))!.chords[1]!.symbol).toBe('Bbm7');
  });

  it('shows the reader suggestions as buttons and confirms an unsure chord when applied', async () => {
    const { svc, charts } = setup();
    const doc = await seedChart(charts, 'Cm7');
    await charts.save({
      ...doc,
      reading: 'done',
      page: { width: 100, height: 100, hasImage: false },
      chords: [{ ...doc.chords[0]!, symbol: '', confidence: 0.3, raw: 'C?7', suggestions: [{ display: 'C-7', score: 0.6 }, { display: 'CΔ7', score: 0.4 }] }],
    });
    await render(svc, <ChartScreen id="c1" />);
    expect(document.body.textContent).toContain('Unsure');
    click(q('button[aria-label^="Edit chord 1"]'));
    const dialog = q('[role=dialog]');
    expect(dialog.textContent).toContain('The reader saw: C?7');
    click(byText('[role=dialog] button', 'C-7'));
    click(byText('[role=dialog] button', 'Use this chord'));
    await flush();
    const saved = (await charts.get('c1'))!.chords[0]!;
    expect(saved.symbol).toBe('Cm7');
    expect(saved.confidence).toBeNull();
    expect(document.body.textContent).not.toContain('Unsure');
  });

  it('deletes from the editor and announces it', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(q('button[aria-label^="Edit chord 4"]'));
    click(byText('[role=dialog] button', 'Delete this chord'));
    await flush();
    expect((await charts.get('c1'))!.chords).toHaveLength(3);
    expect(q('[role=status][aria-live=polite]').textContent).toBe('Chord 4 deleted.');
  });

  it('adds typed chords in order, as a new line, and adds one chord from the list', async () => {
    const { svc, charts } = setup();
    await seedChart(charts, 'Cm7 F7');
    await render(svc, <ChartScreen id="c1" />);
    typeInto(q<HTMLTextAreaElement>('textarea'), 'Bb7 | Ebmaj7');
    click(byText('button', 'Add these chords'));
    await flush();
    const doc = (await charts.get('c1'))!;
    expect(doc.chords.map((c) => [c.symbol, c.systemIndex, c.barIndex])).toEqual([['Cm7', 0, null], ['F7', 0, null], ['Bb7', 1, 0], ['Ebmaj7', 1, 1]]);
    click(byText('button', 'Add a chord'));
    typeInto(q<HTMLInputElement>('[role=dialog] input[type=text]'), 'G7');
    click(byText('[role=dialog] button', 'Use this chord'));
    await flush();
    expect((await charts.get('c1'))!.chords.map((c) => c.symbol)).toEqual(['Cm7', 'F7', 'Bb7', 'Ebmaj7', 'G7']);
  });

  it('the Chart view groups bars four to a row of the grid and prints under its own title', async () => {
    const { svc, charts } = setup();
    await seedChart(charts, 'Eø A7 | C-7 F7 | F-7 B♭7 | E♭Δ');
    await render(svc, <ChartScreen id="c1" />);
    click(q('input[type=radio][value=chart]'));
    expect(document.querySelectorAll('[data-testid=chart-cell]')).toHaveLength(4);
    expect(document.querySelectorAll('[data-testid=chart-chord] svg.ch-box')).toHaveLength(7);
    expect(q('.ch-print-title').textContent).toBe('Seed, guitar shapes');
  });

  it('the Chart view says under each box which note is on the bottom and on top, as the list does', async () => {
    const { svc, charts } = setup();
    await seedChart(charts, 'Cm7 F7 | Bbmaj7');
    await render(svc, <ChartScreen id="c1" />);
    const listEnds = [...document.querySelectorAll('[data-testid=chord-row] [data-testid=chord-ends]')].map((e) => e.textContent);
    click(q('input[type=radio][value=chart]'));
    const gridEnds = [...document.querySelectorAll('[data-testid=chart-chord] [data-testid=chord-ends]')].map((e) => e.textContent);
    expect(gridEnds).toHaveLength(3);
    for (const t of gridEnds) expect(t).toMatch(/^[A-G][♭♯]? on the bottom, [A-G][♭♯]? on top$/);
    expect(gridEnds).toEqual(listEnds);
  });

  it('Print is window.print() on the web, and in the shell the engine prints the grid, shown first and kept until the player touches the page', async () => {
    const { svc, charts } = setup();
    await seedChart(charts, 'Eø A7 | C-7 F7');
    await render(svc, <ChartScreen id="c1" />);
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    click(byText('button', 'Print the chart'));
    expect(print).toHaveBeenCalledTimes(1);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('page');

    const seen: (string | null)[] = [];
    setNativePagePrinter(async () => {
      seen.push(q('[data-testid=screen-chords-chart]').getAttribute('data-view'));
    });
    click(byText('button', 'Print the chart'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(seen).toEqual(['chart']);
    expect(print).toHaveBeenCalledTimes(1);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('chart');
    act(() => void window.dispatchEvent(new Event('pointerdown')));
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('page');

    // An engine that cannot print (mobile) falls back to the webview's own.
    setNativePagePrinter(() => Promise.reject(new Error('not-available')));
    click(byText('button', 'Print the chart'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(print).toHaveBeenCalledTimes(2);
  });

  it('says so when the chart is not on this device', async () => {
    const { svc } = setup();
    await render(svc, <ChartScreen id="nope" />);
    expect(document.body.textContent).toContain("That chart isn't on this device.");
  });

  it('a page with boxes: each box is a named button in reading order, unsure ones say so, a tap adds', async () => {
    const { svc, charts } = setup();
    const doc = await seedChart(charts, 'Bbmaj7 Cm7');
    await charts.save(
      {
        ...doc,
        reading: 'done',
        page: { width: 1000, height: 1400, hasImage: true },
        systems: [{ index: 0, band: { x: 0, y: 100, w: 1000, h: 80 }, barlines: [500], firstBar: 7 }],
        chords: [
          { ...doc.chords[0]!, barIndex: 0, box: { x: 50, y: 110, w: 60, h: 40 }, confidence: 0.9 },
          { ...doc.chords[1]!, barIndex: 1, box: { x: 600, y: 110, w: 60, h: 40 }, confidence: 0.4 },
        ],
      },
      new Blob(['jpeg']),
    );
    await render(svc, <ChartScreen id="c1" />);
    const boxes = [...document.querySelectorAll<HTMLButtonElement>('[data-testid=page-box]')];
    expect(boxes.map((b) => b.getAttribute('aria-label'))).toEqual(['Chord 1, B flat major 7, bar 7', 'Chord 2, C minor 7, bar 8, unsure']);
    expect(boxes[1]!.getAttribute('data-unsure')).toBe('true');
    expect(boxes[1]!.textContent).toContain('?');
    click(boxes[0]!);
    expect(q('[role=dialog]').textContent).toContain('Chord 1');
    click(byText('[role=dialog] button', 'Cancel'));
    click(byText('button', 'Add a box on the page'));
    const overlay = q<HTMLElement>('.ch-overlay');
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 700, right: 500, bottom: 700, x: 0, y: 0, toJSON: () => ({}) });
    act(() => void overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 400, clientY: 75 })));
    typeInto(q<HTMLInputElement>('[role=dialog] input[type=text]'), 'G7');
    click(byText('[role=dialog] button', 'Use this chord'));
    await flush();
    const saved = (await charts.get('c1'))!;
    expect(saved.chords.map((c) => c.symbol)).toEqual(['Bbmaj7', 'Cm7', 'G7']);
    expect(saved.chords[2]!.box!.x).toBeGreaterThan(700);
    expect(saved.chords[2]!.barIndex).toBe(1);
  });
});

describe('play a shape', () => {
  const play = (n: number, name: string): HTMLButtonElement => q<HTMLButtonElement>(`button[aria-label="Play chord ${n}, ${name}"]`);
  const stopButtons = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-testid=chord-play][data-playing=true]')];
  /** The frequencies a row's printed fret pattern should sound, worked out from the tuning and not from the app. */
  const hzOfRow = (i: number): number[] => {
    const frets = document.querySelectorAll('[data-testid=chord-row]')[i]!.querySelector('[data-testid=chord-frets]')!.textContent!.split(' ');
    return frets.flatMap((f, s) => (f === 'x' ? [] : [440 * 2 ** ((STANDARD_TUNING[s]! + Number(f) - 69) / 12)]));
  };
  const lastNotes = (audio: ReturnType<typeof fakeAudio>) => audio.playNotes.mock.calls.at(-1) as unknown as [{ hz: number; startSec: number; durSec: number }[], { sound: string; peak: number; at: number }];

  afterEach(() => {
    vi.useRealTimers();
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('starts loading the guitar samples when a chart opens, and plays nothing by itself', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    expect(audio.prepareSound).toHaveBeenCalledWith('guitar');
    expect(audio.unlock).not.toHaveBeenCalled();
    expect(audio.playNotes).not.toHaveBeenCalled();
    expect(audio.stopSounds).not.toHaveBeenCalled();
  });

  it('Play stops what sounds, then plays the shape from its own notes with the guitar set, output only', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(3, 'C minor 7'));
    await flush();
    expect(audio.stopSounds).toHaveBeenCalledTimes(1);
    expect(audio.stopSounds.mock.invocationCallOrder[0]!).toBeLessThan(audio.playNotes.mock.invocationCallOrder[0]!);
    expect(audio.setInputEnabled.mock.calls).toEqual([[false], [true]]);
    expect(audio.unlock).toHaveBeenCalledTimes(1);
    const [notes, opts] = lastNotes(audio);
    expect(notes.map((x) => x.hz)).toEqual(hzOfRow(2));
    expect(opts.sound).toBe('guitar');
    expect(opts.peak).toBe(1);
    expect(notes.map((x) => x.startSec)).toEqual(notes.map((_x, i) => i * 0.028));
    const end = notes.map((x) => x.startSec + x.durSec);
    expect(Math.max(...end) - Math.min(...end)).toBeLessThan(1e-9);
    // The button turns to Stop, in the same place, and the chord says it sounds.
    expect(stopButtons()).toHaveLength(1);
    expect(stopButtons()[0]!.getAttribute('aria-label')).toBe('Stop');
    expect(document.querySelectorAll('[data-testid=chord-row]')[2]!.getAttribute('data-sounding')).toBe('true');
    expect(document.querySelectorAll('[data-testid=chord-row]')[2]!.querySelector('svg.ch-box')!.getAttribute('data-lit')).toBe('strum');
    // Nothing is announced.
    expect(q('[role=status][aria-live=polite]').textContent).toBe('');
  });

  it('Stop silences it and the button goes back to Play', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(1, 'E half-diminished 7'));
    await flush();
    click(q('[data-testid=chord-play][data-playing=true]'));
    await flush();
    expect(audio.stopSounds).toHaveBeenCalledTimes(2);
    expect(stopButtons()).toHaveLength(0);
    expect(play(1, 'E half-diminished 7').getAttribute('data-playing')).toBeNull();
    expect(document.querySelector('[data-sounding]')).toBeNull();
  });

  it('plays one chord at a time', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(1, 'E half-diminished 7'));
    await flush();
    click(play(2, 'A 7'));
    await flush();
    expect(audio.playNotes).toHaveBeenCalledTimes(2);
    expect(audio.stopSounds).toHaveBeenCalledTimes(2);
    expect(stopButtons()).toHaveLength(1);
    expect(document.querySelectorAll('[data-sounding=true]')).toHaveLength(1);
    expect(lastNotes(audio)[0].map((x) => x.hz)).toEqual(hzOfRow(1));
  });

  it('plays an alternative without choosing it', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    const before = document.querySelectorAll('[data-testid=chord-row]')[2]!.querySelector('[data-testid=chord-frets]')!.textContent;
    click(q('button[aria-label^="Other shapes for chord 3"]'));
    const alt = document.querySelector('[data-testid=chord-alt]')!;
    const altFrets = alt.querySelector('.ch-frets')!.textContent!.split(' ');
    click(alt.querySelector('[data-testid=chord-play]')!);
    await flush();
    expect(lastNotes(audio)[0].map((x) => x.hz)).toEqual(altFrets.flatMap((f, s) => (f === 'x' ? [] : [440 * 2 ** ((STANDARD_TUNING[s]! + Number(f) - 69) / 12)])));
    expect(alt.getAttribute('data-sounding')).toBe('true');
    expect(document.querySelectorAll('[data-testid=chord-row]')[2]!.getAttribute('data-sounding')).toBeNull();
    expect((await charts.get('c1'))!.pins).toEqual({});
    expect(document.body.textContent).not.toContain('Your choice');
    expect(document.querySelectorAll('[data-testid=chord-row]')[2]!.querySelector('[data-testid=chord-frets]')!.textContent).toBe(before);
  });

  it('goes back to idle when the chord has rung out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(4, 'F 7'));
    await flush();
    expect(stopButtons()).toHaveLength(1);
    await act(async () => void vi.advanceTimersByTime(1500));
    expect(stopButtons()).toHaveLength(1);
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(stopButtons()).toHaveLength(0);
  });

  it('under reduced motion the dots are lit for the whole ring, not one by one', async () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(1, 'E half-diminished 7'));
    await flush();
    const box = document.querySelector('svg.ch-box')!;
    expect(box.getAttribute('data-lit')).toBe('static');
    expect(box.querySelector('[style*="--ch-lit-delay"]')).toBeNull();
  });

  it('lights the dots in strum order, each at its own string start', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(1, 'E half-diminished 7'));
    await flush();
    const notes = lastNotes(audio)[0];
    const delays = [...document.querySelectorAll<SVGElement>('svg.ch-box[data-lit=strum] circle.ch-box-dot')].map((c) => parseFloat(c.style.getPropertyValue('--ch-lit-delay')));
    expect(delays.length).toBeGreaterThan(0);
    for (const d of delays) expect(notes.map((x) => x.startSec)).toContain(d);
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
  });

  it('says so in one line when the sound cannot start, and does not leave a rejection', async () => {
    const { svc, charts, audio } = setup();
    audio.playNotes.mockRejectedValueOnce(new Error('a take is scheduled'));
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(2, 'A 7'));
    await flush();
    expect(document.body.textContent).toContain("The chord couldn't be played. Check the sound output and try again.");
    expect(stopButtons()).toHaveLength(0);
    audio.unlock.mockRejectedValueOnce(new Error('blocked'));
    click(play(2, 'A 7'));
    await flush();
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("The chord couldn't be played.");
  });

  it('is on the chart grid too, and "Play all" goes through the chords every 1.6 seconds, stopping each as the next starts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(byText('label', 'Guitar shapes'));
    await flush();
    expect(document.querySelectorAll('[data-testid=chart-chord] [data-testid=chord-play]')).toHaveLength(4);
    click(byText('button', 'Play all'));
    await flush();
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
    expect(q('[data-testid=chart-chord][data-sounding=true]').getAttribute('data-chord-id')).toBe(document.querySelectorAll('[data-testid=chart-chord]')[0]!.getAttribute('data-chord-id'));
    for (let i = 2; i <= 4; i++) {
      await act(async () => void vi.advanceTimersByTime(1600));
      await flush();
      expect(audio.playNotes).toHaveBeenCalledTimes(i);
      expect(audio.stopSounds.mock.invocationCallOrder.at(-1)!).toBeLessThan(audio.playNotes.mock.invocationCallOrder.at(-1)!);
      expect(document.querySelectorAll('[data-testid=chart-chord]')[i - 1]!.getAttribute('data-sounding')).toBe('true');
      expect(document.querySelectorAll('[data-sounding=true]')).toHaveLength(1);
    }
    click(byText('button', 'Stop'));
    await flush();
    expect(document.querySelector('[data-sounding]')).toBeNull();
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(audio.playNotes).toHaveBeenCalledTimes(4);
  });

  it('stops the sound when the screen is left', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" />);
    click(play(1, 'E half-diminished 7'));
    await flush();
    audio.stopSounds.mockClear();
    current!.unmount();
    current = null;
    expect(audio.stopSounds).toHaveBeenCalledTimes(1);
  });
});

describe('Chord tones view', () => {
  const tonesOf = (id: string): string[] => [...document.querySelectorAll(`[data-testid=tones-chord][data-chord-id="${id}"] [data-testid=tone] .ch-tone-name`)].map((e) => e.textContent ?? '');

  it('is the first view and the default for a player who is not on guitar, written for their instrument', async () => {
    const { svc, charts } = setup(undefined, ALTO);
    await seedChart(charts, 'C7 Dm7 | Fmaj7');
    await render(svc, <ChartScreen id="c1" />);
    expect([...document.querySelectorAll('[role=radiogroup] label')].map((e) => e.textContent).slice(0, 3)).toEqual(['Chord tones', 'Guitar shapes', 'Page']);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
    const first = document.querySelectorAll('[data-testid=tones-chord]')[0]!;
    expect(first.querySelector('[data-testid=tones-symbol]')!.textContent).toBe('A7');
    expect(first.querySelector('[data-testid=tones-concert]')!.textContent).toBe('Concert C7');
    expect(tonesOf(first.getAttribute('data-chord-id')!)).toEqual(['A', 'C♯', 'E', 'G']);
    const guides = [...first.querySelectorAll('[data-testid=tone][data-guide=true]')].map((e) => e.textContent);
    expect(guides).toEqual(['C♯Third, guide tone', 'GFlat seventh, guide tone']);
  });

  it('opens on Guitar shapes for a guitarist, and remembers the last choice', async () => {
    const guitar = setup(undefined, GUITAR, null);
    await seedChart(guitar.charts, 'C7');
    await render(guitar.svc, <ChartScreen id="c1" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('chart');
    expect((q('[role=radiogroup] input:checked') as HTMLInputElement).parentElement!.textContent).toBe('Guitar shapes');
    click(byText('label', 'Chord tones'));
    await flush();
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
    current!.unmount();
    current = null;
    const again: ChordsServices = { ...guitar.svc };
    await render(again, <ChartScreen id="c1" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
  });

  it('lets a stored Page choice win for a guitarist, and still opens an empty chart on Page', async () => {
    const guitar = setup(); // remembers Page
    await seedChart(guitar.charts, 'C7');
    await render(guitar.svc, <ChartScreen id="c1" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('page');
    current!.unmount();
    current = null;

    const fresh = setup(undefined, GUITAR, null);
    const { emptyChart } = await import('./model.ts');
    await fresh.charts.save(emptyChart({ id: 'e1', title: 'Empty', now: '2026-03-01T00:00:00.000Z' }));
    await render(fresh.svc, <ChartScreen id="e1" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('page');
  });

  it('shows a chord it cannot read with its symbol and a plain message, and keeps going', async () => {
    const { svc, charts } = setup(undefined, ALTO);
    const doc = await seedChart(charts, 'C7 Fmaj7');
    await charts.save({ ...doc, chords: doc.chords.map((c, i) => (i === 0 ? { ...c, symbol: 'Xyz9' } : c)) });
    await render(svc, <ChartScreen id="c1" />);
    expect(q('[data-testid=tones-unreadable]').textContent).toBe("Can't read this chord");
    expect(document.querySelectorAll('[data-testid=tones-chord]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-testid=tones-chord]')[0]!.textContent).toContain('Xyz9');
  });

  it('prints the tones, under their own title, when they are the view', async () => {
    const { svc, charts } = setup(undefined, ALTO);
    await seedChart(charts, 'C7');
    await render(svc, <ChartScreen id="c1" />);
    const seen: string[] = [];
    setNativePagePrinter(async () => {
      seen.push(q('[data-testid=screen-chords-chart]').getAttribute('data-view') ?? '');
      seen.push(q('.ch-print-title').textContent ?? '');
    });
    click(byText('button', 'Print the chart'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(seen).toEqual(['tones', 'Seed, chord tones for Alto saxophone']);
  });
});

describe('Play the changes', () => {
  const ALTO_DRILL: ChartInstrument = { ...ALTO, drillRange: [58, 84] };
  const withDrill = (instrument: ChartInstrument = ALTO_DRILL) => {
    const s = setup(undefined, instrument);
    const start = vi.fn();
    s.svc.startChanges = start;
    return { ...s, start };
  };
  const written = (ref: { changes?: { notes: { written: { step: string; alter: number } }[] } }): string[] =>
    (ref.changes?.notes ?? []).map((x) => `${x.written.step}${x.written.alter === 0 ? '' : x.written.alter > 0 ? '#' : 'b'}`);

  it('starts the chosen drill for the chart, written for the player instrument, and opens the try screen', async () => {
    const { svc, charts, start } = withDrill();
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await render(svc, <ChartScreen id="c1" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    expect(q('[data-testid=play-changes]').textContent).toContain('Whole chart, bars 1 to 2');
    click(byText('[data-testid=play-changes] label', 'Roots'));
    await flush();
    click(q('[data-testid=changes-start]'));
    await flush();
    expect(start).toHaveBeenCalledTimes(1);
    const [ref, bpm] = start.mock.calls[0]!;
    expect(bpm).toBe(60);
    expect(ref.changes).toMatchObject({ drill: 'roots', chartId: 'c1', chartTitle: 'Seed', fromBar: 1, toBar: 2 });
    // Concert Dm7 G7 Cmaj7 is B, E, A for an alto saxophone.
    expect(written(ref)).toEqual(['B', 'E', 'A']);
    expect(nav).toHaveBeenCalledWith('/practice/scan');
  });

  it('sets the drill tempo, starts at it, keeps it for the chart, and opens an older chart at 60', async () => {
    const { svc, charts, kv, start } = withDrill();
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await render(svc, <ChartScreen id="c1" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    const bpm = q<HTMLInputElement>('[data-testid=changes-bpm]');
    expect(bpm.value).toBe('60');
    typeInto(bpm, '92');
    act(() => void bpm.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush();
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('92');
    click(q('[data-testid=changes-faster]'));
    await flush();
    expect(q('[data-testid=changes-summary]').textContent).toContain('At 93 beats a minute');
    expect(await kv.get(KV_CHART_TEMPO_PREFIX + 'c1')).toBe(93);
    click(q('[data-testid=changes-start]'));
    await flush();
    expect(start.mock.calls[0]![1]).toBe(93);
    // Reopened later (a new screen over the same store) the chart remembers it.
    current!.unmount();
    await render(svc, <ChartScreen id="c1" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('93');
  });

  it('keeps the drill tempo between 40 and 176, and ignores a stored value that is not a number', async () => {
    const { svc, charts, kv, start } = withDrill();
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await kv.set(KV_CHART_TEMPO_PREFIX + 'c1', 'fast');
    await render(svc, <ChartScreen id="c1" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    const bpm = q<HTMLInputElement>('[data-testid=changes-bpm]');
    expect(bpm.value).toBe('60');
    typeInto(bpm, '400');
    act(() => void bpm.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush();
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('176');
    expect(q('[data-testid=changes-faster]').getAttribute('aria-disabled')).toBe('true');
    typeInto(q<HTMLInputElement>('[data-testid=changes-bpm]'), '10');
    act(() => void q('[data-testid=changes-bpm]').dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush();
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('40');
    click(q('[data-testid=changes-start]'));
    await flush();
    expect(start.mock.calls[0]![1]).toBe(40);
  });

  it('removes the remembered tempo with the chart', async () => {
    const { charts, kv } = withDrill();
    await seedChart(charts, 'Dm7 G7');
    await kv.set(KV_CHART_TEMPO_PREFIX + 'c1', 80);
    await charts.remove('c1');
    expect(await kv.get(KV_CHART_TEMPO_PREFIX + 'c1')).toBeUndefined();
  });

  it('plays the arpeggios by default and the guide tones when chosen', async () => {
    const { svc, charts, start } = withDrill();
    await seedChart(charts, 'Dm7 | G7');
    await render(svc, <ChartScreen id="c1" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    click(q('[data-testid=changes-start]'));
    expect(written(start.mock.calls[0]![0])).toEqual(['B', 'D', 'F#', 'A', 'E', 'G#', 'B', 'D']);
    click(byText('[data-testid=play-changes] label', 'Guide tones'));
    await flush();
    click(q('[data-testid=changes-start]'));
    expect(start.mock.calls[1]![0].changes.drill).toBe('guide-tones');
    expect(written(start.mock.calls[1]![0])).toEqual(['D', 'A', 'G#', 'D']);
  });

  it('offers a long chart a part at a time', async () => {
    const { svc, charts, start } = withDrill();
    await seedChart(charts, ['C', 'F', 'G', 'C', 'F', 'G', 'C', 'F', 'Dm7', 'G7', 'Cmaj7', 'Am7'].join(' | '));
    await render(svc, <ChartScreen id="c1" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    const parts = [...document.querySelectorAll('[data-testid=play-changes] [role=radiogroup][aria-label="Part of the chart"] label')].map((e) => e.textContent);
    expect(parts).toEqual(['Bars 1 to 8', 'Bars 9 to 12']);
    click(byText('[data-testid=play-changes] label', 'Bars 9 to 12'));
    await flush();
    click(q('[data-testid=changes-start]'));
    expect(start.mock.calls[0]![0].changes).toMatchObject({ fromBar: 9, toBar: 12 });
  });

  it('is not offered without a drill range (concert pitch) or without anything to start it', async () => {
    const noRange = withDrill(ALTO);
    await seedChart(noRange.charts, 'C7');
    await render(noRange.svc, <ChartScreen id="c1" />);
    expect(document.querySelector('[data-testid=play-changes-button]')).toBeNull();
    current!.unmount();
    current = null;
    const noStart = setup(undefined, ALTO_DRILL);
    await seedChart(noStart.charts, 'C7');
    await render(noStart.svc, <ChartScreen id="c1" />);
    expect(document.querySelector('[data-testid=play-changes-button]')).toBeNull();
  });
});
