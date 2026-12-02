// The calibration card on its story page: each step of the run frozen mid-way, on a desktop and a phone, light theme.
// What the screenshots show is also asserted: the step playing is the highlighted one, a click is pulsing, the live
// region holds one line, and under reduced motion the pulse is a static highlight. Skipped unless E2E_CALIBRATE_SHOTS=1.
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
const SCENES = ['idle', 'quick', 'timing', 'template', 'pitch', 'count-in', 'confirm', 'result'] as const;

const open = async (page: Page, scene: string, extra = ''): Promise<void> => {
  await page.goto(`${PAGE}?scene=${scene}&native=1&mic=${encodeURIComponent('MacBook Pro Microphone')}${extra}`);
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
          await expect(page.locator('.ob-stage-title')).toHaveText('Check the sound delay');
          await expect(page.getByTestId('cal-io').locator('dt')).toHaveText(['Sound comes out of', 'Sound comes in from']);
          await expect(page.getByTestId('cal-mic')).toHaveText('MacBook Pro Microphone');
          await expect(page.getByRole('button')).toHaveText(['Start calibration']);
        } else if (scene === 'result') {
          await expect(page.getByTestId('cal-result')).toContainText('Delay measured: 42 ms');
          await expect(page.getByText('When you sing or play, can you still hear the click?')).toBeVisible();
          await expect(page.getByRole('button', { name: 'Yes, I can hear it' })).toBeVisible();
          await expect(page.getByRole('button', { name: 'No, it gets drowned out' })).toBeVisible();
        } else {
          await expect(page.locator('.cal-stage-row[aria-current="step"]')).toHaveAttribute('data-stage', scene);
          await expect(page.getByTestId('cal-now')).toContainText(' · ');
          await expect(page.locator('[role="status"]')).toHaveCount(1);
        }
        await page.screenshot({ path: join(OUT, `${scene}-${look.name}-light.png`), fullPage: true });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'no horizontal scroll').toBeLessThanOrEqual(0);
      });
    }

    test('play along on headphones', async ({ page }) => {
      await page.goto(`${PAGE}?scene=play-along`);
      await expect(page.locator('.cal-stage-row[aria-current="step"]')).toHaveAttribute('data-stage', 'play-along');
      await page.screenshot({ path: join(OUT, `play-along-${look.name}-light.png`), fullPage: true });
    });
  });
}

test.describe('reduced motion', () => {
  test.use({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  test('a click that is sounding is a static highlight, and the native step has no animation', async ({ page }) => {
    await open(page, 'template');
    const ring = await page.locator('.cal-stage-row[data-stage="template"] .cal-mark[data-state="sounding"]').first().evaluate((el) => {
      const s = getComputedStyle(el, '::before');
      return { duration: s.animationDuration, fill: getComputedStyle(el).backgroundColor };
    });
    expect(ring.duration).toBe('0s');
    expect(ring.fill).not.toBe('rgba(0, 0, 0, 0)');
    await open(page, 'quick');
    const num = await page.locator('.cal-stage-row[data-stage="quick"] .cal-stage-num').evaluate((el) => getComputedStyle(el).animationDuration);
    expect(num).toBe('0s');
    await expect(page.locator('.cal-stage-row[data-stage="quick"]')).toHaveAttribute('data-status', 'now');
  });
});
