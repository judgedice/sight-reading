/**
 * The player's ladder (PLAN R91). The claim under test: writing the configs in the player's numbering changes no rule.
 * Whatever a level of `config/levels.json` resolved to before, the difficulty that uses it resolves to now, for every
 * instrument: tolerances, weights, tempo, written range, clefs, the one-note rule and the XP base.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeMeter } from '../core/time.ts';
import type { Configs, RawConfigs } from '../core/types.ts';
import { weightsFor } from '../grade/components.ts';
import { clefsAt } from '../instruments/index.ts';
import { servedWrittenRange } from '../instruments/range.ts';
import { ladderConfigs, ladderOf, ladderProblems, makeLadder, rulesLevelOf, isLadder } from './ladder.ts';
import { levelTempo } from './level-tempo.ts';
import { ConfigError, loadConfigs } from './load-configs.ts';
import { resolveOneNote } from './one-note.ts';
import { intonationBandFor, timingBandFor } from './resolve-tolerances.ts';

const readJson = (rel: string): unknown => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8')) as unknown;
const raw = (): RawConfigs => ({
  grading: readJson('config/grading-config.json'),
  levels: readJson('config/levels.json'),
  instruments: readJson('config/instruments.json'),
  progression: readJson('config/progression.json'),
  tips: readJson('config/tips.json'),
  budget: readJson('config/measurement-budget.json'),
  trumpetValves: readJson('data/trumpet-valves.json'),
});

const file: Configs = loadConfigs(raw());
const ladder: Configs = ladderConfigs(file);
const difficulties = ladder.levels.levels.map((l) => l.level);
/** Without the fields that only say which difficulty a row is for. */
const rule = <T extends { levels?: unknown }>(row: T): Omit<T, 'levels'> => {
  const { levels: _levels, ...rest } = row;
  return rest;
};

describe('the ladder the owner asked for', () => {
  it('has eleven difficulties: 1 uses level 1, 2 and 3 use level 2, n from 4 uses level n - 1', () => {
    expect(difficulties).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(difficulties.map((d) => rulesLevelOf(ladder, d))).toEqual([1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(isLadder(ladder)).toBe(true);
    expect(isLadder(file)).toBe(false);
    // The file itself is untouched: ten levels, each its own rules.
    expect(file.levels.levels).toHaveLength(10);
    expect(rulesLevelOf(file, 7)).toBe(7);
  });

  it('is pure: the same configs give the same ladder, and a ladder is returned as it is', () => {
    expect(ladderConfigs(file)).toBe(ladder);
    expect(ladderConfigs(ladder)).toBe(ladder);
    expect(Object.isFrozen(ladder.levels.levels[2])).toBe(true);
  });

  it('first and last difficulty of a level', () => {
    const L = ladderOf(file);
    expect([1, 2, 3, 10].map((n) => L.first(n))).toEqual([1, 2, 4, 11]);
    expect([1, 2, 3, 10].map((n) => L.last(n))).toEqual([1, 3, 4, 11]);
    expect(L.range([1, 3])).toEqual([1, 4]);
    expect(L.range([4, 6])).toEqual([5, 7]);
    expect(L.range([7, 10])).toEqual([8, 11]);
    expect(ladderOf(ladder).top).toBe(11);
  });
});

describe('no rule changed: every difficulty resolves as its level did', () => {
  it('each difficulty holds its level’s own table', () => {
    for (const d of difficulties) {
      const { level: _d, rulesLevel, ...mine } = ladder.levelByNumber[d]!;
      const { level: n, ...theirs } = file.levelByNumber[rulesLevel!]!;
      expect(rulesLevel).toBe(n);
      expect(mine, `difficulty ${d}`).toEqual(theirs);
    }
  });

  it('timing bands, intonation bands, component weights and the one-note rule, for every instrument', () => {
    for (const d of difficulties) {
      const n = rulesLevelOf(ladder, d);
      expect(rule(timingBandFor(d, ladder.grading)), `timing at ${d}`).toEqual(rule(timingBandFor(n, file.grading)));
      for (const inst of file.instruments.instruments) {
        const mine = ladder.instrumentById[inst.id]!;
        expect(rule(intonationBandFor(mine, d, ladder.grading)), `${inst.id} intonation at ${d}`).toEqual(rule(intonationBandFor(inst, n, file.grading)));
        for (const judged of [true, false]) expect(weightsFor(mine, d, judged, ladder), `${inst.id} weights at ${d}`).toEqual(weightsFor(inst, n, judged, file));
        expect(resolveOneNote(ladder, mine, d), `${inst.id} one note at ${d}`).toEqual(resolveOneNote(file, inst, n));
      }
    }
  });

  it('the level bands still tile every difficulty without a gap', () => {
    for (const rows of [ladder.grading.timing.levelBands, ...(['voice', 'continuous', 'fixed'] as const).map((g) => ladder.grading.intonation.bands.filter((b) => b.group === g))]) {
      const covered = difficulties.map((d) => rows.filter((r) => d >= r.levels[0] && d <= r.levels[1]).length);
      expect(covered).toEqual(difficulties.map(() => 1));
    }
  });

  it('tempo ranges (simple and compound meters), written range and clefs, for every instrument', () => {
    const meters = [makeMeter(4, 4), makeMeter(3, 4), makeMeter(6, 8), makeMeter(9, 8), makeMeter(2, 2)];
    for (const d of difficulties) {
      const n = rulesLevelOf(ladder, d);
      for (const m of meters) expect(levelTempo(ladder, ladder.levelByNumber[d]!, m), `tempo at ${d}`).toEqual(levelTempo(file, file.levelByNumber[n]!, m));
      for (const inst of file.instruments.instruments) {
        const mine = ladder.instrumentById[inst.id]!;
        expect(servedWrittenRange(ladder, mine, d), `${inst.id} range at ${d}`).toEqual(servedWrittenRange(file, inst, n));
        expect(clefsAt(mine, d), `${inst.id} clefs at ${d}`).toEqual(clefsAt(inst, n));
      }
    }
  });

  it('the calm live display, the count-in-only bonus and the low-accidental key weight start and stop at the same rules', () => {
    for (const d of difficulties) {
      const n = rulesLevelOf(ladder, d);
      expect(d <= ladder.grading.ui.calmLiveUpTo, `calm at ${d}`).toBe(n <= file.grading.ui.calmLiveUpTo);
      expect(d >= ladder.progression.xp.countInOnlyFromLevel, `count-in only at ${d}`).toBe(n >= file.progression.xp.countInOnlyFromLevel);
      expect(d <= ladder.levels.selection.randomKey.lowAccMaxLevel, `key weight at ${d}`).toBe(n <= file.levels.selection.randomKey.lowAccMaxLevel);
    }
  });

  it('every tip is offered at the difficulties that use its levels', () => {
    for (const [i, tip] of file.tips.tips.entries()) {
      const mine = ladder.tips.tips[i]!;
      for (const d of difficulties) {
        const n = rulesLevelOf(ladder, d);
        expect(d >= mine.minLevel && d <= mine.maxLevel, `${tip.id} at ${d}`).toBe(n >= tip.minLevel && n <= tip.maxLevel);
      }
    }
  });

  it('a rank needs the difficulty a player at its level now stands on; placement starts where it did', () => {
    // A stored level n is difficulty n + 1 from 2 (store/ladder-migration.ts), so no rank is lost or gained by the move.
    expect(ladder.progression.ranks.table.map((r) => r.minLevel)).toEqual([1, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(ladder.progression.ranks.table.map((r) => r.xp)).toEqual(file.progression.ranks.table.map((r) => r.xp));
    expect(ladder.progression.placement.startLevel).toBe(3);
    expect(ladder.progression.placement.minLevel).toBe(1);
    expect(ladder.progression.levelWindow).toEqual(file.progression.levelWindow);
  });

  it('every number in config/ that names a level is one the ladder moves, or one listed here as left alone', () => {
    // A new level-numbered setting must be added to `ladderConfigs` (or to this list with the reason) before it ships.
    const moved = new Set([
      'grading.timing.levelBands[].levels',
      'grading.intonation.bands[].levels',
      'grading.detection.oneNote[].levels',
      'grading.components.weights[].levels',
      'grading.ui.calmLiveUpTo',
      'levels.levels[].level',
      'levels.compound.dottedBeatLevels',
      'levels.selection.randomKey.lowAccMaxLevel',
      'instruments.instruments[].clefs[].fromLevel',
      'progression.xp.countInOnlyFromLevel',
      'progression.ranks.table[].minLevel',
      'progression.placement.startLevel',
      'progression.placement.minLevel',
      'tips.tips[].minLevel',
      'tips.tips[].maxLevel',
    ]);
    const leftAlone = new Set([
      'grading.timing.levelBands', // the container of the rows above
      'grading.ranked.minTempoFracOfLevelMin', // a fraction of a tempo
      'levels.levels', // the container
      'levels.breath.maxGapBarsUpToLevel4', // read by the corpus build only, in the file's numbering
      'levels.breath.maxGapSecFromLevel5', // as above
      'levels.selection.maxFracFromLevelBelow', // a share of the pool
      'progression.xp.basePerLevel', // XP per level of rules: `LevelDef.rulesLevel` keeps it the level's own
      'progression.levelWindow', // counts and scores, no level number
      'progression.ladder', // the ladder itself
    ]);
    const found = new Set<string>();
    const walk = (v: unknown, path: string): void => {
      if (Array.isArray(v)) v.forEach((x) => walk(x, `${path}[]`));
      else if (typeof v === 'object' && v !== null) {
        for (const [k, child] of Object.entries(v)) {
          const p = path ? `${path}.${k}` : k;
          if (/level|calm|ladder/i.test(k)) found.add(p);
          walk(child, p);
        }
      }
    };
    const r = raw();
    for (const key of ['grading', 'levels', 'instruments', 'progression', 'tips', 'budget'] as const) walk(r[key], key);
    expect([...found].filter((p) => !moved.has(p) && !leftAlone.has(p) && !p.startsWith('progression.ladder.'))).toEqual([]);
  });
});

describe('ladder declarations', () => {
  it('accepts the shipped ladder and names what is wrong with a bad one', () => {
    expect(ladderProblems([1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10], 10)).toEqual([]);
    expect(ladderProblems([2, 3], 3).join(' ')).toMatch(/start at level 1/);
    expect(ladderProblems([1, 3], 3).join(' ')).toMatch(/repeat the level before it or be the next one/);
    expect(ladderProblems([1, 2], 3).join(' ')).toMatch(/end at level 3/);
    expect(makeLadder([1, 2, 2, 3]).top).toBe(4);
    expect(() => makeLadder([1, 2]).rulesOf(3)).toThrow(/no difficulty 3/);
  });

  it('loadConfigs refuses a ladder that skips a level', () => {
    const r = raw();
    (r.progression as { ladder: { rulesOf: number[] } }).ladder.rulesOf = [1, 2, 4, 5, 6, 7, 8, 9, 10];
    expect(() => loadConfigs(r)).toThrow(ConfigError);
  });
});
