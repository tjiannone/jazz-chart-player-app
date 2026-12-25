# Jazz Chart Player

A phone-first practice app for jazz lead sheets. Load a screenshot of a lead sheet, or type the changes, and a rhythm section plays the tune in the feel and tempo you choose. The sheet follows along note by note, and a keyboard shows what every note is against the chord of the moment.

It is a web app that runs entirely on your device: no account, no server, no AI service. Put on a phone's Home Screen it is an app of its own and works with no connection.

<p>
  <img src="docs/practice.png" width="250" alt="Practice: the chord chart with the playing bar lit, and a keyboard coloured for the current chord">
  <img src="docs/spectate.png" width="250" alt="Spectate: the lead sheet in notation with the sounding note lit, degrees under the notes, and the keyboard below">
  <img src="docs/shorts.png" width="250" alt="A frame of a video made for YouTube Shorts: title, the whole sheet, and the keyboard">
</p>

<sub>Practice · Spectate · a frame of a Shorts video</sub>

## What it does

- **Reads lead sheets.** Paste one or more screenshots and get an editable chart with chords and melody, read on the device itself. Or type the chords, or tap them in.
- **Plays the changes.** Piano, bass and drums in ten feels (swing, bebop, hard bop, Charleston, four to the bar, modal, two feel, ballad, bossa, even 8ths), at any tempo. Each player's style can be set on its own, the piano has five voicing styles with voice leading, and the whole band can turn chiptune or lo-fi.
- **Shows the harmony as you play.** A touch keyboard recolours with every chord: chord tones, extensions, the fitting scale, or a scale you choose. On the sheet, tonic and dominant chords are set in typefaces of their own.
- **Follows the melody.** Spectate mode draws the tune as real notation and lights each note as it sounds, with its degree against the chord underneath. Tap a note to correct it.
- **Plays the tune like a player.** Held notes get vibrato late in the note, and the chiptune band's lead is a saxophone built from plain waves and phrased like a bebop horn.
- **Keeps your tunes and settings** on the device.
- **Makes YouTube Shorts.** A stage laid out clear of YouTube's overlays, and a Save video button that records exactly one chorus so the Short loops in time.

## In more detail

### Getting a chart in

Type the chords, tap them in, or paste a screenshot of a lead sheet (see [How screenshot reading works](#how-screenshot-reading-works) for what it can and cannot read). A tune that runs over several pages is read as one chart: add the pages in order; they can be reordered and removed, and a page added later is taken in by loading again. What comes out is a first draft, saved in Tunes: any note can be corrected by tapping it in Spectate, and any chord in the text.

### The band

A rhythm section plays the changes: recorded upright piano and double bass with synth drums (synth piano and bass are a switchable option), at any tempo, with adjustable swing and a count-in. Each part has a volume slider and a mute.

**Feels.** Swing; **bebop** (fast and light: short off-beat stabs, the bass drum dropping bombs); **hard bop** (heavier and bluesier: strong 2 and 4, a rim click on 4, piano figures stated and repeated like riffs); **Charleston** (beat 1 and the "and" of 2 on every bar); **four to the bar** (a chord on every beat over a strong walking bass, as in the Oscar Peterson trio); **modal** (bass pedal and ostinato, rolling triplet drums with three-against-four accents, hammered piano, as in the Coltrane quartet); two feel, ballad, bossa and even 8ths.

**A style for each player.** A feel sets all three players, and each can leave it: the piano's rhythm, the bass line and the drum pattern have their own menus, which start on "Auto (follows the feel)". Each player makes their own random choices, so changing one leaves the other two playing exactly what they were. Drums can also be set to brushes, hi-hat on 2 & 4, a metronome click or off.

**Drum fills into resolutions.** At the end of a chord acting as a dominant (a V going to its I, or a tritone substitute) the drums lean into the resolution, played out so that it carries over the band. A passing resolution gets a stroke or two on the snare or bass drum, most of the time and never two bars running. The cadences the form turns on (into a section, the top of the form, an eight-bar phrase, or the tonic of the key) get a short fill on the snare, landing on the bass drum and the ride, in the pattern's own language: swung strokes or triplets, sixteenths in the straight feels, a brush sweep in a ballad. A fill uses only the drums the pattern is played on (no toms, no crash), and only the strokes of a fill are made louder. It can be switched off.

**Piano voicings.** Five comping styles: **standard** voicings; **quartal** (stacked fourths sliding through the chord's mode over heavy open fifths in the left hand); **shell** (the 3rd and the 7th only); **shell + extensions** (3rd and 7th with a colour tone: the tension the symbol names, or else whichever of the two that fit best leads most smoothly); and **rootless** (3rd, 7th and the extensions that fit the chord in the tune's key, in four voices, with no root and no fifth). Apart from quartal, which moves in parallel by design, every style is voiced for the whole chorus at once: the inversion of each chord is chosen so that the total movement of the voices is the least possible, counting the turn from the last chord back to the first, so a 7th falls by step to the next 3rd and a 3rd is held as the next 7th.

**Vibes.** A switch changes the whole band: **Default** (the jazz group above), **Chiptune** (square-wave chords, triangle bass, noise-channel drums, no reverb; the chords are struck whole as three-note voicings, the 3rd, the 7th and one colour, so the harmony stays clear in a sound that buzzy) or **Lo-fi** (warbling tape piano, soft bass, muffled drums and vinyl crackle, with a slider each for the tape warble and the vinyl noise). Each vibe brings matching melody and keyboard sounds and remembers the ones you pick.

### The keyboard

Improvise on top with a touch keyboard that changes colour with every chord. You choose how much help it gives:

- **Chord tones**: root, 3rd, 5th, 7th
- **+ Extensions**: adds the 9ths, 11ths, 13ths and alterations that fit
- **Full scale**: the scale that best fits each chord (Dorian on m7, altered on 7alt, Locrian on m7b5, and so on)
- **All notes**: chromatic, with the chord colours still shown

Tap the scale name to pick your own scale for a chord, for every chord with that symbol or for just one bar. The picker suggests scales for the chord first and lets you preview them. It can also build a scale on another root (for example, B♭ melodic minor over A7alt). Choose a **Piano** view (other keys locked or dimmed) or a **Pads** view that shows only the notes you can play, as big buttons for small screens.

### The sheet

In **Spectate** mode the lead sheet is the main view, drawn as real notation with chord symbols above the staff. While the tune plays, the melody note lights up karaoke-style, earlier notes fade, and the page scrolls along. The chord-aware keyboard underneath marks the melody key (♪) and shows what the note is against the current chord, for example "E♭5 · b7 · chord tone". You can mute the melody to follow silently.

- **Two views.** **Follow** (large notation that scrolls with the music) and **Full page** (the whole sheet scaled to fit the screen, like looking at the page itself). Each line carries the number of its first bar, small, over the clef.
- **Degrees under the notes.** Colour-coded, and set like words under a tune: on one level line beneath each staff, below the lowest stem or beam, dropping to a second line where two would touch, so they never sit on the notes or on each other.
- **Laid out to be read.** Bars are as wide as their contents call for, and a line too crowded to read (four bars solid with eighth notes, or bars of sixteenths) is cut in two. Notes are beamed within the beat and never across a rest. What has been played on a line stays faded until the line is done, through rests and the gaps between notes.
- **Tap any note to correct it.** The keyboard gives way to a small editor with step up/down (following the key signature), sharp/flat, octave, length, rest, tie, add, delete and undo, and each change is heard and drawn at once. An empty bar can be tapped to write a note there.

**A written bass line.** Some tunes come with a bass figure that is part of the tune. Where a chart has one, every line of the sheet gets a small bass-clef staff under the melody, set together with it so that notes sounding together stand one above the other; the bass plays what is written in those bars and walks on its own in the rest; and the keyboard becomes two, the melody's over the bass's, each showing the note sounding. It is the same in a Shorts video. The screenshot reader reads a staff in bass clef as the bass part of the line above it (tested on replies and measurements made for the purpose, not yet on a real page); in the text format it is a `b|` line. With degrees shown, each bass note's degree against its chord is written under the bass staff, as the melody's are under its own (over a bar with no chord, against the chord the bass line spells out). Bass notes cannot yet be corrected by tapping: edit the `b|` line.

**Which part the keyboard shows.** Three switches by the keyboard, *Melody*, *Keys* and *Bass*, choose whose notes are marked on it as they sound: the melody note, the chords the piano is comping (every note of each voicing), or the bass note. Each part switched on gets a keyboard of its own, in its own register, one under another; with one switched on there is one keyboard, so "Keys" alone shows the comping in place of the melody. The melody alone is the default, with the bass added of its own accord for a tune with a written bass line. On the comping's and the bass's keyboards a sounding key always carries its degree, since those parts go outside the notes a level offers. A chord of the comping stays marked for at least a third of a second, a stab being over before the eye has it. The switches are on the Shorts stage too, and a saved video shows the same keyboards.

**A bass figure that carries on.** Where the page says the bass continues its figure ("bass continues simile, follow changes"), it does: the written bars' shortest repeating stretch goes on under the tune, bar after bar, on each chord's root, with that chord's third, fifth and seventh, up or down to whichever octave keeps it in a bass's range near where it is written. In a bar of two chords it starts again with each; a last note tied over the bar line lands on the next chord's root. The sheet shows it written out on the bass staff. Over bars with no chord, the bass keyboard is coloured for the chord the figure itself spells out, and the key of the sounding bass note always carries its degree. The reader is asked for the direction on the page, and takes it however it is reported (the word, or the page's own words); in the text format it is `b| simile`. A tune with a written bass line also has a **Bass sim.** switch beside the sheet's other options, which shows whether the direction is set and sets or clears it with a tap.

**Tonic and dominant chords are set in typefaces of their own.** Every chord symbol is black; a chord at rest (tonic) is set in an upright serif, a chord pulling towards a resolution (dominant) in the italic, and every other chord keeps the plain face. The chart is read the way a player reads it: a dominant seventh that resolves (down a fifth, or down a semitone as a tritone substitute) or that follows its own ii is a dominant wherever it stands; chords of the key otherwise take the function of their degree; a chord outside the key that a dominant resolves into is a new, local tonic and what follows is read in that key; in a blues, I7 is home. Only typefaces a phone or computer already carries are used, so the marking goes into a video as it is on screen. The settings offer other pairs of faces (a slab or a typewriter face for the tonic), and the marking can be switched off there or in the sheet's tools.

### The melody's voice

The melody's sound can be chosen (sax, flute, vibes, electric piano, muted trumpet, organ and more), and so can your own keyboard's.

**Held notes are sung, not just sustained.** A note is played straight at first and, if it lasts, a vibrato opens out and widens towards its end: later and wider on long notes, more on the last note of a phrase than on one that leads to the next, slower in a ballad and quicker and narrower at speed, and none at all on a note too short for it to go round a few times (under about 0.7 seconds; a half note at a fast tempo is played straight). How wide depends on the sound (a sax more than a flute; struck sounds such as vibes, bells and electric pianos have none). A key you hold on your own keyboard does the same.

**The melody is always one voice.** The sax and the two synth leads are a pair of oscillators tuned a few cents apart when you play them yourself, which is two instruments in unison, and a single oscillator when they play the tune, where a pair is heard as the melody being doubled.

**A horn for the chiptune band.** Its melody is an **8-bit bop sax**: a saxophone made of a pulse, a sawtooth, a square and a triangle wave. It aims to sound well and be played simply and cleanly: in tune, even from note to note, each phrase one breath.

- *How the line is played* (`hornPhrasing`). A phrase runs from one breath to the next. Its first note is tongued; inside it the notes are slurred, the sound going on while the pitch moves. A repeated note has to be tongued, and a wide leap or the note after a held one is touched lightly. At an easy tempo the off-beat eighths of a run get the lightest of tongues, which is where a jazz line's lilt comes from; at speed the run is slurred throughout. The line is a little louder as it climbs and the top of a phrase is leaned on slightly, all within about a decibel and a half. Every note lasts as long as it is written.
- *The instrument* (`chipSax`). One note at a time. The four waves are built from harmonics that all add, so the second to fifth harmonics are nearly as strong as the fundamental, as a saxophone's are, and there is no digital fizz. Three gentle fixed resonances sit where a saxophone's are, and each note's loudness is trimmed so that the whole range is level to the ear (within about half a decibel, measured A-weighted). A tongued note comes in softly with a faint puff of air. Vibrato follows the same rule as every other sound: only late in a properly long note. It stands in a little room and sits a hair behind the beat.

An earlier version tried much harder to be expressive (accents, ghosted notes, flicks, falls, clipped endings, a sinking pitch) and sounded erratic for it. What is left is what could be measured to come out clean.

It can be chosen as the melody sound in any vibe, and as the keyboard's sound, where a second key slurs from the first.

**A recorded clarinet and oboe.** Two of the melody sounds are recordings, not synths: a clarinet and an oboe, from the same public-domain library as the piano and the bass. Each is a set of held notes, one every major third, with a loop marked in it so that a note lasts as long as it is written; the notes between are the nearest recording re-pitched. The originals are slow orchestral long notes, so they were prepared for a tune: each begins where the note has found its voice and is held at one level and on one pitch from there (some players start a note several cents flat), and all are brought to the same loudness. In a line, a note that follows straight on from another is slurred into; a note after a breath, or the same note again, is tongued. A held note is given a little vibrato after a straight start, as the other sounds are. Measured on a 48-note test line: no note stops early, tuning within about 2 cents, and an 8-second note holds its level within half a decibel with no join to be heard at the loop. The recordings (about 1.4 MB an instrument) are fetched the first time the instrument is chosen; a plain synth stands in until they arrive. They can be the keyboard's sound too.

### Tunes and settings

The **Tunes** button lists saved charts. A tune read from a screenshot is saved by itself; any other chart can be saved with one tap, and changes to an open tune (notes, text, tempo, feel) are saved as you make them.

Tunes and settings (the mix, mutes, vibe, piano style, sounds, keyboard set-up) are kept in the browser's storage on the device, and nowhere else. To move a tune to another device, copy its text from *Edit* and paste it there. Removing the app from a phone's Home Screen can remove what it kept.

When the page is closed, or on a phone put out of sight, the music stops and the output is shut within a few thousandths of a second, so nothing is left sounding as the page goes.

### Shorts

**Shorts** opens a bare stage for a vertical video: only the tune's title, the sheet and the chord-aware keyboard. The layout follows how YouTube actually shows a Short: it keeps the middle 9:16 of the picture and enlarges it to fill the screen above its navigation bar, which on a tall phone cuts about 5% off each side, and it draws a top bar, a column of buttons and a caption over the rest. The sheet shows whole lines: by default four bars a line, like a page, with the playing line second from the top; or two bars a line with larger notes. The panel shows the mix that is about to be recorded.

**Save video** makes the file directly: the stage is drawn on a 1080×1920 canvas and recorded with the sound (MP4 where the browser can encode H.264, otherwise WebM). The video is exactly one chorus, recorded with the band already going round, so the last frame and the last sound run straight into the first and the Short loops in time. A tune with a pickup starts on the pickup, and so stops where the pickup comes round again, just short of the last bar line.

To record the screen yourself instead, tap Start: the controls disappear, the tune plays once with no count-in, and a tap on the sheet stops it. A guide can show where YouTube's cuts and overlays will fall.

## Layout

```
packages/core   Pure TypeScript music engine (no DOM, fully unit-tested)
  chord.ts        Chord-symbol parser (Cm7, Bb7#11, F/A, Cø, C7alt, ...)
  chart.ts        Text chart format <-> Chart model, bar timeline
  voicing.ts      The notes of a full comping chord, and its inversions
  guideVoicing.ts Shell, shell + extensions and rootless voicings; voice leading over a whole chorus
  arrange.ts      Feels -> bass / piano / drum events (walking bass, comping, patterns, fills)
  function.ts     What each chord is doing in the harmony: tonic, subdominant, dominant
  improv.ts       Scale library, chord->scale suggestions, note guides per level
  melody.ts       Melody notes: pitch parsing, the m| text format, note ids
  vibrato.ts      When a held note gets vibrato, and how much
  hornPhrasing.ts How a bebop horn plays a line: tongue, slur, accent, ghost, bend
  key.ts          Keys: parsing, key signatures, in-key scale choice
  leadSheet.ts    What a reading of a sheet comes to; tidying the ways chords are spelled
  systemRead.ts   From a page as read (positions, signs, lengths, chord symbols) to a chart
  edit.ts         Corrections to one melody note (step, semitone, length, rest, add, delete)
apps/web        React + Vite PWA, Tone.js audio
  audio/engine.ts   Schedules arrangements, loops choruses, hosts the lead synth
  audio/kits.ts     The backing band for each vibe (default, chiptune, lo-fi)
  audio/sounds.ts   Selectable instrument sounds for the melody and your keyboard
  audio/chipSax.ts  The 8-bit bop sax: a horn built from four plain waves, played note by note
  audio/winds.ts    The recorded clarinet and oboe: looped held notes, slurred within a line
  lib/image.ts      A picture of a page, made ready and read
  lib/staves.ts, lib/noteheads.ts   Finding the staves and measuring the noteheads in a picture
  lib/reader/       The rest of the reading: rhythm.ts (stems, flags, beams, dots, rests, bar fitting),
                    signs.ts (clef, key signature, accidentals), text.ts + glyphs.ts + chords.ts (chord symbols)
  lib/settings.ts   Settings, kept in the browser
  lib/library.ts    Saved tunes, kept in the browser
  service-worker.js Keeps the app on the phone for use with no connection (built into sw.js)
  lib/stageVideo.ts Draws the Shorts stage on a canvas and records it to a video file
  components/       ChartView, Sheet (VexFlow notation + karaoke highlight), NoteEditor,
                    ChartInput (type / screenshots / tap), Transport, TunesSheet,
                    ImprovPanel + ImprovKeyboard, ScalePicker, ShortsStage + ShortsVideo
tools/reader    The reader's test bench (bench.cjs) and the tool that teaches it its letters (glyphs.cjs)
tools/winds     How the recorded clarinet and oboe were prepared
```

The `Chart` type in `packages/core/src/types.ts` is the contract between everything: every input method produces one, and the arranger and improv guide consume it.

## On your phone, as an app of its own

Opened at an ordinary web address, the app can be added to a phone's Home Screen, where it has its own icon, opens full screen, and goes on working with no connection.

**Putting it up (once).** This repository carries a workflow (`.github/workflows/pages.yml`) that builds the app and serves it with GitHub Pages on every push to `main` of a public copy. Turn Pages on in the repository's settings: *Settings → Pages → Source: GitHub Actions*; then push, or run the workflow by hand from the *Actions* tab. The app is then at `https://<your-name>.github.io/<repository>/`. Any static host does as well: build with `npm run build` and serve `apps/web/dist` (all paths in it are relative, so a sub-folder is fine; it must be HTTPS).

**On the phone.** Open the address in Safari, tap *Share*, then *Add to Home Screen* (in Chrome on Android: the menu, then *Install app*). After the first visit the app is kept on the phone: the page and its code at once, the recorded piano and bass as soon as they have been fetched, the clarinet and oboe the first time each is chosen. From then on it opens and plays with no connection; when there is one, it picks up a newer version by itself.

**Nothing leaves the device.** The app makes no requests except for its own files. Screenshots are read in the page; tunes and settings are kept in the browser's storage.

**Saving a Shorts video** goes through the phone's share sheet (*Save Video* puts it in Photos).

## How screenshot reading works

A picture of a lead sheet is read by plain image processing in the page (`apps/web/src/lib`), with no model behind it and no connection needed. A page takes about half a second. It is a careful reader of clean print and a poor one of anything else: see [What to expect](#what-to-expect).

1. **Find the staves** (`staves.ts`). Every five-line staff is located slice by slice across the page, so a tilted or curled page still works. A staff with no clef and not one bar line is left out: hand-written fake books draw an empty staff behind the title.
2. **Measure the noteheads** (`noteheads.ts`). Solid heads are the only ink thick enough to survive eroding away everything thinner than a beam; hollow heads are small pockets of paper enclosed by ink. Each head's height is read against the staff lines at that spot, and ledger lines place the notes outside the staff.
3. **Read the start of each line** (`reader/signs.ts`): the clef (a bass-clef line is a bass part for the line above it), the key signature, and where the time signature ends and the music begins.
4. **Read the rhythm** (`reader/rhythm.ts`). With the staff lines taken out, each note's stem is followed to its tip, where flags and beams are counted; dots, rests and the signs in front of notes are told by their build. Each bar is then fitted to the length bars have on that page: where the first reading does not add up, the likeliest other reading of each note is tried (an eighth for a quarter, three beamed eighths as a triplet), and what still does not fit is flagged.
5. **Read the chord symbols** (`reader/text.ts`, `glyphs.ts`, `chords.ts`). The marks above each staff are gathered into words. Each glyph is reduced to a small grid and compared with the same grid of every character a chord symbol is written with, as drawn in two dozen typefaces and jazz hands (`glyphData.ts`). Letters that have run together are cut at their waists every way that could make letters. A word is a chord if its glyphs' likeliest characters spell one (`parseChord`); anything else (a tempo, a title, a triplet's 3) is left out. Each chord is placed on the beat of the note it stands over.
6. **Put it together** (`packages/core/src/systemRead.ts`): positions to pitches, the key signature, accidentals that last the bar, chords carried across bars with none written, a pickup. Anything doubtful is listed at the top of the chart.

### What to expect

Measured with `tools/reader/bench.cjs`: tunes made up at random (16 bars, one or two chords a bar, accidentals, rests), drawn by the app's own sheet view, pictured, read back, and compared bar by bar.

| The page | Bars whose melody came out wholly right | Key right | Chords right |
|---|---|---|---|
| Engraved, quarters and halves | 99.0% | 12 of 12 | 98.4% |
| Engraved, with eighths and dotted notes | 99.0% | 11 of 12 | 99.2% |
| Engraved, with triplets and sixteenths too | 94.3% | 12 of 12 | 92.4% |
| Handwritten-style music font, eighths and dotted notes | 89.1% | 9 of 12 | 98.3% |
| Handwritten-style music font, triplets and sixteenths too | 84.9% | 10 of 12 | 97.6% |
| Engraved, a small picture (800 pixels wide) | 76.0% | 11 of 12 | 95.0% |

(192 bars a row, the page 1280 pixels wide unless said; the music fonts are Bravura and Petaluma.) And the chord symbols in other lettering, over engraved music, 128 bars a row:

| Chord symbols written | Chords right |
|---|---|
| In a serif typeface, plain (`Bbmaj7`, `Em7b5`) | 100% |
| In Petaluma Script, as `B♭MA7`, `F♯MI7` | 100% |
| In Petaluma Script, as `B♭Δ7`, `C-7`, `Eø7` | 95.0% |
| In MuseJazz Text, plain | 97.5% |
| In MuseJazz Text, as `B♭MA7`, `F♯MI7` | 88.1% |

Those are clean, straight, sharp pictures of the app's own engraving, which is the best case there is. On real pages expect less, and on some much less:

- **Print from a notation program** (a PDF, a MuseScore or iReal-style screenshot): what it is built for. The usual slips are an accidental missed, an eighth read as a quarter, a chord's extension misread.
- **Handwritten-style music fonts and jazz chord fonts**: noticeably less sure, as the table shows; heavy lettering whose characters touch is the hard part. A typeface it has never seen may read poorly: two unfamiliar handwriting faces tried during development came out at 81% and at 24–28% of chords right.
- **Real handwriting, photos of paper, scans of old fake books**: do not expect a usable chart. On a photographed page of a published fake book in a hand-lettered font, with a piano part on two staves, it found the key, the bass line and some of the chords, and little of the rhythm.
- **Not read at all**: ties, repeat signs and endings, section letters, the title, the figures of the time signature (a bar's length is taken from what the bars add up to, four beats unless most say otherwise), chords with several notes on one stem (one note is taken), lyrics, anything but treble and bass clef.

So: treat what it loads as a first draft. The chart is ordinary text, any chord can be fixed by typing, and in Spectate a tap on a note opens it for correction.

**Teaching it more letters.** `tools/reader/glyphs.cjs` draws the characters in whatever fonts it is given and rewrites `glyphData.ts`; a typeface that reads badly usually reads well once it is among them.

## Running it

Requires Node 22+.

```bash
npm install
npm run dev               # the app on :5173
```

Open the address Vite prints under "Network" on your phone (same Wi-Fi) to use it there.

Other scripts:

```bash
npm test                  # core engine unit tests (vitest)
npm run typecheck         # all workspaces
npm run build             # the app, built into apps/web/dist
npm run preview           # serve the built app
node tools/reader/bench.cjs bravura 12   # the screenshot reader against tunes it has the answers to (needs Playwright; see the file)
```

> **iPhone:** a web page's sound is normally muted by the ring/silent switch. The app asks the system to treat its sound as media playback instead (`audio/session.ts`), so it should play in silent mode too. If you hear nothing, check the switch and the volume first.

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
- A line starting with `b|` (or `bass:`) is a written bass line for the chord line above it, in the same notation as the melody, at the pitches written on a bass staff (`D3`, `A2`). The bass plays it in those bars and its own line in the others; a bar of rests is a bar of silence. A part that goes above E3 is taken to be written the usual octave above where a double bass sounds, and is played an octave down.
- A bar of a `b|` line may hold the word `simile` instead of notes ("bass continues simile, follow changes"): from that bar on, every bar with no written bass carries on the figure of the last written bars, moved to its own chord, until a bar that holds `walk`. `b| simile` on its own marks the first bar of the line above.
- A line starting with `m|` is the melody for the chord line above it, bar for bar. Notes are spelled pitches (`C4` is middle C). `:beats` sets a length (`Eb5:1.5`); notes without lengths share the bar evenly. Triplets are fractions: `C5:1/3 D5:1/3 E5:1/3` is an eighth-note triplet, drawn with a bracket. `r` is a rest, a trailing `~` ties into the next note, and an empty bar has no melody. Off-beat eighths are swung in swing feels.
- Lines starting with `# ` are comments. Notes from the screenshot reader about anything it was unsure of show up there.

## Roadmap ideas

- Sampled drums (ride, hi-hat, brushes) and more recorded melody instruments
- Repeat signs and 1st/2nd endings, in the text format and in the screenshot reader
- The screenshot reader: ties, the time signature's figures, more typefaces and hands
- Fresh comping/walking choices on each chorus (re-seed `arrange()` per loop)
- Transpose, and practice loops over a range of bars
- Tempo ramp ("speed trainer")
- Look-ahead on the keyboard: show the next chord's tones in the last beat before a change
- Record and play back your improvisation; MIDI keyboard input (Web MIDI)

## Credits

Recorded piano, double bass, clarinet and oboe samples are from [VSCO-2 Community Edition](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios (CC0); the upright piano was sampled by Simon Dalzell of Ivy Audio. See `apps/web/public/samples/README.md`. Notation is drawn with [VexFlow](https://www.vexflow.com/), audio runs on [Tone.js](https://tonejs.github.io/). The screenshot reader learnt the shapes of its letters from open typefaces, among them Liberation, DejaVu, Inter, Carlito, Caladea, FreeFont, Edwin and MuseJazz Text (MuseScore), Petaluma Script (Steinberg), Patrick Hand, Kalam, Comic Neue, Neucha, Shantell Sans, Architects Daughter, Gochi Hand and Indie Flower; only small grids of those shapes are in the app, no font.

## License

[MIT](LICENSE). The tune used by the reader tests (`packages/core/test/fixtures`) was written for this project.
