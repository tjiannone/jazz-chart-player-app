import { describe, expect, it } from "vitest";
import { barTimeline, buildChartFromLines, chartToText, expandRepeats, keyNameFor, mulberry32, pairNotes, parseChartText, parseChord, parsePosition, pickupBeatsOf, positionName, type Chart, type MeasuredLine } from "../src";

import linesA from "./fixtures/lines-1-4.json";
import linesB from "./fixtures/lines-5-7.json";
import measuredJson from "./fixtures/measured-7-lines.json";
import { TEST_TUNE } from "./fixtures/testTune";

// The fixtures all come from one tune written for these tests: see fixtures/README.md.
const measured = measuredJson as MeasuredLine[];
/** The tune that was engraved, read and measured: what the reader should arrive at. */
const tune = parseChartText(TEST_TUNE).chart;
const pitchesIn = (chart: Chart) => barTimeline(chart).bars.map((b) => (b.melody ?? []).filter((n) => n.pitch).map((n) => n.pitch).join(" "));
/** Chords by what they are, not how they are spelled: Em7b5 and Eø7 are the same chord. */
const chordsIn = (chart: Chart) =>
  barTimeline(chart).bars.map((b) =>
    b.chords.map((c) => {
      const p = parseChord(c.symbol);
      return p ? `${p.root}:${p.intervals.join(",")}:${c.beats}` : `${c.symbol}:${c.beats}`;
    }),
  );

describe("reading by line", () => {
  it("maps coloured-line positions to staff steps", () => {
    expect(parsePosition("on red")).toBe(0); // E4
    expect(parsePosition("on green")).toBe(4); // B4
    expect(parsePosition("green-blue")).toBe(5); // C5
    expect(parsePosition("Blue-Purple")).toBe(7);
    expect(parsePosition("between green and blue")).toBe(5);
    expect(parsePosition("blue line")).toBe(6);
    expect(parsePosition("above purple")).toBe(9); // G5
    expect(parsePosition("ledger below 1")).toBe(-2); // middle C
    expect(parsePosition("rest")).toBeNull();
    expect(parsePosition("somewhere")).toBeNull();
  });

  it("names keys from signatures", () => {
    expect(keyNameFor({ type: "flats", count: 2 }, "Bbmaj7")).toBe("Bb");
    expect(keyNameFor({ type: "flats", count: 2 }, "Gm6")).toBe("G minor");
    expect(keyNameFor({ type: "sharps", count: 1 }, "G")).toBe("G");
    expect(keyNameFor({ type: "none", count: 0 }, "Am7")).toBe("A minor");
  });

  it("expands repeats and endings", () => {
    const b = (o: Partial<{ repeatStart: boolean; repeatEnd: boolean; ending: number | null }> = {}) => ({ repeatStart: false, repeatEnd: false, ending: null, ...o });
    expect(expandRepeats([b(), b(), b()])).toEqual([0, 1, 2]);
    expect(expandRepeats([b({ repeatStart: true }), b({ repeatEnd: true }), b()])).toEqual([0, 1, 0, 1, 2]);
    // |: 0 1 [1. 2 :| [2. 3 | 4
    expect(expandRepeats([b({ repeatStart: true }), b(), b({ ending: 1, repeatEnd: true }), b({ ending: 2 }), b()])).toEqual([0, 1, 2, 0, 1, 3, 4]);
    // A repeat with no start sign goes back to the top.
    expect(expandRepeats([b(), b({ repeatEnd: true }), b()])).toEqual([0, 1, 0, 1, 2]);
  });

  it("builds a chart from real replies (two requests covering 7 lines)", () => {
    const r = buildChartFromLines([linesA, linesB], { measured, linesPerReply: [4, 3] });
    const { chart } = r;
    expect(chart.key).toBe("Bb");
    expect(chart.timeSignature).toEqual({ beats: 4, unit: 4 });
    expect(pickupBeatsOf(chart)).toBe(1);
    const { bars, timing } = barTimeline(chart);
    expect(bars).toHaveLength(29); // pickup + 28
    // The page prints maj7 as a triangle, m7b5 as a slashed circle and dim as a circle: all understood.
    expect(r.unknownSymbols).toEqual([]);
    expect(chordsIn(chart)).toEqual(chordsIn(tune));
    const sym = (n: number) => bars[n]!.chords.map((c) => c.symbol).join(" ");
    expect(sym(1)).toBe("Bbmaj7");
    expect(sym(13)).toBe("Eø7 A7b9");
    expect(sym(20)).toBe("G7#5");
    // Key signature applied in code: the pickup on the middle line is Bb, not B.
    expect(bars[0]!.melody).toEqual([{ pitch: "Bb4", beats: 1 }]);
    // Natural signs cancel the key signature's Eb and Bb.
    expect(bars[10]!.melody!.map((n) => n.pitch)).toEqual(["E5", "D5", "B4"]);
    // A flat written once lasts the bar: the second A in the bar is still Ab.
    expect(bars[6]!.melody!.map((n) => n.pitch)).toEqual(["Ab4", "Bb4", "Ab4"]);
    // Quarter-note triplet, exact.
    expect(bars[11]!.melody!.map((n) => n.beats)).toEqual([2 / 3, 2 / 3, 2 / 3, 2]);
    // Ties, within a line.
    expect(bars[23]!.melody!.at(-1)).toEqual({ pitch: "Ab4", beats: 2, tie: true });
    // Every bar adds up.
    bars.forEach((b, i) => {
      if (b.melody) expect(b.melody.reduce((a, n) => a + n.beats, 0)).toBeCloseTo(timing[i]!.beats);
    });
    // Rhythms, rests and ties all match the tune.
    expect(bars.map((b) => b.melody ?? [])).toEqual(barTimeline(tune).bars.map((b) => b.melody ?? []));
    // And it survives the text format.
    const again = parseChartText(chartToText(chart));
    expect(again.warnings).toEqual([]);
    expect(again.chart).toEqual(chart);
  });

  it("carries a chord over a bar with nothing written above it", () => {
    const note = (pos: string, beats: number) => ({ pos, acc: "none", beats, tie: false });
    const r = buildChartFromLines([{
      key_signature: { type: "none", count: 0 }, time_signature: { beats: 4, unit: 4 },
      lines: [{ bars: [
        { chords: [{ symbol: "G7#5", beats: 4 }], notes: [note("on green", 4)], bar_end: "single" },
        { chords: [], notes: [note("green-blue", 4)], bar_end: "single" },
        { chords: [{ symbol: "C-7", beats: 4 }], notes: [note("on green", 4)], bar_end: "final" },
      ] }],
    }]);
    expect(r.chart.sections[0]!.bars.map((b) => b.chords.map((c) => c.symbol).join(" "))).toEqual(["G7#5", "G7#5", "Cm7"]);
  });

  it("keeps an accidental for the rest of the bar and through a tie", () => {
    const note = (pos: string, acc = "none", beats = 1, tie = false) => ({ pos, acc, beats, tie });
    const r = buildChartFromLines([{
      key_signature: { type: "none", count: 0 }, time_signature: { beats: 4, unit: 4 },
      lines: [{ bars: [
        { chords: [{ symbol: "C7", beats: 4 }], notes: [note("on green", "flat"), note("on green"), note("green-blue"), note("on green", "none", 1, true)], bar_end: "single" },
        { chords: [], acc_count: 1, notes: [note("on green", "none", 2), note("on green", "none", 2)], bar_end: "final" },
      ] }],
    }]);
    const bars = r.chart.sections[0]!.bars;
    expect(bars[0]!.melody!.map((n) => n.pitch)).toEqual(["Bb4", "Bb4", "C5", "Bb4"]);
    // Tied over the bar line: still Bb; the next B in the new bar is natural again.
    expect(bars[1]!.melody!.map((n) => n.pitch)).toEqual(["Bb4", "B4"]);
    expect(r.uncertainties.join(" ")).toMatch(/accidental sign/);
  });
});

/** What is printed on the page behind the fixtures: the tune itself. */
const ON_THE_PAGE = pitchesIn(tune);
const pitchesOf = (r: ReturnType<typeof buildChartFromLines>) => pitchesIn(r.chart);

describe("pairing what was read with what was measured", () => {
  const m = (step: number, hollow = false, x = 0) => ({ x, step, residual: 0, hollow });

  it("pairs one to one when the counts agree, whatever the model guessed", () => {
    const got = pairNotes([{ step: 9, hollow: false }, { step: null, hollow: false }], [m(3), m(5)]);
    expect(got.map((g) => g?.step)).toEqual([3, 5]);
  });

  it("drops a stray measurement", () => {
    const got = pairNotes([{ step: 4, hollow: false }, { step: 6, hollow: true }], [m(4), m(1, true), m(6, true)]);
    expect(got.map((g) => g?.step)).toEqual([4, 6]);
  });

  it("leaves a note unpaired when its head wasn't found", () => {
    const got = pairNotes([{ step: 2, hollow: false }, { step: 5, hollow: false }, { step: 7, hollow: false }], [m(2), m(7)]);
    expect(got.map((g) => g?.step ?? null)).toEqual([2, null, 7]);
  });

  it("takes every pitch from the measurements on the real page", () => {
    const r = buildChartFromLines([linesA, linesB], { measured, linesPerReply: [4, 3] });
    expect(pitchesOf(r)).toEqual(ON_THE_PAGE);
    // In particular the two notes hanging below the first ledger line (Bb), next to the C on it.
    expect(pitchesOf(r).slice(7, 9)).toEqual(["G4 Eb4 Bb3", "Bb3 C4 Gb4"]);
    expect(r.uncertainties.filter((u) => /couldn't be measured|sits between/.test(u))).toEqual([]);
    // The measurement also picked up a sharp sign and a beam as noteheads (lines 4 and 6). A sign
    // in front of a note that has one, and a mark whose height fits no line or space, are set
    // aside without a warning: only a clean head that went unread would be worth one.
    expect(measured[3]!.notes.length + measured[5]!.notes.length).toBeGreaterThan(11 + 15);
    expect(r.uncertainties.filter((u) => /noteheads/.test(u))).toEqual([]);
    expect(r.chart.key).toBe("Bb");
    expect(parseChartText(chartToText(r.chart)).chart).toEqual(r.chart);
  });

  it("gives the same pitches however far off the model's own guesses are", () => {
    const names = ["ledger below 2", "below ledger 1", "ledger below 1", "below red", "on red", "red-orange", "on orange", "orange-green", "on green", "green-blue", "on blue", "blue-purple", "on purple", "above purple", "ledger above 1", "above ledger 1"];
    for (let seed = 1; seed <= 20; seed++) {
      const rng = mulberry32(seed);
      const scramble = (reply: unknown) => {
        const copy = JSON.parse(JSON.stringify(reply));
        for (const line of copy.lines) {
          for (const bar of line.bars) {
            for (const n of bar.notes) {
              if (n.pos === "rest") continue;
              const at = names.indexOf(n.pos);
              const shift = Math.round((rng() - 0.5) * 6); // up to three steps either way
              n.pos = names[Math.max(0, Math.min(names.length - 1, at + shift))];
            }
          }
        }
        return copy;
      };
      // Even in the two bars where the measurement holds a stray, the stray is the one set aside.
      const r = buildChartFromLines([scramble(linesA), scramble(linesB)], { measured, linesPerReply: [4, 3] });
      expect(pitchesOf(r)).toEqual(ON_THE_PAGE);
    }
  });

  it("sets aside a mark that doesn't sit on a line or space rather than a clean head", () => {
    // Three notes read, four heads measured; the model's guesses are all a step or two out.
    const got = pairNotes(
      [{ step: 6, hollow: false }, { step: 6, hollow: false }, { step: 9, hollow: false }],
      [m(5, false, 10), m(6, false, 13), { x: 14.8, step: 1, residual: 0.42, hollow: false }, m(9, false, 15.5)],
    );
    expect(got.map((g) => g?.step)).toEqual([5, 6, 9]);
  });

  it("finds its lines again when a reply leaves one out", () => {
    // The page has an empty staff behind the title; it was sent with the first four lines and the
    // reply skipped it. Going by position, every line would take the measurements of the one above.
    const titleStaff: MeasuredLine = { hasClef: false, barLines: [], notes: [5, 5.5, 7, 8.5].map((x, k) => ({ x, step: k * 2, residual: 0.4, hollow: false })) };
    const r = buildChartFromLines([linesA, linesB], { measured: [titleStaff, ...measured], linesPerReply: [5, 3] });
    expect(pitchesOf(r)).toEqual(ON_THE_PAGE);
    expect(r.uncertainties.join(" ")).toMatch(/5 lines of the page were sent together but 4 came back/);
  });

  it("falls back to the model's estimate, and says so, where a head wasn't measured", () => {
    const partial: MeasuredLine[] = JSON.parse(JSON.stringify(measured));
    const line2 = partial[1]!;
    line2.notes = line2.notes.filter((n) => n.step !== 3); // lose both A flats in line 2
    const r = buildChartFromLines([linesA, linesB], { measured: partial, linesPerReply: [4, 3] });
    expect(pitchesOf(r)[6]).toBe("Ab4 Bb4 Ab4"); // the model happened to read these correctly
    expect(r.uncertainties.filter((u) => /Line 2, bar 2: one note couldn't be measured/.test(u))).toHaveLength(2);
  });

  it("isn't thrown by a bar line the measurement got wrong", () => {
    const off: MeasuredLine[] = JSON.parse(JSON.stringify(measured));
    const line3 = off[2]!;
    // Right count of bar lines, wrong places: the first one is far too early.
    line3.barLines = [line3.notes[0]!.x + 0.5, ...line3.barLines.slice(1)];
    const r = buildChartFromLines([linesA, linesB], { measured: off, linesPerReply: [4, 3] });
    expect(pitchesOf(r).slice(9, 13)).toEqual(ON_THE_PAGE.slice(9, 13));
  });

  it("without measurements it still builds a chart from the model's reading alone", () => {
    const r = buildChartFromLines([linesA, linesB]);
    expect(barTimeline(r.chart).bars).toHaveLength(29);
    // ...but the model put both notes under the ledger line a step too high, which is why heights are measured.
    expect(pitchesOf(r).slice(7, 9)).toEqual(["G4 Eb4 C4", "C4 C4 Gb4"]);
    expect(pitchesOf(r).filter((p, i) => p !== ON_THE_PAGE[i])).toHaveLength(2);
  });
});

describe("accidental signs seen by the measurement", () => {
  it("flags a sign that was seen in front of a note but not read", () => {
    const note = (pos: string, acc = "none") => ({ pos, acc, beats: 1, tie: false });
    const reply = {
      key_signature: { type: "none", count: 0 }, time_signature: { beats: 4, unit: 4 },
      lines: [{ bars: [{ chords: [{ symbol: "C7", beats: 4 }], notes: [note("on green"), note("green-blue"), note("on blue", "flat"), note("on green")], bar_end: "final" }] }],
    };
    const head = (x: number, step: number, sign?: number) => ({ x, step, residual: 0, hollow: false, ...(sign ? { sign } : {}) });
    const measured: MeasuredLine[] = [{ hasClef: false, barLines: [], notes: [head(5, 4, 1), head(9, 5), head(13, 6, 1), head(17, 4, 2)] }];
    const r = buildChartFromLines([reply], { measured });
    const flagged = r.uncertainties.filter((u) => /sign in front of note/.test(u));
    expect(flagged).toHaveLength(2); // notes 1 and 4; note 3's flat was read
    expect(flagged[0]).toMatch(/a flat sign in front of note 1/);
    expect(flagged[1]).toMatch(/a sharp or natural sign in front of note 4/);
  });
});

describe("what the page settles when the reading is unsure", () => {
  const read = (pos: string, beats: number, extra: Partial<{ acc: string; tie: boolean }> = {}) => ({ pos, acc: "none", beats, tie: false, ...extra });
  const head = (x: number, step: number, hollow = false) => ({ x, step, residual: 0, hollow });
  const melodyOf = (r: ReturnType<typeof buildChartFromLines>) =>
    r.chart.sections[0]!.bars.map((b) => (b.melody ?? []).map((n) => `${n.pitch ?? "r"}:${n.beats}${n.tie ? "~" : ""}`).join(" "));
  const plain = { key_signature: { type: "none", count: 0 }, time_signature: { beats: 4, unit: 4 } };

  it("gives both notes of a tie the height that was measured on one of them", () => {
    // The eighth has no ledger line and wasn't measured; it was read a step low. The whole note it
    // is tied to was measured.
    const reply = {
      ...plain,
      lines: [{ bars: [
        { chords: [{ symbol: "Bb7", beats: 4 }], notes: [read("above purple", 2), read("above purple", 1.5), read("ledger above 1", 0.5, { acc: "flat", tie: true })], bar_end: "single" },
        { chords: [{ symbol: "Ebmaj7", beats: 4 }], notes: [read("ledger above 1", 4)], bar_end: "final" },
      ] }],
    };
    const measured: MeasuredLine[] = [{ hasClef: false, barLines: [20], notes: [head(5, 9, true), head(11, 9), head(25, 11, true)] }];
    const r = buildChartFromLines([reply], { measured });
    expect(melodyOf(r)).toEqual(["G5:2 G5:1.5 Bb5:0.5~", "Bb5:4"]);
    expect(r.uncertainties.filter((u) => /couldn't be measured/.test(u))).toEqual([]);
    // Without the tie there is nothing to go on but the reading, and it says so.
    const untied = JSON.parse(JSON.stringify(reply));
    untied.lines[0].bars[0].notes[2].tie = false;
    const u = buildChartFromLines([untied], { measured });
    expect(melodyOf(u)[0]).toBe("G5:2 G5:1.5 Ab5:0.5");
    expect(u.uncertainties.filter((x) => /couldn't be measured/.test(x))).toHaveLength(1);
    // It works backwards too: the first note measured, the note it ties into not.
    const back: MeasuredLine[] = [{ hasClef: false, barLines: [20], notes: [head(5, 9, true), head(11, 9), head(17, 11)] }];
    expect(melodyOf(buildChartFromLines([reply], { measured: back }))).toEqual(["G5:2 G5:1.5 Bb5:0.5~", "Bb5:4"]);
  });

  it("corrects note lengths that contradict the noteheads when only one correction fills the bar", () => {
    // Printed: dotted quarter, eighth tied to a half. Read: dotted half, eighth tied to an eighth.
    const reply = {
      ...plain,
      lines: [{ bars: [{ chords: [{ symbol: "Am7", beats: 2 }, { symbol: "D7", beats: 2 }], notes: [read("on green", 3, { acc: "natural" }), read("orange-green", 0.5, { tie: true }), read("orange-green", 0.5)], bar_end: "final" }] }],
    };
    const measured: MeasuredLine[] = [{ hasClef: false, barLines: [], notes: [head(4, 4), head(12, 3), head(15, 3, true)] }];
    const r = buildChartFromLines([reply], { measured });
    expect(melodyOf(r)).toEqual(["B4:1.5 A4:0.5~ A4:2"]);
    expect(r.uncertainties.join(" ")).toMatch(/note lengths read didn't match the noteheads .* corrected to fit/);
  });

  it("only points it out when no single correction fits", () => {
    const reply = { ...plain, lines: [{ bars: [{ chords: [{ symbol: "C", beats: 4 }], notes: [read("on green", 2), read("on blue", 2)], bar_end: "final" }] }] };
    const measured: MeasuredLine[] = [{ hasClef: false, barLines: [], notes: [head(4, 4), head(12, 6, true)] }];
    const r = buildChartFromLines([reply], { measured });
    expect(melodyOf(r)).toEqual(["B4:2 D5:2"]);
    expect(r.uncertainties.join(" ")).toMatch(/a note's length doesn't match its notehead/);
  });
});

describe("a tune on several pages", () => {
  // The same seven lines, as if lines 1-4 were on one page and lines 5-7 on the next, each
  // page read in two requests: what the app does when two pictures are given.
  type Reply = { key_signature: unknown; time_signature: unknown; lines: typeof linesA.lines; uncertain: string[] };
  const slice = (reply: Reply, from: number, to: number, first: boolean) => ({
    ...reply,
    key_signature: first ? reply.key_signature : null,
    time_signature: first ? reply.time_signature : null,
    lines: reply.lines.slice(from, to),
    uncertain: first ? reply.uncertain : [],
  });
  const replies = [slice(linesA, 0, 2, true), slice(linesA, 2, 4, false), slice(linesB, 0, 2, true), slice(linesB, 2, 3, false)];
  const paged = { measured, linesPerReply: [2, 2, 2, 1], linesPerPage: [4, 3] };

  it("reads as one tune, the same as from a single page", () => {
    const one = buildChartFromLines([linesA, linesB], { measured, linesPerReply: [4, 3] });
    const two = buildChartFromLines(replies, paged);
    expect(pitchesIn(two.chart)).toEqual(pitchesIn(one.chart));
    expect(chordsIn(two.chart)).toEqual(chordsIn(one.chart));
    expect(two.chart.key).toBe(one.chart.key);
    expect(two.chart.timeSignature).toEqual(one.chart.timeSignature);
    expect(pickupBeatsOf(two.chart)).toBe(pickupBeatsOf(one.chart));
    expect(two.barsWithMelody).toBe(one.barsWithMelody);
  });

  it("names a line by its page in what it asks you to check", () => {
    // Line 6 of the tune is line 2 of page 2: drop one of its notes from the reply, so there is something to report.
    const broken = JSON.parse(JSON.stringify(replies)) as typeof replies;
    const bar = broken[2]!.lines[1]!.bars.find((b) => b.notes.filter((n) => n.pos !== "rest").length > 2)!;
    bar.notes.splice(bar.notes.findIndex((n) => n.pos !== "rest"), 1);
    const paged2 = buildChartFromLines(broken, paged).uncertainties.join("\n");
    const flat = buildChartFromLines(broken, { measured, linesPerReply: [2, 2, 2, 1] }).uncertainties.join("\n");
    expect(paged2).toMatch(/Page 2, line 2, bar \d/);
    expect(paged2).not.toMatch(/Line 6/);
    expect(flat).toMatch(/Line 6, bar \d/);
  });

});

describe("a bass line written under the melody", () => {
  const note = (pos: string, beats: number, more: Record<string, unknown> = {}) => ({ pos, acc: "none", beats, tie: false, ...more });
  const bar = (notes: unknown[], chords: unknown[] = [], more: Record<string, unknown> = {}) => ({ repeat_start: false, ending: null, section: null, chords, acc_count: 0, notes, bar_end: "single", ...more });
  // Two systems of two staves each: melody over a bass part.
  const reply = {
    title: "Vamp",
    composer: null,
    key_signature: { type: "flats", count: 1 },
    time_signature: { beats: 4, unit: 4 },
    lines: [
      { clef: "treble", bars: [bar([note("on blue", 2), note("on purple", 2)], [{ symbol: "Dm7", beats: 4 }]), bar([note("blue-purple", 4)], [{ symbol: "Dm7", beats: 4 }])] },
      // On a bass staff the same positions are other notes: "on green" is D3, "on purple" A3, the first ledger line above is middle C.
      { clef: "bass", bars: [bar([note("on green", 1.5), note("on purple", 0.5), note("rest", 1), note("ledger above 1", 1)]), bar([note("on green", 1), note("on blue", 1), note("on purple", 1, { tie: true }), note("on purple", 1)])] },
      { clef: "treble", bars: [bar([note("on green", 2, { acc: "natural" }), note("orange-green", 2)], [{ symbol: "G7", beats: 4 }]), bar([note("green-blue", 4)], [{ symbol: "Cmaj7", beats: 4 }])] },
      { clef: "bass", bars: [bar([note("on red", 2), note("on orange", 2, { acc: "natural" })]), bar([note("orange-green", 4)])] },
    ],
    uncertain: [],
  };

  it("is read as the bass part of the bars above it, with a bass staff's note names", () => {
    const { chart, uncertainties } = buildChartFromLines([reply]);
    const bars = chart.sections.flatMap((s) => s.bars);
    expect(uncertainties).toEqual([]);
    // Four bars, not eight: the bass lines add no bars of their own.
    expect(bars).toHaveLength(4);
    expect(bars.map((b) => b.chords[0]!.symbol)).toEqual(["Dm7", "Dm7", "G7", "Cmaj7"]);
    expect(bars[0]!.melody!.map((n) => n.pitch)).toEqual(["D5", "F5"]);
    expect(bars[0]!.bass).toEqual([
      { pitch: "D3", beats: 1.5 },
      { pitch: "A3", beats: 0.5 },
      { pitch: null, beats: 1 },
      { pitch: "C4", beats: 1 },
    ]);
    // The tie holds within the bass part; the key signature (one flat) reaches it too.
    expect(bars[1]!.bass!.map((n) => n.pitch)).toEqual(["D3", "F3", "A3", "A3"]);
    expect(bars[1]!.bass![2]!.tie).toBe(true);
    expect(bars[2]!.bass!.map((n) => n.pitch)).toEqual(["G2", "B2"]);
    expect(bars[3]!.bass!.map((n) => n.pitch)).toEqual(["C3"]);
    // And the melody is untouched by it: B natural as marked, then A.
    expect(bars[2]!.melody!.map((n) => n.pitch)).toEqual(["B4", "A4"]);
  });

  it("takes the flat of the key on a bass staff's own B, and says when a bar has nothing above it", () => {
    const flat = { ...reply, lines: [reply.lines[0], { clef: "bass", bars: [bar([note("on orange", 4)]), bar([note("on orange", 4)]), bar([note("on red", 4)])] }] };
    const { chart, uncertainties } = buildChartFromLines([flat]);
    const bars = chart.sections.flatMap((s) => s.bars);
    expect(bars).toHaveLength(2);
    expect(bars[0]!.bass!.map((n) => n.pitch)).toEqual(["Bb2"]);
    expect(uncertainties.some((u) => /bass line has no bar of melody above it/.test(u))).toBe(true);
  });

  it("uses the heights measured on the bass staff, past its clef", () => {
    const head = (x: number, step: number, hollow = false) => ({ x, step, residual: 0, hollow });
    const measured = [
      { hasClef: true, barLines: [24], notes: [head(10, 6, true), head(17, 8, true), head(30, 7, true)] },
      // A bass clef is not seen by measuring (hasClef false), and its dot measures like a notehead at x = 1.5:
      // it must not be taken for the first note. The model read the first note a step out; the measurement puts it right.
      { hasClef: false, barLines: [24], notes: [head(1.5, 6), head(10, 4), head(14, 8), head(21, 10), head(27, 4), head(31, 6), head(35, 8), head(39, 8)] },
    ];
    const wrong = JSON.parse(JSON.stringify({ ...reply, lines: reply.lines.slice(0, 2) }));
    wrong.lines[1].bars[0].notes[0].pos = "green-blue";
    const { chart } = buildChartFromLines([wrong], { measured, linesPerReply: [2] });
    const bars = chart.sections.flatMap((s) => s.bars);
    expect(bars[0]!.bass!.map((n) => n.pitch)).toEqual(["D3", "A3", null, "C4"]);
    expect(bars[1]!.bass!.map((n) => n.pitch)).toEqual(["D3", "F3", "A3", "A3"]);
    expect(bars[0]!.melody!.map((n) => n.pitch)).toEqual(["D5", "F5"]);
  });

});

describe("a direction that the bass carries on", () => {
  const note = (pos: string, beats: number) => ({ pos, acc: "none", beats, tie: false });
  const bar = (notes: unknown[], chords: unknown[] = [], more: Record<string, unknown> = {}) => ({ repeat_start: false, ending: null, section: null, chords, acc_count: 0, notes, bar_end: "single", bass_cue: null, ...more });
  const reply = {
    title: "Carry On",
    composer: null,
    key_signature: { type: "none", count: 0 },
    time_signature: { beats: 4, unit: 4 },
    lines: [
      { clef: "treble", bars: [bar([note("rest", 4)], [{ symbol: "N.C.", beats: 4 }]), bar([note("rest", 4)])] },
      { clef: "bass", bars: [bar([note("red-orange", 2), note("orange-green", 2)]), bar([note("red-orange", 2), note("orange-green", 2)])] },
      // The head: one staff, with "bass continues simile" written under its first bar.
      { clef: "treble", bars: [bar([note("on red", 4)], [{ symbol: "A", beats: 4 }], { bass_cue: "simile", section: "Head" }), bar([note("on orange", 4)], [{ symbol: "D", beats: 4 }])] },
    ],
    uncertain: [],
  };

  it("is read from the page and kept on its bar", () => {
    const { chart, uncertainties } = buildChartFromLines([reply]);
    expect(uncertainties).toEqual([]);
    const bars = chart.sections.flatMap((s) => s.bars);
    expect(bars.map((b) => b.bassCue)).toEqual([undefined, undefined, "simile", undefined]);
    expect(bars[0]!.bass!.map((n) => n.pitch)).toEqual(["A2", "C3"]);
    // And the text of the chart carries it: read back, the figure goes on under the head, on A and then on D.
    const text = chartToText(chart);
    expect(text).toContain("b| simile |");
    const played = barTimeline(parseChartText(text).chart).bars;
    expect(played[2]!.bass!.map((n) => n.pitch)).toEqual(["A2", "C#3"]);
    expect(played[3]!.bass!.map((n) => n.pitch).map((p) => p!.replace(/\d/, ""))).toEqual(["D", "F#"]);
  });


  it("is understood however it is reported: the word asked for, the words on the page, or once for the line", () => {
    const withCue = (cue: unknown, where: "bar" | "line") => {
      const r = JSON.parse(JSON.stringify(reply));
      r.lines[2].bars[0].bass_cue = where === "bar" ? cue : null;
      if (where === "line") r.lines[2].bass_cue = cue;
      return buildChartFromLines([r]).chart.sections.flatMap((s) => s.bars).map((b) => b.bassCue);
    };
    for (const words of ["Simile", "BASS CONTINUES SIMILIE, FOLLOW CHANGES", "bass sim.", "cont. bass figure", "bass ostinato continues"]) {
      expect(withCue(words, "bar")).toEqual([undefined, undefined, "simile", undefined]);
    }
    expect(withCue("simile", "line")).toEqual([undefined, undefined, "simile", undefined]);
    expect(withCue("bass walks", "bar")).toEqual([undefined, undefined, "walk", undefined]);
    expect(withCue("straight 8ths", "bar")).toEqual([undefined, undefined, undefined, undefined]);
    expect(withCue(null, "bar")).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe("a page read on the device", () => {
  it("names every place on and around the staff in words that are understood again", () => {
    for (let step = -4; step <= 12; step++) expect(parsePosition(positionName(step))).toBe(step);
  });

  it("takes each note at the height it was measured, with nothing before the music to skip", () => {
    // One line as the on-device reader reports it: its measured lines hold only the notes of the music.
    const note = (step: number, beats: number, acc = "none") => ({ pos: positionName(step), acc, beats, tie: false });
    const bar = (chords: { symbol: string; beats: number }[], notes: ReturnType<typeof note>[]) => ({ repeat_start: false, ending: null, section: null, chords, bass_cue: null, acc_count: 0, notes, bar_end: "single" });
    const reply = {
      title: null,
      composer: null,
      key_signature: { type: "flats", count: 1 },
      time_signature: { beats: 4, unit: 4 },
      lines: [{ clef: "treble", bars: [bar([{ symbol: "F6", beats: 4 }], [note(1, 2), note(4, 1), note(5, 1, "natural")]), bar([{ symbol: "Gm7", beats: 2 }, { symbol: "C7", beats: 2 }], [note(4, 4)])] }],
      uncertain: [],
    };
    const measured: MeasuredLine[] = [{ hasClef: false, barLines: [20], notes: [1, 4, 5, 4].map((step, k) => ({ x: 6 + k * 6, step, residual: 0, hollow: false })) }];
    const { chart, unknownSymbols } = buildChartFromLines([reply], { measured, linesPerReply: [1], prefixDone: true });
    const bars = chart.sections.flatMap((s) => s.bars);
    expect(chart.key).toBe("F");
    expect(unknownSymbols).toEqual([]);
    expect(bars.map((b) => b.chords.map((c) => c.symbol))).toEqual([["F6"], ["Gm7", "C7"]]);
    // The flat in the key signature lowers the B; the natural in front of the C changes nothing.
    expect(bars[0]!.melody!.map((n) => n.pitch)).toEqual(["F4", "Bb4", "C5"]);
    expect(bars[1]!.melody!.map((n) => n.pitch)).toEqual(["Bb4"]);
  });
});
