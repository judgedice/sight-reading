/**
 * Writes the two backups `src/store/ladder-migration.test.ts` compares (PLAN R91):
 *
 *   src/store/fixtures/export-v1-before-ladder.json   a version 1 backup, as a build before the ladder exported it
 *   src/store/fixtures/export-v2-after-ladder.json    the same player on the ladder, as this build must read it
 *
 *   pnpm exec tsx tools/store/make-ladder-fixture.ts
 *
 * Both are built here from made-up data (no player's backup was used). The "after" file is not produced by the
 * migration: it is the same builder run with the table below, written out by hand from the ruling (difficulty 1 stays
 * 1, every difficulty from 2 moves up by one), so the test compares the code with the ruling and not with itself.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppSettings, AttemptRecord, InstrumentProgress, PlayerProfile, ScaleRef } from '../../src/core/types.ts';
import { defaultAppSettings } from '../../src/store/defaults.ts';
import { makeAttempt, makeCalibration, makeProfile, makeScore } from '../../src/store/test-data.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** The ruling as a table: old difficulty to new. */
const AFTER: Readonly<Record<number, number>> = { 1: 1, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7, 7: 8, 8: 9, 9: 10, 10: 11 };

const SCALE: ScaleRef = { id: 'five-note-f', pattern: 'five-note', degrees: [1, 2, 3, 4, 5, 4, 3, 2, 1], tonic: { step: 'F', alter: 0, octave: 4 }, mode: 'major', meter: '4/4', noteBeats: 1, minLastBeats: 2 };

function build(on: 'before' | 'after'): unknown {
  const d = (n: number): number => (on === 'before' ? n : (AFTER[n] as number));
  const mark = on === 'before' ? {} : { ladder: 2 as const };
  const progress = (level: number, over: Partial<InstrumentProgress> = {}): InstrumentProgress => ({
    level: d(level),
    window: [],
    attemptsRanked: 0,
    bestByLevel: {},
    patternCounts: {},
    recentPrimaryPatterns: [],
    tuningOffsetCents: null,
    offerSuppressedUntil: null,
    pendingOffer: null,
    autoLevelUpUndo: null,
    autoRun: { count: 0, atMidTempo: 0 },
    placement: null,
    ...over,
  });
  const attempt = (i: number, level: number, over: Partial<AttemptRecord> = {}): AttemptRecord => {
    const a = makeAttempt(i, { levelServed: d(level), score: makeScore(80 + i), endReason: 'complete', ...over });
    const { ladder: _ladder, ...plain } = a;
    return { ...plain, ...mark, settingsResolved: { ...a.settingsResolved, ...over.settingsResolved, level: over.settingsResolved?.level === 'random' ? 'random' : d(level) } } as AttemptRecord;
  };
  const { ladder: _pl, ...profileBase } = makeProfile();
  const profile: PlayerProfile = {
    ...profileBase,
    ...mark,
    xp: 2740,
    rank: 4,
    activeInstrumentId: 'flute',
    instruments: {
      // Reading pieces at 4, an offer to move to 5 waiting, bests at every difficulty played, a full window.
      flute: progress(4, {
        attemptsRanked: 31,
        window: [3, 4, 5, 6, 7].map((i) => ({ attemptId: makeAttempt(i).id, score: 84 + i, atMidTempo: i % 2 === 0 })),
        bestByLevel: { [d(1)]: 97, [d(2)]: 93, [d(3)]: 90, [d(4)]: 91 },
        pendingOffer: { to: d(5) },
      }),
      // A singer who never left difficulty 1: stays on 1 (simple scales).
      'voice-tenor': progress(1, { attemptsRanked: 6, bestByLevel: { [d(1)]: 88 } }),
      // Moved up automatically from 2 to 3, with Undo still on offer.
      cello: progress(3, { attemptsRanked: 14, autoLevelUpUndo: { from: d(2) }, bestByLevel: { [d(2)]: 95 } }),
      // Half-way through "Find my difficulty".
      violin: progress(2, { placement: { step: 2, results: [{ level: d(2), score: 91 }, { level: d(4), score: 58 }] } }),
      // The top of the old ladder is the top of the new one.
      'trumpet-bb': progress(10, { bestByLevel: { [d(9)]: 80, [d(10)]: 71 } }),
    },
  };
  const attempts: AttemptRecord[] = [
    // A difficulty 1 piece from before difficulty 1 was scales: stays at 1.
    attempt(0, 1, { instrumentId: 'flute' }),
    attempt(1, 2, { instrumentId: 'flute' }),
    attempt(2, 3, { instrumentId: 'flute' }),
    ...[3, 4, 5, 6, 7].map((i) => attempt(i, 4, { instrumentId: 'flute' })),
    // A stretch piece served one above the player's difficulty.
    attempt(8, 5, { instrumentId: 'flute', stretch: true }),
    // A scale try at difficulty 1.
    attempt(9, 1, { instrumentId: 'voice-tenor', excerptId: 'scale:voice-tenor:five-note-f', dedupeGroup: 'scale:five-note-f', kind: 'scale', scale: SCALE }),
    // A placement piece, and a try asked for with the withdrawn "Follow my progress" (level 'random').
    attempt(10, 4, { instrumentId: 'violin', placement: true }),
    attempt(11, 2, { instrumentId: 'cello', settingsResolved: { ...makeAttempt(11).settingsResolved, level: 'random' } }),
    attempt(12, 10, { instrumentId: 'trumpet-bb' }),
    // A void try has no score; its difficulty still moves.
    attempt(13, 6, { instrumentId: 'flute', score: null, endReason: 'void', voidReason: 'interrupted' }),
  ];
  const { ladder: _sl, ...settingsBase } = defaultAppSettings();
  const settings = { ...settingsBase, ...mark, onboardingDone: true, practice: { ...settingsBase.practice, instrumentId: 'flute', level: d(4), mode: 'ranked' } } as AppSettings;
  return {
    format: 'sightread-export',
    version: on === 'before' ? 1 : 2,
    exportedAt: '2026-11-30T09:00:00.000Z',
    appVersion: '0.1.0',
    profile,
    attempts,
    calibrations: [makeCalibration('route-a')],
    settings,
    kv: { 'hint-seen': { a: [1, 2, null] } },
  };
}

for (const [name, on] of [['export-v1-before-ladder.json', 'before'], ['export-v2-after-ladder.json', 'after']] as const) {
  writeFileSync(join(root, 'src/store/fixtures', name), `${JSON.stringify(build(on), null, 2)}\n`);
  process.stdout.write(`wrote src/store/fixtures/${name}\n`);
}
