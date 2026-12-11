// "Play the changes" (roadmap item 4) as the owner meets it, in Chromium against the production build, in the default
// `pnpm test:e2e`. An alto saxophonist (practised without listening, so nothing depends on a microphone) types a short
// progression, opens "Play the changes" on the chart, starts the chord tones drill and plays it through the normal try:
// two bars of count-in, the read-through, results. Back returns to the chart, and History names the try after the chart.
// The notes on the screen are written for the alto (concert Dm7 G7 is Bm7 E7).
// With E2E_CHANGES_SHOTS=<dir> it also saves 2x screenshots of each step into <dir>.
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { walkWizard, watchErrors } from './loop/flow.ts';

const SHOTS = process.env['E2E_CHANGES_SHOTS'];
if (SHOTS) test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 860 } });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
});

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function onboardAlto(page: Page): Promise<void> {
  await page.goto('./?testClock=1');
  await walkWizard(page, { mic: 'decline', instrument: /^Alto saxophone/ });
}

async function typeChart(page: Page, chords: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Charts' }).click();
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await expect(page).toHaveURL(/#\/charts\/.+/);
  await page.getByRole('textbox', { name: 'Chart title' }).fill('Autumn changes');
  await page.getByLabel('Chords in order').fill(chords);
  await page.getByRole('button', { name: 'Add these chords' }).click();
}

test('play the changes of a chart as an alto saxophonist: drill, results, back to the chart, History', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  await onboardAlto(page);
  await typeChart(page, 'Dm7 G7 | Cmaj7');
  await page.getByRole('radio', { name: 'Chord tones' }).check({ force: true });
  await shot(page, '1-chart');
  // Charts is for reading; "Play over this chart" opens it in Play, where the drill is.
  await expect(page.getByTestId('play-changes-button')).toHaveCount(0);
  await page.getByRole('link', { name: 'Play over this chart' }).click();
  await expect(page).toHaveURL(/#\/play\/.+/);
  const chartUrl = page.url();

  // The panel offers the three drills and the whole chart (two bars), and says what it does.
  await page.getByTestId('play-changes-button').click();
  const panel = page.getByTestId('play-changes');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('radio')).toHaveCount(3);
  await expect(panel.getByTestId('changes-summary')).toContainText('Whole chart, bars 1 to 2');
  await expect(panel).toContainText('Alto saxophone');
  // Focus moves to the panel's heading when it opens.
  await expect(panel.getByRole('heading', { name: 'Play the changes' })).toBeFocused();
  await shot(page, '2-panel');

  // The tempo starts at 60, can be set, and the chart keeps it: the panel says it, and the try screen's chip too.
  await expect(panel.getByTestId('changes-bpm')).toHaveValue('60');
  await panel.getByTestId('changes-bpm').fill('84');
  await panel.getByTestId('changes-bpm').press('Enter');
  await panel.getByRole('button', { name: 'Faster by one' }).click();
  await expect(panel.getByTestId('changes-summary')).toContainText('At 85 beats a minute');

  await panel.getByTestId('changes-start').click();
  const scan = page.getByTestId('screen-practice.scan');
  await expect(scan).toHaveAttribute('data-state', 'scanning', { timeout: 30_000 });
  await expect(page).toHaveURL(/#\/practice\/scan$/);
  // The screen is named after the chart, and the way back says chart.
  await expect(scan).toContainText('Autumn changes, bars 1 to 2: chord tones');
  await expect(scan.getByRole('button', { name: 'Back to chart' })).toBeVisible();
  await expect(scan).toContainText('85 beats a minute');
  // A drill is headed with its kind, not as a scale.
  await expect(scan.locator('.scan-summary').first()).toContainText(/^Chord tones · /);
  // The notes are written for the alto: B D, E G sharp, then A C sharp E G sharp (a staff of 12 notes in bars 1 and 2: 2+2+4).
  await expect(scan.locator('[data-expected-idx]')).toHaveCount(8, { timeout: 30_000 });
  await shot(page, '3-scan');

  // Start the try (practice, no microphone) and let it run to the results.
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByTestId('screen-practice.results')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('res-scale-title')).toHaveText('Autumn changes, bars 1 to 2: chord tones');
  await expect(page.getByTestId('res-summary')).toContainText('2 bars');
  await expect(page.getByTestId('res-summary')).toContainText(/^Chord tones · /);
  await shot(page, '4-results');

  // Back returns to the chart in Play, not to Learn.
  await page.getByRole('button', { name: 'Back to chart' }).first().click();
  await expect(page).toHaveURL(chartUrl);
  await expect(page.getByTestId('screen-chords-chart')).toBeVisible();
  // The chart remembers the tempo for the next drill.
  await page.getByTestId('play-changes-button').click();
  await expect(page.getByTestId('changes-bpm')).toHaveValue('85');

  // The finished try is in History, as a row titled with the chart's name and headed with the drill kind.
  await page.goto('./#/progress/history');
  const row = page.getByTestId('history-row').filter({ hasText: 'Autumn changes, bars 1 to 2: chord tones' });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.hist-title')).toHaveText('Autumn changes, bars 1 to 2: chord tones');
  await expect(row.getByTestId('meta-line')).toContainText('Chord tones · ');
  await shot(page, '5-history');
  expect(errors).toEqual([]);
});

test('a long chart is drilled a part at a time, and roots start the roots drill', async ({ page }) => {
  const errors = watchErrors(page);
  await onboardAlto(page);
  await typeChart(page, ['C', 'F', 'G', 'C', 'F', 'G', 'C', 'F', 'Dm7', 'G7', 'Cmaj7', 'Am7'].join(' | '));
  await page.getByRole('link', { name: 'Play over this chart' }).click();
  await expect(page).toHaveURL(/#\/play\/.+/);
  await page.getByTestId('play-changes-button').click();
  const panel = page.getByTestId('play-changes');
  await expect(panel.getByTestId('changes-range-open')).toHaveText('Bars 1 to 8');
  // Never more than eight bars: moving the last handle to bar 12 draws the first in to bar 5, then the first moves on to 9.
  await panel.getByRole('slider', { name: 'Last bar' }).fill('11');
  await expect(panel.getByTestId('changes-range-open')).toHaveText('Bars 5 to 12');
  await panel.getByRole('slider', { name: 'First bar' }).fill('8');
  await expect(panel.getByTestId('changes-range-open')).toHaveText('Bars 9 to 12');
  await panel.getByText('Roots', { exact: true }).click();
  await shot(page, '6-long-chart-panel');
  await panel.getByTestId('changes-start').click();
  const scan = page.getByTestId('screen-practice.scan');
  await expect(scan).toHaveAttribute('data-state', 'scanning', { timeout: 30_000 });
  await expect(scan).toContainText('bars 9 to 12: roots');
  // Four roots, one a bar: B (Dm7), E (G7), A (Cmaj7), and F sharp (Am7), written for the alto.
  await expect(scan.locator('[data-expected-idx]')).toHaveCount(4, { timeout: 30_000 });
  // Leaving goes back to the chart in Play.
  await scan.getByRole('button', { name: 'Back to chart' }).click();
  await expect(page).toHaveURL(/#\/play\/.+/);
  expect(errors).toEqual([]);
});
