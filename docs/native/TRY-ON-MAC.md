# Try the native app on your Mac

Nothing in the native app has run on real speakers and a real microphone yet. Everything was tested on a simulated audio device. These steps are the first real test. They take about 15 minutes.

## 1. Get the app

Easiest: download the build that GitHub made.

1. Open the repository on GitHub, then **Actions**, then the workflow **native**.
2. Open the newest run with a green tick on branch `claude/native-tauri`.
3. Under **Artifacts**, download **sightread-macos** and unzip it.
4. Open the `.dmg` and drag **Sightread** into **Applications**.

The app is not signed, so macOS blocks it the first time. Run this once in Terminal:

```bash
xattr -dr com.apple.quarantine /Applications/Sightread.app
```

Then open Sightread from Applications. If macOS still refuses, right-click the app and choose **Open**.

If you would rather build it yourself, you need Rust and pnpm installed. In the repository folder:

```bash
git switch claude/native-tauri
```

```bash
pnpm install
```

```bash
pnpm tauri build
```

The app is then in `src-tauri/target/release/bundle/macos/`.

## 2. First run

Use the built-in speakers and microphone, in a quiet room, volume at about half.

1. Go through setup. When macOS asks for the microphone, the message should say the app listens while you play or sing and that nothing is recorded or uploaded. Choose **Allow**.
2. At **Hear you**, sing any note. A note name should appear.
3. At **Timing**, run the measurement. Write down the number it shows ("Measured: N ms"). In Chrome on your Mac this was 95 to 101 ms. The estimate for the native app is 15 to 30 ms, but that is only an estimate until you run this.
4. Choose **Calibrate again** four more times and write down each number. They should agree within 1 ms.
5. Quit the app (Cmd-Q), open it again, and check that it does not ask you to calibrate again and that Ranked is available.

## 3. One try

1. Sing the five-note scale in C, as you did in Chrome.
2. Check that the click sounds steady, the beat line moves with it, and the marks land on the notes you sang.
3. On results, press **Listen**. The instrument sound should play.

## 4. Other things to check

1. **Settings › Data › Export all data (JSON).** A save panel should open. Save the file and check it exists.
2. **Settings › Data › Delete all data**, then **Import backup** with that file. Your profile should come back.
3. Open **Credits** and click a licence link (a small window should open) and a web link (your browser should open).
4. Plug in headphones during a try. The try should stop with a message, and the app should ask for a new timing measurement for headphones.

## 5. What to send back

- The five timing numbers from step 2.
- Whether the microphone prompt appeared and what it said.
- Anything that looked or sounded wrong, with what you were doing at the time.
- **Settings › Data › Export diagnostics for recent tries**, after a try, with the microphone audio setting left off. Send the file in the chat. Do not put it in the repository.

## For a second, deeper pass

`docs/native/AUDIO-DESIGN.md` section 11 lists the measurements an engineer would take on the Mac (callback timing, clock drift, repeatability across restarts and sleep). They need Terminal and environment variables, so they are best done with help.

## Signing and the App Store (not done)

To give the app to other people without the Terminal step, or to put it on an iPhone through TestFlight, you need an Apple Developer Program membership (99 USD a year). With it the build can be signed and notarised. `docs/native/MOBILE.md` has the checklist for iPhone and Android.

## 5. Chord clips (video in the Guitar chords section)

This is the one thing that could not be tried anywhere else: the clip plays from YouTube's embedded player, and YouTube may refuse a page whose address is not an ordinary web address (the app's is `tauri://localhost` on a Mac). The app has a fallback for that. You need the internet for steps 2 to 5.

1. Open **Guitar chords**, **Type the chords instead**, type `Em7b5 A7 Cm7 F7 Fm7 Bb7 Ebmaj7` and **Add these chords**. Some chords have a small **Video** button beside the round Play button. Write down which ones.
2. Press **Video** on one. A short notice should appear ("This plays from YouTube and needs the internet...") and nothing should play. Press **Play the clip**. The notice should not come back on the next press, or after you quit and reopen the app.
3. Watch the panel for about 10 seconds and write down which of these happened:
   - **It plays inside the panel.** Check the picture and sound, that the label says "Related lesson (not checked)" (no clip has been checked yet), that **Open on YouTube** opens your browser on the video, and that **Play again** replays it.
   - **It says "This clip could not play inside the app."** and the sampled strum plays. This is the expected case if YouTube refuses the page. Check that **Open on YouTube** is now a filled button and opens your browser. If the panel showed YouTube's own error text first (for example "Error 153" or "Video unavailable"), take a screenshot.
4. Press **Close**. The panel and its picture should go. Press Play (the round button) on any chord: the strum should play and no video should start.
5. Turn Wi-Fi off and press **Video**: the panel should say "You're offline, so the video could not load" and the strum should play at once. Turn Wi-Fi on again.
6. In a clip, press **This is the right moment** (or **Wrong video**, or **Use my own link** with a YouTube address). Quit and reopen: the choice should still be there. **Settings › Data › Export all data** should include it (the file has an entry starting `chordvideos:`), and **Delete all data** should remove it.
7. In a debug build (`pnpm tauri build --debug`), right-click the page, choose **Inspect Element** and read the Console while you do steps 2 and 3. Report any line that starts with "Refused to frame" or "Content Security Policy".

Report back: the macOS version, which case happened in step 3, and anything in the Console.

### Chord clips: the loopback player page (what only your Mac can show)

What was found on Linux with the real player: a page on `tauri://localhost` sends YouTube no Referer, and the player then shows "Error 153, video player configuration error" (it also sends the message `onError` with the code 153). The app now frames a tiny page of its own, served from `http://127.0.0.1:<random port>` by the app itself, which holds only YouTube's player; YouTube then sees an http page as its parent. On Linux the player loaded inside the app and said it was ready, with no error. Whether the **picture and sound** play in the Mac's web view (WKWebView) cannot be seen anywhere else. Use a debug build (`pnpm tauri build --debug`, or `pnpm tauri dev`) so you can inspect the page; the steps above stay as they are, and these add to step 3.

1. Press **Video**, then **Play the clip**. Within about 15 seconds the panel's box should go from "Loading the clip" (and "Still loading..." after about 5 seconds) to a YouTube picture that starts playing by itself, with sound. Write down the time it took.
2. Right-click the panel, choose **Inspect Element**, and open the **Console** and **Network** tabs before you press **Play the clip**. Expected: a request to `http://127.0.0.1:<number>/player.html?v=<11 letters>...` that answers 200, then requests to `www.youtube-nocookie.com`. No line starting "Refused to frame", "Content Security Policy" or "Blocked loading mixed active content".
3. If it still does not play, read what the panel's frame shows (in Inspect Element, **Elements**, find the `iframe` with `data-testid="clip-frame"`, and look at the page inside it; the frame inside that page is YouTube's), and write down the text:
   - **"Error 153" / "Video player configuration error"**: YouTube still sees no usable Referer. Send the Network entry of `embed/<id>` (its request headers: is there a `Referer`?).
   - **Another YouTube message** such as "Video unavailable", "This video is unavailable" or "Sign in to confirm you're not a bot": the page loaded and YouTube refused that video or this connection; try **Use my own link** with another video, and report the exact text.
   - **A black or empty box and no text**, with the Network tab showing `player.html` answered 200 and `www.youtube-nocookie.com` requests: the player is there but the picture does not start; report whether there is a play button and what the Console says (autoplay rules or the `allow` list of the frame are the usual cause).
   - **No `player.html` request, or the panel says "This clip could not play inside the app" at once**: the app could not start its local page or the web view refused to frame an http address from `tauri://localhost` (the Console says "Refused to frame" or "mixed content"). Send the Console text.
   - **`player.html` answers an error (400, 404, 421)**: send the status and the address in the Network tab.
4. The panel's `data-phase` (in Elements, on the `section` with `data-testid="clip-panel"`) is `ready` once the player has said it is ready, and `failed` when the strum took over.
5. Close the panel and quit the app. The local page is only available while the app runs: nothing is left listening (in Terminal, `lsof -iTCP -sTCP:LISTEN -P | grep -i sightread` should print nothing after quitting; while the app runs it may list one `127.0.0.1` port after you pressed **Play the clip**, and none before).

Report back: the macOS version, the time to the first picture, whether sound played, and for any failure the frame's text and the Console lines.
