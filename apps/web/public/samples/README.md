# Recorded instrument samples

These recordings come from **VSCO-2 Community Edition** by Versilian Studios
(https://github.com/sgossner/VSCO-2-CE), released under **CC0 1.0** (public domain).

- `piano/`: Upright Piano, sampled by Simon Dalzell of Ivy Audio (medium dynamic, one
  recording every major third).
- `bass/`: Solo Contrabass, pizzicato.
- `clarinet/`: Clarinet, long sustained notes, medium dynamic (one recording every major third).
- `oboe/`: Oboe, sustained notes without vibrato, loud dynamic (one recording every major third).

Files are named by MIDI note number. They were converted to mono 16-bit WAV,
normalised, trimmed and faded for use in the app; the player re-pitches the
nearest recording for notes in between. WAV (not MP3) keeps note attacks
sample-accurate in every browser.

The clarinet and the oboe are held notes, prepared differently (mono 16-bit WAV at
32 kHz, about two seconds each), by `tools/winds/make.py`:

- The originals swell in slowly, as orchestral long notes do. Each recording begins
  where the note has found its voice (about a third of its held level) and its level
  is held still from there, so that a melody's notes speak at once and evenly.
- A loop of about 1.3 to 1.7 seconds is marked in each (start and end are listed in
  `src/audio/winds.ts`), ending where the wave lines up with the loop's start and
  cross-faded into it, so that a note can be held for any length.
- Every note is brought to the same loudness, so that the instrument is even across
  its range: half way (in dB) between its plain level and its A-weighted level, since
  either alone leaves a dark-toned instrument uneven by the other.
- Each note is held on its pitch from start to finish. The players drift a few cents
  as a note settles (some start several cents flat), which is heard on a short note;
  the drift is measured and taken out, to within a fraction of a cent.
- Files are named by the MIDI note that was measured in them: the library's own names
  count octaves one lower (its "D2" is D3), and its clarinet "F#5" is an F6.
