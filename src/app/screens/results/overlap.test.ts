// The results half of the general overlap test (owner's two standing rules, D-055 and D-056; ledger OR-194; the app half is
// e2e/overlap.spec.ts). Results needs real slips to open note details, so it runs on the results story page (the real
// ResultsScreen over a fake session) with `shell=1`: inside the real app shell, so the floating Tuner and Metronome icons, the
// Metronome window (floating on wide, a strip on narrow) and the pinned bar are the real ones. The checker is
// src/testkit/overlap.ts; read its header for what counts as overlap and the narrow exceptions. Four widths: 320x640,
// 390x844, 1024x768, 1280x800. Run by `pnpm test` (vitest), about a minute.
import { chromium, type Browser, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkLayout, problemLines, type LayoutOptions } from '../../../testkit/overlap.ts';

const WIDTHS = [
  { w: 320, h: 640 },
  { w: 390, h: 844 },
  { w: 1024, h: 768 },
  { w: 1280, h: 800 },
] as const;

let server: ViteDevServer;
let browser: Browser;
let base = '';

beforeAll(async () => {
  server = await createServer({ configFile: new URL('../../../../vite.config.ts', import.meta.url).pathname, logLevel: 'silent', server: { port: 0, hmr: false, host: '127.0.0.1' }, clearScreen: false });
  await server.listen();
  const addr = server.httpServer!.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  browser = await chromium.launch({ executablePath: process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function open(w: number, h: number, query: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  await page.goto(`${base}/src/app/screens/results/story/index.html?${query}&shell=1`);
  await page.waitForSelector('[data-testid="listen-button"]', { timeout: 60_000 });
  await page.waitForTimeout(800);
  return page;
}

async function look(page: Page, label: string, o: LayoutOptions = {}): Promise<string[]> {
  return problemLines(`${label} @${page.viewportSize()!.width}`, await checkLayout(page, o));
}

/** The review's note targets (an svg group per note) are judged apart: see the expected failure below. */
const NOTE_TARGETS = 'svg g[role="button"]';

describe('results never overlap (R-A, R-B), four widths', () => {
  for (const { w, h } of WIDTHS) {
    it(`${w}x${h}: at rest, Listen sounding, note details open and the diagnostics dialog; on a phone the content scrolls clear of the pinned bar`, async () => {
      const page = await open(w, h, 'state=practice&short=1');
      const found: string[] = [];
      const o: LayoutOptions = { exceptControls: NOTE_TARGETS };
      // At rest. The pinned bottom bar on a phone (owner has not ruled) is the one listed exception: the checker looks at it
      // only at scroll end, where it asserts that the content has been scrolled fully clear of it.
      found.push(...(await look(page, 'results at rest', o)));

      // Listen sounding: a Stop in the window at every scroll position. The playback is started again whenever it ran out,
      // so the test is about where Stop sits while something sounds, never about how long the excerpt lasts.
      const listen = async (): Promise<void> => {
        if (await page.$('[data-testid="results-stop"]')) return;
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.click('[data-testid="listen-button"]');
        await page.waitForSelector('[data-testid="results-stop"]');
      };
      await listen();
      found.push(...(await look(page, 'results, Listen sounding', { ...o, sounding: true, keepSounding: listen })));
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('[data-testid="results-stop"]');

      await page.click('[data-testid="next-slip"]');
      await page.waitForSelector('[data-testid="note-inspector"]');
      await page.waitForTimeout(300);
      found.push(...(await look(page, 'results, note details open after Next mistake', o)));

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('.res-diag-button');
      await page.waitForSelector('[role="dialog"]');
      found.push(...(await look(page, 'results, diagnostics dialog open', o)));
      await page.context().close();
      expect(found).toEqual([]);
    }, 180_000);

    // KNOWN DEFECT (larger than a spacing fix, for the owner): a review note is a tap target 11 to 15 px wide (the notes sit
    // 11 to 15 px apart on a phone-width staff, 15 px on a desktop one), against the 24 x 24 px least, and each target is cut
    // by the score's own box. Widening the targets makes neighbours overlap; the fix is a design choice (a bigger staff, or
    // tapping the nearest note). The test fails today and must fail the day it is fixed, when `it.fails` becomes `it`.
    it.fails(`${w}x${h}: KNOWN DEFECT: the review's note targets are 24 x 24 px and not cut by the score's box`, async () => {
      const page = await open(w, h, 'state=practice&short=1');
      const found = await look(page, 'review note targets', { onlyControls: NOTE_TARGETS, noOverlap: true });
      await page.context().close();
      expect(found).toEqual([]);
    }, 120_000);

    // KNOWN DEFECT on wide windows: the Metronome window floats at the bottom right over the page (the review notes, "How it
    // went", the diagnostics button) wherever the page is. On a phone it is a strip in the flow and the test passes.
    const wide = w >= 1024;
    (wide ? it.fails : it)(`${w}x${h}: ${wide ? 'KNOWN DEFECT: ' : ''}the Metronome running covers nothing`, async () => {
      const page = await open(w, h, 'state=practice&short=1');
      await page.click('button.app-metronome');
      await page.waitForSelector('[data-testid="metronome-panel"]');
      await page.click('[data-testid="metronome-toggle"]');
      await page.waitForSelector('[data-testid="metronome-panel"][data-running="true"]');
      const found = await look(page, 'results, Metronome running', { exceptControls: NOTE_TARGETS });
      await page.context().close();
      expect(found).toEqual([]);
    }, 120_000);
  }
});

// Held short is drawn large enough to see (owner, D-097; ledger OR-189): the held bar, the dashed rest and the end mark are
// measured against a note head in the same score, in screen pixels, at a phone and a desktop window. The owner's point was
// that the earlier mark was too faint to notice at a glance; a regression to a hairline fails here.
describe('Held short is large enough to see', () => {
  for (const { w, h } of [WIDTHS[1], WIDTHS[3]]) {
    it(`${w}x${h}: the held bar is at least half a note head tall and the end mark one and a half heads tall, with a line at least 1.5 px thick`, async () => {
      const page = await open(w, h, 'state=practice&short=1');
      const m = await page.evaluate(() => {
        // A note head is one staff space tall; a staff is four spaces from its top line to its bottom line.
        const heads = [...document.querySelectorAll<SVGGraphicsElement>('.vf-stave')].map((e) => ({ height: e.getBoundingClientRect().height / 4 })).filter((r) => r.height > 0);
        const marks = [...document.querySelectorAll('.rv-short')].map((g) => {
          const held = g.querySelector('.rv-short-held')!.getBoundingClientRect();
          const end = g.querySelector('.rv-short-end') as SVGGraphicsElement;
          const rest = g.querySelector('.rv-short-missing') as SVGGraphicsElement | null;
          return { heldH: held.height, heldW: held.width, endH: end.getBoundingClientRect().height, endStroke: Number.parseFloat(getComputedStyle(end).strokeWidth) * (end.getScreenCTM()?.a ?? 1), restStroke: rest ? Number.parseFloat(getComputedStyle(rest).strokeWidth) * (rest.getScreenCTM()?.a ?? 1) : null };
        });
        const headH = heads.map((r) => r.height).sort((a, b) => a - b)[Math.floor(heads.length / 2)] ?? 0;
        return { headH, marks };
      });
      await page.context().close();
      expect(m.marks.length, 'three notes held short').toBeGreaterThanOrEqual(3);
      expect(m.headH).toBeGreaterThan(4);
      for (const k of m.marks) {
        expect(k.heldH, `held bar ${k.heldH} px against a head of ${m.headH}`).toBeGreaterThanOrEqual(m.headH * 0.5);
        expect(k.endH, `end mark ${k.endH} px against a head of ${m.headH}`).toBeGreaterThanOrEqual(m.headH * 1.5);
        expect(k.endStroke, 'end mark line').toBeGreaterThanOrEqual(1.5);
        if (k.restStroke !== null) expect(k.restStroke, 'dashed rest line').toBeGreaterThanOrEqual(1);
      }
    }, 120_000);
  }
});
