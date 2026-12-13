// Shared steps of the practice-loop specs (onboarding, setup, the page's take plan).
import { expect, type Page } from '@playwright/test';
import type { PagePlan } from './node-helpers.ts';

/** Seconds from the capture origin to bar 1 beat 1 (`?testClockSec=`): room for a 2-bar count-in at slow tempos. */
export const LOOP_T0_SEC = 10;

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !/favicon\.ico$/.test(res.url())) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

/**
 * Ready has one action (owner request 2026-12-11): "Start my first scale" (or piece). Specs that want Home start it, wait
 * for the first try's screen, and open Home from there (the tab bar is not drawn while a try is being read).
 */
export async function startFromReadyThenHome(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Start my first (scale|piece)$/ }).click();
  await expect(page.getByTestId(/^screen-practice\./)).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => (location.hash = '#/'));
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
}

export interface WizardWalk {
  /** Allow the microphone (fake device) or decline it with Not now. */
  mic: 'allow' | 'decline';
  /** The instrument card's accessible name. Default Flute. */
  instrument?: RegExp;
  /** Called on every step and stage, by name (screenshots, axe). */
  visit?: (name: string) => Promise<void>;
  /**
   * Ready's main button opens the first try (R91: a difficulty 1 scale, straight on its read-through, for an instrument
   * with scales); the default starts it too and then opens Home.
   */
  finish?: 'home' | 'first-scale';
  /**
   * Home's difficulty when the walk ends. Everyone starts at difficulty 1; difficulties 1 and 2 are scales (R89, R91),
   * which have no cover and no piece, so the loop specs (which read a piece) step Home to 3, the first sight-reading
   * difficulty, in Practice by default. Pass 1 to stay on the difficulty 1 Home.
   */
  level?: number;
}

/** The first difficulty that serves pieces for an instrument with scales (R91: 1 simple scales, 2 harder scales, 3 sight reading). */
export const FIRST_PIECE_DIFFICULTY = 3;

/**
 * The setup wizard (round 3, R74): Welcome, Instrument, Sound check (Microphone, Hear you skipped, Timing skipped:
 * the fake microphone hears no clicks) and Ready. Leaves the app on Home, or on the first scale's read-through.
 */
export async function walkWizard(page: Page, o: WizardWalk): Promise<void> {
  const visit = async (name: string): Promise<void> => o.visit?.(name);
  const welcome = page.getByTestId('screen-welcome');
  await expect(welcome).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/#\/welcome$/);
  await visit('welcome');
  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page.getByTestId('ob-instrument')).toBeVisible();
  await visit('onboarding-instrument');
  await page.getByRole('radio', { name: o.instrument ?? /Flute/ }).check();
  await visit('onboarding-instrument-picked');
  await page.getByRole('button', { name: 'Next: sound check' }).click();
  await expect(page.getByTestId('ob-mic')).toBeVisible();
  await visit('onboarding-mic');
  if (o.mic === 'allow') {
    await page.getByRole('button', { name: 'Allow microphone' }).click();
    // Hear you opens in the same screen: skipped here (Match a note is the place for tuning).
    await expect(page.getByTestId('ob-hear')).toBeVisible({ timeout: 15_000 });
    await visit('onboarding-hear');
    // Let the capture worker finish loading first: skipping stops it, and a worker stopped mid-load leaves module
    // requests that Playwright never sees finish, so a later waitForLoadState('networkidle') would hang (dev server).
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Skip this check' }).click();
    // Timing: skipped (the fake microphone hears no clicks). The test clock runs with RTL 0.
    await expect(page.getByTestId('calibration-card')).toBeVisible({ timeout: 15_000 });
    await visit('onboarding-timing');
    await page.getByRole('button', { name: 'Skip for now' }).click();
  } else {
    await page.getByRole('button', { name: 'Not now' }).click();
  }
  await expect(page.getByTestId('ob-ready')).toBeVisible();
  await visit('onboarding-ready');
  if (o.finish === 'first-scale') {
    await page.getByRole('button', { name: 'Start my first scale' }).click();
    // A scale has no cover (R68): the read-through opens at once.
    await expect(page.getByTestId('screen-practice.scan')).toHaveAttribute('data-state', 'scanning', { timeout: 30_000 });
  } else {
    await startFromReadyThenHome(page);
    const level = o.level ?? FIRST_PIECE_DIFFICULTY;
    if (level > 1) {
      await chooseMode(page, 'practice');
      await setDifficulty(page, level);
    }
  }
}

/** Setup with the test clock, ending on Home at difficulty 3 in Practice (see `WizardWalk.level`). `mic`: allow it (fake device) or decline with Not now. */
export async function onboard(page: Page, mic: 'allow' | 'decline'): Promise<void> {
  await page.goto(`./?testClock=1&testClockSec=${LOOP_T0_SEC}`);
  await walkWizard(page, { mic });
}

/** Home's Start (R90): one button, "Start", at every difficulty; the "Keep my score" box says whether the try counts. */
export const START_NAME = /^Start$/;

/** Output lives in Settings > Sound (05 section 5.1): open it, pick `label`, and come back to Home. */
export async function chooseOutput(page: Page, label: string): Promise<void> {
  await page.evaluate(() => (location.hash = '#/settings/audio'));
  await page.getByRole('combobox', { name: 'Output' }).selectOption({ label });
  await page.evaluate(() => (location.hash = '#/'));
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 15_000 });
}

/**
 * Ticks or unticks Home's "Keep my score" (R90): ticked is the ranked mode, unticked is Practice. A box that is
 * unavailable (no timing measured, no microphone) stays unticked, as the old Ranked segment stayed unselected.
 */
export async function chooseMode(page: Page, mode: 'ranked' | 'practice'): Promise<void> {
  const keep = page.getByTestId('screen-home').getByRole('checkbox', { name: 'Keep my score' });
  if (mode === 'ranked') await keep.check();
  else await keep.uncheck();
}

/**
 * Steps Home's difficulty to `level`: the stepper in the form on desktop, in the setup sheet on phones (closed again after).
 * Difficulties 1 and 2 are scales (R89, R91), so a spec that needs a piece steps to 3 in Practice (the stepper is
 * read-only while "Keep my score" is ticked).
 */
export async function setDifficulty(page: Page, level: number): Promise<void> {
  const chip = page.locator('[data-chip="difficulty"]');
  const phone = await chip.isVisible();
  if (phone) await chip.click();
  const row = page.locator('[data-setup-slot="difficulty"]');
  const value = async (): Promise<number> => Number.parseInt((await row.locator('.ui-stepper-value').textContent()) ?? '', 10);
  for (let i = 0; i < 12 && (await value()) !== level; i++) {
    await row.getByRole('button', { name: (await value()) < level ? /^Increase/ : /^Decrease/ }).click();
  }
  expect(await value()).toBe(level);
  if (phone) {
    await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByTestId('setup-sheet')).toHaveCount(0);
  }
}

/**
 * Home setup: Practice (unticked), difficulty 3 (1 and 2 are scales, R89 and R91), wired headphones (no count-in recheck
 * on speakers), then Start.
 */
export async function setupAndStart(page: Page): Promise<void> {
  await chooseOutput(page, 'Wired headphones');
  await chooseMode(page, 'practice');
  await setDifficulty(page, FIRST_PIECE_DIFFICULTY);
  await page.getByRole('button', { name: START_NAME }).click();
  await expect(page.getByTestId('scan-cover')).toBeVisible({ timeout: 30_000 });
}

export async function pagePlan(page: Page): Promise<PagePlan> {
  return page.evaluate(() => {
    const s = (window as unknown as { __sr: { session: { plan: { inst: { id: string }; bpm: number; beatsPerBar: number; endSec: number; expected: unknown[] } | null } } }).__sr.session;
    const p = s.plan;
    if (!p) throw new Error('no plan');
    return { instrumentId: p.inst.id, bpm: p.bpm, beatsPerBar: p.beatsPerBar, endSec: p.endSec, expected: p.expected } as PagePlan;
  });
}

/**
 * Stores a measured timing check for the route the page would use, the way a passed check does, then reloads Home
 * (R90: "Timing calibrated"). The test clock runs with RTL 0, so this is only for the specs that look at the
 * calibrated look or at "Keep my score" being allowed.
 */
export async function storeCalibration(page: Page, roundTripMs = 95, outputMode: 'speakers' | 'wired' | 'bluetooth' = 'speakers'): Promise<void> {
  await page.evaluate(async ([ms, mode]) => {
    const sr = (window as unknown as { __sr: { audio: { setOutputMode?(m: string): void; unlock?(): Promise<{ routeKey: string; outputMode: string }> }; session: { ensureAudio(): Promise<{ routeKey: string; outputMode: string }> } } }).__sr;
    // The route's key includes the output mode, and the backend learns it from the practice setup: say it here.
    sr.audio.setOutputMode?.(mode);
    // The route is read from the backend, which has just been told the mode. `session.ensureAudio()` answers with the route the
    // session opened first (the default output, speakers) and so stored the record under another key than the one Home looks up
    // after the reload; that was why Home never showed the timing as measured (found 2026-12-13, D-108).
    const route = await (sr.audio.unlock ? sr.audio.unlock() : sr.session.ensureAudio());
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('srt');
      req.onsuccess = () => {
        const tx = req.result.transaction('calibrations', 'readwrite');
        tx.objectStore('calibrations').put({
          routeKey: route.routeKey, platform: 'web', outputMode: route.outputMode, method: 'loopback', roundTripMs: ms, spreadMs: 1, clicksDetected: 10,
          clickLeakDb: -30, noiseFloorDb: -70, templates: {}, sanityToneCents: 1, aecSuspected: false, clockRateError: null, measuredAt: new Date().toISOString(), stale: false,
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, [roundTripMs, outputMode] as const);
  await page.reload();
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 30_000 });
}

/**
 * Raises the player's difficulty (the profile's level for the chosen instrument and Home's saved difficulty), the way
 * accepting a move-up offer does, then reloads. Difficulties 1 and 2 are scales (R89, R91), so the specs that need a
 * piece raise it to 3 or more.
 */
export async function raiseDifficulty(page: Page, level: number): Promise<void> {
  await page.evaluate(async (to) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('srt');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['profile', 'kv'], 'readwrite');
        const profiles = tx.objectStore('profile');
        const all = profiles.getAll();
        all.onsuccess = () => {
          for (const p of all.result as { id: string; activeInstrumentId: string; instruments: Record<string, { level: number }> }[]) {
            const inst = p.instruments[p.activeInstrumentId];
            if (inst) inst.level = to;
            profiles.put(p);
          }
        };
        const kv = tx.objectStore('kv');
        const cur = kv.get('settings');
        cur.onsuccess = () => {
          const s = cur.result as { practice: { level: number | 'random' } } | undefined;
          if (s) {
            s.practice.level = to;
            kv.put(s, 'settings');
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, level);
  await page.reload();
  await expect(page.getByTestId('screen-home')).toBeVisible({ timeout: 30_000 });
}
