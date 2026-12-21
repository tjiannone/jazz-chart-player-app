import { describe, expect, it } from "vitest";
import {
  barFill,
  chartTextAfterEdit,
  chartToText,
  editMelody,
  neighbourNote,
  parseChartText,
  parseKey,
  prettyPitch,
  shiftSemitone,
  spellMidi,
  stepPitch,
  type Chart,
  type NoteEdit,
} from "../src";

const F = parseKey("F");
const TEXT = `title: Test
key: F
time: 4/4
pickup: 1

| N.C. |
m| A4:0.5 Bb4:0.5 |
| F7 | Bb7 | F7 | Cm7 F7 |
m| C5 A4 C5:0.5 D5:0.5 Eb5 | D5:1.5 C5:0.5 Ab4:2~ | Ab4:4 |  |
`;
const chart = () => parseChartText(TEXT).chart;
const melody = (c: Chart, bar: number) =>
  (c.sections.flatMap((s) => s.bars)[bar]!.melody ?? []).map((n) => `${n.pitch ?? "r"}:${n.beats}${n.tie ? "~" : ""}`).join(" ");
const apply = (c: Chart, bar: number, note: number, edit: NoteEdit) => editMelody(c, { bar, note }, edit, F);

describe("pitch helpers", () => {
  it("steps along the key signature", () => {
    expect(stepPitch("A4", 1, F)).toBe("Bb4");
    expect(stepPitch("Bb4", 1, F)).toBe("C5");
    expect(stepPitch("C5", -1, F)).toBe("Bb4");
    expect(stepPitch("C4", -1, F)).toBe("Bb3");
    expect(stepPitch("B4", 1, null)).toBe("C5");
    expect(stepPitch("E4", 1, parseKey("D"))).toBe("F#4");
    // A step from an altered note lands on the plain note of the next line or space.
    expect(stepPitch("Eb5", 1, F)).toBe("F5");
  });

  it("moves by semitone, sharp going up and flat going down, unless the key has the note", () => {
    expect(shiftSemitone("A4", 1, F)).toBe("Bb4"); // in the key
    expect(shiftSemitone("C5", 1, F)).toBe("C#5");
    expect(shiftSemitone("D5", -1, F)).toBe("Db5");
    expect(shiftSemitone("Bb4", 1, F)).toBe("B4");
    expect(shiftSemitone("B4", 1, null)).toBe("C5");
    expect(shiftSemitone("C4", -1, null)).toBe("B3");
  });

  it("keeps the octave with the letter", () => {
    expect(spellMidi(59, parseKey("Gb"), "flat")).toBe("Cb4");
    expect(spellMidi(60, null, "flat")).toBe("C4");
    expect(spellMidi(65, parseKey("F#"), "sharp")).toBe("E#4");
  });

  it("writes pitches with real accidentals", () => {
    expect(prettyPitch("Bb4")).toBe("B♭4");
    expect(prettyPitch("F#5")).toBe("F♯5");
    expect(prettyPitch("B4")).toBe("B4");
  });
});

describe("editMelody", () => {
  it("fixes a pitch without touching anything else", () => {
    const before = chart();
    const { chart: after, select } = apply(before, 1, 1, { type: "step", by: 1 });
    expect(melody(after, 1)).toBe("C5:1 Bb4:1 C5:0.5 D5:0.5 Eb5:1");
    expect(melody(before, 1)).toBe("C5:1 A4:1 C5:0.5 D5:0.5 Eb5:1"); // original untouched
    expect(melody(after, 0)).toBe(melody(before, 0));
    expect(select).toEqual({ bar: 1, note: 1 });
  });

  it("works on the pickup bar", () => {
    const { chart: after } = apply(chart(), 0, 0, { type: "step", by: 1 });
    expect(melody(after, 0)).toBe("Bb4:0.5 Bb4:0.5");
  });

  it("changes octave, semitone and length", () => {
    let c = apply(chart(), 1, 4, { type: "semitone", by: 1 }).chart;
    expect(melody(c, 1)).toContain("E5:1");
    c = apply(c, 1, 0, { type: "octave", by: -1 }).chart;
    expect(melody(c, 1).startsWith("C4:1")).toBe(true);
    c = apply(c, 1, 0, { type: "length", beats: 0.5 }).chart;
    expect(melody(c, 1).startsWith("C4:0.5")).toBe(true);
    expect(barFill(c, 1)).toEqual({ have: 3.5, want: 4 });
  });

  it("makes a short or long bar add up", () => {
    let c = apply(chart(), 1, 0, { type: "length", beats: 0.5 }).chart;
    c = apply(c, 1, 0, { type: "fit" }).chart;
    expect(barFill(c, 1)).toEqual({ have: 4, want: 4 });
    expect(melody(c, 1).endsWith("r:0.5")).toBe(true);

    c = apply(chart(), 1, 0, { type: "length", beats: 2 }).chart; // 5 beats now
    c = apply(c, 1, 0, { type: "fit" }).chart;
    expect(barFill(c, 1)).toEqual({ have: 4, want: 4 });
    expect(melody(c, 1)).toBe("C5:2 A4:1 C5:0.5 D5:0.5");
  });

  it("turns notes into rests and back, and toggles ties", () => {
    let c = apply(chart(), 2, 2, { type: "tie" }).chart;
    expect(melody(c, 2)).toBe("D5:1.5 C5:0.5 Ab4:2");
    c = apply(c, 2, 2, { type: "tie" }).chart;
    expect(melody(c, 2)).toBe("D5:1.5 C5:0.5 Ab4:2~");
    c = apply(c, 2, 2, { type: "rest" }).chart;
    expect(melody(c, 2)).toBe("D5:1.5 C5:0.5 r:2"); // the tie goes with the note
    c = apply(c, 2, 2, { type: "rest" }).chart;
    expect(melody(c, 2)).toBe("D5:1.5 C5:0.5 C5:2"); // comes back at the pitch before it
  });

  it("adds and deletes notes, keeping a sensible selection", () => {
    const added = apply(chart(), 1, 4, { type: "insert" });
    expect(melody(added.chart, 1)).toBe("C5:1 A4:1 C5:0.5 D5:0.5 Eb5:1 Eb5:1");
    expect(added.select).toEqual({ bar: 1, note: 5 });
    const removed = apply(added.chart, 1, 5, { type: "delete" });
    expect(melody(removed.chart, 1)).toBe("C5:1 A4:1 C5:0.5 D5:0.5 Eb5:1");
    expect(removed.select).toEqual({ bar: 1, note: 4 });
  });

  it("lets an empty bar be filled in", () => {
    // Bar 4 has chords but no melody: it is offered as one bar-long rest.
    let c = apply(chart(), 4, 0, { type: "step", by: 1 }).chart;
    expect(melody(c, 4)).toBe("Bb4:4");
    c = apply(c, 4, 0, { type: "length", beats: 1 }).chart;
    const added = apply(c, 4, 0, { type: "insert" });
    expect(melody(added.chart, 4)).toBe("Bb4:1 Bb4:3"); // the new note fills the rest of the bar
    // ...and a bar edited back to silence is an empty bar again.
    const silent = apply(chart(), 3, 0, { type: "rest" }).chart;
    expect(silent.sections.flatMap((s) => s.bars)[3]!.melody).toBeUndefined();
  });

  it("survives being written to text and read back", () => {
    let c = chart();
    c = apply(c, 1, 1, { type: "step", by: 1 }).chart;
    c = apply(c, 2, 0, { type: "length", beats: 1 / 3 }).chart;
    c = apply(c, 4, 0, { type: "semitone", by: -1 }).chart;
    const again = parseChartText(chartToText(c)).chart;
    for (let b = 0; b < 5; b++) expect(melody(again, b)).toBe(melody(c, b));
    expect(again.key).toBe("F");
    expect(again.title).toBe("Test");
    expect(again.sections.flatMap((s) => s.bars)[0]!.pickup).toBe(true);
    expect(again.sections.flatMap((s) => s.bars).map((b) => b.chords.map((x) => x.symbol).join(" "))).toEqual(
      c.sections.flatMap((s) => s.bars).map((b) => b.chords.map((x) => x.symbol).join(" ")),
    );
  });
});

describe("neighbourNote", () => {
  it("walks through the chart across bar lines, visiting empty bars", () => {
    const c = chart();
    expect(neighbourNote(c, { bar: 0, note: 1 }, 1)).toEqual({ bar: 1, note: 0 });
    expect(neighbourNote(c, { bar: 1, note: 0 }, -1)).toEqual({ bar: 0, note: 1 });
    expect(neighbourNote(c, { bar: 3, note: 0 }, 1)).toEqual({ bar: 4, note: 0 });
    expect(neighbourNote(c, { bar: 4, note: 0 }, 1)).toBeNull();
    expect(neighbourNote(c, { bar: 0, note: 0 }, -1)).toBeNull();
  });
});

describe("chartTextAfterEdit", () => {
  it("keeps the reader's notes and the tempo and feel headers", () => {
    const text = `# Check bar 3: the last note was unclear\ntitle: Test\nkey: F\ntempo: 132\nfeel: bossa\n\n| F7 | Bb7 |\nm| C5 A4 C5 D5 | D5:4 |\n`;
    const c = parseChartText(text).chart;
    const out = chartTextAfterEdit(text, editMelody(c, { bar: 0, note: 1 }, { type: "step", by: 1 }, F).chart);
    expect(out.startsWith("# Check bar 3: the last note was unclear\n")).toBe(true);
    const again = parseChartText(out);
    expect(again.meta.tempo).toBe("132");
    expect(again.meta.feel).toBe("bossa");
    expect(again.chart.title).toBe("Test");
    expect(melody(again.chart, 0)).toBe("C5:1 Bb4:1 C5:1 D5:1");
    // Writing it again changes nothing more.
    expect(chartTextAfterEdit(out, again.chart)).toBe(out);
  });
});
