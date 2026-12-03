// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, mount, type Mounted } from '../../../ui/primitives/test-render.ts';
import { RouterProvider, type LocationSource } from '../../router.tsx';
import { createRouteTable } from '../../routes.tsx';
import { fakePicker, type FakePicker } from '../../input-picker-fake.ts';
import { CalibrationCard } from './CalibrationCard.tsx';
import { fakeServices, loopbackOk } from './test-services.ts';

const source: LocationSource = { getHash: () => '#/calibrate', subscribe: () => () => undefined, navigate: () => undefined };
let current: Mounted | null = null;
afterEach(() => {
  current?.unmount();
  current = null;
});

const TWO = [
  { id: 'a', label: 'Built-in microphone' },
  { id: 'b', label: 'USB microphone' },
];

async function show(picker: FakePicker, over: Partial<ReturnType<typeof fakeServices>> = {}): Promise<ReturnType<typeof fakeServices>> {
  const svc = Object.assign(fakeServices({ inputs: picker }), over);
  current = mount(
    <RouterProvider table={createRouteTable()} source={source}>
      <CalibrationCard services={svc} onDone={() => undefined} />
    </RouterProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  return svc;
}

const micSelect = (): HTMLSelectElement | null => document.querySelector<HTMLSelectElement>('select[aria-label="Sound comes in from"]');
const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('the microphone row of the calibration screen', () => {
  it('with one microphone shows its name as text, marked as the system gave it, and no picker', async () => {
    await show(fakePicker({ devices: [TWO[0]!] }));
    expect(micSelect()).toBeNull();
    const name = document.querySelector('[data-testid="cal-mic"] [data-user-text]');
    expect(name?.textContent).toBe('Built-in microphone');
  });

  it('before the platform can say what is there (no names) shows the fallback text and no picker', async () => {
    await show(fakePicker({ devices: TWO, named: false }));
    expect(micSelect()).toBeNull();
    expect(document.querySelector('[data-testid="cal-mic"]')?.textContent).toBe('Your default microphone');
    expect(document.querySelector('[data-testid="cal-mic"] [data-user-text]')).toBeNull();
  });

  it('with two or more microphones is a labelled select: the default first, then each name; the output select stays as it was', async () => {
    await show(fakePicker({ devices: TWO }));
    const sel = micSelect();
    expect(sel).not.toBeNull();
    expect([...(sel?.options ?? [])].map((o) => o.textContent)).toEqual(['Your default microphone', 'Built-in microphone', 'USB microphone']);
    expect(sel?.value).toBe('');
    expect(document.querySelectorAll('select')).toHaveLength(2);
    expect(document.querySelector('select[aria-label="Sound comes out of"]')).not.toBeNull();
  });

  it('shows the microphone chosen earlier as selected', async () => {
    await show(fakePicker({ devices: TWO, selected: 'b' }));
    expect(micSelect()?.value).toBe('b');
  });

  it('choosing a microphone tells the picker, and the select shows it', async () => {
    const picker = fakePicker({ devices: TWO });
    await show(picker);
    const sel = micSelect() as HTMLSelectElement;
    await act(async () => {
      sel.value = 'b';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(picker.chosen).toEqual(['b']);
    expect(micSelect()?.value).toBe('b');
    await act(async () => {
      (micSelect() as HTMLSelectElement).value = '';
      micSelect()?.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(picker.chosen).toEqual(['b', null]);
  });

  it('says in plain words when the microphone chosen earlier is not connected, and when a change did not open', async () => {
    const picker = fakePicker({ devices: TWO, gone: true });
    await show(picker);
    expect(document.querySelector('[data-testid="mic-picker-note"]')?.textContent).toBe("The microphone you chose isn't connected. Using your default microphone for now.");
    picker.failNext = true;
    await act(async () => {
      (micSelect() as HTMLSelectElement).value = 'b';
      micSelect()?.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[data-testid="mic-picker-note"]')?.textContent).toBe("That microphone didn't open. Still using the one before.");
    expect(micSelect()?.value).toBe('');
  });

  it('picks up a microphone that is plugged in while the screen is open', async () => {
    const picker = fakePicker({ devices: [TWO[0]!] });
    await show(picker);
    expect(micSelect()).toBeNull();
    await act(async () => {
      picker.setDevices(TWO);
      await Promise.resolve();
    });
    await flush();
    expect(micSelect()).not.toBeNull();
  });

  it('is disabled while measuring, and the visible line that says why is what the select is described by', async () => {
    const svc = fakeServices({ inputs: fakePicker({ devices: TWO }) });
    let release: (v: ReturnType<typeof loopbackOk>) => void = () => undefined;
    svc.runLoopback = (x) =>
      new Promise((r) => {
        release = r;
        x.onStage('timing');
        x.onSound('timing', 0);
      });
    current = mount(
      <RouterProvider table={createRouteTable()} source={source}>
        <CalibrationCard services={svc} onDone={() => undefined} />
      </RouterProvider>,
    );
    await flush();
    expect(micSelect()?.disabled).toBe(false);
    await act(async () => {
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Start calibration')?.click();
      await Promise.resolve();
    });
    await flush();
    const sel = micSelect() as HTMLSelectElement;
    expect(sel.disabled).toBe(true);
    const why = document.getElementById(sel.getAttribute('aria-describedby') ?? 'none');
    expect(why?.textContent).toBe('The output and microphone choices are locked while we measure.');
    await act(async () => {
      release(loopbackOk());
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(micSelect()?.disabled).toBe(false);
  });

  it('while the microphone is changing (or something else captures) the select and Start are disabled, and the line on screen says why', async () => {
    await show(fakePicker({ devices: TWO, busy: true }));
    const sel = micSelect() as HTMLSelectElement;
    expect(sel.disabled).toBe(true);
    expect(document.getElementById(sel.getAttribute('aria-describedby') ?? 'none')?.textContent).toBe('The microphone is changing. One moment.');
    const start = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Start calibration') as HTMLButtonElement;
    expect(start.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(start.getAttribute('aria-describedby') ?? 'none')?.textContent).toBe('The microphone is changing. One moment.');
  });

  it('a change that stopped the microphone says so, in its own words', async () => {
    const picker = fakePicker({ devices: TWO });
    await show(picker);
    picker.failNext = true;
    picker.failName = 'InputLostError';
    await act(async () => {
      (micSelect() as HTMLSelectElement).value = 'b';
      micSelect()?.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[data-testid="mic-picker-note"]')?.textContent).toBe('The microphone stopped while it was changing. It opens again when you start.');
  });
});
