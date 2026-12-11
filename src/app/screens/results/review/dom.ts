/**
 * Review extras drawn into each system SVG above P15's overlay (04 §6.2, §6.5): replay brackets, ghost
 * duration tails and the selection ring; plus the roving-tabindex note buttons (04 §8.3). Framework-free: the React
 * component calls these after every layout. Geometry comes from the ScoreLayout only.
 */
import type { Clef, ScoreLayout } from '../../../../core/types.ts';
import type { ReviewModel, SlipTarget } from './model.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 04 §6.2: duration tail is a 3 px bar. */
export const TAIL_H = 3;
/** Bravura noteheadBlack width in staff spaces (mirrors notation's overlay geometry). */
const HEAD_W_SP = 1.18;
const SHARP_FLAT_OFFSET = 1.1;
/** Held-short mark: bar height and outline weight, in staff spaces. */
const SHORT_H_SP = 0.55;
const SHORT_STROKE_SP = 0.14;
/** The mark sits this far below its note head, clear of the stem and the head itself. */
const SHORT_DROP_SP = 1.15;
/** Half the height of the end mark, in staff spaces: the mark's reach above and below its centre line. */
const SHORT_REACH_SP = 0.8;
/**
 * What shares the space under the staff with the verdict lane: slurs, hairpins, dynamics and lyrics (drawn by the notation
 * under these classes). A held-short mark keeps clear of them and of the lane itself.
 */
const UNDER_STAFF_OBJECTS = '.sr-hairpin, .sr-slur, .sr-dynamic, .sr-lyric, .vf-annotation, .vf-lyric';
/** The verdict lane under the bottom staff line: where its glyphs can stand (round 4), and where a dynamic's letter does. */
const LANE_TOP_SP = 1.55;
const LANE_BOTTOM_SP = 5.4;
const DYNAMIC_TOP_SP = 1.2;
const DYNAMIC_BOTTOM_SP = 3.4;

type Attrs = Record<string, string | number>;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const hits = (a: Box, b: Box): boolean => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.01;

/** The box of a drawn element in its system SVG's own units (its transform and every transform above it applied). */
function boxIn(svg: SVGSVGElement, e: SVGGraphicsElement): Box | null {
  if (typeof e.getBBox !== 'function') return null;
  let bb: DOMRect | SVGRect;
  try {
    bb = e.getBBox();
  } catch {
    return null;
  }
  let box: Box = { x0: bb.x, y0: bb.y, x1: bb.x + bb.width, y1: bb.y + bb.height };
  for (let a: Element | null = e; a && a !== svg; a = a.parentElement) {
    const t = a.getAttribute('transform') ?? '';
    const sc = /scale\(\s*([-\d.]+)(?:[\s,]+([-\d.]+))?\s*\)/.exec(t);
    const tr = /translate\(\s*([-\d.]+)(?:[\s,]+([-\d.]+))?\s*\)/.exec(t);
    const sx = sc ? Number(sc[1]) : 1;
    const sy = sc ? Number(sc[2] ?? sc[1]) : 1;
    const dx = tr ? Number(tr[1]) : 0;
    const dy = tr ? Number(tr[2] ?? 0) : 0;
    box = { x0: box.x0 * sx + dx, y0: box.y0 * sy + dy, x1: box.x1 * sx + dx, y1: box.y1 * sy + dy };
  }
  return box;
}
const num = (n: number): string => String(Math.round(n * 100) / 100);

function el<K extends keyof SVGElementTagNameMap>(doc: Document, tag: K, attrs: Attrs = {}): SVGElementTagNameMap[K] {
  const e = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, typeof v === 'number' ? num(v) : v);
  return e;
}

export function systemSvgs(host: HTMLElement): Map<number, SVGSVGElement> {
  const out = new Map<number, SVGSVGElement>();
  for (const s of host.querySelectorAll<SVGSVGElement>('svg.sr-system[data-system]')) out.set(Number(s.getAttribute('data-system')), s);
  return out;
}

const svgWidth = (svg: SVGSVGElement, fallback: number): number => {
  const w = Number(svg.getAttribute('width'));
  return Number.isFinite(w) && w > 0 ? w : fallback;
};

/** The extras group of a system, emptied (created on first use). */
function layer(svg: SVGSVGElement, cls: string): SVGGElement {
  let g = svg.querySelector<SVGGElement>(`:scope > g.${cls}`);
  if (!g) {
    g = el(svg.ownerDocument, 'g', { class: cls });
    svg.appendChild(g);
  } else g.replaceChildren();
  return g;
}

/** x-range of a beat span on one system: start and end clamp to the system's own extent. */
function spanOn(layout: ScoreLayout, system: number, a: number, b: number, sysStartX: number, svgW: number): [number, number] | null {
  const pa = layout.beatToPoint(a);
  const pb = layout.beatToPoint(b);
  if (pa.system > system || pb.system < system) return null;
  const x0 = pa.system === system ? pa.x : sysStartX;
  const x1 = pb.system === system ? pb.x : svgW;
  return x1 > x0 ? [x0, x1] : null;
}

/** What a held-short mark must keep clear of in a system, measured once per system. */
interface Obstacles {
  /** Slurs, hairpins, dynamics, lyrics, and the verdict lane under the staff. */
  under: Box[];
  /** The heads and stems of the notes (with the expected index of the note they belong to). */
  notes: { box: Box; idx: string | null }[];
}

function obstaclesOf(svg: SVGSVGElement, sys: { staffTopY: number }, sp: number): Obstacles {
  const bottom = sys.staffTopY + 4 * sp;
  const under: Box[] = [{ x0: -1e6, x1: 1e6, y0: bottom + LANE_TOP_SP * sp, y1: bottom + LANE_BOTTOM_SP * sp }];
  for (const e of svg.querySelectorAll<SVGGraphicsElement>(UNDER_STAFF_OBJECTS)) {
    const b = boxIn(svg, e);
    if (!b) continue;
    // A dynamic's letter box is taller than its ink: only the part under the staff counts.
    under.push(e.matches('.sr-dynamic') ? { x0: b.x0, x1: b.x1, y0: bottom + DYNAMIC_TOP_SP * sp, y1: bottom + DYNAMIC_BOTTOM_SP * sp } : b);
  }
  const notes: Obstacles['notes'] = [];
  for (const e of svg.querySelectorAll<SVGGraphicsElement>('.vf-notehead, .vf-stem')) {
    const b = boxIn(svg, e);
    if (b) notes.push({ box: b, idx: e.closest('.sr-note')?.getAttribute('data-expected-idx') ?? null });
  }
  return { under, notes };
}

/**
 * The y of a held-short mark's centre line. Just under the note head, as always, unless that runs into a slur, a hairpin,
 * a dynamic, a lyric or the verdict lane (a low note's mark lands right in them): then above the head, to the right of its
 * stem and clear of the other notes; and when no such place is free, under everything that stands there.
 */
function shortMarkY(a: { x0: number; x1: number; headY: number; sp: number; idx: number; obstacles: Obstacles }): number {
  const { x0, x1, headY, sp, obstacles } = a;
  const reach = SHORT_REACH_SP * sp;
  const clear = (xStart: number, y: number, withNotes: boolean): boolean => {
    const r: Box = { x0: xStart, x1: x1 + 0.1 * sp, y0: y - reach, y1: y + reach };
    if (obstacles.under.some((o) => hits(r, o))) return false;
    return !withNotes || !obstacles.notes.some((n) => n.idx !== String(a.idx) && hits(r, n.box));
  };
  if (clear(x0, headY + SHORT_DROP_SP * sp, false)) return headY + SHORT_DROP_SP * sp;
  const xAfterHead = x0 + (HEAD_W_SP + 0.25) * sp;
  for (const rise of [SHORT_DROP_SP, 2 * SHORT_DROP_SP]) if (clear(xAfterHead, headY - rise * sp, true)) return headY - rise * sp;
  return Math.max(...obstacles.under.map((o) => o.y1)) + reach;
}

export interface DrawArgs {
  host: HTMLElement;
  layout: ScoreLayout;
  model: ReviewModel;
  clef: Clef;
}

/** Brackets and tails, redrawn from scratch (after a layout, or when "My take" comes back). */
export function drawExtras({ host, layout, model, clef }: DrawArgs): void {
  const doc = host.ownerDocument;
  const svgs = systemSvgs(host);
  for (const sys of layout.systems) {
    const svg = svgs.get(sys.index);
    if (!svg) continue;
    const g = layer(svg, 'rv-extras');
    g.setAttribute('data-system', String(sys.index));
    const sp = sys.lineSpacing;
    const firstCell = model.bars.find((h) => h.bar === sys.firstBar);
    const sysStartX = firstCell ? layout.beatToPoint(firstCell.startBeat).x : 0;
    const w = svgWidth(svg, sysStartX);

    // Replay brackets: above the staff over the replayed ghosts, "bars 5–6 replayed" (04 §6.5).
    const by = sys.staffTopY - 1.5 * sp;
    for (const b of model.brackets) {
      const span = spanOn(layout, sys.index, b.startBeat, b.endBeat, sysStartX, w);
      if (!span) continue;
      const [x0, x1] = span;
      const grp = el(doc, 'g', { class: 'rv-bracket', 'data-from-bar': b.fromBar, 'data-to-bar': b.toBar });
      const startsHere = layout.beatToPoint(b.startBeat).system === sys.index;
      const endsHere = layout.beatToPoint(b.endBeat).system === sys.index;
      const tick = 0.6 * sp;
      const d = `${startsHere ? `M${num(x0)} ${num(by + tick)}V${num(by)}` : `M${num(x0)} ${num(by)}`}H${num(x1)}${endsHere ? `V${num(by + tick)}` : ''}`;
      grp.appendChild(el(doc, 'path', { class: 'rv-bracket-line', d, fill: 'none' }));
      if (startsHere) {
        const t = el(doc, 'text', { class: 'rv-bracket-label', x: x0, y: by - 2 });
        t.textContent = b.label;
        grp.appendChild(t);
      }
      g.appendChild(grp);
    }

    // Held short: just under the note head (or, where that would run into what stands under the staff, above it), a solid bar for the part that was held, a dashed outline for the part of
    // its written length that was not, and a tall end mark where the note should have ended. Reads as "cut short".
    let obstacles: Obstacles | null = null;
    for (const m of model.shorts) {
      const pt = layout.beatToPoint(m.beat);
      if (pt.system !== sys.index) continue;
      const end = layout.beatToPoint(m.beat + m.writtenBeats);
      const x0 = pt.x;
      const xEnd = end.system === sys.index ? end.x : w;
      const xHeld = x0 + (xEnd - x0) * (m.heldBeats / m.writtenBeats);
      if (xEnd - x0 < 0.6 * sp) continue;
      const headY = layout.staffY(sys.index, m.pitch, clef);
      const h = SHORT_H_SP * sp;
      obstacles ??= obstaclesOf(svg, sys, sp);
      const y = shortMarkY({ x0, x1: xEnd, headY, sp, idx: m.idx, obstacles });
      const grp = el(doc, 'g', { class: 'rv-short', 'data-expected-idx': m.idx });
      const heldTo = Math.max(x0 + 0.3 * sp, xHeld);
      grp.appendChild(el(doc, 'rect', { class: 'rv-short-held', x: x0, y: y - h / 2, width: Math.max(0, heldTo - x0), height: h, rx: h / 2 }));
      if (xEnd > heldTo) grp.appendChild(el(doc, 'rect', { class: 'rv-short-missing', x: heldTo, y: y - h / 2, width: xEnd - heldTo, height: h, rx: h / 2, 'stroke-width': SHORT_STROKE_SP * sp, 'stroke-dasharray': `${num(0.4 * sp)} ${num(0.3 * sp)}`, fill: 'none' }));
      grp.appendChild(el(doc, 'path', { class: 'rv-short-end', d: `M${num(xEnd)} ${num(y - 0.8 * sp)}V${num(y + 0.8 * sp)}`, fill: 'none', 'stroke-width': SHORT_STROKE_SP * sp * 1.4 }));
      g.appendChild(grp);
    }

    // Ghost duration tails (04 §6.2, review only): from the ghost's right edge to its played end.
    const headW = HEAD_W_SP * sp;
    for (const t of model.tails) {
      const pt = layout.beatToPoint(t.beat);
      if (pt.system !== sys.index) continue;
      const end = layout.beatToPoint(t.beat + t.durBeats);
      const ghost = model.ghosts.find((gh) => gh.detectedId === t.detectedId);
      const shift = ghost && (ghost.kind === 'sharp' || ghost.kind === 'flat') ? SHARP_FLAT_OFFSET * headW : 0;
      const x = pt.x + shift + headW;
      const x1 = end.system === sys.index ? end.x : w;
      if (x1 <= x) continue;
      const y = layout.staffY(sys.index, t.pitch, clef);
      g.appendChild(el(doc, 'rect', { class: t.replay ? 'rv-tail rv-tail-replay' : 'rv-tail', 'data-detected-id': t.detectedId, x, y: y - TAIL_H / 2, width: x1 - x, height: TAIL_H }));
    }
  }
}

export function clearExtras(host: HTMLElement): void {
  for (const g of host.querySelectorAll('g.rv-extras, g.rv-select')) g.remove();
}

/** The first drawn group of an expected note (tied pieces after it are not separate buttons). */
export function noteGroup(host: HTMLElement, idx: number): SVGGElement | null {
  return host.querySelector<SVGGElement>(`.sr-note[data-expected-idx="${idx}"]`);
}

/** The drawn ghost of a played note. */
export function ghostGroup(host: HTMLElement, detectedId: number): SVGGElement | null {
  return host.querySelector<SVGGElement>(`.sr-ghost[data-detected-id="${detectedId}"]`);
}

/** Notes as focusable buttons with a roving tabindex (04 §8.3); returns the decorated groups by expected index. */
export function decorateNotes(host: HTMLElement, model: ReviewModel, focusIdx: number | null): Map<number, SVGGElement> {
  const out = new Map<number, SVGGElement>();
  const first = model.notes[0]?.idx ?? null;
  const tabStop = focusIdx ?? first;
  for (const n of model.notes) {
    const g = noteGroup(host, n.idx);
    if (!g) continue;
    g.setAttribute('role', 'button');
    g.setAttribute('tabindex', n.idx === tabStop ? '0' : '-1');
    g.setAttribute('aria-label', n.ariaLabel);
    g.setAttribute('data-rv-idx', String(n.idx));
    g.classList.add('rv-note');
    out.set(n.idx, g);
  }
  return out;
}

export function setTabStop(notes: Map<number, SVGGElement>, idx: number): void {
  for (const [i, g] of notes) g.setAttribute('tabindex', i === idx ? '0' : '-1');
}

/** The selection ring: around the note box, or around the ghost of an extra (04 §7.4 focus ring). */
export function drawSelection(host: HTMLElement, layout: ScoreLayout, model: ReviewModel, eventIdOf: (idx: number) => string | undefined, t: SlipTarget | null, clef: Clef): void {
  for (const g of host.querySelectorAll('g.rv-select')) g.replaceChildren();
  if (!t) return;
  const svgs = systemSvgs(host);
  let box: { system: number; x: number; y: number; w: number; h: number } | null = null;
  if (t.kind === 'note') {
    const id = eventIdOf(t.idx);
    const b = id ? layout.noteBoxes.get(id) : undefined;
    if (b) box = b;
  } else {
    const x = model.extras.find((e) => e.detectedId === t.detectedId);
    if (x) {
      const pt = layout.beatToPoint(x.beat);
      const sys = layout.systems.find((s) => s.index === pt.system);
      const sp = sys?.lineSpacing ?? 10;
      const y = layout.staffY(pt.system, x.ghost.writtenPitch, clef);
      box = { system: pt.system, x: pt.x, y: y - sp / 2, w: HEAD_W_SP * sp, h: sp };
    }
  }
  if (!box) return;
  const svg = svgs.get(box.system);
  if (!svg) return;
  const g = layer(svg, 'rv-select');
  const pad = 3;
  g.appendChild(el(host.ownerDocument, 'rect', { class: 'rv-select-ring', x: box.x - pad, y: box.y - pad, width: box.w + 2 * pad, height: box.h + 2 * pad, rx: 3, fill: 'none' }));
}
