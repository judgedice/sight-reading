// "Reharmonize" (roadmap item 5) as the owner meets it, in Chromium against the production build, in the default
// `pnpm test:e2e`. An alto saxophonist (practised without listening, so nothing depends on a microphone) types a short
// progression, opens Reharmonize on the chart, tries the tritone substitute, hears the original and the new line, keeps
// the substitute, switches between the original and the reharmonized version, and practises the reharmonized changes as
// a try. Chord names on the screen are written for the alto (concert Dm7 G7 Cmaj7 is Bm7 E7 Amaj7, and D flat 7 is B flat 7).
// With E2E_REHARM_SHOTS=<dir> it also saves 2x screenshots of each step into <dir>.
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { walkWizard, watchErrors } from './loop/flow.ts';

const SHOTS = process.env['E2E_REHARM_SHOTS'];
if (SHOTS) test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 900 } });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
});

async function shot(page: Page, name: string, full = false): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: full });
}

async function onboardAlto(page: Page): Promise<void> {
  await page.goto('./?testClock=1');
  await walkWizard(page, { mic: 'decline', instrument: /^Alto saxophone/ });
}

async function typeChart(page: Page, title: string, chords: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Charts' }).click();
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await expect(page).toHaveURL(/#\/charts\/.+/);
  await page.getByRole('textbox', { name: 'Chart title' }).fill(title);
  await page.getByLabel('Chords in order').fill(chords);
  await page.getByRole('button', { name: 'Add these chords' }).click();
}

const symbols = (strip: Locator): Promise<string[]> => strip.locator('.ch-reharm-symbol').allTextContents();
const toneSymbols = (page: Page): Promise<string[]> => page.getByTestId('tones-symbol').allTextContents();
/** The chord bar of Play: the chart's chords as the alto writes them. */
const barSymbols = (page: Page): Promise<string[]> => page.getByTestId('bar-chord').allTextContents();

test('reharmonize a chart as an alto saxophonist: try, hear both, keep, switch versions, practise the new changes', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  await onboardAlto(page);
  await typeChart(page, 'Autumn changes', 'Dm7 | G7 | Cmaj7');
  await page.getByRole('radio', { name: 'Chord tones' }).check({ force: true });
  expect(await toneSymbols(page)).toEqual(['B-7', 'E7', 'AΔ']);
  // Reharmonize is under Play: Charts has no button for it, and "Play over this chart" leads there.
  await expect(page.getByTestId('reharmonize-button')).toHaveCount(0);
  await page.getByRole('link', { name: 'Play over this chart' }).click();
  await expect(page).toHaveURL(/#\/play\/.+/);
  const chartUrl = page.url();
  // The chart loads after the route changes, so wait for its chord bar.
  await expect.poll(() => barSymbols(page)).toEqual(['B-7', 'E7', 'AΔ']);

  // The panel: the bars as written, the key it worked out, and what each rule suggests, in the alto's names.
  await page.getByTestId('reharmonize-button').click();
  const panel = page.getByTestId('reharmonize');
  await expect(panel).toBeVisible();
  const original = panel.getByTestId('reharm-original');
  const fresh = panel.getByTestId('reharm-new');
  expect(await symbols(original)).toEqual(['B-7', 'E7', 'AΔ']);
  expect(await symbols(fresh)).toEqual(['B-7', 'E7', 'AΔ']);
  await expect(panel.getByTestId('reharm-key')).toHaveText('The key looks like A major (concert C major), worked out from the chords. Change it if that is wrong.');
  const tritone = panel.locator('[data-testid=reharm-suggestion][data-rule=tritone]');
  await expect(tritone).toHaveCount(1);
  await expect(tritone).toContainText('Tritone substitution');
  await expect(tritone).toContainText('Bar 2: E7 for 4 beats becomes B♭7 for 4 beats.');
  await expect(tritone).toContainText('B♭7 is the dominant seventh a tritone away from E7');
  await expect(panel.getByTestId('reharm-kept-none')).toBeVisible();
  // Focus moves to the panel's heading when it opens.
  await expect(panel.getByRole('heading', { name: 'Reharmonize', level: 2 })).toBeFocused();
  await shot(page, '1-panel', true);

  // Try it: the new line changes, the original and the chart do not.
  await tritone.getByTestId('reharm-try').click();
  expect(await symbols(fresh)).toEqual(['B-7', 'B♭7', 'AΔ']);
  expect(await symbols(original)).toEqual(['B-7', 'E7', 'AΔ']);
  expect(await barSymbols(page)).toEqual(['B-7', 'E7', 'AΔ']);
  await shot(page, '2-trying', true);

  // Hear original, then Hear new: one sounds at a time, the chord sounding is marked, and Stop stops it.
  // The tempo is the chart's own (60 until it is set), the same control Play the changes uses.
  await expect(panel.getByTestId('reharm-bpm')).toHaveValue('60');
  await panel.getByTestId('reharm-hear-original').click();
  await expect(panel.getByTestId('reharm-hear-original')).toHaveText('Stop');
  await expect(original.locator('[data-sounding=true]')).toHaveCount(1);
  await shot(page, '3-hearing-original', true);
  await panel.getByTestId('reharm-hear-new').click();
  await expect(panel.getByTestId('reharm-hear-new')).toHaveText('Stop');
  await expect(panel.getByTestId('reharm-hear-original')).toHaveText('Hear original');
  await expect(fresh.locator('[data-sounding=true]')).toHaveCount(1);
  await expect(original.locator('[data-sounding=true]')).toHaveCount(0);
  await panel.getByTestId('reharm-hear-new').click();
  await expect(panel.getByTestId('reharm-hear-new')).toHaveText('Hear new');
  await expect(fresh.locator('[data-sounding=true]')).toHaveCount(0);

  // Keep: the chart now shows the reharmonized version, with the new chord's tones, and lists what is kept.
  await tritone.getByTestId('reharm-keep').click();
  await expect(panel.getByTestId('reharm-kept-item')).toContainText('Bar 2: E7 for 4 beats becomes B♭7 for 4 beats.');
  await expect(panel.locator('[data-testid=reharm-suggestion][data-rule=tritone]')).toHaveCount(0);
  const versions = page.getByRole('radiogroup', { name: 'Version' });
  await expect(versions.getByRole('radio', { name: 'Reharmonized' })).toBeChecked();
  expect(await barSymbols(page)).toEqual(['B-7', 'B♭7', 'AΔ']);
  await expect(page.locator('[data-testid=bar-chord][data-new=true]')).toHaveText(['B♭7']);
  await shot(page, '4-kept', true);

  // Toggle: the original is still there, untouched, and the choice survives a reload.
  await versions.getByRole('radio', { name: 'Original' }).check({ force: true });
  expect(await barSymbols(page)).toEqual(['B-7', 'E7', 'AΔ']);
  await versions.getByRole('radio', { name: 'Reharmonized' }).check({ force: true });
  expect(await barSymbols(page)).toEqual(['B-7', 'B♭7', 'AΔ']);
  await page.reload();
  await expect(page.getByTestId('screen-chords-chart')).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Version' }).getByRole('radio', { name: 'Reharmonized' })).toBeChecked();
  expect(await barSymbols(page)).toEqual(['B-7', 'B♭7', 'AΔ']);
  await shot(page, '5-reharmonized-chord-bar', true);
  // Charts shows the same version, as Chord tones with the new chord marked.
  await page.getByRole('link', { name: 'Open this chart in Charts' }).click();
  await expect(page).toHaveURL(/#\/charts\/.+/);
  await page.getByRole('radio', { name: 'Chord tones' }).check({ force: true });
  expect(await toneSymbols(page)).toEqual(['B-7', 'B♭7', 'AΔ']);
  await expect(page.getByTestId('tones-new')).toHaveText('New: Tritone substitution');
  await page.getByRole('link', { name: 'Play over this chart' }).click();
  await expect(page).toHaveURL(chartUrl);

  // Practise it: Play the changes drills the reharmonized chords, and the try says so.
  await page.getByTestId('play-changes-button').click();
  const changes = page.getByTestId('play-changes');
  await changes.getByText('Roots', { exact: true }).click();
  await shot(page, '6-play-the-changes', true);
  await changes.getByTestId('changes-start').click();
  const scan = page.getByTestId('screen-practice.scan');
  await expect(scan).toHaveAttribute('data-state', 'scanning', { timeout: 30_000 });
  await expect(scan).toContainText('Autumn changes, reharmonized, bars 1 to 3: roots');
  // Three roots, one a bar: B, B flat (not E), A.
  await expect(scan.locator('[data-expected-idx]')).toHaveCount(3, { timeout: 30_000 });
  await shot(page, '7-scan');
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByTestId('screen-practice.results')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('res-scale-title')).toHaveText('Autumn changes, reharmonized, bars 1 to 3: roots');
  await shot(page, '8-results');
  await page.getByRole('button', { name: 'Back to chart' }).first().click();
  await expect(page).toHaveURL(chartUrl);

  // Remove: the chart is the original again and the suggestion is back.
  await page.getByTestId('reharmonize-button').click();
  await page.getByTestId('reharm-remove').click();
  await expect(page.getByTestId('reharm-kept-none')).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Version' })).toHaveCount(0);
  expect(await barSymbols(page)).toEqual(['B-7', 'E7', 'AΔ']);
  await expect(page.locator('[data-testid=reharm-suggestion][data-rule=tritone]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a longer chart: a bar range, a ii-V that takes time from the chord before, and the block chords stop when a try starts', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await onboardAlto(page);
  await typeChart(page, 'Turnaround', ['Cmaj7', 'Am7', 'Dm7', 'G7', 'Cmaj7', 'Fmaj7', 'Dm7', 'G7', 'Cmaj7', 'Cmaj7'].join(' | '));
  await page.getByRole('link', { name: 'Play over this chart' }).click();
  await expect(page).toHaveURL(/#\/play\/.+/);
  await page.getByTestId('reharmonize-button').click();
  const panel = page.getByTestId('reharmonize');
  // The panel opens on the first eight bars of ten.
  await expect(panel.getByTestId('reharm-range-open')).toHaveText('Bars 1 to 8');
  // The two handles of the bar slider are range inputs: a value is the place of a bar, from 0.
  await panel.getByRole('slider', { name: 'First bar' }).fill('4');
  await panel.getByRole('slider', { name: 'Last bar' }).fill('5');
  await expect(panel.getByTestId('reharm-range-open')).toHaveText('Bars 5 to 6');
  expect(await symbols(panel.getByTestId('reharm-original'))).toEqual(['AΔ', 'DΔ']);
  // Every suggestion shown is for bar 5 or 6; the ii-V into concert Fmaj7 takes the second half of bar 5.
  const changesText = await panel.locator('.ch-reharm-change').allTextContents();
  expect(changesText.length).toBeGreaterThan(0);
  for (const t of changesText) expect(t).toMatch(/^Bar [56]:/);
  const twoFive = panel.locator('[data-testid=reharm-suggestion][data-rule=ii-v]').filter({ hasText: 'Bar 5' });
  await expect(twoFive).toContainText('Bar 5: AΔ for 4 beats becomes AΔ for 2 beats, then E-7 for 1 beat, then A7 for 1 beat.');
  // Fmaj7 is the four chord of C major: minor iv is offered for it.
  await expect(panel.locator('[data-testid=reharm-suggestion][data-rule=minor-iv]').filter({ hasText: 'Bar 6' })).toContainText('DΔ for 4 beats becomes D-7 for 4 beats');
  await twoFive.getByTestId('reharm-keep').click();
  expect(await symbols(panel.getByTestId('reharm-new'))).toEqual(['AΔ', 'E-7', 'A7', 'DΔ']);
  await shot(page, '9-long-chart-range', true);

  // Start the block chords, then a drill: the try opens and the chords are not left sounding.
  await panel.getByTestId('reharm-hear-new').click();
  await expect(panel.getByTestId('reharm-hear-new')).toHaveText('Stop');
  await page.getByTestId('play-changes-button').click();
  const changes = page.getByTestId('play-changes');
  await expect(changes.getByTestId('changes-range-open')).toHaveText('Bars 1 to 8');
  await changes.getByTestId('changes-start').click();
  const scan = page.getByTestId('screen-practice.scan');
  await expect(scan).toHaveAttribute('data-state', 'scanning', { timeout: 30_000 });
  await expect(scan).toContainText('Turnaround, reharmonized, bars 1 to 8: chord tones');
  // Eight bars of four beats, one note a beat, with the two new chords one beat each.
  await expect(scan.locator('[data-expected-idx]')).toHaveCount(32, { timeout: 30_000 });
  await scan.getByRole('button', { name: 'Back to chart' }).click();
  await expect(page).toHaveURL(/#\/play\/.+/);
  expect(errors).toEqual([]);
});
