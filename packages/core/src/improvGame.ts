import type { NoteGuide, NoteRole } from "./improv";
import type { ParsedKey } from "./key";
import { mod12 } from "./notes";
import type { ParsedChord } from "./types";

/**
 * Improvising in the game: the staff with no melody on it, its lines and spaces lit where the
 * notes of the harmony are, chord by chord. A touch in a lit lane plays that lane's note; the
 * other lanes are closed, and play nothing (as the keys outside a level do on the keyboard when
 * they are locked). The playing is graded by how many of the touches fall in the lanes that are lit.
 *
 * A lane is a line or a space of the staff, so it stands for one letter of the scale. Which note
 * of that letter it plays depends on the chord: over G7 in the key of F, the B line plays B
 * natural, the chord's 3rd, and not the B flat of the key signature. `chordLanes` works that
 * out, by spelling the chord and its scale as they are written: each note of the scale on its own
 * letter, counted up from the root.
 */

const LETTERS = "CDEFGAB";
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = "FCGDAEB";
const FLAT_ORDER = "BEADGCF";

/** What a key signature makes of each letter: 1 sharp, -1 flat (a letter it leaves alone is not in it). */
function signatureOf(key: ParsedKey | null | undefined): Record<string, number> {
  const signature: Record<string, number> = {};
  const count = key?.accidentals ?? 0;
  for (let i = 0; i < Math.abs(count); i++) signature[(count > 0 ? SHARP_ORDER : FLAT_ORDER)[i]!] = count > 0 ? 1 : -1;
  return signature;
}

/** What a line or space of the staff plays over a chord. */
export interface LaneTone {
  /** Steps above the bottom line of the treble staff (E4 is 0), as in the game. */
  step: number;
  midi: number;
  /** The note as it is written there: its letter, the flats or sharps it is played with, and its octave ("Bb4", "E#4"). */
  name: string;
  /** What the note is against the chord ("R", "b3", "9"...), and what kind of note that is. */
  degree: string;
  role: NoteRole;
  /** One of the notes offered at the level chosen: the lane is lit, and playing in it counts. */
  lit: boolean;
  /** The sign the note needs on the staff, where it is not what the key signature gives that line or space. */
  sign: "sharp" | "flat" | "natural" | null;
}

/**
 * How many letters above the root a note of the chord or its scale is written, by its distance in
 * semitones: a minor third is a third (two letters up), an augmented fourth a fourth. Where the
 * distance could be written two ways, both are given, the likelier first: three semitones are a
 * minor third, but over a major third a raised 9th; six are a raised 4th beside a perfect fifth
 * and a flattened fifth without one; eight a flattened 6th beside a perfect fifth and a raised
 * fifth without one.
 */
function lettersUp(interval: number, chord: ParsedChord, fifth: boolean): number[] {
  switch (interval) {
    case 0:
      return [0];
    case 1:
    case 2:
      return [1];
    case 3:
      return chord.intervals.includes(4) ? [1, 2] : [2, 1];
    case 4:
      return [2];
    case 5:
      return [3];
    case 6:
      return fifth ? [3, 4] : [4, 3];
    case 7:
      return [4];
    case 8:
      return fifth ? [5, 4] : [4, 5];
    case 9:
      return [5];
    default:
      return [6];
  }
}

/** Which notes are written first: one that is lit before one that is not, then the more telling kind. */
const RANK: Record<NoteRole, number> = { root: 0, chord: 1, tension: 2, scale: 3, avoid: 4, outside: 5 };

/**
 * What each line and space of the staff from `low` to `high` plays over a chord, and whether it
 * is lit: `guide` is the chord's guide at the level chosen (chord tones, extensions, the scale,
 * or everything), with the scale that goes with it.
 *
 * The chord and its scale are spelled a letter to a note, up from the root: the chord tones
 * first, then the rest, each on the letter it is written on, or on its other spelling's where
 * that one is taken. A scale with more notes than letters (the eight of a diminished scale)
 * leaves the last of them out. A letter the scale has no note for (a five-note scale leaves two)
 * plays what the key signature gives it; such a lane is lit only where every note is ("all notes").
 */
export function chordLanes(chord: ParsedChord, guide: NoteGuide, key: ParsedKey | null | undefined, low: number, high: number): LaneTone[] {
  const fifth = chord.intervals.includes(7) || guide.notes[mod12(chord.root + 7)]!.role !== "outside";
  const rootLetter = Math.max(0, LETTERS.indexOf(chord.rootName[0] ?? "C"));
  const tones = Array.from({ length: 12 }, (_, interval) => ({ interval, note: guide.notes[mod12(chord.root + interval)]! }))
    .filter((t) => t.note.role !== "outside")
    .sort((a, b) => Number(b.note.enabled) - Number(a.note.enabled) || RANK[a.note.role] - RANK[b.note.role] || a.interval - b.interval);
  /** The note written on each letter: its pitch class. */
  const written = new Map<number, number>();
  for (const { interval, note } of tones) {
    const letter = lettersUp(interval, chord, fifth)
      .map((up) => (rootLetter + up) % 7)
      .find((l) => !written.has(l));
    if (letter !== undefined) written.set(letter, note.pc);
  }
  const signature = signatureOf(key);

  const lanes: LaneTone[] = [];
  for (let step = low; step <= high; step++) {
    // (The bottom line is E4: the 30th letter up from C0.)
    const place = 30 + step;
    const letter = ((place % 7) + 7) % 7;
    const natural = 12 * (Math.floor(place / 7) + 1) + NATURAL[letter]!;
    const inKey = signature[LETTERS[letter]!] ?? 0;
    const pc = written.get(letter);
    // How far the written note is from the letter's natural: a flat, a sharp, at most two of them.
    let bend = pc === undefined ? inKey : mod12(pc - natural + 18) - 6;
    if (Math.abs(bend) > 2) bend = inKey;
    const midi = natural + bend;
    const note = guide.notes[mod12(midi)]!;
    lanes.push({
      step,
      midi,
      name: LETTERS[letter]! + (bend > 0 ? "#".repeat(bend) : "b".repeat(-bend)) + Math.floor(place / 7),
      degree: note.degree,
      role: note.role,
      lit: note.enabled,
      sign: bend === inKey ? null : bend > 0 ? "sharp" : bend < 0 ? "flat" : "natural",
    });
  }
  return lanes;
}

/**
 * What the lines and spaces play where there is no chord to play over (a bar marked N.C.): the
 * notes of the key signature. Nothing is lit there, and nothing played there is graded.
 */
export function keyLanes(key: ParsedKey | null | undefined, low: number, high: number): LaneTone[] {
  const signature = signatureOf(key);
  const lanes: LaneTone[] = [];
  for (let step = low; step <= high; step++) {
    const place = 30 + step;
    const letter = ((place % 7) + 7) % 7;
    const bend = signature[LETTERS[letter]!] ?? 0;
    lanes.push({
      step,
      midi: 12 * (Math.floor(place / 7) + 1) + NATURAL[letter]! + bend,
      name: LETTERS[letter]! + (bend > 0 ? "#" : bend < 0 ? "b" : "") + Math.floor(place / 7),
      degree: "",
      role: "outside",
      lit: false,
      sign: null,
    });
  }
  return lanes;
}

/**
 * The five notes of a key's pentatonic scale, as pitch classes: the major pentatonic of a major
 * key (1 2 3 5 6), the minor pentatonic of a minor one (1 b3 4 5 b7), which are the same five
 * notes as its relative major's.
 */
export function keyPentatonic(key: ParsedKey): number[] {
  const major = key.minor ? mod12(key.tonic + 3) : key.tonic;
  return [0, 2, 4, 7, 9].map((interval) => mod12(major + interval));
}

/**
 * Improvising on the key's pentatonic scale: the same five notes lit through every chord, which
 * is how a tune is first played over by ear. The lanes play the notes of the key; the five of
 * the pentatonic are lit. `guide` is the guide of the chord of the moment (null where there is
 * none): each note is still said, and coloured, as what it is against that chord, so that the
 * five are seen to change their meaning as the chords go by. `shown` is the key signature on the
 * staff, where that is not the key itself (a tune with no key given): the signs are against it.
 */
export function pentatonicLanes(key: ParsedKey, guide: NoteGuide | null, low: number, high: number, shown: ParsedKey | null | undefined = key): LaneTone[] {
  const five = new Set(keyPentatonic(key));
  const onStaff = signatureOf(shown);
  return keyLanes(key, low, high).map((lane) => {
    const note = guide?.notes[mod12(lane.midi)];
    const bend = lane.name.includes("#") ? 1 : lane.name.slice(1).includes("b") ? -1 : 0;
    const inKey = onStaff[lane.name[0]!] ?? 0;
    return {
      ...lane,
      degree: note?.degree ?? "",
      role: note?.role ?? "scale",
      lit: five.has(mod12(lane.midi)),
      sign: bend === inKey ? null : bend > 0 ? "sharp" : bend < 0 ? "flat" : "natural",
    };
  });
}

// --- Grading ----------------------------------------------------------------

export interface ImprovResult {
  /** Touches made, and how many of them were in a lit lane: the notes played. */
  notes: number;
  inside: number;
  /** The notes played, by what they were against their chords. (A touch out of the lanes plays nothing, and is no note.) */
  byRole: Record<NoteRole, number>;
  /** The share of the touches that were in a lit lane (0 to 1); null when there were none. */
  accuracy: number | null;
  score: number;
  /** The longest run of notes in lit lanes. */
  longest: number;
  /** S to D by the accuracy, as the melody is ranked; null when too little was played to say. */
  rank: "S" | "A" | "B" | "C" | "D" | null;
  /** How many notes it takes to be ranked: one for every bar of the chorus, and never fewer than four. */
  enough: number;
}

/** One chorus of improvising: every touch, and whether it was in a lit lane. */
export class ImprovRun {
  notes = 0;
  inside = 0;
  score = 0;
  /** Notes in lit lanes one after another, now and at the longest. */
  run = 0;
  longest = 0;
  readonly byRole: Record<NoteRole, number> = { root: 0, chord: 0, tension: 0, scale: 0, avoid: 0, outside: 0 };

  /** `bars`: how many bars the chorus has, which says how many notes are enough to be ranked. */
  constructor(readonly bars: number) {}

  /**
   * A touch in a lane. In a lit one it is a note played: it counts, and scores more the longer the
   * run of such notes it is part of. In one that is not lit nothing is played: the touch counts
   * against the playing, and the run is over.
   */
  play(tone: { role: NoteRole; lit: boolean }): { inside: boolean; points: number } {
    this.notes++;
    if (!tone.lit) {
      this.run = 0;
      return { inside: false, points: 0 };
    }
    this.byRole[tone.role]++;
    this.inside++;
    this.run++;
    this.longest = Math.max(this.longest, this.run);
    const points = Math.round(100 * (1 + Math.min(this.run, 50) / 50));
    this.score += points;
    return { inside: true, points };
  }

  result(): ImprovResult {
    const accuracy = this.notes ? this.inside / this.notes : null;
    const enough = Math.max(4, this.bars);
    const rank = accuracy === null || this.inside < enough ? null : accuracy >= 0.95 ? "S" : accuracy >= 0.88 ? "A" : accuracy >= 0.75 ? "B" : accuracy >= 0.6 ? "C" : "D";
    return { notes: this.notes, inside: this.inside, byRole: { ...this.byRole }, accuracy, score: this.score, longest: this.longest, rank, enough };
  }
}
