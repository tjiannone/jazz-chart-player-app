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
