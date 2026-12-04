# Native app status

Branch `claude/native-tauri`, started from `claude/modest-hopper-enh3o5` at `4b84f11`. This file is the handoff: read it first when resuming.

## Milestones

| # | Milestone | State |
| --- | --- | --- |
| 1 | Tauri scaffold and Linux build | done |
| 2 | Native playback and clock | done |
| 3 | Native capture and analysis feed | done |
| 4 | Calibration and latency | done in code; no number from real hardware yet |
| 5 | Parity pass and CI for all platforms | done for desktop; mobile builds in CI, mobile export and licence links not implemented |
| 6 | Review and final verification | done: independent review, fixes, full verification on commit `738a4dd` |

## In progress

- Native app: waiting for the owner's first run on a Mac (`docs/native/TRY-ON-MAC.md`).
- Guitar chords section (PLAN R87): built and verified here; waiting for the owner to try it.

## Verified on 2026-12-03 (commit after `d52e955`, Linux container)

- Batch: difficulty ladder (R91: 1 simple scales, 2 harder scales, 3 and up sight reading, Skip scales, saved data moved once), microphone picker on the calibration screen and in Settings, click preview removed from the result screen, History keeps a try's own music.
- An independent audio review of the picker found 12 items (2 major); all fixed, each with a test except the cpal close-failure revert, which needs a real device.
- Static checks, `pnpm test:bare` (75 scenarios byte-identical), 5585 unit tests, `pnpm test:e2e` 112 passed, 186 Rust tests, clippy clean, shell build, smoke, all four shell scenarios, gates 194 of 195.
- Not run: the tour suite and `round3-shots` (edited for the new ladder, unrun); WebKit; any real microphone.
- Open for the owner: stepping down after Skip scales while Keep my score is ticked; whether Skip scales at 1 should jump to sight reading; hardness of difficulty 2.

## State on 2026-12-02

- Chord clips: the shell plays them through a loopback page (`src-tauri/src/video.rs`), because the bundled origin sends no referrer and the embed refuses it. The real player loads in the Linux shell. Playback inside the macOS webview is not yet seen.
- Chords screen: a repeated chord keeps one shape; each diagram, in the list and the chart grid, names its bottom and top note.
- Home (R89, R90): difficulty 1 is scales with no key, time or tempo shown; "Keep my score" replaces the two modes; one timing icon (check when calibrated, exclamation when not).
- Calibration: plain words, every sound has a step on screen, one name for the action ("Calibrate timing"; repeats are "Calibrate again"). A unit test in `copy.test.ts` rejects the retired names.
- QA: `docs/qa/OWNER-REQUESTS.md` lists every owner request with the test that protects it (125 rows: 109 protected, 13 weak, 3 unprotected). `pnpm qa:ledger` fails when a cited test is gone. Run the gated suites in `docs/qa/README.md` before telling the owner a batch is done. The tour suite rewrites tracked screenshots: restore them afterwards.
- Verified on the combined tree: typecheck, lint, copy lint, 5427 unit tests, `pnpm test:e2e` 111 passed, build and size, shell build, smoke and all four shell scenarios. Gates were last run one commit set earlier (194 of 195).
- Owner's Mac, from their backup: two routes, 21.9 ms (2026-11-30) and 37.6 ms (2026-12-02), spread under 0.1 ms each. The second route key differs because the input device or sample rate changed, so the recalibration prompt was correct. Its predicted value (60.7 ms) was far from the measured one: the prediction is not reliable on that device.
- Open for the owner: whether the first piece after setup should be a scale; the 3 ms loopback floor (R86); the clips in `config/chord-videos.json` are unverified guesses that the owner corrects on device.

## State on 2026-12-03

- Microphone picker (OR-126): "Sound comes in from" on the calibration screen and Settings > Sound > Microphone are one picker (`src/app/input-picker.tsx`). Two or more inputs: a labelled select (the default first, then each name); one: its name as text; names not known yet (a browser before the microphone is allowed): "Your default microphone" and no select. Web lists with `enumerateDevices` and opens `deviceId: { exact }`; native lists with `audio_input_devices` and opens by id (`audio_open({ inputDevice })`, `audio_set_input_device`). Identity is the id, never the label: the id is stored (`kv` key `audioInput`, device-local, not in backups) and opened; equal names are told apart on screen ("USB microphone (2)"). Native route keys hold the id, so two same-named microphones are two routes; on the web the route key hashes the label, so two same-named microphones share one route and one calibration (known gap). A remembered microphone that is gone opens the default, says so in one line, and keeps the choice. The picker is disabled with a visible reason while a calibration runs (and refused by both backends while a take captures). Changing the microphone does not mark the old route's calibration stale (`RouteChangeCause` `chosen`; a system device change still does). Not built, by request: an output picker.
- Difficulty ladder (R91, OR-140 to OR-152): 1 simple scales, 2 harder scales (a second set per launch instrument: more major keys, pentatonics, natural minor, mixolydian, dorian, blues), 3 to 11 sight reading (old 2 to 10). Each difficulty shows its number and name; "Skip scales" on Home at 1 and 2; setup's button is "Start my first scale". `config/levels.json`, the corpus and the gates keep levels 1 to 10; `rules/ladder.ts` renumbers the configs for the app, and tests hold that no rule, piece or XP changed. Stored difficulties move once (1 stays 1, n from 2 becomes n + 1; `store/ladder-migration.ts`), backups are version 2 and older ones still import. Verified here: typecheck, copy lint, schemas, validators, corpus check, 5574 unit tests, `pnpm test:e2e` 112 passed, gated setup 16, loop 7, audio 12, a11y (p390-light 7, d1280-light 5), build and size (initial 73.6 KB). Not run: `pnpm gates`, the tour suite, the shell scenarios (`tools/native/e2e-linux.mjs` now presses the difficulty stepper twice, to 3, before its piece). Open for the owner: with "Keep my score" ticked the difficulty row is read-only, so after "Skip scales" going back down means unticking it first.
- Click preview (OR-127): "Hear the click" is gone from the calibration result screen, with its copy key and service; the audibility question and its two answers stay.
- Not run: any real microphone, on any platform. Native hot-plug is found by polling every 4 s while a picker is on screen; the engine sends no event. cpal's ALSA host lists every capture PCM name, which the picker shows as listed.
- Lesson: tests that read checked-in text files must ignore line ends, because Windows checkouts hold CRLF.

## Guitar chords (R87), state on 2026-11-30

- Code: `src/guitar/` (symbols, voicings, optimizer; pure), `src/chordsheet/` (page reading in a worker; small glyph classifier, no wasm; pdf.js only as a fallback for PDFs that are not a single scan), `src/app/screens/chords/` (routes `#/chords`, `#/chords/:id`; own lazy chunk and copy catalogue), `src/store/charts.ts` (IndexedDB v2, `pages` Blob store; chart data in kv, in backups without page images), native print command `print_page`.
- Verified here: 5151 unit tests, `pnpm test:e2e` 107 passed, `e2e/chordsheet` 9 passed (flag `E2E_CHORDSHEET`), shell scenario `chords` in `tools/native/e2e-linux.sh`, gates 194 of 195, initial chunk still 73.5 KB.
- Reading accuracy: generated pages 88% exact and 94% in the top three (every wrong reading flagged); in the Linux shell 30 of 30 on the clean generated style; the owner's own sample page 33 of 33 with one extra flagged box, checked locally through the built app. That page guided layout fixes, so it is a best case. Bar positions are best effort.
- The owner's sample is a page of a copyrighted book. It is not in the repository and must never be; fixtures are generated (`tools/chordsheet/make-fixture.ts`).
- Not verified: macOS, iOS, Android; printing output on any system; phones narrower than 360 px; photos that are curved, keystoned or handwritten; fonts beyond those generated and the one real page.
- Known limits: no custom fret entry for a chord (only the offered shapes); triads are voiced as 6, m7, 7sus; vector PDFs need Safari 17.4 or later on Apple systems; no left-handed mirror; the Credits screen does not yet list pdf.js (licence file is in `LICENSES/`).

## Final verification (commit `738a4dd`, Linux container)

- `pnpm typecheck`, `pnpm lint`, `pnpm lint:copy`, `pnpm schemas:check`, `pnpm validators:check`, `pnpm test:bare`, `pnpm build`, `pnpm size` (initial 73.5 KB): pass.
- `pnpm test`: 4679 of 4679. `pnpm test:e2e --trace off`: 105 passed, 151 skipped (the same skips as at the branch point).
- `pnpm gates`: 194 of 195, the known voice room limit (R54).
- `cargo test --workspace --all-features`: 159 passed. Clippy clean with `-D warnings`.
- `pnpm tauri build --debug --no-bundle`, `tools/native/smoke-linux.sh`, `tools/native/e2e-linux.sh` (main, timing, data): pass.
- `origin/claude/modest-hopper-enh3o5` had no commits after the branch point (`4b84f11`), so there was nothing to merge.

## Next step

1. Owner runs `docs/native/TRY-ON-MAC.md` and sends the numbers back.
2. From those numbers: confirm or change the 3 ms loopback floor (R86), decide the stamp source on CoreAudio (`AUDIO-DESIGN.md` section 11), and run the hardware acceptance (MAD at most 0.5 ms within a run, 1 ms across restarts).
3. Open items: mobile export (share sheet) and licence links on mobile; Android latency reporting; a device run on iPhone and Android; signing and notarisation once there is an Apple Developer account; `pnpm native:gates:resampled --quick` is not in CI.
4. When the web branch moves on, merge it here and rerun the list above.

## Measured so far (simulated device unless stated)

- Scheduled sound starts on the exact frame (0 frames error).
- Loopback of a 23.4 ms path: 23.400 ms from the page, MAD 0.
- The app's own calibration reads 23.05 to 23.17 ms for 23.4 and 41.32 to 41.53 for 41.7 (its estimator reads 0.1 to 0.4 ms early; its gate is 1 ms). Short profile about 11.5 s, standard 13 to 16 s.
- Synthetic try in the shell: 97 A, all 18 note verdicts, score and components identical to the web build.
- Packet delivery delay in the shell during a try: p50 about 5 ms, p99 16 to 26 ms, max 57 to 79 ms; no gap, backlog or xrun.
- Resampled-path gates (controlled): every gate keeps its result; onset change at most 0.008 ms; pitch p99 0.000 cent, one note 0.86 cent.
- Real audio library against a PulseAudio null sink (virtual path, not hardware): loopback 8 of 8, 7.09 to 7.15 ms, MAD under 0.005 ms.
- Nothing has run on real audio hardware.

## Lessons

- While agents are editing, commit with explicit paths. A plain `git commit` once picked up half of a staged file move and broke CI.
- WIP checkpoint commits carry `[skip ci]` so they do not spend macOS and Windows minutes.
- `ubuntu-latest` names the WebKit WebDriver package `webkitgtk-webdriver`.
- Timing assertions on the sleep-paced fake device must tolerate loaded CI runners. Two core timing tests failed once under heavy local load and passed on rerun.
- `pnpm gates` rewrites `docs/accuracy-report.md` and `tools/gates/artifacts/accuracy.json`; restore them unless the web branch owner wants them refreshed.

## How to verify milestone 1

- `pnpm tauri build --debug --no-bundle` then `bash tools/native/smoke-linux.sh` (needs `cargo install tauri-driver --locked` and apt `webkit2gtk-driver xvfb`).
- CI: `.github/workflows/native.yml` (Linux, macOS, Windows). iOS and Android jobs are milestone 5.

## Environment notes

- Linux system libraries for the build are installed per session with apt (`libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev libpulse-dev xvfb pulseaudio libxdo-dev`). A fresh container needs them again.
- This container cannot build or run Apple or Windows targets. CI is the only evidence for those.

## Open risks

- Release builds inject CSP nonces; the smoke test has only run against a debug build.
- Export no longer relies on a download link in the shell (see "Shell services"); the save dialog has only been seen on Linux.
- See the ranked risk list in `AUDIO-DESIGN.md` section 9.

## Shell services (export, import, storage, keep awake, links)

Code: `src-tauri/src/files.rs` (commands `save_file`, `open_licence`, `keep_awake`), `src/platform/native/files.ts`, the save seam `src/ui/save-file.ts`. The `data` scenario of `tools/native/e2e-linux.mjs` exercises all of it on Linux (`bash tools/native/e2e-linux.sh data` runs just that one; `SR_E2E_PORT` and `SR_E2E_OUT` let two runs go at once).

- **Save.** Every export (backup, diagnostics in Settings > Data and in the diagnostics dialog, calibration diagnostics) calls `saveFile(name, text or bytes, mime)`. On the web it is the Blob-URL link click, unchanged. In the shell `main.tsx` installs the native saver, which sends the bytes to `save_file`; Rust shows the system save dialog (`rfd`, desktop only) and writes the file the player chose. The page never names a path. Cancel shows nothing; a failure shows the existing "The export didn't work" line. iOS and Android answer `not-available` (shown as a failed export): no dialog that can be relied on was tried blind. A share sheet is the likely mobile route. R64 is untouched: only the transport changed.
- **Test bypass.** Only with both `SR_E2E_HOOKS=1` and `SR_E2E_SAVE_DIR` set does `save_file` write to that directory without a dialog (file name reduced to its last path component). A Rust unit test pins the two-variable rule.
- **Import.** The `<input type=file>` works in WebKitGTK: WebDriver set a path, the page read it and imported (the `data` scenario). No open-file command was added. Mac and mobile pickers are the system ones and untested here.
- **Storage.** Bundled origin: `tauri://localhost` on macOS, Linux and iOS; `http://tauri.localhost` on Windows and Android. `tauri.conf.json` sets `useHttpsScheme: false` explicitly, because Tauri's docs warn that changing it between releases moves IndexedDB, cookies and localStorage and strands the player's data; `false` also keeps the CSP's `http://ipc.localhost` valid. `androidTauriProtocolHostname` stays unset for the same reason. A vitest checks both (`src/platform/native/identity.test.ts`). The dev server (`http://localhost:5173`) is a different origin from the bundle, so dev data and installed-app data never mix and there is no migration. Observed on Linux: IndexedDB, the localStorage install mirror and a key-value marker survive quitting and relaunching. In WebKitGTK `isSecureContext` is true, `crypto.randomUUID` exists, and `navigator.storage` is **undefined** (no `persist`, `persisted`, `estimate`): the app already guards each (persist request returns null, storage size line is hidden). `idGen` now falls back to `getRandomValues` when `randomUUID` is missing (`src/platform/shared/uuid.ts`); the web build still calls `randomUUID`.
- **Keep awake.** `navigator.wakeLock` is not used in the shell. `keep_awake` holds an OS lock: desktop `keepawake` crate (display and idle), mobile the existing session plugin (`UIApplication.isIdleTimerDisabled`, `FLAG_KEEP_SCREEN_ON`; a few lines of Swift and Kotlin, not compiled anywhere yet). It sits behind the same `KeepAwakeController`, so the rules (start of practice, release on leave, five minutes idle on results) are unchanged. On Linux it needs a D-Bus session bus; without one (this container) it fails cleanly and the controller raises its hint flag, which only iPhone and iPad show.
- **Links.** A webview ignores `target=_blank`. In the shell a capture-phase click handler sends http(s) links to other origins to the system browser through the opener plugin, whose capability allows only `https://*` and `http://*` (`open_path` and every other opener command are not granted), and opens `LICENSES/<name>.txt` of the bundle in a small window of its own (`open_licence`, desktop). Mobile has no second window: licence links do nothing there yet (decision for the owner: an in-app view needs new UI). `mailto:` links are left to the webview.
- **Name and version.** `productName`, the window title and the copy catalogue's `app.name` are `Sightread`; the page title already ends with it; `tauri.conf.json`, `Cargo.toml` and `APP_VERSION` in `main.tsx` are all 0.1.0 (a vitest checks they agree).
- **Dependency note.** `tauri-plugin-dialog` could not be used: cargo resolves it only by downgrading `tauri` below the version the lock has. `rfd` (what the plugin wraps) is used directly, pinned, with its GTK 3 backend on Linux.
