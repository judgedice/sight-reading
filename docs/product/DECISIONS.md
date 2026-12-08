# Decision registry

Rulings made before 2026-12-07 live in `docs/PLAN.md` (R1 to R91) and are not copied here.
Decisions from 2026-12-07 on are recorded here, one row each. A later row that changes an earlier one says so in Status.

Kept by the product owner role (D-042), updated at each round's review. "Owner" means the human owner said it. "Lead" means the team lead chose it because the owner had no view. Dates are the day the decision was made, not the day it was built.

| Id | Date | Decision | Who | Status | Where it shows |
|---|---|---|---|---|---|
| D-001 | 2026-12-07 | The daily token budget is 1,000,000. | Owner | Superseded by D-032 | `BUDGET.md` |
| D-002 | 2026-12-07 | The token allowance resets every Tuesday at 4 PM (assumed US Eastern, not yet confirmed). | Owner | In force | `BUDGET.md` |
| D-003 | 2026-12-07 | Every agent runs one step below the default effort (medium), because time is not the constraint. | Owner | In force | `BUDGET.md` |
| D-004 | 2026-12-07 | The ledger carries one daily report of spend against budget and against estimate. | Owner | In force | `BUDGET.md` ledger |
| D-005 | 2026-12-07 | If tokens run out, record the date, what was running, and the spend, then adjust the budget. | Owner | In force | `BUDGET.md` Run-outs |
| D-006 | 2026-12-07 | The roadmap gains a Tuner, a Metronome, and a Search, placed in Next ahead of item 6. | Owner | In force; Tuner and Metronome shipped, Search not built | `ROADMAP.md` Owner additions |
| D-007 | 2026-12-07 | History sits inside Progress. | Owner | In force; shipped 2026-12-08 (see D-029) | `NAVIGATION.md` section 8 |
| D-008 | 2026-12-07 | The section for notes is named Sight reading and holds scales; four destinations. | Owner | In force; not built (the tab is still Learn, D-028) | `NAVIGATION.md` section 8 |
| D-009 | 2026-12-07 | Home always goes to Home, and a breadcrumb shows where you are once you enter an area; each part is a way back. | Owner | In force; not built | `NAVIGATION.md` section 8 |
| D-010 | 2026-12-07 | A kept reharmonization is a version inside its chart. | Owner | In force; not built (item 5) | `NAVIGATION.md` section 8 |
| D-011 | 2026-12-07 | Guitar shapes sits second behind Chord tones for every instrument, guitar included. | Owner | In force; shipped. Guitar players now open on Guitar shapes (D-026), which changes the default and not the order. | `NAVIGATION.md` section 8 |
| D-012 | 2026-12-07 | Hear the harmony appears in Home's Warm up as well as on a chart. | Owner | In force; not built (item 8) | `NAVIGATION.md` section 8 |
| D-013 | 2026-12-07 | The app has a Tuner and a Metronome. | Owner | In force; shipped (see D-018 and D-019) | `NAVIGATION.md` section 8 |
| D-014 | 2026-12-07 | The app has a search that reaches every screen and action, like Spotlight. | Owner | In force; not built | `NAVIGATION.md` section 8 |
| D-015 | 2026-12-07 | Listen after a try plays your own recording, kept on the device. | Owner | In force; shipped. No ruling amends R9 (stored audio), see the review. | `ROADMAP.md` item 1; Settings, Data |
| D-016 | 2026-12-07 | The try screen has simple on/off switches (Beat line, Click, Accent beat one, listening). | Owner | In force; shipped 2026-12-07 | `ROADMAP.md` item 1; try toolbar |
| D-017 | 2026-12-07 | The whole piece is visible during a try. | Owner | Superseded by D-027 (paging, two lines at a time) | `ROADMAP.md` item 1 |
| D-018 | 2026-12-07 | Beat one has its own sound in a try. | Owner | In force; the sound is Bell and Tick (D-024). The Settings hint still says "higher and a little louder", see the review. | `ROADMAP.md` item 1 |
| D-019 | 2026-12-07 | Guitar chords is renamed Charts and serves every instrument, with `/chords` redirecting to `/charts`. | Lead (recommended in the roadmap; the owner raised no objection and Charts is a named tab) | In force; shipped | `ROADMAP.md` decision 1; `routes.tsx` |
| D-020 | 2026-12-08 | The native Swift rewrite is dropped; the app continues with Tauri. | Owner | In force | `docs/native/`, `docs/PLAN.md` R83 |
| D-021 | 2026-12-08 | Tuner and Metronome are small icons, always visible in the top bar. | Owner | In force; shipped | `Shell.tsx`; `NAVIGATION.md` section 9 |
| D-022 | 2026-12-08 | The Metronome is a floating window above all screens, and closing it stops the click. | Owner | In force; supersedes the lead's earlier design where it kept running after the window closed | `metronome/`; `NAVIGATION.md` section 9 |
| D-023 | 2026-12-08 | Beat one in the Metronome is a different sound, not a louder one. | Owner | In force; shipped in the Metronome | `metronome/` |
| D-024 | 2026-12-08 | The two sounds are called Bell (beat one) and Tick (the other beats). | Owner | In force | Metronome sound names |
| D-025 | 2026-12-08 | Every try has a count-in of exactly two bars, with no automatic restart. | Owner | In force; shipped. Changes R70 and ledger row OR-051 ("one bar"). | `perform/`; `ROADMAP.md` What exists today (stale, now noted) |
| D-026 | 2026-12-08 | Guitar players open a chart on Guitar shapes by default. | Owner | In force; shipped | Chart view default |
| D-027 | 2026-12-08 | The score pages like sheet music, top to bottom, two lines at a time. | Owner | In force; supersedes D-017 and the one-line swapping | `score-frame` |
| D-028 | 2026-12-08 | The tabs are Learn and Charts. "Home" is renamed Learn. | Owner | In force; shipped. Supersedes R78 for the tab name and the "Home" back links. | `routes.tsx` TABS; `nav.home` is "Learn" |
| D-029 | 2026-12-08 | Progress is a bubble on the right of the top bar showing a small visual of progress; History lives inside Progress. | Owner | In force; shipped | `progress-bubble/`; `/progress/history` |
| D-030 | 2026-12-08 | The bubble measures rank, drawn as a ring of the way to the next rank. | Lead (owner: "I don't know") | In force; open to change, see Open decisions | `nav.progress.bubble` |
| D-031 | 2026-12-08 | Reharmonize starts with four rules: tritone substitution, secondary dominant, ii-V into a target, and minor iv. | Lead (owner: "I don't know") | In force; not built (item 5) | `ROADMAP.md` item 5 |
| D-032 | 2026-12-08 | The daily token budget is 2,000,000, and a QA team checks code and experience each round. | Owner | In force; supersedes D-001 | `BUDGET.md` |
| D-033 | 2026-12-08 | The review screen says it is a review, and a Slower button sits beside Listen. | Owner | In force; shipped | `results/review`; `listen.slower` |
| D-034 | 2026-12-08 | The save-diagnostics dialog closes after a save. | Owner | In force; shipped | Diagnostics dialog |
| D-035 | 2026-12-08 | A message dictionary lives in Settings, Advanced. | Owner | In force; shipped | `settings.advanced.dictionary` |
| D-036 | 2026-12-08 | The "several marks changed" banner needs at least three changed marks, and mentions the microphone only when the signal is poor. | Owner | In force; shipped | `results` banner |
| D-037 | 2026-12-08 | First-run setup can be rerun from Settings, Advanced ("Run setup again"), keeping scores, history, and difficulty. | Owner | In force; shipped | `settings.advanced.setup.run` |
| D-038 | 2026-12-08 | Reports to the owner cover plan versus actual, scope, and budget. | Owner | In force | This registry, review notes |
| D-039 | 2026-12-08 | A product owner role reviews each round and keeps this registry. | Owner | In force | This file |
| D-040 | 2026-12-08 | The Metronome stops when a count-in starts. | Lead | In force as written in the roadmap; not confirmed in code | `ROADMAP.md` Owner additions |
| D-041 | 2026-12-08 | Budget practice: QA is budgeted at about 40 percent of build cost for each step, and no agent starts whose low estimate exceeds what is left in the day. | Lead (recorded as the adjustment after the overrun) | In force | `BUDGET.md` Overruns |
| D-042 | 2026-12-08 | The product owner keeps the registry and the review in `docs/product/`, and does not edit `src/`, `src-tauri/`, `e2e/`, or the owner-requests ledger. | Lead | In force | This file |

## Open decisions

For the owner unless noted.

1. **Escape and Stop disagree.** Escape ends a try instantly (a ruling from the design spec, 04 section 8.5), while Stop asks first. Should they match?
2. **Stopping during the count-in.** It shows a results page with no try in it. Should it return to the read-through instead?
3. **Guitar cannot be chosen as an instrument.** Charts opens on Guitar shapes for guitar players (D-026), but guitar is not in the instrument picker, so nobody can be one. Add it, or make the default a chart setting?
4. **Where the Metronome stops.** It stops on a count-in (D-040), but the tools are now visible on every screen with chrome. Should it also stop on screens without the tools, such as the setup wizard?
5. **What the bubble measures.** Rank was the lead's default (D-030). Streak, today's minutes, or a score trend are the alternatives.
6. **Tuner and Metronome during a try.** `NAVIGATION.md` section 9 said neither is available during a count-in or a try. The shell draws both icons on every chrome but onboarding, including the try. Keep them, or hide them during a try?
7. **Search.** Decided (D-014), not scheduled. Build it before or after item 4?
8. **Roadmap decisions 2 to 7** are still unanswered: how many recordings to keep (20 is built), whether chart drills count with Keep my score, whether the four rules are right (D-031 is a lead default), whether a marked try over a backing is worth building, when the Mac check can run, and whether to allow reharmonize.com.
9. **Allowance reset time zone** is assumed US Eastern (D-002). Confirm.
10. **A ruling for stored recordings.** R9 says no stored audio. The app now keeps the last 20 tries. The owner asked for it (D-015), so the question is only whether to record an amendment to R9 in `docs/PLAN.md`.
