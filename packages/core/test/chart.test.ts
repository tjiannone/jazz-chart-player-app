import { describe, expect, it } from "vitest";
import { barTimeline, chartToText, EXAMPLE_CHARTS, parseChartText } from "../src";

describe("parseChartText", () => {
  it("reads metadata, sections and bars", () => {
    const { chart, meta, warnings } = parseChartText(`
title: Test
time: 4/4
tempo: 160
[A]
| Cm7 F7 | Bbmaj7 | % |
[B] | Am7b5 D7 |
`);
    expect(warnings).toEqual([]);
    expect(chart.title).toBe("Test");
    expect(meta.tempo).toBe("160");
    expect(chart.sections.map((s) => s.label)).toEqual(["A", "B"]);
    expect(chart.sections[0]!.bars).toHaveLength(3);
    expect(chart.sections[0]!.bars[0]!.chords).toEqual([
      { symbol: "Cm7", beats: 2 },
      { symbol: "F7", beats: 2 },
    ]);
    expect(chart.sections[0]!.bars[2]!.chords[0]!.symbol).toBe("Bbmaj7");
  });

  it("supports slash beats", () => {
    const { chart } = parseChartText("| C7 / / F7 |");
    expect(chart.sections[0]!.bars[0]!.chords).toEqual([
      { symbol: "C7", beats: 3 },
      { symbol: "F7", beats: 1 },
    ]);
  });

  it("reads a line without barlines as one chord per bar", () => {
    const { chart } = parseChartText("Dm7 G7 Cmaj7");
    expect(chart.sections[0]!.bars).toHaveLength(3);
  });

  it("keeps sharps (not comments)", () => {
    const { chart, warnings } = parseChartText("| F#m7 | B7#9 |");
    expect(warnings).toEqual([]);
    expect(chart.sections[0]!.bars[1]!.chords[0]!.symbol).toBe("B7#9");
  });

  it("warns about unknown chords", () => {
    const { warnings } = parseChartText("| Cfoo |");
    expect(warnings[0]).toMatch(/Cfoo/);
  });

  it("handles 3/4", () => {
    const { chart } = parseChartText("time: 3/4\n| C Dm Em | F G |");
    expect(chart.sections[0]!.bars[1]!.chords.map((c) => c.beats)).toEqual([2, 1]);
  });

  it("round-trips through chartToText", () => {
    for (const ex of EXAMPLE_CHARTS) {
      const a = parseChartText(ex.text).chart;
      const b = parseChartText(chartToText(a)).chart;
      expect(b).toEqual(a);
    }
  });

  it("builds a bar timeline", () => {
    const { chart } = parseChartText("| C | F | G7 |");
    const t = barTimeline(chart);
    expect(t.totalBeats).toBe(12);
    expect(t.timing.map((b) => b.startBeat)).toEqual([0, 4, 8]);
  });
});

import { chordSlots, slotAtBeat } from "../src";
describe("chordSlots", () => {
  it("finds the chord at a beat", () => {
    const slots = chordSlots(parseChartText("| C F | G7 |").chart);
    expect(slots.map((s) => s.startBeat)).toEqual([0, 2, 4]);
    expect(slotAtBeat(slots, 3)?.symbol).toBe("F");
    expect(slotAtBeat(slots, 7)?.symbol).toBe("G7");
  });
});
