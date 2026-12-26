import type { GameNote } from "./game";

/**
 * Sight-reading practice: the melody read from the page and played on a keyboard. The page
 * shows a line at a time and the keyboard only the keys the tune needs; this is the part
 * that says what a key pressed is worth.
 *
 * There are two ways to go through a tune. At your own pace, the notes are taken in order:
 * the next one waits until its key is pressed, and a wrong key leaves it waiting. With the
 * band, the notes go by in time: a key counts for a note of its pitch that is due about then.
 */

const BLACK = new Set([1, 3, 6, 8, 10]);

/**
 * The keys a keyboard needs for a tune: from the white key at or under its lowest note to the
 * white key at or over its highest. (A keyboard starts and ends on a white key.) A tune of
 * narrow compass is given keys either side until there are `least` white ones, so that the
 * keys are not wider than a hand can take in; one with no notes gets none.
 */
export function keyRange(notes: { midi: number }[], least = 8): { low: number; high: number } | null {
  if (notes.length === 0) return null;
  let low = Math.min(...notes.map((n) => n.midi));
  let high = Math.max(...notes.map((n) => n.midi));
  if (BLACK.has(low % 12)) low--;
  if (BLACK.has(high % 12)) high++;
  const whites = () => {
    let count = 0;
    for (let m = low; m <= high; m++) if (!BLACK.has(m % 12)) count++;
    return count;
  };
  // (Above first: a tune sits more often at the bottom of what it could use than at the top.)
  for (let above = true; whites() < least; above = !above) {
    if (above) high += BLACK.has((high + 1) % 12) ? 2 : 1;
    else low -= BLACK.has((low + 11) % 12) ? 2 : 1;
  }
  return { low, high };
}

/** How a note was read: right the first time; right after a wrong key (a slip); or, with the band, gone by unplayed. */
export type ReadMark = "right" | "slip" | "missed";

/** With the band, a key may come this long before its note is due (in seconds). */
export const READ_EARLY = 0.3;
/** And this long after, or for most of the note's length if that is longer. */
export const READ_LATE = 0.35;
const lateBy = (note: GameNote) => Math.max(READ_LATE, note.duration * 0.6);

/** One go at reading a tune: which notes have been played, and how. */
export class SightReading {
  /** How each note was read, by its index; nothing yet for one still to come. */
  readonly marks: (ReadMark | undefined)[];
  /** At your own pace: the note waiting to be played (the number of notes, when all are done). */
  cursor = 0;
  /** Wrong keys pressed so far, in all. */
  wrong = 0;
  /** Wrong keys pressed while the note at the cursor has been waiting. */
  private tries = 0;
  /** With the band: where in the chorus this go began. Notes that start before it are not part of it (a pickup, when the chorus comes round again). */
  private since = -Infinity;

  constructor(readonly notes: GameNote[]) {
    this.marks = notes.map(() => undefined);
  }

  get done(): boolean {
    return this.cursor >= this.notes.length;
  }

  /**
   * At your own pace: a key against the note that is waiting. The right key marks it (as a
   * slip, if wrong keys came first) and moves on to the next; a wrong one leaves it waiting.
   */
  step(midi: number): { right: boolean; note: number | null } {
    const note = this.notes[this.cursor];
    if (!note) return { right: false, note: null };
    if (midi !== note.midi) {
      this.tries++;
      this.wrong++;
      return { right: false, note: note.index };
    }
    this.marks[this.cursor] = this.tries > 0 ? "slip" : "right";
    this.cursor++;
    this.tries = 0;
    return { right: true, note: note.index };
  }

  /**
   * With the band: the note a key would count for at a moment (in seconds from the top of the
   * chorus), or null. That is a note of its pitch that has not been played and is due about
   * then: the nearest, if there are two.
   *
   * `round` asks it of the chorus to come, for a key that is early for its first note while the
   * band is still ending the chorus before: what was played this time round does not count
   * against it, and notes before `round` (a pickup, which is played once) are not in it.
   */
  due(midi: number, time: number, round?: number): number | null {
    let best: GameNote | null = null;
    for (const note of this.notes) {
      if (note.time - READ_EARLY > time) break;
      if (note.midi !== midi || time > note.time + lateBy(note)) continue;
      if (round === undefined ? this.marks[note.index] !== undefined || note.time < this.since - 1e-6 : note.time < round - 1e-6) continue;
      if (!best || Math.abs(note.time - time) < Math.abs(best.time - time)) best = note;
    }
    return best ? best.index : null;
  }

  /** With the band: a key at a moment. It counts for the note that is due (see `due`); with none due, it is a wrong key. */
  playAt(midi: number, time: number): { right: boolean; note: number | null } {
    const index = this.due(midi, time);
    if (index === null) {
      this.wrong++;
      return { right: false, note: null };
    }
    this.marks[index] = "right";
    return { right: true, note: index };
  }

  /** With the band: the notes that have gone by unplayed by this moment are missed. Says whether any were. */
  passTo(time: number): boolean {
    let any = false;
    for (const note of this.notes) {
      if (note.time + lateBy(note) >= time || note.time < this.since - 1e-6) continue;
      if (this.marks[note.index] === undefined) {
        this.marks[note.index] = "missed";
        any = true;
      }
    }
    return any;
  }

  /** Go to a note, to play on from there: what was marked from it on is cleared. */
  moveTo(index: number): void {
    this.cursor = Math.max(0, Math.min(this.notes.length, index));
    this.tries = 0;
    for (let i = this.cursor; i < this.marks.length; i++) this.marks[i] = undefined;
  }

  /**
   * Start again from the top, with nothing marked. With the band, `since` is where in the chorus
   * the new go begins (in seconds from its top): notes that start before it are left out of it.
   */
  reset(since = -Infinity): void {
    this.moveTo(0);
    this.wrong = 0;
    this.since = since;
  }

  /** How it is going: notes read right the first time, slips, notes missed, and how many notes there are in this go. */
  get tally(): { right: number; slip: number; missed: number; total: number } {
    const count = (mark: ReadMark) => this.marks.filter((m) => m === mark).length;
    return { right: count("right"), slip: count("slip"), missed: count("missed"), total: this.notes.filter((n) => n.time >= this.since - 1e-6).length };
  }
}
