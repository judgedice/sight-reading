/**
 * The dictionary of the verdict messages the results screen can show (Settings > Advanced > Message dictionary): every
 * headline, note, confidence line, banner and tip, with the plain-words condition that chooses it.
 *
 * One table (`RESULTS_MESSAGES`) holds the messages that live in the copy catalogue; the tips come from the tip catalogue
 * (`config/tips.json`) itself, so they cannot drift. Thresholds in the conditions are read from the configs the code that
 * chooses the message reads (`sureLevelOf`, `rejudgedBanner`, `headerState`, `focusComponent`, `selectTips`), never
 * written again here. `messages.test.ts` fails when the results code or the catalogue holds a message that is not in the
 * dictionary, or the dictionary names a message that no longer exists.
 */
import type { Configs, PatternDef, TipDef } from '../../../core/types.ts';
import { copy, copyTemplate, type CopyKey, type CopyVars } from '../../../ui/copy/copy.ts';
import { DRIFT_MIN_MS, FOCUS_BELOW } from './model.ts';

export type MessageGroup = 'headline' | 'note' | 'confidence' | 'banner' | 'offer' | 'tip';

export const MESSAGE_GROUPS: readonly MessageGroup[] = ['headline', 'note', 'confidence', 'banner', 'offer', 'tip'];

export interface ResultsMessage {
  key: CopyKey;
  group: Exclude<MessageGroup, 'tip'>;
  /** When the message appears, in plain words; thresholds are read from the config. */
  when: (cfg: Configs) => string;
  /** Example values for the message's placeholders, so the text reads as the player would see it. */
  vars?: CopyVars;
}

const pct = (n: number): string => `${Math.round(n * 100)}%`;

/** The score range of a grade, from the grade scale itself ("90 to 96"). */
function gradeRange(cfg: Configs, grade: string): string {
  const scale = cfg.grading.grades.scale;
  const i = scale.findIndex((g) => g.grade === grade);
  const row = scale[i];
  if (!row) return '';
  const above = i > 0 ? scale[i - 1] : undefined;
  if (!above) return `a score of ${row.minScore} or more`;
  if (row.minScore === 0) return `a score under ${above.minScore}`;
  return `a score from ${row.minScore} to ${above.minScore - 1}`;
}

const needsClean = (cfg: Configs): string => (cfg.grading.grades.sRequiresNoWrongOrMissed ? ', with no wrong or missed notes' : '');

/**
 * Every results message in the copy catalogue. Order is the order the player meets them: the heading, the notes under
 * it, the confidence line, the banners, the offers.
 */
export const RESULTS_MESSAGES: readonly ResultsMessage[] = [
  // ---- headlines -----------------------------------------------------------------------------------------------
  { key: 'grade.S', group: 'headline', when: (c) => `The line under the grade letter when the try is graded and earned S: ${gradeRange(c, 'S')}${needsClean(c)}.` },
  { key: 'grade.A', group: 'headline', when: (c) => `Under the letter A: ${gradeRange(c, 'A')}${c.grading.grades.sRequiresNoWrongOrMissed ? ', or an S score that had a wrong or missed note' : ''}.` },
  { key: 'grade.B', group: 'headline', when: (c) => `Under the letter B: ${gradeRange(c, 'B')}.` },
  { key: 'grade.C', group: 'headline', when: (c) => `Under the letter C, the lowest passing grade: ${gradeRange(c, 'C')}.` },
  { key: 'grade.D', group: 'headline', when: (c) => `Under the letter D: ${gradeRange(c, 'D')}.` },
  { key: 'grade.F', group: 'headline', when: (c) => `Under the letter F: ${gradeRange(c, 'F')}.` },
  { key: 'results.notGraded', group: 'headline', when: () => 'The heading of a try played with listening off ("Practise without listening"): the app heard nothing, so there is no grade, no XP and a clean score.' },
  { key: 'results.badge.notGraded', group: 'headline', when: () => 'The heading of a try that was started but could not be graded (void): it was interrupted, nothing was heard, the device changed or fell behind, or the player stopped before the first note. The reason is the note under it.' },
  { key: 'badge.ranked', group: 'headline', when: () => 'The mode label of a graded try that counts: no reason made it practice.' },
  { key: 'badge.practice', group: 'headline', when: () => 'The mode label of a graded try that does not count toward rank and level (the reason, if any, is the note beside it).' },
  { key: 'badge.incomplete', group: 'headline', when: (c) => `The label of a try where fewer than ${pct(c.grading.gates.incompleteBelowMatchedFrac)} of the written notes were matched.` },
  { key: 'results.scale.practice', group: 'headline', when: () => 'In place of the XP and rank line after a scale try that is not a kept score: scales are practice.' },
  { key: 'results.scale.notKept', group: 'note', when: () => 'Before the reasons, after a scale the player started with Score kept that did not stay kept: it says so, then why, with the way to fix it.' },
  { key: 'results.drill.practice', group: 'headline', when: () => 'In place of the XP and rank line after a drill from a chart: drills are practice and never move the difficulty.' },
  { key: 'xp.headline', group: 'headline', when: () => 'After a ranked try that earned XP and is not in the level window.', vars: { xp: 42 } },
  { key: 'results.xp.ranked.window', group: 'headline', when: (c) => `After a ranked try that went into the level window: the count of tries at ${c.progression.levelWindow.offer.score} or more, out of the ${c.progression.levelWindow.offer.minCount} needed to be offered the next difficulty.`, vars: { xp: 42, n: 2, need: 3 } },
  { key: 'xp.practice', group: 'headline', when: (c) => `After a practice try that earns a share of the XP (${pct(c.progression.xp.practiceMult)}) because it is a repeat or a practice try after the first of the day.`, vars: { xp: 10, percent: 25 } },
  { key: 'results.xp.practice', group: 'headline', when: () => 'After the first practice try of the day, which earns a quarter of the XP and leaves the difficulty alone.', vars: { xp: 10 } },
  { key: 'xp.none.repeat', group: 'headline', when: () => 'After a repeat of a piece already played today, when the repeat earns nothing.' },
  { key: 'xp.none.incomplete', group: 'headline', when: () => 'After an incomplete try (fewer than half the notes came through): the score is capped and earns no XP.' },
  { key: 'results.personalBest', group: 'headline', when: () => 'The ribbon under the grade when this try is the best score so far at that difficulty.', vars: { level: 4 } },

  // ---- notes under the heading -------------------------------------------------------------------------------------
  { key: 'ranked.reason.practice-mode', group: 'note', when: () => 'The player chose Practice. The results page leaves this reason out, because the Practice label already says it.' },
  { key: 'ranked.reason.seen-before', group: 'note', when: () => 'The piece was read before, so it is no longer a first sight read.' },
  { key: 'ranked.reason.scan-extended', group: 'note', when: () => 'The reading time before the try ran past the limit of the difficulty.' },
  { key: 'ranked.reason.tempo-below-90pct', group: 'note', when: (c) => `The tempo was under ${pct(c.grading.ranked.minTempoFracOfLevelMin)} of the lowest tempo of the difficulty.` },
  { key: 'ranked.reason.visual-metronome', group: 'note', when: () => 'The metronome was visual only, with no click to follow.' },
  { key: 'ranked.reason.calibration', group: 'note', when: () => 'The device has no measured timing calibration. A "Calibrate" button sits beside it, and the score card adds the timing note.' },
  { key: 'ranked.reason.measurement', group: 'note', when: (c) => `The audio check during the try did not pass: the delay was above ${c.grading.ranked.maxRtlMs} ms or the timing measurements were too uneven.` },
  { key: 'ranked.reason.familiar', group: 'note', when: () => 'The piece is a widely known tune, so reading it is not sight reading.' },
  { key: 'ranked.reason.skip-limit', group: 'note', when: () => 'The excerpt came after a skip, and skips are limited for kept scores.' },
  { key: 'ranked.reason.listened-first', group: 'note', when: () => 'The player pressed Listen first before the try.' },
  { key: 'ranked.reason.clockRate', group: 'note', when: () => 'The device\'s audio clock ran unevenly during the try.' },
  { key: 'badge.incomplete.tooltip', group: 'note', when: (c) => `Shown with the Incomplete label: fewer than ${pct(c.grading.gates.incompleteBelowMatchedFrac)} of the notes were matched, so the score is capped.` },
  { key: 'results.reason.calibrationStale', group: 'note', when: () => 'The try had a measured timing calibration, but it was marked out of date (the audio setup changed since). A "Calibrate" button sits beside it.' },
  { key: 'badge.timingStale', group: 'note', when: () => 'Under the score of a graded try whose measured timing calibration was marked out of date.' },
  { key: 'badge.timingOffset', group: 'note', when: () => 'Under the score of a graded try when the timing calibration is only an estimate (reported by the device, or not measured).' },
  { key: 'void.interrupted', group: 'note', when: () => 'A void try: the player or the app interrupted it (leaving, a phone call, the app going to the background).' },
  { key: 'void.noSignal', group: 'note', when: (c) => `A void try: no sound reached the app for ${c.grading.gates.voidNoSignalSec} seconds or more.` },
  { key: 'void.deviceChange', group: 'note', when: () => 'A void try: the microphone or the speakers changed during the try.' },
  { key: 'void.backlog', group: 'note', when: () => 'A void try: the device could not keep up with the audio (a backlog of sound waiting to be analysed).' },
  { key: 'void.captureGap', group: 'note', when: () => 'A void try: the microphone stream had a gap, so some of the playing was never heard.' },
  { key: 'void.stopped', group: 'note', when: () => 'A void try: the player stopped before playing the first note.' },
  { key: 'results.void.cleanScore', group: 'note', when: () => 'Above the clean score of a try that was not graded: nothing is marked.' },
  { key: 'component.focus', group: 'note', when: () => `In "How it went": names the component (Notes, In tune or Rhythm) that lost the most points, but only when it is under ${FOCUS_BELOW}.`, vars: { component: 'Rhythm' } },
  { key: 'component.inTune.notEnough', group: 'note', when: () => 'In "How it went": too few notes had a steady pitch to judge how in tune the try was, so the bar is left out.' },
  { key: 'results.drift.behind', group: 'note', when: () => `In "How it went": the try ended behind the written timing by ${DRIFT_MIN_MS} ms or more (the pace slowed).` },
  { key: 'results.drift.ahead', group: 'note', when: () => `In "How it went": the try ended ahead of the written timing by ${DRIFT_MIN_MS} ms or more (the pace sped up).` },
  { key: 'results.stops', group: 'note', when: () => 'In "How it went": the player stopped playing for a while inside the excerpt, one line for each stop.', vars: { n: 1, bar: 4, beats: 3 } },
  { key: 'results.restart', group: 'note', when: () => 'In "How it went": the player went back and replayed notes, one line for each restart.', vars: { bar: 3, n: 4 } },
  { key: 'results.rejudged', group: 'note', when: () => 'A button under the counts when at least one mark changed after the try: the live view and the final look at the whole try disagreed. It steps through those marks.', vars: { n: 3 } },

  // ---- how sure we are ---------------------------------------------------------------------------------------------
  { key: 'sure.clear', group: 'confidence', when: (c) => `Nearly every note was steady: at least ${pct(c.grading.ui.sure.clearAgree)} of the heard notes had frames that agree on one pitch, and at most ${c.grading.ui.sure.clearMaxChanged} marks changed after the try.`, vars: { steady: 27, total: 28 } },
  { key: 'sure.clear.plain', group: 'confidence', when: () => 'The same condition as the clear line, where the count of steady notes is not known.' },
  { key: 'sure.mostly', group: 'confidence', when: (c) => `At least ${pct(c.grading.ui.sure.mostlyAgree)} of the heard notes had frames that agree, and at most ${c.grading.ui.sure.mostlyMaxChanged} marks changed after the try, but not clear enough for the line above. A note whose frames straddle a semitone edge does not count as steady, so a wavering voice lands here.`, vars: { n: 3 } },
  { key: 'sure.mostly.none', group: 'confidence', when: () => 'The "mostly" level when no mark changed after the try: some notes were not steady, but nothing is in doubt, so it never says "0 marks may be wrong".' },
  { key: 'sure.unsure', group: 'confidence', when: () => 'Below the "mostly" limits: fewer steady notes or more changed marks, or no note was heard at all.' },
  { key: 'sure.unsure.help', group: 'confidence', when: () => 'The second line of the unsure message: it is shown together with it, every time. It is advice about the room and the level, not a measurement of the mic.' },

  // ---- banners above the score -------------------------------------------------------------------------------------
  { key: 'results.banner.clipping', group: 'banner', when: (c) => `More than ${pct(c.grading.gates.clippingBannerFrac)} of the sound hit the top of the microphone's range.` },
  { key: 'results.rejudged.banner', group: 'banner', when: (c) => `More than 10% of the marks changed after the try, and the signal was poor: the median clarity was under ${c.tips.selection.signal.minMedianClarity}, or more than ${pct(c.tips.selection.signal.maxClippingFrac)} of the sound clipped.` },
  { key: 'results.rejudged.banner.unsteady', group: 'banner', when: (c) => `More than 10% of the marks changed after the try, but the signal was clear (median clarity ${c.tips.selection.signal.minMedianClarity} or more, little clipping) or unknown. Typical for a wavering pitch, such as a shaky voice or vibrato.` },
  { key: 'results.banner.recheckShift', group: 'banner', when: () => 'A recheck of the audio delay found it moved since the calibration, or the device marked the calibration stale.' },

  // ---- level offers ------------------------------------------------------------------------------------------------
  { key: 'level.offer', group: 'offer', when: (c) => `Of the last ${c.progression.levelWindow.size} ranked tries at a difficulty, at least ${c.progression.levelWindow.offer.minCount} scored ${c.progression.levelWindow.offer.score} or more, their average is ${c.progression.levelWindow.offer.meanMin} or more, and ${c.progression.levelWindow.offer.minAtMidTempo} were at a mid tempo: offers the next difficulty, with Stay as the other choice.`, vars: { level: 3, next: 4 } },
  { key: 'level.autoUp', group: 'offer', when: (c) => `${c.progression.levelWindow.auto.consecutive} ranked tries in a row at ${c.progression.levelWindow.auto.score} or more moved the player up by itself; Undo is offered.`, vars: { level: 4, n: 8, score: 90 } },
  { key: 'level.down', group: 'offer', when: (c) => `Of the last ${c.progression.levelWindow.size} ranked tries at a difficulty above 1, the average is under ${c.progression.levelWindow.down.meanBelow}, or at least ${c.progression.levelWindow.down.countBelow} scored under ${c.progression.levelWindow.down.countScore}: suggests one difficulty lower.`, vars: { level: 4, lower: 3 } },
  { key: 'setup.difficulty.exhausted', group: 'offer', when: () => 'Every piece at the player\'s difficulty has been read: the move-up offer shows whatever the score was.', vars: { level: 3, next: 4 } },
];

export interface DictionaryRow {
  /** The copy key, or `tips.json#U01` for a tip. */
  key: string;
  group: MessageGroup;
  /** The text as the catalogue holds it with example values filled in (tips: with their {placeholders}). */
  text: string;
  /** The condition that shows it, in plain words. */
  when: string;
}

/** The text of a message with example values; a placeholder with no example stays visible. */
function sampleText(m: ResultsMessage): string {
  try {
    return copy(m.key, m.vars ?? {});
  } catch {
    return copyTemplate(m.key);
  }
}

const family = (t: TipDef): string => (t.family ? `${t.family}` : '');

/** The condition of one tip in plain words, from its definition and the selection rules. */
export function tipWhen(t: TipDef, cfg: Configs): string {
  const sel = cfg.tips.selection;
  const pattern = (id: string): PatternDef | undefined => cfg.tips.patterns.find((p) => p.id === id);
  const names = t.patterns.map((id) => `${id} "${pattern(id)?.name ?? id}"`).join(' or ');
  const parts = [
    `A pattern is found: ${names}, in at least ${sel.minEvidenceBars} different bars${sel.evidenceBarsExempt.some((id) => t.patterns.includes(id)) ? ' (not needed for this one)' : ''}.`,
    `It is the main tip when the pattern lost at least ${sel.primaryMinLostPoints} points; a second tip needs ${sel.secondaryMinLostPoints}. At most ${sel.maxTips} tips are shown.`,
  ];
  if (t.patterns.includes(sel.cleanReadPatternId)) parts[1] = 'It is shown only when no other tip is.';
  if (t.scope === 'family') parts.push(`Only for ${family(t)} instruments${t.instruments ? ` (${t.instruments.join(', ')})` : ''}.`);
  if (t.condition) parts.push(`Only when the detector reports "${t.condition}".`);
  if (t.assertsCause) parts.push(`It names a cause, so the pattern must have been the main one in ${sel.assertsCause.minPrimary} of the last ${sel.assertsCause.ofLast} tries.`);
  parts.push(`Difficulties ${t.minLevel} to ${t.maxLevel}. Not repeated within ${sel.skipRecent} tips.`);
  if (!t.enabled) parts.push('Switched off in the tip catalogue: never shown.');
  return parts.join(' ');
}

/** The tips of the catalogue as dictionary rows, in catalogue order. */
export function tipRows(cfg: Configs): DictionaryRow[] {
  return cfg.tips.tips.map((t) => ({ key: `tips.json#${t.id}`, group: 'tip' as const, text: t.text, when: tipWhen(t, cfg) }));
}

/** The whole dictionary: the copy-catalogue messages from `RESULTS_MESSAGES`, then every tip. */
export function messageDictionary(cfg: Configs): DictionaryRow[] {
  const messages = RESULTS_MESSAGES.map((m) => ({ key: m.key as string, group: m.group, text: sampleText(m), when: m.when(cfg) }));
  return [...messages, ...tipRows(cfg)];
}
