import { describe, expect, it } from "vitest";
import { applyMelodyReply, barListForPrompt, chartToText, leadSheetChordPrompt, leadSheetMelodyPrompt, normalizeLeadSheet, parseChartText, tidyChordSymbol } from "../src";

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
