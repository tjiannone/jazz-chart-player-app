import { GLYPHS } from "./glyphData";
import { GRID_H, GRID_W, type Glyph } from "./text";

/**
 * Which character a glyph is: its shape, reduced to a small grid, against the same grid of every
 * character a chord symbol is written with, drawn in a range of typefaces and jazz hands
 * (`glyphData.ts`, made by tools/reader/glyphs.cjs). The nearest shapes are the guesses.
 */

export interface Guess {
  ch: string;
  cost: number;
}

interface Shape {
  ch: string;
  aspect: number;
  /** Its height against a capital's in the same typeface. */
  tall: number;
  grid: Float32Array;
}

let shapes: Shape[] | null = null;
function known(): Shape[] {
  if (shapes) return shapes;
  shapes = GLYPHS.map(([ch, aspect, tall, hex]) => {
    const grid = new Float32Array(GRID_W * GRID_H);
    for (let i = 0; i < grid.length; i++) grid[i] = parseInt(hex[i]!, 16) / 15;
    return { ch, aspect, tall, grid };
  });
  return shapes;
}

/** How unlike two shapes are: 0 the same; around 0.05 the same letter in another typeface; 0.15 and up another letter. */
function unlike(glyph: Glyph, shape: Shape, tall?: number): number {
  let sum = 0;
  for (let i = 0; i < shape.grid.length; i++) {
    const d = glyph.grid[i]! - shape.grid[i]!;
    sum += d * d;
  }
  const stretch = Math.log(glyph.aspect / shape.aspect);
  // Its size against the word's capital says a little too (a degree sign is small, a figure
  // tall): only a little, since the end of a chord is often written smaller and raised.
  const size = tall === undefined ? 0 : Math.min(1, Math.abs(Math.log(tall / shape.tall)));
  return sum / shape.grid.length + 0.12 * Math.min(1.5, stretch * stretch) + 0.035 * size;
}

/**
 * The characters a glyph most looks like, likeliest first (each character once, at its nearest
 * drawing). `tall`: the glyph's height against the capital its word begins with, where known.
 */
export function guesses(glyph: Glyph, allowed?: (ch: string) => boolean, most = 5, tall?: number): Guess[] {
  const best = new Map<string, number>();
  for (const shape of known()) {
    if (allowed && !allowed(shape.ch)) continue;
    const cost = unlike(glyph, shape, tall);
    const had = best.get(shape.ch);
    if (had === undefined || cost < had) best.set(shape.ch, cost);
  }
  return [...best.entries()]
    .map(([ch, cost]) => ({ ch, cost }))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, most);
}
