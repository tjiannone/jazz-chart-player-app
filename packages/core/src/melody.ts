import type { MelodyNote } from "./types";

export interface ParsedPitch {
  midi: number;
  letter: string;
  /** "", "#", "b", "##", "bb" */
  accidental: string;
  octave: number;
}

const LETTER_SEMIS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Parse a spelled pitch like "Eb4", "F#5", "C4" (C4 = middle C = MIDI 60). */
export function parsePitch(p: string): ParsedPitch | null {
  const m = /^([A-G])(##|bb|#|b)?(-?\d)$/.exec(p.trim());
  if (!m) return null;
  const letter = m[1]!;
  const accidental = m[2] ?? "";
  const octave = Number(m[3]);
  const acc = accidental === "#" ? 1 : accidental === "##" ? 2 : accidental === "b" ? -1 : accidental === "bb" ? -2 : 0;
  return { midi: (octave + 1) * 12 + LETTER_SEMIS[letter]! + acc, letter, accidental, octave };
}

/**
 * Parse one bar of melody tokens:
 *   "G4 A4 Bb4 C5"          four notes sharing the bar evenly
 *   "D5:3 r"                 durations in beats after ":", "r" is a rest
 *   "Eb5:1.5 D5:0.5 C5:2~"   "~" ties into the next note (same pitch)
 * Fractions also work: "C5:1/2".
 */
export function parseMelodyBar(text: string, beatsPerBar: number, warn: (msg: string) => void): MelodyNote[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const parsed: { pitch: string | null; beats?: number; tie: boolean }[] = [];
  for (const t of tokens) {
    const m = /^(r|R|[A-G](?:##|bb|#|b)?-?\d)(?::(\d+(?:\.\d+)?|\d+\/\d+))?(~)?$/.exec(t);
    if (!m) {
      warn(`didn't recognise melody note "${t}" (try e.g. Eb4, F#5:0.5, r:2)`);
      continue;
    }
    let beats: number | undefined;
    if (m[2]) {
      const [a, b] = m[2].split("/");
      beats = b ? Number(a) / Number(b) : Number(a);
    }
    parsed.push({ pitch: m[1]!.toLowerCase() === "r" ? null : m[1]!, beats, tie: !!m[3] });
  }
  const anyExplicit = parsed.some((p) => p.beats !== undefined);
  const notes: MelodyNote[] = parsed.map((p) => {
    const n: MelodyNote = {
      pitch: p.pitch,
      beats: p.beats ?? (anyExplicit ? 1 : beatsPerBar / parsed.length),
    };
    if (p.tie) n.tie = true;
    return n;
  });
  const total = notes.reduce((a, n) => a + n.beats, 0);
  if (Math.abs(total - beatsPerBar) > 1e-6) warn(`melody bar "${text}" has ${fmtBeats(total)} beats, expected ${beatsPerBar}`);
  return notes;
}

export function fmtBeats(b: number): string {
  return String(Math.round(b * 1000) / 1000);
}

/** Write a bar of melody back to text, keeping it parseable to the same notes. */
export function melodyBarToText(notes: MelodyNote[], beatsPerBar: number): string {
  if (!notes.length) return "";
  const allOnes = notes.every((n) => n.beats === 1);
  const evenSplit = notes.every((n) => Math.abs(n.beats - beatsPerBar / notes.length) < 1e-9);
  const omitAll = evenSplit && Math.abs(notes.length * (beatsPerBar / notes.length) - beatsPerBar) < 1e-9;
  const omitOnes = !allOnes || notes.length === beatsPerBar;
  return notes
    .map((n) => {
      const showBeats = omitAll ? false : !(omitOnes && n.beats === 1);
      return `${n.pitch ?? "r"}${showBeats ? `:${fmtBeats(n.beats)}` : ""}${n.tie ? "~" : ""}`;
    })
    .join(" ");
}

/** Stable id for a melody note, shared by the sheet (highlight) and the player. */
export function melodyNoteId(barIndex: number, noteIndex: number): string {
  return `${barIndex}-${noteIndex}`;
}
