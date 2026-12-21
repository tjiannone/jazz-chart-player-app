import { describe, expect, it } from "vitest";
import { parseChord } from "../src";

const iv = (s: string) => parseChord(s)?.intervals;

describe("parseChord", () => {
  it.each([
    ["C", [0, 4, 7]],
    ["Cmaj7", [0, 4, 7, 11]],
    ["CΔ", [0, 4, 7, 11]],
    ["C∆7", [0, 4, 7, 11]], // U+2206, not the Greek letter
    ["C△", [0, 4, 7, 11]],
    ["C^7", [0, 4, 7, 11]],
    ["CM7", [0, 4, 7, 11]],
    ["C6", [0, 4, 7, 9]],
    ["C69", [0, 4, 7, 9, 14]],
    ["C6/9", [0, 4, 7, 9, 14]],
    ["Cm7", [0, 3, 7, 10]],
    ["C-7", [0, 3, 7, 10]],
    ["Cmin7", [0, 3, 7, 10]],
    ["Cm6", [0, 3, 7, 9]],
    ["Cm(maj7)", [0, 3, 7, 11]],
    ["CmMaj7", [0, 3, 7, 11]],
    ["Cm9", [0, 3, 7, 10, 14]],
    ["Cm11", [0, 3, 7, 10, 14, 17]],
    ["C7", [0, 4, 7, 10]],
    ["C9", [0, 4, 7, 10, 14]],
    ["C13", [0, 4, 7, 10, 14, 21]],
    ["C7b9", [0, 4, 7, 10, 13]],
    ["C7#9", [0, 4, 7, 10, 15]],
    ["C7(b9,#11)", [0, 4, 7, 10, 13, 18]],
    ["C7#11", [0, 4, 7, 10, 18]],
    ["C7alt", [0, 4, 10, 13, 15, 20]],
    ["C7#5", [0, 4, 8, 10]],
    ["C+7", [0, 4, 8, 10]],
    ["Caug", [0, 4, 8]],
    ["Cm7b5", [0, 3, 6, 10]],
    ["Cø", [0, 3, 6, 10]],
    ["Cø7", [0, 3, 6, 10]],
    ["Cdim7", [0, 3, 6, 9]],
    ["Co7", [0, 3, 6, 9]],
    ["C°", [0, 3, 6, 9]],
    ["Csus4", [0, 5, 7]],
    ["C7sus4", [0, 5, 7, 10]],
    ["C9sus", [0, 5, 7, 10, 14]],
    ["Cadd9", [0, 4, 7, 14]],
  ])("%s", (symbol, expected) => {
    expect(iv(symbol)).toEqual(expected);
  });

  it("reads roots with accidentals", () => {
    expect(parseChord("Bb7")?.root).toBe(10);
    expect(parseChord("F#m7")?.root).toBe(6);
    expect(parseChord("Ebmaj7")?.root).toBe(3);
  });

  it("reads slash chords", () => {
    const c = parseChord("C7/E")!;
    expect(c.root).toBe(0);
    expect(c.bass).toBe(4);
    expect(parseChord("F/A")?.bass).toBe(9);
  });

  it("classifies families", () => {
    expect(parseChord("Dm7")?.family).toBe("minor");
    expect(parseChord("G7")?.family).toBe("dominant");
    expect(parseChord("Bm7b5")?.family).toBe("half-diminished");
    expect(parseChord("Bm7-5")?.family).toBe("half-diminished");
    expect(parseChord("G7sus4")?.family).toBe("sus");
  });

  it("rejects nonsense", () => {
    expect(parseChord("Hello")).toBeNull();
    expect(parseChord("Cxyz")).toBeNull();
    expect(parseChord("")).toBeNull();
  });
});
