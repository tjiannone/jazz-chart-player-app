import { describe, expect, it } from "vitest";
import { HORN_LEVEL, hornLayBack, hornPhrasing, type LineNote } from "../src";

/** A line from "midi:beats" words, laid end to end; "r:beats" is a rest. Swing puts the off-beat at .67. */
const line = (words: string, swing = 0.67): LineNote[] => {
  const out: LineNote[] = [];
  let at = 0;
  const swung = (t: number) => {
    const beat = Math.floor(t + 1e-6);
    return Math.abs(t - beat - 0.5) < 1e-6 ? beat + swing : t;
  };
  for (const w of words.trim().split(/\s+/)) {
    const [what, len] = w.split(":");
    const beats = Number(len);
    if (what !== "r") out.push({ time: swung(at), duration: swung(at + beats) - swung(at), midi: Number(what) });
    at += beats;
  }
  return out;
};
const play = (words: string, tempo = 140) => hornPhrasing(line(words), { tempo });
/** "T" tongued hard, "t" tongued lightly, "s" slurred, per note. */
const tongue = (words: string, tempo = 140) =>
  play(words, tempo)
    .map((n) => (!n.tongued ? "s" : n.soft ? "t" : "T"))
    .join("");

describe("how a horn plays a line", () => {
  it("plays a phrase in one breath: the first note tongued, the rest slurred or barely touched", () => {
    // Up a scale in eighth notes at an easy tempo: the off-beats get the lightest tongue.
    expect(tongue("60:.5 62:.5 64:.5 65:.5 67:.5 69:.5 71:.5 72:.5")).toBe("Ttststst");
    // At speed the whole run is slurred.
    expect(tongue("60:.5 62:.5 64:.5 65:.5 67:.5 69:.5 71:.5 72:.5", 210)).toBe("Tsssssss");
  });

  it("tongues a repeated note; touches a wide leap and the note after a held one", () => {
    expect(tongue("60:.5 62:.5 62:.5 64:.5", 210)[2]).toBe("T");
    expect(tongue("60:.5 62:.5 74:.5 72:.5", 210)[2]).toBe("t");
    expect(tongue("60:2 62:.5 64:.5", 210)[1]).toBe("t");
  });

  it("takes a triplet under one slur", () => {
    const third = 1 / 3;
    const notes = [{ time: 0, duration: 1, midi: 65 }, ...[0, 1, 2].map((k) => ({ time: 1 + k * third, duration: third, midi: 67 - k })), { time: 2, duration: 1, midi: 62 }];
    const played = hornPhrasing(notes, { tempo: 120 });
    expect(played.slice(2, 4).map((n) => n.tongued)).toEqual([false, false]);
  });

  it("starts afresh after a breath", () => {
    const played = play("60:.5 62:.5 64:1 r:1 67:.5 65:.5 64:1");
    expect(played[3]!.tongued && !played[3]!.soft).toBe(true);
    expect(played[2]!.ends).toBe(true);
    expect(played[2]!.restAfter).toBeCloseTo(1);
    expect(played[2]!.slurNext).toBe(false);
    expect(played[played.length - 1]!.restAfter).toBe(Infinity);
  });

  it("holds every note for its full length", () => {
    for (const tempo of [100, 140, 210, 280]) {
      const notes = line("60:.5 62:.5 64:.5 65:.5 67:1 67:.5 69:.5 72:2 r:1 70:.5 69:.5 67:1 r:2");
      const played = hornPhrasing(notes, { tempo });
      played.forEach((n, i) => {
        const next = notes[i + 1];
        const written = notes[i]!.duration;
        if (next && played[i + 1] && !played[i]!.ends) {
          const span = next.time - notes[i]!.time;
          const repeated = next.midi === notes[i]!.midi;
          // Right into the next note; only before a repeated note is there the instant of silence the tongue needs.
          if (repeated) {
            expect(n.beats).toBeLessThan(span);
            expect(((span - n.beats) * 60) / tempo).toBeLessThanOrEqual(0.0251);
          } else {
            expect(n.beats).toBeCloseTo(span);
            expect(n.slurNext).toBe(true);
          }
        } else expect(n.beats).toBeCloseTo(written); // the last note of a phrase: as written, never clipped
      });
    }
  });

  it("keeps the loudness within a narrow range that follows the line", () => {
    const played = play("60:.5 62:.5 64:.5 67:.5 72:.5 71:.5 67:.5 64:.5 60:1 r:1 62:.5 60:.5 59:1");
    const levels = played.map((n) => n.level);
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThanOrEqual(0.13);
    for (const l of levels) expect(Math.abs(l - HORN_LEVEL)).toBeLessThanOrEqual(0.081);
    // Higher is a little louder; the top of the phrase most of all.
    expect(played[4]!.accent).toBe(true);
    expect(played[4]!.level).toBeGreaterThan(played[0]!.level);
    expect(played.filter((n) => n.accent)).toHaveLength(1);
    // From one note to the next it never jumps.
    for (let i = 1; i < levels.length; i++) if (!played[i - 1]!.ends) expect(Math.abs(levels[i]! - levels[i - 1]!)).toBeLessThan(0.07);
  });

  it("stays in tune: only the first note of a breath is eased into, and barely", () => {
    const played = play("60:.5 62:.5 64:.5 65:.5 67:2 r:1 72:.5 71:.5 69:3");
    played.forEach((n, i) => {
      const first = i === 0 || i === 5;
      expect(n.scoop).toBe(first ? 12 : 0);
      expect(n.scoopTime).toBeLessThanOrEqual(0.03);
    });
  });

  it("sits a hair behind the beat, the same for every note", () => {
    expect(hornLayBack(280)).toBeLessThan(hornLayBack(120));
    expect(hornLayBack(60)).toBeLessThanOrEqual(0.014);
    expect(hornLayBack(300)).toBeGreaterThanOrEqual(0.006);
  });

  it("plays the same line the same way twice, and knows the beat from the off-beat after a pickup", () => {
    const words = "60:.5 62:.5 64:.5 65:.5 67:.5 69:.5";
    expect(play(words)).toEqual(play(words));
    const shifted = hornPhrasing(line(words).map((n) => ({ ...n, time: n.time + 1.5 })), { tempo: 140, pickupBeats: 1.5 });
    expect(shifted.map((n) => n.tongued)).toEqual(play(words).map((n) => n.tongued));
  });

  it("leads the last note back to the first when the form goes round", () => {
    const notes = line("60:1 62:1 64:1 65:1");
    expect(hornPhrasing(notes, { tempo: 120, loopBeats: 8 })[3]!.restAfter).toBeCloseTo(4);
    expect(hornPhrasing([], { tempo: 120 })).toEqual([]);
  });
});
