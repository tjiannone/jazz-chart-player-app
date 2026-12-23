import type { HarmonicFunction } from "@jcp/core";

/**
 * One colour for each harmonic function, wherever a chord symbol is written.
 *
 * Chosen to sit between the colours the app already gives a meaning to (amber root,
 * teal chord tone, purple tension, slate scale tone, red avoid note, orange "playing
 * now"), so a chord symbol is never mistaken for one of those: a green for rest, a
 * blue for the move away, a rose for the pull back. Kept quiet on purpose: muted ink
 * tones on the paper of the sheet (tinted ink, not coloured type), and soft tints of
 * the same hues on the app's dark panels. Enough to tell apart at a glance, not
 * enough to compete with the notes.
 */
export const FUNCTION_INK: Record<HarmonicFunction, string> = {
  tonic: "#40753b",
  subdominant: "#3564a2",
  dominant: "#954464",
};

export const FUNCTION_LIGHT: Record<HarmonicFunction, string> = {
  tonic: "#a7d29e",
  subdominant: "#9abdeb",
  dominant: "#e9a3bd",
};

export const FUNCTION_WORD: Record<HarmonicFunction, string> = {
  tonic: "tonic",
  subdominant: "subdominant",
  dominant: "dominant",
};
