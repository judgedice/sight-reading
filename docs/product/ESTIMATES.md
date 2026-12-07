# Sightread token estimates

Written 2026-12-07 for the roadmap in `docs/product/ROADMAP.md` and the navigation in `docs/product/NAVIGATION.md` (sections 8 and 9). All figures are agent tokens, input plus output, in thousands, and are rough. They are one lead's estimate anchored on this session's measured costs (a research agent run about 100k, a medium feature through session, backend, UI and tests several hundred thousand), not three separate estimator reports. The three estimator agents were not spawned because this session had no agent-spawning tool; the estimate covers the same three disciplines (front end and navigation; audio, session and music logic; QA and verification) and was made from the two product documents only, without reading the code. Treat every range as plus or minus a third, and the high end as the plan when an item touches stored audio or the detector.

## Estimate table

Columns: FE is front end and navigation, AL is audio and logic, QA is tests, lint and gates. Totals are thousands of tokens before overhead. Tier is the smallest model that is enough for most of the item.

| Item | FE | AL | QA | Total | Tier | Top risk |
|---|---|---|---|---|---|---|
| 1. Finish the try loop | 150-300 | 250-500 | 150-300 | 550-1100 | mid, top for the recording storage design | Needs a new ruling amending R9 and a storage limit; repeated full 5-minute test runs |
| 2. First real-hardware check | 0-50 | 100-250 | 50-100 | 150-400 | mid | Agents only analyse; the numbers depend on the owner's Mac time, and a detector change would add a full cycle |
| 3. Charts for every instrument | 200-400 | 200-400 | 150-300 | 550-1100 | mid | Transposition and chord-tone spelling for every instrument, plus the rename touching copy and tests |
| 4. Play the changes | 150-300 | 250-500 | 150-300 | 550-1100 | mid | Generating drills from chord symbols that suit the existing scale and session pipeline |
| 5. Reharmonize, first version | 300-600 | 300-600 | 200-400 | 800-1600 | top for rule design, mid for building | Rule correctness and wording; kept versions inside a chart touch the chart store |
| 6. Today's practice | 250-500 | 100-200 | 150-300 | 500-1000 | mid | Home is already the screen the owner found overwhelming; layout rework loops |
| Tuner | 80-150 | 80-150 | 50-100 | 210-400 | mid | Needle stability and instrument-written note names on real audio |
| Metronome | 80-150 | 100-200 | 50-100 | 230-450 | mid | Sharing the try's click engine without disturbing count-in and try timing |
| Search | 250-500 | 50-100 | 150-250 | 450-850 | mid | Index drifting from routes, copy and settings as the tree changes |
| Navigation step 1 (rename to Charts, redirect, try switches) | 100-200 | 0 | 80-150 | 180-350 | small to mid | Copy and test strings across the suite; overlaps item 3, so build together |
| Navigation step 2 (Home button, breadcrumbs, loop origin) | 250-500 | 50-100 | 150-300 | 450-900 | mid | Every loop entry must pass its origin and return exactly; many e2e paths |
| Navigation step 3 (Home plan, Sight reading, History inside Progress) | 400-800 | 0-50 | 250-450 | 650-1300 | mid | Largest structural change; routes, tab memory and e2e all move at once |
| Total, all rows | 2210-4450 | 1480-3050 | 1580-3000 | 5270-10550 | | |

Later items, one-line rough figures: item 7 Play along 1000-2000, item 8 Hear the harmony 400-800, item 9 Read your own sheet music 1000-2000, item 10 Phones 800-1500 and mostly owner-gated.

## Recommended build order

1. Item 3 with navigation step 1. The rename to Charts and the chord-tone view come first because items 4 and 5 and the search tree all sit on them.
2. Item 2 starts as soon as the owner can run the Mac check, in parallel with everything else. Its numbers decide whether detector work is needed before anything marks a chart drill, so schedule the owner early.
3. Tuner and Metronome. They are independent of the chart work and cheap. They need a place in the bar, so build them after step 1 and before the breadcrumb work. The metronome must stop on count-in.
4. Item 1, once the owner has ruled on R9 and the storage limit (roadmap decisions 2 and 6).
5. Navigation step 2, the Home button, breadcrumbs and loop origin, because item 4 needs the loop to return to its chart.
6. Item 4, then item 5. Item 5 depends on items 3 and 4.
7. Search, once the tree has settled enough for the index to be fed from one route registry. It can be built earlier at the cost of later reindexing.
8. Item 6 with navigation step 3. They are the structural change and need item 4. Home becomes the plan and Sight reading and Progress take their final shape.

## Budget packages

Package sizes include the overhead in the next section. Raw figures are before overhead.

**Small, about 1 million.** Item 3 and navigation step 1, raw 730-1450, about 1.0-2.0 million with overhead. It fits at the low end only. Alternative at the same size: Tuner, Metronome and navigation step 1, raw 620-1200. Left out: items 1, 2, 4, 5, 6, Search, navigation steps 2 and 3, and all Later items. The app ends with Charts for every instrument but no new practice mode.

**Medium, about 3 million.** Items 3, 1 and 4, Tuner, Metronome and navigation step 1, raw 2270-4500, about 3.1-6.1 million with overhead. Expect about 4 million; to hold to 3 million, defer item 1 (the highest-risk item) or accept the low end. Left out: item 5, Search, item 6, navigation steps 2 and 3, the agent side of item 2 beyond a few tens of thousands, and all Later items. Without step 2, the loop still returns to Home only, so chart drills land in a generic place.

**Large, about 6 million.** The medium set plus navigation step 2, item 5 and Search, raw 3970-7850, about 5.4-10.6 million with overhead. Expect about 7 million, so it is not certain to fit in 6 million; if it must, drop Search first. Left out: item 6, navigation step 3 (so the tab structure and History inside Progress do not change), item 2's detector follow-up work, and all Later items. Fully covering every row in the table needs about 7.1-14.2 million.

## Overheads

Add about 35 percent on top of the raw figures:

- Orchestration and progress reporting, about 10 percent. A lead session has to brief agents, collect results and report, and each handoff costs context that is read again.
- Review, about 10 percent. Strict lint, design rulings in the docs and a large test suite mean each change needs a review pass, and ruling conflicts (R9, R87, R89, R90, the tab list) must be checked.
- Rework, about 15 percent. Full test runs take about 5 minutes with long output, copy and test strings break across the suite after renames, and the owner's try-on-Mac feedback will reopen some work. The percentage is higher for items 1, 5 and navigation step 3.

## Needs the owner at the Mac

- Item 2: running `docs/native/TRY-ON-MAC.md`, recording calibration, and twenty real alto-sax tries with diagnostics audio on. Agents can only analyse the results.
- Item 1: confirming on real hardware that Listen plays the owner's own recording, that the on/off switches, whole-piece view and beat-one sound feel right, and deleting a recording works.
- Tuner and Metronome: judging needle steadiness against a real instrument, and click audibility through the Mac's speakers.
- Rulings only the owner can make: R9 amendment and recording limit (decision 2), whether chart drills count with Keep my score (decision 3), the four reharmonization rules (decision 4), and the reharmonize.com network setting (decision 7).
- Item 10, Phones: an Apple Developer account and a device run, outside this budget.
- Navigation step 3 and 5 checks: the named tests with the owner (find yesterday's try, start a session in one press) are human judgments.

## Revision from the code (2026-12-07)

Three estimators read the code (front end and navigation, audio and music logic, QA) and replaced the doc-only figures above. Thousands of tokens, before overhead. Items 1 and 2 are left out: item 1 is built and waits on the owner's Mac check, and item 2 is the owner's check.

| Item | Front end | Audio and logic | QA | Total | Confidence |
|---|---|---|---|---|---|
| 3. Charts for every instrument | 180-350 | 100-220 | 120-280 | 400-850 | medium |
| 4. Play the changes | 180-350 | 250-450 | 100-240 | 530-1,040 | low to medium |
| 5. Reharmonize | 350-650 | 200-380 | 150-350 | 700-1,380 | low |
| 6. Today's practice | 220-450 | 60-140 | 100-250 | 380-840 | medium |
| Tuner | 80-180 | 60-130 | 30-80 | 170-390 | medium |
| Metronome | 90-200 | 100-230 | 40-110 | 230-540 | medium |
| Search | 220-420 | 0 | 80-190 | 300-610 | low to medium |
| Nav step 1 (rename to Charts) | 80-170 | 0 | 80-170 | 160-340 | high |
| Nav step 2 (Home button, breadcrumbs, loop origin) | 250-480 | 0 | 120-280 | 370-760 | low |
| Nav step 3 (restructure) | 300-600 | 0 | 250-550 | 550-1,150 | low |
| **All rows** | 1,950-3,850 | 770-1,550 | 1,070-2,500 | **3,790-7,900** | |

Building item 3 with nav step 1, and item 6 with nav step 3, saves about 150 to 300 of QA. With the 35% overhead the whole set is about 5 to 10.5 million tokens, which is 5 to 11 days at the 1,000,000 daily budget.

What the code changed:

- **Cheaper:** nav step 1 (routes and tabs are single arrays, a redirect hook exists), Tuner and Metronome panels (overlay primitives, the Match a note needle, and the click engine exist), and item 3's logic (parsing, degrees, and instrument transposition exist; only spelling degrees as pitches is new).
- **Dearer:** nav step 2 (the router carries no origin, and about 15 screens navigate to Home by a fixed path) and item 4 (scale tries are tied to a single-tonic scale reference, so chart drills need a new attempt kind, prepare path, and backup format change across about 25 files).
- **Order:** item 4 depends on nav step 2, because a try started from a chart must return to it.
- **Unverified:** whether a free-running click and always-on tuner capture work on the native audio engine without Rust changes.

QA cost rules for every build agent: run only the touched folders' tests while building, the full unit suite once at the end of each step, and only the affected end-to-end specs; make renames in one pass and run typecheck and the copy check before any test run; batch the owner's Mac checks into one session per step.

Day plan at 1,000,000 tokens a day, overhead included:

1. Nav step 1 and Tuner.
2. Metronome, then start item 3.
3. Finish item 3.
4. Nav step 2.
5. Item 4, two days.
6. Item 5, two days.
7. Search.
8. Item 6 with nav step 3, two days.
