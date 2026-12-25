import type { Notehead } from "../noteheads";
import { lineY, type Gray, type Staff } from "../staves";

/**
 * The writing above a staff, where the chord symbols are: its separate marks, gathered into
 * glyphs (a letter with its dot is one glyph) and the glyphs into words.
 */

/** The size of the grid a glyph's shape is reduced to. */
export const GRID_W = 8;
export const GRID_H = 12;

export interface Glyph {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Ink in each cell of a GRID_W by GRID_H grid stretched over the glyph's box, 0 to 1, row by row. */
  grid: number[];
  /** Width over height. */
  aspect: number;
  /** Pixels of ink. */
  count: number;
  /**
   * Where the glyph narrows to a waist (letters that touch read as one mark): the columns it
   * could be cut at, and the part between two of them (0 is its left edge, `cuts.length + 1` its
   * right) as a glyph of its own.
   */
  cuts?: number[];
  part?: (from: number, to: number) => Glyph | null;
}

export interface Word {
  glyphs: Glyph[];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** A labelled region of the page: which mark, if any, each pixel belongs to. */
interface Region {
  x0: number;
  y0: number;
  w: number;
  h: number;
  labels: Int32Array;
}

interface Piece {
  /** The labels of the marks it is made of. */
  ids: number[];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  count: number;
}

/** The grid of a glyph made of the given marks of a region. */
export function gridOf(region: Region, piece: Piece): number[] {
  const w = piece.x1 - piece.x0 + 1;
  const h = piece.y1 - piece.y0 + 1;
  const mine = (x: number, y: number): boolean => {
    const bx = x - region.x0;
    const by = y - region.y0;
    if (bx < 0 || by < 0 || bx >= region.w || by >= region.h) return false;
    const label = region.labels[by * region.w + bx]!;
    return label !== 0 && piece.ids.includes(label);
  };
  const SUB = 3;
  const grid: number[] = [];
  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      let n = 0;
      for (let sy = 0; sy < SUB; sy++) {
        for (let sx = 0; sx < SUB; sx++) {
          const x = piece.x0 + Math.min(w - 1, Math.floor(((gx + (sx + 0.5) / SUB) / GRID_W) * w));
          const y = piece.y0 + Math.min(h - 1, Math.floor(((gy + (sy + 0.5) / SUB) / GRID_H) * h));
          if (mine(x, y)) n++;
        }
      }
      grid.push(n / (SUB * SUB));
    }
  }
  return grid;
}

/** Label the connected marks (touching at edges or corners) of a part of the page. */
function label(g: Gray, x0: number, y0: number, x1: number, y1: number): { region: Region; pieces: Piece[] } {
  const w = Math.max(0, x1 - x0 + 1);
  const h = Math.max(0, y1 - y0 + 1);
  const labels = new Int32Array(w * h);
  const pieces: Piece[] = [];
  const stack: number[] = [];
  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      if (labels[sy * w + sx] || !g.dark[(y0 + sy) * g.w + x0 + sx]) continue;
      const id = pieces.length + 1;
      const p: Piece = { ids: [id], x0: x0 + sx, x1: x0 + sx, y0: y0 + sy, y1: y0 + sy, count: 0 };
      labels[sy * w + sx] = id;
      stack.push(sx, sy);
      while (stack.length) {
        const cy = stack.pop()!;
        const cx = stack.pop()!;
        p.count++;
        if (x0 + cx < p.x0) p.x0 = x0 + cx;
        if (x0 + cx > p.x1) p.x1 = x0 + cx;
        if (y0 + cy < p.y0) p.y0 = y0 + cy;
        if (y0 + cy > p.y1) p.y1 = y0 + cy;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h || labels[ny * w + nx] || !g.dark[(y0 + ny) * g.w + x0 + nx]) continue;
            labels[ny * w + nx] = id;
            stack.push(nx, ny);
          }
        }
      }
      pieces.push(p);
    }
  }
  return { region: { x0, y0, w, h, labels }, pieces };
}

const glyphOf = (region: Region, p: Piece): Glyph => ({
  x0: p.x0,
  x1: p.x1,
  y0: p.y0,
  y1: p.y1,
  grid: gridOf(region, p),
  aspect: (p.x1 - p.x0 + 1) / (p.y1 - p.y0 + 1),
  count: p.count,
});

/** The part of a piece between two columns, as a piece of its own (its box drawn in to its ink). */
function slice(region: Region, p: Piece, from: number, to: number): Piece | null {
  let y0 = Infinity;
  let y1 = -Infinity;
  let x0 = Infinity;
  let x1 = -Infinity;
  let count = 0;
  for (let y = p.y0; y <= p.y1; y++) {
    for (let x = from; x <= to; x++) {
      const l = region.labels[(y - region.y0) * region.w + (x - region.x0)]!;
      if (!l || !p.ids.includes(l)) continue;
      count++;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
    }
  }
  return count ? { ids: p.ids, x0, x1, y0, y1, count } : null;
}

/**
 * Where a piece could be cut into letters: the columns where its ink narrows to a waist (letters
 * written close run together into one mark). Up to eight, left to right.
 */
function cutsOf(region: Region, p: Piece, size: number): number[] {
  const w = p.x1 - p.x0 + 1;
  if (w < 0.55 * size) return [];
  const ink: number[] = [];
  for (let x = p.x0; x <= p.x1; x++) {
    let n = 0;
    for (let y = p.y0; y <= p.y1; y++) {
      const l = region.labels[(y - region.y0) * region.w + (x - region.x0)]!;
      if (l && p.ids.includes(l)) n++;
    }
    ink.push(n);
  }
  const most = Math.max(...ink);
  const edge = Math.max(3, Math.round(0.16 * size));
  const waists: { x: number; n: number }[] = [];
  for (let k = edge; k < w - edge; k++) {
    const n = ink[k]!;
    if (n > 0.62 * most) continue;
    // The bottom of a dip: nothing lower within a few columns either side.
    let lowest = true;
    for (let d = 1; d <= 3 && lowest; d++) if ((ink[k - d] ?? Infinity) < n || (ink[k + d] ?? Infinity) <= n - 1) lowest = false;
    if (lowest) waists.push({ x: p.x0 + k, n });
  }
  // The narrowest first, none closer together than a narrow letter is wide.
  const kept: { x: number; n: number }[] = [];
  for (const wst of waists.sort((a, b) => a.n - b.n)) {
    if (kept.length < 8 && !kept.some((k) => Math.abs(k.x - wst.x) < 0.22 * size)) kept.push(wst);
  }
  return kept.map((k) => k.x).sort((a, b) => a - b);
}

/** Every mark in a picture as one glyph (for learning the shape of a letter drawn on its own). */
export function wholeGlyph(g: Gray): Glyph | null {
  const { region, pieces } = label(g, 0, 0, g.w - 1, g.h - 1);
  if (pieces.length === 0) return null;
  const all: Piece = {
    ids: pieces.flatMap((p) => p.ids),
    x0: Math.min(...pieces.map((p) => p.x0)),
    x1: Math.max(...pieces.map((p) => p.x1)),
    y0: Math.min(...pieces.map((p) => p.y0)),
    y1: Math.max(...pieces.map((p) => p.y1)),
    count: pieces.reduce((a, p) => a + p.count, 0),
  };
  return glyphOf(region, all);
}

/**
 * The words written above a staff. `ceiling`: the highest row to look at (below the staff above,
 * or the top of the page). `heads`: the line's notes: a mark holding one is music, not writing.
 */
export function wordsAbove(g: Gray, staff: Staff, heads: Notehead[], ceiling: number): Word[] {
  const sp = staff.spacing;
  const x0 = Math.max(0, Math.round(staff.left - 1.5 * sp));
  const x1 = Math.min(g.w - 1, Math.round(staff.right + 1.5 * sp));
  const y0 = Math.max(0, Math.round(Math.max(ceiling, staff.top - 7 * sp)));
  const y1 = Math.min(g.h - 1, Math.round(staff.top + sp));
  if (y1 - y0 < sp) return [];
  const { region, pieces } = label(g, x0, y0, x1, y1);

  // Writing stands clear of the staff: whatever reaches down to it (a stem, a note on ledger
  // lines, the staff itself) is music. So is a mark that holds a notehead, and a long thin arc or
  // line (a tie, a slur, the bracket of an ending).
  const clear = pieces.filter((p) => {
    const top = lineY(staff, 0, (p.x0 + p.x1) / 2);
    if (p.y1 > top - 0.2 * sp || p.y0 <= y0) return false;
    const w = p.x1 - p.x0 + 1;
    const h = p.y1 - p.y0 + 1;
    if (h > 3.8 * sp || w > 12 * sp || p.count < 3) return false;
    if (w > 2.6 * sp) {
      // Wide: letters run together have tall strokes; an arc or a line is thin all the way along.
      let tallest = 0;
      for (let x = p.x0; x <= p.x1 && tallest < 0.6 * sp; x++) {
        let n = 0;
        for (let y = p.y0; y <= p.y1; y++) if (region.labels[(y - region.y0) * region.w + (x - region.x0)] === p.ids[0]) n++;
        tallest = Math.max(tallest, n);
      }
      if (tallest < 0.6 * sp) return false;
    }
    return !heads.some((n) => n.x >= p.x0 - 1 && n.x <= p.x1 + 1 && n.y >= p.y0 - 1 && n.y <= p.y1 + 1);
  });
  if (clear.length === 0) return [];

  // The size of the writing: the usual height of its taller marks (capitals and figures).
  const tall = clear.map((p) => p.y1 - p.y0 + 1).filter((h) => h >= 0.8 * sp).sort((a, b) => a - b);
  const size = tall.length ? tall[Math.floor(tall.length / 2)]! : 1.6 * sp;

  // A dot over a stroke is part of it (i, j); so is the other half of a mark broken in two one over the other.
  const merged: Piece[] = [];
  const gone = new Set<Piece>();
  for (const p of clear) {
    if (gone.has(p)) continue;
    const w = p.x1 - p.x0 + 1;
    const h = p.y1 - p.y0 + 1;
    if (w <= 0.34 * size && h <= 0.34 * size) {
      const stem = clear.find((q) => {
        if (q === p || gone.has(q)) return false;
        const overlap = Math.min(q.x1, p.x1) - Math.max(q.x0, p.x0) + 1;
        const gap = q.y0 - p.y1;
        return overlap >= 0.5 * Math.min(w, q.x1 - q.x0 + 1) && gap > 0 && gap < 0.4 * size && q.x1 - q.x0 + 1 <= 0.6 * size && q.y1 - q.y0 + 1 >= 0.35 * size;
      });
      if (stem) {
        gone.add(p);
        stem.ids.push(...p.ids);
        stem.x0 = Math.min(stem.x0, p.x0);
        stem.x1 = Math.max(stem.x1, p.x1);
        stem.y0 = Math.min(stem.y0, p.y0);
        stem.count += p.count;
      }
    }
  }
  // What is left of the specks says nothing in a chord, and one from the music (the dot of a
  // dotted note above the staff) would break a word in two.
  for (const p of clear) {
    if (gone.has(p)) continue;
    const w = p.x1 - p.x0 + 1;
    const h = p.y1 - p.y0 + 1;
    if (w <= 0.3 * size && h <= 0.3 * size) continue;
    // (A dotted note's dot is bigger than a full stop, and solid: a degree sign that size is a ring.)
    const at = (x: number, y: number) => region.labels[(y - region.y0) * region.w + (x - region.x0)] === p.ids[0];
    const cx = Math.round((p.x0 + p.x1) / 2);
    const cy = Math.round((p.y0 + p.y1) / 2);
    const solid = at(cx, cy) && at(cx - 1, cy) && at(cx + 1, cy) && at(cx, cy - 1) && at(cx, cy + 1);
    if (w <= 0.62 * sp && h <= 0.62 * sp && solid && p.count >= 0.7 * w * h) continue;
    merged.push(p);
  }
  merged.sort((a, b) => a.x0 - b.x0);

  // Words: marks side by side with no more than a narrow gap between them.
  const words: Word[] = [];
  let current: Piece[] = [];
  const close = () => {
    if (current.length) {
      const glyphs = current.map((p) => {
        const cuts = cutsOf(region, p, size);
        const edges = [p.x0 - 1, ...cuts, p.x1 + 1];
        const part = (from: number, to: number) => {
          const piece = slice(region, p, edges[from]! + 1, edges[to]! - 1);
          return piece ? glyphOf(region, piece) : null;
        };
        return cuts.length ? { ...glyphOf(region, p), cuts, part } : glyphOf(region, p);
      });
      words.push({
        glyphs,
        x0: Math.min(...glyphs.map((v) => v.x0)),
        x1: Math.max(...glyphs.map((v) => v.x1)),
        y0: Math.min(...glyphs.map((v) => v.y0)),
        y1: Math.max(...glyphs.map((v) => v.y1)),
      });
    }
    current = [];
  };
  let right = -Infinity;
  let top = 0;
  let bottom = 0;
  for (const p of merged) {
    const apart = p.x0 - right > 0.42 * size;
    const level = current.length === 0 || (p.y0 <= bottom + 0.35 * size && p.y1 >= top - 0.35 * size);
    if (apart || !level) close();
    if (current.length === 0) {
      top = p.y0;
      bottom = p.y1;
      right = p.x1;
    }
    current.push(p);
    right = Math.max(right, p.x1);
    top = Math.min(top, p.y0);
    bottom = Math.max(bottom, p.y1);
  }
  close();
  return words;
}
