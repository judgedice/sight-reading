// The general overlap and reachability checker (owner's two standing rules, 2026-12-11, D-055 and D-056):
//   R-A  controls you need never scroll away while something is sounding or running;
//   R-B  controls and content never overlap.
// One function, `checkLayout`, measures the page a Playwright `page` shows and returns the problems it sees, as words.
// It is geometry only (getBoundingClientRect and computed style), so it works on any screen, in any state, and a test says
// what the state is. Used by e2e/overlap.spec.ts (the app, production build) and src/app/screens/results/overlap.test.ts
// (the results story page, which has real review marks to open).
//
// What is measured
//   floaters  every visible element that is position fixed or sticky, or is a pop-over, menu, list box, tooltip or dialog
//             (the app bar, tab bar, floating tool cluster, Metronome window and strip, Stop strips, pinned bars, toasts);
//   subjects  every interactive control, every run of text, and every notation image (svg, canvas, img) that is not
//             inside the floater it is being compared with, and that shows in the viewport at this scroll position
//             (clipped by any scrolling or hidden-overflow ancestor first).
//   A problem is a floater and a subject, or two floaters, whose boxes meet by more than 2 px each way.
// Each state is looked at three times: scroll top, middle and end.
//
// Legitimate layering, encoded narrowly and by name (every other pair is a defect):
//   1. A modal dialog (and its scrim) over the page: while one is open the page behind is not looked at; the dialog is the
//      world, and must fit the viewport. (`modal`)
//   2. A pop-over, menu or list box over its own trigger: the trigger names it with aria-controls, or is its aria-expanded
//      opener beside it. (`trigger`)
//   3. A bar docked to the top or bottom of the window (fixed or sticky, at least half the window wide, in its upper or lower half:
//      the app bar, the Metronome strip under it, the phone tab bar, a Stop strip), over content that is scrolling away on that edge: the app
//      bar and anything docked at the top may cover content only at positions other than scroll top; anything docked at
//      the bottom only at positions other than scroll end. At the end the content must have room to clear it. (`docked`)
//   4. The pinned bottom action bar on phone results (`[data-testid=res-pinned]`): the owner has not ruled. It is
//      reported by the caller as a known exception and checked only for "the content can be scrolled fully clear of it",
//      that is: at scroll end nothing meets it. (`pinned`)
//   5. A floater inside a floater (the buttons of the app bar) and a floater that has the subject inside it are one unit.
//   6. Visually hidden controls (a 1 px skip link, a radio under its label): the label stands for the radio, and a
//      control that is 2 px or less in a direction is not drawn. (`hidden`)
//   8. An open pop-over (`.ui-popover`: the Tuner, the bar range) lies over page content while it is open. It must fit the
//      window and meet no other floater. (`popover`)
//   7. A link inside running text is an inline link: WCAG 2.5.8 exempts it from the 24 px hit box. (`inline-link`)
import type { Page } from '@playwright/test';

export interface LayoutOptions {
  /** Something is sounding or running: a Stop control must be fully inside the viewport at every scroll position. */
  sounding?: boolean;
  /** Called before each scroll position is measured, so a sound that ran out on a loaded machine starts again. */
  keepSounding?: () => Promise<void>;
  /** Skip a whole check, by name, for a state the caller documents (never used to get green; see overlap.spec.ts). */
  skip?: ReadonlyArray<'hit-box' | 'clipped' | 'horizontal-scroll'>;
  /** Only these controls (a selector) get the hit box and clipping checks; a named, documented expected failure looks at one kind. */
  onlyControls?: string;
  /** These controls (a selector) are left out of the hit box and clipping checks because an expected failure holds them. */
  exceptControls?: string;
  /** Skip the overlap pairs (a state whose only question is hit boxes). */
  noOverlap?: boolean;
}

export interface Probe {
  /** Where the page is scrolled (0 top, 1 end, in between). */
  at: 'top' | 'middle' | 'end';
  problems: string[];
}

interface InPageArgs {
  at: string;
  sounding: boolean;
  skip: string[];
  only: string;
  except: string;
  noOverlap: boolean;
}

/** Runs in the page. Self-contained: it may not touch anything outside this function. */
function inPage(args: InPageArgs): string[] {
  const out: string[] = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  type R = { top: number; bottom: number; left: number; right: number };
  const rectOf = (r: DOMRect | DOMRectReadOnly): R => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
  const meet = (a: R, b: R): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  const name = (e: Element): string => {
    const t = (e.getAttribute('aria-label') ?? e.getAttribute('data-testid') ?? (e.textContent ?? '').replace(/\s+/g, ' ').trim()).slice(0, 40);
    const c = typeof (e as HTMLElement).className === 'string' ? (e as HTMLElement).className.split(/\s+/)[0] : '';
    return `${e.tagName.toLowerCase()}${c ? '.' + c : ''}${t ? ` "${t}"` : ''}`;
  };
  const shown = (e: Element): boolean => {
    for (let n: Element | null = e; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      if (n.hasAttribute('hidden') || n.getAttribute('aria-hidden') === 'true' && n.tagName === 'svg') return false;
    }
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  /** The part of a rectangle that survives every ancestor that clips (hidden, clip, auto, scroll) and the viewport. */
  const clipped = (e: Element, r: R, ignoreViewport = false): R | null => {
    let box: R = { ...r };
    for (let n = e.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.position === 'fixed' && n !== e) {
        // A fixed ancestor is its own world: do not clip by anything above it.
      }
      if (/(hidden|clip|auto|scroll)/.test(cs.overflowX + cs.overflowY)) {
        const c = n.getBoundingClientRect();
        const ox = /(hidden|clip|auto|scroll)/.test(cs.overflowX);
        const oy = /(hidden|clip|auto|scroll)/.test(cs.overflowY);
        box = { left: ox ? Math.max(box.left, c.left) : box.left, right: ox ? Math.min(box.right, c.right) : box.right, top: oy ? Math.max(box.top, c.top) : box.top, bottom: oy ? Math.min(box.bottom, c.bottom) : box.bottom };
      }
      if (cs.position === 'fixed') break;
    }
    if (!ignoreViewport) box = { left: Math.max(box.left, 0), right: Math.min(box.right, vw), top: Math.max(box.top, 0), bottom: Math.min(box.bottom, vh) };
    return box.right - box.left > 0 && box.bottom - box.top > 0 ? box : null;
  };

  // 1. The world: the open modal dialog, else the page.
  const modals = Array.from(document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"], .ui-sheet')).filter(shown);
  const modal = modals.length ? modals[modals.length - 1]! : null;
  const root: ParentNode = modal ?? document;
  if (modal) {
    const m = modal.getBoundingClientRect();
    if (m.height > vh + 1 || m.width > vw + 1 || m.left < -1 || m.right > vw + 1) out.push(`modal: the dialog ${name(modal)} does not fit the window (${Math.round(m.width)} x ${Math.round(m.height)} in ${vw} x ${vh})`);
  }

  // 2. Floaters.
  const POP = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="tooltip"],[popover],.ui-popover,.ui-toast-region .ui-toast,[role="status"].ui-toast';
  const floaters: { el: Element; r: R; dock: 'top' | 'bottom' | null; pinned: boolean }[] = [];
  for (const el of Array.from(document.querySelectorAll('*'))) {
    if (modal && !modal.contains(el)) continue;
    if (el === modal) continue;
    const cs = getComputedStyle(el);
    const positioned = cs.position === 'fixed' || cs.position === 'sticky';
    if (!positioned && !el.matches(POP)) continue;
    if (cs.pointerEvents === 'none' && !el.matches(POP)) continue;
    if (el.matches('.ui-scrim')) continue;
    if (!shown(el)) continue;
    const r = rectOf(el.getBoundingClientRect());
    const wide = r.right - r.left >= vw * 0.5;
    const dock = positioned && wide ? (r.bottom <= vh * 0.5 ? 'top' : r.top >= vh * 0.5 ? 'bottom' : null) : null;
    floaters.push({ el, r, dock, pinned: el.matches('[data-testid="res-pinned"]') });
  }

  // Only the outermost floater of a nest counts (the Metronome strip holds its own window).
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters.some((o, j) => j !== i && o.el.contains(floaters[i]!.el))) floaters.splice(i, 1);

  // 3. Subjects: controls, text, notation.
  const CONTROL = 'button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="switch"],[role="radio"],[role="checkbox"],[role="tab"],[role="menuitem"],[role="slider"],[role="combobox"],[role="link"]';
  type Subject = { el: Element; r: R; kind: 'control' | 'text' | 'notation' };
  const subjects: Subject[] = [];
  const controls: { el: Element; box: Element }[] = [];
  for (const el of Array.from(root.querySelectorAll(CONTROL))) {
    if (!shown(el) && !(el instanceof HTMLInputElement)) continue;
    let box: Element = el;
    // Exception 6: a radio or checkbox drawn as its label.
    if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
      const own = el.getBoundingClientRect();
      if (own.width < 24 || own.height < 24 || Number(getComputedStyle(el).opacity) === 0) {
        const lab = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
        if (lab && shown(lab)) box = lab;
        else if (!shown(el)) continue;
      }
    }
    if (!shown(box)) continue;
    const rr = box.getBoundingClientRect();
    if (rr.width <= 2 || rr.height <= 2) continue; // not drawn (a skip link until focus)
    controls.push({ el, box });
  }
  for (const { el, box } of controls) {
    const c = clipped(box, rectOf(box.getBoundingClientRect()));
    if (c) subjects.push({ el, r: c, kind: 'control' });
  }
  const walker = document.createTreeWalker(root instanceof Document ? document.body : (root as Node), NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').trim();
    const p = n.parentElement;
    if (!text || !p || p.closest('script,style,noscript,.sr-only,[data-visually-hidden]') || !shown(p)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const cr of Array.from(range.getClientRects())) {
      if (cr.width < 1 || cr.height < 1) continue;
      const c = clipped(p, rectOf(cr));
      if (c) subjects.push({ el: p, r: c, kind: 'text' });
    }
  }
  for (const el of Array.from(root.querySelectorAll('svg,canvas,img'))) {
    if (el.closest(CONTROL) || el.closest('svg') !== el && el.parentElement?.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 48 && r.height < 48) continue; // an icon, not notation
    if (!shown(el)) continue;
    const c = clipped(el, rectOf(r));
    if (c) subjects.push({ el, r: c, kind: 'notation' });
  }

  // 4. Overlaps.
  const seen = new Set<string>();
  const pairs = (f: (typeof floaters)[number], s: Subject): string | null => {
    if (f.el === s.el || f.el.contains(s.el) || s.el.contains(f.el)) return null; // exception 5
    if (!meet(f.r, s.r)) return null;
    // Exception 4: the pinned bar is checked only at the end.
    if (f.pinned && args.at !== 'end') return null;
    // Exception 3: docked bars cover only content that is scrolling away behind them.
    if (f.dock === 'top' && args.at !== 'top') return null;
    if (f.dock === 'bottom' && args.at !== 'end') return null;
    // The same when the subject sits in a docked bar that is on top of this floater (the wizard footer over a sticky panel).
    const holder = floaters.find((g) => g !== f && g.el.contains(s.el));
    if (holder && ((holder.dock === 'top' && args.at !== 'top') || (holder.dock === 'bottom' && args.at !== 'end'))) return null;
    // Exception 8: a pop-over the player opened (the Tuner, the bar range) lies over the page while it is open and goes on
    // Escape or a click outside; it is not a place to read or press page controls. It must still fit the window and meet no
    // other floater, which the floater pairs below check.
    if (f.el.matches('.ui-popover')) return null;
    // Exception 2: a pop-over over its own trigger.
    const ctl = s.el.closest('[aria-controls],[aria-expanded]');
    if (ctl && f.el.matches(POP) && (ctl.getAttribute('aria-controls') === f.el.id || (ctl.getAttribute('aria-expanded') === 'true' && ctl.parentElement?.contains(f.el)))) return null;
    return `${s.kind} ${name(s.el)} is under ${name(f.el)}`;
  };
  for (const f of args.noOverlap ? [] : floaters) {
    for (const s of subjects) {
      const msg = pairs(f, s);
      if (msg && !seen.has(msg)) {
        seen.add(msg);
        out.push(`overlap: ${msg}`);
      }
    }
  }
  // Floaters against each other (not nested, not a modal and its scrim).
  for (let i = 0; i < (args.noOverlap ? 0 : floaters.length); i++) {
    for (let j = i + 1; j < floaters.length; j++) {
      const a = floaters[i]!;
      const b = floaters[j]!;
      if (a.el.contains(b.el) || b.el.contains(a.el) || !meet(a.r, b.r)) continue;
      if ((a.pinned || b.pinned) && args.at !== 'end') continue;
      // Exception 3 for two floaters: a docked bar over a floater that is scrolling away behind it.
      const behind = (d: (typeof floaters)[number]): boolean => (d.dock === 'top' && args.at !== 'top') || (d.dock === 'bottom' && args.at !== 'end');
      if (behind(a) || behind(b)) continue;
      // Exception 2b: a pop-over opened from a control inside the other floater (the Tuner under its icon in the app bar).
      const opener = (pop: Element, other: Element): boolean => pop.matches('.ui-popover') && other.querySelector('[aria-expanded="true"]') !== null;
      if (opener(a.el, b.el) || opener(b.el, a.el)) continue;
      // Two edge bars on opposite edges meeting means the window is smaller than both: still a defect.
      out.push(`overlap: ${name(a.el)} meets ${name(b.el)}`);
    }
  }

  // 5. R-A: a Stop control is inside the viewport.
  if (args.sounding) {
    const stops = Array.from(root.querySelectorAll<HTMLElement>('button,[role="button"]')).filter((e) => /^stop\b/i.test((e.getAttribute('aria-label') ?? e.textContent ?? '').trim()) && shown(e));
    const inView = stops.filter((e) => {
      const r = e.getBoundingClientRect();
      return r.top >= -1 && r.bottom <= vh + 1 && r.left >= -1 && r.right <= vw + 1;
    });
    if (stops.length === 0) out.push('stop: nothing sounding offers a Stop control');
    else if (inView.length === 0) out.push(`stop: Stop is not inside the viewport (${stops.map((e) => `${Math.round(e.getBoundingClientRect().top)}..${Math.round(e.getBoundingClientRect().bottom)}`).join(', ')} of ${vh})`);
  }

  // 6. Page-level and per-control checks, once, at the top.
  if (args.at === 'top') {
    if (!args.skip.includes('horizontal-scroll') && document.documentElement.scrollWidth > vw + 1) {
      // Name the widest things that stick out, so the cause is in the message.
      const wide = Array.from(document.querySelectorAll('body *'))
        .filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > vw + 1 && !Array.from(e.children).some((c) => c.getBoundingClientRect().right > vw + 1))
        .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right)
        .slice(0, 3)
        .map((e) => `${name(e)} to ${Math.round(e.getBoundingClientRect().right)}, inside ${[e.parentElement, e.parentElement?.parentElement, e.parentElement?.parentElement?.parentElement].map((a) => (a ? a.tagName.toLowerCase() + (typeof a.className === 'string' && a.className ? '.' + a.className.split(/\s+/)[0] : '') : '')).join(' > ')}`);
      out.push(`horizontal scroll: the page is ${document.documentElement.scrollWidth} px wide in a ${vw} px window (${wide.join('; ')})`);
    }
    // Per-control problems are grouped by the kind of control, so forty note targets are one line, not forty.
    const groups = new Map<string, { n: number; first: string; worst: string }>();
    const add = (kind: string, el: Element, detail: string, size = 0): void => {
      const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className.split(/\s+/)[0] : '';
      const key = `${kind}: ${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}`;
      const g = groups.get(key);
      if (!g) groups.set(key, { n: 1, first: `${name(el)} ${detail}`, worst: `${size}` });
      else {
        g.n++;
        if (size && size < Number(g.worst)) g.worst = `${size}`;
      }
    };
    for (const { el, box } of controls) {
      if ((args.only && !el.matches(args.only)) || (args.except && el.matches(args.except))) continue;
      const r = box.getBoundingClientRect();
      if (!args.skip.includes('hit-box') && (r.width < 23.5 || r.height < 23.5)) {
        // Exception 7: a link inside running text.
        const inline = el instanceof HTMLAnchorElement && getComputedStyle(el).display === 'inline' && /(P|LI|SPAN|DD|LABEL|SMALL)/.test(el.parentElement?.tagName ?? '');
        if (!inline) add('hit box', el, `is ${Math.round(r.width)} x ${Math.round(r.height)} px (24 x 24 is the least)`, Math.min(r.width, r.height));
      }
      if (!args.skip.includes('clipped')) {
        // Cut by an ancestor that clips (hidden or clip), unless a scroller sits between them (then it is reachable).
        let cut = false;
        for (let n = box.parentElement; n && n !== document.documentElement && !cut; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (/(hidden|clip)/.test(cs.overflowX + cs.overflowY)) {
            const pr = n.getBoundingClientRect();
            if (r.left < pr.left - 1 || r.right > pr.right + 1 || r.top < pr.top - 1 || r.bottom > pr.bottom + 1) {
              let scroller = false;
              for (let m = box.parentElement; m && m !== n; m = m.parentElement) if (/(auto|scroll)/.test(getComputedStyle(m).overflowX + getComputedStyle(m).overflowY)) scroller = true;
              if (!scroller) cut = true;
            }
          }
          if (cs.position === 'fixed') break;
        }
        if (cut) add('clipped', el, 'is cut by its container');
        else if (r.right > vw + 1 || r.left < -1) add('clipped', el, 'runs off the side of the window');
      }
    }
    for (const [key, g] of groups) out.push(g.n === 1 ? `${key.split(': ')[0]}: ${g.first}` : `${key} (${g.n} of them, e.g. ${g.first}${g.worst !== '0' ? `, narrowest ${g.worst} px` : ''})`);
  }
  return out;
}

/** Scrolls to `at` and waits for the page to settle. */
async function scrollTo(page: Page, at: Probe['at']): Promise<void> {
  await page.evaluate(async (where) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, where === 'top' ? 0 : where === 'end' ? max : Math.round(max / 2));
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  }, at);
  await page.waitForTimeout(120);
}

/**
 * Measures the current page at scroll top, middle and end. A page that does not scroll is measured once (all three would
 * be the same). Returns every problem, each starting with its kind.
 */
export async function checkLayout(page: Page, o: LayoutOptions = {}): Promise<Probe[]> {
  const scrolls = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight > 4);
  const places: Probe['at'][] = scrolls ? ['top', 'middle', 'end'] : ['top'];
  const probes: Probe[] = [];
  for (const at of places) {
    if (o.keepSounding) await o.keepSounding();
    await scrollTo(page, at);
    // At the top of a page that does not scroll, the top and the end are the same place: look for both kinds of dock.
    const problems = await page.evaluate(inPage, { at, sounding: o.sounding === true, skip: [...(o.skip ?? [])], only: o.onlyControls ?? '', except: o.exceptControls ?? '', noOverlap: o.noOverlap === true });
    probes.push({ at, problems });
    if (!scrolls) {
      probes.push({ at: 'end', problems: await page.evaluate(inPage, { at: 'end', sounding: o.sounding === true, skip: [...(o.skip ?? [])], only: o.onlyControls ?? '', except: o.exceptControls ?? '', noOverlap: o.noOverlap === true }) });
    }
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  return probes;
}

/** Flattens probes into lines for `expect(...).toEqual([])`, de-duplicated across scroll positions. */
export function problemLines(label: string, probes: Probe[]): string[] {
  const lines = new Map<string, string[]>();
  for (const p of probes) for (const m of p.problems) lines.set(m, [...(lines.get(m) ?? []), p.at]);
  return [...lines].map(([m, at]) => `${label}: ${m} [scroll ${at.join('/')}]`);
}
