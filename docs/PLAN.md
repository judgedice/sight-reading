# Build plan

This plan merges the five spec sections in `docs/spec/` after two review rounds (drafts, then cross-examination and revision). Where this file and a section disagree, this file wins. Where two sections disagree and this file is silent, the owner named in "Who owns what" wins.

## Product in one paragraph

A web sight-reading trainer. The player picks an instrument, level, key, meter, tempo, and length (any can be random). The app shows an 8 to 12 bar excerpt from real public-domain repertoire, runs a scan timer and a count-in, then listens through the microphone while a metronome plays. Notes are judged live: an early or late note appears on the staff where it was played and the written note turns red; a wrong or out-of-tune note appears as a ghost note at the played pitch and the written note turns red. Each take gets a 0 to 100 score and a letter grade, earns XP toward a rank, and is followed by at most two tips chosen from the errors the player made.

## Who owns what

| Area | Owner | File |
| --- | --- | --- |
| Stack, module boundaries, types, audio pipeline, score following, measurement floors | Architect | `spec/01-architecture.md` |
| Instruments, levels, tolerances, grading, XP, rank, tips | Lead musician | `spec/02-pedagogy-and-grading.md` |
| Sources, licences, corpus pipeline, excerpt schema fields, attribution | Score researcher | `spec/03-score-corpus.md` |
| Screens, feedback visuals, tokens, copy, accessibility | Designer | `spec/04-design.md` |
| iOS Safari accommodations, platform seam, fork plan | iOS engineer | `spec/05-ios-fork.md` |

Every tolerance and weight lives in `config/grading-config.json`. The follower, the renderer, and the grader all read it through one resolver. A CI floor check fails the build if any tolerance is below the architect's measurement budget (`config/measurement-budget.json`).

## Rulings from the first review (R1 to R13)

1. "Key" means the written key the player reads. Concert key is secondary text.
2. The lead musician's grading model is the only one. The architect decides what is physically measurable.
3. v1 is built by agents alone. Nothing in v1 depends on human encoding, human review, or real recordings.
4. Corpus sources must have a verified licence and be fetchable from GitHub.
5. Rank and XP are per player. Level is per instrument.
6. Ranked scan time is the strict level default.
7. Voice is graded on relative pitch with a reference tone, octave-equivalent.
8. No key or meter changes inside an excerpt. Modal excerpts only when key is random. No lyrics. No CC BY-SA.
9. No stored audio. Listen-back, swing, Web MIDI, polyphony, accounts, and backends are post-v1.
10. Strict TypeScript, Vite, pnpm, React for screens only, Zustand, VexFlow 5 with an SVG overlay, Vitest, Playwright, static PWA.
11. Live red-note and ghost-note feedback is the default mode and may not be weakened. "After the take" is the only alternative mode in v1.
12. iOS in this build: the web app works on iOS Safari (labelled beta), the platform seam exists, the fork plan is documented. No native code.
13. "Practise without listening" stays, with no XP. Phone portrait is allowed with page turns.

## Rulings on what the team could not settle (R14 to R33)

14. A take ends one beat after the last note's written end.
15. Results show three components (pitch, intonation, rhythm) plus diagnostics (stops, restarts, drift). The five-bar layout is withdrawn.
16. Calibration never blocks a take. A take without a measured calibration is practice (unranked). iOS onboarding has no Skip control when output latency is unreported.
17. Takes with round-trip latency above 120 ms (Bluetooth) are unranked.
18. The musician's config takes the architect's three floor fixes: `intonationMinSteadyMs` is 150 ms (180 ms for voice and strings), notes-per-second caps are per window class, and piano's served range stops at C2.
19. The live sharp/flat window starts at 80 ms with 10 cents hysteresis (the musician's value). If the synthetic gate shows more than 1% false reds on in-tune notes, raise it to 150 ms in config.
20. An octave error on a non-voice instrument earns no pitch credit.
21. The synth covers every launch instrument's timbre, including saxophone and cello.
22. Selection follows the musician's rule: level at or below the player's, at most 20% from one level down, stretch excerpts at the stated rate.
23. Timing floors are the musician's (hard 40/60 ms, soft 55/85 ms), subject to the floor check.
24. Corpus gates: CI fails only on correctness and minimum viability (at least 300 excerpts, and a non-empty selection for every launch instrument at every served level). Larger coverage targets are reported, and block only a v1.0 tag.
25. If fewer than 30 valid level 1 excerpts exist, level 1 ships unserved and placement starts at level 2. No composed or memory-encoded melodies, ever.
26. CC BY excerpts show one quiet credit line during the take. CC0 and public-domain excerpts keep title and composer hidden until results.
27. Mutopia is an optional, non-blocking source. The pipeline passes if it yields nothing.
28. Public-domain cutoff for v1: composer died before 1931.
29. An agent review pass (strongest model, two prompt variants, blind controls) replaces human review for levels 1 to 3 and flagged excerpts. Until it runs, those excerpts are excluded.
30. `RankedReason` uses the musician's enum. Per-check detail goes in `AudioEnv.gateFailures`.
31. A count-in latency recheck that measures a shift keeps the take ranked, uses the fresh value, and prompts recalibration. Only a recheck that could not measure on speakers fails the gate.
32. The capture backlog void threshold is 120 ms of queued audio.
33. An interruption void after the first note counts against the skip limit.

## Rulings after wave 0 (R34 to R38)

34. Stops, restarts, and skips must be detected by the follower itself. The final alignment's relabel pass turns runs of wrong-pitch matches, as well as runs of extras, into displaced segments when they match the score at another position. The fixtures in `fixtures/follow/` are the contract.
35. Where the musician's acceptance case 4b and the architect's alignment disagree (a slipped note counted as missed or as a wrong pitch), tests assert only what both readings share, as the fixture does.
36. A note-state event replaces every earlier mark for that note. When a provisional sharp or flat reverts, the follower sends the note's new state and the overlay removes the ghost. No ghost-removal event type is added.
37. `notation/` keeps its local glyph id type, checked against `ui/glyph-ids.ts` in a test. No import from `notation/` to `ui/`.
38. The two pressed-state colour pairs that miss 4.5:1 contrast are fixed by darkening or lightening `--surface-2-pressed` in `design/tokens.json` until both pass in both themes. The contrast test then covers them.

## Rulings after wave 1 (R39 to R41)

39. Bundle budget: the notation module loads as its own lazy chunk. The unused Academico fonts are removed from it (Vite alias or a vendored Bravura-only entry). Limits: at most 150 KB gzip for the initial chunk and 500 KB gzip in total. This replaces the 450 KB figure in 01 section 12.
40. The pitch-step crossing bias measured in wave 1 (up to 1.6 ms for a 1 semitone step on the 1024 window, up to 3.6 ms for larger steps) is accepted. It is two orders below the timing tolerances. The segmenter treats it as part of the onset error budget and P18 reports it.
41. Firefox reports `outputLatencyReported` as false. The conservative value stands.

## Rulings after wave 2 (R42 to R48)

42. Displacement range: a restart may go back up to 4 bars and a skip may jump ahead up to 2 bars. The follower's reading stands.
43. An S grade requires no wrong-pitch and no missed note in the take. A take that scores in the S band with either is graded A. The flag lives in `config/grading-config.json`.
44. The frozen types take the additions wave 2 asked for: `FollowConfig.analysisRate` and `writtenKey`, `DspConfig.attackExcludeMs` and `clickLeakDb`, a frames-agree flag on `DetectedNote`, the key signature on `GradeInput`, spelling data and `peakNotesPerBeat` on `ManifestEntry`, and `finalAlign` taking the live outcome. Local workarounds are then removed.
45. Room reverb: the segmenter gets vibrato-aware dip rejection. Target: onset F1 of at least 0.93 on every launch timbre under the planned room conditions, with no regression on clean capture. If the target is missed, the numbers are reported and reverberant rooms are listed as a known limit.
46. Rhythm cells are read per metronome beat, as 02 defines the beat. Fixture cell ids that differ in 2/2 and 3/8 are regenerated.
47. Note-on latency of 79 ms at the 95th percentile on the long analysis window is accepted against the 75 ms budget.
48. The agent review in ruling 29 runs in wave 3 on levels 1 to 3 only. Other flagged excerpts stay excluded in v1. Mutopia (C3b) is dropped from v1.

## Rulings after wave 3 (R49 to R55)

49. The corpus rule that rejects every excerpt above level 6 whose level rests on a single feature is report-only. It removed 687 of 762 candidates at levels 7 to 10 and left those levels unserved. The relaxed key-agreement reading (reject only when the best-fit key is not closely related to the signature) stands.
50. A ghost note keeps the written note's letter only when the played pitch is within 1 semitone. Beyond that it is spelled from the key signature, so it sits at the played pitch's own staff position.
51. The "clean read" tip appears only when the take has no red note.
52. The S-grade cap in ruling 43 also counts octave errors on non-voice instruments.
53. Size limits count JavaScript and CSS (150 KB initial, 500 KB total, gzip). The music font ships as a separate woff2 asset of at most 260 KB and is reported by the size check.
54. Ruling 45's room target was missed for voice, cello, violin, and flute in strong rooms. Reverberant rooms are a known limit, and voice is labelled beta outside quiet, dry rooms.
55. The DSP worker posts the count-in recheck and the voice drift reference, so speaker takes can be ranked in port mode and the voice drift pattern can fire. The session summary in 02 section 6.1 is built.

## Redesign (R56 to R60)

The owner asked for a designer and a UX expert to review the built app. Their specs are in `docs/redesign/` (05 UX spec, 06 design spec, 08 plan, mockups). For screens, copy, and behaviour of the interface, those documents now override `spec/04-design.md`.

56. "Level" is "Difficulty" everywhere the player sees it. Internal identifiers may stay.
57. Baritone and mezzo-soprano ship as launch voices. Status: both are in `config/instruments.json` as `launch`, in singing order; the shipped corpus serves both at every difficulty, and its re-emitted manifest (corpus c1-27c3bee0bf, 957 excerpts, 13 newly denylisted for H-serve) carries `stats.fit` for both; `pnpm corpus:check` passes.
58. The metronome gets three sounds (Classic, Woodblock, Beep), default Classic, each with a preview in settings. The build does not wait for the owner's audition; the owner can change the default later.
59. Listening to the excerpt before a take makes that take practice, recorded with the reason `listened-first`. The session sets this; `src/grade` is not changed. Listening after results is free.
60. The redesign build may not touch `src/dsp`, `src/follow`, or `src/grade`.

## Round 2 (R61 to R67)

Specs are in `docs/redesign/round2/`. They override earlier documents for what they cover.

61. At difficulties 1 to 3, only green and red marks show live, and only when the app is sure (amended by ruling 71: the heard note of a wrong-pitch note always shows). Ghost notes and extras wait for results. This amends ruling 11 for those difficulties. Setting: `display.ghostsLive`, default from difficulty 4. Status: proposed, owner to confirm.
62. Each instrument plays its own sampled sound (`02-sounds.md`). The picker, the Practice range card, the starting pitch, Listen, Match a note and "Hear what we heard" all play through the same sampler. Voices use the synthesised formant sets (`voice-*`) until the owner hears them beside the choir set and rules otherwise. The choir set is never used for the starting pitch or Match a note. No licensed solo voice recordings were found. Status: the owner's choice is not yet recorded.
63. "Try" and "tries" replace "take" and "takes" in everything the player reads. "Time signature" replaces "Time".
64. The diagnostics export may include the try's microphone audio when the player turns the setting on. It is off by default, local, and never sent automatically. This is the only exception to ruling 9. The setting is visible in normal builds, not hidden behind a build variable. The results button saves a file; there is no email sending.
65. The count-in stays 2 bars at difficulties 1 to 3, with a visual that makes the last bar and the entry clear. Superseded by ruling 70: one bar everywhere.
66. Size limits: 150 KB initial and 560 KB total of JavaScript and CSS (gzip). Sound files load per instrument on demand and are outside this limit, at most 150 KB per instrument.
67. Match a note is a warm-up, not a difficulty, and it sits outside the 1 to 10 scale. Difficulty stays 1 to 10 (amended by R91: 1 to 11, with two scales difficulties at the bottom) and means how hard the music is. Match a note has no score, XP, rank, streak or History entry. It is the route `#/match`, a permanent entry on Practice, and a step in onboarding after calibration.

## Scales (R68)

The owner asked for scales to practise at difficulty 1. Ruling 67 was already taken by Match a note, so this is ruling 68.

68. Scales are generated drill material, not sight-reading excerpts. They are written in code from `config/scales.json` (schema `schemas/scales.schema.json`), labelled as scales everywhere the player sees them, never mixed into the excerpt pool and never shown with a composer or a source. Ruling 25 still holds for excerpts: no composed or memory-encoded melodies. A scale try runs through the same pipeline as an excerpt (starting pitch, count-in, live marks, grading with the same tolerances at difficulty 1, results, Listen, History, diagnostics) and gets a score and a grade, but it is practice (amended by R90 and R91: a scale kept on Home at its own difficulty, 1 or 2, is ranked): no XP, rank, streak or level-window entry, never ranked, and it never changes the difficulty. Its attempt record carries `kind: 'scale'` and the scale itself (`scale`); both are optional, an attempt without them is an excerpt, and no store or export migration is needed. Scales are offered per instrument by listing a set in the config; the first set is the baritone's, inside A2 to D4.

## Note colours (R69)

The owner chose option A of `docs/redesign/note-colours/04-proposal.md` (coloured noteheads), overriding its recommendation of option B. The other parts of that proposal (chip band, fade by difficulty, scale-degree mode, "Show note help") are not built.

69. **Note colours, grey heard notes, green dots on the marked score.**
    - *Setting.* Settings › Display › "Note colours" (`display.noteColours`, optional boolean, default off; an older record reads as off; it travels in exports). Off, every score looks exactly as before. On, every written notehead on every score (read-through, try, results, History, scales, Match a note) is filled in the colour of its written letter name: C red, D orange, E yellow, F green, G blue, A purple, B pink. Colour is by note name, never by scale degree; a sharp or flat keeps its letter's colour; a transposing instrument colours the note as written. Only the head is coloured: stems, beams, flags, dots, articulations, accidentals and ledger lines stay ink, and a half or whole note's outline takes the colour. The row shows a colour key (seven small heads with their letters, one image named in words for screen readers). There is no automatic fade by difficulty.
    - *Ranked rules unchanged.* Turning note colours on does not make a try practice, and nothing about grading, XP, rank or the level window changes. Screen-reader text is unchanged: colour is never the only cue (the letters are on the staff by position, the key names them).
    - *Tokens.* `head-c` to `head-b` and `head-greyed` in `design/tokens.json`, each at least 3:1 on the paper in light and dark and 4.5:1 under high contrast; covered by `src/ui/tokens.contrast.test.ts`.
    - *Wrong notes are grey.* The heard note (`ghost`, the played-note marks and the "+" extras) is a neutral grey in every theme, whether or not note colours are on; it was violet. With note colours on, a written note marked as a slip (`n-error`, `n-error-hollow`) loses its letter colour and is drawn in `head-greyed`, head and stem, instead of the error red; its lane glyph (✕, early, late, sharp, flat, missed ring) stays red, so the slip is marked by shape and colour as before and a red C head never reads as a mistake. The heard ghost stays distinct from the greyed written note by shape and value: it is a translucent head with an outline, offset to the right with its accidental and arrow, never solid. With note colours off, a slip's written note stays red as before. The sounding note and the starting pitch's first note stay brass over a note colour.
    - *Marked score (amends 06-design-spec D7).* On results and in History, "My marks" draws the green dot under every right note, as the try does. D7 had kept right notes unmarked in review, so a perfect try's marked score looked exactly like the clean score. Heads of right notes stay ink (or their note colour); only slips colour a head.
    - *Short pieces.* A piece of up to four bars goes on one system when that keeps at least 80% of the screen's staff space and leaves every note about 2.2 staff spaces (`balanceSystems`, `ONE_SYSTEM_MAX_BARS`); otherwise a lone last bar joins the system before it when that costs no staff space. When a system is tighter than the 14-staff-space bar minimum, bars share the width by what they hold, so a lone whole note takes half a busy bar's share. A 3-bar scale is one system on desktop and phone.

## Scale try experience (R70 to R73)

The owner (baritone, Chrome on a Mac, built-in speakers and mic) tried the five-note scale in C at 66 bpm and asked for these changes. Details, measurements and what was not verified are in `docs/BUILD-NOTES.md`, "Scale try experience".

70. **One bar of count-in everywhere** (supersedes ruling 65). `countInBars` is 1 at every difficulty in `config/levels.json` and `countIn.slowBars` is 1, so slow tempos count one bar too; scales included. During the count-in the track is a plain 1 2 3 4 ("Count-in: listen to the beat", the tempo); a pickup's count-in says "Come in after n". Nothing says "Sing" or "Play" and nothing marks the first note before the music: the entry word appears on the music's first beat only (the go beat, on the heard clock), and the first-note ring, its "Sing" label and the downbeat pulse are gone (the starting pitch still marks the first note while it plays it). During a try the beat line is the only thing that moves with the beat: the strip's beat dots are removed. The beat line goes from each head to the next across barlines (it no longer stops before a barline and jumps), and Settings › Practice has "Beat line timing" (`display.beatLineOffsetMs`, −150 to +150 ms in 10 ms steps, default 0), which moves the line and every other visual on the heard clock (count-in track, sounding note, sound captions) earlier or later; audio and judging are unchanged. "Beat line" is also a switch on the read-through. The per-try count-in recheck now accepts three clicks (`recheck.minClicks` 3), so a one-bar 3/4 count-in still rechecks; 2/4 and compound two-click count-ins cannot recheck, as before above difficulty 3.
71. **The heard note is always drawn** (amends ruling 61). Whenever a note is judged at the wrong pitch, live and in review, at every difficulty, the note sung is drawn on the staff in grey (ruling 69) beside the written note, whatever `display.ghostsLive` says; that setting now covers only extras and timing ghosts. A wrong note whose pitch is in the key is drawn on its own letter (E3 sung as F3 in C major shows F3, a step above), not on the written letter with an accidental (ruling 50 still spells chromatic slips on the written letter). A right letter sung out of tune beyond tolerance is drawn a quarter of a staff space above (sharp) or below (flat) the written note, offset right, with an up or down arrow; the arrow is kept under the density brake. The red ✕ and the sharp or flat triangle stay in the lane under the written note, with the heard note beside it; a missed note keeps its ring.
72. **A right note glows.** The moment a note is judged right (live) and on "My marks" in review, a halo in `--glow` (cyan `#00E5FF`, used by no note colour) is drawn behind its head with a thin edge in `--glow-edge` (`#00707C` on light paper, `#B8F7FF` on dark) that carries its contrast; the dot under the head stays as the shape cue, in `--correct` (now the edge's teal, `#00707C` / `#4FE3F2`). Under reduced motion the halo is static; otherwise it pops in over 260 ms.
73. **Bold note colours.** The seven head colours are saturated primaries and secondaries, the same in every theme: C `#FF0000`, D `#FF8000`, E `#FFD500`, F `#00AA00`, G `#0066FF`, A `#8800CC`, B `#FF1493`. Every coloured head has a thin ink outline (`--head-outline`, painted under the fill), which carries the contrast on the paper (yellow cannot by fill alone); the contrast test checks the outline (3:1, 4.5:1 high contrast) and that the seven fills are at least 35 apart in CIELAB from each other and 25 from the glow, the error red, brass and the greys.

## Round 3: setup wizard and navigation (R74 to R80)

Specs: `docs/redesign/round3/01-ux-review.md` (§9) and `02-build-plan.md`. The owner did not object to the designer's three recommendations (01 §10), so R76, R77 and R78 record them. Build notes: `docs/BUILD-NOTES.md`, "Round 3 wizard and navigation".

74. **Setup wizard.** Welcome (an intro, not counted) followed by three steps: Instrument, Sound check (stages Microphone, Hear you, Timing, on one screen) and Ready, under a named stepper ("Setup, step 2 of 3: Sound check", the current step `aria-current="step"`, done steps are buttons back) and a footer fixed to the bottom (Back left; Skip and the primary right, the primary always rightmost). Nothing is preselected on the instrument step. "Hear you" replaces "Sing one note": any note, a level meter, and a note name shown once the voice is steady and then held still; no target, needle or cents; Next after about a second of steady voice; "Skip this check". Every panel that shows only after a failure starts with "Shown because…". The position (step, stage, instrument, what was decided) is saved in `AppSettings.onboardingProgress` (untyped; round 2's numbered steps 1 to 6 are read too) and cleared when setup finishes; a step past the microphone resumes at the Microphone stage, because the browser is asked again. This supersedes 05-ux §4.1 and §8.1 to §8.5 and the onboarding part of ruling 67 (Match a note leaves onboarding and stays on Home). Ruling 13 stands ("Not now" opens Ready with the microphone off) and ruling 16 holds inside the Timing stage (no skip where calibration is mandatory).
75. **Start at difficulty 1.** No difficulty question in setup: every new player's difficulty is 1 for the chosen instrument and `practice.level` is 1. Placement leaves setup and is "Find my difficulty" under the Practice stepper on Home (shown only while Ranked is available, since placement pieces are ranked) and in Settings › Practice. Ruling 25's note that difficulty 1 ships unserved below 30 pieces is overtaken by the shipped corpus: difficulty 1 is served.
76. **Ranked is at your difficulty; Practice chooses.** A ranked try is always served at the player's own difficulty for the instrument (placement steps through its own levels); the composition root enforces it for every ranked request. Home shows Ranked's difficulty as a read-only row ("Difficulty 1 of 10 · Your difficulty"; of 11 since R91, with the difficulty's name under it); Practice keeps the stepper, with a brass mark at the player's difficulty and "One above your difficulty (1)." or "Below your difficulty (3).". "Follow my progress" (05-ux §5.3) is withdrawn: a stored `'random'` reads as the player's difficulty. `config/progression.json` is unchanged; every ranked try is now eligible for the level window, and `belowGap` no longer has a ranked case (it stays for stored records).
77. **When the pieces run out, offer the next difficulty early.** When no unseen piece a ranked try could serve remains at the player's difficulty for the instrument (`countUnseenRanked` is 0), Home's Ranked setup and results offer the next difficulty ("You've read every piece at difficulty 1. Move up to difficulty 2, or practise pieces you've seen.") whatever the level window says; accepting it is the same move as accepting an offer. It is an offer, never an automatic move, and ranked tries on seen pieces still do not count.
78. **Names.** The tab and the screen are "Home". "Practice" and "Ranked" are only modes. Back links that lead there say "Home" (the loop, results, Match a note, `#/calibrate` from Home); `#/calibrate` has a Back link and returns to where it was opened from (Home, or Settings › Sound). "Match a note" and "Sing a scale" sit under one "Warm up" label, named the same on both sizes.
79. **Mode honesty.** One predicate decides whether a try can be ranked: `rankedAvailability` (microphone, a measured calibration for the route the try will use, and the delay ceiling of gate (g)). A route opened for another output mode does not count. Home shows Practice until the check answers; the session applies the same predicate when it prepares a ranked request and again once audio opens on the real route, so the cover, the read-through and the try say Practice from that moment, with the reason ("Practice · timing not measured", "seen before", "after a skip", "you listened first"), and the polite live region says "Now a practice try: {reason}.". The record keeps that reason in place of `practice-mode`. The mode pill (solid brass ring for Ranked, dashed neutral for Practice) is the one look for the mode on Home beside Start ("Start practice" or "Start ranked try"), the cover and read-through, the try strip, results, History and the attempt view. `?testClock=1` no longer shows Ranked without a calibration.
80. **Audio warnings.** The measured number comes first; a cause is named only on positive evidence (the player chose Bluetooth, or the device says so); there is no warning when the delay is within the limit, whatever the route; the tone is info when the cause is unknown and caution only when it is known (Bluetooth replaces the neutral line when both apply); warnings say "practice", never "won't earn XP". They sit inside the timing result, not above the card; on Home the timing status reads "Timing: long delay · Why?" with the number in its popover, and there is no Home banner.

## Pitch needle (R81)

Round 3 spec `docs/redesign/round3/03-pitch-steadiness.md`. Numbered after R74 to R80, which the round 3 wizard, navigation and calibration work uses.

81. **Match a note judges the centre of the held note; the needle's steadiness is a display setting.** The in-tune state on Match a note is decided on a median of the held note (over 400, 300 or 200 ms by preset), entered within band − 5 c for 100 ms and left beyond band + 5 c for 150 ms, or at once when the short centre is beyond twice the band for 60 ms. A **hit** is 800 ms in tune without a break (gaps up to 120 ms bridged) **and** the median of those 800 ms within the band. This replaces 01-ux §3.1's "in the band 800 ms in a row" (every 40 ms mean within the band). The band is the grading good band: difficulty 1 in onboarding, the player's difficulty on Practice › Match a note (the chosen difficulty, else their level). Settings › Display › **Pitch needle: Steady / Balanced / Quick** (`display.pitchSteadiness`, absent = Steady for voices, Balanced for instruments; also offered as "Needle moving too much? Make it steadier" under the meter) changes only how the needle moves and how long the in-tune median is; the band and the hit test are the same in every preset. Display only: the setting and the needle's filter are never an input to a try (segmenter, follower, live marks, grading and their thresholds are unchanged; `pitch-steadiness-guard.test.ts`). Match a note still stores nothing but this setting, and only when the player chooses it. Status: proposed, owner to confirm.

## Size limit (R82)

82. **The total size limit is 5 MB.** JavaScript and CSS together may be up to 5 MB gzip (was 560 KB in ruling 66). The initial chunk stays at 150 KB. Owner decision.

## Native app (R83 to R86)

A native build is developed on its own branch. Design: `docs/native/AUDIO-DESIGN.md`. Status and handoff: `docs/native/STATUS.md`. This amends ruling 12 ("No native code") and replaces the Capacitor target named under "Later".

83. **The native app is a Tauri 2 shell around the same interface.** One shared codebase: `src-tauri/` holds the shell and the Rust audio crates, `src/platform/native/` implements the platform seam beside `src/platform/web/`. Screens, grading, follow, DSP and notation are not forked, and the web build and all its checks stay required. Targets: macOS, Windows, Linux, iOS, Android. The service worker is off inside the shell.
84. **Pitch analysis stays in the TypeScript worker.** Rust sends raw mono frames on the engine clock; decimation and filtering run in the unchanged `CaptureCore`, so a capture block is bit-identical to the web one for the same frames and `pnpm gates` keeps its results. Rust owns capture, a sample-accurate buffer voice for all playback, one engine clock (output frame counter, input mapped onto it), and reported and measured latency. What to play is still decided by the existing metronome, click, Listen voice and sampler code.
85. **`PlatformKind` gains `'desktop'` and `'android'`.** Additive: stored records with `'web'` or `'ios'` stay valid. The native shell reports `'desktop'`, `'ios'` or `'android'`.
86. **Ranked rules are unchanged on native; the loopback floor is lower.** A ranked try still needs a stored, measured calibration for its route (rulings 16 and 17 as written). Reported latency never ranks. On native the route key is built from device ids, rate and buffer sizes, so one measurement lasts; a stored record is marked stale when the reported latency moves by more than 2 ms. The native composition passes `calibration.loopback.minRtlMs` as 3 ms (15 ms on web), because native routes can measure below 15 ms. Status: the 3 ms floor is the build's choice, owner to confirm after the first measurements on real hardware.

## Guitar chords (R87, R88)

The owner asked to upload lead sheets and see optimized guitar fingerings for the chords, as its own section of the app.

87. **Guitar chords is a separate section, fed by the player's own pages.** A new entry in the navigation opens it. The player uploads a PDF or a photo of a lead sheet; the app reads the chord symbols on the device as well as it can and shows them as an editable list over the page ("read, then I correct": the owner's choice; no online reader, nothing is uploaded). For the chord list it shows fretboard diagrams with fingerings chosen for the whole progression: compact 3 and 4 note jazz comping shapes on the middle strings, picked so the hand moves as little as possible from chord to chord (the owner's choice), with other shapes offered per chord. Uploaded pages are the player's own material: they stay on the device, are never part of the corpus (rulings 4 and 25 are about served excerpts and are unchanged), and no uploaded page or anything transcribed from one is committed to the repository; tests use generated pages. The section has no microphone, score, XP or rank. Code: `src/guitar/` (symbols, voicings, optimizer, pure) and `src/chordsheet/` (page reading). Built on the native branch as shared code, so it runs in the web build and in the shell.

88. **Chord shapes can be heard and, where a clip is known, watched.** Every chord diagram has a play button that strums the shape through the app's guitar samples and lights the dots in strum order, and the chart has "Play all". The owner asked for real video of the shape being played. Videos belong to their makers, so the app never downloads or stores them: a "Video" button, shown when a clip is listed for the shape's movable pattern (`config/chord-videos.json`), opens the video site's own embedded player in place, only after the player presses it and has seen a one-time notice that the clip plays from YouTube, needs the internet, and that YouTube sees the device played it; the page and chords are not sent. Offline, or when the player cannot load (the native window may be refused), the strum plays and "Open on YouTube" is offered. The listed clips were found by title only and none has been watched, so each is labelled by how sure the match is ("Related lesson (not checked)" for all of them today) and the player can mark the right moment, set the start, reject a clip or paste their own link; those choices stay on the device and travel in backups. YouTube's player refuses a page that sends no web address of its own ("Error 153"), which is the case for the native window, so in the shell the clip is framed through a one-page loopback player served by the app on `127.0.0.1` (started only after the notice, video id and times validated, nothing else served); the Tauri CSP allows frames from `http://127.0.0.1:*` only. On the web the site's player is framed directly. This is the one place the app contacts an outside service, and only on that button.

## Home made simple (R89, R90, R91)

The owner (a beginner singer) found Home overwhelming: "instead of 'Tenor voice, change instrument', … 'Instrument: Tenor voice, Change'", "difficulty 1 is just scales", "instead of practice and ranked modes, … a little tick that says 'keep my score'", and the timing status "a smaller green check mark … if the settings change, an exclamation point". Specs: `docs/screenshots/home-simple/` and the build notes.

89. **Difficulty 1 is scales; the instrument is one line.** The instrument card's header is one line, "Instrument  Tenor voice  Change" (the control is named "Change instrument"). At difficulty 1, for an instrument with a scale set, Home shows one plain statement ("Scales: the simplest place to start") under the difficulty row and Start; Key, Time signature, Tempo and Length are not shown, and Start runs a scale at its own settings (the scale's default tempo, 4/4): the first scale of the instrument's set, then the next one after a passing try (a C or better, `grading.passGrade`) at the last, wrapping as "Next scale" does. Every launch instrument and voice has a set in `config/scales.json` (five-note and one-octave major scales in C, G or F, which difficulty 1's one-accidental limit allows; the first five-note scale inside the instrument's tier A, the rest inside tier B, the baritone's span; no new curriculum). Beta instruments have none and keep difficulty 1 pieces (R91: and read pieces at difficulty 2 as well). The default tempo of the difficulty 1 scales is 68, the middle of difficulty 1's 60 to 76, because a kept try counts towards the level window only at or above it (it was 66; the baritone's two 60 bpm scales are unchanged). Above difficulty 1 Home works as before (amended by R91: from difficulty 3; difficulty 2 is harder scales and hides the same controls), with Key, Time signature, Tempo and Length behind one "More options" button that shows the current choices. "Sing a scale" (voices) or "Play a scale" (instruments) stays under "Warm up" at every difficulty and picks a specific scale (R91: the harder scales are listed there too, after the simple ones); those tries stay practice (R68).

90. **"Keep my score" replaces Practice and Ranked on Home; one timing icon.** One checkbox, "Keep my score" ("Counts towards your progress"), at every difficulty: ticked is what the code calls ranked, unticked is practice. When a kept score is not possible, the same `rankedAvailability` reasons as before (R79) make it unavailable and the line under it says why in plain words ("Measure timing first.", "Turn on the microphone first.", "The delay on this setup is too long to keep your score."); nothing in the session changes, and the session still downgrades with its reason. The player reads "Score kept" where it read "Ranked", everywhere the mode appears, and "Practice" stays; the start button is "Start" at every difficulty. The mode pill keeps its two looks (R79). This amends R68: a scale try started from Home at difficulty 1 with "Keep my score" ticked and allowed is ranked like any try (XP, streak and a level-window entry, so reading scales well can earn the offer to move up to difficulty 2, and by R91 from 2 to 3; a scale is still never "seen" and never burned); a scale try from Warm up, or one that was downgraded, stays practice with no profile change. Grading, tolerances and the progression rules are unchanged (`src/grade` is not touched): the session now folds a scale try into the profile only when it is still ranked. The timing status is one small icon beside the box: a green check named "Timing calibrated" when a measured, current calibration exists for this sound setup (route and output mode), and nothing else; otherwise an exclamation with the words "Calibrate timing", a button that opens calibration (not measured, stale, or the sound setup changed), and the box is unavailable. A measured delay over the limit keeps R80's wording ("Timing: long delay", the number first behind "Why?"). The two states differ by shape (a tick, a triangle with words), never by colour alone; `ok` is a new colour token in `design/tokens.json`.

91. **The ladder: 1 simple scales, 2 harder scales, 3 and up sight reading; "Skip scales".** The owner: "yes, 'Start my first piece' starts a scale. Make the difficulty levels clearly labeled: Difficulty 1 is simple scales, Difficulty 2 is more complicated scales (like jazz scales), Difficulty 3 is sight reading. Add a 'Skip scales' option that goes straight to the next difficulty."
    - *The ladder.* Difficulty 1 is what R89 built. Difficulty 2 is a second scale set for every launch instrument and voice (`config/scales.json`, sets with `"level": 2`): a full-octave major scale in two more keys, the major and the minor pentatonic, natural minor, mixolydian, dorian and the blues scale, each one octave up and back in quarter notes like difficulty 1, at 72 (the middle of difficulty 2's 60 to 84, so a kept try counts). No eighth notes: what is harder is the notes, not the speed. Every note is inside the instrument's tier C and its full range. The pentatonics are patterns over the major and minor scale; the blue note, dorian's raised sixth and mixolydian's lowered seventh are written as accidentals against the tonic's own major or minor key signature (pattern `alters`, stored with the try so History writes the same notes). Key, Time signature, Tempo and Length are hidden at 2 as at 1. Every sight-reading difficulty moves up by one, so the ladder has 11 difficulties and old 2 is 3, old 10 is 11.
    - *What was difficulty 1's pieces.* They are part of 3: difficulty 3 has the rules old 2 had, and old 2 already drew about one piece in five from "the level below", which is those pieces. An instrument without scales (the beta ones) still reads them at 1, and at 2 reads what 3 reads.
    - *Nothing about the music or the grading moved.* `config/levels.json`, the grading tables, the corpus and its tagger, the fixtures and the accuracy gates keep their numbering (levels 1 to 10). `progression.ladder.rulesOf` (1, 2, 2, 3 to 10) says which level's rules each difficulty uses, and `rules/ladderConfigs` writes the configs in the player's numbering for the app. Difficulties 2 and 3 both use level 2's rules; from 4, difficulty n uses level n - 1's. Tests hold that every difficulty resolves the tolerances, weights, tempo range, written range, clefs and tips its level did, that a piece request at n + 1 draws the same piece, key and tempo level n drew for the same seed, and that a try earns the XP it earned (the XP base stays the level's: `LevelDef.rulesLevel`, the one line changed in `src/grade`). A rank needs the difficulty a player at its old level now stands on (rank 2: difficulty 3). "Find my difficulty" starts at 3.
    - *Stored data.* An old difficulty reads as: 1 stays 1, n from 2 becomes n + 1. Profile (difficulty, bests, a waiting offer, Undo, a placement in progress), attempts (served and asked-for difficulty) and settings carry `ladder: 2` once moved, so each moves once. The profile and settings are rewritten at start-up; attempts cannot be rewritten (the store only adds), so they are moved as they are read. Backups are version 2; a version 1 or 0 backup is moved on import (`store/ladder-migration.ts`). Scores, XP, rank, streak, window entries and seen pieces are untouched.
    - *Names.* Wherever a difficulty is chosen or shown it has its number and a plain name: "1 Simple scales", "2 Harder scales", "3 Sight reading", and "4 Sight reading" to "11 Sight reading" with the description that difficulty already had. Home's row and phone chip, the setup sheet, Ready, the results and History lines ("Difficulty 3 · Sight reading") and the Progress card. A scale try still reads "Scale" in History and results (R68). An instrument without scales reads "Sight reading" at 1 and 2. Settings › Display reads "From difficulty 5" (the same rule as "From difficulty 4" before).
    - *"Skip scales".* A quiet button under the scales statement on Home, at 1 and at 2, for an instrument with scales. One press moves to the next difficulty (1 to 2, 2 to 3) at once: no dialog, no penalty, nothing taken away, the level window starts fresh as on any move. It raises the player's own difficulty when that is not already higher, and Home's difficulty with it. Moving back down is the difficulty control: untick "Keep my score" and step down (R76 keeps a kept score at the player's own difficulty; nothing new was added for going down).
    - *Setup.* Ready's button reads "Start my first scale" and opens a difficulty 1 scale on its read-through; Ready says "1 Simple scales". For an instrument without scales it still reads "Start my first piece". More generally the next try at a scales difficulty is that difficulty's scale, wherever it is asked from (after a piece, after placement lands on 1 or 2); "Next scale" after a kept scale follows the player once they have moved up.
    - *Moving up.* The existing rules, unchanged (02 §5.6; R68 as amended by R90): the last five kept tries at the player's difficulty; an offer when four of them are 85 or more, their mean is 85 or more and two were at or above the middle tempo; a move without asking after eight in a row at 90 or more; the offer can be declined. Kept scale tries at 1 fill the window of 1 and kept harder scales fill the window of 2, at their shipped tempos (68 and 72, the middles). So 1 to 2 and 2 to 3 are earned like every later step, or skipped with "Skip scales".

## Fixes from the first Mac test (R92 to R95)

92. **A stale calibration is a question, not a verdict.** Amends W7, R31 and R86. (a) The native stale guard compares the route's reported latency only with the latency record written for the stored calibration (`at` equals its `measuredAt`); a record left by an earlier calibration says nothing. A mark the guard made is lifted when the report is back within 2 ms. (b) On speakers, a calibration marked stale that the take's own count-in recheck measures within `recheck.staleAboveMs` of the stored value is valid: the try is judged with it and the mark is removed. Headphones have no recheck, so a stale calibration there stays stale. (c) The old route's calibration is marked stale on a route change only when the backend cannot say what changed. Declaring another output mode is the player's choice (`chosen`), and a native device change leaves a key made of OS device ids (`identified`): both keep the calibration of the route that was left, for when it returns. (d) A measured calibration marked stale reads "Calibration out of date", never "Not calibrated".

93. **Chord backing in Play the changes.** The drill's chords sound as block chords on the piano (the voicing of Reharmonize's Hear) from the first beat of the music, scheduled from the take's `t0` on the click's clock, at a peak of 0.2 a note. This is the one exception to R7's "nothing but the metronome and the voice reference during a take". The backing is not registered as own playback: that rule drops a note starting inside a tone at its pitch class, and the drill's notes are the chord's own tones. So on speakers the microphone hears the chords unfiltered; the switch is on with headphones and off on speakers until the player sets it, and the panel says why. The backing that sounded is stored in `ChangesRef.backing`.

94. **The output device can be chosen (native).** "Output" (speakers, wired, Bluetooth) stays what it was, the kind of output, and never chose a device: the engine followed the system's default. Settings now has "Play sound through": the system default, named, or a listed device, kept in kv as `audioOutput`. A chosen device that is gone falls back to the default and the choice is kept. Changing it closes open audio; the next start opens the chosen device. The output's id is part of the route key, so each output has its own calibration. Settings names the device in use and warns when it is a Bluetooth one while Output says otherwise.

95. **Calibration is one measuring burst (owner, 2026-12-15: "cut calibration down to the single measuring burst").** Replaces the multi-stage run of R70 and R86 on the web and native: the pre-check (8 clicks), "Your click sound", the test tone, the double check (one-bar count-in) and the final check (8 clicks) no longer sound or show anywhere. A speaker calibration plays one burst of 13 clicks at uneven 0.2 to 0.35 s gaps, about 3.3 s (2.4 to 4.2): 10 Tick clicks that are timed, then, with no break, 3 clicks in the selected metronome sound, which give that sound's click template (takes subtract it, and Wood's count-in recheck needs it). The screen shows one line ("Measuring. Stay quiet until it ends."), one bar and the result, in setup, on Learn and in Settings; no step list and no "n of total". What the removed stages guarded: (a) the pre-check chose short gaps only for short delays; the one search now covers 15 to 400 ms (Bluetooth included) at once, because the consensus match tells the true delay from a one-click shift when the gaps are uneven. (b) Stability is judged from the burst's own clicks with the unchanged acceptance (7 of 10 found, spread at most 3 ms, 15 to 400 ms); a burst that fails plays once more by itself with the bar restarting, then the existing failure path shows (volume hint, play along). (c) The per-try count-in recheck (R31, R86, R92) is unchanged and is the safety net; the calibration's own one-bar recheck and the engine's cross-check are gone. (d) The test tone caught a mis-resampled chain; the silent clock-rate check and the per-try sample-rate gate still do, and new records store `sanityToneCents: null`. (e) The echo-cancellation warning came from the tone's level; it now comes from the burst (failed on the built-in speaker, first clicks heard, later ones gone or more than 20 dB quieter), which cannot tell echo cancellation from any other cause of that pattern. Records written earlier still load (extra check fields, `native-short` and `crossCheckMs` in the native latency record). The engine's `measureLoopback` stays as a test instrument for the native harness; the app no longer calls it. Play along is unchanged.

## What the owner should know

- Early, late, and wrong-note marks appear within about 150 ms of the note. Sharp and flat marks appear about 260 to 350 ms after the note starts, because pitch needs roughly 100 ms of steady tone after the attack before it can be measured to the cent.
- Notes shorter than about 150 ms are judged by semitone only. Intonation isn't graded on them.
- Detection quality is proven on synthetic audio in CI. No real instrument recordings exist in this build, so real-world accuracy is unverified until you play into it.
- Level 1 may ship empty (ruling 25). The CC0 sources are art songs and string quartets, which are thin on beginner material.
- Tuba, double bass, baritone sax, and other instruments below about 70 Hz are beta: laptop and phone mics roll off there.
- iOS Safari is beta until a device test. Nothing here was run on a physical phone.

## v1 scope

In: the practice loop (setup, scan, count-in, take, results, tips, next), live feedback, grading, XP and rank, per-instrument level with level-up offers, 16 error patterns and their tips, latency calibration (loopback and play-along), history and progress, settings, credits, light and dark themes, PWA install, local persistence with export and import.

Launch instruments (synthetic gates must pass): flute, B♭ clarinet, alto sax, B♭ trumpet, violin, cello, voice, piano (single line). The other 16 ship as data with a beta label.

Later: Web MIDI, polyphony, listen-back, swing, accounts and sync, leaderboards, teacher mode, the Capacitor iOS target and its native features, human-encoded beginner repertoire, composers who died from 1931 to 1955, a "calm" live mode.

## Work packages

Package ids refer to the "work plan" part of each section. Overlaps are merged: the musician's G1 and G9 are built in P2, G3 in P12, G4 in P12b, G5 in P13, and G8 in P9b. G6 and G7 (progression and ranked eligibility) are split out of P12 as their own package.

### Wave 0: foundation (sequential, frozen before anything else)

| Step | Packages | Tier |
| --- | --- | --- |
| 0.1 | P0a scaffold and tooling | moderate |
| 0.2 | P0b core types, platform seam, schemas (with 03's and 05's type additions) | hard |
| 0.3 in parallel | P0c utilities and onset definition; P0d + G0 config seeding and floor check; P0g minimal testkit; D0a tokens; D0b glyphs; D0c copy; D0d visual states; D0e layout table | moderate, routine for D0a and D0c |
| 0.4 | P0e fixture corpus and golden expected notes | hard |
| 0.5 | P0f follow, grade, and render fixtures | hard |
| 0.6 | Review and repair: typecheck, lint, tests green | hard |

### Wave 1: independent modules

P1 theory (moderate). P2 rules (hard). P3 full synth (hard). P4a capture primitives, then P4b pitch (moderate). P6 store (moderate). P7 static notation (hard). P9a corpus loading (routine). G2 level tagger (moderate). D1 shell, then D2a and D2b components (moderate, routine for D2a). IOS1 capabilities (routine). Corpus pipeline C1, C2 (routine), C3a, C4 (moderate).

### Wave 2: the hard core

P4c segmenter, then P4d click handling (hard). P10a live follower, then P10b final alignment (hard). P11 web audio backend (hard). P9b selection and transposition (hard), then P9c expected notes (moderate). P12 grade (moderate). G6 and G7 progression (moderate). P12b pattern detectors (hard). P13 tips (routine). P15 overlay (moderate). C5 windowing (hard), C6 features (moderate), C7 filters (hard).

### Wave 3: integration and screens

S1 thin slice (hard). P14 calibration (hard). P16 session state machine (hard). D3 score frame (hard). D4 to D7, D8a, D10 screens (moderate). D9, D11, D12 (routine). D8b review interactions (hard). IOS2, IOS3, IOS6, IOS7 (moderate). IOS4, IOS5, IOS8 (routine). C8 review layer (hard), C8r agent review run (hard), C9 emitter (moderate), C3b Mutopia (moderate, optional).

### Wave 4: gates and hardening

P18 synthetic accuracy gates (hard). C10 corpus validation (moderate). P19 PWA (routine). P20 replay route (routine). P21 WebKit projects (moderate). D13 design QA (moderate). A final hard review of the whole diff, then repairs.

## How the swarm runs

- Each wave is one orchestrated run. The overseer reviews the result, commits, and decides whether the next wave starts.
- Each package has one implementer that owns a set of directories and may not edit outside them. Frozen artefacts change only through the overseer.
- Each implementer reads its section of the spec, writes tests first where the spec gives acceptance criteria, and returns the commands it ran and their results.
- Each wave ends with a hard reviewer that runs the full typecheck, lint, and test suite and repairs integration breaks.
- Routine packages go to the routine tier, moderate ones to the moderate tier, hard ones to the hard tier.

## Definition of done for v1

1. `pnpm typecheck`, `pnpm lint`, and `pnpm test` pass.
2. The synthetic accuracy gates in P18 pass for the eight launch instruments.
3. A Playwright run completes the practice loop with fake audio capture in Chromium and WebKit and lands on a graded result.
4. The corpus build passes the viability gate in ruling 24 and every shipped excerpt carries a source, licence, and credit.
5. The app builds to static files that serve from a subpath.
