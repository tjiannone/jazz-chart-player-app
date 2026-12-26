import { barTimeline } from "./chart";
import type { ParsedKey } from "./key";
import { parsePitch } from "./melody";
import type { Arrangement } from "./arrange";
import type { Chart, MelodyEvent } from "./types";

/**
 * The tune as a game: its melody played by touch on the staff itself. Every line and space of
 * the staff is a lane; a note is played by touching its line or space as it arrives, and a long
 * note by keeping the finger there to its end. This module is the rules (which notes there are,
 * what a touch hits, how it is judged and scored); the web app draws it and feeds it touches.
 */

/** A note of the game: a note of the tune as it is played, placed on the staff. */
export interface GameNote {
  index: number;
  /** When it starts and how long it lasts, in seconds from the top of the chorus (a pickup included). */
  time: number;
  duration: number;
  /** Its length as written, in beats (tied notes together): what kind of note it is drawn as. */
  beats: number;
  midi: number;
  /** Where its head sits: steps above the bottom line of the treble staff (E4 is 0, middle C is -2, the top line F5 is 8). */
  step: number;
  /** The sign written in front of it, as notation would: only where the key signature and the bar so far don't already say it. */
  sign: "sharp" | "flat" | "natural" | null;
  /** Long enough to be held: the finger stays down to its end. */
  hold: boolean;
  /** The melody notes of the chart it stands for (several when tied). */
  ids: string[];
}

/** A note lasting at least this long (in seconds) is held, not tapped. */
export const HOLD_FROM = 0.5;

const LETTERS = "CDEFGAB";
const SHARP_ORDER = "FCGDAEB";
const FLAT_ORDER = "BEADGCF";

/** What the key signature makes of a letter: 1 sharp, -1 flat, 0 natural. */
function signatureOf(key: ParsedKey | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  const n = key?.accidentals ?? 0;
  for (let i = 0; i < Math.abs(n); i++) out[(n > 0 ? SHARP_ORDER : FLAT_ORDER)[i]!] = n > 0 ? 1 : -1;
  return out;
}

/** Where the signs of a key signature sit on the treble staff, in the order they are written (steps above the bottom line). */
export function keySignatureSteps(key: ParsedKey | null | undefined): { sign: "sharp" | "flat"; step: number }[] {
  const n = key?.accidentals ?? 0;
  const steps = n > 0 ? [8, 5, 9, 6, 3, 7, 4] : [4, 7, 3, 6, 2, 5, 1];
  return steps.slice(0, Math.abs(n)).map((step) => ({ sign: n > 0 ? ("sharp" as const) : ("flat" as const), step }));
}

/**
 * The notes of the game for a tune as arranged (swing and ties as they are played), at a tempo.
 * `chart` gives each note its spelling, and so its place on the staff.
 */
export function gameNotes(chart: Chart, arrangement: Arrangement, tempo: number, key?: ParsedKey | null): GameNote[] {
  const { bars } = barTimeline(chart);
  const signature = signatureOf(key);
  const seconds = 60 / tempo;
  const events = arrangement.events.filter((e): e is MelodyEvent => e.track === "melody").sort((a, b) => a.time - b.time);
  const out: GameNote[] = [];
  let barNow = -1;
  /** Signs written so far in this bar, by staff step: they last to the bar line. */
  let written = new Map<number, number>();
  for (const e of events) {
    const [barIndex, noteIndex] = (e.ids[0] ?? "").split("-").map(Number);
    const spelled = parsePitch(bars[barIndex!]?.melody?.[noteIndex!]?.pitch ?? "");
    if (!spelled) continue;
    if (barIndex !== barNow) {
      barNow = barIndex!;
      written = new Map();
    }
    const step = (spelled.octave - 4) * 7 + LETTERS.indexOf(spelled.letter) - 2;
    const acc = spelled.accidental === "#" ? 1 : spelled.accidental === "b" ? -1 : spelled.accidental === "##" ? 2 : spelled.accidental === "bb" ? -2 : 0;
    const standing = written.get(step) ?? signature[spelled.letter] ?? 0;
    const sign = acc === standing ? null : acc > 0 ? "sharp" : acc < 0 ? "flat" : "natural";
    if (sign) written.set(step, acc);
    const duration = e.duration * seconds;
    const beats = e.ids.reduce((sum, id) => {
      const [b, n] = id.split("-").map(Number);
      return sum + (bars[b!]?.melody?.[n!]?.beats ?? 0);
    }, 0);
    out.push({ index: out.length, time: e.time * seconds, duration, beats, midi: e.midi, step, sign, hold: duration >= HOLD_FROM, ids: e.ids });
  }
  return out;
}

// --- The melody as it is written ---------------------------------------------

export type NoteValue = "w" | "h" | "q" | "8" | "16";

/** One sign of the melody as it is written: a note (or one piece of a note too long for a single sign), or a rest. */
export interface WrittenSign {
  /** When it stands, in seconds from the top of the chorus, as it is played. */
  time: number;
  value: NoteValue;
  dotted: boolean;
  rest: boolean;
  /** A note's place on the staff (steps above the bottom line); a rest has none. */
  step: number;
  /** The note of the game it belongs to (-1 for a rest), and whether it is that note's first sign: the one that is played. The signs after it are tied to it, and held. */
  note: number;
  first: boolean;
  /** The sign before it is tied into it. */
  tied: boolean;
  /** 1: stem up; -1: stem down; 0: none (a whole note, a rest). */
  stem: 1 | -1 | 0;
  /** The beam it is under (an index into `beams`), or -1: an eighth or a sixteenth with none has a flag. */
  beam: number;
  /** The triplet it is one of (an index into `triplets`), or -1. */
  triplet: number;
  /** A rest that fills its bar is written in the middle of it: when the bar begins and ends. */
  bar?: [from: number, to: number];
}

export interface WrittenLine {
  signs: WrittenSign[];
  /** Each beam: the signs under it, in order. */
  beams: number[][];
  /** Each triplet: its signs, in order. */
  triplets: number[][];
}

const VALUES: [beats: number, value: NoteValue, dotted: boolean][] = [
  [4, "w", false],
  [3, "h", true],
  [2, "h", false],
  [1.5, "q", true],
  [1, "q", false],
  [0.75, "8", true],
  [0.5, "8", false],
  [0.25, "16", false],
];

/** A length as the signs it takes to write it, tied together: 2.5 beats is a half note and an eighth. */
export function writtenValues(beats: number): { value: NoteValue; dotted: boolean; beats: number }[] {
  const out: { value: NoteValue; dotted: boolean; beats: number }[] = [];
  let left = beats;
  for (const [b, value, dotted] of VALUES) {
    while (left >= b - 1e-6) {
      out.push({ value, dotted, beats: b });
      left -= b;
    }
  }
  if (left > 0.1 || out.length === 0) out.push({ value: "16", dotted: false, beats: Math.max(left, 0.25) });
  return out;
}

const onTripletGrid = (beats: number) => Math.abs(beats * 12 - Math.round(beats * 12)) < 1e-6;
const isTripletValue = (beats: number) => Math.abs(beats * 4 - Math.round(beats * 4)) > 1e-6 && onTripletGrid(beats);

/** The triplets of a bar: runs of notes on the triplet grid that together fill half a beat, one, two or four. For each note, its group, or -1. */
function tripletGroups(line: { beats: number }[]): number[] {
  const group = line.map(() => -1);
  let g = 0;
  for (let i = 0; i < line.length; i++) {
    if (!isTripletValue(line[i]!.beats)) continue;
    let sum = 0;
    let end = -1;
    for (let j = i; j < line.length && onTripletGrid(line[j]!.beats) && sum < 4 + 1e-6; j++) {
      sum += line[j]!.beats;
      if ([0.5, 1, 2, 4].some((span) => Math.abs(sum - span) < 1e-6)) {
        end = j + 1;
        break;
      }
    }
    if (end < 0) continue; // an incomplete triplet: written as near as can be
    for (let k = i; k < end; k++) group[k] = g;
    g++;
    i = end - 1;
  }
  return group;
}

/**
 * The melody as it is written, sign by sign, for the game to draw as notation: note values with
 * their dots, a note too long for one sign as several tied together, rests, stems, beams (within
 * the beat, never across a rest, as on the app's own sheet) and triplets. Each sign stands where
 * it is played: an off-beat eighth where the band's swing puts it.
 */
export function writtenLine(chart: Chart, arrangement: Arrangement, notes: GameNote[], tempo: number): WrittenLine {
  const { bars, timing } = barTimeline(chart);
  const seconds = 60 / tempo;
  const pickup = arrangement.pickupBeats;
  const played = (beat: number) => {
    const inForm = beat - pickup;
    const whole = Math.floor(inForm + 1e-9);
    return (Math.abs(inForm - whole - 0.5) < 1e-6 ? whole + arrangement.swing + pickup : beat) * seconds;
  };
  /** Which note of the game a note of the chart belongs to, and whether it is the first of it. */
  const owner = new Map<string, { note: number; first: boolean }>();
  notes.forEach((n) => n.ids.forEach((id, k) => owner.set(id, { note: n.index, first: k === 0 })));

  const signs: WrittenSign[] = [];
  const beams: number[][] = [];
  const triplets: number[][] = [];
  bars.forEach((bar, barIndex) => {
    const at = timing[barIndex]!;
    const line = bar.melody ?? [];
    if (!line.some((n) => n.pitch)) {
      // Nothing to play in this bar: a whole rest, in the middle of it. (A silent pickup is not written.)
      if (!at.pickup) {
        signs.push({ time: at.startBeat * seconds, value: "w", dotted: false, rest: true, step: 4, note: -1, first: false, tied: false, stem: 0, beam: -1, triplet: -1, bar: [at.startBeat * seconds, (at.startBeat + at.beats) * seconds] });
      }
      return;
    }
    const groups = tripletGroups(line);
    const firstTriplet = triplets.length;
    /** The signs of this bar, each with the beat of the bar it starts on. */
    const here: { index: number; beat: number }[] = [];
    let pos = 0;
    line.forEach((n, i) => {
      const spelled = n.pitch ? parsePitch(n.pitch) : null;
      const own = spelled ? owner.get(`${barIndex}-${i}`) : undefined;
      const inTriplet = groups[i]! >= 0;
      // (A triplet's note is written as the note it is three-for-two of.)
      const drawn = inTriplet ? [{ ...writtenValues(n.beats * 1.5)[0]!, beats: n.beats }] : writtenValues(n.beats);
      let piecePos = pos;
      drawn.forEach((piece, k) => {
        const first = !!own?.first && k === 0;
        const index = signs.length;
        signs.push({
          // The sign that is played stands exactly where the game's note does.
          time: first ? notes[own!.note]!.time : played(at.startBeat + piecePos),
          value: piece.value,
          dotted: piece.dotted,
          rest: !spelled,
          step: spelled ? (spelled.octave - 4) * 7 + LETTERS.indexOf(spelled.letter) - 2 : 4,
          note: own ? own.note : -1,
          first,
          tied: !!own && !first,
          stem: 0,
          beam: -1,
          triplet: inTriplet ? firstTriplet + groups[i]! : -1,
        });
        if (inTriplet) (triplets[firstTriplet + groups[i]!] ??= []).push(index);
        here.push({ index, beat: piecePos });
        piecePos += piece.beats;
      });
      pos += n.beats;
    });

    // Beams: within the beat, and never across a rest; a triplet's notes under one of their own.
    const short = (sign: WrittenSign) => !sign.rest && (sign.value === "8" || sign.value === "16");
    let run: number[] = [];
    let runBeat = -1;
    const close = () => {
      if (run.length > 1) {
        for (const index of run) signs[index]!.beam = beams.length;
        beams.push(run);
      }
      run = [];
    };
    for (const { index, beat } of here) {
      const sign = signs[index]!;
      const beamable = short(sign) && sign.triplet < 0;
      const inBeat = Math.floor(beat + 1e-6);
      if (!beamable || inBeat !== runBeat) close();
      if (beamable) run.push(index);
      runBeat = beamable ? inBeat : -1;
    }
    close();
    for (let t = firstTriplet; t < triplets.length; t++) {
      // (Only what is next to each other: a rest in the middle of a triplet breaks its beam.)
      for (const index of triplets[t] ?? []) {
        if (short(signs[index]!)) run.push(index);
        else close();
      }
      close();
    }
  });

  // Stems: up for a note below the middle line, down for one on it or above; under a beam, all
  // the way the note furthest from the middle line would have it.
  for (const sign of signs) if (!sign.rest && sign.value !== "w") sign.stem = sign.step < 4 ? 1 : -1;
  for (const beam of beams) {
    let furthest = beam[0]!;
    for (const index of beam) if (Math.abs(signs[index]!.step - 4) > Math.abs(signs[furthest]!.step - 4)) furthest = index;
    for (const index of beam) signs[index]!.stem = signs[furthest]!.step < 4 ? 1 : -1;
  }
  return { signs, beams, triplets };
}

/** The lanes to show: the staff itself, and as far beyond it as the tune goes, with a lane to spare. */
export function laneRange(notes: GameNote[]): { low: number; high: number } {
  let low = -1;
  let high = 9;
  for (const n of notes) {
    low = Math.min(low, n.step - 1);
    high = Math.max(high, n.step + 1);
  }
  return { low, high };
}

export type Judgement = "perfect" | "great" | "good" | "miss";

/** How far from a note's time (in seconds, either side) a touch may fall for each judgement. */
export const WINDOWS: Record<Exclude<Judgement, "miss">, number> = { perfect: 0.05, great: 0.1, good: 0.16 };

export function judge(offBy: number): Judgement {
  const d = Math.abs(offBy);
  return d <= WINDOWS.perfect ? "perfect" : d <= WINDOWS.great ? "great" : d <= WINDOWS.good ? "good" : "miss";
}

const POINTS: Record<Judgement, number> = { perfect: 300, great: 200, good: 100, miss: 0 };
const WORTH: Record<Judgement, number> = { perfect: 1, great: 0.75, good: 0.5, miss: 0 };
/** What a held note adds when it is held to its end. */
const HELD_POINTS = 150;

export type NoteState = "waiting" | "hit" | "holding" | "held" | "dropped" | "missed";

export interface GameEvent {
  kind: "hit" | "miss" | "held" | "dropped";
  note: number;
  judgement?: Judgement;
  /** Seconds early (negative) or late (positive), for a hit. */
  offBy?: number;
}

export interface GameResult {
  score: number;
  /** 0 to 1: every note perfect, and every long note held, is 1. */
  accuracy: number;
  maxCombo: number;
  counts: Record<Judgement, number>;
  /** Long notes let go too soon. */
  dropped: number;
  notes: number;
  rank: "S" | "A" | "B" | "C" | "D";
  /** Not one note missed or dropped. */
  fullCombo: boolean;
}

export interface GameOptions {
  /** A touch on the line or space next to a note's own still plays it. */
  lenient: boolean;
}

/** One play-through: takes touches and the passing of time, and keeps the score. Times are in seconds, as the notes'. */
export class GameRun {
  readonly notes: GameNote[];
  readonly state: NoteState[];
  /** How each note was judged, once it has been. */
  readonly judged: (Judgement | null)[];
  score = 0;
  combo = 0;
  maxCombo = 0;
  readonly counts: Record<Judgement, number> = { perfect: 0, great: 0, good: 0, miss: 0 };
  dropped = 0;
  /** The first note not yet over and done with: nothing before it needs looking at. */
  private first = 0;
  /** The long note each finger is holding. */
  private holds = new Map<number, number>();
  /** The lane each finger is in. */
  private lanes = new Map<number, number>();

  constructor(
    notes: GameNote[],
    private options: GameOptions = { lenient: false },
  ) {
    this.notes = notes;
    this.state = notes.map(() => "waiting");
    this.judged = notes.map(() => null);
  }

  private reach(): number {
    return this.options.lenient ? 1 : 0;
  }

  /** The note a touch in this lane at this time plays: the earliest waiting one in reach, its own lane before a neighbour's. */
  private target(lane: number, time: number): GameNote | null {
    let neighbour: GameNote | null = null;
    for (let i = this.first; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (n.time - time > WINDOWS.good) break;
      if (this.state[i] !== "waiting" || time - n.time > WINDOWS.good) continue;
      if (n.step === lane) return n;
      if (!neighbour && Math.abs(n.step - lane) <= this.reach()) neighbour = n;
    }
    return neighbour;
  }

  /** A finger comes down in a lane (or, already down, slides into it). */
  touch(finger: number, lane: number, time: number): GameEvent[] {
    const events = this.advance(time);
    this.lanes.set(finger, lane);
    const n = this.target(lane, time);
    if (!n) return events;
    // (A finger that slides onto a new note lets go of the one it was holding.)
    events.push(...this.letGo(finger, time));
    const offBy = time - n.time;
    const judgement = judge(offBy);
    this.judged[n.index] = judgement;
    this.counts[judgement]++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.score += Math.round(POINTS[judgement] * (1 + Math.min(this.combo, 50) / 50));
    if (n.hold) {
      this.state[n.index] = "holding";
      this.holds.set(finger, n.index);
    } else this.state[n.index] = "hit";
    events.push({ kind: "hit", note: n.index, judgement, offBy });
    return events;
  }

  /** A finger that is down moves to another lane: it may slide onto the next note, and leaves a long note it strays from. */
  move(finger: number, lane: number, time: number): GameEvent[] {
    if (this.lanes.get(finger) === lane) return this.advance(time);
    const held = this.holds.get(finger);
    const events: GameEvent[] = [];
    // (A held note forgives the lane next to its own, whatever the level: a finger is not a point.)
    if (held !== undefined && Math.abs(this.notes[held]!.step - lane) > 1) events.push(...this.letGo(finger, time));
    events.push(...this.touch(finger, lane, time));
    return events;
  }

  /** A finger is lifted. */
  release(finger: number, time: number): GameEvent[] {
    const events = this.advance(time);
    events.push(...this.letGo(finger, time));
    this.lanes.delete(finger);
    return events;
  }

  /** How long before its end a long note may be let go and still count as held. */
  private static slack(n: GameNote): number {
    return Math.min(0.3, Math.max(0.14, n.duration * 0.25));
  }

  private letGo(finger: number, time: number): GameEvent[] {
    const held = this.holds.get(finger);
    if (held === undefined) return [];
    this.holds.delete(finger);
    if (this.state[held] !== "holding") return [];
    const n = this.notes[held]!;
    if (time >= n.time + n.duration - GameRun.slack(n)) return [this.finish(n)];
    this.state[held] = "dropped";
    this.dropped++;
    this.combo = 0;
    return [{ kind: "dropped", note: held }];
  }

  private finish(n: GameNote): GameEvent {
    this.state[n.index] = "held";
    this.score += HELD_POINTS;
    return { kind: "held", note: n.index };
  }

  /** Time passes: a note gone by untouched is missed; a long note held to its end is done. */
  advance(time: number): GameEvent[] {
    const events: GameEvent[] = [];
    for (let i = this.first; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (n.time - time > WINDOWS.good) break;
      if (this.state[i] === "waiting" && time - n.time > WINDOWS.good) {
        this.state[i] = "missed";
        this.judged[i] = "miss";
        this.counts.miss++;
        this.combo = 0;
        events.push({ kind: "miss", note: i });
      } else if (this.state[i] === "holding" && time >= n.time + n.duration) {
        for (const [finger, held] of this.holds) if (held === i) this.holds.delete(finger);
        events.push(this.finish(n));
      }
    }
    while (this.first < this.notes.length && !["waiting", "holding"].includes(this.state[this.first]!)) this.first++;
    return events;
  }

  /** Whether every note has been played or has gone by. */
  get over(): boolean {
    return this.state.every((s) => s !== "waiting" && s !== "holding");
  }

  result(): GameResult {
    const total = this.notes.length;
    let worth = 0;
    this.notes.forEach((n, i) => {
      const w = WORTH[this.judged[i] ?? "miss"];
      // A long note is half its start and half its being held.
      worth += n.hold ? w * (this.state[i] === "held" ? 1 : 0.5) : w;
    });
    const accuracy = total ? worth / total : 0;
    const rank = accuracy >= 0.95 ? "S" : accuracy >= 0.88 ? "A" : accuracy >= 0.75 ? "B" : accuracy >= 0.6 ? "C" : "D";
    return {
      score: this.score,
      accuracy,
      maxCombo: this.maxCombo,
      counts: { ...this.counts },
      dropped: this.dropped,
      notes: total,
      rank,
      fullCombo: total > 0 && this.counts.miss === 0 && this.dropped === 0 && this.over,
    };
  }
}
