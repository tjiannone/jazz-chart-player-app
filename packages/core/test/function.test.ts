import { describe, expect, it } from "vitest";
import { chartFunctions, chordSlots, harmonicFunctions, parseChartText, parseKey } from "../src";

const LETTER = { tonic: "T", subdominant: "S", dominant: "D" } as const;
/** "Dm7 | G7 | Cmaj7" in a key -> "S D T" (a dash where no function is clear). */
const read = (bars: string, key: string | null) => {
  const chords = bars.split("|").flatMap((b) => b.trim().split(/\s+/).filter(Boolean)).map((symbol) => ({ symbol }));
  return harmonicFunctions(chords, key ? parseKey(key) : null).map((f) => (f ? LETTER[f] : "-")).join(" ");
};

describe("what each chord is doing", () => {
  it("reads a ii–V–I, in major and in minor", () => {
    expect(read("Dm7 | G7 | Cmaj7 | Cmaj7", "C")).toBe("S D T T");
    expect(read("Dm7b5 | G7b9 | Cm6 | Cm6", "Cm")).toBe("S D T T");
  });

  it("gives the chords of the key the function of their degree", () => {
    expect(read("C | G | Am | F | Em | Dm | Bm7b5 | C", "C")).toBe("T D T S T S D T");
    expect(read("Cm | Fm | Abmaj7 | Ebmaj7 | Dm7b5 | G7 | Cm", "Cm")).toBe("T S S T S D T");
  });

  it("sees secondary dominants and tritone substitutes, each with its ii", () => {
    // A7 is V of Dm; Em7 before it is its ii.
    expect(read("Cmaj7 | Em7 A7 | Dm7 | G7", "C")).toBe("T S D S D");
    // Db7 stands in for G7.
    expect(read("Dm7 | Db7 | Cmaj7 | Cmaj7", "C")).toBe("S D T T");
    // A chain of dominants, each the V of the next.
    expect(read("D7 | G7 | C7 | F7 | Bbmaj7", "Bb")).toBe("D D D D T");
    // A dominant that does not resolve is still one when its ii sets it up...
    expect(read("Em7b5 | A7 | Cm7 | F7 | Bbmaj7", "Bb")).toBe("S D S D T");
    // ...and II7 is the V of V even when ii comes between.
    expect(read("C6 | D7 | Dm7 | G7", "C")).toBe("T D S D");
  });

  it("knows the blues: I7 is home, IV7 the move away", () => {
    expect(read("F7 | Bb7 | F7 | F7 | Bb7 | Bb7 | F7 | D7 | Gm7 | C7 | F7 D7 | Gm7 C7", "F")).toBe("T S T T S S T D S D T D S D");
    // With its own ii in front, bar 4 really is a V of IV.
    expect(read("F7 | Cm7 F7 | Bb7 | Bb7 | F7", "F")).toBe("T S D S S T");
    // No key written: a blues is in the key of its first chord.
    expect(read("F7 | Bb7 | F7 | F7 | Bb7 | Bb7 | F7 | D7 | Gm7 | C7 | F7 D7 | Gm7 C7", null)).toBe("T S T T S S T D S D T D S D");
  });

  it("follows a tune through its keys", () => {
    const steps = "Bmaj7 D7 | Gmaj7 Bb7 | Ebmaj7 | Am7 D7 | Gmaj7 Bb7 | Ebmaj7 F#7 | Bmaj7 | Fm7 Bb7 | Ebmaj7 | Am7 D7 | Gmaj7 | C#m7 F#7 | Bmaj7 | Fm7 Bb7 | Ebmaj7 | C#m7 F#7";
    const want = "T D T D T S D T D T D T S D T S D T S D T S D T S D";
    expect(read(steps, "B")).toBe(want);
    expect(read(steps, null)).toBe(want);
    // A new key, and the chords that belong to it: Gm7 is vi of B flat, not a stranger to C.
    expect(read("Cmaj7 | Ebmaj7 F7 | Bbmaj7 | Gm7 | Cm7 F7 | Bbmaj7 | Dm7 G7", "C")).toBe("T S D T T S D T S D");
  });

  it("knows the borrowed chords", () => {
    expect(read("Cmaj7 | Fm6 | Cmaj7 | Abmaj7 | Bb7 | Cmaj7", "C")).toBe("T S T S S T");
    // The back door, with its ii.
    expect(read("Cmaj7 | Fm7 Bb7 | Cmaj7 | Cmaj7", "C")).toBe("T S D T T");
  });

  it("lets a diminished chord be a dominant only where it leads up a semitone", () => {
    expect(read("Cmaj7 | C#°7 | Dm7 | G7", "C")).toBe("T D S D");
    expect(read("Bb7 | B°7 | F7/C | F7", "F")).toBe("S D T T");
    // Passing down between iii and ii: no function of its own.
    expect(read("Em7 | Eb°7 | Dm7 | G7", "C")).toBe("T - S D");
  });

  it("leaves alone what has no function: silence, a chord from nowhere", () => {
    expect(read("N.C. | Cmaj7 | N.C. | G7", "C")).toBe("- T - D");
    expect(read("Dm7 | Dm7 | Ebm7 | Ebm7 | Dm7", "Dm")).toBe("T T - - T");
    expect(read("", "C")).toBe("");
  });

  it("turns the form round: the last chord leads to the first, a pickup leads in", () => {
    // C7 at the end goes to the F the tune starts on.
    expect(read("Fmaj7 | Dm7 | Gm7 | C7", "F")).toBe("T T S D");
    const chart = parseChartText("key: F\npickup: 1\n| C7 | Fmaj7 | Gm7 | Am7 | Bbmaj7 |\n").chart;
    const functions = chartFunctions(chart, parseKey("F"));
    expect(functions).toHaveLength(chordSlots(chart).length);
    expect(functions.map((f) => (f ? LETTER[f] : "-")).join(" ")).toBe("D T S T S");
  });

  it("gives a chord held over several bars one function", () => {
    expect(read("G7 | G7 | G7 | Cmaj7", "C")).toBe("D D D T");
  });
});
