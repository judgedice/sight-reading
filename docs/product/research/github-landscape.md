# Open-source music practice landscape on GitHub

This survey looks at open-source projects that overlap with, or could inform, an all-in-one practice app for instrumentalists and singers. It was done as a low-budget pass: about 20 public web calls, no cloning, and no code reading beyond what a README or listing page showed.

Star counts, licences and activity dates are marked as verified only where a repository page was opened during this pass. Anything else is marked unverified. Search snippets were used for some entries and are flagged where that applies.

## Summary of the landscape

**Crowded areas.** Ear training and music theory trainers have the most open-source options, including OpenEar, LenMus, Analytic Piano, Piano Trainer and several small interval and chord quizzes. Basic sight-reading and note-reading trainers, especially for piano with MIDI input, are also well covered (ftrain/sightreading, snowypiano, get-your-notes-on, midiano, sightread). Browser pitch detection and tuner building blocks (pitchy, PitchDetect, Tunator) are plentiful.

**Thin areas.**
- Reharmonization is sparse. The GitHub search for "reharmonize app" returned only three repositories, all small (0 to 1 stars at the time of the search), and none is a mature tool.
- Chord-chart apps that also track practice are rare. ChordPro tools and chart readers exist, but none combines charts with practice logs or grading.
- Backing-track generation is mostly closed or desktop-only. JJazzLab is the main open option and is Java/NetBeans based.
- Practice journals that are open source are rare. PracLog is the only clear one found; the other journal apps found were closed commercial products.
- Projects that combine pitch-tracked singing practice, chord-chart reading and progress history in one place were not found.

**Implication.** The owner's app already covers the crowded parts (sight-reading and pitch practice). The more differentiated opportunity is the connective tissue: charts linked to practice, reharmonization suggestions used as practice material, and progress history across all of them.

## Projects by feature area

### Reharmonization and chord substitution

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| Jazz-Reharmonization (raybridgedigital) | https://github.com/raybridgedigital/Jazz-Reharmonization | Interactive jazz reharmonization songbook web app | 1 star; updated "3 hours ago" on page (unverified date basis); licence unverified | HTML, Web Audio | Piano voicing visualiser, Web Audio playback, songbook layout | Show voicings next to substitutions |
| reharm-lab (itailiors) | https://github.com/itailiors/reharm-lab | Browser jazz reharmonization practice app | 0 stars; updated "13 hours ago" on page; licence unverified | TypeScript, React | Reharm dial, MIDI comping coach, 12-key practice | Practise a substitution in all keys; comping feedback over MIDI |
| Music-Chords-Enhancer (HaiHoang-AI) | https://github.com/HaiHoang-AI/Music-Chords-Enhancer | Rule-based reharmonization of chord-over-lyrics input | 0 stars; last update "May 15" (year not shown); licence unverified | JavaScript | Rule-based chord line improvement from lyric-chord input | Suggest substitutions from a pasted chart |
| ChordNova (Chen-and-Sim) | https://github.com/Chen-and-Sim/ChordNova | Chord progression generator and analyser with a substitutor | Stars and licence unverified (search snippet only) | C++; Windows and Linux | Generation plus analysis of progressions; substitution across the 12-TET space | Generate candidate progressions for practice |
| Degrees and modifiers (zya) | https://github.com/zya/degrees-and-modifiers | Max4Live MIDI generator for progressions written in simple degree notation | Unverified | Max4Live (Ableton) | Progression generation from degree-style text | Typed degree notation as an input format |

### Chord progression generators and analysers

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| chordparser (titus-ong) | https://github.com/titus-ong/chordparser | Python package for analysing harmonic progressions in chord sheets | Unverified; MIT per search snippet | Python, pip, Colab tutorial | Chord sheet analysis, explains progression function | Explain why a chord works, inline |
| jchord (jonathangjertsen) | https://github.com/jonathangjertsen/jchord | CLI tool that parses typed progressions and converts formats | Unverified | Not verified (CLI) | Parses text like "Cm A E7 F#m7", converts formats including MIDI | Text-to-MIDI conversion for playback |
| chord-analyzr (jekrch) | https://github.com/jekrch/chord-analyzr | Chord progression analysis and suggestion tool | Unverified | PostgreSQL | Keyboard-driven progression builder, suggestions | Keyboard-first chord entry |
| Chord Analyzer VST (dusk-audio) | https://dusk-audio.github.io/plugins/chord-analyzer/ | Real-time chord detection from MIDI with Roman numerals | Unverified; source on GitHub per listing | Plugin (C++ likely, unverified) | Roman numeral and function display in a chosen key | Roman numeral display in the chart view |
| Harmony Progression Analyser (skyloadGithub/HPA) | https://github.com/skyloadGithub/HPA | Research system estimating key, chords and bass from audio | Unverified | Vamp plugin; MATLAB version | Machine-learning chord, key and bass estimation | Audio chord recognition for "play along and check" |
| ChordMini | Repository URL not verified (linked from a developer write-up) | Deep-learning chord recognition with beat tracking and synced visualisation | Unverified | Unverified | Audio or YouTube input, synced chord display | Chord display synced to playback |

### Sight-reading trainers

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| sightreading (ftrain) | https://github.com/ftrain/sightreading | Web piano sight-reading trainer with MIDI input | 17 stars; last activity not shown; LGPL-3.0; TypeScript (per README) | LGPL-3.0, TypeScript | 23-level curriculum; interleaved right-hand, left-hand, then both; MIDI feedback (correct notes turn teal, wrong red); metronome with 4-3-2-1 count-off | Level-based curriculum with interleaved hands; colour-coded per-note feedback |
| sightreading.training (leafo) | https://github.com/leafo/sightreading.training | Browser tool for sight-reading and learning songs | About 416 stars per search snippet (unverified); licence not shown in metadata | JavaScript | Sight-reading and song learning | Song-learning mode alongside exercises |
| snowypiano (raghav-wd) | https://github.com/raghav-wd/snowypiano | Minimalist staff-notation trainer | Unverified | Unverified | Themes, MIDI visualiser, live stats | Live stats panel during a session |
| sight-reading-trainer (kspgh) | https://github.com/kspgh/sight-reading-trainer | MuseScore plugin generating random notes for practice | Unverified; licence listed on repo (not read) | QML | Random exercise generation inside MuseScore | Random exercise generator as a plugin-style feature |
| get-your-notes-on (jankleinert) | https://github.com/jankleinert/get-your-notes-on | Note-reading demo with Web MIDI | Unverified (URL taken from a dev.to article) | JavaScript | Shows a note, checks the played note | Minimal reference for Web MIDI note checking |

### Ear training and music theory

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| OpenEar (ShacharHarshuv) | https://github.com/ShacharHarshuv/open-ear | Ear training app for musicians | 192 stars, 38 forks; activity date not shown; MIT-style notice, copyright 2021 (MIT per search snippet) | Angular, Ionic, TypeScript | Scale-degree and melody recognition; Roman numeral chord-function recognition; common progressions (I V iv IV); notes with chords | Ear-training exercises tied to chord function. Also on F-Droid and iOS |
| LenMus Phonascus (lenmus) | https://github.com/lenmus/lenmus | Theory and aural training program | Unverified; GPL v3 per search snippet | C++ (unverified) | Customisable theory and aural activities | Activity-based curriculum structure |
| Analytic Piano (ospreyelm) | https://github.com/ospreyelm/AnalyticPiano | Browser app for theory and keyboard skills | Unverified | Requires PostgreSQL and Python | Takes MIDI keyboard input and outputs staff notation | Staff display driven by MIDI input |
| Piano Trainer (ZaneH) | https://github.com/ZaneH/piano-trainer | Piano practice app with MIDI support | Unverified; MIT per search snippet | Rust, Tauri | MIDI practice | Desktop packaging reference |
| chord-quiz (Stigjb) | https://github.com/Stigjb/chord-quiz | Web app generating chord theory questions | Unverified | Rust, Yew | Generated theory questions | Quiz generator for chord types |
| music-theory-interval-trainer (charlypoly) | https://awesome.ecosyste.ms/projects/github.com%2Fcharlypoly%2Fmusic-theory-interval-trainer | Interval trainer | Unverified; Unlicense per search snippet | Unverified | Interval drills | Simple drill template |

### Pitch detection, tuners and singing

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| pitchy (ianprime0509) | https://github.com/ianprime0509/pitchy | Pitch detection module for Node and browser | Unverified | JavaScript | Predominant pitch detection | Candidate pitch-detection dependency |
| PitchDetect (cwilso) | https://github.com/cwilso/PitchDetect | Autocorrelation pitch detection on Web Audio | Unverified; MIT per search snippet | JavaScript | Web Audio autocorrelation | Reference for the existing mic listener |
| Tunator (algorithmixx) | https://github.com/algorithmixx/tunator | Intonation web app for musicians | Unverified | Unverified | Intonation feedback | Cents-deviation display |
| vocalous (vocalous/app) | https://github.com/vocalous/app | Singing practice web app tracking pitch | Unverified | Unverified | Pitch tracking for singing | Pitch-tracking view for singers |
| boardr (VannRR) | https://github.com/VannRR/boardr | Fretboard and staff note practice | Unverified | Uses Pitchy | Fretboard note-position drills with a live demo | Fretboard note drill |

### Chord charts and ChordPro

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| OpenChord (artutra) | https://github.com/artutra/OpenChord | Chord chart and lyric sheet reader | Unverified | GPL v3; React Native; ChordSheetJS | Organises charts and songbooks for Android and iOS | Chart library organisation |
| ChordPro (ChordPro/chordpro) | https://github.com/ChordPro/chordpro | Reference ChordPro implementation | Unverified | Perl | ChordPro v6 format; PDF output | Use ChordPro as the import and export format |
| ChordFiddle (martijnversluis) | https://github.com/martijnversluis/chordfiddle | Browser ChordPro editor | Unverified | Unverified | Transposition, sharp and flat notation, plain-chord conversion | Transpose charts on the fly |
| charter (reverentgeek) | https://github.com/reverentgeek/charter | Turns ChordPro files into HTML and PDF | Unverified | Node.js | HTML and PDF chart output | Printable chart export |
| OpenChordBook (Android) | https://f-droid.org/en/packages/io.github.openchordbook/ | Offline chord chart reader and writer | Not on GitHub per this pass; F-Droid listing | GPL v3 or later | Imports iReal Pro playlists; library stays on device | Import from iReal-style playlists |
| ChordSheetJS | Repository URL not verified (listed on SourceForge) | Parser, formatter and transposer for chord sheets | Unverified | JavaScript library | Parsing, formatting, transposing | Likely a parsing dependency for chart features |

### Backing tracks and play-along

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| JJazzLab (jjazzboss) | https://github.com/jjazzboss/JJazzLab | Backing track generator from chord symbols and rhythm styles | 629 stars on the page when fetched (search snippet said about 507; unverified which is current); no activity date shown | LGPL v2.1; Java on NetBeans Platform (inferred) | Generates drums, bass, guitar, piano and strings; built-in FluidSynth-based synth; VST via virtual MIDI; toolkit jar | Generate a backing track from a chart for practice |
| accompy (PyPI) | https://pypi.org/project/accompy/ | Generates backing audio from chord strings | Unverified | Python; needs FluidSynth and a SoundFont | Scriptable generation from chord strings | Script-level batch generation |

### Practice tracking and journals

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| PracLog (akiho-suzuki) | https://github.com/akiho-suzuki/PracLog | Practice session tracker | Unverified; open source per search listing | Unverified | Goals, time tracking, session ratings | Goal-plus-duration log for the history view |

Commercial comparators, not open source and not checked in depth: Only Practice, Andante Practice Journal, Play 'n' Practice, Guitar Practice Journal. Their store listings show per-piece weekly charts, recording, a sheet viewer, and a streak heatmap.

### Sheet music display

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| OpenSheetMusicDisplay (OSMD) | https://github.com/opensheetmusicdisplay/opensheetmusicdisplay | MusicXML renderer for browsers and Node | About 2,000 stars (shown as 2.0k); last activity not shown; BSD-3-Clause on page (a search snippet mirror said MIT) | TypeScript; uses VexFlow for drawing | Browser and headless rendering; SVG and PNG export; guitar tab display; incremental rendering for long scores | Render scores and tab from MusicXML inside the app |
| VexFlow | Not opened this pass (OSMD's rendering dependency) | Music notation rendering library | Unverified | JavaScript | Notation drawing | Alternative if OSMD is too heavy |
| vexflow-musicxml (bneumann) | https://www.github.com/bneumann/vexflow-musicxml | ES6 MusicXML renderer on VexFlow | Unverified; described as under development | JavaScript | Rendering from MusicXML | Fallback reference only |

### MIDI keyboard practice

| Project | URL | What it is | Stars / activity | Licence / stack | Notable features | Borrowable idea |
|---|---|---|---|---|---|---|
| midiano (unknownman) | https://github.com/unknownman/midiano | Web piano chord and scale practice with a MIDI keyboard | Unverified | Web MIDI API | Real-time feedback, scoring, progress tracking | Scoring and progress history for keyboard drills |
| sightread (huytd) | https://github.com/huytd/sightread | Free web app for learning piano reading | Unverified | Web MIDI (recommended) | Learning-to-read flow with a MIDI keyboard | Lesson-style onboarding |
| flash-chords (LukeDowell) | https://github.com/LukeDowell/flash-chords | Chord flashcards, live at flashchords.app | Unverified; description not read | Unverified | Flashcard-style chord practice | Flashcard review for chord symbols |
| OpenPiano | https://sourceforge.net/p/openpiano/code | Windows practice and recording app (not web, not GitHub) | Unverified | Windows | MIDI input; exports standard MIDI files | MIDI export of practice takes |

## Ranked list: ten most borrowable feature ideas

1. **Level-based sight-reading curriculum with interleaved hands.** Shown by ftrain/sightreading (23 levels; right hand, left hand, then both). Fits the existing sight-reading mode directly.
2. **Chord-function and Roman numeral recognition drills.** Shown by OpenEar (chord-function recognition, common progressions) and the dusk-audio Chord Analyzer (Roman numerals in a chosen key).
3. **Per-note colour feedback over MIDI with accuracy scoring.** Shown by ftrain/sightreading (teal for correct, red for wrong) and midiano (scoring and progress).
4. **Rule-based reharmonization suggestions from a pasted chart.** Shown by Music-Chords-Enhancer and reharm-lab (reharm dial, 12-key practice). Both are small, so the idea is more valuable than the code.
5. **Text chord entry with progression analysis.** Shown by chordparser (explains progression function) and jchord (parses typed progressions, converts to MIDI).
6. **Chart transposition and ChordPro import and export.** Shown by ChordFiddle (transpose, sharp and flat), ChordPro/chordpro (format and PDF) and OpenChord.
7. **Backing track generated from chord symbols and a rhythm style.** Shown by JJazzLab and accompy. Pairs with the chord-chart feature.
8. **Practice log with goals, durations and session ratings.** Shown by PracLog; the history view could borrow its goal and duration model.
9. **Live pitch tracking with cents feedback for singers and tuning.** Shown by Tunator, vocalous and PitchDetect. The owner's microphone listener already provides the base.
10. **MusicXML score rendering with tab and incremental drawing.** Shown by OSMD (guitar tab, incremental rendering for long scores). Useful for sheet music display, and OSMD is a browser-ready option.

Honourable mention: iReal-style playlist import from OpenChordBook, which could ease migration from iReal Pro charts.

## Pages and sources that could not be fully verified

- **Star counts and activity dates** were not visible for most repositories. Where a number appears here, it came from a repository page opened in this pass (OpenEar, ftrain/sightreading, JJazzLab, OSMD) or from a search snippet (leafo/sightreading.training, PracLog and others). Snippet-only numbers are marked unverified.
- **JJazzLab** star count conflicts between the search snippet (about 507) and the page (629). The page figure is recorded.
- **OSMD licence** conflicts between a search-snippet mirror (MIT) and the repository page (BSD-3-Clause). The repository page is recorded.
- **Licences** were not checked for most projects. Do not reuse code from any of them without reading the licence.
- **GitHub search page.** The reharmonize search loaded and returned three results, but displayed the banner "You can't perform that action at this time." Results were still shown.
- **Repository URLs taken from search snippets** rather than opened: ChordMini, ChordSheetJS, leafo/sightreading.training, Negative Harmonizer (not in the table), get-your-notes-on, the dusk-audio plugin (a documentation page, not the repo), and charlypoly's interval trainer (listed via an ecosyste.ms page).
- **No pages failed to load outright** during this pass.

## Coverage limits

This is a search-snippet and README survey, not an exhaustive census. About 20 web calls were used. Reharmonization had the thinnest results and is the area most likely to be under-covered. A GitHub topic-page crawl (for example, the `reharmonization`, `ear-training`, `chordpro` and `music-practice` topics) would be the next step if a deeper pass is wanted.
