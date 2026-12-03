// The microphone picker on the web (owner request 2026-12-03: "Microphone picker: yes, add one"), in Chromium against the
// production build, in the default `pnpm test:e2e` (chromium project only). Chromium's fake capture device lists a default
// entry and two named inputs, so there is something to choose between.
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeSeriousViolations } from './design/helpers.ts';
import { LOOP_T0_SEC, onboard, watchErrors } from './loop/flow.ts';
import { writeToneWav } from './loop/trail.ts';

const WAV = join(process.cwd(), 'test-results', 'mic-picker-e2e', 'g3.wav');
writeToneWav(WAV, 55, 30);

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({
  permissions: ['microphone'],
  launchOptions: {
    executablePath,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${WAV}`],
  },
});

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only (the file sets its own fake microphone)');
});

interface Sr {
  audio: { unlock(): Promise<{ routeKey: string }>; inputChoice(): { id: string | null; fellBack: boolean }; listInputs(): Promise<{ id: string; label: string }[]> };
  kv: { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void> };
}
const routeKey = (page: Page): Promise<string> => page.evaluate(async () => (await (window as unknown as { __sr: Sr }).__sr.audio.unlock()).routeKey);
const choice = (page: Page): Promise<{ id: string | null; fellBack: boolean }> => page.evaluate(() => (window as unknown as { __sr: Sr }).__sr.audio.inputChoice());
const stored = (page: Page): Promise<unknown> => page.evaluate(async () => (await (window as unknown as { __sr: Sr }).__sr.kv.get('audioInput')) ?? null);
const inputs = (page: Page): Promise<{ id: string; label: string }[]> => page.evaluate(() => (window as unknown as { __sr: Sr }).__sr.audio.listInputs());

const booted = (page: Page): Promise<unknown> => page.waitForFunction(() => (window as unknown as { __sr?: unknown }).__sr !== undefined, undefined, { timeout: 30_000 });

const FIRST = 'Fake Audio Input 1';
const SECOND = 'Fake Audio Input 2';

test('Settings and Calibration share one microphone picker: it lists the inputs, opens the chosen one exactly, remembers it, and says so when it is gone', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    const md = navigator.mediaDevices;
    const real = md.getUserMedia.bind(md);
    const seen: unknown[] = [];
    (window as unknown as { __gum: unknown[] }).__gum = seen;
    md.getUserMedia = (c) => {
      seen.push(JSON.parse(JSON.stringify((c as MediaStreamConstraints).audio)));
      return real(c);
    };
  });
  await onboard(page, 'allow');
  await page.goto(`./?testClock=1&testClockSec=${LOOP_T0_SEC}#/settings/audio`);

  // Settings > Sound: a labelled select with the default first, then the named inputs.
  const mic = page.getByRole('combobox', { name: 'Microphone' });
  await expect(mic).toBeVisible({ timeout: 20_000 });
  expect(await mic.locator('option').allInnerTexts()).toEqual(['Your default microphone', FIRST, SECOND]);
  await expect(mic).toHaveValue('');
  expect(await axeSeriousViolations(page)).toEqual([]);
  // The select is as tall as the app's other selects (40 px with a mouse; the touch size is checked by the accessibility walk).
  expect((await mic.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);

  // Choosing the second input: the browser is asked for exactly that device, and the route (hence the calibration it needs) is another one.
  const firstRoute = await routeKey(page);
  const devices = await inputs(page);
  const second = devices.find((d) => d.label === SECOND);
  expect(second).toBeDefined();
  await mic.selectOption({ label: SECOND });
  await expect.poll(() => choice(page).then((c) => c.id)).toBe(second?.id);
  const secondRoute = await routeKey(page);
  expect(secondRoute).not.toBe(firstRoute);
  const asked = await page.evaluate(() => (window as unknown as { __gum: { deviceId?: { exact?: string } }[] }).__gum.map((c) => c.deviceId?.exact ?? null));
  expect(asked.at(-1)).toBe(second?.id);
  expect(await stored(page)).toEqual({ id: second?.id });

  // The same choice is on the calibration screen, in the "Sound comes in from" row.
  await page.evaluate(() => (location.hash = '#/calibrate'));
  const calMic = page.getByTestId('cal-mic').getByRole('combobox', { name: 'Sound comes in from' });
  await expect(calMic).toHaveValue(second?.id ?? '');
  // Let the screen's own fade-in finish: axe reads colours mid-fade as low contrast.
  await page.waitForTimeout(600);
  expect(await axeSeriousViolations(page)).toEqual([]);
  expect((await calMic.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
  await calMic.selectOption({ label: FIRST });
  await expect.poll(() => choice(page).then((c) => c.id)).not.toBe(second?.id);

  // Remembered across a reload: the next start opens the chosen input without being asked again.
  await calMic.selectOption({ label: SECOND });
  await expect.poll(() => stored(page)).toEqual({ id: second?.id });
  await page.reload();
  await booted(page);
  await expect.poll(() => choice(page).then((c) => c.id)).toBe(second?.id);

  // The remembered microphone is gone: the default opens, and the screen says so in plain words. The choice is kept.
  await page.evaluate(() => (window as unknown as { __sr: Sr }).__sr.kv.set('audioInput', { id: 'a-microphone-that-was-unplugged' }));
  await page.reload();
  await booted(page);
  await page.evaluate(() => (location.hash = '#/settings/audio'));
  await expect(page.getByTestId('mic-picker-note')).toHaveText("The microphone you chose isn't connected. Using your default microphone for now.");
  await expect(page.getByRole('combobox', { name: 'Microphone' })).toHaveValue('');
  const route = await routeKey(page);
  expect(route).toBe(firstRoute);
  expect(await choice(page)).toEqual({ id: 'a-microphone-that-was-unplugged', fellBack: true });
  expect(await stored(page)).toEqual({ id: 'a-microphone-that-was-unplugged' });
  expect(errors).toEqual([]);
});
