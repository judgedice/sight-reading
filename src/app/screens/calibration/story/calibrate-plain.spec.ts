// The calibration card on its story page: idle, the measuring burst frozen mid-way (and playing a second time), the
// failure and the result, on a desktop and a phone, light theme. What the screenshots show is also asserted: one line,
// one bar, no list of steps, the live region holds one line. Skipped unless E2E_CALIBRATE_SHOTS=1.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

test.skip(process.env['E2E_CALIBRATE_SHOTS'] !== '1', 'set E2E_CALIBRATE_SHOTS=1');

const OUT = join(process.cwd(), 'docs', 'screenshots', 'calibrate-plain');
mkdirSync(OUT, { recursive: true });
const PAGE = '/src/app/screens/calibration/story/index.html';
const LOOKS = [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'phone', width: 390, height: 844 },
] as const;
const SCENES = ['idle', 'measuring', 'repeat', 'failed', 'result'] as const;

const open = async (page: Page, scene: string, extra = ''): Promise<void> => {
  await page.goto(`${PAGE}?scene=${scene}&mic=${encodeURIComponent('MacBook Pro Microphone')}${extra}`);
  await expect(page.getByTestId('calibration-card')).toBeVisible();
  await page.waitForTimeout(350);
};

for (const look of LOOKS) {
  test.describe(look.name, () => {
    test.use({ viewport: { width: look.width, height: look.height }, colorScheme: 'light' });

    for (const scene of SCENES) {
      test(`${scene}`, async ({ page }) => {
        await open(page, scene);
        if (scene === 'idle') {
          await expect(page.locator('.ob-stage-title')).toHaveText('Calibrate timing');
          await expect(page.getByTestId('cal-io').locator('dt')).toHaveText(['Sound comes out of', 'Sound comes in from']);
          await expect(page.getByTestId('cal-mic')).toHaveText('MacBook Pro Microphone');
          await expect(page.getByRole('button')).toHaveText(['Start calibration']);
        } else if (scene === 'result') {
          await expect(page.getByTestId('cal-result')).toContainText('Delay measured: 42 ms');
          await expect(page.getByText('When you sing or play, can you still hear the click?')).toBeVisible();
          await expect(page.getByRole('button', { name: 'Yes, I can hear it' })).toBeVisible();
          await expect(page.getByRole('button', { name: 'No, it gets drowned out' })).toBeVisible();
          // The click preview is gone from the result too (owner, 2026-12-03).
          await expect(page.getByRole('button', { name: /hear the click/i })).toHaveCount(0);
        } else if (scene === 'failed') {
          await expect(page.getByTestId('cal-fail')).toHaveText('We heard 2 of 10 clicks, not enough to time them.');
          await expect(page.getByRole('button', { name: 'Play along' })).toBeVisible();
        } else {
          // One line, one bar; the second burst shows the same line with the bar started again.
          await expect(page.getByTestId('cal-pass').locator('p')).toHaveText('Measuring. Stay quiet until it ends.');
          await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', scene === 'repeat' ? '23' : '38');
          await expect(page.getByTestId('cal-now')).toHaveText('Measuring. Stay quiet until it ends.');
          await expect(page.locator('[role="status"]')).toHaveCount(1);
        }
        await expect(page.locator('.cal-stages, .cal-stage-row, [data-stage]')).toHaveCount(0);
        await expect(page.getByTestId('calibration-card')).not.toContainText(/ of \d+ ·|Test tone|Double-checking|Your click sound|Quick check|Final check/);
        await page.screenshot({ path: join(OUT, `${scene}-${look.name}-light.png`), fullPage: true });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'no horizontal scroll').toBeLessThanOrEqual(0);
      });
    }

    test('idle with two microphones: a select in the "Sound comes in from" row', async ({ page }) => {
      await open(page, 'idle', `&mics=${encodeURIComponent('MacBook Pro Microphone|USB Audio Interface')}`);
      const select = page.getByTestId('cal-mic').getByRole('combobox', { name: 'Sound comes in from' });
      await expect(select).toBeVisible();
      expect(await select.locator('option').allInnerTexts()).toEqual(['Your default microphone', 'MacBook Pro Microphone', 'USB Audio Interface']);
      expect((await select.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
      await page.screenshot({ path: join(OUT, `idle-two-microphones-${look.name}-light.png`), fullPage: true });
    });

    test('idle when the microphone chosen earlier is not connected: one plain line, the default is shown', async ({ page }) => {
      await open(page, 'idle', `&mics=${encodeURIComponent('MacBook Pro Microphone|USB Audio Interface')}&micGone=1`);
      await expect(page.getByTestId('mic-picker-note')).toHaveText("The microphone you chose isn't connected. Using your default microphone for now.");
      await page.screenshot({ path: join(OUT, `idle-microphone-gone-${look.name}-light.png`), fullPage: true });
    });

    test('play along on headphones', async ({ page }) => {
      await page.goto(`${PAGE}?scene=play-along`);
      await expect(page.getByTestId('cal-pass').locator('p')).toHaveText('Measuring. Play or sing one short note on each click.');
      await expect(page.getByTestId('cal-dots').locator('.cal-dot[data-state="sounding"]')).toHaveCount(1);
      await page.screenshot({ path: join(OUT, `play-along-${look.name}-light.png`), fullPage: true });
    });
  });
}

test.describe('reduced motion', () => {
  test.use({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  test('the bar does not animate', async ({ page }) => {
    await open(page, 'measuring');
    const fill = await page.locator('.cal-pass-fill').evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(fill).toBe('0s');
  });
});
