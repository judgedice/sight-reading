// Home screenshots and control counts (docs/screenshots/home-simple/): difficulty 1 (simple scales), 2 (harder scales)
// and 3 (sight reading), "Skip scales" pressed at 1 and at 2, timing calibrated and not, at 1440 x 900 and 390 x 844,
// light theme (R89, R90, R91). Not part of the default run:
//   E2E_HOME_SHOTS=1 pnpm exec playwright test e2e/home-shots.spec.ts --project=chromium --trace off
// Set E2E_SHOTS_OUT to write elsewhere (the before-and-after counts used it).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { LOOP_T0_SEC, raiseDifficulty, storeCalibration } from './loop/flow.ts';
import { writeToneWav } from './loop/trail.ts';

test.skip(process.env['E2E_HOME_SHOTS'] !== '1', 'set E2E_HOME_SHOTS=1');

const WAV = join(process.cwd(), 'test-results', 'home-shots', 'g3.wav');
writeToneWav(WAV, 55, 60);
const OUT = process.env['E2E_SHOTS_OUT'] ?? join(process.cwd(), 'docs', 'screenshots', 'home-simple');
mkdirSync(OUT, { recursive: true });

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({
  launchOptions: {
    executablePath,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${WAV}`],
  },
});
test.describe.configure({ mode: 'serial' });

const LOOKS = [
  { name: 'desktop', width: 1440, height: 900, mobile: false },
  { name: 'phone', width: 390, height: 844, mobile: true },
];

async function open(browser: Browser, look: (typeof LOOKS)[number]): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: look.width, height: look.height },
    deviceScaleFactor: 1,
    isMobile: look.mobile,
    hasTouch: look.mobile,
    colorScheme: 'light',
    permissions: ['microphone'],
    baseURL: test.info().project.use.baseURL ?? 'http://localhost:4173/',
  });
  return context.newPage();
}

/** Visible controls inside Home: buttons, links, inputs, radios, checkboxes, sliders (the app's own tab bar is outside). */
async function countControls(page: Page): Promise<{ total: number; names: string[] }> {
  return page.getByTestId('screen-home').evaluate((root) => {
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="radio"], [role="checkbox"], [role="switch"], [role="slider"], [role="spinbutton"], [role="button"]';
    const seen = new Set<Element>();
    const names: string[] = [];
    for (const el of Array.from(root.querySelectorAll(sel))) {
      if (el.closest('[aria-hidden="true"]') && !el.matches('[role="radio"]')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      // A radio input and its labelled wrapper count once.
      const wrapper = el.closest('[role="radio"]');
      if (wrapper && wrapper !== el) continue;
      if (seen.has(el)) continue;
      seen.add(el);
      names.push((el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40));
    }
    return { total: names.length, names };
  });
}

for (const look of LOOKS) {
  test(`Home shots and counts, ${look.name}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await open(browser, look);
    const results: string[] = [];
    const counts: Record<string, { total: number; controls: string[] }> = {};
    const shot = async (name: string): Promise<void> => {
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(OUT, `${name}-${look.name}.png`), fullPage: false });
      const c = await countControls(page);
      results.push(`${name} ${look.name}: ${c.total} controls`);
      counts[`${name}-${look.name}`] = { total: c.total, controls: c.names };
    };
    await page.goto(`./?testClock=1&testClockSec=${LOOP_T0_SEC}`);
    // The setup wizard as the round 3 shots walk it: the fake microphone sings, so Hear you passes and Timing falls back.
    await expect(page.getByTestId('screen-welcome')).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Get started' }).click();
    await page.getByRole('radio', { name: /^Tenor voice/ }).check();
    await page.getByRole('button', { name: 'Next: sound check' }).click();
    await page.getByRole('button', { name: 'Allow microphone' }).click();
    await expect(page.getByText('We hear you clearly.')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByTestId('calibration-card')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(page.getByTestId('ob-ready')).toBeVisible();
    await page.getByRole('button', { name: 'Go to Learn' }).click();
    await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
    await shot('difficulty-1-not-calibrated');
    // R91: "Skip scales" goes straight to the next difficulty, with nothing to confirm. From 1 to 2 (harder scales)...
    const home = page.getByTestId('screen-home');
    await expect(home.getByTestId('difficulty-name').or(home.locator('[data-chip="difficulty"] .home-chip-value'))).toHaveText('1 Simple scales');
    await home.getByRole('button', { name: 'Skip scales' }).click();
    await expect(home.getByTestId('difficulty-name').or(home.locator('[data-chip="difficulty"] .home-chip-value'))).toHaveText('2 Harder scales');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await shot('difficulty-2-after-skip-scales');
    // ...and from 2 to 3 (sight reading), where the control is gone.
    await home.getByRole('button', { name: 'Skip scales' }).click();
    await expect(home.getByTestId('difficulty-name').or(home.locator('[data-chip="difficulty"] .home-chip-value'))).toHaveText('3 Sight reading');
    await expect(home.getByRole('button', { name: 'Skip scales' })).toHaveCount(0);
    await shot('difficulty-3-after-skip-scales');
    // Difficulty 3 with every option shown: Practice (before R90) or "Keep my score" unticked (after).
    const untick = async (): Promise<void> => {
      const keep = page.getByTestId('screen-home').getByRole('checkbox', { name: /Keep my score/ });
      if ((await keep.count()) > 0) {
        if (await keep.isChecked()) await keep.uncheck();
      } else {
        await page.getByTestId('screen-home').locator('[data-setup-row="mode"]').getByRole('radio', { name: 'Practice' }).click();
      }
    };
    await raiseDifficulty(page, 3);
    await untick();
    await shot('difficulty-3-not-calibrated');
    await storeCalibration(page);
    // The status is a check once the stored timing check has loaded (after R90); before it, the pill said so in words.
    await expect(page.getByTestId('timing-ok').or(page.getByTestId('cal-status'))).toBeVisible({ timeout: 20_000 });
    await untick();
    await shot('difficulty-3-calibrated');
    // Difficulty 2, harder scales (R91), timing calibrated and the score kept.
    await raiseDifficulty(page, 2);
    await expect(page.getByTestId('timing-ok').or(page.getByTestId('cal-status'))).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('screen-home').getByRole('checkbox', { name: /Keep my score/ }).check();
    await shot('difficulty-2-calibrated');
    await raiseDifficulty(page, 1);
    await expect(page.getByTestId('timing-ok').or(page.getByTestId('cal-status'))).toBeVisible({ timeout: 20_000 });
    // The owner's flow at difficulty 1: timing calibrated, the score kept (a tick; before R90 the Ranked segment).
    const keep = page.getByTestId('screen-home').getByRole('checkbox', { name: /Keep my score/ });
    if ((await keep.count()) > 0) await keep.check();
    else await page.getByTestId('screen-home').locator('[data-setup-row="mode"]').getByRole('radio', { name: 'Ranked' }).click();
    await shot('difficulty-1-calibrated');
    writeFileSync(join(OUT, `counts-${look.name}.json`), JSON.stringify(counts, null, 2));
    expect(results.length).toBe(7);
    await page.context().close();
  });
}
