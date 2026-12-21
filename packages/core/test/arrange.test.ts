import { describe, expect, it } from "vitest";
import { arrange, EXAMPLE_CHARTS, FEELS, parseChartText, parseChord, voiceChord, BASS_HIGH, BASS_LOW } from "../src";

const blues = parseChartText(EXAMPLE_CHARTS[0]!.text).chart;

describe("arrange", () => {
  it.each(FEELS.map((f) => f.id))("produces bass, piano and drums for %s", (feel) => {
    const a = arrange(blues, { feel });
    expect(a.totalBeats).toBe(49); // 12 bars + 1 beat of pickup
    for (const track of ["bass", "piano", "drums"] as const) {
      expect(a.events.some((e) => e.track === track)).toBe(true);
    }
    for (const e of a.events) {
      expect(e.time).toBeGreaterThanOrEqual(0);
      expect(e.time).toBeLessThan(a.totalBeats);
    }
  });

  it("walks quarter notes in range for swing", () => {
    const a = arrange(blues, { feel: "swing", seed: 7 });
    const bass = a.events.filter((e) => e.track === "bass");
    expect(bass).toHaveLength(48);
    for (const e of bass) {
      if (e.track !== "bass") continue;
      expect(e.midi[0]).toBeGreaterThanOrEqual(BASS_LOW);
      expect(e.midi[0]).toBeLessThanOrEqual(BASS_HIGH);
    }
    // Every chord change lands on its bass note.
    expect(bass[0]!.track === "bass" && bass[0]!.midi[0]! % 12).toBe(5); // F
  });

  it("is deterministic for a seed", () => {
    expect(arrange(blues, { feel: "swing", seed: 3 })).toEqual(arrange(blues, { feel: "swing", seed: 3 }));
  });

  it("applies swing to off-beats", () => {
    const a = arrange(blues, { feel: "swing", swing: 0.66 });
    const offbeatRides = a.events.filter((e) => e.track === "drums" && e.voice === "ride" && e.time % 1 !== 0);
    expect(offbeatRides.length).toBeGreaterThan(0);
    for (const e of offbeatRides) expect(e.time % 1).toBeCloseTo(0.66);
  });

  it("builds a count-in", () => {
    expect(arrange(blues, { feel: "swing", countInBars: 2 }).countIn).toHaveLength(6);
  });
});

describe("voiceChord", () => {
  it("voices guide tones and leads smoothly", () => {
    const dm7 = voiceChord(parseChord("Dm7")!, null);
    const g7 = voiceChord(parseChord("G7")!, dm7);
    const pcs = new Set(g7.map((n) => n % 12));
    expect(pcs.has(11)).toBe(true); // 3rd of G7
    expect(pcs.has(5)).toBe(true); // 7th of G7
    const move = Math.abs(dm7.reduce((a, b) => a + b, 0) - g7.reduce((a, b) => a + b, 0)) / g7.length;
    expect(move).toBeLessThan(5);
  });
});

import { DRUM_STYLES, parseKey } from "../src";
describe("quartal comping", () => {
  const { chart } = parseChartText("key: C\n| Dm7 | Dm7 | Ebm7 | Ebm7 |");
  const a = arrange(chart, { feel: "swing", harmony: "quartal", key: parseKey("C"), seed: 5 });
  const piano = a.events.filter((e) => e.track === "piano");
  const left = piano.filter((e) => e.track === "piano" && e.midi[0]! < 48);
  const right = piano.filter((e) => e.track === "piano" && e.midi[0]! >= 48);

  it("plays open fifths with the octave low in the left hand", () => {
    expect(left.length).toBeGreaterThanOrEqual(4);
    for (const e of left) {
      if (e.track !== "piano") continue;
      expect(e.midi.map((m) => m - e.midi[0]!)).toEqual([0, 7, 12]);
      expect(e.velocity).toBeGreaterThan(0.8);
    }
    expect(left[0]!.track === "piano" && left[0]!.midi[0]! % 12).toBe(2); // D
  });

  it("stacks fourths from the chord's mode in the right hand", () => {
    expect(right.length).toBeGreaterThan(6);
    const dDorian = new Set([2, 4, 5, 7, 9, 11, 0]);
    for (const e of right.filter((e) => e.time < 8)) {
      if (e.track !== "piano") continue;
      expect(e.midi.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < e.midi.length; i++) expect([4, 5, 6, 7]).toContain(e.midi[i]! - e.midi[i - 1]!);
      // Mostly perfect fourths.
      expect(e.midi.slice(1).filter((m, i) => m - e.midi[i]! === 5).length).toBeGreaterThanOrEqual(e.midi.length - 2);
      for (const m of e.midi) expect(dDorian.has(m % 12)).toBe(true);
    }
  });

  it("moves the shape around rather than repeating one voicing", () => {
    const shapes = new Set(right.filter((e) => e.time < 8).map((e) => (e.track === "piano" ? e.midi[0] : 0)));
    expect(shapes.size).toBeGreaterThan(2);
  });
});

describe("drum styles", () => {
  it.each(DRUM_STYLES.map((d) => d.id))("%s", (style) => {
    const a = arrange(blues, { feel: "swing", drums: style });
    const voices = new Set(a.events.filter((e) => e.track === "drums").map((e) => (e.track === "drums" ? e.voice : "")));
    if (style === "off") expect(voices.size).toBe(0);
    if (style === "click") expect([...voices]).toEqual(["stick"]);
    if (style === "hihat") expect([...voices]).toEqual(["hihat"]);
    if (style === "brushes") expect(voices.has("brush")).toBe(true);
    if (style === "auto" || style === "ride") expect(voices.has("ride")).toBe(true);
    if (style === "backbeat") expect(voices.has("snare")).toBe(true);
  });
});
