import type { Notehead } from "../noteheads";
import { lineY, spacingAt, type Gray, type Staff } from "../staves";
import { inMark, markAt, shapeOf, thinRows, type Band, type Mark } from "./ink";
import { cornersOf, signBefore, type Sign, type Stroke } from "./signs";

/**
 * How long each note and rest of a line lasts, read from the page: stems, the
 * beams and flags at their tips, the dots after the heads, and the rests between.
 *
 * Every length is a reading that can be wrong (a faint dot, a flag run into a
 * neighbour), so each item also carries the other lengths it might be and what it
 * would cost to believe them. A bar must add up to the time signature: `fitBar`
 * picks the cheapest set of readings that does.
 */

export interface Stem {
  x: number;
  top: number;
  bottom: number;
  /** Whether the stem goes up from the head (its far end, the tip, is then the top). */
  up: boolean;
}

export interface Item {
  kind: "note" | "rest";
  /** Where it is along the line, in page pixels. */
  x: number;
  y: number;
  head?: Notehead;
  /** Its length in beats (a quarter note = 1), as first read. */
  beats: number;
  /** Every length it might be, the first reading included, each with the cost of believing it. */
  options: { beats: number; cost: number }[];
  dotted: boolean;
  /** Beams or flags at the stem's tip: 1 for an eighth, 2 for a sixteenth. */
  tails: number;
  stem: Stem | null;
  /** Joined to the next note by a beam. */
  beamNext: boolean;
  /** The mark it was read from (rests) or the marks that belong to it (a note's dot). */
  marks: number[];
  /** The sign written in front of a note. */
  sign?: Sign;
}

const dark = (g: Gray, x: number, y: number): boolean => x >= 0 && y >= 0 && x < g.w && y < g.h && g.dark[y * g.w + x] === 1;

/** The stem on a head: the longest upright line at its left or right edge. */
export function stemOf(g: Gray, head: Notehead, sp: number): Stem | null {
  const half = head.width / 2;
  const cy = Math.round(head.y);
  let best: { x: number; top: number; bottom: number; len: number } | null = null;
  for (const side of [-1, 1]) {
    for (let dx = -0.4 * sp; dx <= 0.35 * sp; dx++) {
      const px = Math.round(head.x + side * (half + dx));
      for (let dy = -Math.round(0.55 * sp); dy <= Math.round(0.55 * sp); dy += 2) {
        const py = cy + dy;
        if (!dark(g, px, py)) continue;
        let a = py;
        while (dark(g, px, a - 1)) a--;
        let b = py;
        while (dark(g, px, b + 1)) b++;
        const len = b - a + 1;
        if (len >= 1.8 * sp && (!best || len > best.len)) best = { x: px, top: a, bottom: b, len };
      }
    }
  }
  if (!best) return null;
  return { x: best.x, top: best.top, bottom: best.bottom, up: cy - best.top > best.bottom - cy };
}

/**
 * Beams and flags at a stem's tip. Looked for a little to either side of the stem, going from
 * the tip towards the head: each thick band of ink crossed is one (a staff line is too thin to
 * count, an accidental or a neighbour's stem too tall).
 */
export function tailsOf(g: Gray, stem: Stem, head: Notehead, sp: number): { count: number; left: number; right: number } {
  const tip = stem.up ? stem.top : stem.bottom;
  const toward = stem.up ? 1 : -1;
  const length = stem.bottom - stem.top;
  // Not into the head itself, nor into anything hanging just past the tip.
  const span = Math.max(Math.round(0.9 * sp), Math.min(Math.round(2.2 * sp), Math.round(length - 1.15 * sp)));
  const thin = Math.max(3, Math.round(0.27 * sp));
  const probe = (px: number): number => {
    let count = 0;
    let run = 0;
    const close = () => {
      if (run >= thin && run <= 1.35 * sp) count += run >= 0.86 * sp ? 2 : 1;
      run = 0;
    };
    for (let i = -Math.round(0.4 * sp); i <= span; i++) {
      if (dark(g, px, tip + toward * i)) run++;
      else close();
    }
    close();
    return count;
  };
  const at = (side: number) => Math.max(probe(stem.x + side * Math.round(0.42 * sp)), probe(stem.x + side * Math.round(0.7 * sp)));
  void head;
  const left = at(-1);
  const right = at(1);
  return { count: Math.min(3, Math.max(left, right)), left, right };
}

/** A dot after a head: a small round mark in the space beside it. */
export function dotOf(band: Band, head: Notehead, sp: number, taken: Set<number>): Mark | null {
  const right = head.x + head.width / 2;
  let best: Mark | null = null;
  for (const m of band.marks) {
    if (taken.has(m.id)) continue;
    const s = shapeOf(m, sp);
    if (s.w < 0.16 || s.w > 0.8 || s.h < 0.16 || s.h > 0.8 || s.fill < 0.55) continue;
    if (s.w / s.h > 1.9 || s.h / s.w > 1.9) continue;
    const gap = m.minX - right;
    if (gap < -0.1 * sp || gap > 1.5 * sp) continue;
    // In the head's own space, or (for a head on a line) the space above it.
    if (s.cy < head.y - 0.95 * sp || s.cy > head.y + 0.6 * sp) continue;
    if (!best || m.minX < best.minX) best = m;
  }
  return best;
}

/** The mark a head is part of (with its stem and any beam). */
export function markOfHead(band: Band, head: Notehead): Mark | null {
  const tally = new Map<number, number>();
  const r = Math.round(head.width * 0.55);
  for (let dy = -r; dy <= r; dy += 2) {
    for (let dx = -r; dx <= r; dx += 2) {
      const m = markAt(band, head.x + dx, head.y + dy);
      if (m) tally.set(m.id, (tally.get(m.id) ?? 0) + 1);
    }
  }
  let best: number | null = null;
  for (const [id, n] of tally) if (best === null || n > tally.get(best)!) best = id;
  return best === null ? null : band.marks[best]!;
}

/**
 * How far the ink runs sideways through the middle of a head, in pixels (staff and ledger lines
 * apart). A notehead is a compact blob a little over a space wide; a thick place in a beam runs
 * on to the next stem, and the curl of a flag is narrower.
 */
export function spreadOf(band: Band, head: Notehead): number {
  let best = 0;
  for (const dy of [-2, -1, 0, 1, 2]) {
    const y = Math.round(head.y) + dy - band.y0;
    if (y < 0 || y >= band.h) continue;
    const at = (x: number) => x >= 0 && x < band.w && band.mask[y * band.w + x] === 1;
    const cx = Math.round(head.x) - band.x0;
    // (An open head has no ink at its very middle: start from the nearest ink.)
    let seed = -1;
    for (let d = 0; d <= head.width / 2 && seed < 0; d++) seed = at(cx - d) ? cx - d : at(cx + d) ? cx + d : -1;
    if (seed < 0) continue;
    let l = seed;
    for (let gap = 0; l > 0 && gap <= head.width * 0.45; l--) gap = at(l - 1) ? 0 : gap + 1;
    let r = seed;
    for (let gap = 0; r < band.w - 1 && gap <= head.width * 0.45; r++) gap = at(r + 1) ? 0 : gap + 1;
    // (Trim the last gap walked over on each side.)
    while (l < seed && !at(l)) l++;
    while (r > seed && !at(r)) r--;
    best = Math.max(best, r - l + 1);
  }
  return best;
}

/**
 * Notes the head-finder passed over: a mark with a note's build (a long stem with a thick blob
 * at one end) in which no head was found. Each comes with its stem's place, which is no bar line.
 */
export function missedHeads(band: Band, staff: Staff, heads: Notehead[]): { head: Notehead; stemX: number }[] {
  const taken = new Set<number>();
  for (const h of heads) {
    const m = markOfHead(band, h);
    if (m) taken.add(m.id);
  }
  const out: { head: Notehead; stemX: number }[] = [];
  for (const m of band.marks) {
    if (taken.has(m.id)) continue;
    const sp = spacingAt(staff, (m.minX + m.maxX) / 2);
    const w = m.maxX - m.minX + 1;
    const h = m.maxY - m.minY + 1;
    if (h < 3.2 * sp || h > 5.4 * sp || w < 1.15 * sp || w > 2.9 * sp) continue;
    // Its stem: the column with the longest unbroken run.
    let stemX = -1;
    let stemLength = 0;
    for (let x = m.minX; x <= m.maxX; x++) {
      let run = 0;
      for (let y = m.minY; y <= m.maxY + 1; y++) {
        if (y <= m.maxY && inMark(band, m, x, y)) run++;
        else {
          if (run > stemLength) {
            stemLength = run;
            stemX = x;
          }
          run = 0;
        }
      }
    }
    if (stemLength < 2.6 * sp) continue;
    // The blob at an end: rows where the ink runs most of a head's width without a break.
    const blob = (y0: number, y1: number) => {
      let rows = 0;
      let sumX = 0;
      let sumY = 0;
      let sumW = 0;
      for (let y = Math.max(m.minY, Math.round(y0)); y <= Math.min(m.maxY, Math.round(y1)); y++) {
        let best = 0;
        let bestFrom = 0;
        let run = 0;
        for (let x = m.minX; x <= m.maxX + 1; x++) {
          if (x <= m.maxX && inMark(band, m, x, y)) run++;
          else {
            if (run > best) {
              best = run;
              bestFrom = x - run;
            }
            run = 0;
          }
        }
        if (best < 0.85 * sp) continue;
        rows++;
        sumX += bestFrom + (best - 1) / 2;
        sumY += y;
        sumW += best;
      }
      return { rows, x: sumX / Math.max(1, rows), y: sumY / Math.max(1, rows), width: sumW / Math.max(1, rows) };
    };
    const top = blob(m.minY, m.minY + 1.2 * sp);
    const bottom = blob(m.maxY - 1.2 * sp, m.maxY);
    const end = top.rows >= bottom.rows ? top : bottom;
    const other = end === top ? bottom : top;
    if (end.rows < 0.5 * sp || other.rows > 0.25 * sp || end.width > 1.9 * sp) continue;
    const step = Math.round((lineY(staff, 4, end.x) - end.y) / (sp / 2));
    out.push({ head: { x: end.x, y: end.y, step, residual: 0, hollow: false, stem: true, width: Math.max(1.1 * sp, end.width), sign: 0 }, stemX });
  }
  return out;
}

/** Whether two neighbouring notes are joined by a beam: thick ink between their stems, near their tips. */
function beamed(g: Gray, a: Item, b: Item, sp: number): boolean {
  if (!a.stem || !b.stem || a.tails < 1 || b.tails < 1) return false;
  const ta = a.stem.up ? a.stem.top : a.stem.bottom;
  const tb = b.stem.up ? b.stem.top : b.stem.bottom;
  if (Math.abs(b.stem.x - a.stem.x) > 7 * sp) return false;
  const thin = Math.max(3, Math.round(0.27 * sp));
  // At three places between the two stems, is there a thick band of ink near the line from tip to tip?
  for (const f of [0.3, 0.5, 0.7]) {
    const px = Math.round(a.stem.x + (b.stem.x - a.stem.x) * f);
    const py = Math.round(ta + (tb - ta) * f);
    let found = false;
    for (let d = -Math.round(1.1 * sp); d <= Math.round(1.1 * sp) && !found; d++) {
      if (!dark(g, px, py + d)) continue;
      let lo = py + d;
      while (dark(g, px, lo - 1)) lo--;
      let hi = py + d;
      while (dark(g, px, hi + 1)) hi++;
      if (hi - lo + 1 >= thin && hi - lo + 1 <= 1.6 * sp) found = true;
      d = hi - py;
    }
    if (!found) return false;
  }
  return true;
}

const NOTE_BEATS = { whole: 4, half: 2, quarter: 1 };

/** A note's length from its head, stem and tails, with the readings it could be mistaken for. */
function noteItem(g: Gray, band: Band, staff: Staff, head: Notehead, taken: Set<number>): Item {
  const sp = spacingAt(staff, head.x);
  const stem = stemOf(g, head, sp);
  const tails = stem && !head.hollow ? tailsOf(g, stem, head, sp).count : 0;
  const base = head.hollow ? (stem ? NOTE_BEATS.half : NOTE_BEATS.whole) : tails >= 1 ? 1 / 2 ** Math.min(tails, 2) : NOTE_BEATS.quarter;
  const dot = dotOf(band, head, sp, taken);
  if (dot) taken.add(dot.id);
  const beats = dot ? base * 1.5 : base;
  const options = new Map<number, number>();
  const offer = (b: number, cost: number) => options.set(b, Math.min(options.get(b) ?? Infinity, cost));
  offer(beats, 0);
  // The dot: seen and not there (a speck), or there and not seen (faint, or run into a line).
  offer(dot ? base : base * 1.5, dot ? 1.2 : 1.6);
  if (head.hollow) {
    // A whole note read with a stem that is a bar line or a neighbour, and the other way about.
    offer(stem ? 4 : 2, 2.4);
    offer(stem ? 3 : 3, 2.6);
  } else {
    // One tail more or fewer than was counted.
    offer(tails >= 1 ? 1 : 0.5, 1.8);
    if (tails >= 1) offer(tails >= 2 ? 0.5 : 0.25, 2.2);
    offer(dot ? (tails >= 1 ? 1.5 : 0.75) : tails >= 1 ? 1.5 : 0.75, 3);
  }
  return {
    kind: "note",
    x: head.x,
    y: head.y,
    head,
    beats,
    options: [...options].map(([b, cost]) => ({ beats: b, cost })),
    dotted: !!dot,
    tails,
    stem,
    beamNext: false,
    marks: dot ? [dot.id] : [],
  };
}

/** The longest upright run of ink in a mark, as a share of the mark's height. */
export function upright(band: Band, mark: Mark): number {
  let best = 0;
  for (let x = mark.minX; x <= mark.maxX; x++) {
    let run = 0;
    for (let y = mark.minY; y <= mark.maxY + 1; y++) {
      if (y <= mark.maxY && inMark(band, mark, x, y)) run++;
      else {
        if (run > best) best = run;
        run = 0;
      }
    }
  }
  return best / (mark.maxY - mark.minY + 1);
}

/**
 * What rest a mark is, if it has the build and the place of one. Told apart by size and place:
 * a whole rest hangs from the second line down, a half rest sits on the middle line, a quarter
 * rest is a tall zigzag through the middle, an eighth rest a shorter slanted one.
 */
export function restOf(band: Band, staff: Staff, m: Mark): { beats: number; options: { beats: number; cost: number }[] } | null {
  const cx = (m.minX + m.maxX) / 2;
  const sp = spacingAt(staff, cx);
  const s = shapeOf(m, sp);
  const top = lineY(staff, 0, cx);
  const bottom = lineY(staff, 4, cx);
  const mid = lineY(staff, 2, cx);
  // Wholly inside the staff, give or take; and not a speck.
  if (m.minY < top - 0.7 * sp || m.maxY > bottom + 0.7 * sp || m.count < 0.12 * sp * sp) return null;
  const slim = thinRows(band, m, 0.34 * sp);
  if (s.h >= 0.3 && s.h <= 1 && s.w >= 0.75 && s.w <= 2.6 && s.fill > 0.7) {
    // A block: hanging from the second line (whole) or sitting on the middle one (half).
    const second = lineY(staff, 1, cx);
    const hanging = Math.abs(m.minY - second) < Math.abs(m.maxY - mid);
    // (A whole rest also stands for a whole bar of any length: `fitBar` lets it.)
    return { beats: hanging ? 4 : 2, options: [{ beats: hanging ? 4 : 2, cost: 0 }, { beats: hanging ? 2 : 4, cost: 1.4 }] };
  }
  // An eighth rest (and a sixteenth) is a hook on a slanting leg: nothing bottom left. A quarter
  // rest's zigzag ends bottom left, and is the taller. (A zigzag is thick most of the way down;
  // a note on its stem, or a sign, is thin for most of it.)
  const [tl, tr, bl] = cornersOf(band, m);
  const hooked = bl <= 0.06 && tl >= 0.08 && tr >= 0.06;
  if (s.h >= 2.35 && s.h <= 3.7 && s.w >= 0.5 && s.w <= 1.6 && slim < 0.45 && !hooked && Math.abs(s.cy - mid) < 0.8 * sp) {
    return { beats: 1, options: [{ beats: 1, cost: 0 }, { beats: 0.5, cost: 2.2 }] };
  }
  if (s.h >= 1.2 && s.h < 2.45 && s.w >= 0.5 && s.w <= 1.5 && Math.abs(s.cy - mid) < 1.1 * sp && s.fill < 0.7 && (hooked || s.h < 2.1)) {
    return { beats: 0.5, options: [{ beats: 0.5, cost: 0 }, { beats: 1, cost: 2.2 }, { beats: 0.25, cost: 2.4 }] };
  }
  if (s.h >= 2.45 && s.h <= 3.4 && s.w >= 0.6 && s.w <= 1.7 && hooked && Math.abs(s.cy - mid) < 1.1 * sp && s.fill < 0.7) {
    return { beats: 0.25, options: [{ beats: 0.25, cost: 0 }, { beats: 0.5, cost: 1.6 }] };
  }
  return null;
}

/** Rests: marks inside the staff that are no part of a note, nor a bar line, nor a sign in front of a note. */
function restItems(band: Band, staff: Staff, used: Set<number>, from: number, to: number, barLines: number[], heads: Notehead[]): Item[] {
  const out: Item[] = [];
  for (const m of band.marks) {
    if (used.has(m.id)) continue;
    const cx = (m.minX + m.maxX) / 2;
    if (cx < from || cx > to) continue;
    const sp = spacingAt(staff, cx);
    const s = shapeOf(m, sp);
    if (barLines.some((b) => Math.abs(b - cx) < 0.5 * sp) && s.w < 0.6) continue;
    // Hard up against the front of a note, at its height: that is where a sign stands, not a rest
    // (a rest keeps its distance). One the sign-reading could not make out is still no rest.
    if (s.h >= 1.2 && heads.some((h) => h.x - h.width / 2 - m.maxX > -0.2 * sp && h.x - h.width / 2 - m.maxX < 0.7 * sp && Math.abs(h.y - s.cy) < 1.5 * sp)) continue;
    const rest = restOf(band, staff, m);
    if (!rest) continue;
    used.add(m.id);
    out.push({ kind: "rest", x: cx, y: s.cy, beats: rest.beats, options: rest.options, dotted: false, tails: 0, stem: null, beamNext: false, marks: [m.id] });
  }
  return out;
}

/** Everything that takes time on one line, in order, split into bars at the bar lines. */
export function readRhythm(
  g: Gray,
  band: Band,
  staff: Staff,
  heads: Notehead[],
  /** Where the music starts (after a clef, key and time signature) and the bar lines, in page pixels. */
  from: number,
  barLines: number[],
  /** Marks already accounted for (the clef, the signatures): added to as notes, dots and rests are found. */
  used: Set<number>,
): { items: Item[]; bars: Item[][] } {
  // A "head" found inside a mark with the build of a rest and no true stem is part of that rest.
  const real = (h: Notehead): boolean => {
    const m = markOfHead(band, h);
    return !m || !restOf(band, staff, m);
  };
  // Nor is a blob at the tip of another note's stem a note: it is that note's flag, or a thick
  // place in its beam. A notehead is a compact blob; a flag or a beam runs on sideways.
  const runsOn = (h: Notehead) => !h.hollow && spreadOf(band, h) > 2.15 * spacingAt(staff, h.x);
  const stood = heads
    .filter((h) => h.x >= from && real(h) && !runsOn(h))
    .map((h) => ({ head: h, stem: stemOf(g, h, spacingAt(staff, h.x)) }))
    .filter((n): n is { head: Notehead; stem: Stem } => !!n.stem && n.stem.bottom - n.stem.top >= 2.3 * staff.spacing);
  const tipOf = (st: Stem) => (st.up ? st.top : st.bottom);
  const onATail = (h: Notehead): boolean => {
    if (!runsOn(h)) return false;
    const sp = spacingAt(staff, h.x);
    return stood.some(({ stem }) => {
      const tip = tipOf(stem);
      const along = stem.up ? h.y - tip : tip - h.y; // how far in from the tip, towards that note's head
      return Math.abs(h.x - stem.x) <= 1.6 * sp && along > -0.6 * sp && along < 1.5 * sp;
    });
  };
  const notes = heads.filter((h) => h.x >= from && real(h) && !onATail(h)).sort((a, b) => a.x - b.x);
  // What belongs to the notes is not looked at again: the heads' own marks, their dots, the signs before them.
  for (const h of notes) {
    const m = markOfHead(band, h);
    if (m) used.add(m.id);
    // An open head lying between two lines can come apart where its rim runs along them:
    // any mark within the head's own outline is a piece of it.
    const sp = spacingAt(staff, h.x);
    for (const piece of band.marks) {
      const cx = (piece.minX + piece.maxX) / 2;
      const cy = (piece.minY + piece.maxY) / 2;
      if (Math.abs(cx - h.x) <= h.width / 2 + 0.15 * sp && Math.abs(cy - h.y) <= 0.75 * sp) used.add(piece.id);
    }
  }
  const items: Item[] = notes.map((h) => noteItem(g, band, staff, h, used));
  // Signs in front of notes. The notes' own stems and the bar lines are upright strokes too.
  const stems: Stroke[] = [
    ...items.flatMap((i) => (i.stem ? [{ x: i.stem.x, top: i.stem.top, bottom: i.stem.bottom }] : [])),
    ...barLines.map((x) => ({ x, top: lineY(staff, 0, x) - staff.spacing, bottom: lineY(staff, 4, x) + staff.spacing })),
  ];
  // So is the tail of a flag, which hangs down beside the tip of the note before.
  const flags = items.flatMap((i) => {
    if (!i.stem || i.tails < 1) return [];
    const sp = spacingAt(staff, i.x);
    const tip = i.stem.up ? i.stem.top : i.stem.bottom;
    return [{ x0: i.stem.x + 0.12 * sp, x1: i.stem.x + 1.15 * sp, y0: i.stem.up ? tip - 0.4 * sp : tip - 2.7 * sp, y1: i.stem.up ? tip + 2.7 * sp : tip + 0.4 * sp }];
  });
  for (const item of items) {
    const before = flags.filter((f) => f.x1 < item.x);
    const hit = signBefore(g, band, item.head!, spacingAt(staff, item.x), stems, from, before, used);
    if (!hit) continue;
    item.sign = hit.sign;
    // Whatever marks make up the sign are spoken for: none of them is a rest or a dot.
    for (const m of band.marks) {
      const cx = (m.minX + m.maxX) / 2;
      const cy = (m.minY + m.maxY) / 2;
      if (cx >= hit.box.x0 && cx <= hit.box.x1 && cy >= hit.box.y0 && cy <= hit.box.y1) used.add(m.id);
    }
  }
  for (let i = 0; i + 1 < items.length; i++) items[i]!.beamNext = beamed(g, items[i]!, items[i + 1]!, staff.spacing);
  const rests = restItems(band, staff, used, from, staff.right, barLines, notes);
  // A dot after a rest (a dotted quarter rest before an off-beat note is common enough).
  for (const rest of rests) {
    if (rest.beats > 2) continue;
    const m = band.marks[rest.marks[0]!]!;
    const sp = spacingAt(staff, rest.x);
    const dot = band.marks.find((d) => {
      if (used.has(d.id)) return false;
      const s = shapeOf(d, sp);
      const gap = d.minX - m.maxX;
      return s.w >= 0.16 && s.w <= 0.8 && s.h >= 0.16 && s.h <= 0.8 && s.fill >= 0.55 && gap > -0.1 * sp && gap < 1.3 * sp && s.cy > lineY(staff, 0, rest.x) && s.cy < lineY(staff, 3, rest.x);
    });
    if (!dot) {
      rest.options.push({ beats: rest.beats * 1.5, cost: 2.2 });
      continue;
    }
    used.add(dot.id);
    rest.options = [{ beats: rest.beats * 1.5, cost: 0 }, { beats: rest.beats, cost: 1.4 }];
    rest.beats *= 1.5;
    rest.dotted = true;
  }
  items.push(...rests);
  items.sort((a, b) => a.x - b.x);

  const edges = [...barLines].sort((a, b) => a - b);
  const bars: Item[][] = Array.from({ length: edges.length + 1 }, () => []);
  for (const item of items) bars[edges.filter((e) => e < item.x).length]!.push(item);
  return { items, bars };
}

/**
 * Choose a length for every item of a bar so that the bar adds up, at the least cost. A group
 * of three beamed eighths may be a triplet (one beat between them). Returns null if no set of
 * readings adds up; the lengths as first read are then kept, and the bar is left to be flagged.
 */
export function fitBar(bar: Item[], barBeats: number): { beats: number[]; cost: number; triplets: boolean[] } | null {
  const UNIT = 12; // twelfths of a beat: sixteenths and triplets both land on it
  const want = Math.round(barBeats * UNIT);
  // A bar holding nothing but one whole rest is a bar's rest, whatever the bar's length.
  if (bar.length === 1 && bar[0]!.kind === "rest" && bar[0]!.beats === 4) return { beats: [barBeats], cost: 0, triplets: [false] };

  // Groups: a run of exactly three beamed eighths can be read as a triplet, all three together.
  interface Group {
    members: number[];
    choices: { beats: number[]; cost: number; triplet: boolean }[];
  }
  const groups: Group[] = [];
  for (let i = 0; i < bar.length; i++) {
    const three = i + 2 < bar.length && bar[i]!.beamNext && bar[i + 1]!.beamNext && !bar[i + 2]!.beamNext && (i === 0 || !bar[i - 1]!.beamNext);
    if (three && [0, 1, 2].every((k) => bar[i + k]!.kind === "note" && bar[i + k]!.beats === 0.5)) {
      groups.push({
        members: [i, i + 1, i + 2],
        choices: [
          { beats: [0.5, 0.5, 0.5], cost: 0, triplet: false },
          { beats: [1 / 3, 1 / 3, 1 / 3], cost: 0.9, triplet: true },
        ],
      });
      i += 2;
    } else {
      groups.push({ members: [i], choices: bar[i]!.options.map((o) => ({ beats: [o.beats], cost: o.cost, triplet: false })) });
    }
  }

  // Cheapest way to reach each running total, group by group.
  type Way = { cost: number; picks: number[] };
  let reach = new Map<number, Way>([[0, { cost: 0, picks: [] }]]);
  for (const group of groups) {
    const next = new Map<number, Way>();
    for (const [total, way] of reach) {
      group.choices.forEach((choice, k) => {
        const sum = total + Math.round(choice.beats.reduce((a, b) => a + b, 0) * UNIT);
        if (sum > want) return;
        const cost = way.cost + choice.cost;
        const had = next.get(sum);
        if (!had || cost < had.cost) next.set(sum, { cost, picks: [...way.picks, k] });
      });
    }
    reach = next;
  }
  const best = reach.get(want);
  if (!best) return null;
  const beats: number[] = [];
  const triplets: boolean[] = [];
  groups.forEach((group, gi) => {
    const choice = group.choices[best.picks[gi]!]!;
    choice.beats.forEach((b) => {
      beats.push(b);
      triplets.push(choice.triplet);
    });
  });
  return { beats, cost: best.cost, triplets };
}
