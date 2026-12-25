import { distribute } from "./chart";
import { isNoChord, parseChord } from "./chord";
import { tidyChordSymbol, type LeadSheetReadResult } from "./leadSheet";
import { snapBeats } from "./melody";
import { noteNameToPc } from "./notes";
import type { Bar, MelodyNote, Section } from "./types";

/**
 * From a reading of a lead sheet to a chart.
 *
 * The web app's reader (apps/web/src/lib/reader) reports each line of music as it stands on the
 * page: per bar, the chord symbols, and every note as a position on the staff ("on blue",
 * "green-blue": the five lines are named by colour from the bottom, red, orange, green, blue,
 * purple), an accidental sign, a length in beats. This module does the music theory: positions
 * to pitches, key signature, accidentals that last for the bar, ties, chords carried over empty
 * bars, pickups, repeats.
 */

/** A notehead the app measured on the page (see the web app's lib/noteheads.ts). */
export interface MeasuredNote {
  /** Horizontal position along the staff, in staff spaces from its left end. */
  x: number;
  /** Diatonic steps above the bottom staff line (0 = bottom line, 1 = first space, -2 = first ledger line below). */
  step: number;
  /** Measured position minus `step`: near 0 is a clean reading, near ±0.5 sits between two positions. */
  residual: number;
  /** Hollow head (half note or longer) rather than filled. */
  hollow: boolean;
  /** Upright strokes seen just in front of the head: the mark of an accidental (0 or absent: none). */
  sign?: number;
}

/** Everything measured on one line of music. */
export interface MeasuredLine {
  /** Whether the line starts with a clef (so its first few spaces hold no notes). */
  hasClef: boolean;
  /** Bar lines inside the line, as positions in staff spaces from its left end. */
  barLines: number[];
  notes: MeasuredNote[];
}

const POSITIONS = [
  // [what the model writes, diatonic steps above E4 (the red line)]
  ["ledger below 2", -4], // A3
  ["below ledger 1", -3], // B3
  ["ledger below 1", -2], // C4, middle C
  ["below red", -1], // D4
  ["on red", 0], // E4
  ["red-orange", 1], // F4
  ["on orange", 2], // G4
  ["orange-green", 3], // A4
  ["on green", 4], // B4
  ["green-blue", 5], // C5
  ["on blue", 6], // D5
  ["blue-purple", 7], // E5
  ["on purple", 8], // F5
  ["above purple", 9], // G5
  ["ledger above 1", 10], // A5
  ["above ledger 1", 11], // B5
  ["ledger above 2", 12], // C6
  ["above ledger 2", 13], // D6
] as const;

/** How a staff position is written in a reply ("on blue", "ledger below 1"): the nearest one there is a name for. */
export function positionName(step: number): string {
  const first = POSITIONS[0]![1];
  const last = POSITIONS[POSITIONS.length - 1]![1];
  return POSITIONS[Math.max(first, Math.min(last, Math.round(step))) - first]![0];
}

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
/** The bottom line of a bass staff is G2: this many steps below the bottom line of a treble staff, E4. */
const BASS_CLEF_STEPS = 12;

/** Letter and octave for a staff position, e.g. step 5 -> C5. */
function stepToNatural(step: number): { letter: string; octave: number } {
  const fromC4 = step + 2; // E4 is two diatonic steps above C4
  const octave = 4 + Math.floor(fromC4 / 7);
  return { letter: LETTERS[((fromC4 % 7) + 7) % 7]!, octave };
}

/** Understand a position as the model wrote it; null for a rest or anything unreadable. */
export function parsePosition(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const p = raw.toLowerCase().replace(/[_/]/g, "-").replace(/\s+/g, " ").replace(/\s*-\s*/g, "-").trim();
  if (!p || p === "rest") return null;
  for (const [name, step] of POSITIONS) if (p === name || p === name.replace(/ /g, "-")) return step;
  // Common variations: "between green and blue", "space green-blue", "blue line".
  const between = /(red|orange|green|blue|purple)\W+(?:and\W+)?(red|orange|green|blue|purple)/.exec(p);
  const order = ["red", "orange", "green", "blue", "purple"];
  if (between) {
    const a = order.indexOf(between[1]!);
    const b = order.indexOf(between[2]!);
    if (Math.abs(a - b) === 1) return Math.min(a, b) * 2 + 1;
  }
  const on = /^(?:on\W+)?(?:the\W+)?(red|orange|green|blue|purple)(?:\W+line)?$/.exec(p);
  if (on) return order.indexOf(on[1]!) * 2;
  return null;
}

const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];
const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const MAJOR_BY_FLATS = ["C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"];
const MAJOR_BY_SHARPS = ["C", "G", "D", "A", "E", "B", "F#", "C#"];
const MINOR_BY_FLATS = ["A", "D", "G", "C", "F", "Bb", "Eb", "Ab"];
const MINOR_BY_SHARPS = ["A", "E", "B", "F#", "C#", "G#", "D#", "A#"];

export interface KeySignature {
  type: "flats" | "sharps" | "none";
  count: number;
}

function keySignatureAccidentals(sig: KeySignature): Map<string, string> {
  const m = new Map<string, string>();
  const n = Math.max(0, Math.min(7, Math.round(sig.count)));
  if (sig.type === "flats") FLAT_ORDER.slice(0, n).forEach((l) => m.set(l, "b"));
  if (sig.type === "sharps") SHARP_ORDER.slice(0, n).forEach((l) => m.set(l, "#"));
  return m;
}

/** Name the key from its signature, choosing the relative minor if the tune ends on it. */
export function keyNameFor(sig: KeySignature, finalChord: string | undefined): string {
  const n = Math.max(0, Math.min(7, Math.round(sig.count)));
  const major = (sig.type === "sharps" ? MAJOR_BY_SHARPS : MAJOR_BY_FLATS)[sig.type === "none" ? 0 : n]!;
  const minor = (sig.type === "sharps" ? MINOR_BY_SHARPS : MINOR_BY_FLATS)[sig.type === "none" ? 0 : n]!;
  const last = finalChord ? parseChord(finalChord) : null;
  if (last && (last.family === "minor" || last.family === "minor-major") && last.root === noteNameToPc(minor)) return `${minor} minor`;
  return major;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * A direction to the bass, however it was reported: the word asked for, or the words on the
 * page copied out ("Bass continues similie, follow changes").
 */
export function bassCueOf(raw: unknown): "simile" | "walk" | undefined {
  if (typeof raw !== "string") return undefined;
  const t = raw.toLowerCase();
  if (/\bwalk/.test(t)) return "walk";
  if (/simil|\bsim\b|contin|\bcont\b|ostinato|\bsame\b|as before/.test(t)) return "simile";
  return undefined;
}
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

interface RawBar {
  /** Line of the page (0-based) and bar within it, for messages and for pairing with measurements. */
  line: number;
  barInLine: number;
  /** A line in bass clef is a bass part for the line of melody above it. */
  bass: boolean;
  /** A direction to the bass written at this bar. */
  bassCue?: "simile" | "walk";
  repeatStart: boolean;
  repeatEnd: boolean;
  ending: number | null;
  section?: string;
  chords: { symbol: string; beats: number }[];
  notes: {
    step: number | null;
    pos: "rest" | "note";
    acc: string;
    beats: number;
    tie: boolean;
    /** The notehead on the page this note was matched with, once heights have been measured. */
    seen?: MeasuredNote;
    /** Set where a note was read but no head was matched to it: where to say so, unless a tie settles it. */
    unmeasured?: string;
  }[];
}

/**
 * Combine the replies of all requests (in page order) into a playable chart.
 * Each reply covers some consecutive lines of the page.
 */
export interface BuildOptions {
  /** Noteheads the app measured on each line of the page, in page order. */
  measured?: (MeasuredLine | undefined)[];
  /** How many lines each reply was sent, so line numbers stay right if a reply returns too few or too many. */
  linesPerReply?: number[];
  /** For a tune on several pages: how many lines each page has, so that messages can say "Page 2, line 3". */
  linesPerPage?: number[];
  /** The measured lines hold only the notes of the music: what stands before it (clef, signatures) has been taken out already. */
  prefixDone?: boolean;
}

/** How a line is named in messages: by its number, and by its page where there are several. */
function lineNamer(linesPerPage: number[] | undefined): (line: number) => string {
  const pages = (linesPerPage ?? []).filter((n) => n > 0);
  if (pages.length < 2) return (line) => `Line ${line + 1}`;
  return (line) => {
    let left = line;
    for (const [page, count] of pages.entries()) {
      if (left < count) return `Page ${page + 1}, line ${left + 1}`;
      left -= count;
    }
    return `Line ${line + 1}`;
  };
}

/**
 * Whether a measured head is probably not a notehead at all: its height didn't settle on a
 * line or a space, or it is squeezed against a neighbour (two notes of a melody are never
 * closer than a head's width) and is the less tidy of the two. Flat and sharp signs, the
 * pocket under a flag and blots of ink all measure like this.
 */
function isDoubtful(heads: MeasuredNote[], j: number): boolean {
  const h = heads[j]!;
  if (Math.abs(h.residual) >= 0.3) return true;
  for (const k of [j - 1, j + 1]) {
    const other = heads[k];
    if (other && Math.abs(other.x - h.x) < 1.15 && Math.abs(h.residual) > Math.abs(other.residual)) return true;
  }
  return false;
}

/**
 * When a reply covers fewer lines than it was sent (the model left one out, say an empty
 * staff), decide which of the lines sent each of its lines is: the ones whose bars and
 * noteheads fit best, keeping the order. Returns an index into the lines sent for each line read.
 */
function alignLines(read: unknown[], sent: (MeasuredLine | undefined)[]): number[] {
  const n = read.length;
  const m = sent.length;
  if (n >= m || n === 0) return read.map((_, i) => i);
  const shape = (line: unknown) => {
    const bars = arr(obj(line).bars).filter((b) => arr(obj(b).notes).length || arr(obj(b).chords).length);
    const notes = bars.flatMap((b) => arr(obj(b).notes)).filter((x) => String(obj(x).pos).toLowerCase().trim() !== "rest");
    return { bars: bars.length, notes: notes.length, hollow: notes.filter((x) => Number(obj(x).beats) >= 2).length };
  };
  const cost = (i: number, j: number) => {
    const a = shape(read[i]);
    const b = sent[j];
    if (!b) return 0;
    return Math.abs(a.bars - (b.barLines.length + 1)) + 0.3 * Math.abs(a.notes - b.notes.length) + 0.5 * Math.abs(a.hollow - b.notes.filter((x) => x.hollow).length);
  };
  // best[i][j]: least cost of placing the first i lines read among the first j lines sent.
  const best: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity));
  for (let j = 0; j <= m; j++) best[0]![j] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = i; j <= m; j++) best[i]![j] = Math.min(best[i]![j - 1]!, best[i - 1]![j - 1]! + cost(i - 1, j - 1));
  }
  const at = new Array<number>(n).fill(0);
  for (let i = n, j = m; i > 0; j--) {
    if (best[i]![j] !== best[i]![j - 1]) at[--i] = j - 1;
  }
  return at;
}

/**
 * Pair the notes the model read in one stretch of music with the noteheads measured
 * there. Returns, for each model note, the measurement it matches (or null).
 */
export function pairNotes(
  model: { step: number | null; hollow: boolean }[],
  measured: MeasuredNote[],
): (MeasuredNote | null)[] {
  // Same number of heads both ways: they are the same notes, left to right.
  if (model.length === measured.length) return measured.slice();
  // Otherwise line them up, allowing the measurement to contain strays (a blot, a rest)
  // and the model to contain notes the measurement missed.
  const n = model.length;
  const m = measured.length;
  const SKIP_MODEL = 2.4;
  // Setting a measured head aside costs less when it looks like a stray anyway.
  const skip = measured.map((_, j) => (isDoubtful(measured, j) ? 0.35 : 1.0));
  const cost = (i: number, j: number) => {
    const a = model[i]!;
    const b = measured[j]!;
    // Whether a head is hollow or solid is read reliably on both sides, so a mismatch there
    // weighs heavily. The model's idea of the height is only a rough guide.
    return (a.step === null ? 0.8 : 0.4 * Math.min(Math.abs(a.step - b.step), 3)) + (a.hollow !== b.hollow ? 2.0 : 0) + (skip[j]! < 1 ? 0.5 : 0);
  };
  const D: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) D[i]![0] = i * SKIP_MODEL;
  for (let j = 1; j <= m; j++) D[0]![j] = D[0]![j - 1]! + skip[j - 1]!;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      D[i]![j] = Math.min(D[i - 1]![j - 1]! + cost(i - 1, j - 1), D[i - 1]![j]! + SKIP_MODEL, D[i]![j - 1]! + skip[j - 1]!);
    }
  }
  const out: (MeasuredNote | null)[] = new Array<MeasuredNote | null>(n).fill(null);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (Math.abs(D[i]![j]! - (D[i - 1]![j - 1]! + cost(i - 1, j - 1))) < 1e-9) {
      out[i - 1] = measured[j - 1]!;
      i--;
      j--;
    } else if (Math.abs(D[i]![j]! - (D[i]![j - 1]! + skip[j - 1]!)) < 1e-9) j--;
    else i--;
  }
  return out;
}

export function buildChartFromLines(replies: unknown[], options: BuildOptions = {}): LeadSheetReadResult & { barsWithMelody: number } {
  const uncertainties: string[] = [];
  const named = lineNamer(options.linesPerPage);
  let title: string | undefined;
  let composer: string | undefined;
  let sig: KeySignature | null = null;
  let time: { beats: number; unit: number } | null = null;
  const raw: RawBar[] = [];
  let lineNo = 0;
  let replyStart = 0;

  replies.forEach((reply, replyIndex) => {
    const r = obj(reply);
    lineNo = replyStart;
    const sent = options.linesPerReply?.[replyIndex];
    title ??= str(r.title);
    composer ??= str(r.composer);
    const ks = obj(r.key_signature);
    if (!sig && (ks.type === "flats" || ks.type === "sharps" || ks.type === "none")) {
      sig = { type: ks.type, count: ks.type === "none" ? 0 : Number(ks.count) || 0 };
    }
    const ts = obj(r.time_signature);
    if (!time && Number(ts.beats) > 0) time = { beats: Math.round(Number(ts.beats)), unit: [2, 4, 8].includes(Number(ts.unit)) ? Number(ts.unit) : 4 };
    for (const u of arr(r.uncertain)) {
      if (typeof u !== "string" || !u.trim()) continue;
      // Doubts about where a notehead sits are settled by measuring it.
      if (options.measured?.length && /\b(red|orange|green|blue|purple|ledger)\b/i.test(u)) continue;
      uncertainties.push(u.trim());
    }

    const linesRead = arr(r.lines);
    const placed =
      sent !== undefined && options.measured?.length ? alignLines(linesRead, options.measured.slice(replyStart, replyStart + sent)) : linesRead.map((_, i) => i);
    if (sent !== undefined && linesRead.length < sent && linesRead.length > 0) {
      uncertainties.push(`${sent} lines of the page were sent together but ${linesRead.length} came back; they were matched to the page by their bars and notes. Check that no line is missing.`);
    }
    for (const [lineIndex, line] of linesRead.entries()) {
      lineNo = replyStart + placed[lineIndex]! + 1;
      const bass = String(obj(line).clef ?? "").toLowerCase().trim() === "bass";
      let kept = 0;
      arr(obj(line).bars).forEach((b, barInLine) => {
        const bo = obj(b);
        const notes = arr(bo.notes)
          .map((n) => {
            const no = obj(n);
            const beats = snapBeats(Number(no.beats));
            if (!(beats > 0)) return null;
            const step = parsePosition(no.pos);
            const pos = typeof no.pos === "string" && no.pos.toLowerCase().trim() === "rest" ? "rest" : "note";
            return { step, pos, acc: String(no.acc ?? "none").toLowerCase(), beats, tie: no.tie === true };
          })
          .filter((n): n is RawBar["notes"][number] => n !== null);
        const chords = arr(bo.chords)
          .map((c) => ({ symbol: tidyChordSymbol(str(obj(c).symbol) ?? ""), beats: Number(obj(c).beats) || 0 }))
          .filter((c) => c.symbol);
        if (notes.length === 0 && chords.length === 0) return; // an empty slot (e.g. the clef area)
        const signs = Number(bo.acc_count) || 0;
        const assigned = notes.filter((n) => n.acc === "flat" || n.acc === "sharp" || n.acc === "natural").length;
        if (signs > assigned) {
          uncertainties.push(`${named(lineNo - 1)}, bar ${barInLine + 1}: an accidental sign may not have been attached to its note; check that bar.`);
        }
        const end = String(bo.bar_end ?? "single").toLowerCase();
        const ending = Number(bo.ending);
        // (Asked for bar by bar; taken from the line too, for its first bar, if that is where it was put.)
        const cue = bassCueOf(bo.bass_cue) ?? (barInLine === 0 ? bassCueOf(obj(line).bass_cue) : undefined);
        raw.push({
          line: lineNo - 1,
          barInLine: kept++,
          bass,
          repeatStart: bo.repeat_start === true,
          repeatEnd: end.includes("repeat"),
          ending: ending === 1 || ending === 2 ? ending : null,
          section: str(bo.section),
          chords,
          notes,
          ...(cue ? { bassCue: cue } : {}),
        });
      });
    }
    replyStart = sent !== undefined ? replyStart + sent : lineNo;
  });

  // (Read back through wider types: they were assigned inside the loop above.)
  const timeRead = time as { beats: number; unit: number } | null;
  const sigRead = sig as KeySignature | null;
  const beats = timeRead?.beats && timeRead.beats <= 12 ? timeRead.beats : 4;
  const unit = timeRead?.unit ?? 4;
  const keyAcc = keySignatureAccidentals(sigRead ?? { type: "none", count: 0 });

  // --- heights: replace the model's estimate of each note with the measured one ---
  const lineNumbers = [...new Set(raw.map((b) => b.line))];
  /** The line of melody a bass line is written under: the nearest line above it that is not a bass line. */
  const bassLines = new Set(raw.filter((b) => b.bass).map((b) => b.line));
  const melodyLineOf = (line: number) => {
    for (let l = line - 1; l >= 0; l--) if (lineNumbers.includes(l) && !bassLines.has(l)) return l;
    return -1;
  };
  for (const line of lineNumbers) {
    const m = options.measured?.[line];
    if (!m) continue;
    const bars = raw.filter((b) => b.line === line);
    const low = bassLines.has(line);
    const nameOf = (step: number) => {
      const { letter, octave } = stepToNatural(step - (low ? BASS_CLEF_STEPS : 0));
      return `${letter}${keyAcc.get(letter) ?? ""}${octave}`;
    };
    // After a clef come the key signature and (on the first line) the time signature:
    // nothing measured in that stretch is a note or a bar line.
    // (Widths in staff spaces: clef about 4, one per sharp or flat, time signature about 2.6, and a little air.)
    // A bass clef does not reach outside the staff as a treble clef does, so it is not seen by measuring;
    // but a line read as a bass part always starts with one, and with the time signature if its melody line does.
    const first = line === 0 || (low && melodyLineOf(line) === 0);
    const prefix = options.prefixDone ? 0 : m.hasClef || low ? 4 + Math.min(7, sigRead?.count ?? 0) + (first && timeRead ? 2.6 : 0) + 0.8 : 0;
    const heads = m.notes.filter((n) => n.x >= prefix);
    const barLines = m.barLines.filter((x) => x >= prefix);
    const pitched = (b: RawBar) => b.notes.filter((n) => n.pos === "note");
    type Pairing = { where: string; notes: RawBar["notes"]; found: MeasuredNote[]; pairs: (MeasuredNote | null)[]; leading: boolean }[];
    const pair = (where: string, notes: RawBar["notes"], found: MeasuredNote[], leading: boolean): Pairing[number] => ({
      where,
      notes,
      found,
      leading,
      pairs: pairNotes(notes.map((n) => ({ step: n.step, hollow: n.beats >= 2 - 0.01 })), found),
    });
    /** How far the measured heights are from what the model saw, on average: a sanity check on the pairing. */
    const disagreement = (p: Pairing) => {
      let sum = 0;
      let count = 0;
      for (const g of p) {
        g.notes.forEach((n, k) => {
          const hit = g.pairs[k];
          if (hit && n.step !== null) {
            sum += Math.abs(hit.step - n.step);
            count++;
          } else if (!hit) {
            sum += 2;
            count++;
          }
        });
      }
      return count ? sum / count : 0;
    };
    const wholeLine: Pairing = [pair(named(line), bars.flatMap(pitched), heads, m.hasClef || low)];
    let chosen = wholeLine;
    if (barLines.length + 1 === bars.length) {
      // The bar lines agree with the bars that were read: pair bar by bar, unless that fits
      // clearly worse than pairing the line as a whole (a sign the bar lines were misjudged).
      const byBar: Pairing = bars.map((bar, k) =>
        pair(`${named(line)}, bar ${k + 1}`, pitched(bar), heads.filter((h) => barLines.filter((x) => x < h.x).length === k), k === 0 && (m.hasClef || low)),
      );
      if (disagreement(byBar) <= disagreement(wholeLine) + 0.5) chosen = byBar;
    }
    for (const g of chosen) {
      g.notes.forEach((n, k) => {
        const hit = g.pairs[k];
        if (!hit) {
          n.unmeasured = g.where;
          return;
        }
        n.step = hit.step;
        n.seen = hit;
        // The measurement also looks for a sign in front of each head; say so if one was seen but not read.
        if (hit.sign && n.acc !== "flat" && n.acc !== "sharp" && n.acc !== "natural") {
          uncertainties.push(
            `${g.where}: there looks to be ${hit.sign === 2 ? "a sharp or natural" : "a flat"} sign in front of note ${k + 1} that wasn't read; check it.`,
          );
        }
        if (Math.abs(hit.residual) >= 0.35) {
          const other = hit.step + (hit.residual > 0 ? 1 : -1);
          uncertainties.push(`${g.where}: a note sits between ${nameOf(hit.step)} and ${nameOf(other)} on the page; used ${nameOf(hit.step)}.`);
        }
      });
      // Heads measured here that no note was read for. Most are not notes: a flat or sharp sign
      // in front of a note that has one, the pocket of ink where a flag meets a bar line, a blot.
      // Only a clean, free-standing head that went unread is worth a warning.
      const used = new Set(g.pairs.filter((h): h is MeasuredNote => h !== null));
      const signed = g.notes.flatMap((n, k) => (g.pairs[k] && (n.acc === "flat" || n.acc === "sharp" || n.acc === "natural") ? [g.pairs[k]!] : []));
      const unexplained = g.found.filter((h, j) => {
        if (used.has(h)) return false;
        if (isDoubtful(g.found, j)) return false;
        if (m.barLines.some((x) => Math.abs(x - h.x) < 1.3)) return false;
        if (signed.some((s) => s.x - h.x > 0.4 && s.x - h.x < 2.8)) return false;
        return true;
      }).length;
      if (unexplained > 0) {
        const seen = g.notes.length + unexplained;
        uncertainties.push(
          `${g.where}: the page seems to show ${seen} noteheads but ${g.notes.length} ${g.notes.length === 1 ? "was" : "were"} read; check for a missing note.`,
        );
      }
    }
  }

  if (options.measured?.length) {
    // --- ties: both notes of a tie are the same pitch, so a height measured on one serves the other ---
    const share = (from: RawBar["notes"][number], to: RawBar["notes"][number]) => {
      if (to.pos !== "note" || from.pos !== "note" || from.step === null) return;
      if (from.unmeasured || !to.unmeasured) return; // only a measured (or settled) note fills in an unmeasured one
      to.step = from.step;
      delete to.unmeasured;
    };
    // (The melody and a bass line are each followed on their own: a tie joins notes of one part.)
    for (const part of [raw.filter((b) => !b.bass), raw.filter((b) => b.bass)]) {
      const inOrder = part.flatMap((b) => b.notes);
      for (let i = 0; i + 1 < inOrder.length; i++) if (inOrder[i]!.tie) share(inOrder[i]!, inOrder[i + 1]!);
      for (let i = inOrder.length - 2; i >= 0; i--) if (inOrder[i]!.tie) share(inOrder[i + 1]!, inOrder[i]!);
      for (const n of inOrder) {
        if (n.unmeasured) uncertainties.push(`${n.unmeasured}: one note couldn't be measured on the page, so its pitch is an estimate.`);
      }
    }

    // --- lengths: a solid head is shorter than a half note, a hollow one is a half note or longer ---
    // Where the lengths read contradict the heads on the page, and exactly one way of putting that
    // right still fills the bar, take it: a dotted half read for a dotted quarter, an eighth for a half.
    for (const rb of raw) {
      const odd = rb.notes.filter((n) => n.pos === "note" && n.seen && n.beats >= 2 - 0.01 !== n.seen.hollow);
      if (odd.length === 0) continue;
      const where = `${named(rb.line)}, bar ${rb.barInLine + 1}`;
      const total = rb.notes.reduce((a, n) => a + n.beats, 0);
      const choices = odd.map((n) =>
        n.seen!.hollow ? (n.beats === 1 ? [2] : n.beats === 1.5 ? [3] : [2, 3, 4]) : n.beats === 3 ? [1.5, 0.75] : n.beats === 4 ? [1, 1.5, 0.5] : [1, 0.5],
      );
      const fits: number[][] = [];
      const walk = (k: number, picked: number[], sum: number) => {
        if (k === odd.length) {
          if (Math.abs(sum - beats) < 0.02) fits.push(picked);
          return;
        }
        for (const c of choices[k]!) walk(k + 1, [...picked, c], sum - odd[k]!.beats + c);
      };
      if (Math.abs(total - beats) < 0.02) walk(0, [], total);
      if (fits.length === 1) {
        odd.forEach((n, k) => (n.beats = fits[0]![k]!));
        uncertainties.push(`${where}: the note lengths read didn't match the noteheads (solid or hollow) and were corrected to fit; check the rhythm of that bar.`);
      } else {
        uncertainties.push(`${where}: a note's length doesn't match its notehead (solid or hollow); check the rhythm of that bar.`);
      }
    }
  }

  // --- pitches: key signature, accidentals lasting the bar, ties ---
  const unknown = new Set<string>();
  const adjusted: number[] = [];
  let lastChord = "N.C.";
  let hasPickup = false;

  /**
   * One bar of one part (the melody, or a bass line) as notes with their names. `tied` carries the
   * pitch a tie was started on from one bar of that part to the next.
   */
  const voice = (rb: RawBar, barBeats: number, isPickup: boolean, tied: { pitch: string | null }, onAdjusted: () => void): MelodyNote[] => {
    const inBar = new Map<string, string>(); // "B4" -> accidental set earlier in this bar
    let melody: MelodyNote[] = rb.notes.map((n, k) => {
      if (n.step === null) {
        if (n.pos === "note") uncertainties.push(`${named(rb.line)}, bar ${rb.barInLine + 1}: a note couldn't be placed and became a rest.`);
        tied.pitch = null;
        return { pitch: null, beats: n.beats };
      }
      const { letter, octave } = stepToNatural(n.step - (rb.bass ? BASS_CLEF_STEPS : 0));
      const slot = `${letter}${octave}`;
      let pitch: string;
      if (k === 0 && tied.pitch && tied.pitch.replace(/[#b]/g, "") === slot && n.acc === "none") {
        pitch = tied.pitch; // the end of a tie keeps the pitch it started with
      } else {
        if (n.acc === "flat") inBar.set(slot, "b");
        else if (n.acc === "sharp") inBar.set(slot, "#");
        else if (n.acc === "natural") inBar.set(slot, "");
        const acc = inBar.has(slot) ? inBar.get(slot)! : (keyAcc.get(letter) ?? "");
        pitch = `${letter}${acc}${octave}`;
      }
      tied.pitch = n.tie ? pitch : null;
      const note: MelodyNote = { pitch, beats: n.beats };
      if (n.tie) note.tie = true;
      return note;
    });

    // Make the bar add up.
    if (melody.length && !isPickup) {
      let sum = melody.reduce((a, n) => a + n.beats, 0);
      if (Math.abs(sum - barBeats) > 0.02) {
        onAdjusted();
        while (sum > barBeats + 0.02 && melody.length) {
          const last = melody[melody.length - 1]!;
          const over = sum - barBeats;
          if (last.beats > over + 0.02) {
            last.beats = snapBeats(last.beats - over);
            sum = barBeats;
          } else {
            sum -= last.beats;
            melody.pop();
          }
        }
        if (sum < barBeats - 0.02) melody.push({ pitch: null, beats: snapBeats(barBeats - sum) });
      }
    }
    return melody.some((n) => n.pitch) ? melody : [];
  };

  // The bars of the tune are the bars of the melody's lines; a bass line is added to them afterwards.
  const upper = raw.filter((b) => !b.bass);
  const melodyTie = { pitch: null as string | null };
  const built: (Bar & { _raw: RawBar })[] = upper.map((rb, index) => {
    const total = rb.notes.reduce((a, n) => a + n.beats, 0);
    const isPickup = index === 0 && rb.notes.length > 0 && total < beats - 0.02 && upper.length > 1;
    if (isPickup) hasPickup = true;
    const barBeats = isPickup ? snapBeats(total) : beats;
    const melody = voice(rb, barBeats, isPickup, melodyTie, () => adjusted.push(index));

    // Chords: nothing written means the previous chord carries on.
    let chords = rb.chords.length ? rb.chords : isPickup ? [{ symbol: "N.C.", beats: barBeats }] : [{ symbol: lastChord, beats: barBeats }];
    chords = chords.map((c) => ({ symbol: isNoChord(c.symbol) ? "N.C." : c.symbol, beats: Math.max(1, Math.round(c.beats)) }));
    for (const c of chords) if (!isNoChord(c.symbol) && !parseChord(c.symbol)) unknown.add(c.symbol);
    if (!isPickup && chords.reduce((a, c) => a + c.beats, 0) !== barBeats) chords = distribute(chords.map((c) => c.symbol), barBeats);
    if (isPickup) chords = [{ symbol: chords[0]!.symbol, beats: barBeats }];
    lastChord = chords[chords.length - 1]!.symbol;

    const bar: Bar & { _raw: RawBar } = { chords, _raw: rb };
    if (melody.length) bar.melody = melody;
    if (rb.bassCue) bar.bassCue = rb.bassCue;
    if (isPickup) bar.pickup = true;
    return bar;
  });

  // --- a bass line: each of its bars belongs to the bar of melody written above it ---
  const bassTie = { pitch: null as string | null };
  for (const rb of raw.filter((b) => b.bass)) {
    const above = melodyLineOf(rb.line);
    const partner = built.find((b) => b._raw.line === above && b._raw.barInLine === rb.barInLine);
    const where = `${named(rb.line)}, bar ${rb.barInLine + 1}`;
    if (!partner) {
      uncertainties.push(`${where}: a bar of the bass line has no bar of melody above it and was left out.`);
      bassTie.pitch = null;
      continue;
    }
    if (rb.bassCue) partner.bassCue ??= rb.bassCue;
    const barBeats = partner.chords.reduce((a, c) => a + c.beats, 0);
    const notes = voice(rb, barBeats, partner.pickup === true, bassTie, () =>
      uncertainties.push(`${where}: the bass line's rhythm didn't add up; lengths were adjusted, so check it.`),
    );
    if (notes.length) partner.bass = notes;
  }

  // --- form: expand repeats and endings ---
  const order = expandRepeats(built.map((b) => b._raw));
  const sections: Section[] = [];
  let current: Section | null = null;
  order.forEach((idx, k) => {
    const src = built[idx]!;
    const label = src._raw.section;
    const onlyPickupSoFar = current !== null && current.bars.length === 1 && current.bars[0]!.pickup === true;
    if (!current) {
      current = { label, bars: [] };
      sections.push(current);
    } else if (label && onlyPickupSoFar && !current.label) {
      current.label = label; // the pickup belongs with the section it leads into
    } else if (label) {
      current = { label, bars: [] };
      sections.push(current);
    }
    const bar: Bar = { chords: src.chords.map((c) => ({ ...c })) };
    if (src.melody) bar.melody = src.melody.map((n) => ({ ...n }));
    if (src.bass) bar.bass = src.bass.map((n) => ({ ...n }));
    if (src.bassCue) bar.bassCue = src.bassCue;
    if (src.pickup && k === 0) bar.pickup = true;
    current.bars.push(bar);
  });

  if (adjusted.length) {
    const nums = adjusted.map((i) => i + (hasPickup ? 0 : 1));
    uncertainties.push(
      `Rhythm didn't add up in bar${nums.length > 1 ? "s" : ""} ${nums.join(", ")} (as written on the page); lengths were adjusted, so check ${nums.length > 1 ? "them" : "it"}.`,
    );
  }

  const allBars = sections.flatMap((s) => s.bars);
  const finalChord = allBars[allBars.length - 1]?.chords.slice(-1)[0]?.symbol;
  return {
    chart: {
      title,
      composer,
      key: sigRead ? keyNameFor(sigRead, finalChord) : undefined,
      timeSignature: { beats, unit },
      sections: sections.filter((s) => s.bars.length > 0),
    },
    uncertainties,
    unknownSymbols: [...unknown],
    barsWithMelody: allBars.filter((b) => b.melody?.length).length,
  };
}

/**
 * Play order for bars written with repeat signs and 1st/2nd endings.
 * Handles the usual lead-sheet cases; anything else plays straight through.
 */
export function expandRepeats(bars: { repeatStart: boolean; repeatEnd: boolean; ending: number | null }[]): number[] {
  const out: number[] = [];
  let start = 0; // where the current repeat goes back to
  let i = 0;
  let pass = 1;
  let guard = 0;
  while (i < bars.length && guard++ < bars.length * 4) {
    const b = bars[i]!;
    if (b.repeatStart && pass === 1) start = i;
    if (pass === 2 && b.ending === 1) {
      // Second time through: skip the first ending.
      while (i < bars.length && bars[i]!.ending === 1) i++;
      pass = 1;
      start = i;
      continue;
    }
    out.push(i);
    if (b.repeatEnd && pass === 1) {
      pass = 2;
      i = start;
      continue;
    }
    if (b.repeatEnd && pass === 2) {
      pass = 1;
      start = i + 1;
    }
    i++;
  }
  return out;
}
