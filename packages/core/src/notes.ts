import type { PitchClass } from "./types";

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Parse a note name like "Bb", "F#", "C" into a pitch class. Returns null when invalid. */
export function noteNameToPc(name: string): PitchClass | null {
  const m = /^([A-Ga-g])([#b♯♭]*)$/.exec(name.trim());
  if (!m) return null;
  let pc = LETTER_PC[m[1]!.toUpperCase()]!;
  for (const acc of m[2]!) pc += acc === "#" || acc === "♯" ? 1 : -1;
  return ((pc % 12) + 12) % 12;
}

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export function pcToName(pc: PitchClass, preferFlats = true): string {
  const i = ((pc % 12) + 12) % 12;
  return (preferFlats ? FLAT_NAMES : SHARP_NAMES)[i]!;
}

export function midiToName(midi: number, preferFlats = true): string {
  return `${pcToName(midi % 12, preferFlats)}${Math.floor(midi / 12) - 1}`;
}

/** Smallest MIDI note >= `min` with the given pitch class. */
export function pcAtOrAbove(pc: PitchClass, min: number): number {
  const diff = (((pc - min) % 12) + 12) % 12;
  return min + diff;
}

/** MIDI note with the given pitch class closest to `target` (ties go down). */
export function nearestWithPc(pc: PitchClass, target: number): number {
  const above = pcAtOrAbove(pc, target);
  const below = above - 12;
  return above - target < target - below ? above : below;
}

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}
