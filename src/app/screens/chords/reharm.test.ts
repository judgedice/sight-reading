import { describe, expect, it } from 'vitest';
import type { ReharmSuggestion } from '../../../guitar/index.ts';
import { parseChartDoc, type ChartDoc } from '../../../store/charts.ts';
import { drillSections, timedRows } from './changes.ts';
import { appendTyped, buildPlan, emptyChart, moveChord, parseTyped, pinShape, removeChord, setSymbol } from './model.ts';
import {
  ALL_KEYS,
  chartBars,
  chartKeyOf,
  keepSuggestion,
  keyId,
  newStrip,
  offered,
  originalStrip,
  rangeIndexes,
  reharmVersion,
  removeKept,
  resolveKept,
  setChartKey,
  setVersion,
  storedKey,
  stripSound,
  suggestionId,
  writtenTonic,
} from './reharm.ts';

const NOW = '2026-03-02T00:00:00.000Z';
let n = 0;
const chart = (text: string): ChartDoc => appendTyped(emptyChart({ id: 'c', title: 'T', now: '2026-03-01T00:00:00.000Z' }), parseTyped(text).chords, () => `k${++n}`);
const timeline = (doc: ChartDoc) => timedRows(buildPlan(doc).rows);
const say = (s: ReharmSuggestion): string => `${s.rule}@${s.at}: ${s.with.map((c) => `${c.chord.symbol}:${c.beats}`).join(' ')}`;

/** The suggestions offered for a chart now, with what is kept taken into account. */
function offers(doc: ChartDoc): ReharmSuggestion[] {
  const t = timeline(doc);
  return offered(t, chartKeyOf(doc, t).key, resolveKept(t, doc.reharm).applied);
}
/** Keeps the suggestion that reads as `text`. */
function keep(doc: ChartDoc, text: string): ChartDoc {
  const s = offers(doc).find((x) => say(x) === text);
  if (!s) throw new Error(`not offered: ${text}; offered: ${offers(doc).map(say).join(' | ')}`);
  return keepSuggestion(doc, timeline(doc), s, `r${++n}`, NOW);
}
const version = (doc: ChartDoc): string[] => reharmVersion(doc, buildPlan(doc).rows).rows.map((r) => `${r.chord.symbol}:${r.beats}`);

describe('the key of a chart', () => {
  it('is worked out from the chords until the player sets it', () => {
    const doc = chart('Dm7 | G7 | Cmaj7');
    expect(chartKeyOf(doc, timeline(doc))).toEqual({ key: { tonic: 0, mode: 'major' }, source: 'inferred' });
    const set = setChartKey(doc, storedKey({ tonic: 9, mode: 'minor' }), NOW);
    expect(set.key).toEqual({ tonic: 'A', mode: 'minor' });
    expect(set.updatedAt).toBe(NOW);
    expect(chartKeyOf(set, timeline(set))).toEqual({ key: { tonic: 9, mode: 'minor' }, source: 'player' });
    const back = setChartKey(set, null, NOW);
    expect(chartKeyOf(back, timeline(back)).source).toBe('inferred');
  });

  it('is unknown when the chords do not say, and then minor iv is not offered', () => {
    const doc = chart('C7 | F7 | C7 | G7');
    expect(chartKeyOf(doc, timeline(doc))).toEqual({ key: null, source: 'unknown' });
    expect(offers(doc).some((s) => s.rule === 'minor-iv')).toBe(false);
    // The player says F major: C7 is its dominant and nothing else changes, but a IV chord would now be found.
    const withFour = setChartKey(chart('F | Bb | C7 | F'), { tonic: 'F', mode: 'major' }, NOW);
    expect(offers(withFour).filter((s) => s.rule === 'minor-iv').map(say)).toEqual(['minor-iv@1: Bbm:4']);
  });

  it('lists the 24 keys and writes a tonic for a transposing instrument', () => {
    expect(ALL_KEYS).toHaveLength(24);
    expect(new Set(ALL_KEYS.map(keyId)).size).toBe(24);
    // Concert B flat major is G major for an alto saxophone (a major sixth up) and C major for a B flat instrument.
    expect(writtenTonic({ tonic: 10, mode: 'major' }, 9)).toBe('G');
    expect(writtenTonic({ tonic: 10, mode: 'major' }, 2)).toBe('C');
    expect(writtenTonic({ tonic: 7, mode: 'minor' }, 9)).toBe('E');
    expect(writtenTonic({ tonic: 0, mode: 'major' }, 0)).toBe('C');
  });
});

describe('keeping a substitution', () => {
  it('stores it beside the chords, shows the reharmonized version and never changes the chart own chords', () => {
    const doc = chart('Dm7 | G7 | Cmaj7');
    const kept = keep(doc, 'tritone@1: Db7:4');
    expect(kept.chords).toEqual(doc.chords);
    expect(kept.version).toBe('reharm');
    expect(kept.updatedAt).toBe(NOW);
    expect(kept.reharm).toEqual([{ id: expect.any(String), rule: 'tritone', from: { id: doc.chords[1]!.id, symbol: 'G7', beats: 4, bar: 2 }, target: { id: doc.chords[2]!.id, symbol: 'Cmaj7' }, to: [{ symbol: 'Db7', beats: 4 }] }]);
    expect(version(kept)).toEqual(['Dm7:4', 'Db7:4', 'Cmaj7:4']);
    // The stored chart reads back the same.
    expect(parseChartDoc(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  });

  it('puts inserted chords after the shortened chord, which keeps its id and its chosen shape', () => {
    const doc = chart('Cmaj7 | Am7 | Dm7 | G7');
    const first = doc.chords[0]!;
    const voicing = buildPlan(doc).rows[0]!.step!.alternatives[0]!;
    const pinned = pinShape(doc, first.id, voicing.id, NOW);
    const kept = keep(pinned, 'ii-v@0: Cmaj7:2 Bm7b5:1 E7b9:1');
    const v = reharmVersion(kept, buildPlan(kept).rows);
    expect(v.rows.map((r) => `${r.chord.symbol}:${r.beats}`)).toEqual(['Cmaj7:2', 'Bm7b5:1', 'E7b9:1', 'Am7:4', 'Dm7:4', 'G7:4']);
    expect(v.rows[0]!.chord.id).toBe(first.id);
    expect(v.rows[0]!.step?.voicing?.id).toBe(voicing.id);
    expect(v.rows.map((r) => r.reharm)).toEqual([undefined, 'ii-v', 'ii-v', undefined, undefined, undefined]);
    // The new chords sit in the bar of the chord they took time from; every row is numbered in the new order.
    expect(v.rows.map((r) => r.barNumber)).toEqual([1, 1, 1, 2, 3, 4]);
    expect(v.rows.map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(v.rows.map((r) => r.chord.id)).size).toBe(6);
  });

  it('gives a drill of the same length, with the new chords and their beats', () => {
    const doc = chart('Cmaj7 | Am7 | Dm7 | G7');
    const before = drillSections(buildPlan(doc).rows);
    const kept = keep(keep(doc, 'ii-v@0: Cmaj7:2 Bm7b5:1 E7b9:1'), 'secondary-dominant@1: Am7:2 A7:2');
    const after = drillSections(reharmVersion(kept, buildPlan(kept).rows).rows);
    expect(after.map((s) => [s.fromBar, s.toBar, s.beats])).toEqual(before.map((s) => [s.fromBar, s.toBar, s.beats]));
    expect(after[0]!.chords.map((c) => `${c.chord.symbol}:${c.beats}`)).toEqual(['Cmaj7:2', 'Bm7b5:1', 'E7b9:1', 'Am7:2', 'A7:2', 'Dm7:4', 'G7:4']);
  });

  it('starts chords put after a chord held over an empty bar in that bar', () => {
    // A reader's sheet with a count: bar 1 holds Cmaj7, bar 2 is empty, bar 3 holds Fmaj7.
    const typed = chart('Cmaj7 | Fmaj7');
    const doc: ChartDoc = { ...typed, chords: typed.chords.map((c, i) => ({ ...c, barIndex: i === 0 ? 0 : 2 })), systems: [{ index: 0, band: { x: 0, y: 0, w: 10, h: 10 }, barlines: [], firstBar: 1 }] };
    expect(timeline(doc).map((t) => `${t.chord.symbol}:${t.beats}@${t.bar}`)).toEqual(['Cmaj7:8@1', 'Fmaj7:4@3']);
    const kept = keep(doc, 'ii-v@0: Cmaj7:4 Gm7:2 C7:2');
    const v = reharmVersion(kept, buildPlan(kept).rows);
    expect(v.rows.map((r) => `${r.chord.symbol}:${r.beats}@${r.barNumber}`)).toEqual(['Cmaj7:4@1', 'Gm7:2@2', 'C7:2@2', 'Fmaj7:4@3']);
    expect(drillSections(v.rows).map((s) => [s.fromBar, s.toBar, s.beats])).toEqual([[1, 3, 12]]);
  });

  it('removes a kept substitution, and shows the original again when none is left', () => {
    const doc = chart('Dm7 | G7 | Cmaj7');
    const one = keep(doc, 'tritone@1: Db7:4');
    const two = keep(one, 'minor-iv@0: Fm6:4');
    expect(version(two)).toEqual(['Fm6:4', 'Db7:4', 'Cmaj7:4']);
    const less = removeKept(two, one.reharm[0]!.id, NOW);
    expect(version(less)).toEqual(['Fm6:4', 'G7:4', 'Cmaj7:4']);
    expect(less.version).toBe('reharm');
    const none = removeKept(less, less.reharm[0]!.id, NOW);
    expect(none.reharm).toEqual([]);
    expect(none.version).toBe('original');
    expect(none.chords).toEqual(doc.chords);
    expect(removeKept(none, 'nothing', NOW)).toBe(none);
  });

  it('switches between the original and the reharmonized version without losing either', () => {
    const kept = keep(chart('Dm7 | G7 | Cmaj7'), 'tritone@1: Db7:4');
    const original = setVersion(kept, 'original', NOW);
    expect(original.version).toBe('original');
    expect(original.reharm).toEqual(kept.reharm);
    expect(setVersion(original, 'original', NOW)).toBe(original);
    expect(setVersion(original, 'reharm', NOW).version).toBe('reharm');
  });
});

describe('suggestions beside what is kept', () => {
  it('offers nothing more for a chord that already has a kept substitution', () => {
    const doc = chart('Fmaj7 | G7 | Cmaj7');
    expect(offers(doc).map(say)).toEqual(['secondary-dominant@0: Fmaj7:2 D7:2', 'ii-v@0: Fmaj7:2 Am7:1 D7:1', 'minor-iv@0: Fm7:4', 'tritone@1: Db7:4']);
    const kept = keep(doc, 'minor-iv@0: Fm7:4');
    expect(offers(kept).map(say)).toEqual(['tritone@1: Db7:4']);
    expect(offers(keep(kept, 'tritone@1: Db7:4'))).toEqual([]);
  });

  it('does not lead into a chord that a kept substitution has replaced, nor replace a chord that one leads into', () => {
    const doc = chart('Cmaj7 | D7 | G7 | Cmaj7');
    // A kept tritone substitute for G7: nothing is now offered that leads into G7 (the ii-V or dominant of G before it).
    const swapped = keep(doc, 'tritone@2: Db7:4');
    expect(offers(swapped).filter((s) => s.target === 2)).toEqual([]);
    expect(offers(doc).filter((s) => s.target === 2).length).toBeGreaterThan(0);
    // A kept ii-V into D7: D7 itself can no longer be replaced by its tritone substitute.
    const led = keep(doc, 'ii-v@0: Cmaj7:2 Em7:1 A7:1');
    expect(offers(doc).map(say)).toContain('tritone@1: Ab7:4');
    expect(offers(led).map(say)).not.toContain('tritone@1: Ab7:4');
  });

  it('names a suggestion the same way each time and differently from the others', () => {
    const all = offers(chart('Fmaj7 | G7 | Cmaj7'));
    expect(new Set(all.map(suggestionId)).size).toBe(all.length);
    expect(offers(chart('Fmaj7 | G7 | Cmaj7')).map(suggestionId)).toEqual(all.map(suggestionId));
  });
});

describe('a kept substitution after the chart changes', () => {
  const base = (): ChartDoc => keep(chart('Cmaj7 | Am7 | Dm7 | G7'), 'secondary-dominant@0: Cmaj7:2 E7:2');
  const state = (doc: ChartDoc) => {
    const k = resolveKept(timeline(doc), doc.reharm);
    return { applied: [...k.applied.keys()], stale: k.stale.map((s) => s.id) };
  };

  it('still applies after an edit elsewhere', () => {
    const doc = base();
    const edited = setSymbol(doc, doc.chords[3]!.id, 'G13', NOW);
    expect(state(edited)).toEqual({ applied: [0], stale: [] });
    expect(version(edited)).toEqual(['Cmaj7:2', 'E7:2', 'Am7:4', 'Dm7:4', 'G13:4']);
  });

  it.each([
    ['its chord is changed', (d: ChartDoc) => setSymbol(d, d.chords[0]!.id, 'C6', NOW)],
    ['its chord is removed', (d: ChartDoc) => removeChord(d, d.chords[0]!.id, NOW)],
    ['the chord it leads to is changed', (d: ChartDoc) => setSymbol(d, d.chords[1]!.id, 'A7', NOW)],
    ['the chord it leads to is removed', (d: ChartDoc) => removeChord(d, d.chords[1]!.id, NOW)],
    ['another chord now comes between', (d: ChartDoc) => moveChord(d, d.chords[1]!.id, 1, NOW)],
    ['N.C. now stands before the chord it leads to', (d: ChartDoc) => ({ ...d, chords: [d.chords[0]!, { ...d.chords[0]!, id: 'nc', symbol: 'N.C.' }, ...d.chords.slice(1)] })],
    ['its chord now shares the bar and is shorter', (d: ChartDoc) => ({ ...d, chords: [d.chords[0]!, { ...d.chords[0]!, id: 'extra', symbol: 'C6' }, ...d.chords.slice(1)] })],
  ])('is out of date and not applied when %s', (_why, edit) => {
    const doc = edit(base());
    expect(state(doc)).toEqual({ applied: [], stale: [doc.reharm[0]!.id] });
    // The version is then the chart as it stands.
    expect(reharmVersion(doc, buildPlan(doc).rows).rows.map((r) => r.chord.symbol)).toEqual(buildPlan(doc).rows.map((r) => r.chord.symbol));
    // Removing it clears it.
    expect(removeKept(doc, doc.reharm[0]!.id, NOW).reharm).toEqual([]);
  });

  it('is out of date when its own chords cannot be read or a second one claims the same chord', () => {
    const doc = base();
    const broken: ChartDoc = { ...doc, reharm: [{ ...doc.reharm[0]!, to: [{ symbol: 'Cmaj7', beats: 2 }, { symbol: 'Xyz', beats: 2 }] }] };
    expect(state(broken).applied).toEqual([]);
    const twice: ChartDoc = { ...doc, reharm: [doc.reharm[0]!, { ...doc.reharm[0]!, id: 'again' }] };
    expect(state(twice)).toEqual({ applied: [0], stale: ['again'] });
  });
});

describe('the bars the panel shows', () => {
  const doc = chart('Cmaj7 | Am7 | Dm7 G7 | Cmaj7');
  const t = timeline(doc);

  it('lists the bars that hold a chord and finds the chords of a range', () => {
    expect(chartBars(t)).toEqual([1, 2, 3, 4]);
    expect(rangeIndexes(t, 2, 3)).toEqual([1, 2, 3]);
    expect(rangeIndexes(t, 4, 4)).toEqual([4]);
  });

  it('shows the original, and the new line with kept chords and the one being tried', () => {
    const kept = keep(doc, 'secondary-dominant@0: Cmaj7:2 E7:2');
    const applied = resolveKept(t, kept.reharm).applied;
    const all = rangeIndexes(t, 1, 4);
    const text = (strip: ReturnType<typeof originalStrip>): string[] => strip.map((c) => `${c.chord.symbol}:${c.beats}@${c.bar}${c.rule ? ` ${c.rule}` : ''}${c.trying ? ' trying' : ''}`);
    expect(text(originalStrip(t, all))).toEqual(['Cmaj7:4@1', 'Am7:4@2', 'Dm7:2@3', 'G7:2@3', 'Cmaj7:4@4']);
    expect(text(newStrip(t, all, applied, null))).toEqual(['Cmaj7:2@1', 'E7:2@1 secondary-dominant', 'Am7:4@2', 'Dm7:2@3', 'G7:2@3', 'Cmaj7:4@4']);
    const tritone = offers(kept).find((s) => say(s) === 'tritone@3: Db7:2')!;
    expect(text(newStrip(t, all, applied, tritone))).toEqual(['Cmaj7:2@1', 'E7:2@1 secondary-dominant', 'Am7:4@2', 'Dm7:2@3', 'Db7:2@3 tritone trying', 'Cmaj7:4@4']);
    // Both lines of a range last the same.
    const beats = (strip: ReturnType<typeof originalStrip>): number => strip.reduce((sum, c) => sum + c.beats, 0);
    expect(beats(newStrip(t, all, applied, tritone))).toBe(beats(originalStrip(t, all)));
    // A range leaves out what is outside it.
    expect(text(newStrip(t, rangeIndexes(t, 3, 4), applied, tritone))).toEqual(['Dm7:2@3', 'Db7:2@3 tritone trying', 'Cmaj7:4@4']);
  });

  it('turns a line into block chords with its beats', () => {
    expect(stripSound(originalStrip(t, rangeIndexes(t, 3, 4)))).toEqual([
      { midis: [50, 57, 60, 65], beats: 2 },
      { midis: [43, 59, 62, 65], beats: 2 },
      { midis: [48, 59, 64, 67], beats: 4 },
    ]);
  });
});
