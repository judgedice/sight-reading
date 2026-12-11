// Guitar chords (PLAN R87) in Chromium against the production build, in the default `pnpm test:e2e`.
// Everything typed or generated: the progression is a plain example, the page comes from tools/chordsheet.
import { expect, test, type Page } from '@playwright/test';
import { axeSeriousViolations } from './design/helpers.ts';
import { generatedPage } from './chords-fixture.ts';
import { walkWizard, watchErrors } from './loop/flow.ts';
import { seedBaritone } from './pitch-needle/voice.ts';

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'chromium', 'chromium project only');
});

/**
 * Setup without the microphone, then Guitar is chosen the way a player can today: Settings "Show more instruments (less
 * tested)", then Home, "Change instrument", the Guitar card, Done. Guitar is the instrument these tests are about (shapes, frets, strums).
 */
async function onboard(page: Page): Promise<void> {
  // Setup, Settings and the picker come before the test proper.
  test.setTimeout(120_000);
  // The test clock exposes `window.__sr`, which the Play test reads the scheduled notes through.
  await page.goto('./?testClock=1');
  await walkWizard(page, { mic: 'decline' });
  await chooseGuitar(page);
}

async function chooseGuitar(page: Page): Promise<void> {
  // Guitar is "less tested": Settings > "Show more instruments" lists it, and only a listed instrument can be kept.
  // The hash changes in place: a new address would drop ?testClock=1.
  await page.evaluate(() => (window.location.hash = '#/settings/practice'));
  // The switch's input is covered by its own track, so it is clicked in the page.
  await page.getByRole('switch', { name: 'Show more instruments (less tested)' }).evaluate((el) => (el as HTMLInputElement).click());
  await page.evaluate(() => (window.location.hash = '#/'));
  await page.getByTestId('screen-home').getByRole('button', { name: /Change instrument/ }).first().click();
  await page.locator('[role="radio"][data-instrument="guitar"]').click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByTestId('screen-home')).toContainText('Guitar');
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

/** A chart opens on Chord tones for a player who is not on guitar; these tests are about the page and its shapes. */
async function showPage(page: Page): Promise<void> {
  await page.getByRole('radio', { name: 'Page' }).check({ force: true });
}

const PROGRESSION = 'Em7b5 A7 Cm7 F7 Fm7 Bb7 Ebmaj7';

test('type the chords, see seven diagrams, swap a shape, and the chart is still there after a reload', async ({ page }) => {
  const errors = watchErrors(page);
  await onboard(page);

  // The entry sits beside the others in the navigation and opens its own section.
  const nav = page.getByRole('navigation', { name: 'Sightread' });
  await expect(nav.getByRole('link')).toHaveText(['Learn', 'Charts']);
  await nav.getByRole('link', { name: 'Charts' }).click();
  await expect(page).toHaveURL(/#\/charts$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Charts' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Charts' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Nothing is uploaded')).toHaveCount(0);
  expect(await axeSeriousViolations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await expect(page).toHaveURL(/#\/charts\/.+/);
  await page.getByLabel('Chords in order').fill(PROGRESSION);
  await expect(page.getByText('7 chords ready')).toBeVisible();
  await page.getByRole('button', { name: 'Add these chords' }).click();
  await showPage(page);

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
  await page.getByRole('radio', { name: 'Guitar shapes' }).check({ force: true });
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
  await page.getByRole('link', { name: 'Charts' }).first().click();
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
  await page.goto('./#/charts');
  await page.getByTestId('chords-file').setInputFiles(generated.path);

  // Reading ends on the chart, with the page saved beside it.
  await expect(page).toHaveURL(/#\/charts\/.+/, { timeout: 90_000 });
  await showPage(page);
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

// ---- clips of a shape from the video site (PLAN R87) ------------------------------------------------------------------
// The video host is stubbed by Playwright: no request leaves the machine. What is checked is when the page asks, and whom.

const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com|ggpht\.com)$/;
const PLAYER_STUB = (script: string): string => `<!doctype html><title>stub player</title><body style="margin:0;background:#222"><script>${script}</script></body>`;
const STUB_READY = PLAYER_STUB(`parent.postMessage(JSON.stringify({ event: 'onReady' }), '*'); setInterval(() => parent.postMessage(JSON.stringify({ event: 'infoDelivery', info: { currentTime: 41.2, playerState: 1 } }), '*'), 250);`);
const STUB_ERROR = PLAYER_STUB(`parent.postMessage(JSON.stringify({ event: 'onError', info: 153 }), '*');`);

/** Records every request to a video host, and answers the embed host with `html`. Anything else on a video host is refused. */
async function stubVideoHost(page: Page, html: string): Promise<string[]> {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (VIDEO_HOSTS.test(new URL(r.url()).hostname)) seen.push(r.url());
  });
  await page.route(/^https:\/\/([^/]*\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com|ggpht\.com)\//, (route) => {
    const u = new URL(route.request().url());
    return u.hostname === 'www.youtube-nocookie.com' && u.pathname.startsWith('/embed/') ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort();
  });
  return seen;
}

async function typedChart(page: Page): Promise<void> {
  await onboard(page);
  await page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name: 'Charts' }).click();
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await page.getByLabel('Chords in order').fill(PROGRESSION);
  await page.getByRole('button', { name: 'Add these chords' }).click();
  await showPage(page);
  await expect(page.getByTestId('chord-row')).toHaveCount(7);
}

test('a video button asks for the notice, and the video host is asked nothing before it and only for the embed after', async ({ page }) => {
  const errors = watchErrors(page);
  const seen = await stubVideoHost(page, STUB_READY);
  await typedChart(page);
  const buttons = page.getByTestId('chord-video');
  const withVideo = await buttons.count();
  // The shipped candidates cover some of the seven shapes: a button only where there is a clip, beside the strum button.
  expect(withVideo).toBeGreaterThan(0);
  expect(withVideo).toBeLessThanOrEqual(7);
  await expect(page.getByTestId('chord-play')).toHaveCount(7);
  expect(seen).toEqual([]);
  expect(await axeSeriousViolations(page)).toEqual([]);

  // The first press shows the notice. Still nothing is asked of the site.
  await buttons.first().click();
  await expect(page.getByTestId('clip-notice')).toHaveText('This plays from YouTube and needs the internet. YouTube will see that this device played the clip. Your page and your chords are not sent.');
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(seen).toEqual([]);
  expect(await axeSeriousViolations(page)).toEqual([]);

  // Its button loads the player: one request, to the embed host, for one video id.
  await page.getByTestId('clip-accept').click();
  const frame = page.locator('iframe[data-testid=clip-frame]');
  await expect(frame).toHaveCount(1);
  await expect(page.getByTestId('clip-panel')).toHaveAttribute('data-phase', 'ready');
  expect(seen.length).toBeGreaterThan(0);
  for (const url of seen) {
    const u = new URL(url);
    expect(u.hostname).toBe('www.youtube-nocookie.com');
    expect(u.pathname).toMatch(/^\/embed\/[A-Za-z0-9_-]{11}$/);
    expect(u.searchParams.get('autoplay')).toBe('1');
  }
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
  await expect(frame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  // The data says only that it is a related lesson that was not checked: that is all the panel says.
  await expect(page.getByTestId('clip-label')).toHaveText('Related lesson (not checked)');
  await expect(page.getByTestId('clip-open')).toHaveAttribute('href', /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}/);
  // The stub reports a time, so "Start here" is offered, and the player's decision is kept on the device.
  await page.getByTestId('clip-start-here').click();
  await expect(page.getByTestId('clip-note')).toHaveText('The clip now starts at 0:41.');
  await page.getByRole('button', { name: 'This is the right moment' }).click();
  await expect(page.getByTestId('clip-label')).toHaveText('Your pick');
  expect(await axeSeriousViolations(page)).toEqual([]);

  // Close removes the frame.
  await page.getByTestId('clip-close').click();
  await expect(page.locator('iframe')).toHaveCount(0);

  // A reload: the notice is not shown again, and the decision is still there.
  await page.reload();
  await showPage(page);
  await page.getByTestId('chord-video').first().click();
  await expect(page.getByTestId('clip-notice')).toHaveCount(0);
  await expect(page.locator('iframe[data-testid=clip-frame]')).toHaveCount(1);
  await expect(page.getByTestId('clip-label')).toHaveText('Your pick');
  await expect(page.locator('iframe[data-testid=clip-frame]')).toHaveAttribute('src', /start=41/);

  // One player at a time: another shape's clip replaces it.
  if (withVideo > 1) {
    await page.getByTestId('chord-video').nth(1).click();
    await expect(page.locator('iframe')).toHaveCount(1);
    await expect(page.getByTestId('clip-panel')).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test('print hides the video buttons and the panel', async ({ page }) => {
  await stubVideoHost(page, STUB_READY);
  await typedChart(page);
  await page.getByTestId('chord-video').first().click();
  await page.getByTestId('clip-accept').click();
  await expect(page.getByTestId('clip-panel')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('clip-panel')).toBeHidden();
  await expect(page.getByTestId('chord-video').first()).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await expect(page.getByTestId('clip-panel')).toBeVisible();
});

test('offline, or when the player reports an error, the sampled strum plays instead and one line says so', async ({ page, context }) => {
  const seen = await stubVideoHost(page, STUB_ERROR);
  await typedChart(page);
  await spyOnSound(page);

  // The player says it cannot play: the frame goes, the strum plays, the diagram lights.
  await page.getByTestId('chord-video').first().click();
  await page.getByTestId('clip-accept').click();
  await expect(page.getByTestId('clip-failed')).toHaveText('The video could not load. The strum plays instead.');
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect.poll(async () => (await soundSpy(page)).played.length).toBe(1);
  expect((await soundSpy(page)).played[0]!.sound).toBe('guitar');
  await expect(page.getByTestId('clip-open')).toBeVisible();
  expect(await axeSeriousViolations(page)).toEqual([]);
  await page.getByTestId('clip-close').click();

  // Offline: the site is not even tried.
  const asked = seen.length;
  await context.setOffline(true);
  await page.getByTestId('chord-video').first().click();
  await expect(page.getByTestId('clip-failed')).toHaveText("You're offline, so the video could not load. The strum plays instead.");
  await expect.poll(async () => (await soundSpy(page)).played.length).toBe(2);
  expect(seen.length).toBe(asked);
  await context.setOffline(false);
});

test('on a phone the panel is a sheet over the lower half, with the chord box above the video', async ({ page }) => {
  await stubVideoHost(page, STUB_READY);
  await page.setViewportSize({ width: 390, height: 844 });
  await typedChart(page);
  await page.getByTestId('chord-video').first().click();
  await page.getByTestId('clip-accept').click();
  const panel = page.getByTestId('clip-panel');
  await expect(panel).toHaveAttribute('data-phase', 'ready');
  const box = (await panel.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(844, 0);
  expect(box.height).toBeLessThanOrEqual(844 * 0.62 + 1);
  expect(box.y).toBeGreaterThan(844 * 0.3);
  const stage = (await page.getByTestId('clip-stage').boundingBox())!;
  expect(stage.width / stage.height).toBeCloseTo(16 / 9, 1);
  const chordBox = (await panel.locator('svg.ch-box').boundingBox())!;
  expect(chordBox.y + chordBox.height).toBeLessThanOrEqual(stage.y + 1);
  expect(await axeSeriousViolations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('chord tones: written for an alto saxophone, the chart shows A7 as A, C sharp, E, G, with no Guitar shapes', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./?testClock=1');
  await walkWizard(page, { mic: 'decline', instrument: /Alto sax/ });
  await page.goto('./#/charts');
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await page.getByLabel('Chords in order').fill('C7 Dm7 | Fmaj7');
  await page.getByRole('button', { name: 'Add these chords' }).click();

  // Chord tones is the first view and the one a saxophonist sees first.
  await expect(page.getByRole('radio', { name: 'Chord tones' })).toBeChecked();
  const first = page.getByTestId('tones-chord').first();
  await expect(first.getByTestId('tones-symbol')).toHaveText('A7');
  await expect(first.getByTestId('tones-concert')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Guitar shapes' })).toHaveCount(0);
  await expect(first.locator('.ch-tone-name')).toHaveText(['A', 'C♯', 'E', 'G']);
  await expect(first.locator('[data-guide=true]')).toHaveCount(2);
  await expect(first.locator('[data-guide=true]').first()).toContainText('guide tone');
  expect(await axeSeriousViolations(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a guitarist opens a chart on Guitar shapes, a stored choice wins, and an empty chart opens on Page', async ({ page }) => {
  const errors = watchErrors(page);
  // Settings as a guitarist who has finished setup (the wizard offers voices and band instruments).
  await seedBaritone(page, { instrumentId: 'guitar' });
  await page.goto('./#/charts');

  // An empty chart shows the page and its list, where chords are added.
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await expect(page).toHaveURL(/#\/charts\/.+/);
  await expect(page.getByRole('radio', { name: 'Page' })).toBeChecked();
  await page.getByLabel('Chords in order').fill('C7 Dm7 | Fmaj7');
  await page.getByRole('button', { name: 'Add these chords' }).click();

  // With chords in it, the same chart reads as Guitar shapes for a guitarist (no choice made yet).
  await page.reload();
  await expect(page.getByTestId('screen-chords-chart')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Guitar shapes' })).toBeChecked();
  await expect(page.getByTestId('chart-chord')).toHaveCount(3);

  // A choice made by the player is remembered and wins over the default.
  await page.getByRole('radio', { name: 'Page' }).check({ force: true });
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Page' })).toBeChecked();
  expect(errors).toEqual([]);
});
