/**
 * Finding the staves on a lead-sheet page with plain image processing, so each
 * line of music can be sent to Claude as its own enlarged close-up.
 *
 * Vision models are good at reading chord symbols but poor at judging which of
 * five identical staff lines a notehead sits on. Two things fix most of that:
 *   1. resolution: one system per image instead of a whole page, and
 *   2. colour: each staff line is tinted a different colour, so "on the blue
 *      line" or "between green and blue" replaces counting lines.
 */

export interface Gray {
  /** Luminance 0..255, row-major. */
  lum: Uint8Array;
  w: number;
  h: number;
  /** A pixel is ink when `dark[i] === 1`. */
  dark: Uint8Array;
}

export interface StaffLine {
  /** Top row of the line and its thickness in rows. */
  y: number;
  thickness: number;
}

/** A vertical slice of a staff. Lines are located per slice, so tilted or curled pages still work. */
export interface StaffBand {
  x0: number;
  x1: number;
  /** The five lines, top line first. */
  lines: StaffLine[];
  /** False when this slice's lines were copied from a neighbour because they couldn't be seen here. */
  measured: boolean;
}

export interface Staff {
  bands: StaffBand[];
  top: number;
  bottom: number;
  /** Distance between neighbouring lines. */
  spacing: number;
  /** Horizontal extent of the staff. */
  left: number;
  right: number;
}

/** Staff-line colours, bottom line to top line (E4 G4 B4 D5 F5 in treble clef). */
export const LINE_COLOURS: { name: string; rgb: [number, number, number] }[] = [
  { name: "red", rgb: [225, 0, 0] },
  { name: "orange", rgb: [240, 125, 0] },
  { name: "green", rgb: [0, 160, 0] },
  { name: "blue", rgb: [0, 80, 255] },
  { name: "purple", rgb: [165, 0, 210] },
];

/**
 * Separate ink from paper. `sensitivity` is how much darker than the paper a pixel
 * must be, as a fraction of the paper-to-ink range: 0.22 suits crisp print; a
 * lower value also catches faint, thin or grey lines.
 */
export function toGray(data: Uint8ClampedArray, w: number, h: number, sensitivity = 0.22): Gray {
  const lum = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const v = Math.round((data[p]! * 299 + data[p + 1]! * 587 + data[p + 2]! * 114) / 1000);
    lum[i] = v;
    hist[v]!++;
  }
  // Paper and ink levels from the brightness histogram (5th and 95th percentiles).
  const level = (fraction: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v]!;
      if (acc >= lum.length * fraction) return v;
    }
    return 255;
  };
  const lo = level(0.02);
  const hi = level(0.9);
  const median = level(0.5);
  // Most of a page is background: if the median sits with the dark end, it's light ink on a dark page.
  const darkPage = median - lo < hi - median;
  const paper = darkPage ? lo : hi;
  const inkLevel = darkPage ? hi : lo;
  const threshold = paper + (inkLevel - paper) * sensitivity;
  const dark = new Uint8Array(w * h);
  if (Math.abs(inkLevel - paper) >= 40) {
    for (let i = 0; i < lum.length; i++) dark[i] = (darkPage ? lum[i]! > threshold : lum[i]! < threshold) ? 1 : 0;
  }
  return { lum, w, h, dark };
}

const BANDS = 10;

/** Five evenly spaced thin lines within one vertical slice of the page. */
function stavesInBand(g: Gray, x0: number, x1: number): StaffLine[][] {
  const width = x1 - x0;
  const lines: StaffLine[] = [];
  let cur: StaffLine | null = null;
  for (let y = 0; y < g.h; y++) {
    let ink = 0;
    const row = y * g.w;
    for (let x = x0; x < x1; x++) ink += g.dark[row + x]!;
    if (ink >= width * 0.6) {
      if (cur && y <= cur.y + cur.thickness) cur.thickness = y - cur.y + 1;
      else {
        cur = { y, thickness: 1 };
        lines.push(cur);
      }
    }
  }
  const centre = (l: StaffLine) => l.y + (l.thickness - 1) / 2;
  const out: StaffLine[][] = [];
  let i = 0;
  while (i + 4 < lines.length) {
    const five = lines.slice(i, i + 5);
    const gaps = [1, 2, 3, 4].map((k) => centre(five[k]!) - centre(five[k - 1]!));
    const mean = gaps.reduce((a, b) => a + b, 0) / 4;
    const even = mean >= 5 && gaps.every((d) => Math.abs(d - mean) <= Math.max(1.6, mean * 0.2));
    const thin = five.every((l) => l.thickness <= Math.max(4, mean * 0.5));
    if (even && thin) {
      out.push(five);
      i += 5;
    } else i++;
  }
  return out;
}

/**
 * Find five-line staves. Lines are found slice by slice across the page and then
 * joined, so a staff that tilts or bows by a few pixels is still followed.
 */
export function findStaves(g: Gray): Staff[] {
  const bandW = g.w / BANDS;
  const perBand = Array.from({ length: BANDS }, (_, b) => stavesInBand(g, Math.round(b * bandW), Math.round((b + 1) * bandW)));

  // Join slices into staves, left to right, by vertical position.
  const chains: { byBand: (StaffLine[] | undefined)[]; lastTop: number; spacing: number }[] = [];
  perBand.forEach((found, b) => {
    for (const lines of found) {
      const top = lines[0]!.y;
      const spacing = (lines[4]!.y - top) / 4;
      const chain = chains.find((c) => c.byBand[b] === undefined && Math.abs(c.lastTop - top) <= c.spacing * 0.7);
      if (chain) {
        chain.byBand[b] = lines;
        chain.lastTop = top;
      } else {
        const byBand: (StaffLine[] | undefined)[] = new Array(BANDS).fill(undefined);
        byBand[b] = lines;
        chains.push({ byBand, lastTop: top, spacing });
      }
    }
  });

  let staves: Staff[] = [];
  for (const c of chains) {
    const present = c.byBand.map((l, b) => (l ? b : -1)).filter((b) => b >= 0);
    if (present.length < 3) continue; // too little of a staff: probably not one
    const first = present[0]!;
    const last = present[present.length - 1]!;
    const bands: StaffBand[] = [];
    for (let b = first; b <= last; b++) {
      // A slice crowded with notes can hide its lines: borrow them from the nearest slice that has them.
      const src = c.byBand[b] ?? c.byBand[present.reduce((a, p) => (Math.abs(p - b) < Math.abs(a - b) ? p : a))]!;
      bands.push({
        x0: Math.round(b * bandW),
        x1: Math.round((b + 1) * bandW),
        lines: src.map((l) => ({ ...l })),
        measured: c.byBand[b] !== undefined,
      });
    }
    const tops = bands.map((bd) => bd.lines[0]!.y);
    const bottoms = bands.map((bd) => bd.lines[4]!.y + bd.lines[4]!.thickness - 1);
    const spacing = bands.reduce((a, bd) => a + (bd.lines[4]!.y - bd.lines[0]!.y) / 4, 0) / bands.length;
    const firstBand = bands[0]!;
    const lastBand = bands[bands.length - 1]!;
    const staff: Staff = { bands, top: Math.min(...tops), bottom: Math.max(...bottoms), spacing, left: firstBand.x0, right: lastBand.x1 - 1 };
    // Find where the staff really starts and ends by walking outward along its lines:
    // it may stop inside the outer slice, or run on past it into a slice it only partly covers.
    const linesAt = (x: number) => {
      let n = 0;
      for (let k = 0; k < 5; k++) if (inkNear(g, x, Math.round(lineY(staff, k, x)))) n++;
      return n >= 3;
    };
    const walk = (from: number, dir: -1 | 1): number => {
      let lastGood = from;
      let gap = 0;
      for (let x = from; x >= 0 && x < g.w && gap <= spacing * 0.6; x += dir) {
        if (linesAt(x)) {
          lastGood = x;
          gap = 0;
        } else gap++;
      }
      return lastGood;
    };
    staff.left = walk((firstBand.x0 + firstBand.x1) >> 1, -1);
    staff.right = walk((lastBand.x0 + lastBand.x1) >> 1, 1);
    staves.push(staff);
  }
  staves.sort((a, b) => a.top - b.top);
  // Staves on one page share a size; drop outliers (e.g. a table rule that happened to fit).
  if (staves.length >= 3) {
    const sorted = staves.map((s) => s.spacing).sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1]!;
    staves = staves.filter((s) => Math.abs(s.spacing - median) <= median * 0.25);
  }
  return staves;
}

function inkNear(g: Gray, x: number, y: number): boolean {
  for (let dy = -2; dy <= 2; dy++) {
    const yy = y + dy;
    if (yy >= 0 && yy < g.h && g.dark[yy * g.w + x]) return true;
  }
  return false;
}

/**
 * The vertical centre of staff line `k` (0 = top line) at horizontal position `x`.
 * Interpolated between the slices where the line was actually measured, so it
 * follows a tilted or gently curved staff to a fraction of a pixel.
 */
export function lineY(staff: Staff, k: number, x: number): number {
  const pts = staff.bands
    .filter((b) => b.measured)
    .map((b) => ({ x: (b.x0 + b.x1) / 2, y: b.lines[k]!.y + (b.lines[k]!.thickness - 1) / 2 }));
  if (pts.length === 0) {
    const b = staff.bands[0]!;
    return b.lines[k]!.y + (b.lines[k]!.thickness - 1) / 2;
  }
  if (pts.length === 1) return pts[0]!.y;
  // Find the segment containing x (or the nearest one, to extrapolate at the ends).
  let i = 0;
  while (i < pts.length - 2 && x > pts[i + 1]!.x) i++;
  const a = pts[i]!;
  const b = pts[i + 1]!;
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

/** Staff spacing (distance between neighbouring lines) at position `x`. */
export function spacingAt(staff: Staff, x: number): number {
  return (lineY(staff, 4, x) - lineY(staff, 0, x)) / 4;
}

/** Typical thickness of this staff's lines in pixels, measured column by column. */
export function lineThickness(g: Gray, staff: Staff): number {
  const runs: number[] = [];
  const step = Math.max(3, Math.round((staff.right - staff.left) / 160));
  for (let x = staff.left + step; x < staff.right; x += step) {
    for (let k = 0; k < 5; k++) {
      const y0 = Math.round(lineY(staff, k, x));
      let y = -1;
      for (const dy of [0, -1, 1, -2, 2]) {
        const yy = y0 + dy;
        if (yy >= 0 && yy < g.h && g.dark[yy * g.w + x]) {
          y = yy;
          break;
        }
      }
      if (y < 0) continue;
      let a = y;
      while (a > 0 && g.dark[(a - 1) * g.w + x]) a--;
      let b = y;
      while (b < g.h - 1 && g.dark[(b + 1) * g.w + x]) b++;
      if (b - a + 1 <= staff.spacing * 0.45) runs.push(b - a + 1);
    }
  }
  if (runs.length === 0) return Math.max(1, staff.spacing * 0.12);
  runs.sort((p, q) => p - q);
  return runs[runs.length >> 1]!;
}

/** Columns where ink spans the whole staff height: bar lines. Returned as centre x positions. */
export function findBarlines(g: Gray, staff: Staff): number[] {
  return barlineStrokes(g, staff).map((b) => b.x);
}

/** Bar lines with how thick each is drawn, in pixels (the two strokes of a double bar count as one). */
export function barlineStrokes(g: Gray, staff: Staff): { x: number; width: number }[] {
  const out: { x: number; width: number }[] = [];
  let runStart = -1;
  for (let x = staff.left; x <= staff.right + 1; x++) {
    let full = false;
    if (x <= staff.right) {
      const top = Math.round(lineY(staff, 0, x));
      const bottom = Math.round(lineY(staff, 4, x));
      let ink = 0;
      for (let y = top; y <= bottom; y++) ink += g.dark[y * g.w + x]!;
      // A bar line fills the staff from top line to bottom line and stops there; a stem
      // carries on past one of them. (Unbroken ink only: a tie crossing nearby doesn't count.)
      const beyond = Math.round(staff.spacing * 0.55);
      const runsOn = (from: number, dir: -1 | 1) => {
        for (let i = 1; i <= beyond; i++) {
          const y = from + dir * i;
          if (y < 0 || y >= g.h || !g.dark[y * g.w + x]) return false;
        }
        return true;
      };
      const pokesOut = runsOn(top, -1) || runsOn(bottom, 1);
      full = ink >= (bottom - top + 1) * 0.94 && !pokesOut;
    }
    if (full && runStart < 0) runStart = x;
    if (!full && runStart >= 0) {
      // Bar lines are thin; a wide block is a beam or a filled notehead.
      if (x - runStart <= staff.spacing * 1.2) out.push({ x: Math.round((runStart + x - 1) / 2), width: x - runStart });
      runStart = -1;
    }
  }
  // Merge the two strokes of a double bar.
  return out.filter((b, k) => k === 0 || b.x - out[k - 1]!.x > staff.spacing * 1.5);
}

/**
 * Tint each staff line its own colour, in place, in an RGBA buffer. Only ink that
 * is plainly "line" gets recoloured: a short vertical run of ink at the line's
 * height. Where a notehead, stem, beam or bar line crosses, the run is tall, and
 * it is left black.
 */
export function colourStaffLines(rgba: Uint8ClampedArray, g: Gray, staff: Staff): void {
  const thickness = lineThickness(g, staff);
  const maxRun = Math.max(thickness + 2, Math.round(staff.spacing * 0.34));
  const reach = 2;
  for (let k = 0; k < 5; k++) {
    const { rgb } = LINE_COLOURS[4 - k]!; // k = 0 is the top line (F5)
    for (let x = staff.left; x <= staff.right; x++) {
      const yc = lineY(staff, k, x);
      const lo = Math.max(0, Math.round(yc - thickness / 2) - reach);
      const hi = Math.min(g.h - 1, Math.round(yc + thickness / 2) + reach);
      let y = lo;
      while (y <= hi) {
        if (!g.dark[y * g.w + x]) {
          y++;
          continue;
        }
        // Measure the whole vertical run of ink through this pixel.
        let a = y;
        while (a > 0 && g.dark[(a - 1) * g.w + x]) a--;
        let b = y;
        while (b < g.h - 1 && g.dark[(b + 1) * g.w + x]) b++;
        if (b - a + 1 <= maxRun) {
          for (let yy = a; yy <= b; yy++) {
            const p = (yy * g.w + x) * 4;
            rgba[p] = rgb[0];
            rgba[p + 1] = rgb[1];
            rgba[p + 2] = rgb[2];
          }
        }
        y = b + 1;
      }
    }
  }
}

export interface SystemCrop {
  /** Vertical extent of the crop on the page. */
  y0: number;
  y1: number;
  /** Where to cut the line in two (a bar line near the middle), or null to keep it whole. */
  splitX: number | null;
  staff: Staff;
}

/** Work out the close-up for each staff: its chord symbols above, ledger notes below. */
export function planSystems(g: Gray, staves: Staff[]): SystemCrop[] {
  return staves.map((staff, i) => {
    const s = staff.spacing;
    const prev = staves[i - 1];
    const next = staves[i + 1];
    // Chord symbols sit above the staff; don't reach up into the previous staff's ledger area more than needed.
    const y0 = Math.max(0, prev ? Math.max(prev.bottom + s * 2.2, staff.top - s * 9) : staff.top - s * 9);
    const y1 = Math.min(g.h, next ? Math.min(staff.bottom + s * 4.6, next.top - s * 3.2) : staff.bottom + s * 5);
    const bars = findBarlines(g, staff);
    const mid = (staff.left + staff.right) / 2;
    const width = staff.right - staff.left;
    const inner = bars.filter((x) => x > staff.left + width * 0.25 && x < staff.right - width * 0.25);
    const splitX = inner.length ? inner.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a)) : null;
    return { y0: Math.round(y0), y1: Math.round(Math.max(y1, staff.bottom + s * 3)), splitX, staff };
  });
}
