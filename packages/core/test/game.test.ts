import { describe, expect, it } from "vitest";
import { arrange, gameNotes, GameRun, HOLD_FROM, judge, keySignatureSteps, laneRange, parseChartText, parseKey, WINDOWS, writtenLine, writtenValues, type GameNote } from "../src";

const TUNE = `title: Game test
key: F
time: 4/4

| F6 | Gm7 C7 | F6 | C7 |
m| F4 A4 C5 Bb4 | B4:2 Bb4 B4 | A4:4~ | A4:2 r:2 |
`;

function notesOf(text: string, tempo = 120, feel: "even8" | "swing" = "even8") {
  const { chart } = parseChartText(text);
  const key = parseKey(chart.key);
  return gameNotes(chart, arrange(chart, { feel, countInBars: 1, seed: 1, key }), tempo, key);
}

/** Notes made by hand: one a second from 1s, in the given lanes; `long` ones last 0.8s. */
const line = (steps: number[], long: number[] = []): GameNote[] =>
  steps.map((step, index) => ({ index, time: 1 + index, duration: long.includes(index) ? 0.8 : 0.3, beats: long.includes(index) ? 2 : 1, midi: 60 + step, step, sign: null, hold: long.includes(index), ids: [`0-${index}`] }));

describe("the tune as notes of the game", () => {
  const notes = notesOf(TUNE);

  it("puts every note on its line or space of the treble staff", () => {
    // F4 is the first space, A4 the second, C5 the third, Bb4 the middle line.
    expect(notes.slice(0, 4).map((n) => n.step)).toEqual([1, 3, 5, 4]);
    expect(notes.slice(0, 4).map((n) => n.midi)).toEqual([65, 69, 72, 70]);
  });

  it("writes a sign only where the key and the bar so far don't say it", () => {
    // In F the B is flat: no sign on Bb. B natural takes one; the Bb after it in the bar takes a flat; the B after that a natural again.
    expect(notes.slice(3, 7).map((n) => n.sign)).toEqual([null, "natural", "flat", "natural"]);
  });

  it("times the notes in seconds at the tempo, and joins tied notes into one", () => {
    expect(notes[1]!.time).toBeCloseTo(0.5, 5);
    const tied = notes[notes.length - 1]!;
    // A whole note tied to a half: six beats, three seconds at 120 (less the hair of air before the next note).
    expect(tied.ids).toEqual(["2-0", "3-0"]);
    expect(tied.beats).toBe(6);
    expect(notes.slice(0, 5).map((n) => n.beats)).toEqual([1, 1, 1, 1, 2]);
    expect(tied.duration).toBeGreaterThan(2.9);
    expect(notes).toHaveLength(8);
  });

  it("makes long notes held and short ones tapped, by how long they last", () => {
    expect(notes.map((n) => n.hold)).toEqual([false, false, false, false, true, false, false, true]);
    expect(notesOf(TUNE, 60)[0]!.hold).toBe(true); // a quarter at 60 lasts a second
    expect(HOLD_FROM).toBeGreaterThan(0.4);
  });

  it("swings the off-beat eighths as the band does", () => {
    const even = notesOf("| C |\nm| C5:0.5 D5:0.5 E5:3 |", 120, "even8");
    const swung = notesOf("| C |\nm| C5:0.5 D5:0.5 E5:3 |", 120, "swing");
    expect(even[1]!.time).toBeCloseTo(0.25, 5);
    expect(swung[1]!.time).toBeGreaterThan(0.3);
  });

  it("shows the staff and as far beyond it as the tune goes", () => {
    expect(laneRange(notes)).toEqual({ low: -1, high: 9 });
    expect(laneRange(notesOf("| C |\nm| A3 C4 C6 r |"))).toEqual({ low: -5, high: 13 });
  });

  it("knows where a key signature's signs sit", () => {
    expect(keySignatureSteps(parseKey("Bb"))).toEqual([{ sign: "flat", step: 4 }, { sign: "flat", step: 7 }]);
    expect(keySignatureSteps(parseKey("D")).map((s) => s.step)).toEqual([8, 5]);
    expect(keySignatureSteps(parseKey("C"))).toEqual([]);
  });
});

describe("judging a touch", () => {
  it("goes by how far from the note's time it falls, early or late alike", () => {
    expect(judge(0.02)).toBe("perfect");
    expect(judge(-0.08)).toBe("great");
    expect(judge(0.15)).toBe("good");
    expect(judge(-0.3)).toBe("miss");
    expect(WINDOWS.perfect).toBeLessThan(WINDOWS.great);
  });
});

describe("a play-through", () => {
  it("plays a note touched in its lane in time, and scores it", () => {
    const run = new GameRun(line([2, 4, 6]));
    expect(run.touch(1, 2, 1.01)).toEqual([{ kind: "hit", note: 0, judgement: "perfect", offBy: expect.closeTo(0.01, 5) }]);
    run.release(1, 1.1);
    expect(run.state[0]).toBe("hit");
    expect(run.combo).toBe(1);
    expect(run.score).toBeGreaterThan(300);
  });

  it("ignores a touch in the wrong lane or at the wrong time, and misses a note that goes by", () => {
    const run = new GameRun(line([2, 4]));
    expect(run.touch(1, 5, 1.0)).toEqual([]); // wrong lane
    run.release(1, 1.05);
    expect(run.advance(1.3)).toEqual([{ kind: "miss", note: 0 }]);
    expect(run.touch(1, 4, 1.5)).toEqual([]); // the next note is not due yet
    run.release(1, 1.55);
    expect(run.state).toEqual(["missed", "waiting"]);
    expect(run.combo).toBe(0);
  });

  it("forgives the lane next door only when asked to", () => {
    expect(new GameRun(line([4])).touch(1, 5, 1)).toEqual([]);
    const easy = new GameRun(line([4]), { lenient: true });
    expect(easy.touch(1, 5, 1)[0]).toMatchObject({ kind: "hit", note: 0 });
    // Its own lane comes first: of two notes due together-ish, the one in the lane touched.
    const pair = new GameRun([{ ...line([4])[0]!, time: 1 }, { ...line([5])[0]!, index: 1, time: 1.1 }], { lenient: true });
    expect(pair.touch(1, 5, 1.05)[0]).toMatchObject({ note: 1 });
  });

  it("takes repeated notes one at a time, the earliest first", () => {
    const fast: GameNote[] = [0, 1, 2].map((i) => ({ ...line([4])[0]!, index: i, time: 1 + i * 0.12 }));
    const run = new GameRun(fast);
    expect(run.touch(1, 4, 1.05)[0]).toMatchObject({ note: 0 });
    run.release(1, 1.08);
    expect(run.touch(1, 4, 1.13)[0]).toMatchObject({ note: 1 });
  });

  it("holds a long note to its end, and counts it dropped if let go early", () => {
    const run = new GameRun(line([3, 3], [0, 1]));
    run.touch(1, 3, 1);
    expect(run.state[0]).toBe("holding");
    // Kept down to the end: done without lifting.
    expect(run.advance(1.85)).toEqual([{ kind: "held", note: 0 }]);
    run.release(1, 1.9);
    run.touch(1, 3, 2);
    expect(run.release(1, 2.3)).toEqual([{ kind: "dropped", note: 1 }]);
    expect(run.dropped).toBe(1);
    expect(run.combo).toBe(0);
  });

  it("counts a long note as held when it is let go just before its end", () => {
    const run = new GameRun(line([3], [0]));
    run.touch(1, 3, 1);
    expect(run.release(1, 1.7)).toEqual([{ kind: "held", note: 0 }]);
  });

  it("lets a finger slide from one note onto the next", () => {
    const run = new GameRun(line([3, 5], [0]));
    run.touch(1, 3, 1);
    // Sliding two lanes up as the next note arrives: the long note is done (near enough its end), the next is played.
    const events = run.move(1, 5, 1.98);
    expect(events.map((e) => e.kind)).toEqual(["held", "hit"]);
    expect(run.combo).toBe(2);
  });

  it("keeps a long note while the finger wobbles into the next lane, and drops it when it strays", () => {
    const run = new GameRun(line([3], [0]));
    run.touch(1, 3, 1);
    expect(run.move(1, 4, 1.2)).toEqual([]);
    expect(run.move(1, 6, 1.3)).toEqual([{ kind: "dropped", note: 0 }]);
  });

  it("takes two fingers at once", () => {
    const run = new GameRun(line([2, 6], [0]));
    run.touch(1, 2, 1);
    // (The first finger never left: its long note ran to its end on the way.)
    expect(run.touch(2, 6, 2.0)).toEqual([{ kind: "held", note: 0 }, { kind: "hit", note: 1, judgement: "perfect", offBy: 0 }]);
    expect(run.state).toEqual(["held", "hit"]);
  });

  it("sums up: a perfect run is 100%, rank S, a full combo", () => {
    const notes = line([1, 2, 3, 4], [2]);
    const run = new GameRun(notes);
    for (const n of notes) {
      run.touch(1, n.step, n.time);
      run.release(1, n.time + n.duration);
    }
    const r = run.result();
    expect(r).toMatchObject({ accuracy: 1, rank: "S", fullCombo: true, maxCombo: 4, notes: 4, dropped: 0 });
    expect(r.counts).toEqual({ perfect: 4, great: 0, good: 0, miss: 0 });
    expect(run.over).toBe(true);
  });

  it("marks a run down for late touches, misses and dropped notes", () => {
    const notes = line([1, 2, 3, 4], [3]);
    const run = new GameRun(notes);
    run.touch(1, 1, 1.08); // great
    run.release(1, 1.1);
    run.advance(2.5); // the second goes by
    run.touch(1, 3, 3.14); // good
    run.release(1, 3.2);
    run.touch(1, 4, 4); // perfect, then let go at once
    run.release(1, 4.1);
    const r = run.result();
    expect(r.counts).toEqual({ perfect: 1, great: 1, good: 1, miss: 1 });
    expect(r.accuracy).toBeCloseTo((0.75 + 0 + 0.5 + 0.5) / 4, 5);
    expect(r.fullCombo).toBe(false);
    expect(r.rank).toBe("D");
  });
});

describe("the melody as it is written", () => {
  const written = (text: string, tempo = 120, feel: "even8" | "swing" = "even8") => {
    const { chart } = parseChartText(text);
    const key = parseKey(chart.key);
    const arrangement = arrange(chart, { feel, countInBars: 1, seed: 1, key });
    const notes = gameNotes(chart, arrangement, tempo, key);
    return { ...writtenLine(chart, arrangement, notes, tempo), notes, arrangement };
  };

  it("writes a length as the signs it takes, longest first", () => {
    expect(writtenValues(2.5).map((v) => `${v.value}${v.dotted ? "." : ""}`)).toEqual(["h", "8"]);
    expect(writtenValues(3).map((v) => `${v.value}${v.dotted ? "." : ""}`)).toEqual(["h."]);
    expect(writtenValues(1.75).map((v) => `${v.value}${v.dotted ? "." : ""}`)).toEqual(["q.", "16"]);
    expect(writtenValues(4).map((v) => v.value)).toEqual(["w"]);
  });

  it("gives every note its value and its stem: up below the middle line, down on it and above, none on a whole note", () => {
    const { signs } = written(TUNE);
    expect(signs.map((s) => (s.rest ? "r" : "") + s.value)).toEqual(["q", "q", "q", "q", "h", "q", "q", "w", "h", "rh"]);
    // F4 and A4 are below the middle line; C5 above it, Bb4 on it; the whole note has no stem, nor has a rest.
    expect(signs.map((s) => s.stem)).toEqual([1, 1, -1, -1, -1, -1, -1, 0, 1, 0]);
    expect(signs.slice(0, 4).map((s) => s.step)).toEqual([1, 3, 5, 4]);
  });

  it("ties the signs of one sounding note together: only the first of them is played", () => {
    const { signs, notes } = written(TUNE);
    const whole = signs[7]!;
    const half = signs[8]!;
    expect(whole).toMatchObject({ first: true, tied: false, note: notes.length - 1 });
    expect(half).toMatchObject({ first: false, tied: true, note: notes.length - 1 });
    expect(whole.time).toBe(notes[notes.length - 1]!.time);
    // The half note stands at the start of its bar: bar 4, twelve beats in, six seconds at 120.
    expect(half.time).toBeCloseTo(6, 5);
    // A note too long for one sign: a half note and an eighth, tied.
    const long = written("| C |\nm| C5:2.5 D5:0.5 E5 |").signs;
    expect(long.map((s) => s.value)).toEqual(["h", "8", "8", "q"]);
    expect(long.map((s) => s.tied)).toEqual([false, true, false, false]);
    expect(long[1]!.time).toBeCloseTo(1, 5);
  });

  it("beams eighths and sixteenths within the beat, and never across a rest", () => {
    const { signs, beams } = written("| C |\nm| C5:0.5 D5:0.5 E5:0.5 r:0.5 G4:0.5 A4:0.5 B4:0.25 C5:0.25 D5:0.5 |");
    expect(beams).toEqual([[0, 1], [4, 5], [6, 7, 8]]);
    // The eighth before the rest stands alone: it keeps its flag.
    expect(signs[2]!.beam).toBe(-1);
    expect(signs[3]).toMatchObject({ rest: true, value: "8", stem: 0 });
    // Under a beam the stems go one way: up for G4 and A4, down for B4 C5 D5 (D5 is furthest from the middle line).
    expect([4, 5].map((i) => signs[i]!.stem)).toEqual([1, 1]);
    expect([6, 7, 8].map((i) => signs[i]!.stem)).toEqual([-1, -1, -1]);
    expect([6, 7, 8].map((i) => signs[i]!.value)).toEqual(["16", "16", "8"]);
  });

  it("writes a triplet as three eighths under one beam, marked as a triplet", () => {
    const { signs, beams, triplets } = written("| C |\nm| C5:1/3 D5:1/3 E5:1/3 G4:2 r |");
    expect(triplets).toEqual([[0, 1, 2]]);
    expect(beams).toEqual([[0, 1, 2]]);
    expect(signs.slice(0, 3).map((s) => s.value)).toEqual(["8", "8", "8"]);
    expect(signs.slice(0, 3).map((s) => s.triplet)).toEqual([0, 0, 0]);
    expect(signs[1]!.time).toBeCloseTo((1 / 3) * 0.5, 5);
    expect(signs[3]!.triplet).toBe(-1);
  });

  it("puts a whole rest in the middle of a bar with nothing to play", () => {
    const { signs } = written("| C | F | G |\nm| C5:4 | | D5:4 |");
    expect(signs.map((s) => (s.rest ? "r" : "") + s.value)).toEqual(["w", "rw", "w"]);
    expect(signs[1]!.bar).toEqual([2, 4]);
    expect(signs[1]!.note).toBe(-1);
  });

  it("stands a rest and a tied sign on the off-beat where the band's swing puts it", () => {
    const even = written("| C |\nm| C5:1.5 r:0.5 D5:2 |", 120, "even8");
    const swung = written("| C |\nm| C5:1.5 r:0.5 D5:2 |", 120, "swing");
    expect(even.signs[1]).toMatchObject({ rest: true, value: "8" });
    expect(even.signs[1]!.time).toBeCloseTo(0.75, 5);
    expect(swung.signs[1]!.time).toBeCloseTo((1 + swung.arrangement.swing) * 0.5, 5);
    expect(swung.arrangement.swing).toBeGreaterThan(0.55);
  });
});
