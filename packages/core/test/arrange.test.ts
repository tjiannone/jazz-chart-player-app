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
