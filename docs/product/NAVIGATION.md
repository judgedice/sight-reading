# Sightread navigation

Written 2026-12-07 (dated notes of 2026-12-08 added in sections 1, 7 and 9; decisions in `docs/product/DECISIONS.md`) against `docs/product/ROADMAP.md`. This is a recommendation, not a ruling. Three things here change existing rulings and need new ones before they are built: the rename of **Guitar chords** (R87), the tab list in `docs/spec/04-design.md` section 3.2, and Home's contents (R89, R90).

## 1. Current navigation

Source: `src/app/routes.tsx`, `src/app/Shell.tsx`, `src/app/app.css`, `src/ui/copy/en.json`.

```
App bar: brand (to Home) | Home · Progress · History · Guitar chords | Settings gear

Home  /                      instrument, difficulty, key, time, tempo, length,
                             Keep my score, Start, Warm up (Match a note,
                             Sing a scale), last try, All tries, timing status
  Loop, no tabs:             /practice/scan (cover, read-through)
                             /practice/play (the try, no chrome at all)
                             /practice/results (marks, Listen, tips)
  Match a note  /match       loop chrome, Home at left
Progress  /progress          rank ladder, bests, common mistakes
History  /history            all tries; /history/:attemptId is one try
Guitar chords  /chords       saved charts, add a page; /chords/:id is one chart
Settings  /settings/:section Sound, Display, Practice, Accessibility, Data, About
Outside the tabs:            /welcome (setup wizard), /calibrate, /credits
```

The shell has four chrome levels: `full` (app bar and tabs), `onboarding` (brand only), `loop` (no tabs; **Home** at left), and `none` (the try). Tabs sit in the app bar at 1024 px and wider, or in landscape from 568 px; otherwise they are a bottom bar. Scales have no route: the chooser opens from Home.

Update, 2026-12-08: this is no longer the current shape. The tabs are **Learn** (the old Home, still `/`) and **Charts**; **Progress** is a bubble at the right of the bar, with **History** inside it at `/progress/history`; **Charts** replaced **Guitar chords** at `/charts`; the **Tuner** and **Metronome** are icons in the bar. Section 9 has the current state.

Where it will strain:

- **Home is both the plan and the setup form.** Item 6 adds a three-part plan to a screen the owner already found overwhelming once (R89).
- **The loop only knows Home.** Its back link always says **Home**. Chart drills (item 4) start from a chart and must return to it.
- **Guitar chords is a tool beside the app.** It has no microphone, score, or History (R87), yet items 3, 4, 5, 7, and 8 all land there.
- **Two tabs look back.** Progress and History split one question and spend two slots.
- **No place for the player's own notation.** Item 9 has nowhere to live.

## 2. Organising principle

**Organise by what is on the stand.** A top-level destination is a kind of material the player plays from: written notes or chord symbols. Around those sit one place to start today and one place to look back. Everything the player does to material (hear it, drill it, reharmonize it, play along with it) is an action on that material, and every marked action runs through the same loop.

Why the alternatives lose:

- **By pillar** (Read, Hear, Harmony, Play along, Track) is the toolbox the owner does not want. Hear and Play along are not places; they are things done to a piece or a chart. Each new pillar would add a tab.
- **By activity** (practise, listen, learn, review) collapses, because nearly everything is practice through one loop. It would also give each activity its own screens, when the loop must look the same from every entry.

Material is stable: a player always knows whether they are holding notes or changes. The research hints the same way (chart apps keep a library with playback attached), but its navigation section is inferred, so this choice rests on the roadmap's vision.

## 3. Destinations and sitemap

Four destinations, in this order, plus the gear: **Home**, **Reading**, **Charts**, **Progress**.

```
Home                          what to play today
  Today's practice (item 6)   Warm up · one piece · your current chart, one press each
  Warm up                     Match a note; next scale; Hear the harmony (item 8)
  Last try                    opens its result
  Timing status               opens Calibrate
  First run                   setup wizard (/welcome); session summary sheet

Reading                       written notes
  Sight reading               difficulty, key, time, tempo, length,
                              Keep my score, Start; Find my difficulty
  Scales                      the chooser, now a screen of its own
  My sheet music (item 9)     import MusicXML, list, open

Charts                        chord symbols
  Saved charts                Add a page, Type the chords
  One chart
    Views                     Chord tones (item 3) · Guitar shapes · Page
    Play the changes (item 4) enters the loop
    Reharmonize (item 5)      bar range, original and new side by side, keep
    Play along (item 7)       backing, looped by section
    Hear the harmony (item 8) ear drills from this chart

Progress                      looking back
  Overview                    rank ladder, bests, common mistakes
  History                     every try: Pieces, Scales, Charts filters;
                              one try with marks and Listen (item 1)

Settings (gear)               Sound (Calibrate), Display, Practice, Accessibility,
                              Data (backup, recordings kept, delete), About (Credits)
```

Labels and renames:

- **Home** stays (R78). It changes from a setup form to the day's plan at item 6.
- **Reading** is new. It names the material (notes on a staff) and matches the Read pillar. It holds scales because scales are difficulties 1 and 2 of the same ladder (R91). "Pieces" loses because History already uses **Pieces** and **Scales** as separate kinds.
- **Charts** replaces **Guitar chords**, as roadmap decision 1 recommends. The section serves every instrument from item 3, and **Guitar shapes** stays as one view. **Chord tones** is the default view for every instrument except guitar.
- **Progress** absorbs **History** as its second view. The name **History** is kept for that view, so the roadmap's wording still holds. Home's **All tries** opens it.

The instrument is one global choice. It is shown where it matters (Reading setup, the chart's key) and changed in one picker.

## 4. The shared loop

One loop, owned by no destination:

```
Set up  ->  Read through  ->  Count-in  ->  Try  ->  Results
(on the      (cover, Look     (one bar)     (no      (marks, Listen, tips;
 material)    before you                    chrome)   Next, Try again,
              play, Listen)                           Change setup, back)
```

Entry points, each passing its origin:

- **Home:** each row of Today's practice, and Warm up scales.
- **Reading:** **Start**, a scale row, and later a sheet of your own.
- **Charts:** **Play the changes** on a chart; later a marked **Play along**.
- **Progress:** **Play this piece again** on a try in History.

Exit rules:

- The back link at the left of the read-through and results names the origin and returns to it exactly: **Home**, **Reading**, the chart's title, or **History**.
- The next action is the origin's next item: **Next piece**, **Next scale**, or the next chord drill. From Today's practice it is the next row of the plan.
- Every marked try is written to History with its kind, whatever the entry.
- Match a note, ear drills, and unmarked Play along are not tries. They use the same focused chrome and the same back rule, and they never show a grade.

Setup happens on the material's screen or in the **Change setup** sheet. The loop never grows a setup step per feature.

## 5. Behaviour by form factor

This keeps the breakpoints in `design/tokens.json` and the chrome levels in the shell.

- **Desktop window (1024 px and wider, the primary).** The app bar is the persistent navigation: brand, four centre tabs, gear. No sidebar, because the staff needs the full width. A chart's views are a segmented control under its title, and its actions are buttons beside it.
- **Narrow window (under 1024 px in portrait).** Tabs move to the bottom bar with glyph and label, as today. Four tabs fit at 320 px. Setup collapses to summary chips that open **Change setup** (existing behaviour). A chart's actions collapse behind one **Practise** button, and the views stay visible.
- **Phone, later.** The same bottom bar and the same four labels. Sheets replace side panels. Under 500 px of height the existing short rule applies.
- **During a try, on every size.** No app bar, no tabs, no toasts, no back link. Only the music, the count-in, and one toolbar with **Stop** and the on/off switches (**Beat line**, **Click**, **Accent beat one**). The read-through and results use loop chrome: no tabs, one back link.

## 6. Wayfinding rules

1. **Destinations are nouns the player owns or visits; actions are plain verbs.** One name per thing on every screen and size (the R78 rule). Pillar names never appear in the interface.
2. **Three tiers of control, and each control lives in one.** Per-try switches are on/off only, sit on the try toolbar and the read-through, and remember their state. Per-material choices (tempo, key, bar range) sit on the material or in **Change setup**. Device and app settings sit behind the gear. Settings may set a switch's default but is never the only way to reach it.
3. **Back always names where it goes.** Leaving a try asks first (the existing stop sheet).
4. **A tab remembers its place.** Returning to **Charts** reopens the chart you left; pressing the current tab goes to its top.
5. **Home always shows the way back in.** The last try and the current chart are one press away.
6. **Adding a feature.** Ask which material it acts on. It becomes a view or an action on that material. If it is marked, it enters the loop and gets a History kind. A new top-level item is allowed only for a new kind of material the player collects, and never past five.

## 7. Migration plan

**Step 1, Now (items 1 to 3). Rename only.**
- **Guitar chords** becomes **Charts**; `/chords` redirects to `/charts`. Tab order becomes Home, Charts, Progress, History. The chart gains the **Chord tones** and **Guitar shapes** views. The try switches land on the try toolbar, and recordings get a row in Settings, Data.
- Test with the owner: open your own chart and read its tones for alto without help; flip a switch during a read-through; after a try, name anything on screen that competed with the music.

**Step 2, Next (items 4 and 5). The loop learns its origin.**
- **Play the changes** and **Reharmonize** appear on the chart. Back links name the origin. History gains the **Charts** kind. No tab changes.
- Test: start a drill from a chart, finish, and say where you expect to land; find that try afterwards; keep one substitution and find it again next day.

Status, 2026-12-09: step 2 shipped in its first version. **Play the changes** and **Reharmonize** are two buttons on the chart; only one panel is open at a time. After a drill, the results button reads **Back to chart** and returns to the chart, and **Next** does not move to the next part. What step 2 leaves out: the breadcrumb that names the origin, and the **Charts** kind in History (a drill is listed under **Scales**, with the chart's name in its title). Kept substitutions show as a **Version** switch on the chart, **Original** or **Reharmonized**, which the **Chord tones**, **Guitar shapes**, and Play the changes follow; the **Page** view always shows the chart as written. The step's third test, "find that try afterwards", has to be run with the owner.

Status, 2026-12-08: step 1 shipped. Part of step 3 was brought forward at the owner's request: **History** moved inside **Progress**, and **Progress** became a bubble. The tabs are **Learn** and **Charts**, not the four listed in step 3. **Sight reading** and Today's practice are not built.

**Step 3, Next (item 6). The one structural change.**
- Home becomes Today's practice. The setup form and scales move to the new **Reading**. **History** moves inside **Progress**. Tabs: Home, Reading, Charts, Progress.
- Test: start a session in one press; change the key of a piece; find yesterday's try.

**Step 4, Later (items 7 to 9). No navigation change.**
- **Play along** and **Hear the harmony** are added to the chart, and **My sheet music** to Reading.
- Test: each is found from its material without a hint.

**Step 5, Later (item 10). Phones.**
- Verify the four-tab bottom bar at 320 px, the chart's **Practise** button, and the try in both orientations on a real device.

## 8. Owner's answers (2026-12-07)

1. **History** sits inside **Progress**. Agreed.
2. The section is named **Sight reading**, and it holds scales. This replaces **Reading** in sections 3 to 7. Four destinations.
3. **Home** always goes to Home. A breadcrumb shows where you are once you go into an area, and each part of it is a way back.
4. A kept reharmonization is a version inside its chart.
5. **Guitar shapes** sits second behind **Chord tones** for every instrument, guitar included.
6. **Hear the harmony** appears in Home's Warm up as well as on a chart.
7. The app has a **Tuner** and a **Metronome**.
8. Because the tree is deep, the app has a search that reaches every screen and action, like Spotlight.

## 9. Proposed tree after the owner's answers

This tree replaces the sitemap in section 3. Four destinations plus the gear: **Home**, **Sight reading**, **Charts**, **Progress**.

Built so far (2026-12-08, owner's words): the main tabs are **Learn** (the old Home; the route stays `/`) and **Charts**. **Progress** is a round bubble at the right of the bar, before the Tuner, the Metronome and the gear, with the player's way to the next rank drawn as a ring round the rank; its address is `/progress`, with **Overview** and **History** as its two sections (`/progress/history`, `/progress/history/:id`). The old `/history` addresses redirect there. The breadcrumb is not built yet.

Status, 2026-12-09: **Play the changes** and **Reharmonize** are built as chart panels (see section 7). During a try the **Tuner** and **Metronome** icons are shown but disabled, which QA confirmed; this answers the open question about the last bullet under Tuner and metronome below. Block chords from **Reharmonize** and the Metronome never sound together (D-054).

Status, 2026-12-08: the **Tuner** and **Metronome** are built as always-visible icons in the bar (floating at the top right where a screen has no bar, and not on the setup wizard). They are not hidden during a try, which differs from the last bullet under Tuner and metronome below. **Search** is not built. The **Home** button, the breadcrumb, the **Sight reading** section, Today's practice, **Versions**, and Hear the harmony are not built.

```
Home                               always one press away, from anywhere
  Today's practice                 warm up, one piece, your current chart
  Warm up                          Match a note · next scale · Hear the harmony
  Last try                         opens its result
  Timing status                    opens Calibrate

Sight reading
  Pieces                           difficulty, key, time, tempo, length, Keep my score
    Find my difficulty
    -> loop                        Read through > Try > Results
  Scales                           choose by set and key
    -> loop                        Read through > Try > Results
  My sheet music (later)           import, list, open

Charts
  Saved charts                     Add a page · Type the chords
  One chart
    Versions                       Original · each kept reharmonization
    Views                          Chord tones (first) · Guitar shapes · Page
    Play the changes               -> loop
    Reharmonize                    pick bars, hear old and new, keep as a version
    Play along (later)
    Hear the harmony (later)

Progress
  Overview                         rank ladder, bests, common mistakes
  History                          every try: Pieces, Scales, Charts
    One try                        marks, Listen, Play this piece again -> loop

Settings (gear)                    Sound, Display, Practice, Accessibility, Data, About

In the bar, on every screen
  Search                           every screen, action, scale, chart, try, and setting
  Tuner                            opens as a panel over the screen you are on
  Metronome                        opens as a panel over the screen you are on
```

Tuner and metronome:

- They are utilities, not destinations, so the count stays at four. Each is a button in the bar, beside the gear. The **Tuner** opens as a panel over the current screen; the **Metronome** is a floating window (2026-12-08). Closing it leaves you where you were.
- **Tuner:** the note you are playing, written for your instrument, with cents flat or sharp and the tuning pitch (A = 440 by default). It builds on the pitch tracking of Match a note.
- **Metronome:** tempo, time signature, the click sound, and **Accent beat one**, with tap tempo. It uses the same click engine and sounds as a try, and it keeps running while you move between screens, for as long as its window is open. Closing the window stops it (owner, 2026-12-08). Beat one is a bell and the other beats a low dry tick, a different sound and not a louder click.
- Neither is available during a count-in or a try: the try has its own click, and the bar is hidden. A running metronome stops when a count-in starts. (2026-12-08: the icons are drawn on every screen with chrome, including the try, and are an open decision, D-040 and Open decisions 4 and 6.)
- Home's Warm up also links to **Tuner**, since tuning comes first.

Search:

- One field in the bar, opened by clicking it or with Command-K (Control-K on Windows and Linux). Type, move with the arrow keys, press Return.
- It finds destinations and screens (**Scales**, **History**), actions (**Start a try**, **Calibrate**, **Add a page**, **Open tuner**, **Start metronome at 80**), your material (a scale by name, a saved chart by title, a past try by piece or date), and settings (**Beat line**, **Tuning pitch**).
- Results are grouped as Go to, Do, Your music, and Settings, with the breadcrumb of each shown beside it, so search also teaches where things live.
- It is not available during a count-in or a try.
- On a phone it is a search button in the top bar that opens the same list full screen.

Home and the breadcrumb:

- The **Home** button sits at the left of the bar on every screen and always opens Home. It never means "back".
- Beside it, a breadcrumb appears from the second level down, for example **Charts › Autumn Leaves › Reharmonize** **Sight reading › Scales › F major**, or **Progress › History › 4 Dec, F major scale**. Each part is a link to that level. At a section's top level the bar shows only the section name.
- Inside the loop the breadcrumb starts from where you entered, for example **Charts › Autumn Leaves › Play the changes › Results**, so back returns to the chart and not to a generic place. Entered from Today's practice, it reads **Home › Today's practice › Results**.
- During the count-in and the try there is no bar and no breadcrumb: only the music, **Stop**, and the switches. The breadcrumb returns on results.
- On a narrow window or a phone the breadcrumb collapses to the parent only, as **‹ Autumn Leaves**, with **Home** still present in the tab bar.
