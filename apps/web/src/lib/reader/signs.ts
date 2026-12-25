import type { Notehead } from "../noteheads";
import { lineY, type Gray, type Staff } from "../staves";
import { inMark, shapeOf, type Band, type Mark } from "./ink";

/**
 * The small signs: flats, sharps and naturals (in a key signature and in front of
 * notes), and where a line's music begins after its clef and signatures.
 */

export type Sign = "flat" | "sharp" | "natural";

/** Upright strokes of a mark: columns (grouped) where the ink runs most of the mark's height. */
function uprights(band: Band, mark: Mark, share: number): { x: number; top: number; bottom: number }[] {
  const h = mark.maxY - mark.minY + 1;
  const found: { x: number; top: number; bottom: number }[] = [];
  for (let x = mark.minX; x <= mark.maxX; x++) {
    let best = 0;
    let bestTop = 0;
    let run = 0;
    for (let y = mark.minY; y <= mark.maxY + 1; y++) {
      if (y <= mark.maxY && inMark(band, mark, x, y)) run++;
      else {
        if (run > best) {
          best = run;
          bestTop = y - run;
        }
        run = 0;
      }
    }
    if (best < share * h) continue;
    const last = found[found.length - 1];
    // Neighbouring columns are one stroke.
    if (last && x - last.x <= 2) {
      last.x = x;
      last.top = Math.min(last.top, bestTop);
      last.bottom = Math.max(last.bottom, bestTop + best - 1);
    } else found.push({ x, top: bestTop, bottom: bestTop + best - 1 });
  }
  return found;
}

/** Share of a mark's ink in a part of its box (fractions of the box, 0 to 1). */
export function inkIn(band: Band, mark: Mark, x0: number, x1: number, y0: number, y1: number): number {
  const w = mark.maxX - mark.minX + 1;
  const h = mark.maxY - mark.minY + 1;
  let n = 0;
  for (let y = mark.minY + Math.floor(y0 * h); y < mark.minY + Math.ceil(y1 * h); y++) {
    for (let x = mark.minX + Math.floor(x0 * w); x < mark.minX + Math.ceil(x1 * w); x++) if (inMark(band, mark, x, y)) n++;
  }
  return n / mark.count;
}

/** How a mark's ink is shared among the four corners of its box: top left, top right, bottom left, bottom right. */
export function cornersOf(band: Band, mark: Mark): [tl: number, tr: number, bl: number, br: number] {
  return [inkIn(band, mark, 0, 0.4, 0, 0.22), inkIn(band, mark, 0.6, 1, 0, 0.22), inkIn(band, mark, 0, 0.4, 0.78, 1), inkIn(band, mark, 0.6, 1, 0.78, 1)];
}

/**
 * Whether a whole mark has the build of a flat, sharp or natural, and which. Told by its corners,
 * which holds for an engraved sign and a hand-drawn one alike: a flat and a natural have nothing
 * top right (a flat's stem and bowl meet bottom left, a natural's bottom left is empty); a sharp
 * has ink in all four, more top right than top left (its right upright stands the higher). A
 * quarter rest, the same size, has more top left.
 */
export function signOf(band: Band, mark: Mark, sp: number): Sign | null {
  const s = shapeOf(mark, sp);
  if (s.h < 2.2 || s.h > 4.1 || s.w < 0.6 || s.w > 2 || s.h < s.w * 1.5) return null;
  const [tl, tr, bl, br] = cornersOf(band, mark);
  if (tr <= 0.015) {
    if (tl < 0.04) return null;
    if (bl >= 0.07 && s.h <= 3.9) return "flat";
    if (bl <= 0.035 && br >= 0.06) return "natural";
    return null;
  }
  return tr > tl && bl >= 0.04 && br >= 0.02 && s.h >= 2.4 && s.h <= 3.6 ? "sharp" : null;
}

/** A thin upright line of ink on the page: the stem of a flat, one of the two of a sharp or a natural. */
export interface Stroke {
  /** Its middle, and (where it was measured) its left and right edges. */
  x: number;
  x0?: number;
  x1?: number;
  top: number;
  bottom: number;
}

/**
 * Thin upright strokes in a part of the page, read from the picture as it is (staff lines and
 * all: an upright stroke runs straight through them). `least` and `most`: how long a stroke may
 * be; `widest`: how thick. Neighbouring columns are one stroke.
 */
export function strokesIn(g: Gray, x0: number, x1: number, y0: number, y1: number, least: number, most: number, widest: number): Stroke[] {
  const dark = (x: number, y: number) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.dark[y * g.w + x] === 1;
  // A hair-thin stroke is not always unbroken, nor always in one column: a pixel missing here and
  // there, or a pixel's lean to one side, is still the same stroke.
  const on = (x: number, y: number) => dark(x, y) || dark(x - 1, y) || dark(x + 1, y);
  const gap = 2;
  const out: Stroke[] = [];
  const from = Math.max(0, Math.round(y0));
  const end = Math.min(g.h - 1, Math.round(y1));
  for (let x = Math.max(1, Math.round(x0)); x <= Math.min(g.w - 2, Math.round(x1)); x++) {
    let y = from;
    while (y <= end) {
      if (!dark(x, y)) {
        y++;
        continue;
      }
      // Follow the stroke up and down from here, over small breaks.
      let a = y;
      for (let miss = 0, yy = y - 1; yy >= 0 && miss <= gap; yy--) {
        if (on(x, yy)) {
          a = yy;
          miss = 0;
        } else miss++;
      }
      let b = y;
      for (let miss = 0, yy = y + 1; yy < g.h && miss <= gap; yy++) {
        if (on(x, yy)) {
          b = yy;
          miss = 0;
        } else miss++;
      }
      y = b + 1;
      const length = b - a + 1;
      if (length < least || length > most) continue;
      // Thin: at a fair share of the heights tried, the ink is no wider than a stroke. (Where it
      // crosses a staff line, or meets the bowl of a flat or the bar of a sharp, it is wider.)
      let slim = 0;
      let tried = 0;
      for (let f = 0.08; f < 0.95; f += 0.08) {
        const yy = Math.round(a + length * f);
        let l = x;
        while (dark(l - 1, yy) && x - l < widest + 2) l--;
        let r = x;
        while (dark(r + 1, yy) && r - x < widest + 2) r++;
        tried++;
        if (r - l + 1 <= widest) slim++;
      }
      if (slim < tried * 0.4) continue;
      const last = out[out.length - 1];
      if (last && x - last.x1! <= 3 && last.top <= b && last.bottom >= a) {
        // The same stroke, seen from the next column: keep the longer reading.
        if (length > last.bottom - last.top + 1) Object.assign(last, { top: a, bottom: b });
        last.x1 = x;
        last.x = (last.x0! + x) / 2;
      } else out.push({ x, x0: x, x1: x, top: a, bottom: b });
    }
  }
  return out;
}

/** How much ink (staff lines apart) there is in a box of the page. */
function inkInBox(band: Band, x0: number, x1: number, y0: number, y1: number): number {
  let n = 0;
  for (let y = Math.max(band.y0, Math.round(y0)); y <= Math.min(band.y0 + band.h - 1, Math.round(y1)); y++) {
    for (let x = Math.max(band.x0, Math.round(x0)); x <= Math.min(band.x0 + band.w - 1, Math.round(x1)); x++) {
      if (band.mask[(y - band.y0) * band.w + (x - band.x0)]) n++;
    }
  }
  return n;
}

/**
 * The sign written in front of a head, read from its upright strokes: a flat has one, a sharp
 * and a natural two. A natural's right stroke starts lower and ends lower than its left one; a
 * sharp's two are level. Where only one stroke can be seen (the other lost against the note's
 * own stem), what lies beside it decides: a sharp's bars stick out to its left, a natural has a
 * bar high up on its right, a flat only its bowl low down.
 *
 * `stems`: the stems of the line's notes and its bar lines, which are upright strokes too.
 * `from`: where the line's music starts (a key signature is not a sign in front of the first note).
 * Returns the sign and the part of the page it covers.
 */
export function signBefore(
  g: Gray,
  band: Band,
  head: Notehead,
  sp: number,
  stems: Stroke[],
  from: number,
  /** Where the flags of earlier notes hang: a stroke there is a flag's tail. */
  flags: { x0: number; x1: number; y0: number; y1: number }[] = [],
  /** Marks already known for something else (notes, the line's signatures). */
  taken: ReadonlySet<number> = new Set(),
): { sign: Sign; box: { x0: number; x1: number; y0: number; y1: number } } | null {
  const left = head.x - head.width / 2;
  // A whole sign standing just before the head, at its height.
  let whole: { sign: Sign; mark: Mark } | null = null;
  for (const m of band.marks) {
    if (taken.has(m.id) || m.minX < from - 0.3 * sp) continue;
    const gap = left - m.maxX;
    if (gap < -0.3 * sp || gap > 1.05 * sp) continue;
    const cy = (m.minY + m.maxY) / 2;
    if (Math.abs(cy - head.y) > 1.25 * sp) continue;
    const sign = signOf(band, m, sp);
    if (sign && (!whole || m.maxX > whole.mark.maxX)) whole = { sign, mark: m };
  }
  if (whole) return { sign: whole.sign, box: { x0: whole.mark.minX - 1, x1: whole.mark.maxX + 1, y0: whole.mark.minY - 1, y1: whole.mark.maxY + 1 } };
  // Otherwise (the sign has run into the note, or has come apart): from its upright strokes.
  const near = Math.max(2, 0.1 * sp);
  const found = strokesIn(g, Math.max(from, left - 1.75 * sp), left - 0.03 * sp, head.y - 2.9 * sp, head.y + 2.2 * sp, 1.6 * sp, 3.4 * sp, 0.5 * sp)
    .filter((s) => !stems.some((t) => t.x >= (s.x0 ?? s.x) - near && t.x <= (s.x1 ?? s.x) + near && t.top <= s.bottom && t.bottom >= s.top))
    .filter((s) => !flags.some((f) => s.x >= f.x0 && s.x <= f.x1 && (s.top + s.bottom) / 2 >= f.y0 && (s.top + s.bottom) / 2 <= f.y1))
    // At the head's height: the stroke passes it, or (a flat's stem) ends at it.
    .filter((s) => s.top < head.y - 0.2 * sp && s.bottom > head.y - 0.45 * sp)
    .sort((a, b) => b.x - a.x);
  if (found.length === 0) return null;
  const box = (strokes: Stroke[]) => ({
    x0: Math.min(...strokes.map((s) => s.x)) - 0.45 * sp,
    x1: left - 0.05 * sp,
    y0: Math.min(...strokes.map((s) => s.top)) - 0.1 * sp,
    y1: Math.max(...strokes.map((s) => s.bottom)) + 0.1 * sp,
  });
  const b = found[0]!;
  const a = found.find((s) => b.x - s.x >= 0.22 * sp && b.x - s.x <= 0.85 * sp);
  if (a) {
    const natural = b.top - a.top + (b.bottom - a.bottom) > 0.15 * sp;
    return { sign: natural ? "natural" : "sharp", box: box([a, b]) };
  }
  // One stroke.
  const length = b.bottom - b.top;
  const some = Math.max(4, 0.03 * sp * sp);
  const l = b.x0 ?? b.x;
  const r = b.x1 ?? b.x;
  const right = Math.min(r + 0.6 * sp, left - 0.02 * sp);
  if (inkInBox(band, l - 0.34 * sp, l - 0.1 * sp, b.top + 0.2 * length, b.bottom - 0.2 * length) >= some) return { sign: "sharp", box: box([b]) };
  if (inkInBox(band, r + 0.12 * sp, right, b.top + 0.15 * length, b.top + 0.45 * length) >= some) return { sign: "natural", box: box([b]) };
  if (inkInBox(band, r + 0.12 * sp, right, b.top + 0.55 * length, b.bottom) >= some && left - b.x > 0.45 * sp) return { sign: "flat", box: box([b]) };
  return null;
}

/**
 * What stands at the start of a line: the clef, then the key signature, then perhaps a time
 * signature. Returns the flats or sharps counted and where the music starts.
 */
export function lineStart(
  g: Gray,
  band: Band,
  staff: Staff,
  hasClef: boolean,
  /** The marks that are notes: none of them is a clef. */
  headMarks: Set<number>,
  /** The page's key signature, once a line has shown it: a later line repeats it or leaves it out, no more. */
  expect: { type: "flats" | "sharps" | "none"; count: number } | null,
): {
  clef: "treble" | "bass" | null;
  signature: { type: "flats" | "sharps" | "none"; count: number };
  timeMarks: Mark[];
  musicFrom: number;
  used: number[];
} {
  const sp = staff.spacing;
  const none = { clef: null, signature: { type: "none" as const, count: 0 }, timeMarks: [], musicFrom: staff.left, used: [] };
  const top = lineY(staff, 0, staff.left + 2 * sp);
  const bottom = lineY(staff, 4, staff.left + 2 * sp);
  const mid = lineY(staff, 2, staff.left + 2 * sp);
  const early = band.marks
    .filter((m) => m.minX < staff.left + 16 * sp && m.maxX > staff.left - sp && m.maxY > top - 2.5 * sp && m.minY < bottom + 2.5 * sp)
    .sort((a, b) => a.minX - b.minX);

  // The clef: the first big mark that is not the bracket or the line joining the staves of a
  // system. A bass clef sits in the upper part of the staff with its two dots after; a treble
  // clef reaches above and below. (A notehead "found" inside one does not make it a note.)
  let clefMark: Mark | null = null;
  let bassClef = false;
  for (const m of early) {
    const s = shapeOf(m, sp);
    if (m.minX > staff.left + 5.5 * sp) break;
    if (s.h > 8.4 || s.w < 1.2) continue; // a bracket, a bar line
    const bassBuild = s.h >= 2.4 && s.h <= 4.4 && s.w >= 1.5 && s.w <= 3.6 && Math.abs(m.minY - top) < 0.8 * sp;
    const dots = early.filter((d) => {
      const ds = shapeOf(d, sp);
      return d !== m && ds.w <= 0.9 && ds.h <= 1.4 && d.minX > m.maxX - 0.5 * sp && d.minX < m.maxX + 1.2 * sp && ds.cy > top - 0.2 * sp && ds.cy < mid + 0.3 * sp;
    });
    if (bassBuild && dots.length >= 1) {
      clefMark = m;
      bassClef = true;
      break;
    }
    const trebleBuild = s.h >= 5.2 && s.w >= 1.6 && s.w <= 4.5 && m.minY < top - 0.3 * sp && m.maxY > bottom - 0.3 * sp;
    if (trebleBuild || (hasClef && !headMarks.has(m.id) && s.h >= 4 && s.w <= 4.5)) {
      clefMark = m;
      break;
    }
  }
  if (!clefMark && !hasClef) return none;
  const used: number[] = [];
  let x = staff.left + (hasClef ? 3.2 * sp : 0);
  let clef: "treble" | "bass" | null = hasClef ? "treble" : null;
  if (clefMark) {
    used.push(clefMark.id);
    x = clefMark.maxX;
    clef = bassClef ? "bass" : "treble";
    if (bassClef) {
      // The bass clef's two dots, either side of the second line from the top.
      for (const m of early) {
        const s = shapeOf(m, sp);
        if (m === clefMark || s.w > 0.9 || s.h > 1.4 || m.minX < clefMark.maxX - 0.5 * sp || m.minX > clefMark.maxX + 1.2 * sp) continue;
        if (s.cy > top - 0.2 * sp && s.cy < mid + 0.3 * sp) {
          used.push(m.id);
          x = Math.max(x, m.maxX);
        }
      }
    }
  }

  // A time signature: figures filling the upper and the lower half of the staff exactly (or one
  // sign, a C, filling the middle), within a few spaces of the clef.
  const timeMarks: Mark[] = [];
  for (const m of early) {
    if (used.includes(m.id) || headMarks.has(m.id) || m.minX < x || m.minX > x + 9.5 * sp) continue;
    const s = shapeOf(m, sp);
    const upperHalf = Math.abs(m.minY - top) < 0.45 * sp && Math.abs(m.maxY - mid) < 0.45 * sp;
    const lowerHalf = Math.abs(m.minY - mid) < 0.45 * sp && Math.abs(m.maxY - bottom) < 0.45 * sp;
    if ((upperHalf || lowerHalf) && s.w >= 0.7 && s.w <= 2.6 && s.fill > 0.3) timeMarks.push(m);
  }
  // (Both halves, one above the other, or it is something else that happens to be that size.)
  const paired = timeMarks.filter((m) => timeMarks.some((o) => o !== m && Math.abs((o.minX + o.maxX) / 2 - (m.minX + m.maxX) / 2) < 0.8 * sp));
  timeMarks.length = 0;
  timeMarks.push(...paired);
  // Or run together and taller than the staff, as hand-drawn figures are.
  if (timeMarks.length === 0) {
    const joined = early.find((m) => {
      if (used.includes(m.id) || headMarks.has(m.id) || m.minX < x || m.minX > x + 9.5 * sp) return false;
      const s = shapeOf(m, sp);
      return s.h >= 4.6 && s.h <= 8.6 && s.w >= 1.5 && s.w <= 3.4 && s.fill > 0.15 && s.fill < 0.68 && Math.abs(s.cy - mid) < 0.9 * sp;
    });
    if (joined) timeMarks.push(joined);
  }
  // Hand-drawn figures are bigger than their half of the staff: two big marks, one over the other,
  // the upper one centred in or above the upper half and the lower one in or below the lower half.
  if (timeMarks.length === 0) {
    const figures = early.filter((m) => {
      if (used.includes(m.id) || headMarks.has(m.id) || m.minX < x || m.minX > x + 9.5 * sp) return false;
      const s = shapeOf(m, sp);
      return s.h >= 1.6 && s.h <= 4.6 && s.w >= 0.8 && s.w <= 3.2 && s.fill > 0.18 && s.fill < 0.6;
    });
    for (const a of figures) {
      const b = figures.find((o) => {
        if (o === a || Math.abs((o.minX + o.maxX) / 2 - (a.minX + a.maxX) / 2) > 0.8 * sp) return false;
        const ay = (a.minY + a.maxY) / 2;
        const by = (o.minY + o.maxY) / 2;
        return ay < mid - 0.3 * sp && ay > top - 1.4 * sp && by > mid + 0.3 * sp && by < bottom + 1.4 * sp && o.minY > ay;
      });
      if (b) {
        timeMarks.push(a, b);
        break;
      }
    }
  }
  // Or the two figures run together into one mark as tall as the staff (too wide to be a bar line).
  if (timeMarks.length === 0) {
    for (const m of early) {
      if (used.includes(m.id) || headMarks.has(m.id) || m.minX < x || m.minX > x + 9.5 * sp) continue;
      const s = shapeOf(m, sp);
      if (Math.abs(m.minY - top) < 0.45 * sp && Math.abs(m.maxY - bottom) < 0.45 * sp && s.w >= 0.9 && s.w <= 2.8 && s.fill > 0.3) {
        timeMarks.push(m);
        break;
      }
    }
  }
  for (const m of timeMarks) used.push(m.id);

  // The key signature: flats or sharps in a row straight after the clef, read from their upright
  // strokes (a flat has one, a sharp two close together). It ends at the time signature, at the
  // first note, or at the first wide gap (a sign after that belongs to the first note).
  const firstHead = Math.min(...[...headMarks].map((id) => band.marks[id]!.minX).filter((hx) => hx > x), Infinity);
  const until = Math.min(firstHead - 0.2 * sp, ...timeMarks.map((m) => m.minX - 0.1 * sp), x + 9 * sp);
  const strokes = strokesIn(g, x + 0.05 * sp, until, top - 1.5 * sp, bottom + 1.5 * sp, 1.6 * sp, 3.4 * sp, 0.5 * sp);
  const row: Stroke[] = [];
  let at = x;
  // (A sign beyond what the page's signature holds stands in front of the line's first note.)
  const most = expect ? (expect.type === "sharps" ? expect.count * 2 : expect.type === "flats" ? expect.count : 0) : Infinity;
  for (const st of strokes) {
    if (row.length >= most || st.x - at > (row.length ? 1.25 : 1.6) * sp) break;
    row.push(st);
    at = st.x;
  }
  let type: "flats" | "sharps" | "none" = "none";
  let count = 0;
  // The same from whole marks, which a hand-drawn sign (its strokes not upright) needs.
  const whole: { m: Mark; sign: Sign }[] = [];
  {
    let last = x;
    for (const m of early) {
      if (used.includes(m.id) || headMarks.has(m.id) || m.minX < x - 0.2 * sp || m.maxX > until + 0.3 * sp) continue;
      const sign = signOf(band, m, sp);
      if (!sign || sign === "natural") continue;
      if (m.minX - last > 1.7 * sp || (whole.length && whole[0]!.sign !== sign)) break;
      if (expect && whole.length >= expect.count) break;
      whole.push({ m, sign });
      last = m.maxX;
    }
  }
  const strokeCount = row.length === 0 ? 0 : row.slice(1).filter((st, k) => (st.x - row[k]!.x) / sp < 0.72).length >= row.length - 1.5 && row.length > 1 ? Math.round(row.length / 2) : row.length;
  if (whole.length && whole.length >= strokeCount) {
    type = whole[0]!.sign === "flat" ? "flats" : "sharps";
    count = whole.length;
    x = Math.max(x, whole[whole.length - 1]!.m.maxX + 0.2 * sp);
    for (const w of whole) used.push(w.m.id);
  } else if (row.length) {
    const gaps = row.slice(1).map((st, k) => (st.x - row[k]!.x) / sp);
    // Sharps: strokes in pairs (a little under half a space apart). Flats: one stroke each, about a space apart.
    // (Neighbouring sharps overlap, so all their strokes are close; what tells is that no gap is a whole space.)
    const close = gaps.filter((v) => v < 0.72).length;
    if (close > 0 && close >= gaps.length - 0.5) {
      type = "sharps";
      count = Math.round(row.length / 2);
    } else {
      type = "flats";
      count = row.length;
    }
    x = Math.max(x, row[row.length - 1]!.x + 0.75 * sp);
    // The marks the signature is made of are spoken for.
    for (const m of early) {
      const cx = (m.minX + m.maxX) / 2;
      if (!used.includes(m.id) && !headMarks.has(m.id) && cx > row[0]!.x - 0.6 * sp && cx < x + 0.1 * sp) used.push(m.id);
    }
  }
  if (timeMarks.length) x = Math.max(x, ...timeMarks.map((m) => m.maxX));
  return { clef, signature: { type: count ? type : "none", count }, timeMarks, musicFrom: x + 0.35 * sp, used };
}
