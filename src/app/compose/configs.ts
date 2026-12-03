/** The app's configs, parsed once from config/ (01 §5.3: one resolver for the follower, renderer and grader). */
import type { Configs, RawConfigs, ScalesConfig } from '../../core/types.ts';
import { ladderConfigs, loadConfigs } from '../../rules/index.ts';
import { loadScales } from '../../corpus/index.ts';
import scalesJson from '../../../config/scales.json';
import gradingJson from '../../../config/grading-config.json';
import instrumentsJson from '../../../config/instruments.json';
import levelsJson from '../../../config/levels.json';
import budgetJson from '../../../config/measurement-budget.json';
import progressionJson from '../../../config/progression.json';
import tipsJson from '../../../config/tips.json';
import valvesJson from '../../../data/trumpet-valves.json';

let cached: Configs | null = null;

/**
 * The configs the app runs on: `config/` in the player's numbering (PLAN R91: difficulty 1 simple scales, 2 harder
 * scales, 3 and up sight reading; `rules/ladder.ts`). The files themselves keep the numbering of `levels.json`.
 */
export function appConfigs(): Configs {
  cached ??= ladderConfigs(rawAppConfigs());
  return cached;
}

let rawCached: Configs | null = null;

/** `config/` as written, in the numbering of `levels.json` (the corpus, its tagger and the accuracy gates use it). */
export function rawAppConfigs(): Configs {
  rawCached ??= loadConfigs({
    grading: gradingJson,
    levels: levelsJson,
    instruments: instrumentsJson,
    progression: progressionJson,
    tips: tipsJson,
    budget: budgetJson,
    trumpetValves: valvesJson,
  } as unknown as RawConfigs);
  return rawCached;
}

let scalesCached: ScalesConfig | null = null;

/** `config/scales.json`, checked against the configs (PLAN ruling 68: generated scales, never excerpts). */
export function appScales(cfg: Configs = appConfigs()): ScalesConfig {
  scalesCached ??= loadScales(scalesJson, cfg);
  return scalesCached;
}
