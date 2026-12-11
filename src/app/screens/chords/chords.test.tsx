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
import { PlayListScreen } from './PlayListScreen.tsx';
import { ReaderError, ReadStopped, type PickedPage, type ReaderPort } from './reader.ts';
import { ChordsServicesContext, type ChartInstrument, type ChordsServices, type ProgressionSound, type ProgressionState } from './services.ts';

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

/** Moves a handle of a bar range to the bar at `index` (from 0), as a drag or the arrow keys do. */
function setRange(testId: string, index: number): void {
  typeInto(q<HTMLInputElement>(`[data-testid=${testId}]`), String(index));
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

describe('Play list (owner, 2026-12-11)', () => {
  it('with no chart says so and sends the player to Charts to add one', async () => {
    const { svc } = setup();
    await render(svc, <PlayListScreen />);
    expect(q('h1').textContent).toBe('Play');
    expect(q('[data-testid=play-empty]').textContent).toContain('No charts to play over yet');
    const link = q<HTMLAnchorElement>('[data-testid=play-empty] a');
    expect(link.textContent).toBe('Add a chart in Charts');
    expect(link.getAttribute('href')).toBe('#/charts');
    expect(document.querySelector('[data-testid=play-charts]')).toBeNull();
  });

  it('lists the saved charts, each opening Play on that chart', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <PlayListScreen />);
    expect(document.querySelector('[data-testid=play-empty]')).toBeNull();
    const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-testid=play-charts] a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Seed', '#/play/c1']]);
    expect(document.body.textContent).toContain('4 chords');
  });
});

describe('list', () => {
  it('offers typing and shows no charts yet, with no line about uploads', async () => {
    const { svc } = setup();
    await render(svc, <ListScreen />);
    expect(document.body.textContent).not.toContain('Nothing is uploaded');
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

  it('the first file chosen opens: its bytes are read before the reader has loaded and before the input is cleared', async () => {
    // The desktop shell's web view stops serving a picked file once the input that held it is cleared. The first page
    // ever added also waits for the reader's code, which is when the read used to start.
    let cleared = false;
    class PickedFile extends File {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return cleared ? Promise.reject(new DOMException('gone', 'NotReadableError')) : Promise.resolve(new TextEncoder().encode('jpeg').buffer as ArrayBuffer);
      }
    }
    const seen: string[] = [];
    const reader: ReaderPort = {
      open: async (f) => {
        // Read as the real reader does; a file that is gone rejects here.
        const bytes = await (f instanceof PickedFile
          ? f.arrayBuffer()
          : new Promise<ArrayBuffer>((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result as ArrayBuffer);
              r.onerror = () => reject(r.error);
              r.readAsArrayBuffer(f);
            }));
        seen.push(new TextDecoder().decode(bytes));
        return [page];
      },
      read: () => Promise.resolve({ systems: [], chords: [] }),
      dispose: vi.fn(),
    };
    const { svc, charts } = setup(reader);
    // The reader's code arrives a moment later, as a lazy chunk does the first time.
    svc.loadReader = () => new Promise((r) => setTimeout(() => r(reader), 5));
    await render(svc, <ListScreen />);
    const input = q<HTMLInputElement>('[data-testid=chords-file]');
    Object.defineProperty(input, 'files', { value: [new PickedFile(['x'], 'First.jpg', { type: 'image/jpeg' })], configurable: true });
    Object.defineProperty(input, 'value', { set: () => void (cleared = true), get: () => '', configurable: true });
    act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    // What the web view does whatever the page does: the picked file is gone a moment after the event.
    await act(async () => void (await new Promise((r) => setTimeout(r, 1))));
    cleared = true;
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await flush();
    expect(document.querySelector('[role=alert]')).toBeNull();
    expect(seen).toEqual(['jpeg']);
    expect(await charts.list()).toHaveLength(1);
  });

  it('a dropped file opens the same way', async () => {
    const reader: ReaderPort = { open: () => Promise.resolve([page]), read: () => Promise.resolve({ systems: [], chords: [] }), dispose: vi.fn() };
    const { svc, charts } = setup(reader);
    await render(svc, <ListScreen />);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [new File(['x'], 'Dropped.png', { type: 'image/png' })] } });
    act(() => void q('[data-testid=chords-drop]').dispatchEvent(drop));
    await flush();
    await flush();
    expect(drop.defaultPrevented).toBe(true);
    expect((await charts.list()).map((c) => c.title)).toEqual(['Dropped']);
  });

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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(document.body.textContent).toContain('Unsure');
    click(q('button[aria-label="Add a chord to slot 1"]'));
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    click(q('button[aria-label^="Edit chord 4"]'));
    click(byText('[role=dialog] button', 'Delete this chord'));
    await flush();
    expect((await charts.get('c1'))!.chords).toHaveLength(3);
    expect(q('[role=status][aria-live=polite]').textContent).toBe('Chord 4 deleted.');
  });

  it('adds typed chords in order, as a new line, and adds one chord from the list', async () => {
    const { svc, charts } = setup();
    await seedChart(charts, 'Cm7 F7');
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    click(q('input[type=radio][value=chart]'));
    expect(document.querySelectorAll('[data-testid=chart-cell]')).toHaveLength(4);
    expect(document.querySelectorAll('[data-testid=chart-chord] svg.ch-box')).toHaveLength(7);
    expect(q('.ch-print-title').textContent).toBe('Seed, guitar shapes');
  });

  it('the Chart view says under each box which note is on the bottom and on top, as the list does', async () => {
    const { svc, charts } = setup();
    await seedChart(charts, 'Cm7 F7 | Bbmaj7');
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="nope" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(audio.prepareSound).toHaveBeenCalledWith('guitar');
    expect(audio.unlock).not.toHaveBeenCalled();
    expect(audio.playNotes).not.toHaveBeenCalled();
    expect(audio.stopSounds).not.toHaveBeenCalled();
  });

  it('Play stops what sounds, then plays the shape from its own notes with the guitar set, output only', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    click(play(1, 'E half-diminished 7'));
    await flush();
    const box = document.querySelector('svg.ch-box')!;
    expect(box.getAttribute('data-lit')).toBe('static');
    expect(box.querySelector('[style*="--ch-lit-delay"]')).toBeNull();
  });

  it('lights the dots in strum order, each at its own string start', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect([...document.querySelectorAll('[role=radiogroup] label')].map((e) => e.textContent).slice(0, 3)).toEqual(['Chord tones', 'Page']);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
    const first = document.querySelectorAll('[data-testid=tones-chord]')[0]!;
    expect(first.querySelector('[data-testid=tones-symbol]')!.textContent).toBe('A7');
    // No line says the chord in concert pitch: the written name is the one on the screen.
    expect(first.querySelector('[data-testid=tones-concert]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/concert/i);
    expect(tonesOf(first.getAttribute('data-chord-id')!)).toEqual(['A', 'C♯', 'E', 'G']);
    const guides = [...first.querySelectorAll('[data-testid=tone][data-guide=true]')].map((e) => e.textContent);
    expect(guides).toEqual(['C♯Third, guide tone', 'GFlat seventh, guide tone']);
    // Round 4: the comma travels with the word before it, so a narrow tile never starts a line with it.
    const kept = [...first.querySelectorAll('[data-testid=tone][data-guide=true] .ch-tone-keep')].map((e) => e.textContent);
    expect(kept).toEqual(['Third,', 'seventh,']);
    expect(first.querySelector('.ch-tone-guide')!.textContent).toBe('guide tone');
  });

  it('opens on Guitar shapes for a guitarist, and remembers the last choice', async () => {
    const guitar = setup(undefined, GUITAR, null);
    await seedChart(guitar.charts, 'C7');
    await render(guitar.svc, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('chart');
    expect((q('[role=radiogroup] input:checked') as HTMLInputElement).parentElement!.textContent).toBe('Guitar shapes');
    click(byText('label', 'Chord tones'));
    await flush();
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
    current!.unmount();
    current = null;
    const again: ChordsServices = { ...guitar.svc };
    await render(again, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
  });

  it('lets a stored Page choice win for a guitarist, and still opens an empty chart on Page', async () => {
    const guitar = setup(); // remembers Page
    await seedChart(guitar.charts, 'C7');
    await render(guitar.svc, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('page');
    current!.unmount();
    current = null;

    const fresh = setup(undefined, GUITAR, null);
    const { emptyChart } = await import('./model.ts');
    await fresh.charts.save(emptyChart({ id: 'e1', title: 'Empty', now: '2026-03-01T00:00:00.000Z' }));
    await render(fresh.svc, <ChartScreen id="e1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('page');
  });

  it('shows a chord it cannot read with its symbol and a plain message, and keeps going', async () => {
    const { svc, charts } = setup(undefined, ALTO);
    const doc = await seedChart(charts, 'C7 Fmaj7');
    await charts.save({ ...doc, chords: doc.chords.map((c, i) => (i === 0 ? { ...c, symbol: 'Xyz9' } : c)) });
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=tones-unreadable]').textContent).toBe("Can't read this chord");
    expect(document.querySelectorAll('[data-testid=tones-chord]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-testid=tones-chord]')[0]!.textContent).toContain('Xyz9');
  });

  it('prints the tones, under their own title, when they are the view', async () => {
    const { svc, charts } = setup(undefined, ALTO);
    await seedChart(charts, 'C7');
    await render(svc, <ChartScreen id="c1" mode="charts" />);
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

  it('"Chord backing": on, the drill carries the chart\'s chords as block chords at their beats; off, it carries none; on speakers it is off and disabled with its reason', async () => {
    const { svc, charts, start } = withDrill();
    let choice = { on: true, speakers: false };
    const listeners = new Set<() => void>();
    svc.changesBacking = {
      get: () => choice,
      subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)),
      set: (on) => {
        choice = { ...choice, on };
        listeners.forEach((l) => l());
      },
    };
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await render(svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    const toggle = q<HTMLInputElement>('[data-testid=changes-backing] input[role=switch]');
    expect(toggle.checked).toBe(true);
    expect(q('[data-testid=changes-backing]').textContent).toContain('Chord backing');
    click(q('[data-testid=changes-start]'));
    await flush();
    const backing = start.mock.calls[0]![0].changes.backing as { midis: number[]; beat: number; beats: number }[];
    // Dm7 and G7 share bar 1 (two beats each), Cmaj7 has bar 2: the same voicing "Hear" plays.
    expect(backing.map((b) => [b.beat, b.beats])).toEqual([[0, 2], [2, 2], [4, 4]]);
    expect(backing[0]!.midis[0]! % 12).toBe(2);
    expect(backing[2]!.midis.map((m) => m % 12).sort((a, b) => a - b)).toEqual([0, 4, 7, 11]);

    click(toggle);
    await flush();
    expect(choice.on).toBe(false);
    click(q('[data-testid=changes-start]'));
    await flush();
    expect(start.mock.calls[1]![0].changes.backing).toBeUndefined();

    // Speakers: the switch is off and disabled, with a visible line (touch has no hover) and a hover hint; no override.
    act(() => {
      choice = { on: false, speakers: true };
      listeners.forEach((l) => l());
    });
    const onSpeakers = q<HTMLInputElement>('[data-testid=changes-backing] input[role=switch]');
    expect(onSpeakers.checked).toBe(false);
    expect(onSpeakers.disabled).toBe(true);
    expect(q('[data-testid=changes-backing-note]').textContent).toBe('Chord backing needs headphones.');
    expect(onSpeakers.getAttribute('aria-describedby')).toBe('ch-changes-backing-note');
    expect(q('[data-testid=changes-backing]').getAttribute('title')).toContain('the microphone would hear the chords');
    click(onSpeakers);
    await flush();
    expect(choice.on).toBe(false);
    expect(document.body.textContent).not.toContain('some marks may be wrong');
    // With headphones it works as before and the speakers hint is gone.
    act(() => {
      choice = { on: true, speakers: false };
      listeners.forEach((l) => l());
    });
    expect(q<HTMLInputElement>('[data-testid=changes-backing] input[role=switch]').disabled).toBe(false);
    expect(q('[data-testid=changes-backing]').getAttribute('title')).toBeNull();
    expect(q('[data-testid=changes-backing-note]').textContent).toContain('play quietly behind you');
  });

  it('starts the chosen drill for the chart, written for the player instrument, and opens the try screen', async () => {
    const { svc, charts, start } = withDrill();
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await render(svc, <ChartScreen id="c1" mode="play" />);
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
    await render(svc, <ChartScreen id="c1" mode="play" />);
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
    await render(svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('93');
  });

  it('does not start before the saved tempo is read, then starts at it', async () => {
    const { svc, charts, kv, start } = withDrill();
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await kv.set(KV_CHART_TEMPO_PREFIX + 'c1', 88);
    await render(svc, <ChartScreen id="c1" mode="play" />);
    const real = kv.get.bind(kv);
    let release: () => void = () => undefined;
    (kv as { get: unknown }).get = (k: string) => (k === KV_CHART_TEMPO_PREFIX + 'c1' ? new Promise((r) => (release = () => r(real(k)))) : real(k));
    click(q('[data-testid=play-changes-button]'));
    await flush();
    // Before it is read the panel shows no tempo (not 60), and Start does nothing.
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('');
    expect(q('[data-testid=changes-summary]').textContent).not.toContain('beats a minute');
    expect(q('[data-testid=changes-start]').getAttribute('aria-disabled')).toBe('true');
    click(q('[data-testid=changes-start]'));
    expect(start).not.toHaveBeenCalled();
    release();
    await flush();
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('88');
    expect(q('[data-testid=changes-start]').getAttribute('aria-disabled')).toBeNull();
    click(q('[data-testid=changes-start]'));
    expect(start.mock.calls[0]![1]).toBe(88);
  });

  it('moves focus to the panel heading when it opens', async () => {
    const { svc, charts } = withDrill();
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await render(svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    expect(document.activeElement).toBe(q('#ch-changes-h'));
  });

  it('keeps the drill tempo between 40 and 176, and ignores a stored value that is not a number', async () => {
    const { svc, charts, kv, start } = withDrill();
    await seedChart(charts, 'Dm7 G7 | Cmaj7');
    await kv.set(KV_CHART_TEMPO_PREFIX + 'c1', 'fast');
    await render(svc, <ChartScreen id="c1" mode="play" />);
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
    await render(svc, <ChartScreen id="c1" mode="play" />);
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
    await render(svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    // The first part is the first eight bars; the range can be moved to the rest with the handles, never past eight bars.
    expect(q('[data-testid=changes-range-open]').textContent).toBe('Bars 1 to 8');
    setRange('changes-range-to', 11);
    await flush();
    expect(q('[data-testid=changes-range-open]').textContent).toBe('Bars 5 to 12');
    setRange('changes-range-from', 8);
    await flush();
    expect(q('[data-testid=changes-range-open]').textContent).toBe('Bars 9 to 12');
    click(q('[data-testid=changes-start]'));
    expect(start.mock.calls[0]![0].changes).toMatchObject({ fromBar: 9, toBar: 12 });
  });

  it('is not offered without a drill range (concert pitch) or without anything to start it', async () => {
    const noRange = withDrill(ALTO);
    await seedChart(noRange.charts, 'C7');
    await render(noRange.svc, <ChartScreen id="c1" mode="play" />);
    expect(document.querySelector('[data-testid=play-changes-button]')).toBeNull();
    current!.unmount();
    current = null;
    const noStart = setup(undefined, ALTO_DRILL);
    await seedChart(noStart.charts, 'C7');
    await render(noStart.svc, <ChartScreen id="c1" mode="play" />);
    expect(document.querySelector('[data-testid=play-changes-button]')).toBeNull();
  });
});

describe('Reharmonize', () => {
  const ALTO_DRILL: ChartInstrument = { ...ALTO, drillRange: [58, 84] };
  const CONCERT: ChartInstrument = { id: 'piano', label: 'Piano', written: { diatonic: 0, chromatic: 0 }, guitar: false };

  /** A stand-in for the app's block chords: it records what was asked for and plays until told to stop. */
  function fakeProgression() {
    let state: ProgressionState = { playing: false, index: null, failed: false };
    const listeners = new Set<() => void>();
    const set = (next: ProgressionState): void => {
      state = next;
      for (const l of [...listeners]) l();
    };
    const play = vi.fn((..._a: unknown[]) => {
      set({ playing: true, index: 0, failed: false });
      return Promise.resolve();
    });
    const stop = vi.fn(() => set({ playing: false, index: null, failed: false }));
    const prepare = vi.fn(() => undefined);
    const service: ProgressionSound = { play, stop, prepare, state: { get: () => state, subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)) } };
    return { service, sound: { play, stop, prepare }, set };
  }

  const open = async (text: string, instrument: ChartInstrument = ALTO_DRILL, storedTempo?: number) => {
    const s = setup(undefined, instrument);
    if (storedTempo !== undefined) await s.kv.set(KV_CHART_TEMPO_PREFIX + 'c1', storedTempo);
    const start = vi.fn();
    s.svc.startChanges = start;
    const prog = fakeProgression();
    s.svc.progression = prog.service;
    await seedChart(s.charts, text);
    await render(s.svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=reharmonize-button]'));
    await flush();
    return { ...s, start, ...prog };
  };
  const strip = (id: 'reharm-original' | 'reharm-new'): string[] => [...q(`[data-testid=${id}]`).querySelectorAll('[data-testid=reharm-chord]')].map((e) => `${e.querySelector('.ch-reharm-symbol')!.textContent} ${e.querySelector('.ch-reharm-beats')!.textContent}`);
  const cards = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-testid=reharm-suggestion]')];
  const card = (rule: string, containing = ''): HTMLElement => {
    const el = cards().find((c) => c.dataset['rule'] === rule && c.textContent!.includes(containing));
    if (!el) throw new Error(`no ${rule} suggestion containing "${containing}"; have: ${cards().map((c) => c.textContent).join(' | ')}`);
    return el;
  };
  const choose = (label: string, value: string): void => {
    const el = q<HTMLSelectElement>(`[data-testid=reharmonize] select[aria-label="${label}"]`);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
  // Play shows the chart's chords as a bar, written for the instrument as Chord tones writes them (Charts shows the tones).
  const tones = (): string[] => [...document.querySelectorAll('[data-testid=bar-chord]')].map((e) => e.textContent!);
  /** The same chart, in Charts. */
  const inCharts = async (svc: ChordsServices): Promise<void> => {
    current!.unmount();
    current = null;
    await render(svc, <ChartScreen id="c1" mode="charts" />);
  };

  it('shows the bars as written and each suggestion with its rule, what changes and why, in concert pitch', async () => {
    await open('Dm7 | G7 | Cmaj7', CONCERT);
    expect(strip('reharm-original')).toEqual(['D-7 4 beats', 'G7 4 beats', 'CΔ 4 beats']);
    expect(strip('reharm-new')).toEqual(strip('reharm-original'));
    expect(q('[data-testid=reharm-new]').textContent).toContain('Nothing is changed in these bars yet');
    expect(q('[data-testid=reharm-key]').textContent).toBe('The key looks like C major, worked out from the chords. Change it if that is wrong.');
    expect(cards().map((c) => c.querySelector('.ch-reharm-rule')!.textContent)).toEqual(['Secondary dominant', 'Two-five (ii-V) into a chord', 'Minor iv', 'Tritone substitution']);
    const tritone = card('tritone');
    expect(tritone.querySelector('.ch-reharm-change')!.textContent).toBe('Bar 2: G7 for 4 beats becomes D♭7 for 4 beats.');
    expect(tritone.querySelector('.ch-reharm-why')!.textContent).toBe('D♭7 is the dominant seventh a tritone away from G7 and shares its third and seventh, so it leads to CΔ just as well, from a half step above.');
    const four = card('minor-iv');
    expect(four.querySelector('.ch-reharm-change')!.textContent).toBe('Bar 1: D-7 for 4 beats becomes F-6 for 4 beats.');
    expect(four.querySelector('.ch-reharm-why')!.textContent).toBe('F-6 is the four chord of C minor, borrowed in place of D-7, the two chord, which does the same job in the key.');
    expect(q('[data-testid=reharm-kept-none]').textContent).toBe('Nothing is kept yet.');
  });

  it('writes every chord name and the key for the player instrument, as the Chord tones view does', async () => {
    await open('Cmaj7 | Am7 | Dm7 | G7');
    // Concert C major is A major for an alto saxophone; concert Cmaj7 Am7 Dm7 G7 is Amaj7 F#m7 Bm7 E7.
    expect(strip('reharm-original').map((t) => t.split(' ')[0])).toEqual(tones());
    expect(tones()).toEqual(['AΔ', 'F♯-7', 'B-7', 'E7']);
    expect(q('[data-testid=reharm-key]').textContent).toContain('A major (concert C major)');
    const twoFive = card('ii-v', 'Bar 1');
    // Concert Cmaj7 2, Bm7b5 1, E7b9 1 into Am7.
    expect(twoFive.querySelector('.ch-reharm-change')!.textContent).toBe('Bar 1: AΔ for 4 beats becomes AΔ for 2 beats, then G♯ø for 1 beat, then C♯7♭9 for 1 beat.');
    expect(twoFive.querySelector('.ch-reharm-why')!.textContent).toContain('G♯ø and C♯7♭9 are the two and the five of F♯-7 as a minor key has them');
    const dominant = card('secondary-dominant', 'Bar 2');
    expect(dominant.querySelector('.ch-reharm-why')!.textContent).toBe('F♯7 is the dominant seventh of B-7, a fifth above it, so playing it first pulls the ear towards B-7.');
    // The V7 of F sharp minor is C sharp 7 in the sentence, in the change line and in the ii-V card, all the same root.
    const into = card('secondary-dominant', 'Bar 1');
    expect(into.querySelector('.ch-reharm-why')!.textContent).toContain('C♯7 is the dominant seventh of F♯-7');
    expect(into.querySelector('.ch-reharm-change')!.textContent).toBe('Bar 1: AΔ for 4 beats becomes AΔ for 2 beats, then C♯7 for 2 beats.');
    // And once kept, the chord bar writes that chord the same way.
    click(into.querySelector('[data-testid=reharm-keep]')!);
    await flush();
    expect(tones()).toEqual(['AΔ', 'C♯7', 'F♯-7', 'B-7', 'E7']);
  });

  it('writes a tritone substitute as the flat second of its written target, and its tones from that root', async () => {
    await open('Dm7 | G7 | Cmaj7');
    // Concert G7 into Cmaj7 is E7 into Amaj7; the substitute is the flat second of A, B flat 7 (concert D flat 7).
    const tritone = card('tritone');
    expect(tritone.querySelector('.ch-reharm-change')!.textContent).toBe('Bar 2: E7 for 4 beats becomes B♭7 for 4 beats.');
    click(tritone.querySelector('[data-testid=reharm-keep]')!);
    await flush();
    expect(tones()).toEqual(['B-7', 'B♭7', 'AΔ']);
    expect([...document.querySelectorAll('[data-testid=bar-chord]')][1]!.textContent).toContain('B♭');
  });

  it('opens at the tempo the chart remembers for Play the changes, writes changes back, and Play the changes sees them', async () => {
    const { kv, start } = await open('Dm7 | G7 | Cmaj7', ALTO_DRILL, 88);
    expect(q<HTMLInputElement>('[data-testid=reharm-bpm]').value).toBe('88');
    click(q('[data-testid=reharm-faster]'));
    await flush();
    expect(q<HTMLInputElement>('[data-testid=reharm-bpm]').value).toBe('89');
    expect(await kv.get(KV_CHART_TEMPO_PREFIX + 'c1')).toBe(89);
    click(q('[data-testid=reharm-hear-original]'));
    await flush();
    // The block chords sound at that tempo.
    // Play the changes opens at the same tempo and starts at it.
    click(q('[data-testid=play-changes-button]'));
    await flush();
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('89');
    click(q('[data-testid=changes-start]'));
    expect(start.mock.calls[0]![1]).toBe(89);
  });

  it('opens at 60 when the chart has no tempo', async () => {
    await open('Dm7 | G7 | Cmaj7');
    expect(q<HTMLInputElement>('[data-testid=reharm-bpm]').value).toBe('60');
  });

  it('moves focus to the panel heading when it opens', async () => {
    await open('Dm7 | G7 | Cmaj7');
    expect(document.activeElement).toBe(q('#ch-reharm-h'));
  });

  it('says which rule, bar and chord an out of date kept substitution was made for, written for the instrument', async () => {
    const s = setup(undefined, ALTO_DRILL);
    const prog = fakeProgression();
    s.svc.progression = prog.service;
    const doc = await seedChart(s.charts, 'Dm7 | G7 | Cmaj7');
    const base = { rule: 'tritone' as const, from: { id: 'gone', symbol: 'G7', beats: 4, bar: 2 }, target: { id: 'gone2', symbol: 'Cmaj7' }, to: [{ symbol: 'Db7', beats: 4 }] };
    await s.charts.save({ ...doc, version: 'reharm', reharm: [{ id: 'r1', ...base }, { id: 'r2', ...base, from: { id: 'gone', symbol: 'G7', beats: 4 } }] });
    await render(s.svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=reharmonize-button]'));
    await flush();
    const texts = [...document.querySelectorAll('[data-testid=reharm-stale]')].map((e) => e.querySelector('.ch-note')!.textContent);
    expect(texts[0]).toContain('Tritone substitution at bar 2, made for E7: this no longer fits the chart');
    expect(texts[1]).toContain('Tritone substitution, made for E7: this no longer fits the chart');
  });

  it('tries a suggestion in the new line without changing the chart, and one at a time', async () => {
    const { charts } = await open('Dm7 | G7 | Cmaj7', CONCERT);
    click(card('tritone').querySelector('[data-testid=reharm-try]')!);
    await flush();
    expect(strip('reharm-new')).toEqual(['D-7 4 beats', 'D♭7 4 beats', 'CΔ 4 beats']);
    expect(strip('reharm-original')).toEqual(['D-7 4 beats', 'G7 4 beats', 'CΔ 4 beats']);
    expect(card('tritone').querySelector('[data-testid=reharm-try]')!.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-testid=reharm-new] [data-new=true]').textContent).toContain('D♭7');
    click(card('minor-iv').querySelector('[data-testid=reharm-try]')!);
    await flush();
    expect(strip('reharm-new')).toEqual(['F-6 4 beats', 'G7 4 beats', 'CΔ 4 beats']);
    // Pressed again, it is put back.
    click(card('minor-iv').querySelector('[data-testid=reharm-try]')!);
    await flush();
    expect(strip('reharm-new')).toEqual(strip('reharm-original'));
    expect((await charts.get('c1'))?.reharm).toEqual([]);
    expect(document.querySelector('[role=radiogroup][aria-label="Version"]')).toBeNull();
  });

  it('hears the original and the new line as block chords at the chosen tempo, and Stop stops them', async () => {
    const { sound, audio } = await open('Dm7 | G7 | Cmaj7', CONCERT);
    expect(sound.prepare).toHaveBeenCalled();
    click(q('[data-testid=reharm-hear-original]'));
    await flush();
    expect(sound.play).toHaveBeenCalledTimes(1);
    expect(sound.play.mock.calls[0]).toEqual([
      [
        { midis: [50, 57, 60, 65], beats: 4 },
        { midis: [43, 59, 62, 65], beats: 4 },
        { midis: [48, 59, 64, 67], beats: 4 },
      ],
      60,
    ]);
    // The chord sounding is marked, and the button now stops.
    expect(q('[data-testid=reharm-original] [data-sounding=true]').textContent).toContain('D-7');
    expect(q('[data-testid=reharm-hear-original]').textContent).toBe('Stop');
    expect(q('[data-testid=reharm-hear-new]').textContent).toBe('Hear new');
    click(q('[data-testid=reharm-hear-original]'));
    await flush();
    expect(sound.stop).toHaveBeenCalled();
    expect(q('[data-testid=reharm-hear-original]').textContent).toBe('Hear original');
    expect(document.querySelector('[data-testid=reharm-original] [data-sounding=true]')).toBeNull();

    // The new line with the tritone substitute, slower.
    click(card('tritone').querySelector('[data-testid=reharm-try]')!);
    const tempo = q<HTMLInputElement>('[data-testid=reharm-bpm]');
    typeInto(tempo, '72');
    act(() => void tempo.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush();
    click(q('[data-testid=reharm-hear-new]'));
    await flush();
    expect(sound.play).toHaveBeenCalledTimes(2);
    expect(sound.play.mock.calls[1]).toEqual([
      [
        { midis: [50, 57, 60, 65], beats: 4 },
        { midis: [49, 59, 65, 68], beats: 4 },
        { midis: [48, 59, 64, 67], beats: 4 },
      ],
      72,
    ]);
    expect(q('[data-testid=reharm-hear-new]').textContent).toBe('Stop');
    // Playing is output only and never goes to the chart's own guitar strum.
    expect(audio.playNotes).not.toHaveBeenCalled();
  });

  it('stops the block chords when the panel closes and when the screen is left', async () => {
    const { sound } = await open('Dm7 | G7 | Cmaj7', GUITAR);
    click(q('[data-testid=reharm-hear-original]'));
    await flush();
    const stops = sound.stop.mock.calls.length;
    click(byText('[data-testid=reharmonize] button', 'Close'));
    await flush();
    expect(sound.stop.mock.calls.length).toBeGreaterThan(stops);
    expect(document.querySelector('[data-testid=reharmonize]')).toBeNull();

    click(q('[data-testid=reharmonize-button]'));
    await flush();
    click(q('[data-testid=reharm-hear-original]'));
    await flush();
    const atLeave = sound.stop.mock.calls.length;
    current!.unmount();
    current = null;
    expect(sound.stop.mock.calls.length).toBeGreaterThan(atLeave);
  });

  it('keeps a suggestion in the chart, shows the reharmonized version in the chord bar, and removes it again', async () => {
    const { charts } = await open('Dm7 | G7 | Cmaj7', CONCERT);
    click(card('tritone').querySelector('[data-testid=reharm-keep]')!);
    await flush();
    const saved = await charts.get('c1');
    expect(saved?.reharm).toHaveLength(1);
    expect(saved?.reharm[0]).toMatchObject({ rule: 'tritone', from: { symbol: 'G7', beats: 4 }, to: [{ symbol: 'Db7', beats: 4 }] });
    expect(saved?.version).toBe('reharm');
    // The chart's own chords are untouched.
    expect(saved?.chords.map((c) => c.symbol)).toEqual(['Dm7', 'G7', 'Cmaj7']);
    // The chord bar follows: D flat 7, marked as new.
    expect(tones()).toEqual(['D-7', 'D♭7', 'CΔ']);
    expect([...document.querySelectorAll('[data-testid=bar-chord][data-new=true]')].map((e) => e.textContent)).toEqual(['D♭7']);
    // The panel lists it as kept, shows it in the new line and no longer suggests it.
    expect(q('[data-testid=reharm-kept-item]').textContent).toContain('Bar 2: G7 for 4 beats becomes D♭7 for 4 beats.');
    expect(strip('reharm-new')).toEqual(['D-7 4 beats', 'D♭7 4 beats', 'CΔ 4 beats']);
    expect(strip('reharm-original')).toEqual(['D-7 4 beats', 'G7 4 beats', 'CΔ 4 beats']);
    // What is left is for Dm7; nothing more is offered for the chord that was replaced.
    expect(cards().map((c) => c.dataset['rule'])).toEqual(['minor-iv']);

    // The player goes back to the original and to the new version again; nothing is lost either way.
    const versions = q('[role=radiogroup][aria-label="Version"]');
    click(byText('[role=radiogroup][aria-label="Version"] label', 'Original'));
    await flush();
    expect(tones()).toEqual(['D-7', 'G7', 'CΔ']);
    expect((await charts.get('c1'))?.version).toBe('original');
    expect((await charts.get('c1'))?.reharm).toHaveLength(1);
    expect(versions.isConnected).toBe(true);
    click(byText('[role=radiogroup][aria-label="Version"] label', 'Reharmonized'));
    await flush();
    expect(tones()).toEqual(['D-7', 'D♭7', 'CΔ']);

    click(q('[data-testid=reharm-remove]'));
    await flush();
    expect((await charts.get('c1'))?.reharm).toEqual([]);
    expect((await charts.get('c1'))?.version).toBe('original');
    expect(tones()).toEqual(['D-7', 'G7', 'CΔ']);
    expect(document.querySelector('[role=radiogroup][aria-label="Version"]')).toBeNull();
    expect(cards().map((c) => c.dataset['rule'])).toEqual(['secondary-dominant', 'ii-v', 'minor-iv', 'tritone']);
  });

  it('shows a kept substitution in Charts too: Chord tones with its tones, marked as new, and the Version switch', async () => {
    const { svc } = await open('Dm7 | G7 | Cmaj7', CONCERT);
    click(card('tritone').querySelector('[data-testid=reharm-keep]')!);
    await flush();
    await inCharts(svc);
    expect(document.querySelector('[data-testid=reharmonize]')).toBeNull();
    expect([...document.querySelectorAll('[data-testid=tones-chord] .ch-tones-symbol')].map((e) => e.textContent)).toEqual(['D-7', 'D♭7', 'CΔ']);
    const added = q('[data-testid=tones-chord][data-new=true]');
    expect(added.querySelector('[data-testid=tones-new]')!.textContent).toBe('New: Tritone substitution');
    expect([...added.querySelectorAll('.ch-tone-name')].map((e) => e.textContent)).toEqual(['D♭', 'F', 'A♭', 'C♭']);
    click(byText('[role=radiogroup][aria-label="Version"] label', 'Original'));
    await flush();
    expect([...document.querySelectorAll('[data-testid=tones-chord] .ch-tones-symbol')].map((e) => e.textContent)).toEqual(['D-7', 'G7', 'CΔ']);
  });

  it('opens a chart saved with a kept substitution in its reharmonized version, and Play the changes drills it', async () => {
    const s = setup(undefined, ALTO_DRILL);
    const start = vi.fn();
    s.svc.startChanges = start;
    const doc = await seedChart(s.charts, 'Cmaj7 | Am7 | Dm7 | G7');
    await s.charts.save({
      ...doc,
      version: 'reharm',
      reharm: [{ id: 'r1', rule: 'ii-v', from: { id: doc.chords[0]!.id, symbol: 'Cmaj7', beats: 4 }, target: { id: doc.chords[1]!.id, symbol: 'Am7' }, to: [{ symbol: 'Cmaj7', beats: 2 }, { symbol: 'Bm7b5', beats: 1 }, { symbol: 'E7b9', beats: 1 }] }],
    });
    await render(s.svc, <ChartScreen id="c1" mode="play" />);
    expect(tones()).toEqual(['AΔ', 'G♯ø', 'C♯7♭9', 'F♯-7', 'B-7', 'E7']);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    click(byText('[data-testid=play-changes] label', 'Roots'));
    await flush();
    click(q('[data-testid=changes-start]'));
    await flush();
    const ref = start.mock.calls[0]![0] as { changes: { chartTitle: string; fromBar: number; toBar: number; bars: number; notes: { written: { step: string; alter: number }; beat: number; beats: number }[] } };
    // The roots of the new chords, written for the alto, each for its own beats: the drill is still four bars.
    expect(ref.changes.notes.map((x) => `${x.written.step}${x.written.alter > 0 ? '#' : ''}:${x.beats}`)).toEqual(['A:2', 'G#:1', 'C#:1', 'F#:4', 'B:4', 'E:4']);
    expect(ref.changes).toMatchObject({ chartTitle: 'Seed, reharmonized', fromBar: 1, toBar: 4, bars: 4 });

    // With the original chosen, the same drill is the chart as written.
    click(byText('[role=radiogroup][aria-label="Version"] label', 'Original'));
    await flush();
    click(q('[data-testid=changes-start]'));
    await flush();
    const own = start.mock.calls[1]![0] as typeof ref;
    expect(own.changes.notes.map((x) => `${x.written.step}${x.written.alter > 0 ? '#' : ''}:${x.beats}`)).toEqual(['A:4', 'F#:4', 'B:4', 'E:4']);
    expect(own.changes.chartTitle).toBe('Seed');
  });

  it('lets the player set the key, which is stored and decides whether minor iv is offered', async () => {
    const { charts } = await open('F | Bb | C7 | F', CONCERT);
    expect(q<HTMLElement>('[data-testid=reharm-key]').dataset['keySource']).toBe('inferred');
    expect(q('[data-testid=reharm-key]').textContent).toContain('F major');
    expect(cards().filter((c) => c.dataset['rule'] === 'minor-iv').map((c) => c.querySelector('.ch-reharm-change')!.textContent)).toEqual(['Bar 2: B♭ for 4 beats becomes B♭- for 4 beats.']);
    // In B flat major the same chords read differently: B flat is home, and E flat would be the four chord.
    choose('Key', '10:major');
    await flush();
    expect((await charts.get('c1'))?.key).toEqual({ tonic: 'Bb', mode: 'major' });
    expect(q('[data-testid=reharm-key]').textContent).toBe('The key is B♭ major, as you set it.');
    expect(cards().some((c) => c.dataset['rule'] === 'minor-iv')).toBe(false);
    choose('Key', 'auto');
    await flush();
    expect((await charts.get('c1'))?.key).toBeNull();
    expect(q<HTMLElement>('[data-testid=reharm-key]').dataset['keySource']).toBe('inferred');
  });

  it('says when the key is not clear, and limits the suggestions to the bars chosen', async () => {
    await open('C7 | F7 | C7 | G7', CONCERT);
    expect(q('[data-testid=reharm-key]').textContent).toBe('The key is not clear from the chords, so minor iv is not offered. Choose the key to see it.');
    expect(cards().some((c) => c.dataset['rule'] === 'minor-iv')).toBe(false);
    const all = cards().length;
    expect(all).toBeGreaterThan(1);
    setRange('reharm-range-from', 3);
    await flush();
    expect(strip('reharm-original')).toEqual(['G7 4 beats']);
    expect(cards().length).toBeLessThan(all);
    for (const c of cards()) expect(c.querySelector('.ch-reharm-change')!.textContent).toMatch(/^Bar 4:/);
  });

  it('lists a kept substitution that no longer fits the chart as out of date, plays the chart as it stands, and removes it', async () => {
    const s = setup(undefined, CONCERT);
    const doc = await seedChart(s.charts, 'Dm7 | G7 | Cmaj7');
    // Kept for G7, which has since become G7sus4.
    await s.charts.save({
      ...doc,
      chords: doc.chords.map((c, i) => (i === 1 ? { ...c, symbol: 'G7sus4' } : c)),
      version: 'reharm',
      reharm: [{ id: 'r1', rule: 'tritone', from: { id: doc.chords[1]!.id, symbol: 'G7', beats: 4 }, target: { id: doc.chords[2]!.id, symbol: 'Cmaj7' }, to: [{ symbol: 'Db7', beats: 4 }] }],
    });
    await render(s.svc, <ChartScreen id="c1" mode="play" />);
    expect(tones()).toEqual(['D-7', 'G7sus', 'CΔ']);
    expect(document.querySelector('[role=radiogroup][aria-label="Version"]')).toBeNull();
    click(q('[data-testid=reharmonize-button]'));
    await flush();
    // Out of date says the rule, the bar and the chord it was made for (the stored entry has no bar: the chord it was made for is looked up).
    expect(q('[data-testid=reharm-stale]').textContent).toContain('Tritone substitution at bar 2, made for G7: this no longer fits the chart');
    // Without the block chords service there are no hear buttons, and the rest still works.
    expect(document.querySelector('[data-testid=reharm-hear-original]')).toBeNull();
    click(q('[data-testid=reharm-stale] [data-testid=reharm-remove]'));
    await flush();
    expect((await s.charts.get('c1'))?.reharm).toEqual([]);
    expect(document.querySelector('[data-testid=reharm-stale]')).toBeNull();
  });

  it('shows the chart as written on the page in Charts, where chords are edited; in Play one panel gives way to the other', async () => {
    const { charts, svc } = await open('Dm7 | G7 | Cmaj7', { ...GUITAR, drillRange: [52, 76] });
    click(card('tritone').querySelector('[data-testid=reharm-keep]')!);
    await flush();
    expect((await charts.get('c1'))?.version).toBe('reharm');
    await inCharts(svc);
    // The remembered view is the page: its list is the chart's own chords and there is no version switch.
    expect(q('[data-testid=version-page-note]').textContent).toContain('The page shows the chart as it was written');
    expect([...document.querySelectorAll('.ch-rows .ch-row-symbol')].length).toBeGreaterThan(0);
    expect(document.querySelector('[role=radiogroup][aria-label="Version"]')).toBeNull();
    // Guitar shapes shows the new chord with a shape of its own.
    click(byText('[role=radiogroup][aria-label="View"] label', 'Guitar shapes'));
    await flush();
    expect([...document.querySelectorAll('[data-testid=chart-chord] .ch-cell-symbol')].map((e) => e.textContent)).toEqual(['D-7', 'D♭7', 'CΔ']);
    expect(document.querySelectorAll('[data-testid=chart-chord] svg').length).toBeGreaterThanOrEqual(3);
    // Charts has neither panel nor their buttons.
    expect(document.querySelector('[data-testid=play-changes-button]')).toBeNull();
    expect(document.querySelector('[data-testid=reharmonize-button]')).toBeNull();
    // In Play: one panel at a time.
    current!.unmount();
    current = null;
    await render(svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    expect(document.querySelector('[data-testid=reharmonize]')).toBeNull();
    expect(document.querySelector('[data-testid=play-changes]')).not.toBeNull();
    click(q('[data-testid=reharmonize-button]'));
    await flush();
    expect(document.querySelector('[data-testid=reharmonize]')).not.toBeNull();
    expect(document.querySelector('[data-testid=play-changes]')).toBeNull();
  });
});

describe('Play all and Stop', () => {
  const playing = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-testid=chord-play][data-playing=true]')];

  it('Stop on the chord that sounds stops "Play all" in the Page view too, and plays nothing again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('page');
    click(byText('button', 'Play all'));
    await flush();
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
    // The list follows the chord that sounds, so its own button is the Stop in reach.
    const rowStop = q('[data-testid=chord-row][data-sounding=true] [data-testid=chord-play]');
    expect(rowStop.getAttribute('aria-label')).toBe('Stop');
    audio.stopSounds.mockClear();
    click(rowStop);
    await flush();
    expect(audio.stopSounds).toHaveBeenCalled();
    expect(document.querySelector('[data-sounding]')).toBeNull();
    expect(playing()).toHaveLength(0);
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
  });

  it('cuts the notes again when Stop is pressed while they are still being scheduled', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    let release!: () => void;
    audio.playNotes.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
    click(q('button[aria-label="Play chord 1, E half-diminished 7"]'));
    await flush();
    click(playing()[0]!);
    await flush();
    audio.stopSounds.mockClear();
    release();
    await flush();
    expect(audio.stopSounds).toHaveBeenCalledTimes(1);
  });

  it('puts Play all by the chords, not in the toolbar, in the list and over the grid', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    const inList = byText('button', 'Play all');
    expect(inList.closest('.ch-controls')).toBeNull();
    expect(inList.closest('.ch-listpane')).not.toBeNull();
    click(byText('label', 'Guitar shapes'));
    await flush();
    const inBar = byText('button', 'Play all');
    expect(inBar.closest('.ch-chordbar')).not.toBeNull();
    expect(inBar.closest('.ch-controls')).toBeNull();
    expect(inBar.closest('.ch-chordbar')!.nextElementSibling!.matches('[data-testid=chart-grid]')).toBe(true);
  });

  it('keeps a Stop in a bar after the content while anything sounds, and it stops it', async () => {
    const { svc, charts, audio } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(document.querySelector('[data-testid=playback-bar]')).toBeNull();
    click(q('button[aria-label="Play chord 2, A 7"]'));
    await flush();
    const bar = q('[data-testid=playback-bar]');
    expect(bar.textContent).toContain('Playing chord 2, A 7');
    // It follows the content in the page, so it never covers the last chord; the list sits before it.
    expect(q('.ch-listpane').compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    audio.stopSounds.mockClear();
    click(byText('[data-testid=playback-bar] button', 'Stop playing'));
    await flush();
    expect(audio.stopSounds).toHaveBeenCalled();
    expect(document.querySelector('[data-testid=playback-bar]')).toBeNull();
    click(byText('button', 'Play all'));
    await flush();
    expect(q('[data-testid=playback-bar]').textContent).toContain('Playing all the chords');
  });

  it('shows the same bar while Reharmonize plays block chords, and its Stop stops them', async () => {
    let state = { playing: false, index: null as number | null, failed: false };
    const listeners = new Set<() => void>();
    const set = (s: typeof state): void => {
      state = s;
      for (const l of [...listeners]) l();
    };
    const stop = vi.fn(() => set({ playing: false, index: null, failed: false }));
    const s = setup(undefined, { ...ALTO, drillRange: [58, 84] });
    s.svc.progression = { play: () => (set({ playing: true, index: 0, failed: false }), Promise.resolve()), stop, prepare: () => undefined, state: { get: () => state, subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)) } };
    await seedChart(s.charts, 'Dm7 | G7 | Cmaj7');
    await render(s.svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=reharmonize-button]'));
    await flush();
    click(q('[data-testid=reharm-hear-original]'));
    await flush();
    expect(q('[data-testid=playback-bar]').textContent).toContain('Playing the chords');
    stop.mockClear();
    click(byText('[data-testid=playback-bar] button', 'Stop playing'));
    await flush();
    expect(stop).toHaveBeenCalled();
    expect(document.querySelector('[data-testid=playback-bar]')).toBeNull();
  });
});

describe('Play all for every instrument', () => {
  it('plays an alto player the chords in order from Chord tones, marks the one that sounds, and Stop works', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { svc, charts, audio } = setup(undefined, ALTO, null);
    await seedChart(charts, 'C7 Dm7 | Fmaj7');
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
    const all = byText('button', 'Play all');
    expect(all.closest('.ch-chordbar')).not.toBeNull();
    click(all);
    await flush();
    expect(audio.playNotes).toHaveBeenCalledTimes(1);
    const items = [...document.querySelectorAll('[data-testid=tones-chord]')];
    expect(items[0]!.getAttribute('data-sounding')).toBe('true');
    expect(document.querySelector('[data-testid=chord-play]')).toBeNull();
    await act(async () => void vi.advanceTimersByTime(1600));
    await flush();
    expect(audio.playNotes).toHaveBeenCalledTimes(2);
    expect(items[1]!.getAttribute('data-sounding')).toBe('true');
    expect(q('[data-testid=playback-bar]').textContent).toContain('Playing all the chords');
    audio.stopSounds.mockClear();
    click(byText('[data-testid=playback-bar] button', 'Stop playing'));
    await flush();
    expect(audio.stopSounds).toHaveBeenCalled();
    expect(document.querySelector('[data-sounding]')).toBeNull();
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(audio.playNotes).toHaveBeenCalledTimes(2);
    // The Stop in the chord bar works too.
    click(byText('button', 'Play all'));
    await flush();
    click(byText('.ch-chordbar button', 'Stop'));
    await flush();
    expect(document.querySelector('[data-sounding]')).toBeNull();
  });

  it('has Play all in the Page view for an alto player, with no shape buttons', async () => {
    const { svc, charts } = setup(undefined, ALTO, null);
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    click(byText('label', 'Page'));
    await flush();
    expect(byText('button', 'Play all').closest('.ch-listpane')).not.toBeNull();
    click(byText('button', 'Play all'));
    await flush();
    expect(document.querySelector('[data-testid=chord-row][data-sounding=true]')).not.toBeNull();
    expect(document.querySelector('[data-testid=chord-play]')).toBeNull();
  });
});

describe('guitar views are for a guitar', () => {
  it('offers a player on another instrument Chord tones and the Page only, with no Shapes control and no frets in the list', async () => {
    const { svc, charts } = setup(undefined, ALTO, null);
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    click(byText('label', 'Page'));
    await flush();
    expect([...document.querySelectorAll('[role=radiogroup] label')].map((e) => e.textContent)).not.toContain('Guitar shapes');
    expect(document.querySelector('[role=radiogroup][aria-label="Shapes"]')).toBeNull();
    expect(document.querySelectorAll('[data-testid=chord-row]')).toHaveLength(4);
    expect(document.querySelector('[data-testid=chord-frets]')).toBeNull();
    expect(document.querySelector('[data-testid=chord-play]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Other shapes|fret/i);
  });

  it('falls back to Chord tones when Guitar shapes was the remembered view of another instrument', async () => {
    const { svc, charts, kv } = setup(undefined, ALTO, null);
    await kv.set(KV_CHART_VIEW, 'chart');
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('tones');
  });

  it('shows a guitarist Guitar shapes, the Shapes control, and the shapes in the list', async () => {
    const { svc, charts } = setup();
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect([...document.querySelectorAll('[role=radiogroup] label')].map((e) => e.textContent).slice(0, 3)).toEqual(['Chord tones', 'Guitar shapes', 'Page']);
    click(byText('label', 'Guitar shapes'));
    await flush();
    expect(document.querySelector('[role=radiogroup][aria-label="Shapes"]')).not.toBeNull();
    click(byText('label', 'Page'));
    await flush();
    expect(document.querySelectorAll('[data-testid=chord-frets]')).toHaveLength(4);
  });
});

describe('what the chart screens no longer say', () => {
  it('has no line about concert pitch or how far the hand moves, and Symbols is in the Page view, not the toolbar', async () => {
    const { svc, charts } = setup(undefined, GUITAR, null);
    await seedChart(charts);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(document.body.textContent).not.toMatch(/concert pitch|not transposed|hand moves|frets in total|biggest move/i);
    expect(document.querySelector('[data-testid=chart-summary]')).toBeNull();
    expect(document.querySelector('[data-testid=shapes-concert]')).toBeNull();
    expect(q('.ch-controls').querySelector('[role=radiogroup][aria-label="Symbols"]')).toBeNull();
    click(byText('label', 'Page'));
    await flush();
    expect(q('.ch-listpane').querySelector('[role=radiogroup][aria-label="Symbols"]')).not.toBeNull();
  });

  it('has no concert-pitch line in Chord tones for a transposing instrument', async () => {
    const { svc, charts } = setup(undefined, ALTO);
    await seedChart(charts, 'C7 Dm7');
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(document.querySelector('[data-testid=tones-concert]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Concert C7/);
  });
});

describe('an empty slot is not a chord', () => {
  const withEmptySlot = async (instrument: ChartInstrument, view: 'page' | null) => {
    const s = setup(undefined, instrument, view);
    const doc = await seedChart(s.charts, 'Em7b5 A7');
    await s.charts.save({ ...doc, reading: 'done', chords: [{ ...doc.chords[0]!, symbol: '', confidence: 0.2 }, ...doc.chords] });
    return s;
  };

  it('is left out of Chord tones, with no "Not set"', async () => {
    const { svc } = await withEmptySlot(ALTO, null);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(document.querySelectorAll('[data-testid=tones-chord]')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Not set');
  });

  it('is left out of Guitar shapes, and from Play all', async () => {
    const { svc } = await withEmptySlot(GUITAR, null);
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-view')).toBe('chart');
    expect(document.querySelectorAll('[data-testid=chart-chord]')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Not set');
  });

  it('stays in the Page view as an empty slot with a clear way to add a chord', async () => {
    const { svc } = await withEmptySlot(GUITAR, 'page');
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    const row = document.querySelectorAll('[data-testid=chord-row]')[0]!;
    expect(row.querySelector('[data-testid=chord-symbol]')!.textContent).toBe('Empty slot');
    expect(row.textContent).toContain('Add a chord to fill this slot');
    expect(row.querySelector('button[aria-label="Add a chord to slot 1"]')!.textContent).toBe('Add a chord');
    expect(document.body.textContent).not.toContain('Not set');
  });
});

describe('spelling in the Chord tones view', () => {
  it('writes the seventh of D flat 7 sus as C flat, as the chord is spelled', async () => {
    const PIANO: ChartInstrument = { id: 'piano', label: 'Piano', written: { diatonic: 0, chromatic: 0 }, guitar: false };
    const { svc, charts } = setup(undefined, PIANO);
    await seedChart(charts, 'Db7sus');
    await render(svc, <ChartScreen id="c1" mode="charts" />);
    expect([...document.querySelectorAll('[data-testid=tone] .ch-tone-name')].map((e) => e.textContent)).toEqual(['D♭', 'G♭', 'A♭', 'C♭']);
  });
});

describe('Play the changes: what it starts from and what it says', () => {
  const ALTO_DRILL: ChartInstrument = { ...ALTO, drillRange: [58, 84] };
  const open = async (text: string, tempo?: number, kept?: number) => {
    const s = setup(undefined, ALTO_DRILL);
    s.svc.startChanges = vi.fn();
    if (kept !== undefined) await s.kv.set(KV_CHART_TEMPO_PREFIX + 'c1', kept);
    const doc = await seedChart(s.charts, text);
    if (tempo !== undefined) await s.charts.save({ ...doc, tempo });
    await render(s.svc, <ChartScreen id="c1" mode="play" />);
    click(q('[data-testid=play-changes-button]'));
    await flush();
    return s;
  };

  it('starts at the tempo marking of the page, at the tempo kept for the chart over it, and at 60 with neither', async () => {
    await open('Dm7 G7 | Cmaj7', 96);
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('96');
    current!.unmount();
    current = null;
    await open('Dm7 G7 | Cmaj7', 96, 72);
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('72');
    current!.unmount();
    current = null;
    await open('Dm7 G7 | Cmaj7');
    expect(q<HTMLInputElement>('[data-testid=changes-bpm]').value).toBe('60');
  });

  it('lists the chords of the bars as the instrument writes them, and follows the bars chosen', async () => {
    await open('Dm7 G7 | Cmaj7 | Am7 | Dm7');
    const names = (): string[] => [...document.querySelectorAll('[data-testid=changes-chord]')].map((e) => e.textContent!);
    // Concert Dm7 G7 Cmaj7 Am7 is Bm7 E7 Amaj7 F#m7 for an alto saxophone.
    expect(names()).toEqual(['B-7', 'E7', 'AΔ', 'F♯-7', 'B-7']);
    setRange('changes-range-to', 1);
    await flush();
    expect(names()).toEqual(['B-7', 'E7', 'AΔ']);
  });

  it('says in plain words what the player will play for each kind of drill', async () => {
    await open('Dm7 G7 | Cmaj7');
    const what = (): string => q('[data-testid=changes-what]').textContent!;
    expect(what()).toMatch(/^Chord tones: you will play each chord as an arpeggio/);
    click(byText('[data-testid=play-changes] label', 'Guide tones'));
    await flush();
    expect(what()).toMatch(/^Guide tones: you will play only the third and the seventh of each chord/);
    click(byText('[data-testid=play-changes] label', 'Roots'));
    await flush();
    expect(what()).toMatch(/^Roots: you will play the root of each chord/);
  });

  it('takes exact bars from the panel under the slider, and moves a handle by its slider', async () => {
    await open(['C', 'F', 'G', 'C', 'F', 'G', 'C', 'F', 'Dm7', 'G7', 'Cmaj7', 'Am7'].join(' | '));
    expect(q('[data-testid=changes-range]').getAttribute('aria-label')).toBe('Bars');
    expect(q('[data-testid=changes-range-from]').getAttribute('aria-label')).toBe('First bar');
    expect(q('[data-testid=changes-range-to]').getAttribute('aria-valuetext')).toBe('Bar 8');
    click(q('[data-testid=changes-range-open]'));
    await flush();
    const to = q<HTMLInputElement>('[data-testid=changes-range-to-number]');
    typeInto(to, '5');
    act(() => void to.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush();
    expect(q('[data-testid=changes-range-open]').textContent).toBe('Bars 1 to 5');
    expect(q('[data-testid=changes-range-to]').getAttribute('aria-valuetext')).toBe('Bar 5');
  });
});

describe('a chart in Charts and in Play (owner, 2026-12-11)', () => {
  const ALTO_DRILL: ChartInstrument = { ...ALTO, drillRange: [58, 84] };
  const seeded = async (mode: 'charts' | 'play', view: 'page' | null = null) => {
    const s = setup(undefined, ALTO_DRILL, view);
    s.svc.startChanges = vi.fn();
    await seedChart(s.charts, 'Dm7 | G7 | Cmaj7');
    await render(s.svc, <ChartScreen id="c1" mode={mode} />);
    return s;
  };

  it('Charts: views, editing, Print, Play all and a clear "Play over this chart" to /play/:id; no Play the changes or Reharmonize', async () => {
    await seeded('charts');
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-mode')).toBe('charts');
    expect(document.querySelector('[role=radiogroup][aria-label="View"]')).not.toBeNull();
    byText('button', 'Print the chart');
    byText('button', 'Play all');
    const over = q<HTMLAnchorElement>('[data-testid=play-over-chart]');
    expect(over.textContent).toBe('Play over this chart');
    expect(over.getAttribute('href')).toBe('#/play/c1');
    expect(document.querySelector('[data-testid=play-changes-button]')).toBeNull();
    expect(document.querySelector('[data-testid=reharmonize-button]')).toBeNull();
    expect(document.querySelector('[data-testid=play-chord-bar]')).toBeNull();
    expect(q<HTMLAnchorElement>('.ch-back').getAttribute('href')).toBe('#/charts');
  });

  it('Charts: a chart with no chords has no "Play over this chart" yet', async () => {
    const s = setup(undefined, ALTO_DRILL);
    const { emptyChart } = await import('./model.ts');
    await s.charts.save(emptyChart({ id: 'c1', title: 'Empty', now: '2026-03-01T00:00:00.000Z' }));
    await render(s.svc, <ChartScreen id="c1" mode="charts" />);
    expect(document.querySelector('[data-testid=play-over-chart]')).toBeNull();
  });

  it('Play: the chord bar as written for the instrument, Play the changes and Reharmonize as the two actions, and a link back to the chart in Charts', async () => {
    await seeded('play');
    expect(q('[data-testid=screen-chords-chart]').getAttribute('data-mode')).toBe('play');
    expect(q('[data-testid=play-title]').textContent).toBe('Seed');
    expect([...document.querySelectorAll('[data-testid=bar-chord]')].map((e) => e.textContent)).toEqual(['B-7', 'E7', 'AΔ']);
    expect(q('[data-testid=play-chord-bar] h2').textContent).toBe('Chords in this chart, written for Alto saxophone');
    expect(byText('button', 'Play the changes')).toBe(q('[data-testid=play-changes-button]'));
    expect(byText('button', 'Reharmonize')).toBe(q('[data-testid=reharmonize-button]'));
    expect(q<HTMLAnchorElement>('[data-testid=open-in-charts]').getAttribute('href')).toBe('#/charts/c1');
    expect(q<HTMLAnchorElement>('.ch-back').getAttribute('href')).toBe('#/play');
    // None of the reading and editing controls.
    expect(document.querySelector('[role=radiogroup][aria-label="View"]')).toBeNull();
    expect(document.querySelector('#ch-title')).toBeNull();
    expect([...document.querySelectorAll('button')].some((b) => ['Print the chart', 'Play all'].includes(b.textContent ?? ''))).toBe(false);
    expect(document.querySelector('[data-testid=chord-tones]')).toBeNull();
  });

  it('Play: each button opens its panel, one at a time', async () => {
    await seeded('play');
    click(q('[data-testid=play-changes-button]'));
    await flush();
    expect(document.querySelector('[data-testid=play-changes]')).not.toBeNull();
    click(q('[data-testid=reharmonize-button]'));
    await flush();
    expect(document.querySelector('[data-testid=reharmonize]')).not.toBeNull();
    expect(document.querySelector('[data-testid=play-changes]')).toBeNull();
  });

  it('Play: a chart with no chords says so and points to Charts', async () => {
    const s = setup(undefined, ALTO_DRILL);
    const { emptyChart } = await import('./model.ts');
    await s.charts.save(emptyChart({ id: 'c1', title: 'Empty', now: '2026-03-01T00:00:00.000Z' }));
    await render(s.svc, <ChartScreen id="c1" mode="play" />);
    expect(q('[data-testid=play-no-chords]').textContent).toContain('This chart has no chords to play over yet.');
    expect(q<HTMLAnchorElement>('[data-testid=play-no-chords] a').getAttribute('href')).toBe('#/charts/c1');
    expect(document.querySelector('[data-testid=play-changes-button]')).toBeNull();
  });

  it('Play: a missing chart goes back to the Play list, not to Charts', async () => {
    const s = setup(undefined, ALTO_DRILL);
    await render(s.svc, <ChartScreen id="nope" mode="play" />);
    expect(q<HTMLAnchorElement>('.ch-back').getAttribute('href')).toBe('#/play');
  });

  it('a drill started from Play comes back to /play/:id (Back to chart and results Next)', async () => {
    const { chartPathOf } = await import('../scales/index.ts');
    expect(chartPathOf({ changes: { chartId: 'c 1' } } as never)).toBe('/play/c%201');
  });
});
