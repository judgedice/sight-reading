# Sightread roadmap

Written 2026-12-07. `docs/PLAN.md` still holds the rulings; anything here that changes one needs a new ruling before it is built. Decisions made since are in `docs/product/DECISIONS.md`. Dated status notes (2026-12-08 and 2026-12-09) follow each section that has moved; the original text is kept.

## Vision and who it is for

Sightread is one practice room for a single-line player or singer. You read music, hear it, understand its harmony, play over it, and see what changed, all through the same try loop: read-through, count-in, play, marks, Listen, and History. Every new area feeds that loop, so a chord chart becomes something you play and get marked on, not just something you look at. Everything stays on your device.

- **Primary user:** an adult improving player of a single-line instrument who wants daily, honest feedback and is moving into jazz harmony. You (alto sax, desktop app on a Mac with speakers) are the reference user.
- **Secondary user:** a beginner singer or instrumentalist who starts on scales and moves into sight reading. Home, the difficulty ladder, and setup were shaped for this player.

## What exists today

- **Read:** sight reading from 957 public-domain excerpts across difficulties 3 to 11, with a read-through, "Look before you play", a one-bar count-in, and a beat line. Difficulties 1 and 2 are generated scales (simple, then pentatonic, modal, and blues) for every launch instrument and voice.
- **Hear:** each instrument's own sampled sound for the range card, starting pitch, Listen (written music, at tempo or slower), and "Hear what we heard". Match a note gives a live needle for one held note.
- **Mark and grade:** live marks (right notes glow, wrong notes shown in grey at the pitch played), a 0 to 100 score, grade, XP, rank, streak, at most two tips, and a fuller review after the try. "Keep my score" decides whether a try counts.
- **Track:** History of every try with its marked score, a Progress screen (rank ladder, bests, common mistakes), and backup export and import.
- **Harmony:** Guitar chords reads chord symbols from a PDF or photo on the device, lets you correct them, and shows fretboard shapes chosen for the whole progression, with a strum to hear each one.
- **Platform:** a web build and a Tauri desktop shell with a Rust audio engine. Calibration is per audio route.

Limits: accuracy is proven on synthetic audio only, nothing but your calibration has run on real hardware, and the chord section serves only guitarists. The try-screen decisions from this session (Listen plays your own recording kept on the device, simple on/off switches, the whole piece visible during a try, and a separate sound for beat one) are decided but not yet confirmed on your Mac.

## Pillars

1. **Read.** Sight reading and scales are the core, and everything else is marked through the same loop.
2. **Hear.** Hearing the music and then hearing yourself is how a player corrects what the marks show; Listen to your own try closes that gap.
3. **Harmony.** Chord charts and reharmonization are what you asked for, and the research (unverified) found no product that marks you playing a reharmonized progression.
4. **Play along.** Practising over chords, not only a click, is what turns harmony knowledge into playing.
5. **Practise and track.** One plan and one History across all pillars is what makes this one app rather than five tools.

## Phased roadmap

Sizes: S is days, M is two to four weeks, L is more than a month.

### Now

**1. Finish the try loop on your Mac.**
- What: land and verify the four decided changes: Listen plays your own recording, on/off switches on the try screen, the whole piece visible, and beat one's own sound.
- Problem: you want a consistent loop, and hearing yourself is the fastest correction.
- Builds on: the diagnostics audio capture (R64), `ListenControls`, the try screen's Beat line, Click, and Accent switches.
- Size: M. Depends on: a ruling amending R9 (stored audio), and a storage limit for recordings.
- Worked if: you use Listen after most tries in a week, and no recording ever leaves the device unless you export it.

**2. First real-hardware check.**
- What: you run `docs/native/TRY-ON-MAC.md`; we record calibration numbers and twenty real alto-sax tries with diagnostics audio on.
- Problem: accuracy is unproven on a real instrument, and every later feature grades through the same detector.
- Builds on: the native engine, calibration, and the replay tool in `tools/diagnostics/`.
- Size: S. Depends on: your time at the Mac.
- Worked if: marks you disagree with are under one in twenty notes, or we know which detector change fixes them.

**3. Charts for every instrument.**
- What: Guitar chords becomes Charts. A chart (read from a page or typed) shows each chord's tones written for your instrument, so an alto sax sees E♭ transposition; guitar shapes stay as one view.
- Problem: the harmony section today helps only guitarists.
- Builds on: `src/guitar` symbol parser, `src/chordsheet` page reader, `src/store/charts.ts`, and the transposer in `src/corpus`.
- Size: M. Depends on: nothing new.
- Worked if: you open one of your own charts and read its chord tones in your key without converting anything.

### Next

**4. Play the changes.**
- What: from any chart, generate arpeggios and guide tones (thirds and sevenths) for each chord and run them as tries, generated in code like scales and marked the same way.
- Problem: knowing chord tones is not the same as finding them at tempo.
- Builds on: the scale generator in `src/corpus/scales` (patterns with altered notes), the session pipeline, and History's scale filter.
- Size: M. Depends on: item 3.
- Worked if: you play the changes of a tune you are learning at least three days in a week, and its scores rise.

**5. Reharmonize, first version.**
- What: on a chart, choose a bar range and see substitutions from four rules: tritone substitution, a secondary dominant before a target chord, a ii-V into a target chord, and minor iv from the parallel minor. Original and new chords sit side by side; you hear both on the piano sound at your tempo, keep the ones you like, and practise the result with item 4.
- Does not: rewrite the melody, check that a substitution fits the melody, voice-lead, recommend tunes, learn a style, or use an online or AI service. Every suggestion comes from a named rule, which the screen names.
- Problem: you want to learn reharmonization, and the tools found generate changes without practising them.
- Builds on: the chord symbol model in `src/guitar`, the sampler, and item 4.
- Size: L. Depends on: items 3 and 4.
- Worked if: you keep at least one substitution on three of your own charts and play the reharmonized changes as tries.

**6. Today's practice.**
- What: Home offers a short plan (a warm up, one piece at your difficulty, and your current chart), each a single press. History and Progress show chart tries beside pieces and scales.
- Problem: more areas make it harder to know what to do in a twenty-minute session.
- Builds on: `home/today.ts`, Warm up, History filters, Progress.
- Size: M. Depends on: item 4.
- Worked if: most sessions start from the plan.

### Later

**7. Play along with a backing.**
- What: a simple bass and piano accompaniment from a chart at your tempo, looped by section. Practice only and not marked at first, because speakers into the microphone would blur detection; marked tries over a backing come only with headphones and a measured test.
- Builds on: the engine clock and sampler. Size: L. Depends on: items 3 and 5.
- Worked if: you use it for whole choruses and ask for it to be marked.

**8. Hear the harmony.**
- What: short ear drills drawn from your own charts: hear a chord or a substitution, name its function.
- Builds on: the sampler and the chart model. Size: M. Depends on: item 5.
- Worked if: your naming accuracy rises across two weeks.

**9. Read your own sheet music.**
- What: import a MusicXML file you own and read it as tries, kept on the device like chart pages (R87).
- Builds on: `src/notation`, the session pipeline. Size: L. Depends on: item 6.
- Worked if: you practise a piece from your own book through the loop.

**10. Phones.**
- What: release the iOS and Android shells after the desktop is verified.
- Builds on: the existing mobile CI builds. Size: L. Depends on: item 2, an Apple Developer account, and a device run.

## Status on 2026-12-08

- **Shipped:** item 3 (Charts for every instrument: **Charts**, **Chord tones**, **Guitar shapes**, `/chords` redirecting), the Tuner, and the Metronome. Item 1's four changes are in: Listen plays your own recording (native), the try switches, beat one's own sound, and the piece paging (now two lines at a time, D-027).
- **Not built:** item 2 (needs your time at the Mac), items 4 to 10, and Search.
- **Changed by you:** the tabs are **Learn** and **Charts**; **Progress** is a bubble in the bar with **History** inside it; the count-in is two bars on every try; guitar players open a chart on **Guitar shapes**. See D-019 to D-037.
- **Superseded in the text below:** "a one-bar count-in" under What exists today; the Home name; "A standalone tuner and metronome screen" under What we will not build (you asked for both as icons, D-021).

## Status on 2026-12-09

- **Item 4, Play the changes: shipped (first version).** The **Play the changes** button on a chart offers **Roots**, **Chord tones**, and **Guide tones**, written for the player's instrument and in its range, one part of the chart at a time, run as a try through the scale pipeline (two-bar count-in, marks, results, History). A tempo control (40 to 176, remembered per chart) landed the same day (D-043). It is practice only (D-046).
  - Leaves out, compared with the text of item 4: drills in any meter but 4/4 (D-047); altered-scale or other pattern drills beyond the three above; a **Charts** kind in History (drills sit under **Scales**, D-049); a ranked or kept score (decision 3, D-046); any count of days played or score trend per tune, which the "worked if" line needs.
- **Item 5, Reharmonize: shipped (first version).** The **Reharmonize** button on a chart shows the four rules (D-044) over a range of bars, the original and new chords side by side, both heard as block chords on the piano sound, **Keep** and **Remove**, and a **Version** switch (**Original** or **Reharmonized**) that Play the changes and the other views follow. Kept substitutions are stored in the chart (schema version 2, D-053).
  - Leaves out, compared with the text of item 5: hearing at the chart's own tempo (a picker of nine tempos from 50 to 160, opening at 90, is used); a bar range picked as parts of the chart (From and To bars, Open decision 14); a secondary dominant into the tonic; the tritone for a dominant that does not resolve down a fifth; minor iv in a minor key; stacked substitutions (D-051); the reharmonized version on the **Page** view (D-052); and any use of the player's recording or microphone, which the roadmap never asked for.
  - Kept from the text: the "does not" line holds. Nothing rewrites a melody, checks a fit, voice-leads, recommends a tune, learns a style, or goes online, and every suggestion names its rule.
- **Decisions 3 and 4 above:** built as the recommendation for decision 3 (practice only) and the stated four rules for decision 4, both still without a direct owner answer except D-044. The measures of "worked if" for both items cannot be read from the app; see `REVIEW-2026-12-09.md`.
- **Not built:** item 2 (needs your time at the Mac), items 6 to 10, and Search.

## Status on 2026-12-11

- **The owner's hardware check of items 4 and 5 happened** (2026-12-10 and 2026-12-11, on the Mac). It found that chord playback in Reharmonize works: **Hear original** and **Hear new**, tempo kept in step between the two panels, and the **Tuner** while chords play (D-078). It also found bugs and gaps, all built the same day by four engineers (D-055 to D-076): **Stop** during **Play all** and a floating playback bar; the seventh of D flat 7 sus spelled C flat; no "Not set" on an empty first chord; add-a-page by drop and by **Choose a file**; "Not calibrated" right after calibrating; the real output device named and choosable (sound had gone to Bluetooth earbuds); a note held too short no longer drawn as correct; the results key matching what the score draws; and chord backing in **Play the changes**. The owner did not report on the marks themselves (arpeggios and guide tones from a real alto sax), so that part of the hardware check, and item 2, are still open.
- **Item 4 changed.** **Play the changes** now has chord backing, a bar range slider (at most eight bars) in place of the part buttons, the chords of the chosen bars by name, a sentence saying what the player will do, and it opens at the chart's tempo marking. The default for the backing (on with headphones, off with speakers) is an engineer's, open for confirmation (D-079).
- **Item 5 changed.** **Reharmonize** has the same range slider (no bar limit) and the chart's tempo, so two lines of the 2026-12-09 "leaves out" list are done: hearing at the chart's own tempo, and the bar range. The rest of that list stands.
- **Item 7 has a first piece.** The backing sound (the chart's chords as block piano chords, in time with the click) exists and runs behind a drill, unmarked on speakers by default. Looped backing for free playing is not built.
- **Setup and results were reworked** at the owner's request (D-065 to D-069): devices on the **Microphone** step, one timing pass, a one-check **Ready**, a tighter results screen with a plain key.
- **Structure change not built.** The owner asked for three sections, **Learn**, **Read** and **Play**, a global instrument picker and one adaptive top-bar tool (D-057 to D-059). `NAVIGATION.md` section 10 is the design note and the build steps, with the open questions. This replaces the **Sight reading** and **Charts** plans of 2026-12-08 once built.
- **Not built:** item 2 (the marks on a real sax), items 6 and 8 to 10, **Search**, and the structure change. Item 6 (**Today's practice**) now waits on the answer to which section "your current chart" opens.

## Backlog

Items the owner asked for that are not scheduled.

**B1. Instrument tips per exercise, with small animations.** (D-077, 2026-12-11)
- What: each exercise shows a few tips for the player's instrument, with a small animation where a picture says it better than words: a saxophone's embouchure and air for a long tone, a singer's breath for a scale, a guitarist's hand for a chord shape.
- Does not: teach lessons or courses, use video, judge posture or embouchure from the camera, or add tips for every instrument at once. It starts with the three instruments that have a top-bar tool (guitar, saxophone, voice).
- Builds on: the adaptive top-bar tool and its per-family content in `NAVIGATION.md` section 10.5; scale and drill exercises as they are.
- Size: M to L, about 800 to 1,500 raw (thousands of tokens), mostly content and animation work. Depends on migration step 4 of `NAVIGATION.md` section 10.6, and on the owner reading the tips.

## What we will not build

- **Accounts, sync, leaderboards, or teacher classrooms.** The product promise is that everything stays on your device, and none of this serves a single player practising.
- **A library of copyrighted tunes or a tune recommender.** We cannot license standards, and the corpus rule allows only public-domain music. You bring your own charts.
- **Composed or AI-generated melodies.** R25 holds; drills are generated patterns, labelled as drills.
- **Audio chord recognition from recordings or songs.** A sax plays one note at a time, and the detector is built for single lines.
- **Video lessons or courses.** Our strength is marked practice, not teaching content.
- **A standalone tuner and metronome screen.** Match a note and the try's click cover them inside the loop. (2026-12-08: reversed by the owner. The Tuner and Metronome are now icons in the top bar, D-021; there is still no screen for either.)

## Decisions for you

1. Rename Guitar chords to Charts and make it serve every instrument, with guitar shapes as one view. We recommend yes.
2. How many tries' recordings to keep on the device. We recommend the last 20, matching the diagnostics export, with a delete button.
3. Whether chart drills (item 4) can count with "Keep my score". We recommend practice only in the first version, like Warm up scales.
4. Whether the four reharmonization rules in item 5 are the right first set for the music you play.
5. Whether a marked try over a backing (item 7) is worth building at all, given it needs headphones.
6. When you can run the Mac check (item 2), since everything else depends on its numbers.
7. Whether to allow reharmonize.com in the session's network settings so we can read it before item 5 is designed.

## Item status, 2026-12-08

| Item | Status |
|---|---|
| 1. Finish the try loop | Shipped in pieces, 2026-12-04 to 2026-12-08; not yet confirmed on the Mac |
| 2. First real-hardware check | Not started; waits for the owner |
| 3. Charts for every instrument | Shipped 2026-12-08 |
| 4. Play the changes | Shipped, first version, 2026-12-09 (see Status on 2026-12-09) |
| 5. Reharmonize | Shipped, first version, 2026-12-09 (see Status on 2026-12-09) |
| 6 to 10 | Not started |
| Tuner | Shipped 2026-12-08, as an icon in the bar |
| Metronome | Shipped 2026-12-08, as a floating window |
| Search | Not started |

## Evidence quality

The inventory, the pillars' fit with the codebase, and every "builds on" line rest on the repository: the code, `docs/PLAN.md`, and `docs/native/STATUS.md`. Accuracy claims rest on synthetic gates only, so items 4 to 7 assume the detector holds on a real sax, which item 2 must confirm first. The case for the harmony pillar rests on unverified research: the claim that no product combines practising a reharmonized progression with marking comes from search snippets and App Store text, reharmonize.com was never loaded, and its link to reharmonize.app is unknown. Competitor prices and GitHub star counts were not used to make any choice here. The four reharmonization rules are our judgment of common jazz practice; Reharmonizator and reharm-lab, whose feature lists informed it, were not tried.

## Owner additions (2026-12-07)

Three items the owner added after the roadmap was written. They join the Next phase, ahead of item 6, because they are small and make the app usable as the one thing open on the stand.

- **Tuner (S):** the note you are playing, written for your instrument, with cents flat or sharp. It solves reaching for a second app before every session. It builds on the pitch tracking of Match a note and the tuning pitch setting. It worked if you tune in the app at the start of a session.
- **Metronome (S):** a free-running click with tempo, time signature, sound, **Accent beat one**, and tap tempo. It solves practising away from a try. It builds on the click engine and sounds of a try. It stops when a count-in starts.
- **Search (M):** one field, opened with Command-K, that reaches every screen, action, scale, chart, past try, and setting. It solves finding things as the tree deepens. It depends on the navigation tree in `NAVIGATION.md` section 9, which also says where the three sit.


Status, 2026-12-08: **Tuner** and **Metronome** shipped. They are icons in the top bar on every screen with chrome, not panels from a menu. The Metronome is a floating window; closing it stops the click (D-022). Beat one is a Bell and the other beats a Tick, a different sound and not a louder one (D-023). The "stops when a count-in starts" line is kept as written but has not been confirmed in the code. **Search** has not been built.

## Status on 2026-12-12

- **The structure change is built** (steps 0 to 3 of `NAVIGATION.md` section 10, D-089 to D-098): three tabs, **Learn**, **Charts** and **Play** (the owner kept the name **Charts**); an instrument chip on the left of the bar; the chart screen split into **Charts** (read, edit, print) and **Play** (**Play the changes**, **Reharmonize**, the **Version** switch); guitar listed without **Show more instruments**; the instrument dialog bug fixed.
- **Also built the same evening:** chord backing off on speakers with no override (D-096); a clearer **Held short** mark (D-097); results without the bar strip or shaded boxes, with a per-try key (D-093); out-of-date calibration wording everywhere; the real output device on the setup **Microphone** step; **Ready** names skipped checks; the **Metronome** as a strip on narrow screens.
- **Item 6 (Today's practice)** is no longer blocked by the section names: its "current chart" row opens **Play** or **Charts**, a question still open (`NAVIGATION.md` 10.8 question 5).
- **Item 7 (solo over changes)**: the owner put it in **Play** and the lead reads it as **Play the changes** (D-091, to be confirmed). Looped, unmarked backing stays a later item.
- **Not built:** the tool slot (guitar **Chord shapes**, voice tips, sax **Fingerings**), tab memory, **Search**, the breadcrumb, item 2 (marks on a real sax) and items 8 to 10. Two `e2e/loop/scale.spec.ts` specs fail on the baseline too (D-108).
- **Budget day:** the 2026-12-12 budget day started on the evening of 2026-12-11 at the owner's word (D-098); see `BUDGET.md` for the ledger.
