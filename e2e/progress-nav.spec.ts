// The app bar: Learn and Charts as tabs, and at the right the Progress bubble, the Tuner, the Metronome and the gear.
// History is the second section of Progress, and the old /history addresses land there. Chromium, production build.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { makeProfile } from '../src/store/test-data.ts';
import { seedBaritone } from './pitch-needle/voice.ts';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({ launchOptions: { executablePath, args: ['--no-sandbox'] } });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
});

const SHOTS = process.env['SHOTS_DIR'];
const shot = async (page: Page, name: string): Promise<void> => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};

/** A player part way up: 1,900 XP is 60% of the way from rank 3 (1,000) to rank 4 (2,500). */
async function seedProfile(page: Page): Promise<void> {
  const p = makeProfile({ xp: 1900, rank: 3, activeInstrumentId: 'sax-alto', instruments: { 'sax-alto': makeProfile().instruments['flute']! } });
  await page.evaluate(
    (profile) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('srt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('profile', 'readwrite');
          tx.objectStore('profile').put(profile);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    p,
  );
  await page.reload();
}

const bar = (page: Page) => page.locator('.app-bar');

test('the bar holds the instrument chip, Learn, Charts and Play, then the Progress bubble, the Tuner, the Metronome and the gear, in that order', async ({ page }) => {
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  const nav = page.getByRole('navigation', { name: 'Sightread' });
  await expect(nav.getByRole('link')).toHaveText(['Learn', 'Charts', 'Play'], { timeout: 15_000 });
  const chip = page.getByRole('button', { name: 'Instrument: Alto saxophone. Change' });
  await expect(chip).toBeVisible();
  await expect(chip).toContainText('Alto saxophone');
  expect((await chip.boundingBox())!.x).toBeLessThan((await nav.boundingBox())!.x);
  await expect(page.getByRole('heading', { level: 1, name: 'Learn' })).toBeVisible();
  // A new player: a plain empty ring, named in words.
  const bubble = page.getByTestId('progress-bubble');
  await expect(bubble).toHaveAccessibleName('Progress: no tries yet');
  await expect(bubble.locator('.app-bubble-arc')).toHaveCount(0);
  await expect(bubble).toHaveText('');
  await shot(page, 'bar-1280-empty');
  const xs = await Promise.all([bubble, page.getByRole('button', { name: 'Tuner' }), page.getByRole('button', { name: 'Metronome' }), bar(page).getByRole('link', { name: 'Settings' })].map(async (l) => (await l.boundingBox())!.x));
  expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  await expect(bar(page).getByRole('link', { name: 'History' })).toHaveCount(0);
});

test('a player part way shows the rank in the ring and says how far to the next, and the bubble opens Progress with History inside it', async ({ page }) => {
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  await seedProfile(page);
  const bubble = page.getByTestId('progress-bubble');
  await expect(bubble).toHaveAccessibleName('Progress: rank 3 of 10, 60% to rank 4', { timeout: 15_000 });
  await expect(bubble).toHaveText('3');
  await expect(bubble.locator('.app-bubble-arc')).toHaveCount(1);
  await shot(page, 'bar-1280-part');

  await bubble.click();
  await expect(page).toHaveURL(/#\/progress$/);
  await expect(page.getByTestId('screen-progress')).toBeVisible();
  await expect(bubble).toHaveAttribute('aria-current', 'page');
  const sections = page.getByRole('navigation', { name: 'Progress sections' });
  await expect(sections.getByRole('link')).toHaveText(['Overview', 'History']);
  await expect(sections.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await shot(page, 'progress-overview');

  await sections.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/#\/progress\/history$/);
  await expect(page.getByTestId('screen-history')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Progress sections' }).getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
  await expect(bubble).toHaveAttribute('aria-current', 'page');
  await shot(page, 'progress-history');

  // The old addresses land inside Progress, the filters kept.
  await page.evaluate(() => (location.hash = '#/history?ranked=1'));
  await expect(page).toHaveURL(/#\/progress\/history\?ranked=1$/);
  await expect(page.getByTestId('screen-history')).toBeVisible();
  await page.evaluate(() => (location.hash = '#/history/nope'));
  await expect(page).toHaveURL(/#\/progress\/history\/nope$/);
  await expect(page.getByTestId('screen-history.attempt')).toBeVisible();
});

for (const width of [1280, 390, 320]) {
  test(`at ${width} px wide the bar fits the instrument chip, Learn, Charts, Play and four round buttons on one row, with nothing clipped`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await expect(page.getByTestId('progress-bubble')).toBeVisible({ timeout: 15_000 });
    for (const part of ['empty', 'part']) {
      if (part === 'part') {
        await seedProfile(page);
        await expect(page.getByTestId('progress-bubble')).toHaveAccessibleName(/60% to rank 4/, { timeout: 15_000 });
      }
      await shot(page, `bar-${width}-${part}`);
      const items = {
        brand: bar(page).locator('a.app-brand'),
        bubble: page.getByTestId('progress-bubble'),
        tuner: page.getByRole('button', { name: 'Tuner' }),
        metronome: page.getByRole('button', { name: 'Metronome' }),
        gear: bar(page).getByRole('link', { name: 'Settings' }),
        learn: page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Learn' }),
        charts: page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Charts' }),
        play: page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Play' }),
        chip: page.getByRole('button', { name: 'Instrument: Alto saxophone. Change' }),
      };
      const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {};
      for (const [k, l] of Object.entries(items)) {
        await expect(l, k).toBeVisible();
        boxes[k] = (await l.boundingBox())!;
        expect(boxes[k]!.x, `${k} starts inside`).toBeGreaterThanOrEqual(0);
        expect(boxes[k]!.x + boxes[k]!.width, `${k} ends inside`).toBeLessThanOrEqual(width);
      }
      // One row: the brand, the instrument chip and the four buttons share the top bar; none overlaps the next. (On the top bar
      // the tabs sit between the chip and the bubble; on a phone they are the bottom bar.)
      const row = ['brand', 'chip', 'bubble', 'tuner', 'metronome', 'gear'] as const;
      const mid = (k: string): number => boxes[k]!.y + boxes[k]!.height / 2;
      for (const k of row) expect(Math.abs(mid(k) - mid('brand')), `${k} on the brand's row`).toBeLessThan(8);
      for (let i = 1; i < row.length; i++) expect(boxes[row[i - 1]!]!.x + boxes[row[i - 1]!]!.width, `${row[i - 1]} clear of ${row[i]}`).toBeLessThanOrEqual(boxes[row[i]!]!.x + 0.5);
      for (const k of ['bubble', 'tuner', 'metronome', 'gear']) expect(boxes[k]!.width, `${k} is round`).toBeCloseTo(boxes[k]!.height, 0);
      // The tabs share their row (the bar's centre, or the bottom bar on a phone) without overlap.
      expect(boxes['learn']!.x + boxes['learn']!.width).toBeLessThanOrEqual(boxes['charts']!.x + 0.5);
      expect(boxes['charts']!.x + boxes['charts']!.width).toBeLessThanOrEqual(boxes['play']!.x + 0.5);
      expect(Math.abs(boxes['learn']!.y - boxes['charts']!.y)).toBeLessThan(2);
      expect(Math.abs(boxes['charts']!.y - boxes['play']!.y)).toBeLessThan(2);
      if (width >= 1024) {
        // The top bar: the tabs sit between the chip and the bubble, in the same row.
        expect(boxes['chip']!.x + boxes['chip']!.width, 'chip clear of the tabs').toBeLessThanOrEqual(boxes['learn']!.x + 0.5);
        expect(boxes['play']!.x + boxes['play']!.width, 'tabs clear of the bubble').toBeLessThanOrEqual(boxes['bubble']!.x + 0.5);
        expect(Math.abs(boxes['learn']!.y + boxes['learn']!.height / 2 - mid('brand'))).toBeLessThan(8);
      }
      // Nothing makes the page scroll sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.evaluate(() => (location.hash = '#/progress/history'));
    await expect(page.getByTestId('screen-history')).toBeVisible();
    await shot(page, `progress-history-${width}`);
  });
}
