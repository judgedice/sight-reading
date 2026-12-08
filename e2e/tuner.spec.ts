// The Tuner icon (in the app bar, or floating on a screen without one), in Chromium against the production build. Chromium's fake microphone plays a held
// synthetic note at concert A3 (e2e/pitch-needle/voice.ts); an alto sax reads it as written F♯4, with the concert
// note as secondary text. The microphone is open only while the panel is.
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { seedBaritone, writeVoiceWav } from './pitch-needle/voice.ts';

const WAV = join(process.cwd(), 'test-results', 'tuner-e2e', 'note.wav');
const A3 = 57;
writeVoiceWav(WAV, { midi: A3, centreCents: 0 });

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

test('the Tuner shows the written note for an alto sax and closes on Escape', async ({ page }) => {
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  const button = page.getByRole('button', { name: 'Tuner' });
  await expect(button).toBeVisible({ timeout: 15_000 });
  await button.click();
  const panel = page.getByTestId('tuner-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('tuner-note')).toHaveText('F♯4', { timeout: 15_000 });
  await expect(page.getByTestId('tuner-concert')).toHaveText('Sounds as A3');
  await expect(page.getByTestId('tuner-state')).toContainText('F♯4');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
});

test('the Tuner is an icon with a name and a tooltip, and works from the floating cluster on a screen without the bar', async ({ page }) => {
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  const button = page.getByRole('button', { name: 'Tuner' });
  await expect(button).toBeVisible({ timeout: 15_000 });
  await expect(button).toHaveAttribute('title', 'Tuner');
  await expect(button).toHaveText('');
  await expect(page.locator('.app-bar').getByRole('button', { name: 'Tuner' })).toHaveCount(1);

  // Match a note has no app bar. The icon is still there, and the panel opens from it.
  await page.evaluate(() => (location.hash = '#/match'));
  await expect(page.getByTestId('screen-match')).toBeVisible();
  await expect(page.locator('.app-bar')).toHaveCount(0);
  await expect(button).toBeVisible();
  await expect(page.getByTestId('app-tools')).toHaveClass(/app-tools-float/);
  await button.click();
  const panel = page.getByTestId('tuner-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('tuner-note')).toHaveText('F♯4', { timeout: 15_000 });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
});

test('the microphone is open only while the Tuner is: a second press closes it and lets go of the device', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __streams: MediaStream[] };
    w.__streams = [];
    const md = navigator.mediaDevices;
    const real = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => {
      const stream = await real(c);
      w.__streams.push(stream);
      return stream;
    };
  });
  const liveTracks = (): Promise<number> =>
    page.evaluate(() => (window as unknown as { __streams: MediaStream[] }).__streams.reduce((n, s) => n + s.getTracks().filter((t) => t.readyState === 'live').length, 0));
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  const button = page.getByRole('button', { name: 'Tuner' });
  await expect(button).toBeVisible({ timeout: 15_000 });
  expect(await liveTracks()).toBe(0);
  await button.click();
  await expect(page.getByTestId('tuner-note')).toHaveText('F♯4', { timeout: 15_000 });
  expect(await liveTracks()).toBeGreaterThan(0);
  await button.click();
  await expect(page.getByTestId('tuner-panel')).toHaveCount(0);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(liveTracks, { timeout: 5_000 }).toBe(0);
});
