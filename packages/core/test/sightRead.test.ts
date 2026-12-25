import { describe, expect, it } from "vitest";
import { arrange, gameNotes, keyRange, parseChartText, parseKey, READ_EARLY, READ_LATE, SightReading } from "../src";

/** An eight-bar tune made for these tests: quarters, a tied note over a bar line, a rest, a repeated pitch. */
const TUNE = `title: Reading Test
key: C
time: 4/4

| C | F | G7 | C |
m| C4 D4 E4 F4 | G4:2 G4 A4~ | A4 r B4 C5 | C5:4 |
`;

function notesOf(text = TUNE, tempo = 120) {
  const { chart } = parseChartText(text);
  const key = parseKey(chart.key);
  return gameNotes(chart, arrange(chart, { feel: "even8", countInBars: 1, seed: 1, key }), tempo, key);
}

describe("the keys a tune needs", () => {
  it("run from the white key at or under the lowest note to the white key at or over the highest", () => {
    // C#4 to Bb4: the black keys at the ends bring in the white ones beyond them.
    expect(keyRange([{ midi: 61 }, { midi: 70 }, { midi: 65 }], 1)).toEqual({ low: 60, high: 71 });
    expect(keyRange([{ midi: 60 }, { midi: 72 }])).toEqual({ low: 60, high: 72 });
  });

  it("are at least an octave of white keys, added above first and then below", () => {
    // E4 to G4 is three white keys: five more, taken in turn from above and below.
    const range = keyRange([{ midi: 64 }, { midi: 67 }])!;
    let whites = 0;
    for (let m = range.low; m <= range.high; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) whites++;
    expect(whites).toBe(8);
    expect(range).toEqual({ low: 60, high: 72 });
    expect(range.low).toBeLessThan(64);
    expect(range.high).toBeGreaterThan(67);
  });

  it("are none for a tune with no notes", () => {
    expect(keyRange([])).toBeNull();
  });
});

describe("reading at your own pace", () => {
  it("takes the notes in order, a tied note as one, and skips the rests", () => {
    const notes = notesOf();
    // C D E F | G G A~ | ~A (rest) B C | C: the tied A is one note to play.
    expect(notes.map((n) => n.midi)).toEqual([60, 62, 64, 65, 67, 67, 69, 71, 72, 72]);
    const run = new SightReading(notes);
    for (const n of notes) expect(run.step(n.midi).right).toBe(true);
    expect(run.done).toBe(true);
    expect(run.tally).toEqual({ right: 10, slip: 0, missed: 0, total: 10 });
  });

  it("leaves a note waiting at a wrong key, and marks it a slip when it is then played", () => {
    const run = new SightReading(notesOf());
    expect(run.step(62)).toEqual({ right: false, note: 0 });
    expect(run.cursor).toBe(0);
    expect(run.step(61).right).toBe(false);
    expect(run.step(60)).toEqual({ right: true, note: 0 });
    expect(run.cursor).toBe(1);
    expect(run.marks[0]).toBe("slip");
    // The slip belongs to that note alone: the next one, played right away, is right.
    expect(run.step(62).right).toBe(true);
    expect(run.marks[1]).toBe("right");
    expect(run.wrong).toBe(2);
  });

  it("wants the same key again for a note repeated", () => {
    const run = new SightReading(notesOf());
    for (const m of [60, 62, 64, 65]) run.step(m);
    expect(run.step(67).right).toBe(true);
    expect(run.cursor).toBe(5);
    expect(run.step(67).right).toBe(true);
    expect(run.cursor).toBe(6);
  });

  it("takes nothing more once every note is played", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    for (const n of notes) run.step(n.midi);
    expect(run.step(60)).toEqual({ right: false, note: null });
    expect(run.wrong).toBe(0);
  });

  it("goes to a note to play on from there, clearing what was marked from it on", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    for (const n of notes.slice(0, 6)) run.step(n.midi);
    run.moveTo(4);
    expect(run.cursor).toBe(4);
    expect(run.marks.slice(0, 6)).toEqual(["right", "right", "right", "right", undefined, undefined]);
    run.reset();
    expect(run.cursor).toBe(0);
    expect(run.marks.every((m) => m === undefined)).toBe(true);
  });
});

describe("reading with the band", () => {
  it("takes a key for the note of its pitch that is due about then", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    // Each note a little early or late: all count.
    notes.forEach((n, i) => expect(run.playAt(n.midi, n.time + (i % 2 ? 0.12 : -0.1))).toEqual({ right: true, note: n.index }));
    expect(run.tally.right).toBe(10);
    expect(run.wrong).toBe(0);
  });

  it("does not take a key of another pitch, or one that comes too early or too late", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    const d = notes[1]!; // D4, a quarter note at 120: half a second long
    expect(run.playAt(64, d.time).right).toBe(false);
    expect(run.playAt(d.midi, d.time - READ_EARLY - 0.05).right).toBe(false);
    expect(run.playAt(d.midi, d.time + READ_LATE + 0.05).right).toBe(false);
    expect(run.wrong).toBe(3);
    expect(run.playAt(d.midi, d.time + READ_LATE - 0.02).right).toBe(true);
  });

  it("lets a long note be played for most of its length", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    const long = notes[9]!; // the whole note at the end: two seconds
    expect(long.duration).toBeGreaterThan(1.5);
    expect(run.playAt(long.midi, long.time + long.duration * 0.55).right).toBe(true);
  });

  it("gives a key to the nearer of two notes of the same pitch, and each note only once", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    const [first, second] = [notes[4]!, notes[5]!]; // G4 (two beats), then G4 again
    expect(run.playAt(67, second.time - 0.05).note).toBe(second.index);
    expect(run.playAt(67, first.time + 0.05).note).toBe(first.index);
    // Both are played now: a third G is a wrong key.
    expect(run.playAt(67, second.time).right).toBe(false);
  });

  it("marks the notes that go by unplayed as missed, and leaves the ones still due", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    run.playAt(notes[0]!.midi, notes[0]!.time);
    // A fifth of a second into the third note: the second is over, the third can still be played late.
    const now = notes[2]!.time + 0.2;
    expect(run.passTo(now)).toBe(true);
    expect(run.marks.slice(0, 4)).toEqual(["right", "missed", undefined, undefined]);
    expect(run.passTo(now)).toBe(false);
    expect(run.tally).toEqual({ right: 1, slip: 0, missed: 1, total: 10 });
  });

  it("can be asked what a key early for the chorus to come would count for", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    for (const n of notes) run.playAt(n.midi, n.time);
    // Every note is played: nothing is due any more this time round.
    expect(run.due(60, -0.05)).toBeNull();
    // But the chorus is coming round, and its first note is a C: a key a little early counts for that.
    expect(run.due(60, -0.05, 0)).toBe(0);
    expect(run.due(62, -0.05, 0)).toBeNull();
    // A chorus that starts after a pickup of two notes does not have them in it.
    expect(run.due(60, -0.05, notes[2]!.time)).toBeNull();
    expect(run.due(64, notes[2]!.time - 0.05, notes[2]!.time)).toBe(2);
  });

  it("leaves out the notes that start before the go began (a pickup, when the chorus comes round)", () => {
    const notes = notesOf();
    const run = new SightReading(notes);
    // The band comes round to the third note: the first two are not part of this go.
    run.reset(notes[2]!.time);
    // A key for the second of them, at its own time, counts for nothing.
    expect(run.playAt(notes[1]!.midi, notes[1]!.time).right).toBe(false);
    expect(run.passTo(notes[5]!.time)).toBe(true);
    expect(run.marks.slice(0, 4)).toEqual([undefined, undefined, "missed", "missed"]);
    expect(run.tally.total).toBe(8);
    // The third note itself is in it, even played a little early.
    run.reset(notes[2]!.time);
    expect(run.playAt(notes[2]!.midi, notes[2]!.time - 0.1)).toEqual({ right: true, note: 2 });
  });
});
