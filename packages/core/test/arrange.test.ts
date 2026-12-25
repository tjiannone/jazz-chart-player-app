import { describe, expect, it } from "vitest";
import { arrange, BASS_STYLES, COMP_STYLES, EXAMPLE_CHARTS, FEELS, parseChartText, parseChord, voiceChord, voicingPitchClasses, BASS_HIGH, BASS_LOW, type DrumEvent, type NoteEvent, chordSlots } from "../src";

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

describe("which chord the piano is playing", () => {
  const { chart } = parseChartText("title: t\nkey: C\ntime: 4/4\n\n| Dm7 | G7 | Cmaj7 | A7 |\n| Dm7 G7 | Em7 A7 | Dm7 G7 | Cmaj7 |\n");
  const slots = chordSlots(chart);
  /** The chord of the chart at a beat. */
  const chordAt = (beat: number) => slots.find((s) => beat >= s.startBeat - 1e-6 && beat < s.startBeat + s.beats - 1e-6)!.symbol;

  it("is said by every chord it strikes: the chord of the moment, or for a push the chord to come", () => {
    let pushes = 0;
    for (const feel of ["swing", "bebop", "hard-bop", "bossa", "even8", "ballad"] as const) {
      for (const harmony of ["standard", "rootless", "rootless-ab", "quartal"] as const) {
        for (const seed of [1, 2, 3]) {
          const piano = arrange(chart, { feel, countInBars: 0, seed, harmony, key: parseKey("C") }).events.filter((e) => e.track === "piano");
          expect(piano.length).toBeGreaterThan(4);
          for (const e of piano) {
            if (e.track !== "piano") continue;
            expect(e.chord, `${feel} ${harmony}`).toBeDefined();
            const now = chordAt(Math.floor(e.time + 1e-6));
            if (e.chord === now) continue;
            // Not the chord sounding: then it is struck off the beat, and plays the chord that begins on the next beat.
            pushes++;
            expect(e.time % 1, `${feel} ${harmony} at ${e.time}`).toBeGreaterThan(0.3);
            expect(e.chord, `${feel} ${harmony} at ${e.time}`).toBe(chordAt((Math.floor(e.time + 1e-6) + 1) % 32));
          }
        }
      }
    }
    expect(pushes).toBeGreaterThan(10);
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

import { DRUM_STYLES, parseKey } from "../src";
describe("quartal comping", () => {
  const { chart } = parseChartText("key: C\n| Dm7 | Dm7 | Ebm7 | Ebm7 |");
  const a = arrange(chart, { feel: "swing", harmony: "quartal", key: parseKey("C"), seed: 5 });
  const piano = a.events.filter((e) => e.track === "piano");
  const left = piano.filter((e) => e.track === "piano" && e.midi[0]! < 48);
  const right = piano.filter((e) => e.track === "piano" && e.midi[0]! >= 48);

  it("plays open fifths with the octave low in the left hand", () => {
    expect(left.length).toBeGreaterThanOrEqual(4);
    for (const e of left) {
      if (e.track !== "piano") continue;
      expect(e.midi.map((m) => m - e.midi[0]!)).toEqual([0, 7, 12]);
      expect(e.velocity).toBeGreaterThan(0.8);
    }
    expect(left[0]!.track === "piano" && left[0]!.midi[0]! % 12).toBe(2); // D
  });

  it("stacks fourths from the chord's mode in the right hand", () => {
    expect(right.length).toBeGreaterThan(6);
    const dDorian = new Set([2, 4, 5, 7, 9, 11, 0]);
    // The first two bars are D minor; a stab on the last off-beat of bar 2 already belongs to the E flat minor that follows.
    for (const e of right.filter((e) => e.time < 7.5)) {
      if (e.track !== "piano") continue;
      expect(e.midi.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < e.midi.length; i++) expect([4, 5, 6, 7]).toContain(e.midi[i]! - e.midi[i - 1]!);
      // Mostly perfect fourths.
      expect(e.midi.slice(1).filter((m, i) => m - e.midi[i]! === 5).length).toBeGreaterThanOrEqual(e.midi.length - 2);
      for (const m of e.midi) expect(dDorian.has(m % 12)).toBe(true);
    }
  });

  it("moves the shape around rather than repeating one voicing", () => {
    const shapes = new Set(right.filter((e) => e.time < 8).map((e) => (e.track === "piano" ? e.midi[0] : 0)));
    expect(shapes.size).toBeGreaterThan(2);
  });
});

describe("drum styles", () => {
  it.each(DRUM_STYLES.map((d) => d.id))("%s", (style) => {
    const a = arrange(blues, { feel: "swing", drums: style });
    const voices = new Set(a.events.filter((e) => e.track === "drums").map((e) => (e.track === "drums" ? e.voice : "")));
    if (style === "off") expect(voices.size).toBe(0);
    if (style === "click") expect([...voices]).toEqual(["stick"]);
    if (style === "hihat") expect([...voices]).toEqual(["hihat"]);
    if (style === "brushes") expect(voices.has("brush")).toBe(true);
    if (style === "auto" || style === "ride") expect(voices.has("ride")).toBe(true);
    if (style === "backbeat") expect(voices.has("snare")).toBe(true);
  });
});

describe("lean comping, for sounds that muddy when stacked", () => {
  const chart = parseChartText("| Fm7 C7#5 | Dbmaj7 C7b9 | F13 | Bb7#11 | Cmaj9 | Gm7b5 C7 | F6 | F |\n").chart;
  const piano = (voicing: "full" | "lean", harmony: "standard" | "quartal" = "standard") =>
    arrange(chart, { feel: "swing", countInBars: 0, seed: 3, voicing, harmony }).events.flatMap((e) => (e.track === "piano" ? [e] : []));

  it("plays three notes a chord, from F3 to D5, on the same rhythm as the full voicing", () => {
    const lean = piano("lean");
    const full = piano("full");
    expect(lean.map((e) => [e.time, e.duration])).toEqual(full.map((e) => [e.time, e.duration]));
    expect(full.some((e) => e.midi.length === 4)).toBe(true);
    for (const e of lean) {
      expect(e.midi).toHaveLength(3);
      expect(Math.min(...e.midi)).toBeGreaterThanOrEqual(53);
      expect(Math.max(...e.midi)).toBeLessThanOrEqual(74);
    }
  });

  it("keeps the notes that say what the chord is: the 3rd, the 7th, and the tension it is named for", () => {
    const pcs = (symbol: string) => voicingPitchClasses(parseChord(symbol)!, 3).slice().sort((a, b) => a - b);
    expect(pcs("Fm7")).toEqual([0, 3, 8]); // Ab, Eb and the fifth, C
    expect(pcs("C7b9")).toEqual([1, 4, 10]); // E, Bb, Db
    expect(pcs("F13")).toEqual([2, 3, 9]); // A, Eb and the 13th, D (not the 9th)
    expect(pcs("C7#5")).toEqual([4, 8, 10]); // E, Bb, G#
    expect(pcs("Cmaj9")).toEqual([2, 4, 11]); // E, B, D
    expect(pcs("F")).toEqual([0, 5, 9]); // a plain triad stays a triad
  });

  it("in quartal comping lifts the left hand out of the growl and thins both hands", () => {
    const lean = piano("lean", "quartal");
    expect(Math.min(...lean.flatMap((e) => e.midi))).toBeGreaterThanOrEqual(44); // Ab2: an octave above the full left hand
    expect(Math.max(...lean.map((e) => e.midi.length))).toBeLessThanOrEqual(3);
    expect(Math.min(...piano("full", "quartal").flatMap((e) => e.midi))).toBeLessThan(44);
  });
});

describe("feels for particular bands", () => {
  // Thirty-two bars, one chord to a bar, so each bar shows a feel's pattern whole.
  const changes = ["Dm7", "G7", "Cmaj7", "A7"];
  const chart = parseChartText(Array.from({ length: 8 }, () => `| ${changes.join(" | ")} |`).join("\n") + "\n").chart;
  const play = (options: Partial<Parameters<typeof arrange>[1]> & { feel: Parameters<typeof arrange>[1]["feel"] }) =>
    arrange(chart, { countInBars: 0, seed: 5, swing: 0.6, ...options }).events;
  function of(events: ReturnType<typeof play>, track: "drums"): DrumEvent[];
  function of(events: ReturnType<typeof play>, track: "bass" | "piano"): NoteEvent[];
  function of(events: ReturnType<typeof play>, track: string): unknown[] {
    return events.filter((e) => e.track === track);
  }
  const inBar = (t: number) => Math.round((t % 4) * 100) / 100;
  const pc = (m: number) => ((m % 12) + 12) % 12;

  it("lists them, each with a description, ahead of the general-purpose ones", () => {
    expect(FEELS.map((f) => f.id)).toEqual(["swing", "bebop", "hard-bop", "charleston", "four", "modal", "two-feel", "ballad", "bossa", "even8"]);
    for (const f of FEELS) expect(f.description.length).toBeGreaterThan(20);
  });

  it("Charleston: beat 1 and the 'and' of 2, every bar, the first held and the second short", () => {
    const piano = of(play({ feel: "charleston" }), "piano");
    expect(piano).toHaveLength(64);
    expect([...new Set(piano.map((e) => inBar(e.time)))]).toEqual([0, 1.6]); // 1.6: the off-beat, swung
    expect(piano.filter((e) => inBar(e.time) === 0).every((e) => e.duration > 1.2)).toBe(true);
    expect(piano.filter((e) => inBar(e.time) !== 0).every((e) => e.duration < 0.5)).toBe(true);
  });

  it("four to the bar: a short chord on every beat, heavier on 2 and 4", () => {
    const piano = of(play({ feel: "four" }), "piano");
    expect(piano).toHaveLength(128);
    expect(piano.every((e) => Number.isInteger(e.time) && e.duration <= 0.5)).toBe(true);
    const mean = (beats: number[]) => {
      const v = piano.filter((e) => beats.includes(e.time % 4)).map((e) => e.velocity);
      return v.reduce((a, b) => a + b, 0) / v.length;
    };
    expect(mean([1, 3]) - mean([0, 2])).toBeGreaterThan(0.08);
  });

  it("bebop: short stabs, mostly off the beat, and a bass drum that drops bombs", () => {
    const events = play({ feel: "bebop" });
    const piano = of(events, "piano");
    expect(piano.every((e) => e.duration <= 0.4)).toBe(true);
    const off = piano.filter((e) => !Number.isInteger(e.time)).length;
    expect(off).toBeGreaterThan(piano.length - off);
    expect(piano.length).toBeLessThan(64); // fewer than two a bar
    const kicks = of(events, "drums").filter((e) => e.voice === "kick");
    const bombs = kicks.filter((e) => e.velocity > 0.5);
    expect(bombs.length).toBeGreaterThan(3);
    expect(bombs.every((e) => !Number.isInteger(e.time))).toBe(true);
    expect(kicks.filter((e) => e.velocity < 0.2).length).toBe(128); // feathered under every beat
  });

  it("hard bop: a figure stated and repeated, hi-hat on 2 and 4, rim click on 4", () => {
    const events = play({ feel: "hard-bop" });
    const piano = of(events, "piano");
    const figure = (bar: number) => piano.filter((e) => Math.floor(e.time / 4) === bar).map((e) => inBar(e.time));
    for (let bar = 0; bar < 32; bar += 2) {
      // The answering bar has the same figure, with at most a push added at its end.
      const [first, second] = [figure(bar), figure(bar + 1)];
      expect(second.filter((p) => p < 3.5), `bars ${bar + 1}-${bar + 2}`).toEqual(first.filter((p) => p < 3.5));
    }
    const drums = of(events, "drums");
    expect(drums.filter((e) => e.voice === "rim").map((e) => e.time % 4)).toEqual(new Array(32).fill(3));
    expect([...new Set(drums.filter((e) => e.voice === "hihat").map((e) => e.time % 4))].sort()).toEqual([1, 3]);
    // Every fourth bar the snare rolls into the next, in triplets.
    expect(drums.filter((e) => e.voice === "snare" && Math.abs((e.time % 1) - 2 / 3) < 0.01 && e.velocity >= 0.5)).toHaveLength(8);
  });

  it("modal: the bass stays on the root and its fifth instead of walking, and the drums roll in triplets", () => {
    const events = play({ feel: "modal" });
    const bass = of(events, "bass");
    const roots = [2, 7, 0, 9];
    for (let bar = 0; bar < 32; bar++) {
      const notes = bass.filter((e) => Math.floor(e.time / 4) === bar);
      const root = roots[bar % 4]!;
      expect(pc(notes[0]!.midi[0]!), `bar ${bar + 1}`).toBe(root);
      expect(notes[0]!.time).toBe(bar * 4);
      // Root, fifth, octave; and on the way to a new root, the note just under it.
      const lead = (roots[(bar + 1) % 4]! + 11) % 12;
      for (const n of notes) expect([root, (root + 7) % 12, lead], `bar ${bar + 1}`).toContain(pc(n.midi[0]!));
    }
    const walking = of(play({ feel: "swing" }), "bass");
    expect(new Set(walking.map((e) => pc(e.midi[0]!))).size).toBeGreaterThan(new Set(bass.map((e) => pc(e.midi[0]!))).size);
    const thirds = of(events, "drums").filter((e) => [1 / 3, 2 / 3].some((f) => Math.abs((e.time % 1) - f) < 0.01));
    expect(thirds.length).toBeGreaterThan(128); // the ride alone plays the last third of every beat
  });

  it("works in three as well", () => {
    const waltz = parseChartText("time: 3/4\n| Dm7 | Dm7 | G7 | Cmaj7 |\n| Dm7 | G7 | Cmaj7 | A7 |\n").chart;
    for (const feel of ["bebop", "hard-bop", "charleston", "four", "modal"] as const) {
      const a = arrange(waltz, { feel, countInBars: 0, seed: 2 });
      for (const track of ["bass", "piano", "drums"] as const) expect(a.events.some((e) => e.track === track), `${feel} ${track}`).toBe(true);
      expect(a.events.every((e) => e.time >= 0 && e.time < a.totalBeats + 1e-6), feel).toBe(true);
      for (const e of a.events) if (e.track === "bass") expect(e.midi[0]!).toBeGreaterThanOrEqual(BASS_LOW), expect(e.midi[0]!).toBeLessThanOrEqual(BASS_HIGH);
    }
  });
});

describe("a style of their own for each player", () => {
  const chart = parseChartText(Array.from({ length: 4 }, () => "| Dm7 | G7 | Cmaj7 | A7 |").join("\n") + "\n").chart;
  const play = (options: Partial<Parameters<typeof arrange>[1]>) => arrange(chart, { feel: "swing", countInBars: 0, seed: 9, swing: 0.62, ...options }).events;
  const track = (events: ReturnType<typeof play>, name: string) => events.filter((e) => e.track === name);
  const rhythm = (events: ReturnType<typeof play>) => track(events, "piano").map((e) => [e.time, "duration" in e ? e.duration : 0]);

  it("offers the choices, each starting with following the feel", () => {
    expect(BASS_STYLES.map((b) => b.id)).toEqual(["auto", "walking", "walking-heavy", "pedal", "half", "root-fifth"]);
    expect(COMP_STYLES.map((c) => c.id)).toEqual(["auto", ...FEELS.map((f) => f.id).sort((a, b) => COMP_STYLES.findIndex((c) => c.id === a) - COMP_STYLES.findIndex((c) => c.id === b))]);
    expect(DRUM_STYLES[0]!.id).toBe("auto");
    for (const id of ["bebop", "hard-bop", "four", "elvin"]) expect(DRUM_STYLES.map((d) => d.id)).toContain(id);
  });

  it("gives one player another feel's part and leaves the other two exactly as they were", () => {
    const swing = play({});
    const modal = play({ feel: "modal" });
    const charleston = play({ feel: "charleston" });

    const pedal = play({ bass: "pedal" });
    expect(track(pedal, "bass")).toEqual(track(modal, "bass"));
    expect(track(pedal, "piano")).toEqual(track(swing, "piano"));
    expect(track(pedal, "drums")).toEqual(track(swing, "drums"));

    const comp = play({ comping: "charleston" });
    expect(rhythm(comp)).toEqual(rhythm(charleston));
    expect(track(comp, "bass")).toEqual(track(swing, "bass"));
    expect(track(comp, "drums")).toEqual(track(swing, "drums"));

    const elvin = play({ drums: "elvin" });
    expect(track(elvin, "drums")).toEqual(track(modal, "drums"));
    expect(track(elvin, "bass")).toEqual(track(swing, "bass"));
    expect(track(elvin, "piano")).toEqual(track(swing, "piano"));
  });

  it("'auto' is the feel's own part, and all three can be set at once", () => {
    expect(play({ bass: "auto", comping: "auto", drums: "auto" })).toEqual(play({}));
    const mixed = play({ feel: "bebop", bass: "pedal", comping: "four", drums: "hard-bop" });
    expect(track(mixed, "bass")).toEqual(track(play({ feel: "modal" }), "bass"));
    expect(rhythm(mixed)).toEqual(rhythm(play({ feel: "four" })));
    expect(track(mixed, "drums")).toEqual(track(play({ feel: "hard-bop" }), "drums"));
  });
});

describe("the drums set up the dominants", () => {
  const C = "key: C\n[A]\n| Dm7 | G7 | Cmaj7 | Cmaj7 | Dm7 | G7 | Cmaj7 | A7 |\n[B]\n| Dm7 | Db7 | Cmaj7 | Am7 | D7 | D7 | Dm7 | G7 |\n";
  const drumsOf = (text: string, options: Partial<Parameters<typeof arrange>[1]> = {}) => {
    const chart = parseChartText(text).chart;
    const a = arrange(chart, { feel: "swing", countInBars: 0, seed: 3, key: chart.key ? parseKey(chart.key) : null, ...options });
    return { all: a.events, drums: a.events.flatMap((e) => (e.track === "drums" ? [e] : [])) };
  };
  /** The strokes the set-ups add: new ones, and ones made louder. */
  const added = (text: string, options: Partial<Parameters<typeof arrange>[1]> = {}) => {
    const before = new Map(drumsOf(text, options).drums.map((e) => [`${e.time.toFixed(4)}|${e.voice}`, e.velocity]));
    return drumsOf(text, { ...options, fills: true }).drums.filter((e) => (before.get(`${e.time.toFixed(4)}|${e.voice}`) ?? -1) < e.velocity);
  };
  // Where a V lands in that tune: bar 3, bar 7 (G7 to C), bar 9 (A7 to Dm, and the B section), bar 11 (Db7 to C, the tritone substitute).
  const arrivals = [8, 24, 32, 40];

  it("only when asked, and without touching the other players", () => {
    expect(drumsOf(C).drums).toEqual(drumsOf(C, { fills: false }).drums);
    const off = drumsOf(C).all.filter((e) => e.track !== "drums");
    const on = drumsOf(C, { fills: true }).all.filter((e) => e.track !== "drums");
    expect(on).toEqual(off);
    expect(added(C).length).toBeGreaterThan(6);
  });

  it("leans into the end of each chord acting as a V, and lands with the resolution", () => {
    const extra = added(C);
    for (const e of extra) {
      // Everything added is in the bar before a resolution, or on the beat it lands on.
      const near = arrivals.find((r) => e.time > r - 4 - 1e-6 && e.time <= r + 1e-6);
      expect(near, `${e.voice} at beat ${e.time}`).toBeDefined();
    }
    // D7 held for two bars and then turned minor, and G7 going back up to Dm7: neither resolves, neither is set up.
    expect(extra.some((e) => e.time > 48 && e.time < 64)).toBe(false);
    // The cadence onto the tonic (bar 3) and the one into the B section (bar 9) are the ones the form turns
    // on: nearly every chorus they get a fill on the snare, played out, and the bass drum with the ride where they land.
    let filled = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const strokes = added(C, { seed });
      for (const r of [8, 32]) {
        const lead = strokes.filter((e) => e.time >= r - 2 && e.time < r && e.voice === "snare");
        const lands = strokes.some((e) => e.time === r && e.voice === "ride") && strokes.some((e) => e.time === r && e.voice === "kick" && e.velocity >= 0.8);
        expect(lead.length > 0).toBe(lands);
        if (!lands) continue;
        filled++;
        expect(lead.length).toBeGreaterThanOrEqual(2);
        expect(Math.max(...lead.map((e) => e.velocity))).toBeGreaterThanOrEqual(0.8);
      }
    }
    expect(filled).toBeGreaterThanOrEqual(32); // of 40
  });

  it("does nothing where no chord resolves as a dominant", () => {
    expect(added("key: C\n| Cmaj7 | Am7 | Dm7 | Em7 | Fmaj7 | Em7 | Dm7 | Cmaj7 |\n")).toEqual([]);
    // The IV7 of a blues falling back to I is colour, not a dominant at work.
    expect(added("key: F\n| Bb7 | Bb7 | F7 | F7 |\n").filter((e) => e.time > 4 && e.time <= 8)).toEqual([]);
  });

  it("marks the turn back to the top of the form", () => {
    // C7 at the end of the form goes to the F it began on. (A drummer lets one go by now and then: most choruses, not all.)
    let marked = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const extra = added("key: F\n| Fmaj7 | Dm7 | Gm7 | C7 |\n", { seed });
      const lands = extra.some((e) => e.time === 0 && e.voice === "kick");
      const leads = extra.some((e) => e.voice === "snare" && e.time >= 14 && e.time < 16);
      expect(lands).toBe(leads);
      if (lands) marked++;
    }
    expect(marked).toBeGreaterThanOrEqual(8);
    expect(marked).toBeLessThanOrEqual(12);
  });

  it("keeps to the kit the pattern is played on: no toms, no crash", () => {
    const allowed = new Set(["ride", "hihat", "kick", "snare", "rim", "brush", "stick"]);
    for (const feel of FEELS.map((f) => f.id)) {
      for (const seed of [1, 2, 3]) expect(drumsOf(C, { feel, seed, fills: true }).drums.every((e) => allowed.has(e.voice)), feel).toBe(true);
    }
  });

  it("speaks each pattern's own language, and leaves a click a click", () => {
    const voices = (drums: string) => new Set(added(C, { drums: drums as never }).map((e) => e.voice));
    const times = (drums: string) => added(C, { drums: drums as never }).map((e) => Math.round((e.time % 1) * 100) / 100);
    expect(voices("ride").has("snare")).toBe(true);
    expect(times("elvin").some((f) => f === 0.33 || f === 0.67)).toBe(true); // triplets
    expect(times("backbeat").some((f) => f === 0.25 || f === 0.75)).toBe(true); // sixteenths
    expect([...voices("brushes")].every((v) => v === "brush" || v === "kick")).toBe(true);
    for (const plain of ["click", "hihat", "off"]) expect(added(C, { drums: plain as never })).toEqual([]);
  });

  it("works in three, and never plays outside the form", () => {
    const waltz = "time: 3/4\nkey: F\n| Gm7 | C7 | Fmaj7 | Fmaj7 | Gm7 | C7 | Fmaj7 | D7 |\n";
    for (const feel of FEELS.map((f) => f.id)) {
      const { drums } = drumsOf(waltz, { feel, fills: true });
      expect(drums.every((e) => e.time >= 0 && e.time < 24), feel).toBe(true);
      // No stroke doubled: one voice, one time, once.
      expect(new Set(drums.map((e) => `${e.time.toFixed(4)}|${e.voice}`)).size, feel).toBe(drums.length);
    }
  });
});
