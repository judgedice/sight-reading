// The Metronome and Tuner icons, in Chromium against the production build. The Metronome's window opens from its icon,
// starts the click, and closing the window (Escape, the close button, the icon) stops it; reopened, it shows Stopped
// with the last settings. The icons are on every screen, the window and the click go with you from screen to screen
// while the window is open, and a try disables the icons, closes the window and stops the click.
import { expect, test } from '@playwright/test';
import { onboard, setupAndStart, watchErrors } from './loop/flow.ts';
import { seedBaritone } from './pitch-needle/voice.ts';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({ launchOptions: { executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] } });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
});

test('the Metronome starts, pulses beat one, and stops when its window closes, reopening stopped with the last settings', async ({ page }) => {
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  const button = page.getByRole('button', { name: 'Metronome' });
  await expect(button).toBeVisible({ timeout: 15_000 });
  await button.click();
  const panel = page.getByTestId('metronome-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('metronome-bpm')).toHaveValue('80');
  await page.getByRole('button', { name: 'Faster by one' }).click();
  await expect(page.getByTestId('metronome-bpm')).toHaveValue('81');
  await page.getByTestId('metronome-toggle').click();
  await expect(page.getByTestId('metronome-status')).toContainText('Running at 81');
  // The beat indicator moves on with the audio clock: beat one lights, then the others.
  await expect(page.getByTestId('metronome-dot-1')).toHaveAttribute('data-on', 'true', { timeout: 5_000 });
  await expect(page.getByTestId('metronome-dot-2')).toHaveAttribute('data-on', 'true', { timeout: 5_000 });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
  // The click went with the window: the icon has no running state, and reopening shows it stopped, tempo kept.
  await expect(button).toHaveAccessibleName('Metronome');
  await button.click();
  await expect(page.getByTestId('metronome-panel')).toHaveAttribute('data-running', 'false');
  await expect(page.getByTestId('metronome-status')).toHaveText('Stopped');
  await expect(page.getByTestId('metronome-bpm')).toHaveValue('81');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('metronome-status')).toContainText('Running at 81');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('metronome-status')).toHaveText('Stopped');
});

test('the icons sit in the bar on Home and in a fixed cluster on a screen without the bar, with names and tooltips', async ({ page }) => {
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  const tools = page.getByTestId('app-tools');
  await expect(tools).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.app-bar').getByTestId('app-tools')).toHaveCount(1);
  await expect(tools.getByRole('button', { name: 'Tuner' })).toHaveAttribute('title', 'Tuner');
  await expect(tools.getByRole('button', { name: 'Metronome' })).toHaveAttribute('title', 'Metronome');
  // The icons are small buttons with a glyph, not a text pill.
  await expect(tools.getByRole('button', { name: 'Metronome' })).toHaveText('');
  const barBox = (await tools.boundingBox())!;
  expect(barBox.x + barBox.width).toBeLessThan(1280);

  // Match a note has no app bar: the cluster floats at the top right, clear of the screen's own bar.
  await page.evaluate(() => (location.hash = '#/match'));
  await expect(page.getByTestId('screen-match')).toBeVisible();
  await expect(page.locator('.app-bar')).toHaveCount(0);
  await expect(tools).toBeVisible();
  await expect(tools).toHaveClass(/app-tools-float/);
  const box = (await tools.boundingBox())!;
  expect(box.y).toBeLessThan(64);
  expect(box.x + box.width).toBeLessThanOrEqual(1280);
  const progress = (await page.getByTestId('match-progress').boundingBox())!;
  expect(progress.x + progress.width).toBeLessThanOrEqual(box.x);
});

test('the click keeps running, and the window stays open, from screen to screen while it is open, with the bar or without', async ({ page }) => {
  const errors = watchErrors(page);
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  const button = page.getByRole('button', { name: /^Metronome/ });
  await expect(button).toBeVisible({ timeout: 15_000 });
  await button.click();
  const win = page.getByTestId('metronome-window');
  await expect(win).toBeVisible();
  await expect(win.getByRole('heading', { name: 'Metronome' })).toBeVisible();
  await page.getByTestId('metronome-toggle').click();
  await expect(page.getByTestId('metronome-panel')).toHaveAttribute('data-running', 'true');

  // Not modal: no scrim, and the screen beneath still takes clicks while the window is open.
  await expect(page.getByTestId('modal-scrim')).toHaveCount(0);
  await page.getByTestId('progress-bubble').click();
  await expect(page).toHaveURL(/#\/progress$/);
  await expect(win).toBeVisible();

  // To a screen with no app bar: still running, the window still open, the icon still there.
  await page.evaluate(() => (location.hash = '#/match'));
  await expect(page.getByTestId('screen-match')).toBeVisible();
  await expect(page.locator('.app-bar')).toHaveCount(0);
  await expect(win).toBeVisible();
  await expect(page.getByTestId('metronome-status')).toContainText('Running at 80');
  await expect(page.getByTestId('metronome-dot-1')).toHaveAttribute('data-on', 'true', { timeout: 5_000 });
  await expect(page.getByTestId('metronome-dot-2')).toHaveAttribute('data-on', 'true', { timeout: 5_000 });

  // Closed from here, it stays closed on the next screen, and the click stopped with it; the icon opens it again, stopped.
  await win.getByRole('button', { name: 'Close' }).click();
  await expect(win).toBeHidden();
  await expect(button).toBeFocused();
  await page.evaluate(() => (location.hash = '#/'));
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect(win).toBeHidden();
  await button.click();
  await expect(win).toBeVisible();
  await expect(page.getByTestId('metronome-status')).toHaveText('Stopped');
  await page.keyboard.press('Escape');
  await expect(win).toBeHidden();
  expect(errors).toEqual([]);
});

test('a try disables both icons with the reason, closes the window, stops the click, and nothing comes back by itself', async ({ page }) => {
  test.setTimeout(120_000);
  await onboard(page, 'decline');
  const tools = page.getByTestId('app-tools');
  const metro = tools.getByRole('button', { name: /^Metronome/ });
  const tuner = tools.getByRole('button', { name: /^Tuner/ });
  const win = page.getByTestId('metronome-window');
  await expect(metro).toBeVisible({ timeout: 15_000 });
  await metro.click();
  await page.getByTestId('metronome-toggle').click();
  await expect(page.getByTestId('metronome-panel')).toHaveAttribute('data-running', 'true');

  // The window is open and running as the player leaves Home for the read-through, which has no app bar and is not a try.
  await setupAndStart(page);
  await expect(page.locator('.app-bar')).toHaveCount(0);
  await expect(win).toBeVisible();
  await expect(page.getByTestId('metronome-panel')).toHaveAttribute('data-running', 'true');
  await expect(tuner).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Show the music' }).click();
  await expect(page.getByTestId('screen-practice.scan')).toHaveAttribute('data-state', 'scanning');
  await expect(win).toBeVisible();
  await page.getByRole('button', { name: 'Start playing' }).click();

  await expect(page.getByTestId('screen-practice.play')).toBeVisible({ timeout: 15_000 });
  await expect(metro).toBeVisible();
  await expect(tuner).toBeVisible();
  for (const [b, tool] of [[metro, 'Metronome'], [tuner, 'Tuner']] as const) {
    await expect(b).toBeDisabled();
    await expect(b).toHaveAccessibleName(`${tool}: not available during a try`);
    await expect(b).toHaveAttribute('title', `${tool}: not available during a try`);
  }
  await expect(win).toHaveCount(0);
  // The icons sit clear of the take's toolbar.
  const t = (await tools.boundingBox())!;
  const right = (await page.locator('.perform-right').boundingBox())!;
  expect(right.x + right.width).toBeLessThanOrEqual(t.x + 1);

  // Stop the try: the icons come back, the click does not.
  await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByTestId('screen-practice.results')).toBeVisible({ timeout: 15_000 });
  await expect(metro).toBeEnabled();
  await expect(tuner).toBeEnabled();
  await metro.click();
  await expect(page.getByTestId('metronome-status')).toHaveText('Stopped');
});

test('the window is small, rests clear of Start playing, is dragged by its title bar, stays inside the screen and is remembered', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await onboard(page, 'decline');
  await expect(page.getByRole('button', { name: /^Metronome/ })).toBeVisible({ timeout: 15_000 });
  await setupAndStart(page);
  await page.getByRole('button', { name: 'Show the music' }).click();
  await expect(page.getByTestId('screen-practice.scan')).toHaveAttribute('data-state', 'scanning');
  await page.getByRole('button', { name: /^Metronome/ }).click();
  const win = page.getByTestId('metronome-window');
  await expect(win).toBeVisible();
  const box = (await win.boundingBox())!;
  expect(box.height).toBeLessThan(240);
  // Start playing is the main action: the window does not cover it.
  const start = (await page.getByRole('button', { name: 'Start playing' }).boundingBox())!;
  const overlaps = !(box.x + box.width <= start.x || start.x + start.width <= box.x || box.y + box.height <= start.y || start.y + start.height <= box.y);
  expect(overlaps).toBe(false);

  // Drag by the title bar with the mouse; the window follows.
  const handle = (await page.getByTestId('metronome-handle').boundingBox())!;
  await page.mouse.move(handle.x + 40, handle.y + 15);
  await page.mouse.down();
  await page.mouse.move(handle.x - 300, handle.y - 250, { steps: 6 });
  await page.mouse.up();
  const moved = (await win.boundingBox())!;
  expect(moved.x).toBeLessThan(box.x - 250);
  expect(moved.y).toBeLessThan(box.y - 200);
  // Dragged off the screen, it stops at the edge.
  await page.mouse.move(moved.x + 40, moved.y + 15);
  await page.mouse.down();
  await page.mouse.move(5000, 5000, { steps: 4 });
  await page.mouse.up();
  const edge = (await win.boundingBox())!;
  expect(edge.x + edge.width).toBeLessThanOrEqual(1280);
  expect(edge.y + edge.height).toBeLessThanOrEqual(800);
  expect(edge.x).toBeGreaterThan(1280 - edge.width - 20);

  // Remembered across a reload.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Metronome/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /^Metronome/ }).click();
  const again = (await page.getByTestId('metronome-window').boundingBox())!;
  expect(Math.abs(again.x - edge.x)).toBeLessThan(2);
  expect(Math.abs(again.y - edge.y)).toBeLessThan(2);
});
