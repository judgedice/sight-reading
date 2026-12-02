// Guitar chords (PLAN R87) in Chromium against the production build, in the default `pnpm test:e2e`.
// Everything typed or generated: the progression is a plain example, the page comes from tools/chordsheet.
import { expect, test, type Page } from '@playwright/test';
import { axeSeriousViolations } from './design/helpers.ts';
import { generatedPage } from './chords-fixture.ts';
import { walkWizard, watchErrors } from './loop/flow.ts';

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
});

/** Setup without the microphone, then the app on Home. */
async function onboard(page: Page): Promise<void> {
  // The test clock exposes `window.__sr`, which the Play test reads the scheduled notes through.
  await page.goto('./?testClock=1');
  await walkWizard(page, { mic: 'decline' });
}

interface ScheduledNotes {
  notes: { hz: number; startSec: number; durSec: number }[];
  sound: string | undefined;
  peak: number;
}
interface SoundSpy {
  played: ScheduledNotes[];
  stops: number;
}

/** Records every `playNotes` and `stopSounds` of the page's audio backend, then lets them through. No real output is needed. */
async function spyOnSound(page: Page): Promise<void> {
  await page.evaluate(() => {
    const audio = (window as unknown as { __sr: { audio: Record<string, (...a: unknown[]) => unknown> } }).__sr.audio;
    const spy: SoundSpy = { played: [], stops: 0 };
    (window as unknown as { __soundSpy: SoundSpy }).__soundSpy = spy;
    const play = audio['playNotes']!.bind(audio);
    audio['playNotes'] = (notes, opts) => {
      const o = opts as { sound?: string; peak: number };
      spy.played.push({ notes: notes as ScheduledNotes['notes'], sound: o.sound, peak: o.peak });
      return play(notes, opts);
    };
    const stop = audio['stopSounds']!.bind(audio);
    audio['stopSounds'] = () => {
      spy.stops++;
      return stop();
    };
  });
}
const soundSpy = (page: Page): Promise<SoundSpy> => page.evaluate(() => (window as unknown as { __soundSpy: SoundSpy }).__soundSpy);

/** Standard tuning E2 A2 D3 G3 B3 E4: the frequencies a printed fret pattern ("x 3 5 3 4 x") sounds. */
function hzOfFrets(frets: string): number[] {
  const open = [40, 45, 50, 55, 59, 64];
  return frets.split(' ').flatMap((f, s) => (f === 'x' ? [] : [440 * 2 ** ((open[s]! + Number(f) - 69) / 12)]));
}

const PROGRESSION = 'Em7b5 A7 Cm7 F7 Fm7 Bb7 Ebmaj7';

test('type the chords, see seven diagrams, swap a shape, and the chart is still there after a reload', async ({ page }) => {
  const errors = watchErrors(page);
  await onboard(page);

  // The entry sits beside the others in the navigation and opens its own section.
  const nav = page.getByRole('navigation', { name: 'Sightread' });
  await expect(nav.getByRole('link')).toHaveText(['Home', 'Progress', 'History', 'Guitar chords']);
  await nav.getByRole('link', { name: 'Guitar chords' }).click();
  await expect(page).toHaveURL(/#\/chords$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Guitar chords' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Guitar chords' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('chords-privacy')).toHaveText('The page stays on this device. Nothing is uploaded.');
  expect(await axeSeriousViolations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await expect(page).toHaveURL(/#\/chords\/.+/);
  await page.getByLabel('Chords in order').fill(PROGRESSION);
  await expect(page.getByText('7 chords ready')).toBeVisible();
  await page.getByRole('button', { name: 'Add these chords' }).click();

  const rows = page.getByTestId('chord-row');
  await expect(rows).toHaveCount(7);
  await expect(rows.locator('svg.ch-box')).toHaveCount(7);
  await expect(page.getByTestId('chord-symbol')).toHaveText(['Eø', 'A7', 'C-7', 'F7', 'F-7', 'B♭7', 'E♭Δ']);
  // Every diagram has a text alternative with the chord in words.
  await expect(rows.nth(0).locator('svg.ch-box')).toHaveAttribute('aria-label', /E half-diminished 7/);
  await expect(rows.nth(5).locator('svg.ch-box')).toHaveAttribute('aria-label', /B flat 7/);
  expect(await axeSeriousViolations(page)).toEqual([]);

  // Play chord 3: the shape is sounded from its own notes with the guitar set, and Stop silences it. No sound output is read.
  await spyOnSound(page);
  const playThird = rows.nth(2).getByRole('button', { name: 'Play chord 3, C minor 7' });
  await expect(playThird).toBeVisible();
  expect((await soundSpy(page)).played).toHaveLength(0);
  await playThird.click();
  await expect.poll(async () => (await soundSpy(page)).played.length).toBe(1);
  const played = (await soundSpy(page)).played[0]!;
  expect(played.sound).toBe('guitar');
  const wanted = hzOfFrets(await rows.nth(2).getByTestId('chord-frets').innerText());
  expect(played.notes).toHaveLength(wanted.length);
  played.notes.forEach((n, i) => expect(n.hz).toBeCloseTo(wanted[i]!, 6));
  expect(played.notes.map((n) => n.startSec)).toEqual(played.notes.map((_n, i) => i * 0.028));
  const stopThird = rows.nth(2).getByRole('button', { name: 'Stop' });
  await expect(stopThird).toBeVisible();
  await expect(rows.nth(2)).toHaveAttribute('data-sounding', 'true');
  expect(await axeSeriousViolations(page)).toEqual([]);
  await stopThird.click();
  await expect(rows.nth(2).getByRole('button', { name: 'Play chord 3, C minor 7' })).toBeVisible();
  await expect(rows.nth(2)).not.toHaveAttribute('data-sounding', 'true');
  expect((await soundSpy(page)).stops).toBeGreaterThanOrEqual(2);
  // An alternative is auditioned without choosing it.
  await rows.nth(2).getByRole('button', { name: /Other shapes for chord 3/ }).click();
  await rows.nth(2).getByTestId('chord-alt').first().getByRole('button', { name: /^Play shape / }).click();
  await expect.poll(async () => (await soundSpy(page)).played.length).toBe(2);
  await expect(rows.nth(2).getByText('Your choice')).toHaveCount(0);
  await rows.nth(2).getByTestId('chord-alt').first().getByRole('button', { name: 'Stop' }).click();
  await rows.nth(2).getByRole('button', { name: /Other shapes for chord 3/ }).click();

  // Swap one shape: chord 3 takes the first other shape it offers and is marked as chosen.
  const third = rows.nth(2);
  const before = await third.getByTestId('chord-frets').innerText();
  await third.getByRole('button', { name: /Other shapes for chord 3/ }).click();
  const alt = third.getByTestId('chord-alt').first();
  await expect(alt).toBeVisible();
  await alt.getByRole('button', { name: /Use this shape/ }).click();
  await expect(third.getByText('Your choice')).toBeVisible();
  const after = await third.getByTestId('chord-frets').innerText();
  expect(after).not.toBe(before);
  await expect(third.getByRole('button', { name: /Unpin chord 3/ })).toBeVisible();

  // The Chart view: bars are not known for typed text, so every chord has its own cell.
  await page.getByRole('radio', { name: 'Chart' }).check({ force: true });
  await expect(page.getByTestId('chart-chord')).toHaveCount(7);
  await page.getByTestId('chart-chord').nth(1).getByRole('button', { name: /^Play chord 2/ }).click();
  await expect.poll(async () => (await soundSpy(page)).played.length).toBe(3);
  await expect(page.getByTestId('chart-chord').nth(1)).toHaveAttribute('data-sounding', 'true');
  expect(await axeSeriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Stop' }).first().click();
  await page.getByRole('radio', { name: 'Page' }).check({ force: true });

  // A reload keeps the chart, its shapes and the pinned choice.
  const url = page.url();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(page.getByTestId('chord-row')).toHaveCount(7);
  await expect(page.getByTestId('chord-row').nth(2).getByTestId('chord-frets')).toHaveText(after);
  await expect(page.getByTestId('chord-row').nth(2).getByText('Your choice')).toBeVisible();

  // And it is in the list, and goes when deleted.
  await page.getByRole('link', { name: 'Guitar chords' }).first().click();
  await expect(page.getByTestId('chords-saved').getByRole('link')).toHaveCount(1);
  await page.getByRole('button', { name: /^Delete/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete chart' }).click();
  await expect(page.getByText('No charts yet.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a generated page: the picture shows, reading finishes, boxes sit over the symbols and can be corrected', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const generated = await generatedPage(browser, 0);
  await onboard(page);
  await page.goto('./#/chords');
  await page.getByTestId('chords-file').setInputFiles(generated.path);

  // Reading ends on the chart, with the page saved beside it.
  await expect(page).toHaveURL(/#\/chords\/.+/, { timeout: 90_000 });
  const boxes = page.getByTestId('page-box');
  await expect(boxes.first()).toBeVisible({ timeout: 15_000 });
  expect(await boxes.count()).toBeGreaterThanOrEqual(Math.floor(generated.symbols * 0.8));
  await expect(page.getByText(/first guess/)).toBeVisible();
  // Every box is a named button in reading order.
  await expect(boxes.first()).toHaveAccessibleName(/^Chord 1, /);

  // Correct one: the editor parses as you type and says so in plain words.
  await boxes.first().click();
  const dialog = page.getByRole('dialog');
  const field = dialog.getByLabel('Chord symbol');
  await field.fill('Zm7');
  await expect(dialog.getByText('A chord symbol starts with a note name from A to G.')).toBeVisible();
  await field.fill('Bbmaj7');
  await expect(dialog.getByText(/Reads as B♭Δ, B flat major 7\./)).toBeVisible();
  await field.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(boxes.first()).toHaveAccessibleName(/^Chord 1, B flat major 7/);
  expect(await axeSeriousViolations(page)).toEqual([]);

  // Add a box where a chord was missed, by tapping the page, and delete it again from the editor.
  const count = await boxes.count();
  await page.getByRole('button', { name: 'Add a box on the page' }).click();
  const sheet = page.getByTestId('chords-sheet');
  const rect = (await sheet.boundingBox())!;
  await sheet.click({ position: { x: rect.width * 0.9, y: rect.height * 0.5 } });
  await page.getByRole('dialog').getByLabel('Chord symbol').fill('G7');
  await page.getByRole('dialog').getByRole('button', { name: 'Use this chord' }).click();
  await expect(boxes).toHaveCount(count + 1);
  expect(errors).toEqual([]);
});
