import { describe, expect, it } from "vitest";
import { heldVibrato, vibratoDepthFor, vibratoShape } from "../src";

const note = (seconds: number, more: Partial<Parameters<typeof vibratoShape>[0]> = {}) => vibratoShape({ seconds, restAfter: 1, tempo: 120, midi: 67, ...more });

describe("vibrato on held notes", () => {
  it("leaves short notes straight", () => {
    for (const seconds of [0.1, 0.25, 0.5]) expect(note(seconds)).toBeNull();
    // At 200 to the minute: nothing on eighths, quarters or half notes. A whole note: a little.
    for (const beats of [0.5, 1, 2]) expect(note((beats * 60) / 200, { tempo: 200 })).toBeNull();
    expect(note(240 / 200, { tempo: 200 })).not.toBeNull();
    // At a medium tempo a half note is long enough.
    expect(note(120 / 120)).not.toBeNull();
  });

  it("holds the note straight first, then opens out", () => {
    for (const seconds of [1, 2, 4, 8]) {
      const v = note(seconds)!;
      expect(v.onset).toBeGreaterThanOrEqual(0.28);
      expect(v.onset).toBeLessThanOrEqual(0.65);
      expect(v.onset + v.bloom).toBeLessThan(seconds);
      // It goes round at least two and a half times, or it is not heard as vibrato.
      expect((seconds - v.onset) * v.rate).toBeGreaterThanOrEqual(2.5);
    }
  });

  it("is wider the longer the note, up to the instrument's full width", () => {
    const depths = [1, 1.25, 1.5, 2, 3, 6].map((s) => note(s)!.depth);
    for (let i = 1; i < depths.length; i++) expect(depths[i]!).toBeGreaterThanOrEqual(depths[i - 1]!);
    expect(depths[0]!).toBeLessThan(0.65);
    expect(depths[depths.length - 1]!).toBeGreaterThan(0.85);
    expect(Math.max(...depths)).toBeLessThanOrEqual(1);
  });

  it("gives the last note of a phrase more than a note on its way to the next", () => {
    const ending = note(1.5, { restAfter: 0.5 })!;
    const passing = note(1.5, { restAfter: 0 })!;
    expect(passing.depth).toBeLessThan(ending.depth * 0.8);
    expect(passing.onset).toBeGreaterThan(ending.onset);
    expect(note(1.5, { restAfter: Infinity })!.depth).toBe(ending.depth);
  });

  it("is slower and wider in a ballad, quicker and narrower at speed", () => {
    const ballad = note(2, { tempo: 60 })!;
    const fast = note(2, { tempo: 240 })!;
    expect(ballad.rate).toBeCloseTo(4.8);
    expect(fast.rate).toBeCloseTo(5.6);
    expect(ballad.depth).toBeGreaterThan(fast.depth);
    expect(note(2, { midi: 88 })!.depth).toBeLessThan(note(2, { midi: 67 })!.depth);
  });

  it("comes in under a held key after a moment", () => {
    const v = heldVibrato(120);
    expect(v.onset).toBeGreaterThan(0.3);
    expect(v.depth).toBeLessThanOrEqual(1);
  });

  it("turns cents into the setting of a delay-line vibrato", () => {
    // Swept at 5 Hz over 3 ms, a depth d bends the pitch by a ratio of pi * 5 * 0.003 * d.
    const d = vibratoDepthFor(15, 5, 0.003);
    expect(Math.PI * 5 * 0.003 * d).toBeCloseTo(2 ** (15 / 1200) - 1, 6);
    expect(vibratoDepthFor(0, 5, 0.003)).toBe(0);
    expect(vibratoDepthFor(1200, 5, 0.003)).toBe(1);
  });
});
