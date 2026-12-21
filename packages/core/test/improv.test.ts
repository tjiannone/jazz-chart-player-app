import { describe, expect, it } from "vitest";
import { defaultScaleFor, noteGuide, parseChord, SCALES } from "../src";

const enabled = (symbol: string, level: Parameters<typeof noteGuide>[1], choice?: Parameters<typeof noteGuide>[2]) =>
  noteGuide(parseChord(symbol)!, level, choice)
    .notes.filter((n) => n.enabled)
    .map((n) => n.pc);

describe("improv guide", () => {
  it("chord tones only", () => {
    expect(enabled("Cmaj7", "chord-tones")).toEqual([0, 4, 7, 11]);
    expect(enabled("G7", "chord-tones")).toEqual([2, 5, 7, 11]);
  });

  it("adds good extensions but not avoid notes", () => {
    const pcs = enabled("Cmaj7", "extensions");
    expect(pcs).toContain(2); // 9
    expect(pcs).toContain(9); // 13
    expect(pcs).not.toContain(5); // natural 11 is an avoid note on maj7
    const dm7 = enabled("Dm7", "extensions");
    expect(dm7).toContain(7); // 11 is fine on minor
  });

  it("picks idiomatic default scales", () => {
    const d = (s: string) => defaultScaleFor(parseChord(s)!);
    expect(d("Dm7")).toBe("dorian");
    expect(d("G7")).toBe("mixolydian");
    expect(d("G7alt")).toBe("altered");
    expect(d("G7b9")).toBe("phrygian-dominant");
    expect(d("G13b9")).toBe("half-whole");
    expect(d("Bm7b5")).toBe("locrian");
    expect(d("Bdim7")).toBe("whole-half");
    expect(d("F7#11")).toBe("lydian-dominant");
    expect(d("Cm6")).toBe("melodic-minor");
  });

  it("full scale level offers the 7 scale notes", () => {
    expect(enabled("Dm7", "scale")).toEqual([0, 2, 4, 5, 7, 9, 11]);
  });

  it("honours a user-chosen scale and root", () => {
    // A7alt with Bb melodic minor = A altered
    const pcs = enabled("A7", "scale", { scaleId: "melodic-minor", root: 10 });
    expect(pcs).toEqual([0, 1, 3, 5, 7, 9, 10].sort((a, b) => a - b));
  });

  it("labels degrees", () => {
    const g = noteGuide(parseChord("C7#9")!, "scale");
    expect(g.notes[3]!.degree).toBe("#9");
    expect(noteGuide(parseChord("Cm7")!, "scale").notes[3]!.degree).toBe("b3");
  });

  it("scale library is well formed", () => {
    for (const s of SCALES) {
      expect(s.intervals[0]).toBe(0);
      expect([...s.intervals].sort((a, b) => a - b)).toEqual(s.intervals);
    }
  });
});
