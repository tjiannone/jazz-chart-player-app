import { describe, expect, it } from "vitest";
import { applyMelodyReply, barListForPrompt, chartToText, continuationNote, joinPages, leadSheetChordPrompt, leadSheetMelodyPrompt, normalizeLeadSheet, parseChartText, pickupBeatsOf, tidyChordSymbol } from "../src";

describe("lead sheet reading", () => {
  it("tidies chord spellings models produce", () => {
    expect(tidyChordSymbol("C-7")).toBe("Cm7");
    expect(tidyChordSymbol("E-7b5")).toBe("Em7b5");
    expect(tidyChordSymbol("B♭maj7")).toBe("Bbmaj7");
    // The printed triangle can come back as any of several look-alike characters.
    for (const triangle of ["Δ", "∆", "△", "▵"]) expect(tidyChordSymbol(`B♭${triangle}7`)).toBe("Bbmaj7");
    expect(tidyChordSymbol("E∅7")).toBe("Eø7");
    expect(tidyChordSymbol("Eº7")).toBe("E°7");
    expect(tidyChordSymbol("Bb-7")).toBe("Bbm7");
    expect(tidyChordSymbol("A♭7(♯11)")).toBe("Ab7(#11)");
    expect(tidyChordSymbol("FΔ")).toBe("Fmaj7");
    expect(tidyChordSymbol("Cmi7")).toBe("Cm7");
  });

  it("normalizes a chord reply and tolerates junk", () => {
    const r = normalizeLeadSheet({
      staff_lines: ["G7#5 | - | C-7 | - |"],
      title: "Test",
      time_signature: { beats: 4, unit: 4 },
      sections: [
        {
          label: null,
          bars: [
            { chords: [{ symbol: "G7#5", beats: 4 }] },
            { chords: [{ symbol: "C-7", beats: 2 }, { symbol: "Ab7(#11)", beats: 1 }] },
            { chords: [{ symbol: "Hmm", beats: 4 }] },
          ],
        },
        { label: "X", bars: [] },
      ],
      uncertainties: ["Bar 2: unsure"],
    });
    expect(r.chart.sections).toHaveLength(1);
    const bars = r.chart.sections[0]!.bars;
    expect(bars[1]!.chords).toEqual([
      { symbol: "Cm7", beats: 2 },
      { symbol: "Ab7(#11)", beats: 2 },
    ]);
    expect(r.unknownSymbols).toEqual(["Hmm"]);
    expect(normalizeLeadSheet(null).chart.sections).toEqual([]);
    expect(normalizeLeadSheet("nope").chart.timeSignature).toEqual({ beats: 4, unit: 4 });
  });

  it("merges a melody reply and repairs bad rhythm", () => {
    const { chart } = parseChartText("| Cm7 | F7 | Bbmaj7 | Bbmaj7 |");
    const merged = applyMelodyReply(chart, {
      key_signature: "2 flats",
      bars: [
        { bar: 1, melody: [{ pitch: "G4", beats: 2 }, { pitch: "Bb4", beats: 2, tie: true }] },
        { bar: 2, melody: [{ pitch: "A4", beats: 1 }, { pitch: "C5", beats: 1 }] }, // short: padded
        { bar: 3, melody: [{ pitch: "D5", beats: 3 }, { pitch: "F5", beats: 3 }] }, // long: trimmed
        { bar: 9, melody: [{ pitch: "C4", beats: 4 }] }, // no such bar
        { bar: 4, melody: [{ pitch: "xx", beats: 4 }] }, // nothing readable
      ],
      uncertainties: [],
    });
    const bars = merged.chart.sections[0]!.bars;
    expect(bars[0]!.melody).toEqual([
      { pitch: "G4", beats: 2 },
      { pitch: "Bb4", beats: 2, tie: true },
    ]);
    expect(bars[1]!.melody!.reduce((a, n) => a + n.beats, 0)).toBe(4);
    expect(bars[2]!.melody).toEqual([
      { pitch: "D5", beats: 3 },
      { pitch: "F5", beats: 1 },
    ]);
    expect(bars[3]!.melody).toBeUndefined();
    expect(merged.barsWithMelody).toBe(3);
    expect(merged.uncertainties[0]).toMatch(/bars 2, 3/);
    // And the result survives the text round trip without warnings.
    const again = parseChartText(chartToText(merged.chart));
    expect(again.warnings).toEqual([]);
    expect(again.chart).toEqual(merged.chart);
  });

  it("keeps triplets through text", () => {
    const { chart } = parseChartText("| C |");
    const m = applyMelodyReply(chart, { bars: [{ bar: 1, melody: [0.333, 0.333, 0.333, 1, 2].map((beats) => ({ pitch: "C5", beats })) }] });
    const again = parseChartText(chartToText(m.chart));
    expect(again.warnings).toEqual([]);
  });

  it("builds prompts", () => {
    const { chart } = parseChartText("[A]\n| Cm7 F7 | Bbmaj7 |");
    expect(barListForPrompt(chart)).toBe("[A]\n1: Cm7 (2)  F7 (2)\n2: Bbmaj7");
    expect(leadSheetChordPrompt(3)).toMatch(/other 3 images/);
    expect(leadSheetChordPrompt(1)).not.toMatch(/strips/);
    expect(leadSheetMelodyPrompt(2, chart)).toMatch(/2: Bbmaj7/);
  });
});

describe("a tune read whole page by whole page", () => {
  const page = (text: string, uncertainties: string[] = [], unknownSymbols: string[] = []) => ({ chart: parseChartText(text).chart, uncertainties, unknownSymbols });

  it("joins the pages into one chart, under the first page's title, key and time", () => {
    const joined = joinPages([
      page("title: Long Tune\nkey: F\ntime: 3/4\npickup: 1\n| N.C. |\nm| C4:1 |\n[A]\n| Fmaj7 | Gm7 |\nm| A4:3 | Bb4:3 |\n", ["bar 2 is faint"]),
      page("title: Long Tune (2)\ntime: 3/4\n| C7 | Fmaj7 |\nm| E4:3 | F4:3 |\n[B]\n| Dm7 | G7 |\n", ["the last chord is smudged"], ["G7%"]),
    ]);
    const c = joined.chart;
    expect([c.title, c.key, c.timeSignature]).toEqual(["Long Tune", "F", { beats: 3, unit: 4 }]);
    // Page 2 opens without a label: its first bars carry on section A. Its own section B follows.
    expect(c.sections.map((s) => [s.label, s.bars.length])).toEqual([[undefined, 1], ["A", 4], ["B", 2]]);
    expect(c.sections[1]!.bars.map((b) => b.chords[0]!.symbol)).toEqual(["Fmaj7", "Gm7", "C7", "Fmaj7"]);
    expect(c.sections[1]!.bars[2]!.melody?.[0]?.pitch).toBe("E4");
    expect(pickupBeatsOf(c)).toBe(1);
    expect(joined.uncertainties).toEqual(["Page 1: bar 2 is faint", "Page 2: the last chord is smudged"]);
    expect(joined.unknownSymbols).toEqual(["G7%"]);
    // It is a chart like any other: it survives being written out and read back.
    expect(parseChartText(chartToText(c)).chart.sections.flatMap((s) => s.bars)).toHaveLength(7);
  });

  it("does not let a later page start with a pickup, and leaves a single page alone", () => {
    const first = page("| Cmaj7 | Dm7 |\n");
    const second = page("pickup: 2\n| N.C. |\nm| G4:2 |\n| G7 | Cmaj7 |\n");
    const bars = joinPages([first, second]).chart.sections.flatMap((s) => s.bars);
    expect(bars).toHaveLength(5);
    expect(bars.some((b) => b.pickup)).toBe(false);
    expect(joinPages([second])).toBe(second);
    // A page nothing was read from (a blank scan) doesn't count as a page of the tune.
    expect(joinPages([first, page("")]).chart.sections.flatMap((s) => s.bars)).toHaveLength(2);
  });

  it("tells the reader of a later page what it cannot see there", () => {
    expect(continuationNote(undefined)).toBe("");
    expect(continuationNote({ page: 1, of: 2, timeSignature: { beats: 4, unit: 4 } })).toBe("");
    const note = continuationNote({ page: 2, of: 3, timeSignature: { beats: 3, unit: 4 }, key: "Eb" });
    expect(note).toContain("page 2 of 3");
    expect(note).toContain("3/4 time, key of Eb");
    expect(leadSheetChordPrompt(1, { page: 2, of: 3, timeSignature: { beats: 3, unit: 4 } })).toContain("page 2 of 3");
    expect(leadSheetChordPrompt(1)).not.toContain("of one tune");
  });
});
