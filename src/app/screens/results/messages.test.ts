/**
 * The message dictionary cannot drift: a results message in the catalogue or in the code that chooses messages that the
 * dictionary does not list fails here, and so does a dictionary entry for a message that is gone.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../../ui/copy/en.json';
import { copyKeys } from '../../../ui/copy/copy.ts';
import type { VoidReason } from '../../../core/types.ts';
import { voidCopy } from '../states/void.ts';
import { MESSAGE_GROUPS, RESULTS_MESSAGES, messageDictionary, tipRows } from './messages.ts';
import { cfg } from './test-data.ts';

const listed = new Set<string>(RESULTS_MESSAGES.map((m) => m.key));

/** Catalogue keys that read as a verdict message: the families the results screen draws its headlines, notes, confidence lines, banners and offers from. */
const MESSAGE_KEY =
  /^(grade\.|ranked\.reason\.|void\.|sure\.|level\.|badge\.|results\.(banner\.|rejudged|notGraded|badge\.|scale\.|personalBest|stops|restart|void\.|drift\.(behind|ahead)|xp\.(practice|ranked))|xp\.(none\.|headline|practice))/;

/** Message-family keys that are not a verdict message: a label, not a sentence the app chooses between. */
const NOT_MESSAGES: ReadonlySet<string> = new Set(['badge.beta']);

/** Keys the results code draws that are chrome, not a verdict: buttons, labels, counts, the XP breakdown, the other screens' states. */
const CHROME =
  /^(action\.|a11y\.|banner\.|component\.(detail|inTune\.explain|inTune\.label|notes\.|rhythm\.)|credit\.|empty\.|error\.|home\.|listen\.|nav\.|permission\.|practise\.|rank\.|results\.(components|counts|drift\.ms|myTake|outOf|practice\.tooltip|scoring|tip|tipPreview|tries|xp\.factor)|review\.|scales\.|setup\.(length|difficulty\.exhausted)|sound\.|tempo\.|tips\.|xp\.factor)/;

/** The files that choose what the results screen says. */
const SOURCES = [
  'src/app/screens/results/model.ts',
  'src/app/screens/results/ResultsPanel.tsx',
  'src/app/screens/results/ResultsScreen.tsx',
  'src/app/screens/results/ResultsListen.tsx',
  'src/app/screens/results/TipsSection.tsx',
  'src/app/screens/states/States.tsx',
  'src/app/screens/states/void.ts',
  'src/ui/components/diagnostics/SureLine.tsx',
];

const LITERAL_KEY = /(?:text|copy|rtext)\(\s*'([A-Za-z][A-Za-z0-9_.-]*)'|\bkey: '([A-Za-z][A-Za-z0-9_.-]*)'|'(results\.rejudged\.banner[A-Za-z.]*)'/g;

function keysUsedBy(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(LITERAL_KEY)].map((m) => m[1] ?? m[2] ?? m[3]!).filter((k) => (copyKeys as readonly string[]).includes(k));
}

describe('the message dictionary', () => {
  it('lists each catalogue message once, with text that has no unfilled placeholder and a condition in words', () => {
    expect(listed.size).toBe(RESULTS_MESSAGES.length);
    for (const row of messageDictionary(cfg).filter((r) => r.group !== 'tip')) {
      expect(row.text, row.key).not.toMatch(/[{}]/);
      expect(row.text.length, row.key).toBeGreaterThan(0);
      expect(row.when, row.key).not.toMatch(/undefined|NaN|\[object/);
      expect(row.when.length, row.key).toBeGreaterThan(20);
    }
    expect(new Set(RESULTS_MESSAGES.map((m) => m.group))).toEqual(new Set(MESSAGE_GROUPS.filter((g) => g !== 'tip')));
  });

  it('holds every catalogue key of the message families (a new one must be added to the dictionary)', () => {
    const missing = Object.keys(en).filter((k) => MESSAGE_KEY.test(k) && !NOT_MESSAGES.has(k) && !listed.has(k));
    expect(missing).toEqual([]);
  });

  it('holds every message the results code can choose (a key used there is a message or chrome, nothing in between)', () => {
    const unknown = SOURCES.flatMap((f) => keysUsedBy(f).map((k) => ({ f, k }))).filter(({ k }) => !listed.has(k) && !NOT_MESSAGES.has(k) && !CHROME.test(k));
    expect(unknown).toEqual([]);
  });

  it('names every grade of the scale and every ranked reason', () => {
    for (const g of cfg.grading.grades.scale) expect(listed.has(`grade.${g.grade}`), g.grade).toBe(true);
    const reasons = ['practice-mode', 'seen-before', 'scan-extended', 'tempo-below-90pct', 'visual-metronome', 'calibration', 'measurement', 'familiar', 'skip-limit', 'listened-first', 'clockRate'];
    for (const r of reasons) expect(listed.has(`ranked.reason.${r}`), r).toBe(true);
  });

  it('names the text of every void reason the screen can show', () => {
    const reasons: VoidReason[] = ['interrupted', 'no-signal', 'device-change', 'backlog', 'capture-gap', 'stopped-before-first-note'];
    for (const r of reasons) expect(listed.has(voidCopy(r).key), r).toBe(true);
  });

  it('lists every tip of the tip catalogue, so a new tip appears with no change here', () => {
    const rows = tipRows(cfg);
    expect(rows.map((r) => r.key)).toEqual(cfg.tips.tips.map((t) => `tips.json#${t.id}`));
    expect(rows.length).toBeGreaterThan(50);
    for (const r of rows) {
      expect(r.text.length, r.key).toBeGreaterThan(0);
      expect(r.when, r.key).toContain('pattern');
    }
    const off = cfg.tips.tips.find((t) => !t.enabled);
    if (off) expect(rows.find((r) => r.key === `tips.json#${off.id}`)!.when).toContain('never shown');
  });

  it('puts the conditions of the confidence line and the banners from the config, so they follow it', () => {
    const rows = new Map(messageDictionary(cfg).map((r) => [r.key, r]));
    const sure = cfg.grading.ui.sure;
    expect(rows.get('sure.clear')!.when).toContain(`${Math.round(sure.clearAgree * 100)}%`);
    expect(rows.get('sure.mostly')!.when).toContain(`${sure.mostlyMaxChanged} marks`);
    expect(rows.get('results.rejudged.banner')!.when).toContain(String(cfg.tips.selection.signal.minMedianClarity));
    expect(rows.get('results.rejudged.banner.unsteady')!.when).toContain('wavering');
    expect(rows.get('grade.S')!.when).toContain('97');
  });
});
