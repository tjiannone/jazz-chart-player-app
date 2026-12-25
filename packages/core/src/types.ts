/** Pitch class: 0 = C, 1 = C#/Db, ... 11 = B. */
export type PitchClass = number;

export interface TimeSignature {
  /** Beats per bar (top number). */
  beats: number;
  /** Beat unit (bottom number). Only quarter-note beats are fully supported for now. */
  unit: number;
}

/** One chord occupying a number of beats inside a bar. */
export interface ChordSlot {
  /** Chord symbol as written, e.g. "Cm7", "Bb7(#11)", "F/A". "N.C." means no chord. */
  symbol: string;
  beats: number;
}

/** One melody note (or rest) inside a bar. */
export interface MelodyNote {
  /** Spelled pitch like "Eb4" (C4 = middle C), or null for a rest. */
  pitch: string | null;
  beats: number;
  /** Tied into the next note. */
  tie?: boolean;
}

export interface Bar {
  chords: ChordSlot[];
  /** Optional melody for this bar. */
  melody?: MelodyNote[];
  /**
   * A bass line written out for this bar, as on the page (bass clef). Where a bar has one, the
   * bass plays it instead of making up a line of its own; a bar of rests here is a bar of silence.
   */
  bass?: MelodyNote[];
  /**
   * A direction for the bass written at this bar. "simile": from here on, bars with no written
   * bass line carry on the figure of the last written ones, following the chords ("bass continues
   * simile"). "walk": from here on the bass plays a line of its own again.
   */
  bassCue?: "simile" | "walk";
  /** Set by `continueBass` on a bar whose `bass` is a figure carried on, not one written on the page. Never stored. */
  bassDerived?: true;
  /** A pickup (anacrusis): a short bar before bar 1. Only ever the chart's first bar.
   *  It plays once, over the end of the count-in, and is not part of the looped form. */
  pickup?: boolean;
}

export interface Section {
  /** Rehearsal mark / section label, e.g. "A", "B", "Bridge". */
  label?: string;
  bars: Bar[];
}

/** The canonical, input-agnostic representation of a tune. Text, screenshots
 *  and the tap-to-build editor all produce one of these. */
export interface Chart {
  title?: string;
  composer?: string;
  key?: string;
  timeSignature: TimeSignature;
  sections: Section[];
}

export type ChordFamily =
  | "major"
  | "minor"
  | "dominant"
  | "half-diminished"
  | "diminished"
  | "augmented"
  | "sus"
  | "minor-major"
  | "power";

export interface ParsedChord {
  symbol: string;
  root: PitchClass;
  rootName: string;
  /** Bass note for slash chords; equals root otherwise. */
  bass: PitchClass;
  family: ChordFamily;
  /** Semitone intervals above the root, ascending, including 0. May exceed 12 for tensions. */
  intervals: number[];
}

export type Track = "bass" | "piano" | "drums" | "melody";

export type DrumVoice = "ride" | "hihat" | "kick" | "snare" | "rim" | "brush" | "stick";

export interface NoteEvent {
  track: "bass" | "piano";
  /** Start time in beats from the start of the chorus (swing already applied). */
  time: number;
  /** Duration in beats. */
  duration: number;
  /** MIDI note numbers (one for bass, several for piano). */
  midi: number[];
  /** 0..1 */
  velocity: number;
  /** A written bass note: the ids of the notes on the page that it plays (see bassNoteId). */
  ids?: string[];
  /**
   * A piano chord: the symbol of the chord it is a voicing of. That is the chord of its moment,
   * except for a push, which is struck just before a change and plays the chord to come.
   */
  chord?: string;
}

export interface DrumEvent {
  track: "drums";
  time: number;
  voice: DrumVoice;
  velocity: number;
  /** Part of a fill setting up a resolution, not of the pattern: meant to be heard over the band. */
  fill?: true;
}

export interface MelodyEvent {
  track: "melody";
  time: number;
  duration: number;
  midi: number;
  velocity: number;
  /** Melody note ids (see melodyNoteId) covered by this sounding note; several when tied. */
  ids: string[];
}

export type PerformanceEvent = NoteEvent | DrumEvent | MelodyEvent;

export interface BarTiming {
  /** Index into the flattened bar list. */
  index: number;
  sectionLabel?: string;
  startBeat: number;
  beats: number;
  /** Bar number as a musician counts it: 0 for a pickup, then 1, 2, 3... */
  number: number;
  pickup?: boolean;
}
