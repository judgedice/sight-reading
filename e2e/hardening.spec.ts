// Hardening round, 2026-12-13: ledger rows that had no test in a real browser. Chromium, production build, default `pnpm test:e2e`.
//   OR-017  Home keeps its control count (R89, R91): the count was only written to a JSON file, never asserted.
//   OR-176  On speakers the Chord backing switch carries its reason as a hover hint: the point under the switch is inside the
//           element that has the hint, so a pointer over it meets the tooltip (jsdom cannot hit-test).
import { expect, test, type Page } from '@playwright/test';
import { seedBaritone } from './pitch-needle/voice.ts';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({ launchOptions: { executablePath, args: ['--no-sandbox'] } });
test.beforeEach(() => test.skip(test.info().project.name !== 'chromium', 'chromium project only'));

/** Visible controls inside Home, counted as e2e/home-shots.spec.ts counts them (a radio and its wrapper once). */
async function countHomeControls(page: Page): Promise<number> {
  return page.getByTestId('screen-home').evaluate((root) => {
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="radio"], [role="checkbox"], [role="switch"], [role="slider"], [role="spinbutton"], [role="button"]';
    const seen = new Set<Element>();
    for (const el of Array.from(root.querySelectorAll(sel))) {
      if (el.closest('[aria-hidden="true"]') && !el.matches('[role="radio"]')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      const wrapper = el.closest('[role="radio"]');
      if (wrapper && wrapper !== el) continue;
      seen.add(el);
    }
    return seen.size;
  });
}

// The counts recorded in docs/screenshots/home-simple/counts-*.json for a new player at difficulty 1, timing not calibrated: 14 on a
// desktop window, 8 on a phone (R91 added "Skip scales"). Fewer is fine; one more is a regression of the owner's "fewer controls" ask.
test('Home at difficulty 1 has no more controls than the recorded 14 on a desktop window', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBaritone(page);
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(600);
  const n = await countHomeControls(page);
  expect(n, 'controls on Home, desktop').toBeLessThanOrEqual(14);
  expect(n, 'Home shows its controls').toBeGreaterThanOrEqual(8);
});

test('Home at difficulty 1 has no more controls than the recorded 8 on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBaritone(page);
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(600);
  const n = await countHomeControls(page);
  expect(n, 'controls on Home, phone').toBeLessThanOrEqual(8);
  expect(n, 'Home shows its controls').toBeGreaterThanOrEqual(5);
});

/** Settings with the output set to `mode`, written into the app's store, then a reload. */
async function setOutput(page: Page, mode: 'speakers' | 'wired'): Promise<void> {
  await page.evaluate(
    (m) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('srt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('kv', 'readwrite');
          const store = tx.objectStore('kv');
          const get = store.get('settings');
          get.onsuccess = () => {
            const s = get.result as { practice: { outputMode: string } };
            s.practice.outputMode = m;
            store.put(s, 'settings');
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    mode,
  );
  await page.reload();
}

/** Opens a typed chart in Play with its "Play the changes" panel open, the output set to `mode`, and checks the Chord backing row. */
async function backingRow(page: Page, mode: 'speakers' | 'wired'): Promise<void> {
  test.setTimeout(90_000);
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  await setOutput(page, mode);
  await page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Charts' }).click();
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await page.getByRole('textbox', { name: 'Chart title' }).fill('Hover chart');
  await page.getByLabel('Chords in order').fill('Dm7 | G7 | Cmaj7');
  await page.getByRole('button', { name: 'Add these chords' }).click();
  await page.getByRole('link', { name: 'Play over this chart' }).click();
  await page.getByTestId('play-changes-button').click();
  const row = page.getByTestId('changes-backing');
  await expect(row).toBeVisible();
  const sw = row.getByRole('switch');
  await row.scrollIntoViewIfNeeded();
  const box = (await sw.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  const hint = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[title]')?.getAttribute('title') ?? null, at);
  if (mode === 'speakers') {
    await expect(sw).toBeDisabled();
    await expect(sw).not.toBeChecked();
    expect(hint).toContain('the microphone would hear the chords');
    // The visible line says it too: touch has no hover.
    await expect(page.getByTestId('changes-backing-note')).toHaveText('Chord backing needs headphones.');
  } else {
    await expect(sw).toBeEnabled();
    expect(hint).toBeNull();
  }
}

// Literal titles, so the ledger can cite them (OR-176).
test('the Chord backing switch on speakers: the point under it is inside the element that carries the reason as its hover hint, and the switch is off and disabled', async ({ page }) => {
  await backingRow(page, 'speakers');
});

test('the Chord backing switch on headphones has no hover hint and is available', async ({ page }) => {
  await backingRow(page, 'wired');
});
