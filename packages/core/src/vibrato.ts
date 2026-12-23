/**
 * Vibrato as a player uses it: not on every note, and never from the start of one.
 * A note is held straight, and if it lasts, the vibrato comes in and widens towards
 * the end. How much depends on where the note stands.
 */

export interface VibratoContext {
  /** How long the note sounds, in seconds. */
  seconds: number;
  /** Silence after it before the next note, in seconds (Infinity when nothing follows). */
  restAfter: number;
  /** Beats a minute. */
  tempo: number;
  /** The note, as a MIDI number. */
  midi: number;
}

export interface VibratoShape {
  /** Seconds of straight tone before any vibrato. */
  onset: number;
  /** Seconds it then takes to open out to most of its width (it goes on widening, slowly, to the end of the note). */
  bloom: number;
  /** How wide it gets: 0 to 1 of the instrument's full vibrato. */
  depth: number;
  /** Cycles a second. */
  rate: number;
}

/** Shorter than this, a note is played straight: quarter notes at a medium tempo, half notes at a fast one. */
export const VIBRATO_FROM_SECONDS = 0.7;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The vibrato for one note, or null for a note played straight. */
export function vibratoShape(c: VibratoContext): VibratoShape | null {
  if (!(c.seconds >= VIBRATO_FROM_SECONDS)) return null;
  // A phrase ends on this note if there is air after it; a note that runs into the next is on its way somewhere.
  const ending = c.restAfter >= Math.min(0.3, 30 / c.tempo);

  // Slower and a little wider in a ballad, quicker and narrower when the tempo is up.
  const pace = clamp((c.tempo - 70) / 150, 0, 1);
  const rate = 4.8 + 0.8 * pace;

  // The longer the note, the later it starts (up to a point) and the wider it gets.
  const onset = clamp(0.12 + 0.3 * c.seconds, 0.28, 0.6) + (ending ? 0 : 0.05);
  const room = c.seconds - onset;
  // It has to go round a few times to be heard as vibrato. A cycle or so at the end of a note
  // is only a bend in the pitch, which sounds like a second instrument a little out of tune.
  if (room * rate < 2.5) return null;
  const length = clamp((c.seconds - VIBRATO_FROM_SECONDS) / 1.0, 0, 1);
  let depth = 0.4 + 0.6 * length;
  depth *= ending ? 1 : 0.7;
  depth *= 1.08 - 0.23 * pace;
  if (c.midi > 81) depth *= 0.85; // high notes carry it more lightly
  return { onset, bloom: clamp(0.4 * room, 0.18, 0.9), depth: clamp(depth, 0, 1), rate };
}

/** What a held key gets under the player's own finger: the same idea, without knowing how long it will last. */
export function heldVibrato(tempo: number): VibratoShape {
  const pace = clamp((tempo - 70) / 150, 0, 1);
  return { onset: 0.45, bloom: 0.6, depth: 0.8, rate: 4.8 + 0.8 * pace };
}

/**
 * The setting of a delay-line vibrato (depth 0 to 1 of a delay swept over `maxDelay` seconds)
 * that bends the pitch by `cents` either way at `rate` cycles a second.
 */
export function vibratoDepthFor(cents: number, rate: number, maxDelay: number): number {
  const bend = 2 ** (cents / 1200) - 1;
  return clamp(bend / (Math.PI * rate * maxDelay), 0, 1);
}
