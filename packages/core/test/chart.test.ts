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

import { arrange, parsePitch } from "../src";
describe("melody", () => {
  it("parses pitches", () => {
    expect(parsePitch("C4")?.midi).toBe(60);
    expect(parsePitch("Eb5")?.midi).toBe(75);
    expect(parsePitch("Cb4")?.midi).toBe(59);
    expect(parsePitch("F#3")?.midi).toBe(54);
  });

  it("attaches m| lines to the chord line above", () => {
    const { chart, warnings } = parseChartText("| Cm7 F7 | Bbmaj7 |\nm| G4 A4 Bb4 C5 | D5:3 r |");
    expect(warnings).toEqual([]);
    const [b1, b2] = chart.sections[0]!.bars;
    expect(b1!.melody).toEqual([
      { pitch: "G4", beats: 1 },
      { pitch: "A4", beats: 1 },
      { pitch: "Bb4", beats: 1 },
      { pitch: "C5", beats: 1 },
    ]);
    expect(b2!.melody).toEqual([
      { pitch: "D5", beats: 3 },
      { pitch: null, beats: 1 },
    ]);
  });

  it("splits unlabelled notes evenly and warns about bad lengths", () => {
    const even = parseChartText("| C |\nm| C5 D5 E5 F5 G5 A5 B5 C6 |").chart.sections[0]!.bars[0]!.melody!;
    expect(even.every((n) => n.beats === 0.5)).toBe(true);
    expect(parseChartText("| C |\nm| C5:3 |").warnings[0]).toMatch(/3 beats/);
  });

  it("leaves bars without melody alone", () => {
    const { chart } = parseChartText("| C | F | G |\nm| | A4:4 | |");
    expect(chart.sections[0]!.bars.map((b) => !!b.melody)).toEqual([false, true, false]);
  });

  it("round-trips melody through chartToText", () => {
    const text = "time: 4/4\n| C | F G |\nm| C5:1.5 D5:0.5 E5:2~ | E5 r:1 G4:2 |";
    const a = parseChartText(text).chart;
    expect(parseChartText(chartToText(a)).chart).toEqual(a);
  });

  it("plays melody with swing and merges ties", () => {
    const { chart } = parseChartText("| C | C |\nm| C5:0.5 D5:0.5 E5:3~ | E5:2 r:2 |");
    const mel = arrange(chart, { feel: "swing", swing: 0.66 }).events.filter((e) => e.track === "melody");
    expect(mel).toHaveLength(3);
    expect(mel[1]!.time).toBeCloseTo(0.66); // swung off-beat
    const tied = mel[2]!;
    expect(tied.track === "melody" && tied.ids).toEqual(["0-2", "1-0"]);
    expect(tied.duration).toBeCloseTo(5 - 0.03);
  });
});
