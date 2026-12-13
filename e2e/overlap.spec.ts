// The general overlap and reachability test (owner's two standing rules, D-055 and D-056; ledger OR-194).
// It walks the app in Chromium against the production build at four widths and, in every state, runs the checker in
// src/testkit/overlap.ts at scroll top, middle and end: nothing fixed, sticky or floating meets a control, text or
// notation; no sideways scroll; every control has a 24 x 24 px hit box and is not cut by its container; and while
// something sounds a Stop is inside the window at every scroll position. The results screen has its own story-page
// half in src/app/screens/results/overlap.test.ts (it needs real slips to open note details).
// A known defect that is too large to fix here is a `test.fail` whose title says what overlaps what (see KNOWN below).
import { expect, test, type Page } from '@playwright/test';
import { makeAttempt, makeProfile } from '../src/store/test-data.ts';
import { walkWizard } from './loop/flow.ts';
import { seedBaritone } from './pitch-needle/voice.ts';
import { checkLayout, problemLines, type LayoutOptions } from '../src/testkit/overlap.ts';

const executablePath = process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium';
test.use({
  permissions: ['microphone'],
  launchOptions: {
    executablePath,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});
test.beforeEach(() => test.skip(test.info().project.name !== 'chromium', 'chromium project only'));

const WIDTHS = [
  { w: 320, h: 640 },
  { w: 390, h: 844 },
  { w: 1024, h: 768 },
  { w: 1280, h: 800 },
] as const;

const CHORDS = 'Dm7 | G7 | Cmaj7 | Am7 | Dm7 | G7sus | Cmaj7 | Am7 D7 | Gm7 | C7 | Fmaj7 | Bb7';

/** Looks at the current state and fails (softly, so every state of a test is reported) with the problems found. */
async function look(page: Page, label: string, o: LayoutOptions = {}): Promise<void> {
  const probes = await checkLayout(page, o);
  const size = page.viewportSize()!;
  expect.soft(problemLines(`${label} @${size.width}`, probes), label).toEqual([]);
}

/** A player with twelve tries in History (profile and attempts written straight into the app's store), then a reload. */
async function seedHistory(page: Page): Promise<void> {
  const profile = makeProfile({ xp: 1900, rank: 3, activeInstrumentId: 'sax-alto', instruments: { 'sax-alto': makeProfile().instruments['flute']! } });
  const attempts = Array.from({ length: 12 }, (_, i) => makeAttempt(i));
  await page.evaluate(
    ({ p, a }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('srt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['profile', 'attempts'], 'readwrite');
          tx.objectStore('profile').put(p);
          for (const x of a) tx.objectStore('attempts').put(x);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { p: profile, a: attempts },
  );
  await page.reload();
}

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Sightread' }).getByRole('link', { name });

async function typeChart(page: Page, chords = CHORDS): Promise<void> {
  await nav(page, 'Charts').click();
  await page.getByRole('button', { name: 'Type the chords instead' }).click();
  await expect(page).toHaveURL(/#\/charts\/.+/);
  await page.getByRole('textbox', { name: 'Chart title' }).fill('Autumn changes');
  await page.getByLabel('Chords in order').fill(chords);
  await page.getByRole('button', { name: 'Add these chords' }).click();
}

/** Keeps something sounding: starts "Play all" again if its Stop is gone (a sound can run out on a loaded machine). */
const keepPlayAll = (page: Page) => async (): Promise<void> => {
  if ((await page.getByRole('button', { name: 'Stop', exact: true }).count()) > 0) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: 'Play all' }).first().click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true }).first()).toBeVisible();
};

for (const { w, h } of WIDTHS) {
  const at = `${w}x${h}`;
  const suite = (name: string, body: (page: Page) => Promise<void>, timeout = 120_000) =>
    test(`${name} at ${at}`, async ({ page }) => {
      test.setTimeout(timeout);
      await page.setViewportSize({ width: w, height: h });
      await body(page);
    });

  suite('Learn, the instrument picker dialog and the settings sections never overlap', async (page) => {
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
    await look(page, 'Learn');
    await page.getByRole('button', { name: 'Instrument: Alto saxophone. Change' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await look(page, 'instrument picker dialog');
    await page.keyboard.press('Escape');
    for (const s of ['', 'audio', 'display', 'practice', 'accessibility', 'data', 'about', 'advanced']) {
      await page.evaluate((x) => (location.hash = x ? `#/settings/${x}` : '#/settings'), s);
      await expect(page.getByTestId('screen-settings')).toBeVisible();
      await look(page, `Settings ${s || 'profile'}`);
    }
    await page.getByTestId('screen-settings').locator('button[aria-expanded="false"]').first().click();
    await look(page, 'Settings Advanced with the dictionary open');
  });

  suite('Charts: the list, and a chart in each view at rest and with Play all sounding, never overlap', async (page) => {
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await nav(page, 'Charts').click();
    await look(page, 'Charts list, empty');
    await typeChart(page);
    for (const view of ['Chord tones', 'Page']) {
      const radio = page.getByRole('radio', { name: view });
      if (await radio.isEnabled().catch(() => false)) await radio.check({ force: true });
      await look(page, `chart, ${view}, at rest`);
      await page.getByRole('button', { name: 'Play all' }).first().click();
      await expect(page.getByRole('button', { name: 'Stop', exact: true }).first()).toBeVisible();
      await look(page, `chart, ${view}, Play all sounding`, { sounding: true, keepSounding: keepPlayAll(page) });
      await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
    }
    await nav(page, 'Charts').click();
    await look(page, 'Charts list, with a chart');
  });

  suite('Charts as a guitar player: Guitar shapes at rest and with Play all sounding never overlap', async (page) => {
    await seedBaritone(page, { instrumentId: 'guitar' });
    await typeChart(page);
    await page.getByRole('radio', { name: 'Guitar shapes' }).check({ force: true });
    await look(page, 'chart, Guitar shapes, at rest');
    await page.getByRole('button', { name: 'Play all' }).first().click();
    await expect(page.getByRole('button', { name: 'Stop', exact: true }).first()).toBeVisible();
    await look(page, 'chart, Guitar shapes, Play all sounding', { sounding: true, keepSounding: keepPlayAll(page) });
  });

  suite('Play: the list, a chart and each panel never overlap', async (page) => {
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await nav(page, 'Play').click();
    await look(page, 'Play list, empty');
    await typeChart(page);
    await nav(page, 'Play').click();
    await look(page, 'Play list, with a chart');
    await page.getByRole('link', { name: /Autumn changes/ }).first().click();
    await expect(page).toHaveURL(/#\/play\/.+/);
    await look(page, 'Play chart, at rest');

    await page.getByTestId('play-changes-button').click();
    await expect(page.getByTestId('play-changes')).toBeVisible();
    await look(page, 'Play chart, Play the changes open');
    await page.getByTestId('changes-range-open').click();
    await look(page, 'Play chart, Play the changes, bar-range pop-over open');
    await page.keyboard.press('Escape');
    await page.getByTestId('play-changes-button').click();

    await page.getByTestId('reharmonize-button').click();
    await expect(page.getByTestId('reharmonize')).toBeVisible();
    await look(page, 'Play chart, Reharmonize open');
    const hear = page.getByTestId('reharm-hear-original');
    await hear.click();
    await expect(hear).toHaveText('Stop');
    const again = async (): Promise<void> => {
      if ((await hear.textContent()) === 'Stop') return;
      await page.evaluate(() => window.scrollTo(0, 0));
      await hear.click();
    };
    await look(page, 'Play chart, Reharmonize, Hear original sounding', { sounding: true, keepSounding: again });
  });

  suite('the Tuner popover never covers another floater and fits the window', async (page) => {
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Tuner' }).click();
    await expect(page.getByTestId('tuner-panel')).toBeVisible();
    await look(page, 'Learn, Tuner popover open');
  });

  // KNOWN DEFECT on wide windows (1024 and 1280, where a floating window is drawn): the Metronome window floats at the bottom
  // right of the page over the content under it (Learn: the Start button at 1024; a chart in Charts: the chord tiles at 1024 and
  // 1280). Fixing it means giving the window its own room (a side gutter or a docked strip on every width), a design change for the
  // owner. On a phone the strip is in the flow and passes; on Play the window does not meet the content at any width. The
  // cases below that fail today are `test.fail` and must fail the day they are fixed.
  const floatsOver = (screen: 'Learn' | 'chart in Charts'): boolean => (screen === 'Learn' ? w === 1024 : w >= 1024);
  const metronome = async (page: Page, where: string): Promise<void> => {
    await page.getByRole('button', { name: 'Metronome' }).click();
    await expect(page.getByTestId('metronome-panel')).toBeVisible();
    await page.getByTestId('metronome-toggle').click();
    await expect(page.getByTestId('metronome-panel')).toHaveAttribute('data-running', 'true');
    await look(page, `${where}, Metronome running`);
  };
  test(`${floatsOver('Learn') ? 'KNOWN DEFECT: ' : ''}Learn with the Metronome running covers nothing at ${at}`, async ({ page }) => {
    test.fail(floatsOver('Learn'), 'the floating Metronome window covers the Start button at 1024');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: h });
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
    await metronome(page, 'Learn');
  });
  test(`${floatsOver('chart in Charts') ? 'KNOWN DEFECT: ' : ''}a chart in Charts with the Metronome running covers nothing at ${at}`, async ({ page }) => {
    test.fail(floatsOver('chart in Charts'), 'the floating Metronome window covers the chord tiles at 1024 and 1280');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: h });
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await typeChart(page);
    await metronome(page, 'chart in Charts');
  });
  suite('a chart in Play with the Metronome running covers nothing', async (page) => {
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await typeChart(page);
    await nav(page, 'Play').click();
    await page.getByRole('link', { name: /Autumn changes/ }).first().click();
    await expect(page).toHaveURL(/#\/play\/.+/);
    await metronome(page, 'chart in Play');
  });

  suite('Progress, History and a History try detail never overlap', async (page) => {
    await seedBaritone(page, { instrumentId: 'sax-alto' });
    await seedHistory(page);
    await page.evaluate(() => (location.hash = '#/progress'));
    await expect(page.getByTestId('screen-progress')).toBeVisible({ timeout: 15_000 });
    await look(page, 'Progress overview');
    await page.evaluate(() => (location.hash = '#/progress/history'));
    await expect(page.locator('a[href*="#/progress/history/"]').first()).toBeVisible({ timeout: 15_000 });
    await look(page, 'History');
    await page.locator('a[href*="#/progress/history/"]').first().click();
    await expect(page).toHaveURL(/#\/progress\/history\/.+/);
    await page.waitForTimeout(500);
    await look(page, 'History try detail');
  });

  suite(
    'the setup wizard steps never overlap',
    async (page) => {
      await page.goto('./?testClock=1');
      const steps: string[] = [];
      await walkWizard(page, {
        mic: 'allow',
        visit: async (name) => {
          steps.push(name);
          await look(page, `wizard ${name}`);
        },
      });
      expect(steps.length).toBeGreaterThan(4);
    },
    180_000,
  );

  suite(
    'the read-through and the try during count-in never overlap',
    async (page) => {
      await page.goto('./?testClock=1');
      await walkWizard(page, { mic: 'decline', instrument: /^Alto saxophone/ });
      await typeChart(page, 'Dm7 G7 | Cmaj7 | Am7 D7 | Gm7 C7');
      await page.getByRole('link', { name: 'Play over this chart' }).click();
      await page.getByTestId('play-changes-button').click();
      await page.getByTestId('changes-start').click();
      const scan = page.getByTestId('screen-practice.scan');
      await expect(scan).toHaveAttribute('data-state', 'scanning', { timeout: 30_000 });
      await expect(scan.locator('[data-expected-idx]').first()).toBeVisible({ timeout: 30_000 });
      await look(page, 'read-through');
      await page.getByRole('button', { name: 'Start playing' }).click();
      await expect(page.getByTestId('screen-practice.play')).toBeVisible({ timeout: 30_000 });
      await look(page, 'try during count-in');
    },
    180_000,
  );
}

test('the checker itself: a planted fixed box over text, a 10 px button and a wide box are each reported', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    const over = document.createElement('div');
    over.style.cssText = 'position:fixed;left:0;top:30%;width:60%;height:10%;background:red;z-index:99999';
    over.dataset.testid = 'planted-overlay';
    document.body.appendChild(over);
    const tiny = document.createElement('button');
    tiny.textContent = 'x';
    tiny.style.cssText = 'display:block;width:10px;height:10px;padding:0';
    document.querySelector('main')!.appendChild(tiny);
    const wide = document.createElement('div');
    wide.style.cssText = 'width:600px;height:4px';
    document.querySelector('main')!.appendChild(wide);
  });
  const lines = problemLines('planted', await checkLayout(page));
  expect(lines.some((l) => /overlap: .* is under div/.test(l)), lines.join('\n')).toBe(true);
  expect(lines.some((l) => /hit box: button/.test(l)), lines.join('\n')).toBe(true);
  expect(lines.some((l) => /horizontal scroll/.test(l)), lines.join('\n')).toBe(true);
});

// The Metronome strip on a phone is a bar in the page flow (D-106): its height is limited to 30 percent of the window so the
// screen under it keeps room (OR-166). Measured open and running, on Learn.
/** Opens the Metronome and starts it, then returns the strip's height as a share of the window height. */
async function stripShare(page: Page, w: number, h: number): Promise<number> {
  await page.setViewportSize({ width: w, height: h });
  await seedBaritone(page, { instrumentId: 'sax-alto' });
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Metronome' }).click();
  await page.getByTestId('metronome-toggle').click();
  await expect(page.getByTestId('metronome-panel')).toHaveAttribute('data-running', 'true');
  return page.evaluate(() => document.querySelector('.mtr-dock')!.getBoundingClientRect().height / window.innerHeight);
}

// Literal titles, so the ledger can cite them (OR-166).
test('the Metronome strip takes at most 30 percent of the window height at 320x640', async ({ page }) => {
  expect(await stripShare(page, 320, 640)).toBeLessThanOrEqual(0.3);
});

test('the Metronome strip takes at most 30 percent of the window height at 390x844', async ({ page }) => {
  expect(await stripShare(page, 390, 844)).toBeLessThanOrEqual(0.3);
});
