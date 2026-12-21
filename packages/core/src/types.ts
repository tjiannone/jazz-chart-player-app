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

export interface Bar {
  chords: ChordSlot[];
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

export type Track = "bass" | "piano" | "drums";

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
}

export interface DrumEvent {
  track: "drums";
  time: number;
  voice: DrumVoice;
  velocity: number;
}

export type PerformanceEvent = NoteEvent | DrumEvent;

export interface BarTiming {
  /** Index into the flattened bar list. */
  index: number;
  sectionLabel?: string;
  startBeat: number;
  beats: number;
}
