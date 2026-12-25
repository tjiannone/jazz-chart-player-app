import { describe, expect, it } from "vitest";
import { arrange, chordLanes, ImprovRun, keyLanes, keyPentatonic, noteGuide, parseChartText, parseChord, parseKey, pentatonicLanes, thenAgain, type GuideLevel, type LaneTone } from "../src";

const LETTERS = "CDEFGAB";
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
/** A lane's note by name, as it would be written: its letter, and the flat or sharp it is played with. */
const named = (lane: LaneTone) => {
  const place = 30 + lane.step;
  const bend = lane.midi - (12 * (Math.floor(place / 7) + 1) + NATURAL[place % 7]!);
  return LETTERS[place % 7]! + (bend > 0 ? "#".repeat(bend) : "b".repeat(-bend));
};
/** The lanes from middle C to the C above over a chord in a key, at a level. */
const lanes = (symbol: string, key: string, level: GuideLevel, low = -2, high = 5) => {
  const chord = parseChord(symbol)!;
  const k = parseKey(key);
  return chordLanes(chord, noteGuide(chord, level, undefined, k), k, low, high);
};
const lit = (list: LaneTone[]) => list.filter((l) => l.lit).map((l) => `${named(l)}=${l.degree}`).join(" ");

describe("what the lines and spaces of the staff play over a chord", () => {
  it("is the chord's own note of each letter, not always the key signature's", () => {
    // In F the B line is B flat. Over Gm7 that is the chord's 3rd; over G7 the line plays B natural.
    const minor = lanes("Gm7", "F", "chord-tones").find((l) => l.step === 4)!;
    expect([named(minor), minor.degree, minor.sign]).toEqual(["Bb", "b3", null]);
    const dominant = lanes("G7", "F", "chord-tones").find((l) => l.step === 4)!;
    expect([named(dominant), dominant.degree, dominant.sign]).toEqual(["B", "3", "natural"]);
    expect(dominant.midi).toBe(71);
  });

  it("lights the chord tones, the extensions that fit, or the whole scale", () => {
    expect(lit(lanes("G7", "F", "chord-tones"))).toBe("D=5 F=b7 G=R B=3");
    expect(lit(lanes("G7", "F", "extensions"))).toBe("D=5 E=13 F=b7 G=R A=9 B=3");
    expect(lit(lanes("G7", "F", "scale"))).toBe("C=11 D=5 E=13 F=b7 G=R A=9 B=3 C=11");
    // Every note: every lane is lit, and plays what the scale has for it.
    expect(lanes("G7", "F", "chromatic").every((l) => l.lit)).toBe(true);
  });

  it("spells a chord as it is written, a letter to a note", () => {
    // The 3rd of C#7 is E sharp, on the E line; its 13th is A sharp.
    expect(lit(lanes("C#7", "F#m", "extensions"))).toBe("C#=R D#=9 E#=3 G#=5 A#=13 B=b7 C#=R");
    expect(lanes("C#7", "F#m", "chord-tones").find((l) => l.step === 0)!.midi).toBe(65);
    // A half-diminished chord's flattened fifth is on the fifth's own letter.
    expect(lit(lanes("Dm7b5", "Cm", "chord-tones"))).toBe("C=b7 D=R F=b3 Ab=b5 C=b7");
    // A flat chord a long way from the key: C flat for its 7th, played as a B.
    const db7 = lanes("Db7", "C", "chord-tones");
    expect(lit(db7)).toBe("Cb=b7 Db=R F=3 Ab=5 Cb=b7");
    expect(db7[0]!.midi).toBe(59);
  });

  it("gives the signs a lane needs against the key signature", () => {
    const signs = (symbol: string, key: string) => lanes(symbol, key, "scale").filter((l) => l.sign).map((l) => `${named(l)}:${l.sign}`).join(" ");
    expect(signs("Fmaj7", "F")).toBe("");
    expect(signs("G7", "F")).toBe("B:natural");
    expect(signs("Bb7", "F")).toBe("Eb:flat Ab:flat");
    expect(signs("C#7", "F#m")).toBe("D#:sharp E#:sharp A#:sharp");
  });

  it("where a scale has no note for a letter, plays the key's and leaves the lane dark", () => {
    // The altered scale on G has no C: the C lanes play C, outside the scale.
    const alt = lanes("G7alt", "C", "scale");
    expect(alt.filter((l) => !l.lit).map((l) => named(l))).toEqual(["C", "C"]);
    expect(alt[0]!.role).toBe("outside");
    expect(lit(alt)).toBe("Db=#11 Eb=b13 F=b7 G=R Ab=b9 B=3");
  });

  it("names each lane's note as it is written", () => {
    expect(lanes("C#7", "F#m", "chord-tones").map((l) => l.name)).toEqual(["C#4", "D#4", "E#4", "F#4", "G#4", "A#4", "B4", "C#5"]);
    expect(lanes("Db7", "C", "chord-tones")[0]!.name).toBe("Cb4");
    for (const lane of lanes("G7alt", "C", "scale", -4, 12)) expect(lane.name.replace(/\d$/, "")).toBe(named(lane));
  });

  it("with no chord, plays the notes of the key, none of them lit", () => {
    const plain = keyLanes(parseKey("Eb"), -2, 5);
    expect(plain.map((l) => l.name)).toEqual(["C4", "D4", "Eb4", "F4", "G4", "Ab4", "Bb4", "C5"]);
    expect(plain.map((l) => l.midi)).toEqual([60, 62, 63, 65, 67, 68, 70, 72]);
    expect(plain.some((l) => l.lit || l.sign)).toBe(false);
  });

  it("is the same in every octave, a lane to each line and space", () => {
    const wide = lanes("G7", "F", "chord-tones", -4, 12);
    expect(wide).toHaveLength(17);
    wide.forEach((lane, i) => expect(lane.step).toBe(-4 + i));
    for (const lane of wide) {
      const up = wide.find((l) => l.step === lane.step + 7);
      if (up) expect([up.midi - lane.midi, up.degree, up.lit]).toEqual([12, lane.degree, lane.lit]);
    }
  });
});

describe("improvising on the key's pentatonic scale", () => {
  const names = (pcs: number[]) => pcs.map((pc) => ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"][pc]).join(" ");

  it("is five notes of the key: the major pentatonic, or in a minor key the minor one", () => {
    expect(names(keyPentatonic(parseKey("F")!))).toBe("F G A C D");
    expect(names(keyPentatonic(parseKey("Bb")!))).toBe("Bb C D F G");
    // A minor: A C D E G, the same five as C major's.
    expect(names(keyPentatonic(parseKey("Am")!))).toBe("C D E G A");
    expect(names(keyPentatonic(parseKey("Cm")!))).toBe("Eb F G Bb C");
  });

  it("lights the same lanes through every chord, each note said as what it is against the chord of the moment", () => {
    const key = parseKey("F")!;
    const over = (symbol: string) => {
      const chord = parseChord(symbol)!;
      return pentatonicLanes(key, noteGuide(chord, "chromatic", undefined, key), -2, 5);
    };
    const f = over("Fmaj7");
    const c = over("C7");
    expect(lit(f)).toBe("C=5 D=13 F=R G=9 A=3 C=5");
    expect(lit(c)).toBe("C=R D=9 F=11 G=5 A=13 C=R");
    expect(f.map((l) => [l.step, l.midi, l.lit])).toEqual(c.map((l) => [l.step, l.midi, l.lit]));
    // The lanes that are not lit are the key's other two notes: its 4th and 7th.
    expect(f.filter((l) => !l.lit).map((l) => l.name)).toEqual(["E4", "Bb4"]);
    // What a note is changes with the chord: F is the root of one, and the 11th of the other, to be passed through.
    expect([f.find((l) => l.step === 1)!.role, c.find((l) => l.step === 1)!.role]).toEqual(["root", "avoid"]);
  });

  it("with no chord, still lights the five", () => {
    const plain = pentatonicLanes(parseKey("Eb")!, null, -2, 5);
    expect(plain.filter((l) => l.lit).map((l) => l.name)).toEqual(["C4", "Eb4", "F4", "G4", "Bb4", "C5"]);
    expect(plain.every((l) => l.sign === null && l.degree === "")).toBe(true);
  });

  it("gives the signs against the key signature on the staff, where the key was not written", () => {
    // A tune taken to be in Bb, on a staff with no key signature: the B and E lanes are flats, and say so.
    const lanes = pentatonicLanes(parseKey("Bb")!, null, -2, 5, null);
    expect(lanes.filter((l) => l.sign).map((l) => `${l.name}:${l.sign}`)).toEqual(["Eb4:flat", "Bb4:flat"]);
    expect(pentatonicLanes(parseKey("Bb")!, null, -2, 5).some((l) => l.sign)).toBe(false);
  });
});

describe("grading a chorus of improvising", () => {
  const tone = (role: LaneTone["role"], lit: boolean) => ({ role, lit });

  it("counts the touches in lit lanes, which are the notes played, and what each was against its chord", () => {
    const run = new ImprovRun(4);
    for (const t of [tone("root", true), tone("chord", true), tone("chord", true), tone("tension", false), tone("chord", true), tone("outside", false)]) run.play(t);
    const r = run.result();
    expect([r.notes, r.inside]).toEqual([6, 4]);
    expect(r.accuracy).toBeCloseTo(4 / 6);
    // A touch in a lane that is not lit plays nothing: it is no note of any kind.
    expect(r.byRole).toEqual({ root: 1, chord: 3, tension: 0, scale: 0, avoid: 0, outside: 0 });
    expect(r.longest).toBe(3);
    expect(r.rank).toBe("C");
  });

  it("scores a note more the longer the run of lit ones it is part of, and nothing out of a lane", () => {
    const run = new ImprovRun(4);
    expect(run.play(tone("chord", true))).toEqual({ inside: true, points: 102 });
    expect(run.play(tone("chord", true)).points).toBe(104);
    expect(run.play(tone("avoid", false))).toEqual({ inside: false, points: 0 });
    // The run starts again.
    expect(run.play(tone("root", true)).points).toBe(102);
    expect(run.score).toBe(308);
  });

  it("ranks by the share in the lanes, once there is a note for every bar", () => {
    const rank = (inside: number, outside: number, bars = 8) => {
      const run = new ImprovRun(bars);
      for (let i = 0; i < inside; i++) run.play(tone("chord", true));
      for (let i = 0; i < outside; i++) run.play(tone("outside", false));
      return run.result().rank;
    };
    expect(rank(20, 0)).toBe("S");
    expect(rank(18, 2)).toBe("A");
    expect(rank(16, 4)).toBe("B");
    expect(rank(13, 7)).toBe("C");
    expect(rank(8, 12)).toBe("D");
    // Seven notes over eight bars is too few to say (touches that played nothing are not notes); nothing at all has no accuracy either.
    expect(rank(7, 0)).toBeNull();
    expect(rank(7, 3)).toBeNull();
    expect(new ImprovRun(8).result()).toMatchObject({ notes: 0, accuracy: null, rank: null, enough: 8 });
    expect(new ImprovRun(2).result().enough).toBe(4);
  });
});

describe("a tune played twice, the second time to be improvised over", () => {
  const TUNE = "title: t\nkey: F\ntime: 4/4\npickup: 1\n\n| C7 |\nm| C4 |\n| F6 | Gm7 C7 | F6 | C7 |\nm| F4 A4 C5 Bb4 | A4:2 G4:2 | F4:4 | r:4 |\n";
  const { chart } = parseChartText(TUNE);
  const key = parseKey("F");
  const first = arrange(chart, { feel: "swing", countInBars: 1, seed: 1, key });
  const again = arrange(chart, { feel: "swing", countInBars: 0, seed: 2, key });
  const both = thenAgain(first, again);

  it("is as long as two choruses less the pickup, which is played once", () => {
    expect(first.pickupBeats).toBe(1);
    expect(first.totalBeats).toBe(17);
    expect(both.totalBeats).toBe(33);
    expect(both.countInBeats).toBe(first.countInBeats);
  });

  it("has the band's second chorus after the first, and the melody only the first time", () => {
    const melody = both.events.filter((e) => e.track === "melody");
    expect(melody).toHaveLength(first.events.filter((e) => e.track === "melody").length);
    expect(Math.max(...melody.map((e) => e.time))).toBeLessThan(17);
    for (const track of ["bass", "piano", "drums"] as const) {
      const late = both.events.filter((e) => e.track === track && e.time >= 17 - 1e-6);
      const form = again.events.filter((e) => e.track === track && e.time >= 1 - 1e-6);
      expect(late.map((e) => e.time), track).toEqual(form.map((e) => e.time + 16));
    }
    expect(both.events.map((e) => e.time)).toEqual([...both.events.map((e) => e.time)].sort((a, b) => a - b));
  });

  it("numbers the bars of the second chorus as they were the first time", () => {
    expect(both.timing.map((b) => [b.startBeat, b.number])).toEqual([[0, 0], [1, 1], [5, 2], [9, 3], [13, 4], [17, 1], [21, 2], [25, 3], [29, 4]]);
  });
});
