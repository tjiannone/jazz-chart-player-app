import { describe, expect, it } from "vitest";
import { arrange, barTimeline, bassSimile, chartToText, continueBass, impliedBassChords, parseChartText, parseKey, parsePitch, setBassSimile, type NoteEvent } from "../src";

// An original tune: a one-bar bass figure written over no chord, then a head it carries on under.
// (The figure ends on a note tied over the bar line: the next bar's first note come early.)
const FIGURE = "C3:0.5 G3:0.5 C4:0.5 C3:0.5 G3:0.5 A3:1 C3:0.5~";
const TUNE = `title: Carry On
key: C
[Intro]
| N.C. | N.C. |
b| ${FIGURE} | ${FIGURE} |
[Head]
| C | C | F | C |
m| E5:4 | D5:4 | C5:4 | E5:4 |
b| simile
| Dm7 | G7 | F G7 | C |
m| F5:4 | D5:4 | A4:2 B4:2 | C5:4 |
`;
const barsOf = (text: string) => barTimeline(parseChartText(text).chart).bars;
const pitches = (text: string) => barsOf(text).map((b) => (b.bass ?? []).map((n) => n.pitch));
const midis = (notes: (string | null)[]) => notes.map((p) => (p ? parsePitch(p)!.midi : null));

describe("a bass figure that carries on (simile)", () => {
  it("is read from a b| line as a direction, and written back as one", () => {
    const { chart, warnings } = parseChartText(TUNE);
    expect(warnings).toEqual([]);
    const head = chart.sections[1]!.bars;
    expect(head[0]!.bassCue).toBe("simile");
    expect(head[0]!.bass).toBeUndefined();
    const text = chartToText(chart);
    expect(text).toContain("b| simile |");
    // Only the direction is stored: the bars it covers are not written into the chart.
    expect(text.match(/^b\|/gm)).toHaveLength(2);
    expect(parseChartText(text).chart).toEqual(chart);
    // Other ways of writing it, at a bar of one's choosing, and its end.
    const other = parseChartText("| C | F | G | C |\nb| C3 G3 C3 G3 | sim. | | walk |\n").chart.sections[0]!.bars;
    expect(other.map((b) => b.bassCue)).toEqual([undefined, "simile", undefined, "walk"]);
    // A direction and notes can share a bar.
    expect(parseChartText("| C | F |\nb| C3 G3 C3 G3 | walk F2 A2 C3 A2 |\n").chart.sections[0]!.bars[1]).toMatchObject({ bassCue: "walk", bass: [{ pitch: "F2" }, { pitch: "A2" }, { pitch: "C3" }, { pitch: "A2" }] });
  });

  it("goes on under every bar after the direction, moved to each chord", () => {
    const all = pitches(TUNE);
    // On C (the root the figure starts from) it is as written.
    expect(all[2]).toEqual(["C3", "G3", "C4", "C3", "G3", "A3", "C3"]);
    expect(all[3]!.slice(0, 6)).toEqual(["C3", "G3", "C4", "C3", "G3", "A3"]);
    // On F: the same shape a fourth up or a fifth down, whichever stays in a bass's range near the page.
    const onF = midis(all[4]!) as number[];
    expect(onF.slice(0, 6).map((m) => m - onF[0]!)).toEqual([0, 7, 12, 0, 7, 9]);
    expect(onF[0]! % 12).toBe(5);
    // Every bar of the head has a line now, and nothing is marked as written that isn't.
    const bars = barsOf(TUNE);
    expect(bars.slice(2).every((b) => b.bass?.length && b.bassDerived)).toBe(true);
    expect(bars.slice(0, 2).every((b) => b.bass?.length && !b.bassDerived)).toBe(true);
    // Each bar adds up.
    for (const b of bars.slice(2)) expect(b.bass!.reduce((a, n) => a + n.beats, 0)).toBeCloseTo(4);
  });

  it("gives the figure the thirds and sevenths of the chord it is on", () => {
    const text = "key: C\n| C | Cm7 | C7 | Cmaj7 |\nb| C3 E3 G3 B3 | simile | | |\n";
    expect(pitches(text)).toEqual([
      ["C3", "E3", "G3", "B3"],
      ["C3", "Eb3", "G3", "Bb3"],
      ["C3", "E3", "G3", "Bb3"],
      ["C3", "E3", "G3", "B3"],
    ]);
    // A flat five where the chord has one; a fourth for the third of a sus chord.
    expect(pitches("key: C\n| C | Cm7b5 | Csus |\nb| C3 E3 G3 E3 | simile | |\n").slice(1)).toEqual([
      ["C3", "Eb3", "Gb3", "Eb3"],
      ["C3", "F3", "G3", "F3"],
    ]);
  });

  it("starts again with each chord of a bar, and a note tied over the bar line lands on the next chord", () => {
    const all = pitches(TUNE);
    // "F G7": the first half of the figure on F, then the first half again on G.
    const split = midis(all[8]!) as number[];
    expect(barsOf(TUNE)[8]!.bass!.map((n) => n.beats)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(split.slice(0, 4).map((m) => m - split[0]!)).toEqual([0, 7, 12, 0]);
    expect(split.slice(4).map((m) => m - split[4]!)).toEqual([0, 7, 12, 0]);
    expect([split[0]! % 12, split[4]! % 12]).toEqual([5, 7]);
    // Bar 4 of the head (C) leads into Dm7: its last note, tied over, is already the D the next bar starts on.
    const bars = barsOf(TUNE);
    const lead = bars[5]!.bass!;
    expect(lead[lead.length - 1]).toMatchObject({ pitch: bars[6]!.bass![0]!.pitch, tie: true });
    expect(parsePitch(bars[6]!.bass![0]!.pitch!)!.midi % 12).toBe(2);
    // The last bar of the tune has nothing to tie to.
    const end = bars[9]!.bass!;
    expect(end[end.length - 1]!.tie).toBeUndefined();
  });

  it("stays within a bass's range, an octave below the page where the part is written high", () => {
    const chart = parseChartText(TUNE).chart;
    const a = arrange(chart, { feel: "even8", countInBars: 0, seed: 3, key: parseKey(chart.key) });
    const bass = a.events.flatMap((e) => (e.track === "bass" ? [e as NoteEvent] : []));
    // The page goes up to C4, so the whole part sounds an octave down, the bars carried on included.
    expect(bass.every((e) => e.ids)).toBe(true);
    expect(Math.min(...bass.map((e) => e.midi[0]!))).toBeGreaterThanOrEqual(28);
    expect(Math.max(...bass.map((e) => e.midi[0]!))).toBeLessThanOrEqual(55);
    expect(bass.filter((e) => e.time < 4).map((e) => e.midi[0])).toEqual([36, 43, 48, 36, 43, 45, 36]);
    // The tied note and the note it is tied to are one note.
    const tied = bass.find((e) => e.ids!.length === 2)!;
    expect(tied.duration).toBeGreaterThan(0.9);
  });

  it("carries on a figure of more than one bar in step, and stops at 'walk'", () => {
    const text = "key: C\n| C | C | C | C | C | C |\nb| C3 G3 C3 G3 | E3 G3 E3 G3 | simile | | | walk |\n";
    const all = pitches(text);
    expect(all[2]).toEqual(["C3", "G3", "C3", "G3"]);
    expect(all[3]).toEqual(["E3", "G3", "E3", "G3"]);
    expect(all[4]).toEqual(["C3", "G3", "C3", "G3"]);
    expect(all[5]).toEqual([]);
    // After "walk" the bass plays a line of its own there: notes with no place on the sheet.
    const chart = parseChartText(text).chart;
    const bass = arrange(chart, { feel: "swing", countInBars: 0, seed: 3, key: parseKey(chart.key) }).events.filter((e) => e.track === "bass") as NoteEvent[];
    expect(bass.filter((e) => e.time >= 20).length).toBeGreaterThan(0);
    expect(bass.filter((e) => e.time >= 20).every((e) => !e.ids)).toBe(true);
  });

  it("changes nothing without the direction, and leaves bars with no chord alone", () => {
    const plain = TUNE.replace("b| simile\n", "");
    const bars = barsOf(plain);
    expect(bars.slice(2).every((b) => !b.bass)).toBe(true);
    expect(continueBass(bars)).toBe(bars);
    expect(pitches("key: C\n| C | N.C. | F |\nb| C3 G3 C3 G3 | simile | |\n")[1]).toEqual([]);
    // Asked to carry on with nothing written to carry on: the bass walks.
    expect(pitches("key: C\n| C | F |\nb| simile | |\n")).toEqual([[], []]);
  });

  it("says what chord a figure written over no chord spells out", () => {
    const key = parseKey("C");
    expect(impliedBassChords(barsOf(TUNE), key)).toEqual(["C", "C", null, null, null, null, null, null, null, null]);
    // The figure's own third and seventh, where it has them; the key's third where it has none.
    expect(impliedBassChords(barsOf("key: F\n| N.C. | N.C. |\nb| D3 F3 A3 C4 | D3 F3 A3 C4 |\n"), parseKey("F"))).toEqual(["Dm7", "Dm7"]);
    expect(impliedBassChords(barsOf("key: F\n| N.C. | Gm7 |\nb| D3 A3 D3 A3 | G2 D3 G2 D3 |\n"), parseKey("F"))).toEqual(["Dm", null]);
    expect(impliedBassChords(barsOf("key: C\n| N.C. |\nb| G2 B2 D3 F3 |\n"), parseKey("C"))).toEqual(["G7"]);
  });
});

describe("switching the figure on and off by hand", () => {
  const plain = TUNE.replace("b| simile\n", "");

  it("is offered where a written bass line has bars after it to carry on through", () => {
    expect(bassSimile(parseChartText(plain).chart)).toEqual({ possible: true, on: false });
    expect(bassSimile(parseChartText(TUNE).chart)).toEqual({ possible: true, on: true });
    // Nothing written, or everything written: nothing to switch.
    expect(bassSimile(parseChartText("| C | F | G | C |\n").chart).possible).toBe(false);
    expect(bassSimile(parseChartText("| C | F |\nb| C3 G3 C3 G3 | F2 C3 F2 C3 |\n").chart).possible).toBe(false);
  });

  it("puts the direction on the first bar after the written ones, and takes it out again", () => {
    const off = parseChartText(plain).chart;
    const on = setBassSimile(off, true);
    // Exactly what the page's own direction gives.
    expect(on).toEqual(parseChartText(TUNE).chart);
    expect(chartToText(on)).toContain("b| simile |");
    expect(barTimeline(on).bars.slice(2).every((b) => b.bassDerived)).toBe(true);
    expect(setBassSimile(on, false)).toEqual(off);
    expect(off.sections[1]!.bars[0]!.bassCue).toBeUndefined(); // the chart handed in is left as it was
    // A "walk" written further on stays where it is either way.
    const walk = parseChartText("| C | C | C | C |\nb| C3 G3 C3 G3 | simile | | walk |\n").chart;
    expect(setBassSimile(walk, false).sections[0]!.bars.map((b) => b.bassCue)).toEqual([undefined, undefined, undefined, "walk"]);
    expect(setBassSimile(setBassSimile(walk, false), true)).toEqual(walk);
  });
});
