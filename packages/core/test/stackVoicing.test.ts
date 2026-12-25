import { describe, expect, it } from "vitest";
import {
  arrange, chordSlots, EXAMPLE_CHARTS, GUIDE_ZONE, HARMONY_MODES, isNoChord, parseChartText, parseChord, parseKey, stackPositions, stackTones, stackVoicings,
} from "../src";

const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const spell = (v: number[]) => v.map((n) => NAMES[n % 12]! + (Math.floor(n / 12) - 1)).join(" ");
const chords = (list: string) => list.split(" ").map((s) => parseChord(s)!);
const C = parseKey("C");
/** The notes of the voicing of a C chord, by name, in the order they are stacked. */
const tones = (symbol: string, toMinor = false) => stackTones(parseChord(symbol)!, C, toMinor).map((iv) => NAMES[iv]).join(" ");
/** Which position a voicing is in: A stands on the chord's 3rd, B on its 7th. */
const position = (symbol: string, voicing: number[]) => {
  const chord = parseChord(symbol)!;
  return (voicing[0]! - chord.root + 120) % 12 === stackTones(chord)[0] ? "A" : "B";
};

describe("the four notes of a rootless A/B voicing", () => {
  it("are the seventh chord on the chord's 3rd: its 3rd, 5th, 7th and 9th", () => {
    expect(tones("Cmaj7")).toBe("E G B D"); // an E minor seventh
    expect(tones("Cm7")).toBe("Eb G Bb D"); // an Eb major seventh
    expect(tones("C7")).toBe("E G Bb D"); // an E half-diminished
    expect(tones("CmMaj7")).toBe("Eb G B D");
    expect(tones("Cm7b5")).toBe("Eb Gb Bb D");
    expect(tones("Cdim7")).toBe("Eb Gb A D");
    expect(tones("Cmaj7#5")).toBe("E Ab B D");
  });

  it("take a 6th chord's 6th for the 7th, and fill a triad out as a 6/9 chord or with its 7th", () => {
    expect(tones("C6")).toBe("E G A D");
    expect(tones("Cm6")).toBe("Eb G A D");
    expect(tones("C")).toBe("E G A D");
    expect(tones("Cm")).toBe("Eb G Bb D");
    expect(tones("Caug")).toBe("E Ab Bb D");
  });

  it("take the 9th the symbol names, and b9 on a plain dominant going to a minor chord", () => {
    expect(tones("C7b9")).toBe("E G Bb Db");
    expect(tones("C7#9")).toBe("E G Bb Eb");
    expect(tones("C7", true)).toBe("E G Bb Db");
    // Only a plain one: a dominant that names its own colours keeps them.
    expect(tones("C9", true)).toBe("E G Bb D");
    expect(tones("C13", true)).toBe("E A Bb D");
  });

  it("let a colour the symbol names take the fifth's place", () => {
    expect(tones("C13")).toBe("E A Bb D");
    expect(tones("C7#11")).toBe("E Gb Bb D");
    expect(tones("C7b9b13")).toBe("E Ab Bb Db");
    expect(tones("C13b9")).toBe("E A Bb Db");
    expect(tones("Cmaj7#11")).toBe("E Gb B D");
    expect(tones("Cm11")).toBe("Eb F Bb D");
    // An altered dominant: 3rd, b13, 7th and #9.
    expect(tones("C7alt")).toBe("E Ab Bb Eb");
  });

  it("put a suspended chord's 4th where the 3rd would be", () => {
    expect(tones("C7sus4")).toBe("F G Bb D"); // G minor seventh over C
    expect(tones("Csus2")).toBe("D G Bb"); // its 2nd is its 9th: played once
  });

  it("never include the written root", () => {
    const symbols = new Set(["C5", "Cadd9", "C9sus4", "Cm9", "Cmaj9", "C69", "C7b5", "C7#5"]);
    for (const example of EXAMPLE_CHARTS) for (const slot of chordSlots(parseChartText(example.text).chart)) if (!isNoChord(slot.symbol)) symbols.add(slot.symbol);
    expect(symbols.size).toBeGreaterThan(30);
    for (const symbol of symbols) {
      const chord = parseChord(symbol);
      if (!chord) continue;
      for (const toMinor of [false, true]) expect(stackTones(chord, C, toMinor), symbol).not.toContain(0);
    }
  });
});

describe("its two positions", () => {
  it("are the stack from its own root (3 5 7 9) and in second inversion (7 9 3 5)", () => {
    const cmaj7 = parseChord("Cmaj7")!;
    expect(stackPositions(cmaj7.root, stackTones(cmaj7)).map(spell)).toEqual(["E3 G3 B3 D4", "B3 D4 E4 G4"]);
    const g7 = parseChord("G7")!;
    expect(stackPositions(g7.root, stackTones(g7)).map(spell)).toEqual(["B3 D4 F4 A4", "F3 A3 B3 D4"]);
  });

  it("sit inside the zone, lowest note first", () => {
    for (const symbol of ["Dbmaj7", "D7", "Ebm7", "E7b9", "F13", "F#m7b5", "Abmaj7", "A7alt", "Bbm6", "Bdim7"]) {
      const chord = parseChord(symbol)!;
      for (const v of stackPositions(chord.root, stackTones(chord))) {
        expect(v[0], symbol).toBeGreaterThanOrEqual(GUIDE_ZONE.low);
        expect(v[0], symbol).toBeLessThanOrEqual(GUIDE_ZONE.high);
        expect(v[v.length - 1], symbol).toBeLessThanOrEqual(GUIDE_ZONE.top);
        expect([...v].sort((a, b) => a - b), symbol).toEqual(v);
      }
    }
  });
});

describe("voice leading between the positions", () => {
  /** How far each voice moves from one chord to the next, in semitones. */
  const moves = (a: number[], b: number[]) => a.map((n, i) => Math.abs(n - b[i]!));

  it("alternates them through a ii-V-I, every voice holding or moving by step, in every key", () => {
    for (let root = 0; root < 12; root++) {
      const key = NAMES[root]!;
      const list = [`${NAMES[(root + 2) % 12]}m7`, `${NAMES[(root + 7) % 12]}7`, `${key}maj7`];
      const v = stackVoicings(chords(list.join(" ")), parseKey(key));
      const positions = list.map((symbol, i) => position(symbol, v[i]!)).join("");
      expect(["ABA", "BAB"], key).toContain(positions);
      for (const [a, b] of [[v[0]!, v[1]!], [v[1]!, v[2]!]]) for (const d of moves(a!, b!)) expect(d, `${key}: ${spell(a!)} > ${spell(b!)}`).toBeLessThanOrEqual(2);
    }
  });

  it("does the same in minor, the dominant taking its b9", () => {
    const v = stackVoicings(chords("Dm7b5 G7 Cm6"), parseKey("Cm"));
    expect(v.map(spell)).toEqual(["C4 E4 F4 Ab4", "B3 D4 F4 Ab4", "A3 D4 Eb4 G4"]);
    expect(["Dm7b5", "G7", "Cm6"].map((symbol, i) => position(symbol, v[i]!)).join("")).toBe("BAB");
  });

  it("leads the last chord of the chorus back into the first", () => {
    const list = "Cmaj7 A7 Dm7 G7";
    const v = stackVoicings(chords(list), C);
    expect(v.map(spell)).toEqual(["E3 G3 B3 D4", "G3 Bb3 Db4 E4", "F3 A3 C4 E4", "F3 A3 B3 D4"]);
    // Round the turnaround, the last chord into the first included, no voice moves more than a third.
    v.forEach((voicing, i) => {
      for (const d of moves(voicing, v[(i + 1) % v.length]!)) expect(d).toBeLessThanOrEqual(3);
    });
  });

  it("voices every chord of every example tune in four notes that leave the root out", () => {
    for (const example of EXAMPLE_CHARTS) {
      const chart = parseChartText(example.text).chart;
      const run = chordSlots(chart).filter((s) => !isNoChord(s.symbol)).map((s) => parseChord(s.symbol)!).filter(Boolean);
      const v = stackVoicings(run, parseKey(chart.key));
      expect(v).toHaveLength(run.length);
      run.forEach((chord, i) => {
        expect(v[i]!.map((n) => (n - chord.root + 120) % 12), `${example.name}: ${chord.symbol}`).not.toContain(0);
        if (chord.intervals.some((iv) => [9, 10, 11].includes(iv))) expect(v[i]!, `${example.name}: ${chord.symbol}`).toHaveLength(4);
      });
    }
  });
});

describe("rootless A/B in an arrangement", () => {
  const blues = parseChartText(EXAMPLE_CHARTS[0]!.text).chart;
  const piano = (harmony: (typeof HARMONY_MODES)[number]["id"]) =>
    arrange(blues, { feel: "swing", countInBars: 0, seed: 2, harmony, key: parseKey("F") }).events.flatMap((e) => (e.track === "piano" ? [e] : []));

  it("is one of the piano's styles", () => {
    expect(HARMONY_MODES.map((m) => m.id)).toContain("rootless-ab");
  });

  it("comps the same rhythm as the other styles, in four notes", () => {
    const standard = piano("standard");
    const events = piano("rootless-ab");
    expect(events.map((e) => [e.time, e.duration])).toEqual(standard.map((e) => [e.time, e.duration]));
    for (const e of events) expect(e.midi).toHaveLength(4);
  });

  it("is set a little higher for a band of plain waves, like the other styles", () => {
    const lean = arrange(blues, { feel: "swing", countInBars: 0, seed: 2, harmony: "rootless-ab", key: parseKey("F"), voicing: "lean" }).events.flatMap((e) => (e.track === "piano" ? [e] : []));
    for (const e of lean) expect(e.midi[0]).toBeGreaterThanOrEqual(53);
  });
});
