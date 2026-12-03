/**
 * Moving up the player's ladder (PLAN R91): from 1 (simple scales) to 2 (harder scales) to 3 (sight reading) by the
 * rules that were already there (02 §5.6; R68 as amended by R90: a kept scale try counts). Nothing new is scored: these
 * tests run the unchanged `applyAttempt` on the configs the app runs on and on scale tries as the session stores them.
 */
import { describe, expect, it } from 'vitest';
import { configs } from '../../../fixtures/follow/gen/io.ts';
import { makeMeter } from '../../core/time.ts';
import type { AttemptRecord, GradeInput, PlayerProfile, ProgressEvent, ScaleRef } from '../../core/types.ts';
import { ladderConfigs } from '../../rules/index.ts';
import { makeAttempt, makeProfile, makeScore } from '../../store/test-data.ts';
import { computeXp } from '../xp.ts';
import { applyAttempt, createProfile, rankFor, respondToLevelOffer, setInstrumentLevel, startPlacement, xpInputFor } from './index.ts';

const file = configs();
const ladder = ladderConfigs(file);
const SCALE: ScaleRef = { id: 'five-note-f', pattern: 'five-note', degrees: [1, 2, 3, 4, 5, 4, 3, 2, 1], tonic: { step: 'F', alter: 0, octave: 4 }, mode: 'major', meter: '4/4', noteBeats: 1, minLastBeats: 2 };

const start = (level = 1): PlayerProfile => setInstrumentLevel(createProfile('11111111-1111-4111-8111-111111111111', 'Player', '2026-03-01T09:00:00.000Z', 'voice-tenor', ladder), 'voice-tenor', level, ladder);
/** A kept scale try as the session stores it: ranked, at the difficulty of its set, at the set's tempo. */
const scaleTry = (i: number, level: number, score: number, bpm: number): AttemptRecord =>
  makeAttempt(i, { instrumentId: 'voice-tenor', levelServed: level, bpm, kind: 'scale', scale: SCALE, excerptId: 'scale:voice-tenor:five-note-f', dedupeGroup: 'scale:five-note-f', createdAt: '2026-03-01T10:00:00.000Z', endReason: 'complete', score: makeScore(score, true) });
const piece = (i: number, level: number, score: number, bpm: number): AttemptRecord =>
  makeAttempt(i, { instrumentId: 'voice-tenor', levelServed: level, bpm, excerptId: `x${i}`, dedupeGroup: `g${i}`, createdAt: '2026-03-01T10:00:00.000Z', endReason: 'complete', score: makeScore(score, true) });
const run = (p: PlayerProfile, attempts: AttemptRecord[]): { p: PlayerProfile; events: ProgressEvent[] } => {
  const events: ProgressEvent[] = [];
  let cur = p;
  for (const a of attempts) {
    const r = applyAttempt(cur, a, ladder);
    cur = r.profile;
    events.push(...r.events);
  }
  return { p: cur, events };
};
const offers = (events: ProgressEvent[]): ProgressEvent[] => events.filter((e) => e.type === 'level-up-offer' || e.type === 'level-up-auto');
const level = (p: PlayerProfile): number => p.instruments['voice-tenor']!.level;

describe('from 1 to 2 to 3 by the level window (02 §5.6, R90)', () => {
  it('five kept simple scales, four at 85 or more, at the scales\' tempo 68: the offer to move up to 2', () => {
    const r = run(start(1), [90, 88, 86, 79, 92].map((s, i) => scaleTry(i, 1, s, 68)));
    expect(offers(r.events)).toEqual([{ type: 'level-up-offer', instrumentId: 'voice-tenor', from: 1, to: 2 }]);
    expect(level(r.p)).toBe(1);
    // Accepting is the move: difficulty 2, harder scales, with a fresh window.
    const up = respondToLevelOffer(r.p, 'voice-tenor', true, ladder).profile;
    expect(up.instruments['voice-tenor']).toMatchObject({ level: 2, window: [], pendingOffer: null });
  });

  it('five kept harder scales at their tempo 72: the offer to move up to 3, sight reading', () => {
    const r = run(start(2), [91, 87, 85, 85, 80].map((s, i) => scaleTry(i, 2, s, 72)));
    expect(offers(r.events)).toEqual([{ type: 'level-up-offer', instrumentId: 'voice-tenor', from: 2, to: 3 }]);
    expect(level(respondToLevelOffer(r.p, 'voice-tenor', true, ladder).profile)).toBe(3);
  });

  it('eight kept scales in a row at 90 or more move up without asking, with Undo, as at any difficulty', () => {
    const r = run(start(1), Array.from({ length: 8 }, (_, i) => scaleTry(i, 1, 93, 68)));
    expect(r.events.filter((e) => e.type === 'level-up-auto')).toEqual([{ type: 'level-up-auto', instrumentId: 'voice-tenor', from: 1, to: 2 }]);
    expect(r.p.instruments['voice-tenor']).toMatchObject({ level: 2, autoLevelUpUndo: { from: 1 } });
  });

  it('declining keeps the player on the scales and holds the offer back for five kept tries', () => {
    // 88s: enough for the offer (85), short of the eight-in-a-row automatic move (90).
    const r = run(start(1), [88, 88, 88, 88, 88].map((s, i) => scaleTry(i, 1, s, 68)));
    const stay = respondToLevelOffer(r.p, 'voice-tenor', false, ladder).profile;
    expect(level(stay)).toBe(1);
    const more = run(stay, [88, 88, 88, 88, 88].map((s, i) => scaleTry(10 + i, 1, s, 68)));
    expect(offers(more.events)).toEqual([]);
    expect(offers(run(more.p, [scaleTry(20, 1, 88, 68)]).events)).toEqual([{ type: 'level-up-offer', instrumentId: 'voice-tenor', from: 1, to: 2 }]);
  });

  it('scales sung slower than the middle tempo are kept and scored but do not earn the offer (two must be at mid tempo)', () => {
    const slow = run(start(2), [95, 95, 95, 95, 95].map((s, i) => scaleTry(i, 2, s, 60)));
    expect(offers(slow.events)).toEqual([]);
    expect(slow.p.instruments['voice-tenor']!.window.map((w) => w.atMidTempo)).toEqual([false, false, false, false, false]);
    // The shipped tempos are the middles: 68 at 1 (60 to 76) and 72 at 2 (60 to 84).
    expect((ladder.levelByNumber[1]!.tempo.minBpm + ladder.levelByNumber[1]!.tempo.maxBpm) / 2).toBe(68);
    expect((ladder.levelByNumber[2]!.tempo.minBpm + ladder.levelByNumber[2]!.tempo.maxBpm) / 2).toBe(72);
  });

  it('weak scores do not move the player, and a run of them suggests the difficulty below (never below 1)', () => {
    const at2 = run(start(2), [50, 52, 40, 58, 54].map((s, i) => scaleTry(i, 2, s, 72)));
    expect(offers(at2.events)).toEqual([]);
    expect(at2.events.filter((e) => e.type === 'level-down-suggestion')).toEqual([{ type: 'level-down-suggestion', instrumentId: 'voice-tenor', level: 2 }]);
    const at1 = run(start(1), [50, 52, 40, 58, 54].map((s, i) => scaleTry(i, 1, s, 68)));
    expect(at1.events.filter((e) => e.type === 'level-down-suggestion')).toEqual([]);
  });

  it('a simple scale kept by a player who is at 2 earns its score but does not fill the window of 2', () => {
    const r = run(start(2), [95, 95, 95, 95, 95].map((s, i) => scaleTry(i, 1, s, 68)));
    expect(r.p.instruments['voice-tenor']!.window).toEqual([]);
    expect(offers(r.events)).toEqual([]);
  });

  it('from 3 on, pieces move the player as before: the window of 3 uses the tempo range level 2 had', () => {
    const mid = (file.levelByNumber[2]!.tempo.minBpm + file.levelByNumber[2]!.tempo.maxBpm) / 2;
    const r = run(start(3), [90, 88, 86, 85, 92].map((s, i) => piece(i, 3, s, mid)));
    expect(offers(r.events)).toEqual([{ type: 'level-up-offer', instrumentId: 'voice-tenor', from: 3, to: 4 }]);
  });

  it('the top of the ladder is 11: no offer there, and a difficulty above it is not a place', () => {
    const top = run(start(11), Array.from({ length: 8 }, (_, i) => piece(i, 11, 99, 200)));
    expect(offers(top.events)).toEqual([]);
    expect(level(setInstrumentLevel(start(1), 'voice-tenor', 99, ladder))).toBe(11);
  });
});

describe('what a try earns did not change', () => {
  const meter = makeMeter(4, 4);
  const xpAt = (cfg: typeof file, lvl: number, bpm: number, playerLevel = lvl): number => {
    const p = makeProfile({ streak: { days: 0, lastDay: null }, daily: { day: '2026-03-01', rankedCount: 0, attemptCount: 0, repeats: {} }, instruments: { flute: { ...makeProfile().instruments['flute']!, level: playerLevel } } });
    const xp = xpInputFor(p, { instrumentId: 'flute', excerptId: 'e', randomized: { key: true, meter: false, tempo: true }, placement: false }, '2026-03-01');
    return computeXp({ cfg, level: lvl, bpm, meter, xp, ranking: { metronome: 'countInOnly' } } as unknown as GradeInput, 88, 'ok', true).total;
  };

  it('a piece at difficulty n + 1 earns exactly what it earned at level n, for every level and tempo', () => {
    for (let n = 2; n <= 10; n++) {
      const t = file.levelByNumber[n]!.tempo;
      for (const bpm of [t.minBpm, (t.minBpm + t.maxBpm) / 2, t.maxBpm]) expect(xpAt(ladder, n + 1, bpm), `level ${n} at ${bpm}`).toBe(xpAt(file, n, bpm));
    }
  });

  it('a difficulty 1 scale earns what it did; a difficulty 2 scale earns level 2\'s base', () => {
    expect(xpAt(ladder, 1, 68)).toBe(xpAt(file, 1, 68));
    expect(xpAt(ladder, 2, 72)).toBe(xpAt(file, 2, 72));
  });

  it('ranks need the same XP, and the difficulty a player at the rank\'s old level now stands on', () => {
    expect(rankFor(300, 2, ladder).rank).toBe(1);
    expect(rankFor(300, 3, ladder).rank).toBe(2);
    expect(rankFor(52000, 11, ladder)).toMatchObject({ rank: 10, name: 'Maestro', next: null });
    for (let n = 1; n <= 10; n++) for (const xp of [0, 299, 300, 2500, 9000, 52000]) expect(rankFor(xp, n >= 2 ? n + 1 : n, ladder).rank, `level ${n}, ${xp} XP`).toBe(rankFor(xp, n, file).rank);
  });

  it('"Find my difficulty" starts on the first sight-reading difficulty and can land on 1', () => {
    const placed = startPlacement(start(1), 'voice-tenor', ladder);
    expect(placed.firstLevel).toBe(3);
    // 3 goes well: up two, to 5. Then two that do not: the highest difficulty read at 75 or more stands.
    let p = applyAttempt(placed.profile, { ...piece(1, 3, 90, 80), placement: true }, ladder);
    expect(p.events).toContainEqual({ type: 'placement-step', instrumentId: 'voice-tenor', nextLevel: 5 });
    p = applyAttempt(p.profile, { ...piece(2, 5, 50, 80), placement: true }, ladder);
    p = applyAttempt(p.profile, { ...piece(3, 4, 60, 80), placement: true }, ladder);
    expect(p.events).toContainEqual({ type: 'placement-done', instrumentId: 'voice-tenor', level: 3 });
    // Nothing read at 75 or more: back to 1, simple scales.
    let q = applyAttempt(startPlacement(start(1), 'voice-tenor', ladder).profile, { ...piece(4, 3, 40, 80), placement: true }, ladder);
    q = applyAttempt(q.profile, { ...piece(5, 2, 40, 80), placement: true }, ladder);
    q = applyAttempt(q.profile, { ...piece(6, 1, 40, 80), placement: true }, ladder);
    expect(q.events).toContainEqual({ type: 'placement-done', instrumentId: 'voice-tenor', level: 1 });
  });
});
