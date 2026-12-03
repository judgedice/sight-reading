/**
 * The player's ladder of difficulties (PLAN R91). The owner's ladder is 1 simple scales, 2 harder scales, 3 and up
 * sight reading, so every sight-reading difficulty sits one above its level in `config/levels.json`. The files in
 * `config/`, the corpus and its tagger, the fixtures and the accuracy gates keep the numbering of `levels.json`
 * (levels 1 to 10): nothing about what is graded or how changes. `ladderConfigs` writes the same rules again in the
 * player's numbering, so the app, the session, the grader and the store only ever see difficulties.
 *
 * `progression.ladder.rulesOf[d - 1]` is the level whose rules difficulty d uses. With [1, 2, 2, 3, ... 10]:
 * difficulty 1 has level 1's rules, difficulties 2 and 3 both have level 2's, and difficulty n from 4 has level n - 1's.
 *
 * How a number in a config moves:
 * - a level's own table becomes the table of every difficulty that uses it;
 * - "from level n" becomes the first difficulty that uses n or more, "up to level n" the last that uses n or less, so
 *   a range of levels becomes the range of difficulties that use them;
 * - a level a player must have reached (a rank's `minLevel`, placement's start) becomes the last difficulty that uses
 *   it, which is also where a stored level moves (`store/ladder-migration.ts`: 1 stays 1, n from 2 becomes n + 1).
 *
 * A level's XP base stays the level's own: `LevelDef.rulesLevel` carries it, and `grade/xp.ts` reads it.
 */
import type { Configs, GradingConfig, Instrument, InstrumentsConfig, LevelDef, LevelRange, LevelsConfig, ProgressionConfig, TipsConfig } from '../core/types.ts';

/** True for configs already written in the player's numbering. */
export function isLadder(cfg: Configs): boolean {
  return cfg.levels.levels.some((l) => l.rulesLevel !== undefined);
}

/** The level of `levels.json` whose rules a difficulty uses; the difficulty itself for configs not on the ladder. */
export function rulesLevelOf(cfg: Configs, level: number): number {
  return cfg.levelByNumber[level]?.rulesLevel ?? level;
}

/** Problems with a ladder declaration over `levelCount` levels; empty when it is usable. */
export function ladderProblems(rulesOf: readonly number[], levelCount: number): string[] {
  const out: string[] = [];
  if (rulesOf.length === 0 || rulesOf[0] !== 1) out.push('progression.ladder.rulesOf must start at level 1');
  for (let i = 0; i < rulesOf.length; i++) {
    const v = rulesOf[i] as number;
    if (!Number.isInteger(v) || v < 1 || v > levelCount) out.push(`progression.ladder.rulesOf[${i}] is not a level`);
    const prev = rulesOf[i - 1];
    if (prev !== undefined && v !== prev && v !== prev + 1) out.push(`progression.ladder.rulesOf[${i}] must repeat the level before it or be the next one`);
  }
  if (rulesOf[rulesOf.length - 1] !== levelCount) out.push(`progression.ladder.rulesOf must end at level ${levelCount}`);
  return out;
}

/** The ladder's arithmetic, from `rulesOf`. */
export interface Ladder {
  /** Difficulties, 1 to `top`. */
  readonly top: number;
  /** The level of `levels.json` a difficulty uses. */
  rulesOf(difficulty: number): number;
  /** The first difficulty that uses level n or a later one ("from level n"). */
  first(level: number): number;
  /** The last difficulty that uses level n or an earlier one ("up to level n", and where a player at level n stands). */
  last(level: number): number;
  /** A range of levels as the range of difficulties that use them. */
  range(r: LevelRange): LevelRange;
}

export function makeLadder(rulesOf: readonly number[]): Ladder {
  const top = rulesOf.length;
  const first = (level: number): number => {
    for (let d = 1; d <= top; d++) if ((rulesOf[d - 1] as number) >= level) return d;
    return top + 1;
  };
  const last = (level: number): number => {
    for (let d = top; d >= 1; d--) if ((rulesOf[d - 1] as number) <= level) return d;
    return 0;
  };
  return {
    top,
    rulesOf: (d) => {
      const v = rulesOf[d - 1];
      if (v === undefined) throw new RangeError(`no difficulty ${d}`);
      return v;
    },
    first,
    last,
    range: (r) => [first(r[0]), last(r[1])],
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

const cache = new WeakMap<Configs, Configs>();

/**
 * The configs in the player's numbering (see the module comment). Pure: the input is not changed, and the same input
 * gives the same object. Configs already on the ladder are returned as they are.
 */
export function ladderConfigs(cfg: Configs): Configs {
  if (isLadder(cfg)) return cfg;
  const hit = cache.get(cfg);
  if (hit) return hit;
  const problems = ladderProblems(cfg.progression.ladder.rulesOf, cfg.levels.levels.length);
  if (problems.length > 0) throw new RangeError(`Invalid ladder: ${problems.join('; ')}`);
  const L = makeLadder(cfg.progression.ladder.rulesOf);
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  const levelDefs: LevelDef[] = [];
  for (let d = 1; d <= L.top; d++) {
    const src = cfg.levelByNumber[L.rulesOf(d)];
    if (!src) throw new RangeError(`no level ${L.rulesOf(d)} in levels.json`);
    levelDefs.push({ ...copy(src), level: d, rulesLevel: src.level });
  }
  const levels: LevelsConfig = {
    ...copy(cfg.levels),
    levels: levelDefs,
    compound: { ...copy(cfg.levels.compound), dottedBeatLevels: L.range(cfg.levels.compound.dottedBeatLevels) },
    selection: {
      ...copy(cfg.levels.selection),
      randomKey: { ...copy(cfg.levels.selection.randomKey), lowAccMaxLevel: L.last(cfg.levels.selection.randomKey.lowAccMaxLevel) },
    },
  };

  const g = copy(cfg.grading);
  const grading: GradingConfig = {
    ...g,
    timing: { ...g.timing, levelBands: g.timing.levelBands.map((b) => ({ ...b, levels: L.range(b.levels) })) },
    intonation: { ...g.intonation, bands: g.intonation.bands.map((b) => ({ ...b, levels: L.range(b.levels) })) },
    detection: { ...g.detection, oneNote: g.detection.oneNote.map((b) => ({ ...b, levels: L.range(b.levels) })) },
    components: { ...g.components, weights: g.components.weights.map((b) => ({ ...b, levels: L.range(b.levels) })) },
    ui: { ...g.ui, calmLiveUpTo: L.last(g.ui.calmLiveUpTo) },
  };

  const instruments: InstrumentsConfig = {
    ...copy(cfg.instruments),
    instruments: cfg.instruments.instruments.map((i) => ({ ...copy(i), clefs: i.clefs.map((c) => ({ ...c, fromLevel: L.first(c.fromLevel) })) })),
  };

  const p = copy(cfg.progression);
  const progression: ProgressionConfig = {
    ...p,
    xp: { ...p.xp, countInOnlyFromLevel: L.first(p.xp.countInOnlyFromLevel) },
    ranks: { ...p.ranks, table: p.ranks.table.map((r) => ({ ...r, minLevel: L.last(r.minLevel) })) },
    placement: { ...p.placement, startLevel: L.last(p.placement.startLevel), minLevel: L.first(p.placement.minLevel) },
  };

  const t = copy(cfg.tips);
  const tips: TipsConfig = { ...t, tips: t.tips.map((x) => ({ ...x, minLevel: L.first(x.minLevel), maxLevel: L.last(x.maxLevel) })) };

  const instrumentById: Record<string, Instrument> = {};
  for (const inst of instruments.instruments) instrumentById[inst.id] = inst;
  const levelByNumber: Record<number, LevelDef> = {};
  for (const l of levels.levels) levelByNumber[l.level] = l;

  const out: Configs = deepFreeze({
    grading,
    levels,
    instruments,
    progression,
    tips,
    budget: cfg.budget,
    trumpetValves: cfg.trumpetValves,
    instrumentById,
    levelByNumber,
    configVersion: cfg.configVersion,
  });
  cache.set(cfg, out);
  return out;
}

/** The ladder of configs, raw or already renumbered. */
export function ladderOf(cfg: Configs): Ladder {
  return makeLadder(isLadder(cfg) ? cfg.levels.levels.map((l) => l.rulesLevel ?? l.level) : cfg.progression.ladder.rulesOf);
}
