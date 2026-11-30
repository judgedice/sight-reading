// @vitest-environment jsdom
// Guitar chords screens with an in-memory store and a fake page reader. Typed content only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChartStore, memoryPages } from '../../../store/charts.ts';
import { MemoryKv } from '../../../store/test-data.ts';
import { setNativePagePrinter } from '../../../ui/print-page.ts';
import { act, click, mount, type Mounted } from '../../../ui/primitives/test-render.ts';
import { RouterProvider, type LocationSource } from '../../router.tsx';
import { routeTable } from '../../routes.tsx';
import { ChartScreen } from './ChartScreen.tsx';
import { ListScreen } from './ListScreen.tsx';
import { ReaderError, ReadStopped, type PickedPage, type ReaderPort } from './reader.ts';
import { ChordsServicesContext, type ChordsServices } from './services.ts';

let current: Mounted | null = null;
let n = 0;
const nav = vi.fn();
const source: LocationSource = { getHash: () => '#/chords', subscribe: () => () => undefined, navigate: (p) => nav(p) };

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

function setup(reader?: ReaderPort) {
  const kv = new MemoryKv();
  const charts = createChartStore(kv, memoryPages());
  const svc: ChordsServices = {
    charts,
    loadReader: () => (reader ? Promise.resolve(reader) : Promise.reject(new Error('no reader'))),
    newId: () => `id${++n}`,
    now: () => '2026-03-02T00:00:00.000Z',
  };
  return { svc, charts, kv };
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
    expect(nav).toHaveBeenCalledWith(expect.stringMatching(/^\/chords\/id\d+$/));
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
    expect(nav).toHaveBeenCalledWith(`/chords/${saved!.id}`);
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
    click(alts[0]!.querySelector('button')!);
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
    expect(document.querySelectorAll('[data-testid=chart-chord] svg')).toHaveLength(7);
    expect(q('.ch-print-title').textContent).toBe('Seed, guitar chords');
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
