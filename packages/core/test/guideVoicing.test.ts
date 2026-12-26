import { describe, expect, it } from "vitest";
import {
  arrange, chordSlots, EXAMPLE_CHARTS, fullVoicings, GUIDE_ZONE, guidePlacements, guideVoicings, HARMONY_MODES, isNoChord,
  parseChartText, parseChord, parseKey, voicingRecipe, type GuideVoicing,
} from "../src";

const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const spell = (v: number[]) => v.map((n) => NAMES[n % 12]! + (Math.floor(n / 12) - 1)).join(" ");
const chords = (list: string) => list.split(" ").map((s) => parseChord(s)!);
const MODES: GuideVoicing[] = ["shell", "shell-ext", "rootless"];
const C = parseKey("C");
const Cm = parseKey("Cm");

describe("what each guide-tone mode plays", () => {
  const recipe = (symbol: string, mode: GuideVoicing, key = C) => voicingRecipe(parseChord(symbol)!, mode, key);

  it("shell: the 3rd and the 7th, nothing else", () => {
    const guide = (symbol: string) => recipe(symbol, "shell");
    expect(guide("Dm7")).toEqual({ guide: [3, 10], colours: [[]] });
    expect(guide("G7").guide).toEqual([4, 10]);
    expect(guide("Cmaj7").guide).toEqual([4, 11]);
    expect(guide("G13b9")).toEqual({ guide: [4, 10], colours: [[]] }); // whatever the symbol piles on
    expect(guide("Bm7b5")).toEqual({ guide: [3, 10], colours: [[]] });
    // Chords without a 7th: the 6th stands in for it, and a suspended 4th for the 3rd.
    expect(guide("C6").guide).toEqual([4, 9]);
    expect(guide("Bdim7").guide).toEqual([3, 9]);
    expect(guide("G7sus4").guide).toEqual([5, 10]);
    // A plain triad has only its 3rd and 5th to offer.
    expect(guide("C").guide).toEqual([4, 7]);
  });

  it("shell + extensions: adds what the symbol names, or one extension that fits", () => {
    expect(recipe("G7b9", "shell-ext").colours).toEqual([[1]]);
    expect(recipe("G13", "shell-ext").colours).toEqual([[9]]); // the 13th, not the 9th it implies
    expect(recipe("G7#5", "shell-ext").colours).toEqual([[8]]);
    expect(recipe("G13b9", "shell-ext").colours).toEqual([[1, 9]]);
    // An altered dominant names three: a 9th is paired with the b13.
    expect(recipe("G7alt", "shell-ext").colours).toEqual([[1, 8], [3, 8]]);
    // Half-diminished: its flattened fifth, inside the chord.
    expect(recipe("Bm7b5", "shell-ext")).toEqual({ guide: [3, 10], inner: 6, colours: [[]] });
    // Nothing named: either of the two extensions that suit the chord best, to be chosen by the voice leading.
    expect(recipe("Dm7", "shell-ext").colours).toEqual([[2], [5]]); // 9 or 11
    expect(recipe("G7", "shell-ext").colours).toEqual([[2], [9]]); // 9 or 13
    expect(recipe("Cmaj7", "shell-ext").colours).toEqual([[2], [9]]);
  });

  it("rootless: 3rd, 7th and the extensions that fit, in four voices", () => {
    expect(recipe("Dm7", "rootless")).toEqual({ guide: [3, 10], inner: undefined, colours: [[2, 5]] }); // 9 and 11
    expect(recipe("G7", "rootless").colours).toEqual([[2, 9]]); // 9 and 13
    expect(recipe("Cmaj7", "rootless").colours).toEqual([[2, 9]]);
    expect(recipe("G13", "rootless").colours).toEqual([[9, 2]]);
    expect(recipe("G7b9", "rootless").colours).toEqual([[1, 8]]);
    // In C major, Em7 is the iii chord: its 9th (F#) is not in the key, and F would clash.
    expect(recipe("Em7", "rootless").colours).toEqual([[5]]);
    expect(recipe("Dm7b5", "rootless", Cm)).toEqual({ guide: [3, 10], inner: 6, colours: [[5]] });
    // A triad with no root and no fifth would be one note: it is filled out as a 6/9 chord.
    expect(recipe("C", "rootless")).toEqual({ guide: [4, 9], inner: undefined, colours: [[2]] });
  });

  it("a plain dominant on its way to a minor chord takes b9 and b13, not 9 and 13", () => {
    const degrees = (list: string, at: number, mode: GuideVoicing, key = C) => {
      const run = chords(list);
      return guideVoicings(run, mode, key)[at]!.map((n) => (((n - run[at]!.root) % 12) + 12) % 12).sort((a, b) => a - b);
    };
    // I VI7 ii V in C: A7 leads to D minor, G7 to C major.
    expect(degrees("Cmaj7 A7 Dm7 G7", 1, "rootless")).toEqual([1, 4, 8, 10]);
    expect(degrees("Cmaj7 A7 Dm7 G7", 3, "rootless")).toEqual([2, 4, 9, 10]);
    expect(degrees("Dm7b5 G7 Cm6", 1, "rootless", Cm)).toEqual([1, 4, 8, 10]);
    expect([[1, 4, 10], [4, 8, 10]]).toContainEqual(degrees("Dm7b5 G7 Cm6", 1, "shell-ext", Cm));
    // A symbol that names its own tensions is left alone.
    expect(degrees("Dm7b5 G13 Cm6", 1, "rootless", Cm)).toEqual([2, 4, 9, 10]);
  });

  it("rootless never plays the root or the perfect fifth of a seventh chord", () => {
    const symbols = "Cmaj7 C6 C69 Cmaj9 Cmaj7#11 Cm7 Cm9 Cm11 Cm6 CmMaj7 C7 C9 C13 C7b9 C7#9 C7#11 C7b13 C13b9 C7sus4 C9sus4 Dbmaj7 F#m7 Bb7 Ab13 E7#9";
    for (const key of [C, Cm, parseKey("F"), parseKey("Gm")]) {
      for (const chord of chords(symbols)) {
        for (const placed of guidePlacements([chord], "rootless", key)) {
          const degrees = placed.notes.map((n) => (((n - chord.root) % 12) + 12) % 12);
          expect(degrees, chord.symbol).not.toContain(0);
          expect(degrees, chord.symbol).not.toContain(7);
          expect(placed.notes.length, chord.symbol).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});

describe("voice leading", () => {
  it("leads a ii-V-I by the book: each 7th falls a step to the next 3rd, each 3rd is held as the next 7th", () => {
    const play = (mode: GuideVoicing) => guideVoicings(chords("Dm7 G7 Cmaj7"), mode, C).map(spell);
    expect(play("shell")).toEqual(["F3 C4", "F3 B3", "E3 B3"]);
    expect(play("shell-ext")).toEqual(["F3 C4 E4", "F3 B3 E4", "E3 B3 D4"]); // 9, then the same note as 13, then 9
    expect(play("rootless")).toEqual(["F3 C4 E4 G4", "F3 B3 E4 A4", "E3 B3 D4 A4"]);
  });

  it("does the same in minor, with the b5 inside the half-diminished and the b9 inside the dominant", () => {
    const play = (mode: GuideVoicing) => guideVoicings(chords("Dm7b5 G7b9 Cm6"), mode, Cm).map(spell);
    expect(play("shell-ext")).toEqual(["F3 Ab3 C4", "F3 Ab3 B3", "Eb3 A3 D4"]);
    expect(play("rootless")).toEqual(["F3 Ab3 C4 G4", "F3 Ab3 B3 Eb4", "Eb3 A3 D4 F4"]);
  });

  it("leads the last chord of the chorus back into the first", () => {
    for (const mode of MODES) {
      const v = guidePlacements(chords("Cmaj7 A7 Dm7 G7"), mode, C);
      const last = v[v.length - 1]!;
      expect(Math.abs(last.guide[0] - v[0]!.guide[0])).toBeLessThanOrEqual(2);
      expect(Math.abs(last.guide[1] - v[0]!.guide[1])).toBeLessThanOrEqual(2);
    }
  });

  // Every chart the app ships with, a ii-V-I through all twelve keys, and a minor tune full of alterations.
  const around = ["C", "Bb", "Ab", "Gb", "E", "D", "Db", "B", "A", "G", "F", "Eb"];
  const two = ["D", "C", "Bb", "Ab", "F#", "E", "Eb", "C#", "B", "A", "G", "F"];
  const five = ["G", "F", "Eb", "Db", "B", "A", "Ab", "F#", "E", "D", "C", "Bb"];
  const tunes: { name: string; key: ReturnType<typeof parseKey>; chords: ReturnType<typeof chords> }[] = [
    ...EXAMPLE_CHARTS.map((ex) => {
      const { chart } = parseChartText(ex.text);
      const symbols = chordSlots(chart).map((s) => s.symbol).filter((s) => !isNoChord(s));
      const run = symbols.filter((s, i) => i === 0 || s !== symbols[i - 1]);
      return { name: chart.title ?? "example", key: chart.key ? parseKey(chart.key) : null, chords: run.map((s) => parseChord(s)!) };
    }),
    { name: "ii-V-I in twelve keys", key: C, chords: chords(around.map((k, i) => `${two[i]}m7 ${five[i]}7 ${k}maj7`).join(" ")) },
    { name: "minor, altered", key: Cm, chords: chords("Cm6 Dm7b5 G7alt Cm7 Gm7b5 C7b9 Fm7 Bb13 Ebmaj7 Abmaj7#11 Dm7b5 G7#5") },
  ];

  it.each(MODES)("%s: the guide tones move by step, and never jump more than a tritone", (mode) => {
    for (const tune of tunes) {
      const v = guidePlacements(tune.chords, mode, tune.key);
      let steps = 0;
      let moves = 0;
      v.forEach((from, i) => {
        const to = v[(i + 1) % v.length]!;
        for (const k of [0, 1] as const) {
          const d = Math.abs(from.guide[k] - to.guide[k]);
          expect(d, `${tune.name}: ${from.notes} to ${to.notes}`).toBeLessThanOrEqual(6);
          moves++;
          if (d <= 2) steps++;
        }
        // In place: the lower guide tone inside its zone, nothing above the ceiling, no two notes a semitone apart.
        expect(from.guide[0]).toBeGreaterThanOrEqual(GUIDE_ZONE.low);
        expect(from.guide[0]).toBeLessThanOrEqual(GUIDE_ZONE.high);
        expect(Math.max(...from.notes)).toBeLessThanOrEqual(GUIDE_ZONE.top);
        from.notes.forEach((n, j) => j > 0 && expect(n - from.notes[j - 1]!, `${tune.name}: ${from.notes}`).toBeGreaterThan(1));
      });
      expect(steps / moves, tune.name).toBeGreaterThanOrEqual(0.8);
    }
  });

  it("standard voicings are led the same way", () => {
    expect(fullVoicings(chords("Dm7 G7 Cmaj7")).map(spell)).toEqual(["F3 C4 A4", "F3 D4 B4", "G3 E4 B4"]);
    for (const tune of tunes) {
      const v = fullVoicings(tune.chords);
      v.forEach((from, i) => {
        const to = v[(i + 1) % v.length]!;
        if (from.length !== to.length) return;
        from.forEach((n, k) => expect(Math.abs(n - to[k]!), `${tune.name}: ${from} to ${to}`).toBeLessThanOrEqual(5));
      });
    }
  });
});

describe("the piano styles in an arrangement", () => {
  const blues = parseChartText(EXAMPLE_CHARTS[0]!.text).chart;
  const piano = (harmony: (typeof HARMONY_MODES)[number]["id"]) =>
    arrange(blues, { feel: "swing", countInBars: 0, seed: 2, harmony, key: parseKey("F") }).events.flatMap((e) => (e.track === "piano" ? [e] : []));

  it("offers six", () => {
    expect(HARMONY_MODES.map((m) => m.id)).toEqual(["standard", "quartal", "shell", "shell-ext", "rootless", "rootless-ab"]);
  });

  it("comps the same rhythm in every guide-tone style, with two, three and four notes", () => {
    const standard = piano("standard");
    for (const [mode, size] of [["shell", 2], ["shell-ext", 3], ["rootless", 4]] as const) {
      const events = piano(mode);
      expect(events.map((e) => [e.time, e.duration])).toEqual(standard.map((e) => [e.time, e.duration]));
      for (const e of events) expect(e.midi, mode).toHaveLength(size);
    }
  });

  it("plays a chord the same way each time it is hit, until the chord changes", () => {
    const events = piano("rootless");
    const byBar = new Map<number, Set<string>>();
    for (const e of events) {
      const bar = Math.floor(e.time / 4);
      if (!byBar.has(bar)) byBar.set(bar, new Set());
      byBar.get(bar)!.add(e.midi.join(","));
    }
    // Bars 2 and 3 of the blues are one chord each (apart from a push into the next bar).
    expect(byBar.get(2)!.size).toBeLessThanOrEqual(2);
  });
});
