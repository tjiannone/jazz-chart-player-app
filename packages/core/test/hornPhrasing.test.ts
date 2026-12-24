import { describe, expect, it } from "vitest";
import { hornLayBack, hornPhrasing, type LineNote } from "../src";

/** A line from "midi:beats" words, laid end to end from `start`; "r:beats" is a rest. Swing puts the off-beat at .67. */
const line = (words: string, start = 0, swing = 0.67): LineNote[] => {
  const out: LineNote[] = [];
  let at = start;
  const swung = (t: number) => {
    const beat = Math.floor(t + 1e-6);
    const frac = t - beat;
    return Math.abs(frac - 0.5) < 1e-6 ? beat + swing : t;
  };
  for (const w of words.trim().split(/\s+/)) {
    const [what, len] = w.split(":");
    const beats = Number(len);
    if (what !== "r") out.push({ time: swung(at), duration: swung(at + beats) - swung(at), midi: Number(what) });
    at += beats;
  }
  return out;
};
const play = (words: string, tempo = 180) => hornPhrasing(line(words), { tempo });
/** "T" tongued, "s" slurred, per note. */
const tongue = (words: string, tempo = 180) => play(words, tempo).map((n) => (n.tongued ? "T" : "s")).join("");

describe("how a horn plays a line", () => {
  it("tongues the off-beats of a run of eighths and slurs into the beats", () => {
    // Up a scale in eighth notes from the beat: on, off, on, off...
    expect(tongue("60:.5 62:.5 64:.5 65:.5 67:.5 69:.5 71:.5 72:.5")).toBe("TTsTsTsT");
  });

  it("must tongue a repeated note, a wide leap, and the note after a held one", () => {
    expect(tongue("60:.5 62:.5 62:.5 64:.5")[2]).toBe("T");
    expect(tongue("60:.5 62:.5 74:.5 72:.5")[2]).toBe("T");
    expect(tongue("60:2 62:.5 64:.5")[1]).toBe("T");
  });

  it("takes a triplet under one slur", () => {
    const third = 1 / 3;
    const notes = [0, 1, 2].map((k) => ({ time: 1 + k * third, duration: third, midi: 67 - k })).concat([{ time: 2, duration: 1, midi: 62 }]);
    const played = hornPhrasing([{ time: 0, duration: 1, midi: 65 }, ...notes], { tempo: 160 });
    expect(played.slice(2, 4).map((n) => n.tongued)).toEqual([false, false]);
  });

  it("starts each phrase afresh after a breath", () => {
    const played = play("60:.5 62:.5 64:1 r:1 67:.5 65:.5 64:1");
    expect(played[3]!.tongued).toBe(true);
    expect(played[2]!.restAfter).toBeCloseTo(1);
    expect(played[2]!.slurNext).toBe(false);
    expect(played[played.length - 1]!.restAfter).toBe(Infinity);
  });

  it("holds a note right into the one slurred from it, and lifts before one that is tongued", () => {
    const notes = line("60:.5 62:.5 64:.5 65:.5 67:1");
    const played = hornPhrasing(notes, { tempo: 180 });
    played.forEach((n, i) => {
      const next = played[i + 1];
      if (!next) return;
      expect(n.slurNext).toBe(!next.tongued);
      const span = notes[i + 1]!.time - notes[i]!.time;
      if (n.slurNext) expect(n.beats).toBeCloseTo(span);
      else expect(n.beats).toBeLessThan(span);
      expect(n.beats).toBeGreaterThan(span * 0.4);
    });
  });

  it("leans on the top of a line and ghosts the bottom of a turn", () => {
    // Down to a low note and straight back up, then over the top.
    const played = play("67:.5 65:.5 60:.5 64:.5 67:.5 72:.5 71:.5 69:.5");
    const low = played[2]!;
    const top = played[5]!;
    expect(low.ghost).toBe(true);
    expect(low.tongued).toBe(false);
    expect(top.accent).toBe(true);
    expect(top.level).toBeGreaterThan(played[4]!.level);
    expect(top.level).toBeGreaterThan(low.level + 0.3);
    // Never two ghosts together, never the first or last note of a phrase.
    const any = play("60:.5 59:.5 60:.5 59:.5 60:.5 59:.5 60:.5 59:.5 60:.5 62:1");
    any.forEach((n, i) => {
      if (n.ghost) expect(any[i - 1]?.ghost ?? false).toBe(false);
    });
    expect(any[0]!.ghost).toBe(false);
    expect(any[any.length - 1]!.ghost).toBe(false);
  });

  it("clips and accents a phrase that ends short; lets a long last note ring and sink", () => {
    const bop = play("60:.5 62:.5 64:.5 67:.5 r:2");
    const last = bop[bop.length - 1]!;
    expect(last.accent).toBe(true);
    expect(last.beats).toBeLessThan(0.33 * 0.7);
    expect(last.sag).toBe(0);
    const held = play("60:.5 62:.5 64:3 r:2", 120);
    const long = held[held.length - 1]!;
    expect(long.beats).toBeCloseTo(3);
    expect(long.sag).toBeGreaterThan(10);
  });

  it("bends up into the notes that are leaned on, hardly at all into the rest, never into a slur", () => {
    const played = play("60:.5 62:.5 64:.5 65:.5 67:2");
    expect(played[0]!.scoop).toBeGreaterThan(35); // the first note of the phrase
    expect(played[1]!.scoop).toBeLessThan(22); // a passing off-beat
    expect(played[2]!.scoop).toBe(0); // slurred
    for (const n of played) {
      expect(n.scoopTime).toBeLessThan(0.09);
      expect(Math.abs(n.drift)).toBeLessThanOrEqual(3.5);
      expect(n.level).toBeGreaterThanOrEqual(0.25);
      expect(n.level).toBeLessThanOrEqual(1);
    }
  });

  it("tongues less at speed", () => {
    const words = "60:.5 62:.5 64:.5 65:.5 67:.5 69:.5 71:.5 72:.5 74:.5 72:.5 71:.5 69:.5 67:.5 65:.5 64:.5 62:.5";
    const count = (tempo: number) => play(words, tempo).filter((n) => n.tongued).length;
    expect(count(280)).toBeLessThan(count(160));
    expect(hornLayBack(280)).toBeLessThan(hornLayBack(120));
    expect(hornLayBack(60)).toBeLessThanOrEqual(0.02);
  });

  it("plays the same line the same way twice, and knows the beat from the off-beat after a pickup", () => {
    const words = "60:.5 62:.5 64:.5 65:.5 67:.5 69:.5";
    expect(play(words)).toEqual(play(words));
    // The same run after a pickup of a beat and a half: the grid moves with it.
    const shifted = hornPhrasing(line(words).map((n) => ({ ...n, time: n.time + 1.5 })), { tempo: 180, pickupBeats: 1.5 });
    expect(shifted.map((n) => n.tongued)).toEqual(play(words).map((n) => n.tongued));
  });

  it("leads the last note back to the first when the form goes round", () => {
    const notes = line("60:1 62:1 64:1 65:1");
    expect(hornPhrasing(notes, { tempo: 120, loopBeats: 8 })[3]!.restAfter).toBeCloseTo(4);
    expect(hornPhrasing([], { tempo: 120 })).toEqual([]);
  });
});
