# Sightread navigation

Written 2026-12-07 (dated notes of 2026-12-08 added in sections 1, 7 and 9; decisions in `docs/product/DECISIONS.md`) against `docs/product/ROADMAP.md`. Update, 2026-12-11: the owner asked for three sections, **Learn**, **Read** and **Play**, a global instrument picker and one adaptive top-bar tool (D-057 to D-059). Section 10 is the design note and the build steps. It supersedes the four destinations of sections 3 and 9 once built; nothing in it is built yet. This is a recommendation, not a ruling. Three things here change existing rulings and need new ones before they are built: the rename of **Guitar chords** (R87), the tab list in `docs/spec/04-design.md` section 3.2, and Home's contents (R89, R90).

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

## 10. Learn, Read, Play (design note, 2026-12-11)

> Update 2026-12-12: steps 0 to 3 are built, and the middle section is named **Charts**, not **Read**. Read "Read" below as "Charts" and `/read` as `/charts`. See 10.9 at the end of this section.

Written for the engineers who build it from 2026-12-12. Sources: the owner's feedback of 2026-12-11 (D-057 to D-059), the code as it stands after that day's builds, and sections 1 to 9 above. Section 10 replaces the four destinations of sections 3 and 9 (**Home**, **Sight reading**, **Charts**, **Progress**) with three sections, and leaves the rest of section 9 as it was: **Progress** is the bubble, the **Tuner** and **Metronome** are icons, the loop is shared, and **Search** and the breadcrumb are still decided and not built.

### 10.1 What the owner said

- Three sections: **Learn**, **Read** (add a chart, read a chart) and **Play** (reharmonize, solo over changes).
- The instrument is a global picker.
- One tool in the top bar adapts to the instrument: guitar shapes, sax fingerings, voice tips. Guitar views are hidden for other instruments (built, D-060).
- Not asked, and not assumed: where **Progress**, **Tuner** and **Metronome** go, whether **Reharmonize** sits under **Play** (the owner's list says it does, the question is whether it also belongs to **Read**), and what "solo over changes" is. These are in 10.8.

### 10.2 Where each thing lives

The mapping below is the lead's reading of the owner's three lists. A line that depends on an answer in 10.8 says so.

| Today | Section | Notes |
|---|---|---|
| **Learn** at `/` (Home): difficulty, **Keep my score**, **Start**, last try, timing status | **Learn** | Unchanged except that the instrument row leaves (10.4). |
| Warm up: **Match a note**, **Play a scale** or **Sing a scale** (the scales chooser) | **Learn** | Unchanged. |
| The loop: read-through `/practice/scan`, try `/practice/play`, results `/practice/results` | None: shared | Its back link names the origin (a chart's **Play** page, **Learn**, History). Unchanged in shape. |
| **Add a page**, **Type the chords**, the saved-charts list | **Read** | "Add a chart" in the owner's words. |
| One chart: **Chord tones**, **Guitar shapes** (guitar only), **Page** views | **Read** | "Read a chart". |
| The chord list and editor, **Symbols**, **Print**, **Video** clips, the chart's title and delete | **Read** | |
| **Play all** and the single-chord play buttons, and the floating **Stop** bar | **Read** | The bar also appears in **Play** while **Reharmonize** plays. |
| **Version** switch (**Original** or **Reharmonized**) | **Read** and **Play** | One switch, shown in both. It is a property of the chart. |
| **Play the changes**: drill kind, bar range, chords of the bars, **Chord backing**, tempo, **Start** | **Play** | The drill is a try through the loop. |
| **Reharmonize**: bar range, four rules, **Hear original** and **Hear new**, **Keep** and **Remove**, key | **Play** | The owner put it under **Play**. See 10.8 question 2. |
| Solo over changes | **Play** | Does not exist beyond **Play the changes**. See 10.8 question 3. |
| **Progress** bubble: **Overview**, **History**, one try | Top bar, not a section | Unchanged. History keeps its drill entries under **Scales** (D-049) until the **Charts** kind is built. |
| **Tuner**, **Metronome** icons | Top bar, not a section | Unchanged. |
| Settings gear, **Calibrate**, Credits, Run setup again | Outside the sections | Unchanged. |
| Welcome and the setup wizard `/welcome` | Outside the sections | Unchanged. |
| Instrument choice (Home's row and the setup sheet; the wizard's Instrument step) | Global (10.4) | Home's row goes; the wizard keeps its own step. |

Naming: **Read** is also what a player does on **Learn** (sight reading). The owner's list is the authority, so the label stays, but the first test with the owner checks that nobody opens **Read** hoping to find sight reading (question 1).

### 10.3 Routes and tabs

- Tabs, in order: **Learn**, **Read**, **Play**. At the right of the bar, as today: the instrument chip (10.4), the **Progress** bubble, the tool slot (10.5), the **Tuner**, the **Metronome**, the gear. Bottom bar on phones with three tabs.
- Routes: `/` stays **Learn** (the loop's back links and about a dozen screens use it). New: `/read`, `/read/:id`, `/play`, `/play/:id`. Old: `/charts` redirects to `/read`, `/charts/:id` to `/read/:id`, and the earlier `/chords` redirects chain to the same. The redirect hook already exists in `routes.tsx`.
- `/play` is a list of the saved charts (the same list as **Read**, with the last drill and its score if there is one). `/play/:id` is one chart with only the **Play** panels. `/read/:id` is the same chart with only the reading views. Both are one component, `ChartScreen`, given a `mode` of `'read'` or `'play'`; the chart document does not change, so no storage migration and no backup change.
- `TabId` in `route-match.ts` changes from `'charts'` to `'read'` and gains `'play'`. A tab remembers its place (wayfinding rule 4), so each of **Read** and **Play** reopens the chart you left. The remembered chart view (`chartView` in `keys.ts`) stays as it is.
- A drill's results go back to `/play/:id` ("Back to chart" keeps its words and its meaning, the chart's **Play** page). Opening **Play** from **Read** is one press from the chart's header, so a player does not retype anything.
- Copy: `nav.charts` becomes `nav.read` ("Read"), and a new `nav.play` ("Play"). `Charts` as a word leaves the interface except in History's kind (**Charts**, when built).

### 10.4 The global instrument picker

- **Where it sits.** One chip in the top bar, left of the **Progress** bubble, showing the instrument's glyph and short name (**Alto sax**, **Tenor voice**). Pressing it opens the existing picker (`InstrumentPicker`, the dialog used by the setup sheet today) over the current screen. On a phone the chip is the glyph only, with the name as its label. It is not drawn on the loop, the try, the wizard or **Welcome** (those chromes have no bar), and it is disabled while audio is capturing, with the reason shown, as the output picker is.
- **What exists today.** The instrument is already one setting that every screen reads (the chart's `instrument` service follows it). The picker UI is reached only from **Learn**'s instrument row and its setup sheet, and from the wizard's step. So the work is a trigger in the bar and a removal of the row; there is no new state.
- **What changes when it changes.**
  - **Learn**: the difficulty, scales and pieces are that instrument's (per instrument, as today). A voice sees **Sing a scale** where an instrument sees **Play a scale**.
  - **Read**: chord tones are written for the instrument (an alto reads E flat names). **Guitar shapes**, the **Shapes** control, shapes and frets in the list and the strum voicings appear only for guitar (D-060). A remembered **Guitar shapes** view falls back to **Chord tones**.
  - **Play**: the drill's range and clef follow the instrument, and the chord names shown are written for it. Chord backing does not change.
  - **Top-bar tool**: see 10.5.
  - **Tuner**: note names are written for the instrument, as today.
  - **Progress** and **History**: not filtered; each try already carries its instrument.
  - Anything sounding (**Play all**, **Hear**, the Metronome) stops on the change, except the Metronome, which keeps going.
- **Before this ships.** Fix the picker's bug (Open decision 20: **Show more instruments**, then **Guitar**, saves Soprano voice). A global chip makes the bug visible on every screen. Decide Open decision 19 (guitar behind **Show more instruments**), because with guitar views guitar-only, a guitar player's whole chart experience depends on finding the card.

### 10.5 The adaptive top-bar tool

One icon, between the **Metronome** and the gear. Its glyph and name follow the instrument's family, and it opens a panel over the current screen, as the **Tuner** does. It is shown but disabled during a count-in and a try (as the **Tuner** and **Metronome** are). It is hidden, not disabled, for a family that has no content. The choice of content is one table, `family` to tool, so a new family is one entry.

| Instrument | Tool and name | What it shows | Today |
|---|---|---|---|
| Guitar (`guitar`, beta) | **Chord shapes** | A field for a chord symbol, with the current chart's chords as quick picks when a chart is open. The best shape as a diagram with its bottom and top notes, up to three other shapes, and a play button that strums each. | The pieces exist: the symbol parser, `generateVoicings`, `describeVoicing`, the chord box, the strum player and the per-chart planner. A standalone lookup for a single chord and the panel do not exist. |
| Saxophone (`sax-alto`; `sax-tenor` and `sax-bari`, beta) | **Fingerings** | A written note (chosen on a small staff or by name) and its fingering as a key diagram, with alternate fingerings where there are any. Later: show the fingering of the note you are playing, from the **Tuner**'s pitch. | Nothing. There is no fingering data, no key diagram, and no note chooser. The written range and the transposition of each sax are in `config/instruments.json`. |
| Voice (six voices) | **Voice tips** | A few short cards: breath, posture, vowel shape, warming up, finding your starting pitch. Text only in the first version. | Nothing as content. Near it: **Match a note**, **Sing a scale**, the range card and the starting pitch. |
| Every other instrument | None | The slot is hidden. | Nothing needed. |

What must be built, in short: the slot and its `family` table; the **Chord shapes** lookup; sax fingering data with its diagram; the voice tips text. The sax data is the largest and most error-prone part: a wrong fingering is a wrong lesson. Put the data in `config/`, add a test that every written note in an instrument's range has an entry, and have the owner (who plays alto) check the alto's before it ships.

The backlog item **Instrument tips per exercise, with small animations** (D-077, `ROADMAP.md` B1) will reuse this tool's panel and its per-family content, so keep the content as data and not as strings in components.

### 10.6 Migration steps

Each step ships on its own, leaves the app working, and has a test the owner can run. Sizes follow `ESTIMATES.md`: thousands of tokens, raw, before the 35 percent overhead, with the tier. For scale, the four builds of 2026-12-11 cost 273 to 419 each. Estimates are plus or minus a third.

| Step | What changes | What does not | Size | Tier | Test with the owner |
|---|---|---|---|---|---|
| 0 | Fix the instrument dialog (Open decision 20) and add the test that was missing. | Everything else. | 40 to 80 | small | Show more instruments, pick Guitar, Done: the instrument is Guitar. |
| 1 | Global instrument picker: the chip in the bar, the existing dialog from it, Learn's row removed, anything sounding stops on a change. | The wizard's Instrument step, the setting, the per-instrument state. | 180 to 390 | mid | Change the instrument from Read and from Learn; the chart's tones and Learn's difficulty follow, and Guitar shapes appears only for guitar. |
| 2 | Three tabs and routes: **Read** (the old Charts, renamed), **Play** (a chart list that opens a chart), **Learn** as is. Redirects from `/charts`. Tab memory. At this step both `/read/:id` and `/play/:id` show the whole chart screen, so nothing is lost. | The chart screen's contents. | 300 to 600 | mid | Open a chart from Read and from Play; both reach it; reload on the old `/charts` link; each tab reopens the chart you left. Risk: about 30 files and specs name `/charts`. |
| 3 | Split the chart screen by `mode`: **Read** has the views, list, editor, **Symbols**, **Print**, **Play all**; **Play** has **Play the changes**, **Reharmonize**, the version switch, tempo and the floating bar. A drill returns to `/play/:id`. | The panels' behaviour, the chart document, History. | 350 to 700 | mid | Add a chart in Read; open Play and hear a reharmonization; start a drill and land back on Play; Read has no drill or substitution buttons. |
| 4 | The tool slot and its `family` table, with **Chord shapes** for guitar. Hidden for every other family. | The guitar views in a chart. | 270 to 560 | mid | As a guitar player type Dbmaj7 and strum a shape; as an alto player see no tool. |
| 5 | **Voice tips** panel with the first text cards. | Everything else. | 100 to 200, plus owner review of the text | small | As a voice, open the tool and say whether the tips are things you would use. |
| 6 | **Fingerings** for saxophone: data for the alto first, diagram, note chooser, the test over the range. Tenor and baritone after the alto is checked. | Tuner. | 400 to 800 | top for the data, mid for the panel | Pick ten notes on your alto and say which fingerings are wrong. |
| 7 | Solo over changes (Play). Not sized until 10.8 question 3 is answered. If it is a looped backing with the chart's chords and no marks (roadmap item 7), it is large. | | 1,000 to 2,000 (roadmap item 7) | top | |

Steps 0 to 3 are the structure and cost about 870 to 1,770 raw, roughly 1.2 to 2.4 million with overhead: one to two days at the 2,000,000 daily budget. Steps 4 to 6 are independent of each other and can run in any order once step 2 is in. Do step 0 first because it is small and the bug is live today.

Notes for the build:

- Steps 2 and 3 are separate on purpose. Step 2 is mostly route tables, copy and specs; step 3 is a refactor of one large file. If they are one change, a failing spec could be either.
- Changing the name **Charts** touches `src/ui/copy`, `routes.tsx`, `route-match.ts`, the chart tests, the e2e specs and `docs/qa/OWNER-REQUESTS.md`. Make the rename in one pass, then typecheck and the copy check before any test run (the rule in `ESTIMATES.md`).
- Do not change the stored chart document, `chartView`, `chartTempo:` or any backup key in these steps.
- The QA rule of 2026-12-11 (D-056) applies from step 1: the chip, the tool slot and the floating bar must not overlap content at 1024 px, in the narrow bar, and on a phone.

### 10.7 What this supersedes and what it leaves

- Supersedes: D-008 (four destinations, **Sight reading**), D-028 (tabs **Learn** and **Charts**), the name **Charts** (D-019), and the sitemaps in sections 3 and 9 for the top level.
- Leaves: D-007 and D-029 (**Progress** bubble with **History**), D-021 and D-022 (**Tuner** and **Metronome** icons), D-010 (a kept reharmonization is a version inside its chart), D-009 (the breadcrumb, not built) and D-014 (**Search**, not built), though both are re-scoped by a shallower tree (Open decision 7).
- The shared loop (section 4) is unchanged. Its entry points become: **Learn** (Start, scales, Today's practice), **Play** (a drill from a chart), and **Progress** (Play this piece again).

### 10.8 Open questions for the owner

1. **The name Read.** Learn holds sight reading, and **Read** holds charts. Is **Read** the word you want, or does it invite the wrong click? (Alternatives: **Charts**, which is today's name, or **Chords**.)
2. **Is Reharmonize under Play only?** Your list puts it there. Hearing the original and the new chords is listening, and keeping a substitution changes the chart, which is **Read**'s material. Should the kept version also show in **Read** (it does: the version switch), and should **Reharmonize** also be reachable from a chart in **Read**?
3. **What is "solo over changes" beyond Play the changes?** Today's drills play roots, chord tones and guide tones at a tempo with chord backing. Which is meant: (a) a rename of that; (b) free playing over a looped backing of the chart's chords at your tempo, not marked (roadmap item 7); (c) the same marked, with headphones only (roadmap decision 5); or (d) a help that shows, for each chord, scales and notes that fit? Lead's guess is (b), because the backing exists since 2026-12-11 and no marking is needed.
4. **Where do Progress, Tuner and Metronome sit?** Lead's proposal: unchanged, in the bar at the right (D-021, D-029), with the instrument chip and the adaptive tool beside them. The alternative is a fourth section for **Progress**.
5. **Does Learn keep Today's practice (item 6)?** Its three rows were a warm up, a piece and your current chart. With charts in two sections, what does "current chart" open: **Read** or **Play**?
6. **Instruments with no tool.** Hide the slot (the proposal), or show something for every instrument, such as the range card and the **Tuner**? And which instruments after sax, guitar and voice want fingerings first (flute, clarinet, trumpet)?
7. **Voice tips.** Is text enough to start with, and who sets the content? The lead can draft and you edit.
8. **Where the instrument chip sits.** Left of the **Progress** bubble (proposal), or on the left beside the brand?
9. **Guitar in the picker.** Move it out of **Show more instruments** (Open decision 19)?
10. **Learn's name for scales and sight reading.** With **Sight reading** no longer a section (D-008 superseded), is "Learn" enough as the one name for scales, pieces and warm up?
11. **Breadcrumb and Search.** Are they still wanted before item 6, with only three sections?

### 10.9 Status note, 2026-12-12 (steps 0 to 3 built; the owner's rulings applied)

The owner answered the open questions on the evening of 2026-12-11 (D-089 to D-098) and two engineers built steps 0 to 3 against the answers. Where this note and 10.1 to 10.8 differ, this note wins.

**Built.**

| Step | State |
|---|---|
| 0, the instrument dialog bug | Built. A chosen instrument stays chosen; the chip test covers Guitar then **Done** (D-094). |
| 1, the global instrument chip | Built, on the left of the bar (D-092), with the dialog behind it. Learn's own instrument row stays for now (D-101, open). Anything sounding stops on a change. |
| 2, three tabs and routes | Built: **Learn**, **Charts**, **Play**; `/charts`, `/charts/:id`, `/play`, `/play/:id`. The `/chords` redirect still lands on `/charts`. Tab memory is not built (D-105). |
| 3, the chart screen split | Built as `ChartScreen` with a `mode` of `charts` or `play`. **Charts** has the views, list, editor, **Symbols**, **Print**, **Play all** and a clear **Play over this chart** link. **Play** has **Play the changes**, **Reharmonize**, the **Version** switch and the floating **Stop** bar. A drill returns to `/play/:id`. |

**Changed from the plan.**

- The middle section is **Charts**, not **Read** (D-089). Everything above that says `/read`, `nav.read` or **Read** means **Charts**, `/charts`, "Charts". The route and copy rename in 10.3 was not needed, so about 30 files kept their `/charts` links. Open questions 1, 2, 4, 8 and 9 of 10.8 are answered (D-089, D-090, D-092, D-094).
- The chip is on the left, not beside the **Progress** bubble; **Progress**, the **Tuner**, the **Metronome** and the gear are at the right (D-092). The tabs are no longer centred (D-102).
- **Reharmonize** is under **Play** only (D-090); the kept version still shows in **Charts** through the **Version** switch (D-103).
- "Solo over changes" is in **Play**; the lead's reading is that **Play the changes** is that feature, with no free-playing mode for now (D-091, to be confirmed).
- Guitar is listed without **Show more instruments** and keeps its **Beta** badge (D-094, D-099).
- On a narrow screen the **Metronome** is a strip in the page flow (D-106), which the plan had as a floating window.

**What remains.**

| Item | Size (thousands of tokens, raw) | Notes |
|---|---|---|
| Tool slot and `family` table, with **Chord shapes** for guitar (step 4) | 270 to 560 | Mid. Slot between the **Metronome** and the gear. The owner has not ruled on the slot's place now that the chip is on the left. |
| **Voice tips** (step 5) | 100 to 200, plus owner review of the text | Small. Text cards only. |
| **Fingerings** for saxophone (step 6) | 400 to 800 | Top for the data. The owner checks the alto's before it ships. |
| Tab memory per section (D-105) | 60 to 120 | Small. Each tab reopens the chart you left. |
| "Solo over changes" beyond drills (step 7) | 1,000 to 2,000 | Top. Not started; D-091 says there is no separate mode for now, so this stays off the list unless the owner says otherwise. |
| The chip on read-through, results and **Match a note** (D-100) | 40 to 80 | Small, if the owner wants it. |

Sizes are plus or minus a third, as in 10.6. The overlap rule (D-056) is now in `docs/qa/README.md`; a general overlap test is not written.
