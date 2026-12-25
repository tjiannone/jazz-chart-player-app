import { positionName, type MeasuredLine } from "@jcp/core";
import type { Notehead } from "../noteheads";
import type { Gray, Staff } from "../staves";
import { bandOf, shapeOf, thinRows } from "./ink";
import { fitBar, markOfHead, missedHeads, readRhythm, restOf, spreadOf, stemOf } from "./rhythm";
import { chordsOf } from "./chords";
import { guesses } from "./glyphs";
import { cornersOf, lineStart, signBefore, signOf, strokesIn } from "./signs";
import { wordsAbove } from "./text";

/**
 * Reading a page of a lead sheet on the device itself, with no help from a model.
 *
 * The app already finds the staves, the bar lines and every notehead with its height. This
 * reads the rest from the same picture: what each note is worth, the rests, the signs in
 * front of notes, the key and time signatures, the chord symbols. What comes out has the
 * shape of a model's reply for the page (see core's systemRead), so the same builder turns
 * it into a chart.
 */

export interface LineInput {
  staff: Staff;
  heads: Notehead[];
  line: MeasuredLine;
}

interface ReplyNote {
  pos: string;
  acc: "flat" | "sharp" | "natural" | "none";
  beats: number;
  tie: boolean;
}
interface ReplyBar {
  repeat_start: boolean;
  ending: number | null;
  section: string | null;
  chords: { symbol: string; beats: number }[];
  bass_cue: null;
  acc_count: number;
  notes: ReplyNote[];
  bar_end: string;
}
export interface LocalReply {
  title: string | null;
  composer: string | null;
  key_signature: { type: "flats" | "sharps" | "none"; count: number };
  time_signature: { beats: number; unit: number };
  lines: { clef: "treble" | "bass"; bars: ReplyBar[] }[];
  uncertain: string[];
}

export interface LocalReading {
  reply: LocalReply;
  /** The noteheads the reply's notes are, line by line: only those of the music (none from a clef or signature). */
  measured: MeasuredLine[];
  /** What was seen where, for checking by eye. */
  debug: { line: number; x: number; y: number; what: string }[];
}

/** The length most bars of the page add up to: its time signature, if the figures themselves were not read. */
function usualBarLength(sums: number[]): number {
  const tally = new Map<number, number>();
  for (const s of sums) {
    const r = Math.round(s * 2) / 2;
    if (r >= 2 && r <= 7) tally.set(r, (tally.get(r) ?? 0) + 1);
  }
  let best = 4;
  let most = 0;
  for (const [length, n] of tally) {
    // (Whole numbers only; four in a bar wins a tie.)
    if (Number.isInteger(length) && (n > most || (n === most && length === 4))) {
      best = length;
      most = n;
    }
  }
  // Four in a bar is the usual thing: another length has to be what most bars add up to, not
  // just what more bars than any other do (on a page read badly, the sums are all over the place).
  return best === 4 || most > sums.length / 2 ? best : 4;
}

/**
 * `g`: the page with every faint line kept (what the music is read from). `crisp`: the same page
 * with only its firm ink, where letters written close together stay apart (what the writing is read from).
 */
export function readLocally(g: Gray, lines: LineInput[], crisp: Gray = g): LocalReading {
  const debug: LocalReading["debug"] = [];
  const uncertain: string[] = [];
  let signature: LocalReply["key_signature"] | null = null;

  // First pass: every line's notes, rests and signs, each with the length it was first read as.
  const read = lines.map(({ staff, heads: given, line }, index) => {
    const sp = staff.spacing;
    const band = bandOf(g, staff, 4.5 * sp, 4.5 * sp, given);
    const missed = missedHeads(band, staff, given);
    const found = [...given, ...missed.map((m) => m.head)];
    const headMarks = new Set<number>();
    // (The thick middle of a hand-drawn sharp can pass for a notehead: a mark with a sign's build is no note.)
    const heads = found.filter((h) => {
      const m = markOfHead(band, h);
      if (m && signOf(band, m, sp)) return false;
      if (m) headMarks.add(m.id);
      return true;
    });
    const start = lineStart(g, band, staff, line.hasClef, headMarks, signature);
    if (!signature && start.clef) signature = start.signature;
    const barLines = line.barLines
      .map((v) => staff.left + v * sp)
      .filter((x) => x > start.musicFrom + sp)
      // (The stem of a note the head-finder passed over is no bar line.)
      .filter((x) => !missed.some((m) => Math.abs(m.stemX - x) < 0.6 * sp));
    const used = new Set<number>(start.used);
    const { bars } = readRhythm(g, band, staff, heads, start.musicFrom, barLines, used);
    for (const m of start.timeMarks) debug.push({ line: index, x: (m.minX + m.maxX) / 2, y: (m.minY + m.maxY) / 2, what: "time" });
    // The chord symbols written above the line.
    const ceiling = index > 0 ? lines[index - 1]!.staff.bottom + 2.2 * sp : 0;
    const chords = start.clef === "bass" ? [] : chordsOf(wordsAbove(crisp, staff, given, ceiling));
    for (const c of chords) debug.push({ line: index, x: c.x0, y: c.y0 - 0.6 * sp, what: c.symbol });
    return { staff, bars, clef: start.clef, musicFrom: start.musicFrom, heads, barLines, chords };
  });

  // How long a bar is, in quarter notes: what most bars add up to as first read. (The figures of
  // the time signature are found, to get past them, but not read.)
  const barBeats = usualBarLength(read.flatMap((l) => l.bars.filter((b) => b.length).map((b) => b.reduce((a, i) => a + i.beats, 0))));

  const measured: MeasuredLine[] = [];
  const replyLines = read.map((l, index) => {
    const sp = l.staff.spacing;
    const kept: Notehead[] = [];
    const bars: ReplyBar[] = l.bars.map((bar, b) => {
      const fit = fitBar(bar, barBeats);
      const first = index === 0 && b === 0;
      const total = bar.reduce((a, i) => a + i.beats, 0);
      if (!fit && bar.length && !(first && total < barBeats)) {
        uncertain.push(`Line ${index + 1}, bar ${b + 1}: the note lengths read add up to ${Math.round(total * 100) / 100} beats, not ${barBeats}; check the rhythm of that bar.`);
      }
      const notes: ReplyNote[] = bar.map((item, k) => {
        const beats = fit ? fit.beats[k]! : item.beats;
        debug.push({ line: index, x: item.x, y: item.y, what: `${item.kind === "rest" ? "r" : ""}${Math.round(beats * 100) / 100}${item.sign?.[0] ?? ""}` });
        if (item.kind === "rest" || !item.head) return { pos: "rest", acc: "none", beats, tie: false };
        kept.push(item.head);
        return { pos: positionName(item.head.step), acc: item.sign ?? "none", beats, tie: false };
      });
      // A bar with nothing read in it is still a bar: silent.
      if (notes.length === 0) notes.push({ pos: "rest", acc: "none", beats: barBeats, tie: false });
      // The chords over this bar, each from where it stands to the next.
      const edges = [...l.barLines].sort((p, q) => p - q);
      const from = b === 0 ? -Infinity : edges[b - 1]!;
      const to = b < edges.length ? edges[b]! : Infinity;
      const over = l.chords.filter((c) => c.x0 + 0.5 * sp >= from && c.x0 + 0.5 * sp < to);
      const left = b === 0 ? l.musicFrom : from;
      const right = b < edges.length ? to : l.staff.right;
      let onset = 0;
      const onsets = bar.map((item, k) => {
        const at = onset;
        onset += fit ? fit.beats[k]! : item.beats;
        return { x: item.x, at };
      });
      const starts: number[] = [];
      over.forEach((c, k) => {
        if (k === 0) return void starts.push(0);
        const target = c.x0 + 0.6 * sp;
        const nearest = [...onsets].sort((p, q) => Math.abs(p.x - target) - Math.abs(q.x - target))[0];
        const guess = nearest && Math.abs(nearest.x - target) <= 2.2 * sp ? nearest.at : (barBeats * (target - left)) / Math.max(1, right - left);
        starts.push(Math.min(barBeats - (over.length - k), Math.max(starts[k - 1]! + 1, Math.round(guess))));
      });
      const chords = over.map((c, k) => ({ symbol: c.symbol, beats: (k + 1 < over.length ? starts[k + 1]! : barBeats) - starts[k]! }));
      return {
        repeat_start: false,
        ending: null,
        section: null,
        chords,
        bass_cue: null,
        acc_count: notes.filter((n) => n.acc !== "none").length,
        notes,
        bar_end: "single",
      };
    });
    const toSp = (x: number) => Math.round(((x - l.staff.left) / sp) * 10) / 10;
    measured.push({
      hasClef: false,
      barLines: l.barLines.map(toSp),
      notes: kept.map((h) => ({ x: toSp(h.x), step: h.step, residual: Math.round(h.residual * 100) / 100, hollow: h.hollow })),
    });
    return { clef: l.clef === "bass" ? ("bass" as const) : ("treble" as const), bars };
  });

  return {
    reply: {
      title: null,
      composer: null,
      key_signature: signature ?? { type: "none", count: 0 },
      time_signature: { beats: barBeats, unit: 4 },
      lines: replyLines,
      uncertain,
    },
    measured,
    debug,
  };
}

/** Every mark of a line with its measurements: for working out why something was or wasn't recognised. */
export function describeMarks(g: Gray, input: LineInput): { x: number; y: number; w: number; h: number; fill: number; sign: string | null; corners: string; head: boolean; upright: number; rest: number | null }[] {
  const sp = input.staff.spacing;
  const band = bandOf(g, input.staff, 4.5 * sp, 4.5 * sp, input.heads);
  const headMarks = new Set<number>();
  for (const h of input.heads) {
    const m = markOfHead(band, h);
    if (m) headMarks.add(m.id);
  }
  return band.marks.map((m) => {
    const s = shapeOf(m, sp);
    return { x: Math.round(s.cx), y: Math.round(s.cy), w: Math.round(s.w * 100) / 100, h: Math.round(s.h * 100) / 100, fill: Math.round(s.fill * 100) / 100, sign: signOf(band, m, sp), corners: cornersOf(band, m).map((v) => Math.round(v * 100)).join("/"), head: headMarks.has(m.id), upright: Math.round(thinRows(band, m, 0.34 * sp) * 100) / 100, rest: restOf(band, input.staff, m)?.beats ?? null };
  });
}

/** For each head of a line: the upright strokes found just before it, in staff spaces from the head. For working out why a sign was or wasn't read. */
export function describeSigns(g: Gray, input: LineInput): { x: number; step: number; strokes: string[] }[] {
  const sp = input.staff.spacing;
  return input.heads.map((h) => {
    const left = h.x - h.width / 2;
    const found = strokesIn(g, left - 1.75 * sp, left - 0.08 * sp, h.y - 2.9 * sp, h.y + 2.2 * sp, 1.2 * sp, 6 * sp, Math.max(3, 0.45 * sp));
    const r = (v: number) => Math.round(v * 100) / 100;
    const strict = strokesIn(g, left - 1.75 * sp, left - 0.08 * sp, h.y - 2.9 * sp, h.y + 2.2 * sp, 1.6 * sp, 3.4 * sp, 0.5 * sp);
    return {
      x: Math.round(h.x),
      step: h.step,
      strokes: [...found.map((s) => `${r((left - s.x) / sp)} left, ${r((s.top - h.y) / sp)}..${r((s.bottom - h.y) / sp)}`), `strict ${strict.length}`, `=> ${signBefore(g, bandOf(g, input.staff, 4.5 * sp, 4.5 * sp, input.heads), h, sp, [], 0)?.sign ?? "none"}`],
    };
  });
}

/** Each head of a line with its stem and how far its ink spreads: for telling notes from flags and beams. */
export function describeHeads(g: Gray, input: LineInput): string[] {
  const sp = input.staff.spacing;
  const band = bandOf(g, input.staff, 4.5 * sp, 4.5 * sp, input.heads);
  const r = (v: number) => Math.round(v * 100) / 100;
  return [...input.heads]
    .sort((a, b) => a.x - b.x)
    .map((h) => {
      const st = stemOf(g, h, sp);
      return `x ${Math.round(h.x)} step ${h.step} ${h.hollow ? "open" : "solid"} width ${r(h.width / sp)} spread ${r(spreadOf(band, h) / sp)} stem ${st ? `${st.up ? "up" : "down"} ${r((st.bottom - st.top) / sp)} at ${r((st.x - h.x) / sp)}` : "none"}`;
    });
}

/** The words above a line, each glyph with its likeliest characters: for working out why a chord was or wasn't read. */
export function describeWords(g: Gray, input: LineInput, ceiling: number): string[] {
  const words = wordsAbove(g, input.staff, input.heads, ceiling);
  const read = chordsOf(words);
  return words.map((w) => {
    const chord = read.filter((c) => c.x0 >= w.x0 && c.x1 <= w.x1).map((c) => `${c.symbol} (${c.cost.toFixed(3)})`).join(" + ");
    return `x ${w.x0}: ${chord || "-"}  <= ${w.glyphs.map((gl) => guesses(gl, undefined, 3).map((q) => `${q.ch}${q.cost.toFixed(2).slice(1)}`).join("")).join(" | ")}`;
  });
}
