import { describe, expect, it } from "vitest";
import { arrange, gameNotes, GameRun, HOLD_FROM, judge, keySignatureSteps, laneRange, parseChartText, parseKey, WINDOWS, type GameNote } from "../src";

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
