// The real embedded player in Chromium (PLAN R88). OPT-IN: `E2E_YOUTUBE=1 pnpm exec playwright test e2e/youtube-real.spec.ts --project=chromium`.
// It needs the internet (www.youtube-nocookie.com, www.youtube.com, i.ytimg.com), so it is skipped in the default run and in CI.
// The page is the production build on http://localhost; no request is stubbed. The picture itself needs the video servers and is
// not asserted: what is asserted is that the player page loads, says `onReady` and reports no error (an embedding it refuses
// says `onError` 153 right after `onReady`).
import { expect, test } from '@playwright/test';
import { walkWizard } from './loop/flow.ts';

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
  test.skip(process.env['E2E_YOUTUBE'] !== '1', 'opt-in: set E2E_YOUTUBE=1 (needs the internet)');
});

interface Seen {
  events: string[];
  errors: number[];
}

test('the real player reaches onReady without an error event, and the panel plays rather than falling back', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const seen: Seen = { events: [], errors: [] };
    (window as unknown as { __yt: Seen }).__yt = seen;
    window.addEventListener('message', (e: MessageEvent) => {
      if (e.origin !== 'https://www.youtube-nocookie.com' || typeof e.data !== 'string') return;
      try {
        const m = JSON.parse(e.data) as { event?: string; info?: unknown };
        if (typeof m.event === 'string') seen.events.push(m.event);
        if (m.event === 'onError') seen.errors.push(typeof m.info === 'number' ? m.info : -1);
      } catch {
        // not the player's JSON
      }
    });
  });
  await page.goto('./?testClock=1');
  await walkWizard(page, { mic: 'decline' });
  await page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Guitar chords' }).click();
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await page.getByLabel('Chords in order').fill('Em7b5 A7 Cm7 F7 Fm7 Bb7 Ebmaj7');
  await page.getByRole('button', { name: 'Add these chords' }).click();
  await expect(page.getByTestId('chord-row')).toHaveCount(7);
  await page.getByTestId('chord-video').first().click();
  await page.getByTestId('clip-accept').click();

  const panel = page.getByTestId('clip-panel');
  await expect(panel).toHaveAttribute('data-phase', 'ready', { timeout: 30_000 });
  // Give an error that follows `onReady` time to arrive, then read what the player said.
  await page.waitForTimeout(4000);
  const seen = await page.evaluate(() => (window as unknown as { __yt: Seen }).__yt);
  expect(seen.events).toContain('onReady');
  expect(seen.errors).toEqual([]);
  await expect(panel).toHaveAttribute('data-phase', 'ready');
  await expect(page.getByTestId('clip-failed')).toHaveCount(0);
});
