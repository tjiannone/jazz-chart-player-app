/**
 * How YouTube shows a Short, measured from this app's own videos on a tall phone:
 * it takes the middle 9:16 of the picture and enlarges it to fill the screen above
 * its navigation bar. On a phone taller than 9:16 that cuts the sides (about 5%
 * each on a 9:19.5 screen), and whatever lies above or below the middle 9:16 is
 * cut off or covered.
 *
 * SAFE gives, as fractions of that middle 9:16, the area YouTube leaves alone:
 * below its top bar, above the channel name and caption, inside the side cuts,
 * and (from about half-way down) left of its column of buttons.
 */
export const SAFE = { top: 0.135, buttonsFrom: 0.548, bottom: 0.79, side: 0.065, buttonsLeft: 0.83 };

const CORE = 16 / 9;

/**
 * A height inside the middle 9:16 (0 to 1), as a fraction of the height of a
 * picture `aspect` times as tall as it is wide. For a 9:16 picture it is the
 * same number; for a recording of a whole phone screen it moves towards the middle.
 */
export function inFrame(part: number, aspect: number): number {
  if (aspect <= CORE) return part;
  return ((aspect - CORE) / 2 + part * CORE) / aspect;
}
