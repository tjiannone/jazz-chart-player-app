# Jazz Chart Player

A phone-first practice app for jazz lead sheets. Paste a photo of a lead sheet, or type the changes, and a rhythm section plays the tune in the feel and tempo you choose. The sheet follows along note by note, and a keyboard shows what every note is against the chord of the moment.

<p>
  <img src="docs/practice.png" width="250" alt="Practice: the chord chart with the playing bar lit, and a keyboard coloured for the current chord">
  <img src="docs/spectate.png" width="250" alt="Spectate: the lead sheet in notation with the sounding note lit, degrees under the notes, and the keyboard below">
  <img src="docs/shorts.png" width="250" alt="A frame of a video made for YouTube Shorts: title, the whole sheet, and the keyboard">
  <img src="docs/game.png" width="250" alt="Game: the staff as a road in perspective, running from a gold line near the bottom to a point at the top; the melody in real notation coming along it, small in the distance and full size at the line; a long note being held; beside the road, cards saying what the piano and the bass are playing against the chord, and the note just played called out with its degree; the combo and score in the corners">
</p>

<sub>Practice · Spectate · a frame of a Shorts video · Game. (Read, the sight-reading mode, is pictured under [Read](#read).)</sub>

## What it does

- **Reads lead sheets.** Paste one or more screenshots and get an editable chart with chords and melody. Or type the chords, or tap them in.
- **Plays the changes.** Piano, bass and drums in ten feels (swing, bebop, hard bop, Charleston, four to the bar, modal, two feel, ballad, bossa, even 8ths), at any tempo. Each player's style can be set on its own, the piano has six voicing styles with voice leading, and the whole band can turn chiptune or lo-fi.
- **Shows the harmony as you play.** A touch keyboard recolours with every chord: chord tones, extensions, the fitting scale, or a scale you choose. On the sheet, tonic and dominant chords are set in typefaces of their own.
- **Follows the melody.** Spectate mode draws the tune as real notation and lights each note as it sounds, with its degree against the chord underneath. Tap a note to correct it.
- **Plays the tune like a player.** Held notes get vibrato late in the note, and the chiptune band's lead is a saxophone built from plain waves and phrased like a bebop horn.
- **Keeps your tunes and settings**, in the browser and, when run as a claude.ai artifact, with your account.
- **Teaches sight-reading.** Read mode puts one line of the tune (four bars) and a keyboard of only the keys the tune needs on a phone held sideways. Read the notes and play them: at your own pace, where the right key moves on to the next note, or in time with the band.
- **Makes YouTube Shorts.** A stage laid out clear of YouTube's overlays, and a Save video button that records exactly one chorus so the Short loops in time.
- **Is a game, too.** Game mode turns the melody of any tune into a rhythm game played on the staff itself: the staff is a road in perspective, the melody comes along it toward you in real notation, and your touches play the tune over the band. Then the band goes round again for you to improvise, with the lines and spaces of each chord's notes lit as lanes, and grades how much of your playing is in them.

## In more detail

### Getting a chart in

Type the chords, tap them in, or paste a screenshot of a lead sheet (Claude reads it; see [How screenshot reading works](#how-screenshot-reading-works)). A tune that runs over several pages is read as one chart: add the pages in order (they can be reordered and removed), or add a page after the first has been read, in which case only the new page is read.

### The band

A rhythm section plays the changes: recorded upright piano and double bass with synth drums (synth piano and bass are a switchable option), at any tempo, with adjustable swing and a count-in. Each part has a volume slider and a mute.

**Feels.** Swing; **bebop** (fast and light: short off-beat stabs, the bass drum dropping bombs); **hard bop** (heavier and bluesier: strong 2 and 4, a rim click on 4, piano figures stated and repeated like riffs); **Charleston** (beat 1 and the "and" of 2 on every bar); **four to the bar** (a chord on every beat over a strong walking bass, as in the Oscar Peterson trio); **modal** (bass pedal and ostinato, rolling triplet drums with three-against-four accents, hammered piano, as in the Coltrane quartet); two feel, ballad, bossa and even 8ths.

**A style for each player.** A feel sets all three players, and each can leave it: the piano's rhythm, the bass line and the drum pattern have their own menus, which start on "Auto (follows the feel)". Each player makes their own random choices, so changing one leaves the other two playing exactly what they were. Drums can also be set to brushes, hi-hat on 2 & 4, a metronome click or off.

**Drum fills into resolutions.** At the end of a chord acting as a dominant (a V going to its I, or a tritone substitute) the drums lean into the resolution, played out so that it carries over the band. A passing resolution gets a stroke or two on the snare or bass drum, most of the time and never two bars running. The cadences the form turns on (into a section, the top of the form, an eight-bar phrase, or the tonic of the key) get a short fill on the snare, landing on the bass drum and the ride, in the pattern's own language: swung strokes or triplets, sixteenths in the straight feels, a brush sweep in a ballad. A fill uses only the drums the pattern is played on (no toms, no crash), and only the strokes of a fill are made louder. It can be switched off.

**Piano voicings.** Six comping styles: **standard** voicings; **quartal** (stacked fourths sliding through the chord's mode over heavy open fifths in the left hand); **shell** (the 3rd and the 7th only); **shell + extensions** (3rd and 7th with a colour tone: the tension the symbol names, or else whichever of the two that fit best leads most smoothly); **rootless** (3rd, 7th and the extensions that fit the chord in the tune's key, in four voices, with no root and no fifth); and **rootless A/B**, the left-hand voicings of Bill Evans and Wynton Kelly: the seventh chord that stands on the written chord's 3rd (over Cmaj7 an E minor seventh, E G B D: the chord's 3rd, 5th, 7th and 9th), played from its own root (the A form, 3 5 7 9) or in its second inversion (the B form, 7 9 3 5: B D E G), whichever leads best from the chord before, so that a ii-V-I goes A B A or B A B with every voice holding or moving a step. The written root is never played; a colour the symbol names takes the fifth's place (the 13th of a 13 chord, #11, b13), and a plain dominant on its way to a minor chord takes b9. Apart from quartal, which moves in parallel by design, every style is voiced for the whole chorus at once: the inversion of each chord is chosen so that the total movement of the voices is the least possible, counting the turn from the last chord back to the first, so a 7th falls by step to the next 3rd and a 3rd is held as the next 7th.

**Vibes.** A switch changes the whole band: **Default** (the jazz group above), **Chiptune** (square-wave chords, triangle bass, noise-channel drums, no reverb; the chords are struck whole as three-note voicings, the 3rd, the 7th and one colour, so the harmony stays clear in a sound that buzzy) or **Lo-fi** (warbling tape piano, soft bass, muffled drums and vinyl crackle, with a slider each for the tape warble and the vinyl noise). Each vibe brings matching melody and keyboard sounds and remembers the ones you pick.

### The keyboard

Improvise on top with a touch keyboard that changes colour with every chord. You choose how much help it gives:

- **Chord tones**: root, 3rd, 5th, 7th
- **+ Extensions**: adds the 9ths, 11ths, 13ths and alterations that fit
- **Full scale**: the scale that best fits each chord (Dorian on m7, altered on 7alt, Locrian on m7b5, and so on)
- **All notes**: chromatic, with the chord colours still shown

Tap the scale name to pick your own scale for a chord, for every chord with that symbol or for just one bar. The picker suggests scales for the chord first and lets you preview them. It can also build a scale on another root (for example, B♭ melodic minor over A7alt). Choose a **Piano** view (other keys locked or dimmed) or a **Pads** view that shows only the notes you can play, as big buttons for small screens.

### The sheet

In **Spectate** mode the lead sheet is the main view, drawn as real notation with chord symbols above the staff. While the tune plays, the melody note lights up karaoke-style, earlier notes fade, and the page scrolls along. The chord-aware keyboard underneath marks the melody key (♪) and shows what the note is against the current chord, for example "E♭5 · b7 · chord tone". A key whose note is sounding is filled whole with the sounding colour (let through a little, so the key's own colour still tells), and when the note ends the colour fades away over about a second instead of going out: a quick note leaves a trace on its key, and a fast line leaves a trail. And the key is seen to be played, as a real one is: every key has a front edge, and a key that is played goes down (it drops a little, its front edge all but goes under, and its neighbours throw their shadow on it), quickly as under a finger, and comes back up with a little spring; as it goes down a ring spreads from it and is gone, which draws the eye to it even among keys that are lit. A key under your own finger goes down in the same way. It is the same on every keyboard, and in the recorded video. (A key lit only to show which one to play next, in Read, stays up: it is not being played.) You can mute the melody to follow silently.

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

The **Tunes** button lists saved charts. A tune read from a screenshot is saved by itself; any other chart can be saved with one tap, and changes to an open tune (notes, text, tempo, feel) are saved as you make them. Tunes are kept in the browser's storage; when the app runs as a claude.ai artifact they are also kept in the artifact's private per-person storage, so they follow you between devices.

Your settings are kept the same way (the mix, mutes, vibe, piano style, sounds, keyboard set-up, and which tune is open): in the browser, and with your account where the app runs as an artifact, since a viewer there may keep no storage of its own and the page reloads whenever a new version is put up.

When the page is closed, or on a phone put out of sight, the music stops and the output is shut within a few thousandths of a second, so nothing is left sounding as the page goes.

### Shorts

**Shorts** opens a bare stage for a vertical video: only the tune's title, the sheet and the chord-aware keyboard. The layout follows how YouTube actually shows a Short: it keeps the middle 9:16 of the picture and enlarges it to fill the screen above its navigation bar, which on a tall phone cuts about 5% off each side, and it draws a top bar, a column of buttons and a caption over the rest. The sheet shows whole lines: by default four bars a line, like a page, with the playing line second from the top; or two bars a line with larger notes. The panel shows the mix that is about to be recorded.

**Save video** makes the file directly: the stage is drawn on a 1080×1920 canvas and recorded with the sound (MP4 where the browser can encode H.264, otherwise WebM). The video is exactly one chorus, recorded with the band already going round, so the last frame and the last sound run straight into the first and the Short loops in time. A tune with a pickup starts on the pickup, and so stops where the pickup comes round again, just short of the last bar line.

To record the screen yourself instead, tap Start: the controls disappear, the tune plays once with no count-in, and a tap on the sheet stops it. A guide can show where YouTube's cuts and overlays will fall.

### Read

**Read** is sight-reading practice, made for a phone on its side. The screen holds two things and a thin strip of controls: one line of the tune (four bars of the melody in notation, with its chords) as large as four bars across the screen can be, and under it a keyboard of only the keys the tune needs, from the white key at or under its lowest note to the white key at or over its highest (never fewer than an octave), so the keys are as wide as the screen allows. A written bass line is left off the page here, and so are the degrees under the notes.

<p><img src="docs/read.png" width="560" alt="Read: a line of four bars across the top, the notes read so far in green and one in amber, the note waiting to be played in orange with its bar tinted; under it a two-octave keyboard, the key just pressed lit green"></p>

Read the notes and play them on the keys. There are two ways through a tune:

- **At your own pace.** The note that is waiting is lit on the page. Its key moves on to the next note; any other key leaves it waiting. A tied note is one note to play, and rests are passed over. The line turns as soon as its last note is played, and ‹ › go a line back or on, ⟲ to the top; a touch on a note on the page goes there.
- **With the band.** **▶ Band** counts in and plays the tune round and round, sounding as it is set to everywhere else in the app: its mix, its sounds, the parts switched off. **Melody** is the same switch as in the settings: turn it off to have the tune to yourself. Your keys play in the keyboard sound you chose. A key counts for a note of its pitch that is due about then: from three tenths of a second early, to a third of a second late or, for a long note, most of its length. Notes that go by unplayed are marked, and the page is clean again each time the band comes back to the top. The line is turned ahead of the band, as a page-turner would: the page shows the line of the next note to come, so the first note of a line can be read before it is due.

On the page, a note read right the first time turns green, one that took a wrong key first amber, and one the band went past unplayed red; the strip keeps count. On the keys, the key under the finger is lit green for the right note and red for a wrong one, and the colour fades when the finger leaves. **Show key** lights the key of the note to play, for when a note cannot be found.

The stage is always on its side. Where the screen is upright (a phone with rotation locked, or inside an app that does not turn), the page draws itself turned, its top along the screen's right edge, for the phone to be turned to. What a key is worth is plain code in `packages/core/src/sightRead.ts`, with unit tests; the stage is `components/ReadStage.tsx`, which draws its line with the same sheet as Spectate.

### Game

**Game** turns the tune's melody into a rhythm game whose playing field is the treble staff. The field is the page of music given a quarter turn and laid down as a road in perspective, as in a lane game: the staff's five lines run from the bottom of the screen to a point at the top, its top line on the left, and the music reads from the near end to the far, so that it comes toward a gold line near the bottom, small in the distance and full size as it arrives. Every line and space of the staff is a lane. Touch a note's lane as its head reaches the gold line, and it sounds, in the melody's own voice, over the band, which leaves the melody out. So playing the game well is playing the tune, and a missed note is a gap in it.

The melody is drawn as it is written, lying on the road, at the size of the staff where it is (on the line, a notehead fills the space between two lines):

- **Note values:** solid and open heads, the whole note, stems (up below the middle line, down on it and above), a flag on a lone eighth or sixteenth, and beams where the app's own sheet has them: within the beat and never across a rest, a second beam for sixteenths, a "3" over a triplet.
- **Dots, ties and rests:** a note too long for one sign is written as several tied together (only the first is played; the rest are held), and the rests are there, a whole rest in the middle of a bar with nothing to play.
- **Signs and ledger lines:** a sharp, flat or natural in front of a note where the key and the bar so far do not already say it; ledger lines outside the staff.
- **Measures:** a bar line across the staff before the first note of each, with its number by the top of the staff, and a double bar where the tune ends.
- **Where the page begins,** below the gold line: the clef, its curl on the G line, and the key signature, each sign on its own line or space. That is also the pad the fingers rest on, with a key for each lane.
- **Chord symbols** come along the left of the road (above the staff, as on the page), upright, each on a tick where it begins; the one sounding stays by the line.

Each sign stands where it is played, so the off-beat eighths of a swing tune are nearer the beat that follows them than the one before. Where notes are close together along the road (a low note speed, a phone on its side), the signs are drawn narrower, so that they never run into each other. A touch is taken for the lane it is seen in: the lanes are wider on the pad than on the line, and narrower beyond it.

Beside the road, where the screen is empty, the harmony is spelled out as it goes by:

- **On the left, a card for each part of the band that is playing.** **Keys**: the chord the piano has struck, by name, its notes from the lowest up as what they are against that chord (3, b7, 9...), and lit on a little keyboard. **Bass**: the note the bass is playing, what it is against the chord, and its key. The notes are in the colours the app uses everywhere (root, chord tone, extension, scale tone, passing tone); a card swells as each chord or note arrives, the colour fades from a key when its note ends, and a part switched off in the mix has no card. A chord struck just before a change (a push) is named as the chord it plays, the one to come.
- **On the right, each note you play is called out** as it sounds: its name as written, what it is against the chord of that moment (in that kind of note's colour), and in words ("chord tone of B♭7"). It stays while a long note is held, and fades a second after a short one.

- **Long notes** (green, with a band along their lane) are held: keep the finger there until the band has gone by. Letting go just before the end is fine; letting go early counts as dropped.
- **Sliding** works: a finger already down that moves into the next note's lane as it arrives plays it, so a legato line can be played without lifting.
- **Judging** is by how close to the note's time the touch falls: Perfect within 50 ms, Great within 100, Good within 160; a note that goes by untouched is a Miss. Each hit scores more the longer the run of hits it is part of, and a long note held to its end adds to it. At the end: a rank (S to D), the accuracy, the longest run, and the best score for the tune, which is kept.
- **Level.** *Easy* also takes a touch in the lane next to the note's own; *Normal* takes only its own.
- **Note speed** (1 to 9) sets how far apart the notes are along the road. They are spaced by the beat, as on a page: so notes are as far apart in a fast tune as in a slow one, a faster tempo brings them on faster, and two eighth notes in a row never touch. Being in perspective, the music is close together in the distance and spreads out as it nears the line: as it comes, the note a beat away is two-thirds of its size and a third of the way up the road. **Tempo** is the tune's.
- **Timing.** A phone hears a touch a little late, and wireless headphones play the band later still. The **Tap test** plays ten clicks to tap along to and sets the timing from how late the taps arrive; it can also be set by hand. The notes are drawn by the same clock, so a note is on the line at the moment a touch on it is perfect.

**Improvising.** After the tune, the band goes round once more with no melody on the staff, for you to play your own. (**Improv**, in the game's settings before the start: *Off* plays the tune alone, and a tune with no melody written is improvised over from the top.)

<p><img src="docs/improv.png" width="250" alt="The improvised chorus: the lines and spaces that are each chord's notes lit along the road in gold (roots) and teal (chord tones), chord after chord into the distance, the lanes between them dark and closed; under the gold line each lit lane says what it is against the chord and which note it plays; a finger on a root, called out on the right"></p>

- **The lanes.** For as long as each chord lasts, the lines and spaces that are its notes are lit along the road, in the colours of what they are against the chord. Which notes is the choice made before the start: the keyboard's levels, **Chord tones** (root, 3rd, 5th, 7th), **+ Extensions** (the 9ths, 11ths and 13ths that fit as well), **Full scale** (the whole scale that fits the chord, or the one you chose for it) and **All notes** (every lane); or **Pentatonic**, the five notes of the key's pentatonic scale (major in a major key, minor in a minor one), the same five lit through every chord, each still coloured and named as what it is against the chord of the moment. (A tune with no key written is taken to be in the key of its last chord.) The chords to come are in sight down the road, each change marked by a line across it.
- **Only the lit lanes can be played.** A touch in a lit lane plays that lane's note for as long as the finger stays. The other lanes are closed, as the other keys are on the keyboard when they are locked: nothing sounds there, and a touch there counts against the grade. A finger that slides plays a line: it plays each lit lane it comes to, and over a closed one the note it has carries on.
- **What a lane plays.** A lane is a line or space of the staff, so it stands for a letter, and it plays the chord's own note of that letter: over G7 in the key of F the B line plays B natural, the chord's 3rd, and a natural sign lies on the road where the chord begins. The chord and its scale are spelled as they are written (the 3rd of C♯7 is E♯, on the E line).
- **Under the line,** the keys of the lit lanes are lit too, and each says what it is against the chord of the moment and which note it plays ("b7" over "A♭").
- **The grade** is for how much of the playing is in the lit lanes: the share of the touches that were in one, with a rank (S to D, as for the tune) once there is at least a note for every bar of the form, the longest run, and how many roots, chord tones, extensions and the rest were played. Each note scores, more the longer the run it is part of; a touch on a closed lane ends the run. A note is judged where it begins; over a bar with no chord (except on the pentatonic) nothing is lit, every lane plays, and nothing is counted.

The cards for the band's parts and the call-out of each note played carry on through the improvising.

The tune is played once, after a count-in, with a pickup where it has one; the improvised chorus follows it in time, the band arranged afresh so that it does not play the same chorus twice. The rules (what a touch hits, holds, slides, scoring) and the melody as written (values, ties, rests, stems, beams, triplets) are plain code in `packages/core/src/game.ts`, and what each lane plays over a chord and how the improvising is counted in `packages/core/src/improvGame.ts`, both with unit tests; the playing field is a canvas (`components/GameStage.tsx`) drawn every frame from the audio clock, with the signs of the notation font the sheet uses.

## Layout

```
packages/core   Pure TypeScript music engine (no DOM, fully unit-tested)
  chord.ts        Chord-symbol parser (Cm7, Bb7#11, F/A, Cø, C7alt, ...)
  chart.ts        Text chart format <-> Chart model, bar timeline
  voicing.ts      The notes of a full comping chord, and its inversions
  guideVoicing.ts Shell, shell + extensions and rootless voicings, and the rootless A and B forms;
                  voice leading over a whole chorus
  arrange.ts      Feels -> bass / piano / drum events (walking bass, comping, patterns, fills)
  function.ts     What each chord is doing in the harmony: tonic, subdominant, dominant
  improv.ts       Scale library, chord->scale suggestions, note guides per level
  melody.ts       Melody notes: pitch parsing, the m| text format, note ids
  vibrato.ts      When a held note gets vibrato, and how much
  hornPhrasing.ts How a bebop horn plays a line: tongue, slur, accent, ghost, bend
  key.ts          Keys: parsing, key signatures, in-key scale choice
  leadSheet.ts    Fallback reader: instructions + clean-up for whole-page reading; joining pages
  systemRead.ts   Line-by-line reader: pairs Claude's reading with measured noteheads
  edit.ts         Corrections to one melody note (step, semitone, length, rest, add, delete)
  game.ts         The melody as a game on the staff: notes and lanes, what a touch hits, judging, scoring;
                  and the melody as it is written, sign by sign, for the game to draw
  improvGame.ts   Improvising in the game: what each line and space of the staff plays over a chord
                  (the chord and its scale spelled a letter to a note, or the key's pentatonic),
                  which are lit and can be played, and the grade
  sightRead.ts    Sight-reading practice: the keys a tune needs, and what a key pressed is worth
                  (at your own pace, and in time with the band)
apps/web        React + Vite PWA, Tone.js audio
  audio/engine.ts   Schedules arrangements, loops choruses, hosts the lead synth
  audio/kits.ts     The backing band for each vibe (default, chiptune, lo-fi)
  audio/sounds.ts   Selectable instrument sounds for the melody and your keyboard
  audio/chipSax.ts  The 8-bit bop sax: a horn built from four plain waves, played note by note
  audio/winds.ts    The recorded clarinet and oboe: looped held notes, slurred within a line
  lib/staves.ts, lib/noteheads.ts   Finding the staves and measuring the noteheads in a photo
  lib/settings.ts   Settings kept in the browser and with the account
  lib/library.ts    Saved tunes
  lib/ownKey.ts     Reading sheets outside claude.ai: the Claude API, from the page, with the person's own key
  service-worker.js Keeps the app on the phone for use with no connection (built into sw.js)
  lib/stageVideo.ts Draws the Shorts stage on a canvas and records it to a video file
  components/       ChartView, Sheet (VexFlow notation + karaoke highlight), NoteEditor,
                    ChartInput (type / screenshots / tap), Transport, TunesSheet,
                    ImprovPanel + ImprovKeyboard, ScalePicker, ShortsStage + ShortsVideo,
                    GameStage (the game's staff, touches and score),
                    ReadStage (sight-reading: a line of the tune and the keys it needs)
apps/server     Express API: POST /api/read-chart (lead-sheet image -> Chart JSON via Claude)
```

The `Chart` type in `packages/core/src/types.ts` is the contract between everything: every input method produces one, and the arranger and improv guide consume it.

## On your phone, as an app of its own

The web app is complete without a server and without Claude's own app: opened at an ordinary web address it can be added to a phone's Home Screen, where it has its own icon, opens full screen, and goes on working with no connection.

**Putting it up (once).** This repository carries a workflow (`.github/workflows/pages.yml`) that builds the app and serves it with GitHub Pages on every push to `main` of a public copy. Turn Pages on in the repository's settings: *Settings → Pages → Source: GitHub Actions*; then push, or run the workflow by hand from the *Actions* tab. The app is then at `https://<your-name>.github.io/<repository>/`. Any static host does as well: build with `npm run build --workspace @jcp/web` and serve `apps/web/dist` (all paths in it are relative, so a sub-folder is fine; it must be HTTPS).

**On the phone.** Open the address in Safari, tap *Share*, then *Add to Home Screen* (in Chrome on Android: the menu, then *Install app*). After the first visit the app is kept on the phone: the page and its code at once, the recorded piano and bass as soon as they have been fetched, the clarinet and oboe the first time each is chosen. From then on it opens and plays with no connection; when there is one, it picks up a newer version by itself.

**Reading screenshots.** Reading a sheet is done by Claude. Inside claude.ai the viewer's own account is used; on its own, the app asks once for an Anthropic API key (made in the [Claude Console](https://platform.claude.com/), under *API keys*) on the *Screenshot* tab. The key is kept in the browser's storage on that device, is not part of the settings that follow an account, and is sent only to Anthropic, straight from the page (`apps/web/src/lib/ownKey.ts`, with the official SDK), with each read. Each read is charged to that API account: a page is two requests, with a close-up of each line of music. The model is Claude Opus 5.6 unless Claude Sonnet 5.6 is chosen beside the key (about half the price); requests carry Anthropic's server-side fallback, so that a read the first model declines is tried on another within the same call. Anthropic keeps API requests for a time under its own terms (Claude Opus 5.6 is offered only to accounts with the standard 30-day retention). Typing a chart, tapping one in, playback, the sheet and Shorts videos need no key and no connection.

**What is kept where.** Tunes and settings are kept in the browser's storage on the phone. They do not follow an account as they do inside claude.ai, and tunes saved there do not come across by themselves: copy a tune's text from *Edit* in one and paste it in the other. Removing the app from the Home Screen can remove what it kept.

**Saving a Shorts video** goes through the phone's share sheet (*Save Video* puts it in Photos).

### Inside claude.ai

The web app also runs as a private claude.ai artifact. There, screenshot reading uses the viewer's own Claude access (the artifact `sample` capability), so no server or API key is needed, and tunes and settings are kept with the account. Build with `npm run build --workspace @jcp/web` and upload `apps/web/dist`. `apps/web/src/lib/api.ts` uses Claude in the page when it's there, then a key of the person's own, then the `/api` server of a self-hosted copy.

### How screenshot reading works

The work is split by who is good at what. Where a notehead sits on the staff is geometry, and code measures it to a fraction of a pixel; a vision model asked the same thing is regularly a step out. Reading a chord symbol, a rhythm or an accidental is the reverse.

1. **Find the staves** (`apps/web/src/lib/staves.ts`). Every five-line staff is located with plain image processing, slice by slice across the page, so a tilted or curled page still works (a tilt of half a staff space across a line is a one-step error if ignored). A staff with no clef and not one bar line is left out: hand-written fake books draw an empty staff behind the title, and counting it as music would shift every line after it.
2. **Measure the noteheads** (`lib/noteheads.ts`). Solid heads are the only ink thick enough to survive eroding away everything thinner than a beam; hollow heads are small pockets of paper enclosed by ink. Each head's height is read against the staff lines at that spot, and ledger lines place the notes outside the staff. It runs at two ink thresholds and combines them. Rests, beam ends, flags, accidentals, time signatures and stems-that-look-like-bar-lines are filtered out by shape.
3. **Ask Claude for the rest.** Each line of music is sent as an enlarged close-up (cut at a bar line and stacked, staff lines colour-coded). Claude reads chords, rhythms, rests, accidentals, ties, repeats and a rough height for each note. The lines are shared between two requests that run at the same time.
4. **Put them together** (`packages/core/src/systemRead.ts`). Claude's notes are paired with the measured noteheads, bar by bar; the measured height wins. Code then applies the key signature, accidentals that last the bar, ties, chords carried across empty bars, the pickup, and repeats with 1st/2nd endings. Anything doubtful is listed at the top of the chart: a note sitting between two positions, a note that couldn't be measured, more noteheads on the page than were read, a sign in front of a note that wasn't read as an accidental.

**Fallback.** If no staves are found (a steep-angle photo, a chord chart with no staff), the page is sent as an overview plus full-resolution strips and read in two passes (`leadSheet.ts`), with Claude judging pitches by eye.

**How it's tested.**
- `packages/core/test/fixtures` holds a real seven-line handwritten sheet: Claude's actual replies and the app's measurements. The tests rebuild the chart and compare every pitch with the page, then scramble Claude's height guesses by up to three steps and expect the same result.
- `apps/web/scripts/` has end-to-end checks for the image processing: they render generated tunes with known notes, screenshot them, measure, pair with a simulated reading whose pitch guesses are deliberately off, and compare. Latest figures over 2,000 notes: at iPhone screenshot resolution, 0.15% wrong, every one of them flagged for checking; at about two-thirds of that resolution, 1.25% wrong. Accidental signs in front of notes are spotted 93% of the time, with 1 false alarm in 770 notes.
- On the real handwritten sheet, Claude judging heights by eye got 5 of 70 notes wrong; with the app's measurements, none.

**Known limits.** The melody in treble clef; a bass-clef staff is read as a bass part for the line above it, and only when the page is read line by line (not in the fallback). Staff lines must be visible and roughly level (photos in poor light may fall back). Very small images (staff lines under about 9 pixels apart) measure poorly and the app says so. Chords with several noteheads on one stem are treated as single notes.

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
- Repeat signs and 1st/2nd endings in the text format (the image reader already expands them)
- Fresh comping/walking choices on each chorus (re-seed `arrange()` per loop)
- Transpose, and practice loops over a range of bars
- Tempo ramp ("speed trainer")
- Look-ahead on the keyboard: show the next chord's tones in the last beat before a change
- Record and play back your improvisation; MIDI keyboard input (Web MIDI)
- Offline PWA (service worker)

## Credits

Recorded piano, double bass, clarinet and oboe samples are from [VSCO-2 Community Edition](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios (CC0); the upright piano was sampled by Simon Dalzell of Ivy Audio. See `apps/web/public/samples/README.md`. Notation is drawn with [VexFlow](https://www.vexflow.com/), audio runs on [Tone.js](https://tonejs.github.io/).

## License

[MIT](LICENSE). The tune used by the reader tests (`packages/core/test/fixtures`) was written for this project.
