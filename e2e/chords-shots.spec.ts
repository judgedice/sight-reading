// Screenshots of Guitar chords into docs/screenshots/guitar-chords/: desktop (1440 x 900) and phone (390 x 844), light and
// dark. Typed or generated content only. Off by default:  E2E_CHORDS_SHOTS=1 pnpm exec playwright test e2e/chords-shots.spec.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { generatedPage } from './chords-fixture.ts';
import { walkWizard } from './loop/flow.ts';

test.skip(process.env['E2E_CHORDS_SHOTS'] !== '1', 'set E2E_CHORDS_SHOTS=1 to take the screenshots');

const OUT = join(process.cwd(), 'docs', 'screenshots', 'guitar-chords');
const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
} as const;

async function typeChart(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await page.getByLabel('Chart title').fill('Typed progression');
  await page.getByLabel('Chords in order').fill('Eø A7 | C-7 F7 | F-7 B♭7 | E♭Δ\nEm7b5 A7 | Cm7 F7 | Fm7 Bb7 | Ebmaj7 Ebmaj7');
  await page.getByRole('button', { name: 'Add these chords' }).click();
  await expect(page.getByTestId('chord-row')).toHaveCount(15);
}

for (const [sizeName, size] of Object.entries(SIZES)) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${sizeName} ${scheme}`, async ({ browser }) => {
      test.setTimeout(180_000);
      mkdirSync(OUT, { recursive: true });
      const generated = await generatedPage(browser, 1);
      const context = await browser.newContext({ ...size, colorScheme: scheme, deviceScaleFactor: sizeName === 'phone' ? 2 : 1 });
      const page = await context.newPage();
      const shot = (name: string, full = false): Promise<Buffer> => page.screenshot({ path: join(OUT, `${sizeName}-${scheme}-${name}.png`), fullPage: full });
      await page.goto('./');
      await walkWizard(page, { mic: 'decline' });
      await page.goto('./#/charts');

      // A typed chart, bars known, for the Chart view.
      await typeChart(page);

      // The player panel, with a stubbed frame (no request leaves the machine): a plain dark picture stands for the video.
      await page.route(/^https:\/\/www\.youtube-nocookie\.com\//, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>stub</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#1c1c1f;color:#d8d4c8;font:600 14px sans-serif"><div>Stubbed player</div><script>parent.postMessage(JSON.stringify({ event: 'onReady' }), '*')</script></body>`,
        }),
      );
      await page.getByTestId('chord-video').first().click();
      await page.getByTestId('clip-accept').click();
      await expect(page.getByTestId('clip-panel')).toHaveAttribute('data-phase', 'ready');
      await page.waitForTimeout(400);
      await shot('player');
      await page.getByTestId('clip-close').click();
      await page.getByRole('radio', { name: 'Chart' }).check({ force: true });
      await expect(page.getByTestId('chart-cell')).toHaveCount(8);
      await page.waitForTimeout(300);
      await shot('chart', true);

      // A generated page, read on the device.
      await page.goto('./#/charts');
      await page.getByTestId('chords-file').setInputFiles(generated.path);
      await expect(page.getByTestId('page-box').first()).toBeVisible({ timeout: 90_000 });
      await page.getByTestId('chord-row').nth(1).getByRole('button', { name: /Other shapes/ }).click();
      await page.getByTestId('chord-row').nth(1).getByRole('button', { name: /Edit chord/ }).focus();
      await page.waitForTimeout(300);
      await shot('page', sizeName === 'phone');

      await page.goto('./#/charts');
      await expect(page.getByTestId('chords-saved').getByRole('link')).toHaveCount(2);
      await page.waitForTimeout(300);
      await shot('list', true);

      // The editor and the Chart view of the generated page, for the review.
      await page.getByTestId('chords-saved').getByRole('link').first().click();
      await page.getByTestId('page-box').first().click();
      await page.getByRole('dialog').getByLabel('Chord symbol').fill('Xm7');
      await page.waitForTimeout(300);
      await shot('editor');
      await context.close();
    });
  }
}
