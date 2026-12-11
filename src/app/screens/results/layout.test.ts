// Round 4 layout rules, measured in a real browser (the rules are about where things land, which jsdom cannot tell):
// R-A, a control you need never scrolls away while something sounds; R-B, controls and content never overlap.
// It serves the app's own CSS and the results story page from an in-process Vite server, and drives Chromium at the
// three sizes the owner checks: 1280x800, 390x844 and 320x640.
import { chromium, type Browser, type Page } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToneDegree } from '../chords/ChordTonesView.tsx';

const SIZES = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'small', width: 320, height: 640 },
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

type Rect = { top: number; bottom: number; left: number; right: number };
const meets = (a: Rect, b: Rect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

async function open(size: (typeof SIZES)[number], url: string, ready: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  const page = await ctx.newPage();
  await page.goto(`${base}${url}`);
  await page.waitForSelector(ready, { timeout: 60_000 });
  await page.waitForTimeout(800);
  return page;
}

const rectOf = (page: Page, sel: string): Promise<Rect | null> =>
  page.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  }, sel);

describe('results: Stop stays in view while Listen or Slower sounds (R-A)', () => {
  for (const size of SIZES) {
    it(`${size.name} ${size.width}x${size.height}: at every scroll position, covering neither the score nor the pinned bar`, async () => {
      const page = await open(size, '/src/app/screens/results/story/index.html?state=practice', '[data-testid="listen-button"]');
      await page.click('[data-testid="slower-button"]');
      await page.waitForSelector('[data-testid="results-stop"]');
      const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(max).toBeGreaterThan(0);
      for (const y of [0, Math.round(max / 3), Math.round((2 * max) / 3), max]) {
        // On a loaded machine the playback can run out before the last position is measured: start it again, so the
        // test is about where Stop sits while something sounds, never about how long the excerpt lasts.
        if (!(await page.$('[data-testid="results-stop"]'))) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.click('[data-testid="slower-button"]');
          await page.waitForSelector('[data-testid="results-stop"]');
        }
        await page.evaluate((v) => window.scrollTo(0, v), y);
        await page.waitForTimeout(100);
        const stop = (await rectOf(page, '[data-testid="results-stop"]'))!;
        expect(stop.top, `y=${y}`).toBeGreaterThanOrEqual(0);
        expect(stop.bottom, `y=${y}`).toBeLessThanOrEqual(size.height);
        // Above the pinned action bar where there is one.
        const pinned = await rectOf(page, '[data-testid="res-pinned"]');
        if (pinned) expect(meets(stop, pinned), `pinned bar at y=${y}`).toBe(false);
      }
      // At the end of the page the strip is in the flow after the content: it reserved its own room, so it covers neither the
      // score nor the key under it.
      if (!(await page.$('[data-testid="results-stopbar"]'))) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.click('[data-testid="slower-button"]');
        await page.waitForSelector('[data-testid="results-stopbar"]');
        await page.evaluate((v) => window.scrollTo(0, v), max);
        await page.waitForTimeout(100);
      }
      const strip = (await rectOf(page, '[data-testid="results-stopbar"]'))!;
      for (const sel of ['[data-testid="res-score"] svg', '.rv-score', '.res-legend']) {
        const other = await rectOf(page, sel);
        if (other) expect(meets(strip, other), sel).toBe(false);
      }
      await page.context().close();
    }, 90_000);
  }
});

describe('results: the note details cover no control (R-B)', () => {
  for (const size of SIZES) {
    it(`${size.name} ${size.width}x${size.height}: Next mistake opens details clear of the toolbar buttons`, async () => {
      const page = await open(size, '/src/app/screens/results/story/index.html?state=practice&short=1', '[data-testid="next-slip"]');
      await page.click('[data-testid="next-slip"]');
      await page.waitForSelector('[data-testid="note-inspector"]');
      await page.waitForTimeout(300);
      const box = (await rectOf(page, '[data-testid="note-inspector"]'))!;
      const controls = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.rv-toolbar button, .rv-toolbar label, .rv-toolbar [role="switch"], .rv-toolbar [role="radio"]')].map((e) => {
          const r = e.getBoundingClientRect();
          return { name: (e.textContent ?? e.getAttribute('aria-label') ?? '').trim(), top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width };
        }),
      );
      expect(controls.length).toBeGreaterThan(3);
      for (const c of controls.filter((x) => x.w > 0)) expect(meets(box, c), `details over "${c.name}"`).toBe(false);
      await page.context().close();
    }, 90_000);
  }
});

// A loop screen's shell as the app draws it: the toolbar row with the floating Tuner and Metronome cluster, then a long page.
const FIXTURE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/src/ui/tokens.css"><link rel="stylesheet" href="/src/app/app.css"><link rel="stylesheet" href="/src/app/tools.css"></head>
<body><div class="app-shell" data-chrome="loop"><div class="app-tools app-tools-float" data-testid="app-tools"><button class="app-tool" aria-label="Tuner">T</button><button class="app-tool" aria-label="Metronome">M</button></div>
<main class="app-main"><section class="res-screen"><header class="res-toolbar" style="display:grid;grid-template-columns:1fr auto 1fr;min-block-size:3rem;padding:0 1.25rem"><button>Home</button><p></p><span></span></header>
<div id="body">${Array.from({ length: 40 }, (_, i) => `<p style="margin:0 0 1rem;padding:0 1.25rem;line-height:1.5">Line ${i}: the score, the text and the last barline of whatever the page holds scrolls under the top of the window.</p>`).join('')}</div></section></main></div></body></html>`;

describe('the floating Tuner and Metronome icons never sit on content at any scroll position (R-B)', () => {
  for (const size of SIZES) {
    it(`${size.name} ${size.width}x${size.height}: loop screens`, async () => {
      const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
      const page = await ctx.newPage();
      await page.route('**/__fixture.html', (r) => r.fulfill({ contentType: 'text/html', body: FIXTURE }));
      await page.goto(`${base}/__fixture.html`);
      await page.waitForTimeout(600);
      const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(max).toBeGreaterThan(400);
      for (const y of [0, 20, 60, 300, 1000, max]) {
        await page.evaluate((v) => window.scrollTo(0, v), y);
        await page.waitForTimeout(50);
        const tools = (await rectOf(page, '[data-testid="app-tools"]'))!;
        const lines = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#body p, .res-toolbar button')].map((e) => {
          const r = e.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        }));
        for (const l of lines) expect(meets(tools, l), `tools over content at y=${y}`).toBe(false);
      }
      await ctx.close();
    }, 60_000);
  }
});

describe('results: the held-short mark keeps clear of the hairpin, the slur and the verdict marks (R-B)', () => {
  for (const size of SIZES) {
    it(`${size.name} ${size.width}x${size.height}: bass-clef piece with a crescendo in bar 1`, async () => {
      const page = await open(size, '/src/app/screens/results/story/index.html?state=practice&short=1', '.rv-short');
      const found = await page.evaluate(() => {
        const box = (e: Element) => {
          const r = e.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        };
        return {
          shorts: [...document.querySelectorAll('.rv-short')].map((e) => ({ held: box(e.querySelector('.rv-short-held')!), end: box(e.querySelector('.rv-short-end')!) })),
          hairpins: [...document.querySelectorAll('.sr-hairpin, .sr-slur')].map(box),
          marks: [...document.querySelectorAll('.sr-note-marks > *')].map(box).filter((r) => r.right > r.left),
        };
      });
      expect(found.shorts.length).toBeGreaterThan(0);
      expect(found.hairpins.length).toBeGreaterThan(0);
      for (const s of found.shorts) {
        const mark = { top: Math.min(s.held.top, s.end.top), bottom: Math.max(s.held.bottom, s.end.bottom), left: s.held.left, right: s.end.right };
        for (const h of found.hairpins) expect(meets(mark, h), 'hairpin or slur').toBe(false);
        for (const v of found.marks) expect(meets(mark, v), 'verdict mark').toBe(false);
      }
      await page.context().close();
    }, 90_000);
  }
});

// ---- round 4, minor layout fixes: the real stylesheets, a few lines of the real markup ---------------------------------

const STYLES = (...files: string[]): string => ['/src/ui/tokens.css', ...files].map((f) => `<link rel="stylesheet" href="${f}">`).join('');
async function fixture(size: (typeof SIZES)[number], body: string, ...css: string[]): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  const page = await ctx.newPage();
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${STYLES(...css)}</head><body>${body}</body></html>`;
  await page.route('**/__fixture.html', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(`${base}/__fixture.html`);
  await page.waitForTimeout(500);
  return page;
}

describe('the bottom tab bar is symmetric on a phone (round 4)', () => {
  for (const size of SIZES.filter((s) => s.width < 600)) {
    it(`${size.name} ${size.width}x${size.height}: no margin on either side`, async () => {
      const page = await fixture(
        size,
        '<div class="app-shell" data-chrome="full"><header class="app-bar"></header><nav class="app-tabs" data-testid="tabs"><a class="app-tab">Learn</a><a class="app-tab">Charts</a><a class="app-tab">Play</a></nav></div>',
        '/src/app/app.css',
        '/src/app/tools.css',
      );
      const r = (await rectOf(page, '[data-testid="tabs"]'))!;
      expect(r.left).toBe(0);
      expect(r.right).toBe(size.width);
      await page.context().close();
    }, 60_000);
  }
});

describe('Learn: the instrument name wraps at its spaces, never inside a word (round 4)', () => {
  for (const size of SIZES) {
    it(`${size.name} ${size.width}x${size.height}: "Alto saxophone (E\u266D)"`, async () => {
      const page = await fixture(
        size,
        '<div style="padding:1rem"><section class="home-card home-inst"><div class="home-inst-row"><p class="home-inst-label">Instrument</p><p class="home-inst-value" data-testid="name">Alto saxophone (E\u266D)</p><button class="ui-button ui-button-secondary ui-button-default"><span>Change</span></button></div></section></div>',
        '/src/ui/components/form/form.css',
        '/src/app/screens/home/home.css',
      );
      const split = await page.evaluate(() => {
        const node = document.querySelector('[data-testid="name"]')!.firstChild as Text;
        const out: string[] = [];
        for (const m of node.data.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, m.index!);
          range.setEnd(node, m.index! + m[0].length);
          if (range.getClientRects().length > 1) out.push(m[0]);
        }
        const row = document.querySelector('.home-inst-row')!.getBoundingClientRect();
        return { out, overflow: document.documentElement.scrollWidth > innerWidth, row: row.right <= innerWidth };
      });
      expect(split.out).toEqual([]);
      expect(split.overflow).toBe(false);
      await page.context().close();
    }, 60_000);
  }
});

describe('chord tone labels keep the comma with the word before it (round 4)', () => {
  for (const size of SIZES) {
    it(`${size.name} ${size.width}x${size.height}: no line starts with a comma`, async () => {
      // The label as the chord tones view draws it.
      const tile = (deg: string, guide: boolean): string =>
        `<li class="ch-tone" data-guide="${guide}"><span class="ch-tone-name">G</span><span data-testid="deg">${renderToStaticMarkup(createElement(ToneDegree, { degree: deg, guide: guide ? 'guide tone' : null }))}</span></li>`;
      const page = await fixture(
        size,
        `<ul class="ch-tones-notes" style="padding:1rem;max-inline-size:${Math.min(size.width, 330)}px">${tile('Flat seventh', true)}${tile('Third', true)}${tile('Root', false)}${tile('Fifth', false)}</ul>`,
        '/src/app/screens/chords/chords.css',
      );
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        for (const d of document.querySelectorAll('[data-testid="deg"]')) {
          const walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
            for (let i = 0; i < n.data.length; i++) {
              if (n.data[i] !== ',') continue;
              const comma = document.createRange();
              comma.setStart(n, i);
              comma.setEnd(n, i + 1);
              const before = document.createRange();
              before.setStart(n, Math.max(0, i - 1));
              before.setEnd(n, i);
              const c = comma.getClientRects()[0];
              const b = before.getClientRects()[0];
              if (c && b && c.top > b.bottom - 1) out.push(d.textContent ?? '');
            }
          }
        }
        return out;
      });
      expect(bad).toEqual([]);
      await page.context().close();
    }, 60_000);
  }
});
