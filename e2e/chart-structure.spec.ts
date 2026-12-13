// Charts and Play (owner, 2026-12-11): the Stop strip never covers a chord tile once the page is scrolled to its end and a tile's
// text stays inside its tile on a phone. (Chord backing on speakers is covered in chords.test.tsx.)
import { expect, test, type Page } from '@playwright/test';
import { seedBaritone } from './pitch-needle/voice.ts';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({ launchOptions: { executablePath, args: ['--no-sandbox'] } });
test.beforeEach(() => test.skip(test.info().project.name !== 'chromium', 'chromium project only'));

async function chart(page: Page): Promise<void> {
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  await expect(page.getByTestId('progress-bubble')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Charts' }).click();
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await page.getByLabel('Chords in order').fill('Dm7 | G7sus | Cmaj7 | Am7 D7 | Gm7 C7 | Fmaj7');
  await page.getByRole('button', { name: 'Add these chords' }).click();
  await page.getByRole('radio', { name: 'Chord tones' }).check({ force: true });
}

/** The Stop strip's room under the last tile, and tile text inside its tile, at one window size. */
async function stopRoomAndTileText(page: Page, w: number, h: number): Promise<void> {
  {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: w, height: h });
    await chart(page);
    // Tile text stays inside its tile: no label is wider than the room the tile leaves it.
    const overflowing = await page.evaluate(() => {
      const bad: string[] = [];
      for (const tile of Array.from(document.querySelectorAll<HTMLElement>('.ch-tone'))) {
        const t = tile.getBoundingClientRect();
        const pad = Number.parseFloat(getComputedStyle(tile).paddingLeft);
        for (const label of Array.from(tile.querySelectorAll<HTMLElement>('.ch-tone-degree, .ch-tone-name'))) {
          const range = document.createRange();
          range.selectNodeContents(label);
          for (const r of Array.from(range.getClientRects())) if (r.left < t.left + pad - 0.5 || r.right > t.right - pad + 0.5) bad.push(label.textContent ?? '');
        }
      }
      return bad;
    });
    expect(overflowing).toEqual([]);
    await page.getByRole('button', { name: 'Play all' }).first().click();
    await expect(page.getByTestId('playback-bar')).toBeVisible();
    // The screen keeps room below its last chord for the strip (Play all scrolls with the chord, so the end of the page is
    // checked by its layout): the strip and the space round it fit under the last tile.
    const room = await page.evaluate(() => {
      const ch = document.querySelector('.ch')!;
      const bar = document.querySelector('.ch-playbar')!.getBoundingClientRect();
      return { reserve: Number.parseFloat(getComputedStyle(ch).paddingBottom), strip: bar.height };
    });
    expect(room.reserve, 'room below the last tile').toBeGreaterThanOrEqual(room.strip + 16);
  }
}

// Literal titles, so the ledger can cite them (OR-177).
test('at 1280x800 the Stop strip has room below the last tile, and tile text stays inside its tile', async ({ page }) => {
  await stopRoomAndTileText(page, 1280, 800);
});

test('at 390x844 the Stop strip has room below the last tile, and tile text stays inside its tile', async ({ page }) => {
  await stopRoomAndTileText(page, 390, 844);
});
