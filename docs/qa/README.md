# QA: the owner requests ledger

`OWNER-REQUESTS.md` lists each behaviour the owner asked for or approved, its protecting test and last check.

## When

- Before every push that changes a screen, a copy string or an audio flow: run the default suites, `pnpm qa:ledger`,
  and the gated suite for the area you touched.
- Before a hand-off: run everything, read `docs/screenshots/`, update "Last checked".

## Commands (times from an idle 4-core machine, 2026-12-02)

    pnpm typecheck && pnpm lint    # 40 s and 20 s
    pnpm test                      # unit, about 5400 tests, 5 min
    pnpm test:e2e                  # default browser specs
    pnpm qa:ledger                 # every cited test file and title still exists, 2 s
Gated suites, skipped by the default run (own port variable in brackets, run one at a time):

    pnpm exec playwright test -c e2e/a11y/playwright.a11y.config.ts          # 6 min [E2E_A11Y_PORT]
    pnpm exec playwright test -c e2e/loop/playwright.loop.config.ts          # 4 min [E2E_LOOP_PORT]
    pnpm exec playwright test -c e2e/setup/playwright.setup.config.ts        # 1.5 min [E2E_SETUP_PORT]
    pnpm exec playwright test -c e2e/design/playwright.design.config.ts      # 6 min [E2E_DESIGN_PORT]
    pnpm exec playwright test -c e2e/tour/playwright.tour.config.ts          # 8 min a project, 4 [E2E_TOUR_PORT]
    pnpm exec playwright test -c e2e/audio/playwright.audio.config.ts        # 1 min
    pnpm exec playwright test -c e2e/chordsheet/playwright.chordsheet.config.ts   # 15 s
    pnpm exec playwright test -c e2e/synthetic/playwright.synthetic.config.ts     # 3 min
    pnpm exec playwright test -c e2e/slice/playwright.slice.config.ts        # 1 min [E2E_SLICE_PORT]
    bash tools/native/e2e-linux.sh                                           # native shell, needs the shell build

The tour overwrites tracked files in `docs/screenshots/`: look at them, then restore what you did not mean to change.
A fake-microphone spec that fails: rerun it alone before calling it a regression.

## Checks for every screen-changing push

The owner's two standing rules (2026-12-11, D-055 and D-056). Look at each screen you changed at 1280 by 800, 1024 wide, a narrow window (about 600) and a phone (390 by 844 and 320 wide), and tick both:

1. **Controls never scroll away.** Anything the player needs while the content moves stays in view: **Stop** while chords sound, the try toolbar, the pinned bar on phone results, the Metronome strip. Scroll the page to the bottom and to a sounding chord, and check the control is still there and still works.
2. **Controls and content never overlap.** Nothing sits on top of text, the score, a button or the last row: the app bar and its chip and tabs, the floating Metronome and Tuner, the **Stop** bar, the pinned bar and the count-in band. The content must have room (padding or a flow strip), not just sit clear at one size.

A fix needs a test that fails when the overlap comes back. The general overlap test exists (D-056, OR-194): one checker, `src/testkit/overlap.ts`, run over the app at 320 x 640, 390 x 844, 1024 x 768 and 1280 x 800 by `e2e/overlap.spec.ts` (`pnpm test:e2e`, about 1.5 min with 4 workers) and over results by `src/app/screens/results/overlap.test.ts` (`pnpm test`, about 35 s). A new screen or panel is added to the state list in those two files. The checker's header lists the layering it allows (a modal dialog over the page, a pop-over over its own trigger, a docked bar over content that is scrolling away behind it) and the one listed exception, the pinned bar on phone results. A known larger defect stays as an expected failure (`test.fail`, `it.fails`) whose title says `KNOWN DEFECT`; when one is fixed its test starts to fail, and the marker is removed.

## Rules

- A new owner request adds a row and a test in the same change. A row with no test is "unprotected" and says why.
- Cite a test as `` `path :: title` `` with a title copied from the file; never one built in a loop. Renaming or
  deleting a cited test fails `pnpm qa:ledger` until the row is updated.
- Status: protected (a test fails if it regresses), weak (say what is missing), unprotected.
- No personal names or sheet music in the ledger, tests or screenshots.
