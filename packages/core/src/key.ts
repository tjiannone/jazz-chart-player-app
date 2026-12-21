import { mod12, noteNameToPc } from "./notes";
import type { ParsedChord, PitchClass } from "./types";
import type { ScaleId } from "./improv";

export interface ParsedKey {
  tonic: PitchClass;
  tonicName: string;
  minor: boolean;
  /** Key-signature name as notation libraries spell it: "Bb", "F#", "Gm", "C#m". */
  signature: string;
  /** Sharps (positive) or flats (negative) in the key signature. */
  accidentals: number;
  /** The seven pitch classes of the key's diatonic scale (natural minor for minor keys). */
  scale: PitchClass[];
}

const MAJOR_SIGS: Record<string, number> = {
  C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, "F#": 6, "C#": 7,
  F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7,
};
const MINOR_SIGS: Record<string, number> = {
  A: 0, E: 1, B: 2, "F#": 3, "C#": 4, "G#": 5, "D#": 6, "A#": 7,
  D: -1, G: -2, C: -3, F: -4, Bb: -5, Eb: -6, Ab: -7,
};

/**
 * Parse a key as people write it: "F", "Bb", "Bb major", "G minor", "Gm", "G-", "f# min".
 * Returns null for anything that isn't a standard key.
 */
export function parseKey(input: string | undefined): ParsedKey | null {
  if (!input) return null;
  const m = /^\s*(?:[Kk]ey\s+of\s+)?([A-Ga-g])\s*([#b♯♭]?)\s*(major|maj|minor|min|m|-|M)?\s*$/.exec(input);
  if (!m) return null;
  const tonicName = m[1]!.toUpperCase() + (m[2] ?? "").replace("♯", "#").replace("♭", "b");
  const q = m[3] ?? "";
  const minor = q === "m" || q === "-" || /^min/i.test(q);
  const accidentals = (minor ? MINOR_SIGS : MAJOR_SIGS)[tonicName];
  const tonic = noteNameToPc(tonicName);
  if (accidentals === undefined || tonic === null) return null;
  const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return {
    tonic,
    tonicName,
    minor,
    signature: tonicName + (minor ? "m" : ""),
    accidentals,
    scale: steps.map((s) => mod12(tonic + s)),
  };
}

/** Modes of the major scale, by the degree (in semitones above the major tonic) they start on. */
const MODE_ON_DEGREE: Record<number, ScaleId> = {
  0: "ionian",
  2: "dorian",
  4: "phrygian",
  5: "lydian",
  7: "mixolydian",
  9: "aeolian",
  11: "locrian",
};

/**
 * If every note of the chord belongs to the key, the natural choice is the key's
 * own scale started on the chord's root (ii -> Dorian, IV -> Lydian, vi -> natural
 * minor ...). Returns null for chords from outside the key.
 */
export function inKeyScale(chord: ParsedChord, key: ParsedKey | null | undefined): ScaleId | null {
  if (!key) return null;
  const inKey = new Set(key.scale);
  if (!chord.intervals.every((i) => inKey.has(mod12(chord.root + i)))) return null;
  const majorTonic = key.minor ? mod12(key.tonic + 3) : key.tonic;
  return MODE_ON_DEGREE[mod12(chord.root - majorTonic)] ?? null;
}

/** Whether note names in this key read better with flats. */
export function keyPrefersFlats(key: ParsedKey | null | undefined): boolean {
  return key ? key.accidentals <= 0 : true;
}
