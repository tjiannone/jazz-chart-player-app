import type { MeasuredLine, MeasuredNote } from "@jcp/core";
import { barlineStrokes, findBarlines, lineThickness, lineY, spacingAt, type Gray, type Staff } from "./staves";

/**
 * Measuring noteheads with image processing.
 *
 * Which line or space a notehead sits on is geometry, and code measures it to a
 * fraction of a pixel, where a vision model is routinely a step out. So the app
 * finds the noteheads itself:
 *   - filled heads (quarters and shorter) are the only blobs of ink thick enough
 *     to survive eroding away everything thinner than about half a staff space;
 *   - hollow heads (halves, wholes) are small pockets of paper enclosed by ink;
 *   - each head's height is read against the staff lines at that exact spot,
 *     following any tilt, and ledger lines settle notes outside the staff.
 * The model still reads rhythm, accidentals, ties and chords; its own rough idea
 * of each pitch is only used to pair its notes with these measurements.
 *
 * Detection runs at two ink thresholds and the results are combined, because no
 * single threshold is right everywhere: a strict one keeps the small pocket of
 * a hollow head open, a lenient one keeps its thin outline closed.
 */

export interface Notehead {
  /** Centre on the page, in pixels. */
  x: number;
  y: number;
  /** Diatonic steps above the bottom staff line (0 = bottom line, 1 = first space, -2 = first ledger line below). */
  step: number;
  /** Measured position minus `step`, in steps: near 0 is a clean reading, near ±0.5 sits between two. */
  residual: number;
  hollow: boolean;
  stem: boolean;
  /** Approximate outer width of the head in pixels. */
  width: number;
  /** Upright strokes found just in front of the head that belong to no stem or bar line:
   *  the mark of an accidental (a flat has one, a sharp or natural two). 0 when there is none. */
  sign: number;
}

interface Blob {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  count: number;
  sumX: number;
  sumY: number;
}

/** Label connected regions of `mask` (non-zero = member). `eight`: diagonal neighbours connect too. */
function components(mask: Uint8Array, w: number, h: number, eight: boolean): Blob[] {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const out: Blob[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    const blob: Blob = { minX: w, maxX: 0, minY: h, maxY: 0, count: 0, sumX: 0, sumY: 0 };
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const i = stack[--top]!;
      const x = i % w;
      const y = (i - x) / w;
      blob.count++;
      blob.sumX += x;
      blob.sumY += y;
      if (x < blob.minX) blob.minX = x;
      if (x > blob.maxX) blob.maxX = x;
      if (y < blob.minY) blob.minY = y;
      if (y > blob.maxY) blob.maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (!eight && dx !== 0 && dy !== 0)) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (mask[j] && !seen[j]) {
            seen[j] = 1;
            stack[top++] = j;
          }
        }
      }
    }
    out.push(blob);
  }
  return out;
}

interface Candidate {
  x: number;
  y: number;
  width: number;
  hollow: boolean;
}

/** Head candidates on one staff at one ink threshold: solid blobs and enclosed pockets. */
function candidates(g: Gray, staff: Staff): Candidate[] {
  const sp = staff.spacing;
  const t = lineThickness(g, staff);
  const x0 = Math.max(0, staff.left - Math.round(sp));
  const x1 = Math.min(g.w - 1, staff.right + Math.round(sp));
  const y0 = Math.max(0, Math.floor(staff.top - 4.8 * sp));
  const y1 = Math.min(g.h - 1, Math.ceil(staff.bottom + 4.8 * sp));
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  if (W < 8 || H < 8) return [];

  const ink = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const src = (y0 + y) * g.w + x0;
    for (let x = 0; x < W; x++) ink[y * W + x] = g.dark[src + x]!;
  }
  const dark = (px: number, py: number) => px >= 0 && py >= 0 && px < g.w && py < g.h && g.dark[py * g.w + px] === 1;

  // --- filled heads: ink thick enough to survive erosion -------------------
  // Chamfer distance transform (3 per straight step, 4 per diagonal).
  const BIG = 60000;
  const dist = new Uint16Array(W * H);
  for (let i = 0; i < W * H; i++) dist[i] = ink[i] ? BIG : 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let d = dist[i]!;
      if (d === 0) continue;
      if (x === 0 || y === 0 || x === W - 1) d = Math.min(d, 3);
      else d = Math.min(d, dist[i - 1]! + 3, dist[i - W]! + 3, dist[i - W - 1]! + 4, dist[i - W + 1]! + 4);
      dist[i] = d;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let d = dist[i]!;
      if (d === 0) continue;
      if (x === W - 1 || y === H - 1 || x === 0) d = Math.min(d, 3);
      else d = Math.min(d, dist[i + 1]! + 3, dist[i + W]! + 3, dist[i + W + 1]! + 4, dist[i + W - 1]! + 4);
      dist[i] = d;
    }
  }
  // Erosion radius. Beams are half a space thick, so anything that survives 0.28 of a
  // space on every side is thicker than a beam, a line, a stem or a text stroke.
  const r = 0.28 * sp;
  const core = new Uint8Array(W * H);
  const limit = r * 3;
  for (let i = 0; i < W * H; i++) core[i] = dist[i]! >= limit ? 1 : 0;

  const filled: Candidate[] = [];
  for (const b of components(core, W, H, true)) {
    const outerW = b.maxX - b.minX + 2 * r;
    const outerH = b.maxY - b.minY + 2 * r;
    if (outerW < 0.75 * sp || outerW > 2.1 * sp) continue;
    if (outerH < 0.55 * sp || outerH > 1.45 * sp) continue;
    if (outerW < outerH * 0.85) continue;
    // A solid head leaves a sizeable core. A sliver is just a thick spot in something else
    // (the wall of a hollow head, a blot where a stem meets a line)...
    if (b.count < 0.04 * sp * sp) continue;
    // ...and that core is a small oval, not the hairline left where a beam meets a stem.
    if (b.maxY - b.minY + 1 < 0.12 * sp) continue;
    filled.push({ x: x0 + b.sumX / b.count, y: y0 + b.sumY / b.count, width: outerW, hollow: false });
  }

  // --- hollow heads: small pockets of paper enclosed by ink -----------------
  // Flood the paper from the edges; whatever paper is left is enclosed.
  const outside = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  let top = 0;
  const seed = (i: number) => {
    if (!ink[i] && !outside[i]) {
      outside[i] = 1;
      stack[top++] = i;
    }
  };
  for (let x = 0; x < W; x++) {
    seed(x);
    seed((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    seed(y * W);
    seed(y * W + W - 1);
  }
  while (top > 0) {
    const i = stack[--top]!;
    const x = i % W;
    if (x > 0) seed(i - 1);
    if (x < W - 1) seed(i + 1);
    if (i >= W) seed(i - W);
    if (i < W * (H - 1)) seed(i + W);
  }
  const pocket = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) pocket[i] = !ink[i] && !outside[i] ? 1 : 0;

  interface Hole {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    count: number;
    /** Set when two half-pockets were joined across a line: the line's row is the head's centre. */
    splitY?: number;
  }
  const holes: Hole[] = [];
  for (const b of components(pocket, W, H, false)) {
    const w = b.maxX - b.minX + 1;
    const h = b.maxY - b.minY + 1;
    if (w < 0.3 * sp || w > 1.7 * sp || h < 0.1 * sp || h > 1.02 * sp) continue;
    if (b.count < Math.max(4, 0.03 * sp * sp)) continue;
    // A box between two staff lines, closed off by stems, bar lines or other notes, is not a head.
    if (h >= 0.9 * (sp - t) && b.count / (w * h) >= 0.86) continue;
    // Nor is any other square-cornered gap (between two stems under a beam, say):
    // the inside of a head is a slanted oval and never fills its bounding box.
    if (b.count / (w * h) >= 0.9) continue;
    // A gap that reaches from one staff line to the next and is flat along both of them is
    // paper boxed in by neighbouring symbols (a flag and a rest, say). The inside of a head
    // is rounded: its top and bottom rows are short.
    if (h >= 0.85 * (sp - t)) {
      let topRow = 0;
      let bottomRow = 0;
      for (let x = b.minX; x <= b.maxX; x++) {
        topRow += pocket[b.minY * W + x]!;
        bottomRow += pocket[b.maxY * W + x]!;
      }
      if (topRow >= 0.55 * w && bottomRow >= 0.55 * w) continue;
    }
    holes.push({ minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY, count: b.count });
  }
  // A staff or ledger line through a hollow head cuts its pocket in two: join the halves.
  holes.sort((a, b) => a.minY - b.minY);
  const used = new Set<number>();
  const joined: Hole[] = [];
  for (let i = 0; i < holes.length; i++) {
    if (used.has(i)) continue;
    let cur = holes[i]!;
    for (let j = i + 1; j < holes.length; j++) {
      if (used.has(j)) continue;
      const o = holes[j]!;
      const gap = o.minY - cur.maxY - 1;
      if (gap < 0 || gap > Math.max(t + 3, 0.4 * sp)) continue;
      // Heads are slanted, so the two halves are offset sideways: a modest overlap is enough.
      const overlap = Math.min(cur.maxX, o.maxX) - Math.max(cur.minX, o.minX) + 1;
      if (overlap < 0.3 * Math.min(cur.maxX - cur.minX + 1, o.maxX - o.minX + 1)) continue;
      used.add(j);
      cur = {
        minX: Math.min(cur.minX, o.minX),
        maxX: Math.max(cur.maxX, o.maxX),
        minY: cur.minY,
        maxY: o.maxY,
        count: cur.count + o.count,
        splitY: cur.maxY + (gap + 1) / 2,
      };
      break;
    }
    joined.push(cur);
  }

  const hollow: Candidate[] = [];
  for (const hole of joined) {
    const w = hole.maxX - hole.minX + 1;
    const h = hole.maxY - hole.minY + 1;
    if (w < 0.62 * sp || h < 0.25 * sp || h > 1.0 * sp) continue;
    if (w / h < 0.85 || w / h > 2.8) continue;
    // A head's stem starts at the head: on the left it only goes down, on the right only up.
    // A long line that runs past the pocket the other way is a neighbouring stem, and the
    // pocket is the gap beside a flag or between beamed stems.
    const longRun = (px: number): [number, number] | null => {
      for (let py = y0 + hole.minY; py <= y0 + hole.maxY; py++) {
        if (!dark(px, py)) continue;
        let a = py;
        while (dark(px, a - 1)) a--;
        let b = py;
        while (dark(px, b + 1)) b++;
        if (b - a + 1 >= 1.8 * sp) return [a, b];
      }
      return null;
    };
    let neighbourStem = false;
    for (let d = 1; d <= Math.round(0.55 * sp) && !neighbourStem; d++) {
      const lx = x0 + hole.minX - d;
      const left = longRun(lx);
      if (left) {
        // Runs well above the pocket: a stem coming down from somewhere else.
        if (left[0] < y0 + hole.minY - 0.8 * sp) neighbourStem = true;
        // Runs down to a solid head: that head's stem, with this pocket beside its flag or beam.
        else if (filled.some((f) => Math.abs(f.y - left[1]) < 0.9 * sp && f.x > lx - 1.8 * sp && f.x < lx + 0.5 * sp)) neighbourStem = true;
      }
      const right = longRun(x0 + hole.maxX + d);
      if (right && right[1] > y0 + hole.maxY + 0.8 * sp) neighbourStem = true;
    }
    if (neighbourStem) continue;
    hollow.push({
      x: x0 + (hole.minX + hole.maxX) / 2,
      y: y0 + (hole.splitY ?? (hole.minY + hole.maxY) / 2),
      width: w + 0.45 * sp,
      hollow: true,
    });
  }
  return [...filled, ...hollow];
}

/**
 * Find and measure the noteheads on one staff. `strict` and `lenient` are the
 * same page at two ink thresholds (see the note at the top of this file).
 */
export function findNoteheads(strict: Gray, lenient: Gray, staff: Staff): Notehead[] {
  const sp = staff.spacing;
  const near = (a: Candidate, b: Candidate, d: number) => Math.abs(a.x - b.x) < d * sp && Math.abs(a.y - b.y) < d * sp;

  // Within one pass, a pocket right beside a solid head is a gap next to it (under a beam,
  // against a stem), not another note.
  const tidy = (cs: Candidate[]) => cs.filter((c) => !c.hollow || !cs.some((f) => !f.hollow && near(f, c, 0.9)));
  // The strict pass is trusted first: what it sees as hollow is hollow even if the lenient
  // pass, with its thicker ink, sees the same head as solid. The lenient pass then adds
  // whatever the strict one lost (faint heads, outlines too thin to stay closed).
  const picked = tidy(candidates(strict, staff));
  for (const c of tidy(candidates(lenient, staff))) {
    if (!picked.some((p) => near(p, c, 0.9))) picked.push(c);
  }

  // Stems, ledger lines and positions are read from the lenient image, where thin lines are intact.
  const g = lenient;
  const dark = (px: number, py: number) => px >= 0 && py >= 0 && px < g.w && py < g.h && g.dark[py * g.w + px] === 1;
  const vRun = (px: number, py: number): number => {
    if (!dark(px, py)) return 0;
    let a = py;
    while (dark(px, a - 1)) a--;
    let b = py;
    while (dark(px, b + 1)) b++;
    return b - a + 1;
  };

  const darkStrict = (px: number, py: number) => px >= 0 && py >= 0 && px < strict.w && py < strict.h && strict.dark[py * strict.w + px] === 1;
  const vRunStrict = (px: number, py: number): number => {
    if (!darkStrict(px, py)) return 0;
    let a = py;
    while (darkStrict(px, a - 1)) a--;
    let b = py;
    while (darkStrict(px, b + 1)) b++;
    return b - a + 1;
  };

  const out: Notehead[] = [];
  for (const c of picked) {
    const spL = spacingAt(staff, c.x);
    const yBottom = lineY(staff, 4, c.x);
    const yTop = lineY(staff, 0, c.x);
    const half = c.width / 2;

    // A stem: a long thin vertical line at the head's left or right edge.
    let stem = false;
    const cyR = Math.round(c.y);
    for (const side of [-1, 1]) {
      for (let dx = -0.35 * spL; dx <= 0.3 * spL && !stem; dx++) {
        const px = Math.round(c.x + side * (half + dx));
        for (let dy = -Math.round(0.5 * spL); dy <= Math.round(0.5 * spL); dy += 2) {
          if (vRun(px, cyR + dy) >= 1.8 * spL) {
            stem = true;
            break;
          }
        }
      }
    }
    // Filled heads always have stems; a thick blob without one is something else (text, a dot, a blot).
    if (!c.hollow && !stem) continue;
    if (!c.hollow) {
      // How tall is the ink through the middle of the blob? A head is most of a staff space.
      // Much taller, and it is a thick spot on a rest or on a stem; much flatter, and it is
      // the end of a beam (beams are only half a space thick).
      let through = 0;
      for (const dx of [0, -1, 1]) through = Math.max(through, vRunStrict(Math.round(c.x) + dx, cyR));
      if (through >= 1.6 * spL || through < 0.68 * spL) continue;
    }

    /** Does a stem at the head's edge run on into the staff (for a head lying outside it)? */
    const stemReachesStaff = (below: boolean): boolean => {
      for (const side of [-1, 1]) {
        for (let dx = -0.35 * spL; dx <= 0.3 * spL; dx++) {
          const px = Math.round(c.x + side * (half + dx));
          for (let dy = -Math.round(0.5 * spL); dy <= Math.round(0.5 * spL); dy += 2) {
            const py = cyR + dy;
            if (!dark(px, py)) continue;
            let a = py;
            while (dark(px, a - 1)) a--;
            let b = py;
            while (dark(px, b + 1)) b++;
            if (b - a + 1 < 1.8 * spL) continue;
            if (below ? a <= yBottom + 0.3 * spL : b >= yTop - 0.3 * spL) return true;
          }
        }
      }
      return false;
    };

    /** Is there a ledger line at height yL: thin ink sticking out past both sides of the head? */
    const ledgerRow = (yL: number): number | null => {
      const xl = Math.round(c.x - half - 0.22 * spL);
      const xr = Math.round(c.x + half + 0.22 * spL);
      for (let off = 0; off <= Math.round(0.3 * spL); off++) {
        for (const py of off === 0 ? [Math.round(yL)] : [Math.round(yL) - off, Math.round(yL) + off]) {
          const thin = (px: number) => {
            for (const ex of [0, -1, 1]) {
              const run = vRun(px + ex, py);
              if (run > 0 && run <= 0.42 * spL) return true;
            }
            return false;
          };
          if (thin(xl) && thin(xr)) return py;
        }
      }
      return null;
    };

    const stepF = (yBottom - c.y) / (spL / 2);
    let step = Math.round(stepF);
    let residual = stepF - step;

    if (step === -1 || step === 9) {
      // Touching the staff from outside. A ledger line through the head means it is one step further out.
      const below = step === -1;
      const row = ledgerRow(below ? yBottom + spL : yTop - spL);
      if (row !== null && Math.abs(row - c.y) <= 0.3 * spL) {
        step += below ? -1 : 1;
        residual = 0;
      }
    } else if (step <= -2 || step >= 10) {
      // Outside the staff: place the head against its nearest ledger line.
      const below = step <= -2;
      const k = below ? Math.floor(-step / 2) : Math.floor((step - 8) / 2);
      const row = ledgerRow(below ? yBottom + k * spL : yTop - k * spL);
      if (row !== null) {
        const d = (c.y - row) / spL; // +0.5: hanging under the ledger line; 0: on it
        step = (below ? -2 * k : 8 + 2 * k) - Math.round(2 * d);
        residual = -(2 * d - Math.round(2 * d));
      } else if (below ? stepF >= -2.5 : stepF <= 10.5) {
        // No ledger line, close to the staff: a note just outside it, drawn a little far away.
        step = below ? -1 : 9;
        residual = stepF - step;
      } else if (stem && (below ? stepF >= -5.6 : stepF <= 13.6) && stemReachesStaff(below)) {
        // No ledger line, but the head's stem runs into the staff, so the note belongs to this
        // line: hand-written sheets often leave the ledger line off a quick note. (The strokes
        // of a chord symbol stop short of the staff.) Its height is read off the staff's own spacing.
        step = Math.round(stepF);
        residual = stepF - step;
      } else {
        continue; // nothing ties it to this staff: text, a chord symbol, the next line
      }
    }
    if (step < -9 || step > 17) continue;
    out.push({ x: c.x, y: c.y, step, residual, hollow: c.hollow, stem, width: c.width, sign: 0 });
  }
  out.sort((a, b) => a.x - b.x);

  // --- accidentals: the signs just in front of a head ------------------------
  // Each accidental has a tell that nothing else in front of a note shares:
  //   sharp, natural: two upright strokes side by side, a fraction of a space apart;
  //   flat: one upright stroke with a bowl on its right, at the height of the note.
  // (Single upright strokes alone are not enough: eighth rests and flags have those too.)
  const hRun = (px: number, py: number): number => {
    if (!dark(px, py)) return 0;
    let a = px;
    while (dark(a - 1, py)) a--;
    let b = px;
    while (dark(b + 1, py)) b++;
    return b - a + 1;
  };
  const barXs = findBarlines(lenient, staff);
  for (const head of out) {
    const spL = spacingAt(staff, head.x);
    const headLeft = Math.round(head.x - head.width / 2);
    const from = Math.round(headLeft - 1.7 * spL);
    const to = Math.round(headLeft - 0.12 * spL);
    const strokes: { x0: number; x: number; top: number; bottom: number }[] = [];
    for (let px = from; px <= to; px++) {
      let found: { top: number; bottom: number } | null = null;
      for (let py = Math.round(head.y - 1.3 * spL); py <= Math.round(head.y + 0.9 * spL); py++) {
        if (!dark(px, py)) continue;
        let a = py;
        while (dark(px, a - 1)) a--;
        let b = py;
        while (dark(px, b + 1)) b++;
        const len = b - a + 1;
        if (len >= 1.15 * spL && len <= 3.4 * spL) {
          // A stroke is thin along most of its length (crossbars and bowls widen it only in places).
          const thin = [0.1, 0.22, 0.35, 0.5, 0.65, 0.78, 0.9].filter((f) => {
            const w = hRun(px, Math.round(a + f * len));
            return w > 0 && w <= 0.4 * spL;
          }).length;
          if (thin >= 3) found = { top: a, bottom: b };
        }
        py = b;
      }
      if (!found) continue;
      if (barXs.some((bx) => Math.abs(bx - px) <= 0.6 * spL)) continue; // a bar line
      // Another note's stem ends at that note's head.
      const isStem = out.some(
        (o) =>
          o !== head &&
          Math.abs(o.x - px) <= o.width / 2 + 0.4 * spL &&
          (Math.abs(o.y - found.top) <= 0.9 * spL || Math.abs(o.y - found.bottom) <= 0.9 * spL),
      );
      if (isStem) continue;
      const last = strokes[strokes.length - 1];
      if (last && px - last.x <= Math.max(2, 0.2 * spL)) last.x = px; // same stroke, next column
      else strokes.push({ x0: px, x: px, ...found });
    }
    // Two strokes side by side: a sharp or a natural.
    let sign = 0;
    for (let i = 0; i + 1 < strokes.length && !sign; i++) {
      const p = strokes[i]!;
      const q = strokes[i + 1]!;
      const gap = q.x0 - p.x;
      const overlap = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (gap >= 0.2 * spL && gap <= 0.85 * spL && overlap >= 0.5 * spL) sign = 2;
    }
    // One stroke with a bowl: on the rows around the note's height there is paper to the
    // right of the stroke, then a thin wall of ink, before the head is reached.
    if (!sign) {
      for (const st of strokes) {
        let rows = 0;
        for (let py = Math.round(head.y - 0.3 * spL); py <= Math.round(head.y + 0.3 * spL); py += 2) {
          let px = st.x + 1;
          while (px < headLeft && dark(px, py)) px++; // off the stroke
          const paperStart = px;
          while (px < headLeft && !dark(px, py)) px++;
          const paper = px - paperStart;
          const wallStart = px;
          while (px < headLeft && dark(px, py)) px++;
          const wall = px - wallStart;
          if (paper >= 0.1 * spL && paper <= 0.6 * spL && wall >= 1 && wall <= 0.4 * spL && px < headLeft) rows++;
        }
        if (rows >= 2 && st.bottom <= head.y + 0.85 * spL && st.top <= head.y - 0.6 * spL) sign = 1;
      }
    }
    head.sign = sign;
  }
  return out;
}

/** Does the staff start with a treble clef? It's the only thing at a line's start that reaches both above and below the staff. */
function startsWithClef(g: Gray, staff: Staff): boolean {
  const sp = staff.spacing;
  let above = false;
  let below = false;
  for (let x = staff.left; x <= Math.min(g.w - 1, staff.left + Math.round(3.4 * sp)); x++) {
    const yt = lineY(staff, 0, x);
    const yb = lineY(staff, 4, x);
    for (let y = Math.round(yt - 1.7 * sp); y <= Math.round(yt - 0.6 * sp); y++) if (y >= 0 && g.dark[y * g.w + x]) above = true;
    for (let y = Math.round(yb + 0.45 * sp); y <= Math.round(yb + 1.5 * sp); y++) if (y < g.h && g.dark[y * g.w + x]) below = true;
  }
  return above && below;
}

/** Everything measured on one staff, in the units the chart builder works in. */
export function measureLine(strict: Gray, lenient: Gray, staff: Staff): { line: MeasuredLine; heads: Notehead[] } {
  const sp = staff.spacing;
  const heads = findNoteheads(strict, lenient, staff);
  // Bar lines away from the two ends divide the line into bars. A stem that crosses the
  // whole staff looks like a bar line, but it has a notehead on it. A stroke far thicker than
  // a stem is a bar line whatever is beside it: hand-written sheets draw them heavy, and a
  // tied note often sits right against one.
  const barLines = barlineStrokes(lenient, staff)
    .filter(
      (b) =>
        // (No bar is narrower than a notehead and its air, so nothing within 2.5 spaces of either
        // end divides the line: that is the line's own edge, or the thin stroke of a final double bar.)
        b.x > staff.left + 2.5 * sp &&
        b.x < staff.right - 2.5 * sp &&
        (b.width >= 0.3 * sp || !heads.some((h) => Math.abs(h.x - b.x) < h.width / 2 + 0.6 * sp)),
    )
    .map((b) => b.x);
  const toSp = (x: number) => Math.round(((x - staff.left) / sp) * 10) / 10;
  const notes: MeasuredNote[] = heads.map((h) => ({
    x: toSp(h.x),
    step: h.step,
    residual: Math.round(h.residual * 100) / 100,
    hollow: h.hollow,
    ...(h.sign ? { sign: h.sign } : {}),
  }));
  return { line: { hasClef: startsWithClef(lenient, staff), barLines: barLines.map(toSp), notes }, heads };
}
