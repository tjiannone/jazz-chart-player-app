import type { HarmonicFunction } from "@jcp/core";

/**
 * One colour for each harmonic function, wherever a chord symbol is written.
 *
 * Chosen to sit between the colours the app already gives a meaning to (amber root,
 * teal chord tone, purple tension, slate scale tone, red avoid note, orange "playing
 * now"), so a chord symbol is never mistaken for one of those: a green for rest, a
 * blue for the move away, a rose for the pull back. Ink tones on the paper of the
 * sheet, lighter tints of the same hues on the app's dark panels.
 */
export const FUNCTION_INK: Record<HarmonicFunction, string> = {
  tonic: "#2f8526",
  subdominant: "#1565c0",
  dominant: "#c81e78",
};

export const FUNCTION_LIGHT: Record<HarmonicFunction, string> = {
  tonic: "#a6dc7c",
  subdominant: "#7fb8ff",
  dominant: "#ff8cc0",
};

export const FUNCTION_WORD: Record<HarmonicFunction, string> = {
  tonic: "tonic",
  subdominant: "subdominant",
  dominant: "dominant",
};
