import { describe, expect, it } from "vitest";
import {
  applyMelodyReply, arrange, barListForPrompt, barTimeline, chartToText, defaultScaleFor, EXAMPLE_CHARTS, fmtBeats,
  normalizeLeadSheet, parseChartText, parseChord, parseKey, pickupBeatsOf, suggestedScales,
} from "../src";

const TEXT = "time: 4/4\npickup: 1\n| N.C. |\nm| A4:0.5 Bb4:0.5 |\n| F7 | Bb7 | % | Cm7 F7 |\nm| C5:4 | | | |";

describe("pickup bars", () => {
  it("parses a pickup as a short bar 0", () => {
    const { chart, warnings } = parseChartText(TEXT);
    expect(warnings).toEqual([]);
    const { timing, totalBeats } = barTimeline(chart);
    expect(pickupBeatsOf(chart)).toBe(1);
    expect(timing.map((t) => [t.number, t.startBeat, t.beats])).toEqual([[0, 0, 1], [1, 1, 4], [2, 5, 4], [3, 9, 4], [4, 13, 4]]);
    expect(totalBeats).toBe(17);
    // "%" after the pickup's row copies Bb7, never the pickup.
    expect(chart.sections[0]!.bars[3]!.chords[0]!.symbol).toBe("Bb7");
    expect(chart.sections[0]!.bars[0]!.melody).toEqual([{ pitch: "A4", beats: 0.5 }, { pitch: "Bb4", beats: 0.5 }]);
  });

  it("round-trips through text, fractional pickups too", () => {
    for (const t of [TEXT, "time: 3/4\npickup: 1.5\n| N.C. |\nm| G4:0.5 A4:0.5 B4:0.5 |\n| C | F | G |", EXAMPLE_CHARTS[0]!.text]) {
      const a = parseChartText(t);
      expect(a.warnings).toEqual([]);
      const b = parseChartText(chartToText(a.chart));
      expect(b.warnings).toEqual([]);
      expect(b.chart).toEqual(a.chart);
    }
  });

  it("rejects a pickup as long as a bar", () => {
    expect(parseChartText("pickup: 4\n| C | F |").warnings[0]).toMatch(/shorter/);
  });

  it("keeps the rhythm section on the form and plays the pickup melody first", () => {
    const { chart } = parseChartText(TEXT);
    const a = arrange(chart, { feel: "swing", swing: 0.66 });
    expect(a.pickupBeats).toBe(1);
    expect(a.totalBeats).toBe(17);
    const backing = a.events.filter((e) => e.track !== "melody");
    expect(Math.min(...backing.map((e) => e.time))).toBe(1); // nothing under the pickup
    const bass = a.events.filter((e) => e.track === "bass");
    expect(bass).toHaveLength(16);
    expect(bass[0]!.track === "bass" && bass[0]!.midi[0]! % 12).toBe(5); // F on the downbeat of bar 1
    const mel = a.events.filter((e) => e.track === "melody");
    expect(mel[0]!.time).toBe(0);
    expect(mel[1]!.time).toBeCloseTo(0.66); // the pickup's off-beat swings too
    expect(mel[2]!.time).toBe(1);
  });

  it("reads a pickup from a model reply and merges its melody as bar 0", () => {
    const r = normalizeLeadSheet({
      key: "F", time_signature: { beats: 4, unit: 4 }, pickup_beats: 1.5,
      sections: [{ label: "A", bars: [{ chords: [{ symbol: "F7", beats: 4 }] }, { chords: [{ symbol: "Bb7", beats: 4 }] }] }],
      uncertainties: [],
    });
    expect(pickupBeatsOf(r.chart)).toBe(1.5);
    expect(barListForPrompt(r.chart)).toBe("[A]\n0 (pickup, 1.5 beats long): N.C.\n1: F7\n2: Bb7");
    const m = applyMelodyReply(r.chart, { bars: [
      { bar: 0, melody: [{ pitch: "C5", beats: 0.5 }, { pitch: "D5", beats: 0.5 }, { pitch: "E5", beats: 0.5 }] },
      { bar: 1, melody: [{ pitch: "F5", beats: 4 }] },
    ] });
    const bars = m.chart.sections[0]!.bars;
    expect(bars[0]!.pickup).toBe(true);
    expect(bars[0]!.melody).toHaveLength(3);
    expect(bars[1]!.melody).toEqual([{ pitch: "F5", beats: 4 }]);
    expect(parseChartText(chartToText(m.chart)).chart).toEqual(m.chart);
  });
});

describe("triplets", () => {
  it("stores exact thirds and writes them as fractions", () => {
    expect(fmtBeats(1 / 3)).toBe("1/3");
    expect(fmtBeats(2 / 3)).toBe("2/3");
    expect(fmtBeats(1.5)).toBe("1.5");
    const { chart, warnings } = parseChartText("| C |\nm| C5:1/3 D5:1/3 E5:1/3 F5:0.333 G5:0.333 A5:0.333 B5:2 |");
    expect(warnings).toEqual([]);
    const mel = chart.sections[0]!.bars[0]!.melody!;
    expect(mel[3]!.beats).toBe(1 / 3);
    expect(chartToText(chart)).toContain("C5:1/3 D5:1/3 E5:1/3");
    expect(parseChartText(chartToText(chart)).chart).toEqual(chart);
    const times = arrange(chart, { feel: "swing" }).events.filter((e) => e.track === "melody").map((e) => e.time);
    expect(times[1]).toBeCloseTo(1 / 3);
    expect(times[6]).toBeCloseTo(2);
  });

  it("snaps model output like 0.333 / 0.667", () => {
    const { chart } = parseChartText("| C |");
    const m = applyMelodyReply(chart, { bars: [{ bar: 1, melody: [0.667, 0.667, 0.667, 2].map((beats) => ({ pitch: "C5", beats })) }] });
    expect(m.uncertainties).toEqual([]);
    expect(m.chart.sections[0]!.bars[0]!.melody![0]!.beats).toBe(2 / 3);
  });
});

describe("keys", () => {
  it("parses keys as written", () => {
    expect(parseKey("Bb")).toMatchObject({ tonic: 10, minor: false, signature: "Bb", accidentals: -2 });
    expect(parseKey("G minor")).toMatchObject({ tonic: 7, minor: true, signature: "Gm", accidentals: -2 });
    expect(parseKey("f# min")?.signature).toBe("F#m");
    expect(parseKey("D-")?.signature).toBe("Dm");
    expect(parseKey("Key of F")?.accidentals).toBe(-1);
    expect(parseKey("H")).toBeNull();
    expect(parseKey("D# major")).toBeNull();
    expect(parseKey(undefined)).toBeNull();
  });

  it("prefers the key's own scale for chords in the key", () => {
    const C = parseKey("C");
    const d = (s: string, k = C) => defaultScaleFor(parseChord(s)!, k);
    expect(d("Dm7")).toBe("dorian");
    expect(d("Em7")).toBe("phrygian");
    expect(d("Fmaj7")).toBe("lydian");
    expect(d("G7")).toBe("mixolydian");
    expect(d("Am7")).toBe("aeolian");
    expect(d("Bm7b5")).toBe("locrian");
    // Outside the key: fall back to the chord's own best fit.
    expect(d("A7b9")).toBe("phrygian-dominant");
    expect(d("Ebmaj7")).toBe("ionian");
    // Minor keys use the relative major's notes.
    expect(d("Cm7", parseKey("G minor"))).toBe("dorian");
    expect(d("Gm7", parseKey("G minor"))).toBe("aeolian");
    // Still offers the alternatives.
    expect(suggestedScales(parseChord("Am7")!, C)).toContain("dorian");
    // No key: unchanged behaviour.
    expect(defaultScaleFor(parseChord("Am7")!)).toBe("dorian");
  });
});

describe("a chorus that goes round with its pickup", () => {
  it("plays the pickup over the end of the last bar, under its own note ids", async () => {
    const { withLoopedPickup, arrange, parseChartText } = await import("../src");
    const chart = parseChartText("pickup: 1\n| N.C. |\nm| A4:0.5 Bb4:0.5 |\n| F7 | Bb7 |\nm| C5:4 | D5:2 F5:2 |\n").chart;
    const once = arrange(chart, { feel: "even8", countInBars: 0, seed: 1 });
    const round = withLoopedPickup(once);
    const notes = (a: typeof once) => a.events.flatMap((e) => (e.track === "melody" ? [e] : []));
    const starts = (a: typeof once) => notes(a).map((e) => `${e.ids.join("+")}@${e.time}`);
    expect(once.totalBeats).toBe(9);
    expect(starts(once)).toEqual(["0-0@0", "0-1@0.5", "1-0@1", "2-0@5", "2-1@7"]);
    // The pickup comes back in a beat before the end, and the note sounding there is cut to make room.
    expect(starts(round)).toEqual(["0-0@0", "0-1@0.5", "1-0@1", "2-0@5", "2-1@7", "0-0@8", "0-1@8.5"]);
    const last = notes(round).find((e) => e.ids[0] === "2-1")!;
    expect(notes(once).find((e) => e.ids[0] === "2-1")!.duration).toBeGreaterThan(1.5);
    expect(last.time + last.duration).toBeLessThanOrEqual(8);
    // Everything else is untouched, and a tune without a pickup is returned as it is.
    expect(round.events.filter((e) => e.track !== "melody")).toEqual(once.events.filter((e) => e.track !== "melody"));
    const plain = arrange(parseChartText("| F7 | Bb7 |\n").chart, { feel: "swing", countInBars: 0, seed: 1 });
    expect(withLoopedPickup(plain)).toBe(plain);
  });
});
