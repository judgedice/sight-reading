// The round 3 setup wizard and navigation (docs/redesign/round3/01-ux-review.md §3 to §6; PLAN R74 to R80) in Chromium
// against the production build, in the default `pnpm test:e2e` (chromium project only). Chromium's fake microphone
// sings a steady G3, so "Hear you" can hear a voice; it cannot hear the timing clicks, so Timing is skipped and every
// try stays practice until calibrated, which is what the honesty checks need.
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeSeriousViolations } from './design/helpers.ts';
import { LOOP_T0_SEC, chooseOutput, setDifficulty, startFromReadyThenHome, watchErrors } from './loop/flow.ts';
import { writeToneWav } from './loop/trail.ts';

const WAV = join(process.cwd(), 'test-results', 'wizard-e2e', 'g3.wav');
// The browser reads the file when a stream opens; it must exist before the browser starts.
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

const footerButtons = (page: Page) => page.getByTestId('wizard-footer').last().getByRole('button');

/** The footer's primary is always the rightmost button (01-ux-review §3.1). */
async function expectPrimaryRightmost(page: Page, primary: string): Promise<void> {
  const buttons = footerButtons(page);
  const n = await buttons.count();
  const boxes = await Promise.all(Array.from({ length: n }, (_, i) => buttons.nth(i).boundingBox()));
  const rights = boxes.map((b) => (b ? b.x + b.width : 0));
  const names = await buttons.allInnerTexts();
  const best = rights.indexOf(Math.max(...rights));
  expect(names[best]?.trim()).toBe(primary);
}

async function stepperSays(page: Page, n: number, name: string): Promise<void> {
  const nav = page.locator('nav.ob-stepper').first();
  await expect(nav).toHaveAttribute('aria-label', `Setup, step ${n} of 3: ${name}`);
  await expect(nav.locator('[aria-current="step"]')).toContainText(name);
  await expect(page.getByText(`Step ${n} of 3`, { exact: true })).toBeVisible();
}

test('the wizard: three named steps, a fixed footer, Hear you hears a voice, skips, and "Start my first scale" opens a difficulty 1 scale in practice', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto(`./?testClock=1&testClockSec=${LOOP_T0_SEC}`);
  await expect(page.getByTestId('screen-welcome')).toBeVisible({ timeout: 60_000 });
  // Welcome is not counted.
  await expect(page.getByText(/Step \d of 3/)).toHaveCount(0);
  await expect(page.getByText("Three short steps: your instrument, a sound check, and you're ready.")).toBeVisible();
  expect(await axeSeriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Get started' }).click();

  // 1. Instrument: nothing preselected, Next waits for a card.
  await stepperSays(page, 1, 'Instrument');
  await expect(page.locator('[role="radio"][aria-checked="true"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next: sound check' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('radio', { name: /^Baritone voice/ }).check();
  await expect(page.getByTestId('ob-start-line')).toHaveText("You'll start with C3 to C4. That's difficulty 1, the simplest. The range grows as you move up.");
  await expectPrimaryRightmost(page, 'Next: sound check');
  expect(await axeSeriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Next: sound check' }).click();

  // 2. Sound check, Microphone.
  await stepperSays(page, 2, 'Sound check');
  await expect(page.getByTestId('ob-mic')).toBeVisible();
  // The devices are chosen here, before anything is measured.
  await expect(page.getByTestId('ob-devices').getByRole('combobox', { name: 'Sound comes out of' })).toBeVisible();
  await expectPrimaryRightmost(page, 'Allow microphone');
  expect(await axeSeriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Allow microphone' }).click();
  // Hear you opens in the same screen; the stage list ticks the microphone.
  await expect(page.getByTestId('ob-hear')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="ob-stages"] [data-stage="mic"]')).toHaveAttribute('data-status', 'done');
  await expect(page.getByRole('button', { name: 'Skip this check' })).toBeVisible();
  // The fake microphone sings G3: the name appears, holds still, and Next opens after about a second.
  await expect(page.getByTestId('ob-heard-note')).toHaveText('G3', { timeout: 20_000 });
  await expect(page.getByText('We hear you clearly.')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Next', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
  expect(await axeSeriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Next', exact: true }).click();

  // Timing: skip it. The footer says what it costs.
  await expect(page.getByTestId('calibration-card')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('If you skip, your tries are practice until you run it.')).toBeVisible();
  await expect(page.getByTestId('cal-once')).toContainText('only do this once');
  await expect(page.getByTestId('cal-io')).toHaveCount(0);
  await expectPrimaryRightmost(page, 'Start calibration');
  expect(await axeSeriousViolations(page)).toEqual([]);

  // A reload mid sound check resumes there (at the Microphone stage: the browser is asked again).
  await page.reload();
  await expect(page.getByTestId('screen-welcome')).toBeVisible({ timeout: 60_000 });
  await stepperSays(page, 2, 'Sound check');
  await expect(page.getByTestId('ob-mic')).toBeVisible();
  await page.getByRole('button', { name: 'Allow microphone' }).click();
  // Hear you was heard before the reload: Allow goes straight on to Timing.
  await expect(page.getByTestId('calibration-card')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Skip for now' }).click();

  // 3. Ready.
  await stepperSays(page, 3, 'Ready');
  // Ready is one large check and one action (owner request 2026-12-11): nothing technical, no table.
  const ready = page.getByTestId('ob-ready');
  await expect(ready.getByTestId('ob-ready-check')).toBeVisible();
  await expect(ready.locator('[data-row], table, li, button')).toHaveCount(0);
  await expect(ready).not.toContainText(/difficulty|XP|\bms\b/i);
  await expect(page.getByTestId('mode-pill')).toHaveCount(0);
  // R91, the owner: difficulty 1 is simple scales, and the first try after setup is a scale.
  await expect(page.getByRole('button', { name: 'Start my first piece' })).toHaveCount(0);
  await expectPrimaryRightmost(page, 'Start my first scale');
  expect(await axeSeriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Start my first scale' }).click();

  // A difficulty 1 scale, straight on its read-through (a scale has no cover), in Practice: the baritone's first scale.
  const scan = page.getByTestId('screen-practice.scan');
  await expect(scan).toHaveAttribute('data-state', 'scanning', { timeout: 30_000 });
  await expect(page.getByTestId('scan-cover')).toHaveCount(0);
  await expect(page.getByTestId('scan-scale-chip')).toHaveText('Scale: Five-note scale in C major');
  await expect(scan).toHaveAttribute('data-mode', 'practice');
  const first = await page.evaluate(() => {
    const s = (window as unknown as { __sr: { session: { prepared: { excerptId: string; levelServed: number } | null } } }).__sr.session;
    return s.prepared && { excerptId: s.prepared.excerptId, levelServed: s.prepared.levelServed };
  });
  expect(first).toEqual({ excerptId: 'scale:voice-baritone:five-note-c', levelServed: 1 });
  expect(errors).toEqual([]);
});

test('skips: "Not now" leaves the microphone off and Ready says what that means', async ({ page }) => {
  await page.goto(`./?testClock=1&testClockSec=${LOOP_T0_SEC}`);
  await expect(page.getByTestId('screen-welcome')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('radio', { name: /Flute/ }).check();
  await page.getByRole('button', { name: 'Next: sound check' }).click();
  await page.getByRole('button', { name: 'Not now' }).click();
  const ready = page.getByTestId('ob-ready');
  await expect(ready.getByTestId('ob-ready-mic-off')).toContainText('The microphone is off.');
  await expect(ready).not.toContainText(/score|rank|graded|timed|XP/i);
  await startFromReadyThenHome(page);
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
});

test('Home: the tab is Home, headphones without calibration never keep the score, and Calibrate has Back to where it came from', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`./?testClock=1&testClockSec=${LOOP_T0_SEC}`);
  await expect(page.getByTestId('screen-welcome')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('radio', { name: /Flute/ }).check();
  await page.getByRole('button', { name: 'Next: sound check' }).click();
  await page.getByRole('button', { name: 'Allow microphone' }).click();
  await page.getByRole('button', { name: 'Skip this check' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await startFromReadyThenHome(page);
  const home = page.getByTestId('screen-home');
  await expect(home).toBeVisible({ timeout: 15_000 });

  // R78: the tab and the title are Home; Practice is a mode only.
  await expect(page.getByRole('heading', { level: 1, name: 'Learn' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Learn' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Practice', exact: true })).toHaveCount(0);
  await expect(home.getByRole('heading', { name: 'Warm up' })).toBeVisible();

  // The review's case: Wired headphones and no finished calibration. Home must not offer a kept score, and the cover agrees.
  // R90: one box, "Keep my score", unavailable with its reason and the one Calibrate control beside it.
  await chooseOutput(page, 'Wired headphones');
  const keep = home.getByRole('checkbox', { name: 'Keep my score' });
  await expect(keep).toHaveAttribute('aria-disabled', 'true');
  await expect(home.getByText('Calibrate timing first.')).toBeVisible();
  await keep.click({ force: true });
  await expect(keep).not.toBeChecked();
  await expect(home.getByTestId('mode-pill').first()).toHaveAttribute('data-mode', 'practice');
  // Difficulty 1 is scales (R89): no key, time signature or tempo, one plain statement, and Start opens the scale at once.
  await expect(home.getByText('Scales: the simplest place to start')).toBeVisible();
  await expect(home.locator('[data-setup-slot="key"], [data-setup-slot="time"], [data-setup-slot="tempo"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByTestId('scan-scale-chip')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('screen-practice.scan')).toHaveAttribute('data-mode', 'practice');
  await page.evaluate(() => (location.hash = '#/'));
  await expect(home).toBeVisible({ timeout: 15_000 });
  // Difficulty 2 is harder scales (R91): named, no piece options; "Skip scales" goes straight on to 3.
  await setDifficulty(page, 2);
  await expect(home.getByTestId('difficulty-name')).toHaveText('2 Harder scales');
  await expect(home.locator('[data-setup-slot="key"], [data-setup-slot="time"], [data-setup-slot="tempo"]')).toHaveCount(0);
  await home.getByRole('button', { name: 'Skip scales' }).click();
  await expect(home.getByTestId('difficulty-name')).toHaveText('3 Sight reading');
  await expect(home.getByRole('button', { name: 'Skip scales' })).toHaveCount(0);
  // From difficulty 3 the options are back, and Start opens the cover (a piece).
  await expect(home.getByTestId('more-options')).toBeVisible();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByTestId('scan-cover')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('mode-chip')).toHaveAttribute('data-mode', 'practice');
  await expect(page.getByTestId('scan-cover')).not.toContainText('to read, then the count-in starts by itself');
  await page.getByRole('button', { name: 'Learn' }).first().click();
  await expect(home).toBeVisible({ timeout: 15_000 });

  // #/calibrate has Back, to Home from Home and to Settings > Sound from there.
  await home.getByRole('button', { name: 'Calibrate timing' }).click();
  await expect(page.getByTestId('screen-calibrate')).toBeVisible();
  await page.getByTestId('calibrate-back').click();
  await expect(home).toBeVisible();
  await page.evaluate(() => (location.hash = '#/settings/audio'));
  await page.getByRole('button', { name: /^Calibrate timing$|^Calibrate again$/ }).first().click();
  await expect(page.getByTestId('screen-calibrate')).toBeVisible();
  await expect(page.getByTestId('calibrate-back')).toHaveText('Settings');
  await page.getByTestId('calibrate-back').click();
  await expect(page).toHaveURL(/#\/settings\/audio$/);
});
