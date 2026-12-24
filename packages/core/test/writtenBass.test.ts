import { describe, expect, it } from "vitest";
import { arrange, bassNoteId, chartToText, parseChartText, parseKey, type NoteEvent } from "../src";

// An original vamp: two bars with a written bass figure, then two where the bass is left to itself.
const TUNE = `title: Vamp Study
key: Dm
| Dm7 | Dm7 | G7 | Cmaj7 |
m| D5:2 F5:2 | E5:4 | D5:2 B4:2 | C5:4 |
b| D3:1.5 A3:0.5 r:1 C4:1 | D3:1 F3:1 A3:1~ A3:1 |
`;
const bassOf = (text: string, options: Partial<Parameters<typeof arrange>[1]> = {}) => {
  const chart = parseChartText(text).chart;
  const a = arrange(chart, { feel: "swing", countInBars: 0, seed: 2, key: chart.key ? parseKey(chart.key) : null, ...options });
  return a.events.flatMap((e) => (e.track === "bass" ? [e as NoteEvent] : []));
};

describe("a bass line written on the page", () => {
  it("is read from a b| line, bar for bar, and written back the same", () => {
    const { chart, warnings } = parseChartText(TUNE);
    expect(warnings).toEqual([]);
    const bars = chart.sections[0]!.bars;
    expect(bars[0]!.bass).toEqual([
      { pitch: "D3", beats: 1.5 },
      { pitch: "A3", beats: 0.5 },
      { pitch: null, beats: 1 },
      { pitch: "C4", beats: 1 },
    ]);
    expect(bars[1]!.bass).toHaveLength(4);
    expect(bars[2]!.bass).toBeUndefined();
    const again = parseChartText(chartToText(chart)).chart;
    expect(again.sections[0]!.bars.map((b) => b.bass)).toEqual(bars.map((b) => b.bass));
    expect(chartToText(chart)).toContain("b| D3:1.5 A3:0.5 r C4 |".slice(0, 6));
    // The long form, and a melody line, still read as before.
    expect(parseChartText("| Dm7 | G7 |\nbass: | D3 | G2 |\n").chart.sections[0]!.bars[1]!.bass).toEqual([{ pitch: "G2", beats: 4 }]);
    expect(bars[0]!.melody).toHaveLength(2);
  });

  it("does not mistake a line of chords for one", () => {
    const { chart } = parseChartText("B | E | A | D\n");
    expect(chart.sections[0]!.bars.map((b) => b.chords[0]!.symbol)).toEqual(["B", "E", "A", "D"]);
    expect(chart.sections[0]!.bars.every((b) => !b.bass)).toBe(true);
    expect(parseChartText("| Bm7 | E7 |\n").chart.sections[0]!.bars).toHaveLength(2);
  });

  it("is what the bass plays in those bars, and only there", () => {
    const bass = bassOf(TUNE);
    const written = bass.filter((e) => e.time < 8);
    // Written D3 A3 C4 | D3 F3 A3(tied): the line goes above the top of the bass (E3), so it sounds an octave down.
    expect(written.map((e) => e.midi[0])).toEqual([38, 45, 48, 38, 41, 45]);
    expect(written.every((e) => e.ids?.length)).toBe(true);
    expect(written[0]!.ids).toEqual([bassNoteId(0, 0)]);
    // The off-beat eighth is swung; the written rest is silence; the tie is one long note.
    expect(written[1]!.time).toBeGreaterThan(1.55);
    expect(written.some((e) => e.time > 2.05 && e.time < 2.95)).toBe(false);
    expect(written[5]!.ids).toEqual([bassNoteId(1, 2), bassNoteId(1, 3)]);
    expect(written[5]!.duration).toBeGreaterThan(1.9);
    // After that the bass is on its own again: a walking line, a note to a beat, none of them written.
    const own = bass.filter((e) => e.time >= 8);
    expect(own.length).toBeGreaterThanOrEqual(8);
    expect(own.every((e) => !e.ids)).toBe(true);
  });

  it("leaves a low line where it is written, and the rest of the band alone", () => {
    const low = "| Dm7 | Dm7 |\nb| D2 A2 D3 A2 | D2:4 |\n";
    expect(bassOf(low).map((e) => e.midi[0])).toEqual([38, 45, 50, 45, 38]);
    const without = "| Dm7 | Dm7 |\n";
    const others = (text: string) => {
      const chart = parseChartText(text).chart;
      return arrange(chart, { feel: "swing", countInBars: 0, seed: 2 }).events.filter((e) => e.track !== "bass");
    };
    expect(others(low)).toEqual(others(without));
  });

  it("plays a bar of written rests as silence, in every feel", () => {
    for (const feel of ["swing", "bossa", "modal", "ballad"] as const) {
      const bass = bassOf("| C7 | C7 | C7 | C7 |\nb| C2 E2 G2 Bb2 | r:4 | | |\n", { feel });
      expect(bass.filter((e) => e.time >= 4 - 1e-6 && e.time < 8 - 1e-6), feel).toEqual([]);
      expect(bass.filter((e) => e.time < 4).map((e) => e.midi[0]), feel).toEqual([36, 40, 43, 46]);
      // Nothing of the bass's own rings over into the written bars.
      for (const e of bass) if (e.time >= 8) expect(e.ids).toBeUndefined();
    }
  });
});
