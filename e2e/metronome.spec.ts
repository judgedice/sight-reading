// The Metronome in the app bar, in Chromium against the production build: it opens, starts, keeps running when the
// panel closes (the button says so), and Escape closes the panel without stopping it.
import { expect, test } from '@playwright/test';
import { seedBaritone } from './pitch-needle/voice.ts';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({ launchOptions: { executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] } });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
});

test('the Metronome starts, pulses beat one, keeps running with the panel closed, and stops', async ({ page }) => {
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
  await expect(button).toHaveAttribute('data-running', 'true');
  await expect(button).toHaveAccessibleName(/running at 81/);
  await button.click();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('metronome-status')).toHaveText('Stopped');
  await expect(button).toHaveAttribute('data-running', 'false');
});
