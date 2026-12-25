import type { Notehead } from "../noteheads";
import { lineThickness, lineY, spacingAt, type Gray, type Staff } from "../staves";

/**
 * The ink around one staff with the staff lines taken out, and what is left
 * gathered into connected marks. Everything the reader recognises that is not a
 * notehead (rests, dots, accidentals, key signatures, repeat dots) is looked for
 * among these marks.
 */

/** One connected mark of ink, in page coordinates. */
export interface Mark {
  id: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Pixels of ink in it. */
  count: number;
}

export interface Band {
  /** Where the band sits on the page, and its size. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** Ink with the staff lines removed (1 = ink), row-major within the band. */
  mask: Uint8Array;
  /** For each pixel of the band: the id of the mark it belongs to, plus one (0 = no ink). */
  labels: Int32Array;
  marks: Mark[];
  /** How thick this staff's lines are, in pixels. */
  lineThickness: number;
}

/**
 * The band from `above` pixels over the staff to `below` pixels under it, a little wider than the
 * staff. `heads`: the notes on it, whose ledger lines are taken out with the staff's own lines
 * (a sign in front of a note below the staff would otherwise be joined to it by its ledger line).
 */
export function bandOf(g: Gray, staff: Staff, above: number, below: number, heads: Notehead[] = []): Band {
  const sp = staff.spacing;
  const x0 = Math.max(0, Math.floor(staff.left - 2 * sp));
  const x1 = Math.min(g.w, Math.ceil(staff.right + 2 * sp));
  const y0 = Math.max(0, Math.floor(staff.top - above));
  const y1 = Math.min(g.h, Math.ceil(staff.bottom + below));
  const w = x1 - x0;
  const h = y1 - y0;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * g.w + x0;
    mask.set(g.dark.subarray(from, from + w), y * w);
  }

  // Take the staff lines out: wherever the ink at a line's height is no taller than a line.
  // Where something crosses the line (a head, a stem, a rest), the ink is taller and stays.
  const thickness = lineThickness(g, staff);
  const tallest = Math.max(3, Math.round(thickness * 1.9 + 1));
  const reach = Math.max(2, Math.round(sp * 0.16));
  const cut: [x: number, a: number, b: number][] = [];
  /** Every line to take out, as [first column, last column, height at a column]: the staff's five, then each ledger line. */
  const lines: [from: number, to: number, at: (x: number) => number][] = [];
  for (let k = 0; k < 5; k++) lines.push([Math.max(x0, staff.left - 2), Math.min(x1 - 1, staff.right + 2), (x) => lineY(staff, k, x)]);
  for (const head of heads) {
    const spH = spacingAt(staff, head.x);
    const from = Math.max(x0, Math.round(head.x - 2.6 * spH));
    const to = Math.min(x1 - 1, Math.round(head.x + 1.6 * spH));
    // Below the staff: ledger lines at steps -2, -4, ...; above it: at 10, 12, ...
    for (let s = -2; s >= head.step - 1; s -= 2) lines.push([from, to, (x) => lineY(staff, 4, x) + (-s / 2) * spH]);
    for (let s = 10; s <= head.step + 1; s += 2) lines.push([from, to, (x) => lineY(staff, 0, x) - ((s - 8) / 2) * spH]);
  }
  for (const [from, to, at] of lines) {
    for (let x = from; x <= to; x++) {
      const ly = Math.round(at(x));
      let hit = -1;
      for (let d = 0; d <= reach && hit < 0; d++) {
        for (const yy of d === 0 ? [ly] : [ly - d, ly + d]) {
          if (yy >= y0 && yy < y1 && g.dark[yy * g.w + x]) {
            hit = yy;
            break;
          }
        }
      }
      if (hit < 0) continue;
      let a = hit;
      while (a > y0 && g.dark[(a - 1) * g.w + x]) a--;
      let b = hit;
      while (b < y1 - 1 && g.dark[(b + 1) * g.w + x]) b++;
      if (b - a + 1 > tallest) continue;
      for (let yy = a; yy <= b; yy++) mask[(yy - y0) * w + (x - x0)] = 0;
      cut.push([x, a, b]);
    }
  }
  // A thin slanting stroke (a rest's zigzag, the bar of a sharp, a tie) is no taller than a line
  // where it crosses one, and has just been cut in two there. Put the line back wherever there is
  // ink both just above and just below the cut: something passes through.
  const inkNear = (x: number, y: number): boolean => {
    for (let dx = -2; dx <= 2; dx++) {
      const bx = x + dx - x0;
      const by = y - y0;
      if (bx >= 0 && bx < w && by >= 0 && by < h && mask[by * w + bx]) return true;
    }
    return false;
  };
  const mend: [number, number, number][] = cut.filter(([x, a, b]) => (inkNear(x, a - 1) || inkNear(x, a - 2)) && (inkNear(x, b + 1) || inkNear(x, b + 2)));
  for (const [x, a, b] of mend) for (let yy = a; yy <= b; yy++) mask[(yy - y0) * w + (x - x0)] = 1;

  // Gather what is left into connected marks (diagonal neighbours count as touching).
  const labels = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const marks: Mark[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start]) continue;
    const id = marks.length;
    const mark: Mark = { id, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, count: 0 };
    let top = 0;
    stack[top++] = start;
    labels[start] = id + 1;
    while (top > 0) {
      const i = stack[--top]!;
      const x = i % w;
      const y = (i - x) / w;
      mark.count++;
      if (x < mark.minX) mark.minX = x;
      if (x > mark.maxX) mark.maxX = x;
      if (y < mark.minY) mark.minY = y;
      if (y > mark.maxY) mark.maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
          const j = ny * w + nx;
          if (mask[j] && !labels[j]) {
            labels[j] = id + 1;
            stack[top++] = j;
          }
        }
      }
    }
    mark.minX += x0;
    mark.maxX += x0;
    mark.minY += y0;
    mark.maxY += y0;
    marks.push(mark);
  }
  return { x0, y0, w, h, mask, labels, marks, lineThickness: thickness };
}

/** The mark at a point of the page (null where there is no ink, or outside the band). */
export function markAt(band: Band, x: number, y: number): Mark | null {
  const bx = Math.round(x) - band.x0;
  const by = Math.round(y) - band.y0;
  if (bx < 0 || by < 0 || bx >= band.w || by >= band.h) return null;
  const label = band.labels[by * band.w + bx]!;
  return label ? band.marks[label - 1]! : null;
}

/** Whether a pixel of the page is ink of this mark. */
export function inMark(band: Band, mark: Mark, x: number, y: number): boolean {
  const bx = x - band.x0;
  const by = y - band.y0;
  if (bx < 0 || by < 0 || bx >= band.w || by >= band.h) return false;
  return band.labels[by * band.w + bx] === mark.id + 1;
}

/** A mark's size in staff spaces, and how much of its box is ink. */
export function shapeOf(mark: Mark, sp: number): { w: number; h: number; fill: number; cx: number; cy: number } {
  const wPx = mark.maxX - mark.minX + 1;
  const hPx = mark.maxY - mark.minY + 1;
  return { w: wPx / sp, h: hPx / sp, fill: mark.count / (wPx * hPx), cx: (mark.minX + mark.maxX) / 2, cy: (mark.minY + mark.maxY) / 2 };
}

/**
 * The share of a mark's rows where there is only a little ink (up to `thin` pixels): high for
 * anything built on a thin upright line (a stem, a flat, a sharp), low for a rest's thick zigzag.
 */
export function thinRows(band: Band, mark: Mark, thin: number): number {
  let rows = 0;
  let slim = 0;
  for (let y = mark.minY; y <= mark.maxY; y++) {
    let ink = 0;
    for (let x = mark.minX; x <= mark.maxX; x++) if (inMark(band, mark, x, y)) ink++;
    if (ink === 0) continue;
    rows++;
    if (ink <= thin) slim++;
  }
  return rows ? slim / rows : 0;
}
