// Guitar scenarios for the bare-runtime job: the chord parser, the fuzzy matcher, the voicing generator and the
// planner must give byte-identical results in the ES2022-only context and under Node.
import { createRng } from '../../src/core/rng.ts';
import { describePlan, formatChordSymbol, generateVoicings, parseChordSymbol, planFingerings, rankChordSymbols, toChordDiagram } from '../../src/guitar/index.ts';
import type { ParsedChord, ProfileName } from '../../src/guitar/index.ts';

const SHEET = 'Eø A7 C-7 F7 F-7 B♭7 D♭7sus D7alt. E♭Δ A♭sus B♭Δ D-7 B♭-7 G7alt. A♭7 B♭° Dø FΔ N.C. C6/9 F#m7b5/A';
const ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const TYPES = ['', 'm', '6', 'maj7', 'm7', '7', '9', '13', '7sus', '7b9', '7#9', '7alt', 'm7b5', 'dim7', 'mMaj7', 'aug'];

function parsed(text: string): ParsedChord[] {
  return text.split(' ').flatMap((t) => {
    const c = parseChordSymbol(t);
    return c.kind === 'error' ? [] : [c];
  });
}

function planScenario(seed: number, profile: ProfileName): unknown {
  const rng = createRng(seed);
  const chords = parsed(Array.from({ length: 24 }, () => ROOTS[rng.int(0, ROOTS.length)]! + TYPES[rng.int(0, TYPES.length)]!).join(' '));
  const plan = planFingerings(chords, { profile });
  return { text: describePlan(plan, 'plain'), cost: plan.totalCost, travel: plan.totalTravel, alternatives: plan.steps.map((s) => s.alternatives.map((v) => v.id)) };
}

export const GUITAR_SCENARIOS: { id: string; run: () => unknown }[] = [
  { id: 'guitar-parse', run: () => SHEET.split(' ').map((t) => parseChordSymbol(t)) },
  { id: 'guitar-format', run: () => parsed(SHEET).map((c) => [formatChordSymbol(c, 'jazz'), formatChordSymbol(c, 'plain')]) },
  { id: 'guitar-suggest', run: () => ['BSA', 'Bb—7', 'Abs us', 'EbA', 'BBC)', 'D 7 alt.'].map((g) => rankChordSymbols(g)) },
  { id: 'guitar-voicings', run: () => parsed(SHEET).map((c) => generateVoicings(c).map((v) => [v.id, v.family, v.fingers.join(''), v.effort])) },
  { id: 'guitar-diagram', run: () => parsed('Cmaj7 Bbm7 G7alt').map((c) => generateVoicings(c).slice(0, 8).map(toChordDiagram)) },
  { id: 'guitar-plan-sheet', run: () => describePlan(planFingerings(parsed(SHEET))) },
  { id: 'guitar-plan-1', run: () => planScenario(1, 'comping') },
  { id: 'guitar-plan-2', run: () => planScenario(2, 'simple') },
  { id: 'guitar-plan-3', run: () => planScenario(3, 'full') },
];
