import { mod12, pcAtOrAbove } from "./notes";
import type { ParsedChord } from "./types";

export interface VoicingOptions {
  /** Lowest allowed MIDI note for the piano voicing. */
  low?: number;
  /** Highest allowed MIDI note for the piano voicing. */
  high?: number;
  /** Max notes in the voicing. */
  maxNotes?: number;
}

/**
 * Choose the pitch classes a comping pianist would play for this chord:
 * guide tones (3rd + 7th/6th) first, then colour tones, and leave the root to
 * the bass. Triads keep root and fifth so they don't sound empty.
 */
export function voicingPitchClasses(chord: ParsedChord, maxNotes = 4): number[] {
  const iv = chord.intervals;
  const has = (n: number) => iv.includes(n);
  const pick: number[] = [];
  const add = (n: number) => {
    if (!pick.includes(n) && pick.length < maxNotes) pick.push(n);
  };

  const third = [3, 4, 2, 5].find(has);
  const seventh = [10, 11, 9].find(has);
  const tensions = iv.filter((n) => n > 12);
  const fifth = [7, 6, 8].find(has);

  if (third !== undefined) add(third);
  if (seventh !== undefined) add(seventh);

  const isTriad = seventh === undefined && tensions.length === 0;
  if (isTriad) {
    if (fifth !== undefined) add(fifth);
    add(0);
  } else {
    // Altered fifths are characteristic: keep them before tensions.
    if (fifth === 6 || fifth === 8) add(fifth);
    // When there isn't room for every tension, keep the highest: it is the one the chord
    // is named for (the 13th of a 13 chord), and it implies those below it.
    const room = Math.max(0, maxNotes - pick.length);
    for (const t of tensions.slice(Math.max(0, tensions.length - room))) add(t);
    // Fill out thin voicings.
    if (pick.length < 3 && fifth !== undefined) add(fifth);
    if (pick.length < 3) add(0);
  }
  return pick.map((n) => mod12(chord.root + n));
}

/**
 * Every way to lay a chord's comping notes out inside [low, high]: each inversion,
 * stacked upward, in each octave that fits.
 */
export function chordVoicings(chord: ParsedChord, opts: VoicingOptions = {}): number[][] {
  const low = opts.low ?? 50; // D3
  const high = opts.high ?? 76; // E5
  const pcs = voicingPitchClasses(chord, opts.maxNotes ?? 4);
  if (pcs.length === 0) return [];

  const candidates: number[][] = [];
  for (let rot = 0; rot < pcs.length; rot++) {
    const order = [...pcs.slice(rot), ...pcs.slice(0, rot)];
    for (let base = low; base < low + 12; base++) {
      if (mod12(base) !== order[0]) continue;
      const notes = [base];
      for (const pc of order.slice(1)) notes.push(pcAtOrAbove(pc, notes[notes.length - 1]! + 1));
      for (const shift of [0, 12]) {
        const v = notes.map((n) => n + shift);
        if (v[0]! >= low && v[v.length - 1]! <= high) candidates.push(v);
      }
    }
  }
  if (candidates.length === 0) {
    // Range too tight for a close voicing: just stack from low.
    const notes = [pcAtOrAbove(pcs[0]!, low)];
    for (const pc of pcs.slice(1)) notes.push(pcAtOrAbove(pc, notes[notes.length - 1]! + 1));
    return [notes];
  }
  return candidates;
}

/**
 * Lay out pitch classes as a close-position voicing inside [low, high],
 * choosing the inversion that moves least from the previous voicing.
 */
export function voiceChord(
  chord: ParsedChord,
  previous: number[] | null,
  opts: VoicingOptions = {},
): number[] {
  const low = opts.low ?? 50; // D3
  const high = opts.high ?? 76; // E5
  const candidates = chordVoicings(chord, opts);
  if (candidates.length <= 1) return candidates[0] ?? [];

  const target = previous && previous.length ? previous : null;
  const center = (low + high) / 2 - 2;
  let best = candidates[0]!;
  let bestScore = Infinity;
  for (const c of candidates) {
    let score: number;
    if (target) {
      score = movement(target, c);
    } else {
      const mean = c.reduce((a, b) => a + b, 0) / c.length;
      score = Math.abs(mean - center);
    }
    // Avoid muddy low intervals (a 2nd at the bottom below ~F3 sounds thick).
    if (c[1]! - c[0]! <= 2 && c[0]! < 53) score += 3;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/** Sum of distances from each note in `b` to its nearest note in `a`. */
function movement(a: number[], b: number[]): number {
  let total = 0;
  for (const n of b) total += Math.min(...a.map((m) => Math.abs(m - n)));
  return total;
}

/** Range for walking / bass lines. */
export const BASS_LOW = 28; // E1
export const BASS_HIGH = 52; // E3
