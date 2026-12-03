/**
 * Selection on the player's ladder (PLAN R91). The corpus stays tagged with the levels of `config/levels.json`; a
 * request names a difficulty. The claim: a piece request at difficulty n + 1 draws exactly what level n drew, for
 * every instrument, so no sight-reading difficulty changed its music. Difficulty 3 therefore still mixes in the
 * easiest pieces (level 1's, "the level below") as level 2 always did: the old difficulty 1 pieces are part of 3.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configs } from '../../../fixtures/follow/gen/io.ts';
import { createRng } from '../../core/rng.ts';
import type { PracticeSettings, SelectionHistory, SelectionResult } from '../../core/types.ts';
import { ladderConfigs } from '../../rules/index.ts';
import { countEligible, countUnseenRanked, selectExcerpt } from './index.ts';
import { shippedManifest } from './testing/shipped.ts';

const file = configs();
const ladder = ladderConfigs(file);
const manifest = shippedManifest((f) => readFileSync(join(process.cwd(), 'public/corpus/v1', f), 'utf8'));
const launch = file.instruments.instruments.filter((i) => i.status === 'launch').map((i) => i.id);
const settings = (instrumentId: string, level: number, seed: number, mode: 'ranked' | 'practice' = 'practice'): PracticeSettings => ({
  instrumentId, level, writtenKey: 'random', meter: 'random', bpm: 'random', bars: 'random', mode, listening: true, metronome: 'audible', clickTimbre: 'tick', outputMode: 'speakers', a4Hz: 440, seed,
});
const history = (playerLevel: number): SelectionHistory => ({ seenGroups: {}, recentExcerptIds: [], recentWorks: [], recentWrittenKeys: [], playerLevel });
const isResult = (r: unknown): r is SelectionResult => typeof r === 'object' && r !== null && 'entry' in r;
/** What the player gets, without the numbers that only name the difficulty. */
const served = (r: SelectionResult) => ({ id: r.entry.id, key: r.writtenKey, bpm: r.settings.bpm, meter: r.settings.meter, clef: r.clef, stretch: r.stretch, below: r.fromLevelBelow, range: r.bpmRange, shift: r.transposition });

describe('a piece at difficulty n + 1 is the piece level n served', () => {
  it('the same counts of eligible and unseen pieces, for every launch instrument and every level from 2', () => {
    for (const id of launch) {
      for (let n = 2; n <= 10; n++) {
        expect(countEligible(manifest, id, n + 1, null, ladder), `${id} level ${n}`).toBe(countEligible(manifest, id, n, null, file));
        expect(countUnseenRanked(manifest, id, n + 1, {}, ladder), `${id} level ${n} unseen`).toBe(countUnseenRanked(manifest, id, n, {}, file));
      }
    }
  });

  it('the same draw for the same seed: piece, key, tempo, meter, clef and pool', () => {
    let drawn = 0;
    for (const id of ['flute', 'voice-tenor', 'cello', 'trumpet-bb']) {
      for (let n = 2; n <= 10; n++) {
        for (const seed of [1, 7, 42, 2026]) {
          const before = selectExcerpt(manifest, settings(id, n, seed), history(n), file, createRng(1));
          const after = selectExcerpt(manifest, settings(id, n + 1, seed), history(n + 1), ladder, createRng(1));
          expect(isResult(after), `${id} level ${n} seed ${seed}`).toBe(isResult(before));
          if (!isResult(before) || !isResult(after)) continue;
          expect(served(after), `${id} level ${n} seed ${seed}`).toEqual(served(before));
          // Served, graded and credited at the difficulty asked for.
          expect(after.levelServed).toBe(n + 1);
          expect(after.settings.level).toBe(n + 1);
          drawn++;
        }
      }
    }
    expect(drawn).toBeGreaterThan(100);
  });

  it('difficulty 3 still mixes in the easiest pieces: level 1\'s, as "the level below"', () => {
    let below = 0;
    let total = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const r = selectExcerpt(manifest, settings('flute', 3, seed), history(3), ladder, createRng(1));
      if (!isResult(r)) continue;
      total++;
      if (r.fromLevelBelow) {
        below++;
        expect(r.entry.level).toBe(1);
      } else if (!r.stretch) expect(r.entry.level).toBe(2);
    }
    expect(total).toBe(300);
    // About the configured share (0.2), never the majority.
    expect(below / total).toBeGreaterThan(0.08);
    expect(below / total).toBeLessThan(0.35);
  });
});

describe('difficulties 1 and 2 for an instrument without scales', () => {
  it('difficulty 1 serves what level 1 served; difficulty 2 has level 2\'s rules, so it draws what difficulty 3 draws', () => {
    for (const id of ['sax-tenor', 'viola', 'trombone']) {
      expect(countEligible(manifest, id, 1, null, ladder), id).toBe(countEligible(manifest, id, 1, null, file));
      expect(countEligible(manifest, id, 2, null, ladder), id).toBe(countEligible(manifest, id, 3, null, ladder));
      for (const seed of [3, 11]) {
        const two = selectExcerpt(manifest, settings(id, 2, seed), history(2), ladder, createRng(1));
        const three = selectExcerpt(manifest, settings(id, 3, seed), history(3), ladder, createRng(1));
        if (isResult(two) && isResult(three)) {
          expect(served(two)).toEqual(served(three));
          expect(two.levelServed).toBe(2);
        } else expect(isResult(two)).toBe(isResult(three));
      }
    }
  });
});
