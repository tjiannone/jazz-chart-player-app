# Jazz Chart Player

A phone-friendly practice app for jazz lead sheets.

<img src="docs/screenshot-phone.png" width="300" alt="The app on a phone: chart with the current bar highlighted, transport, and the chord-aware keyboard">

You can:

1. **Get the chords in** by typing them, tapping them in, or pasting a screenshot of a lead sheet (Claude reads the chords from the image).
2. **Hear the changes played back** by a rhythm section (recorded upright piano and double bass, with synth drums; synth piano and bass are a switchable option) at any tempo, in a feel you pick: swing, two feel, ballad, bossa or even 8ths, with adjustable swing amount and a count-in. Each part has a volume slider and mute. Drums can follow the feel or be set to ride, brushes, hi-hat on 2 & 4, bossa, backbeat, a metronome click or off. The piano can comp in standard voicings or in **quartal** style: stacked fourths sliding through the chord's mode over heavy open fifths in the left hand.
3. **Improvise on top** with a touch keyboard that changes colour with every chord. You choose how much help it gives:
   - **Chord tones**: root, 3rd, 5th, 7th
   - **+ Extensions**: adds the 9ths, 11ths, 13ths and alterations that fit
   - **Full scale**: the scale that best fits each chord (Dorian on m7, altered on 7alt, Locrian on m7b5, and so on)
   - **All notes**: chromatic, with the chord colours still shown

   Tap the scale name to pick your own scale for a chord, for every chord with that symbol or for just one bar. The picker suggests scales for the chord first and lets you preview them. It can also build a scale on another root (for example, B♭ melodic minor over A7alt). Choose a **Piano** view (other keys locked or dimmed) or a **Pads** view that shows only the notes you can play, as big buttons for small screens.

4. **Spectate the melody.** In **Spectate** mode the lead sheet is the main view, drawn as real notation with chord symbols above the staff. While the tune plays, the melody note lights up karaoke-style, earlier notes fade, and the page scrolls along. The chord-aware keyboard underneath marks the melody key (♪) and shows what the note is against the current chord, for example "E♭5 · b7 · chord tone". You can show colour-coded degrees under every note, mute the melody to follow silently, and pick the melody's sound (sax, flute, vibes, electric piano, muted trumpet, organ…). Your own keyboard sound is selectable too.

   Spectate has two views: **Follow** (large notation that scrolls with the music) and **Full page** (the whole sheet scaled to fit the screen, like looking at the page itself).

## Layout

```
packages/core   Pure TypeScript music engine (no DOM, fully unit-tested)
  chord.ts        Chord-symbol parser (Cm7, Bb7#11, F/A, Cø, C7alt, ...)
  chart.ts        Text chart format <-> Chart model, bar timeline
  voicing.ts      Piano voicings with voice leading
  arrange.ts      Feels -> bass / piano / drum events (walking bass, comping, ride)
  improv.ts       Scale library, chord->scale suggestions, note guides per level
  melody.ts       Melody notes: pitch parsing, the m| text format, note ids
  key.ts          Keys: parsing, key signatures, in-key scale choice
  leadSheet.ts    Shared instructions + clean-up for reading lead-sheet images
apps/web        React + Vite PWA, Tone.js audio
  audio/engine.ts   Schedules arrangements, loops choruses, hosts the lead synth
  audio/sounds.ts   Selectable instrument sounds for the melody and your keyboard
  components/       ChartView, Sheet (VexFlow notation + karaoke highlight),
                    ChartInput (type / screenshot / tap), Transport,
                    ImprovPanel + ImprovKeyboard, ScalePicker
apps/server     Express API: POST /api/read-chart (lead-sheet image -> Chart JSON via Claude)
```

The `Chart` type in `packages/core/src/types.ts` is the contract between everything: every input method produces one, and the arranger and improv guide consume it.

## On your phone (no computer needed)

The web app also runs as a private claude.ai artifact. There, screenshot reading uses the viewer's own Claude access (the artifact `sample` capability), so no server or API key is needed. Build with `npm run build --workspace @jcp/web` and upload `apps/web/dist`. `apps/web/src/lib/api.ts` uses Claude in the page when it's available and falls back to the `/api` server otherwise.

### How screenshot reading works

- **Find the staves.** `apps/web/src/lib/staves.ts` locates every five-line staff with plain image processing (it follows lines slice by slice, so tilted or curled pages work).
- **One close-up per line, colour-coded.** Each line of music is cut at a bar line near its middle, the halves are stacked, and the picture is enlarged. The five staff lines are tinted red, orange, green, blue and purple. Claude then reports where each notehead sits ("on blue", "green-blue") instead of counting identical lines.
- **Theory in code.** `packages/core/src/systemRead.ts` turns positions into pitches and applies the key signature, accidentals that last the bar, ties, chords carried across empty bars, the pickup, and repeats with 1st/2nd endings.
- **In parallel.** The lines are shared between two requests that run at the same time, each reading chords and melody together.
- **Fallback.** If no staves are found (a photo at a steep angle, an app screenshot with no staff), the page is sent as an overview plus full-resolution strips and read in two passes (`leadSheet.ts`).
- **Regression test.** `packages/core/test/fixtures` holds real replies for a seven-line sheet; the tests rebuild the chart from them.

## Running it

Requires Node 22+.

```bash
npm install
cp .env.example .env      # add ANTHROPIC_API_KEY to enable screenshot reading
npm run dev               # web on :5173, API on :8787
```

Open the address Vite prints under "Network" on your phone (same Wi-Fi) to use it there. Everything except screenshot reading works without an API key.

For screenshot reading, the server needs Anthropic credentials: either `ant auth login` on your machine, or `ANTHROPIC_API_KEY` in `.env`. The key is used only on the server; the phone never sees it.

Other scripts:

```bash
npm test                  # core engine unit tests (vitest)
npm run typecheck         # all workspaces
npm run build && npm start   # production: the server also serves the built web app
```

> **iPhone tip:** Web audio is silenced by the ring/silent switch. Flip it to ring if you hear nothing.

## The text chart format

```
title: Autumn Changes
key: G minor
time: 4/4
tempo: 160
feel: swing

[A]
| Cm7 F7 | Bbmaj7 | Ebmaj7 | Am7b5 D7 |
m| G4 A4 Bb4 C5 | D5:3 r | Eb5:1.5 D5:0.5 C5:2~ | C5 r:1 A4 F#4 |
| Gm6 | % | C7 / / F7 | N.C. |
```

- `|` separates bars. Chords in a bar share its beats evenly; `/` holds the previous chord one more beat.
- `%` repeats the previous bar; `N.C.` is no chord; `[A]` starts a section.
- A line with no `|` is read as one chord per bar (`Dm7 G7 Cmaj7`), which is quick to type on a phone.
- `pickup: 1` in the header makes the first bar a pickup (anacrusis) of that many beats: a short bar before bar 1, usually `N.C.` with a few melody notes on its own line. It plays once, over the end of the count-in, and isn't part of the looped form.
- `key: Bb` or `key: G minor` sets the key. The notation shows its key signature, and chords that belong to the key are offered the key's own scale first (Am7 in C major gets natural minor; outside a key it gets Dorian).
- A line starting with `m|` is the melody for the chord line above it, bar for bar. Notes are spelled pitches (`C4` is middle C). `:beats` sets a length (`Eb5:1.5`); notes without lengths share the bar evenly. Triplets are fractions: `C5:1/3 D5:1/3 E5:1/3` is an eighth-note triplet, drawn with a bracket. `r` is a rest, a trailing `~` ties into the next note, and an empty bar has no melody. Off-beat eighths are swung in swing feels.
- Lines starting with `# ` are comments. Notes from the screenshot reader about anything it was unsure of show up there.

## Roadmap ideas

- Sampled drums (ride, hi-hat, brushes) and sampled melody instruments
- Repeat signs and 1st/2nd endings in the text format (the image reader already expands them)
- Fresh comping/walking choices on each chorus (re-seed `arrange()` per loop)
- Transpose, and practice loops over a range of bars
- Tempo ramp ("speed trainer")
- Look-ahead on the keyboard: show the next chord's tones in the last beat before a change
- Record and play back your improvisation; MIDI keyboard input (Web MIDI)
- Offline PWA (service worker) and saved chart library

## Credits

Recorded piano and double bass samples are from [VSCO-2 Community Edition](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios (CC0); the upright piano was sampled by Simon Dalzell of Ivy Audio. See `apps/web/public/samples/README.md`. Notation is drawn with [VexFlow](https://www.vexflow.com/), audio runs on [Tone.js](https://tonejs.github.io/).
