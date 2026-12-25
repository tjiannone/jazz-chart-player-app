import { parseChord } from "@jcp/core";
import { guesses, type Guess } from "./glyphs";
import type { Glyph, Word } from "./text";

/**
 * Chord symbols from the words above a staff: each glyph's likeliest characters, put together
 * into the likeliest string that is a chord. A word that makes no chord is other writing
 * (a tempo, a title, a triplet's 3) and is left out.
 */

export interface ReadChord {
  symbol: string;
  /** Left edge and right edge on the page. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** How unsure the reading is: the mean unlikeness of its glyphs. */
  cost: number;
}

/** Characters as they are written in a chord symbol, from the character a glyph was matched to. */
const PLAIN: Record<string, string> = { "♯": "#", "♭": "b", "△": "Δ", "∆": "Δ", "–": "-", "−": "-", "Ø": "ø", "º": "°" };
const ROOTS = "ABCDEFG";

/**
 * Whether a string could be the beginning of a chord symbol: a root, then any run of the words
 * and signs chords are made of, the last of which may be unfinished.
 */
const BEGINNING = /^[A-G][b#]?(?:maj|min|dim|aug|sus|add|alt|ma|mi|m|M|Δ|°|ø|o|\+|-|\d|b|#|\(|\)|,|\/(?:[A-G][b#]?)?)*(?:d|di|a|au|ad|al|s|su)?$/;

/** The ways a glyph's guessed character can stand in a chord symbol, each with what it adds to the cost. */
function forms(guess: Guess, tall: boolean): { text: string; cost: number }[] {
  const ch = PLAIN[guess.ch] ?? guess.ch;
  if (/[A-Za-z]/.test(ch) && ch !== "b") {
    const out: { text: string; cost: number }[] = [];
    const upper = ch.toUpperCase();
    const lower = ch.toLowerCase();
    // A capital can be a bass note after a slash; a capital M alone is major, a small one minor.
    if (ROOTS.includes(upper)) out.push({ text: upper, cost: guess.cost });
    if (upper === "M") out.push({ text: "M", cost: guess.cost + (ch === "M" && tall ? 0 : 0.03) });
    // (o, O and 0 all stand for the diminished circle; l, I and 1 for a one.)
    if (lower === "o") out.push({ text: "°", cost: guess.cost + 0.004 });
    if (lower === "l" || lower === "i") out.push({ text: "1", cost: guess.cost + (ch === "I" ? 0.02 : 0.006) });
    out.push({ text: lower, cost: guess.cost + (ch === "M" && tall ? 0.02 : 0) });
    return out;
  }
  if (ch === "0") return [{ text: "°", cost: guess.cost + 0.004 }];
  if (ch === "1") return [{ text: "1", cost: guess.cost }, { text: "l", cost: guess.cost + 0.02 }, { text: "i", cost: guess.cost + 0.02 }];
  if (ch === "5") return [{ text: "5", cost: guess.cost }, { text: "s", cost: guess.cost + 0.012 }];
  if (ch === "6") return [{ text: "6", cost: guess.cost }, { text: "G", cost: guess.cost + 0.02 }];
  if (ch === "b") return [{ text: "b", cost: guess.cost }];
  return [{ text: ch, cost: guess.cost }];
}

/** Tidy a symbol as read into the plain way of writing it, where that says the same chord. */
function plain(symbol: string): string {
  const tidy = symbol
    .replace(/Δ(?=\d)/, "maj")
    .replace(/Δ/, "maj7")
    .replace(/ø7?/, "m7b5")
    .replace(/°/, "dim")
    .replace(/^([A-G][b#]?)-/, "$1m");
  const a = parseChord(symbol);
  const b = parseChord(tidy);
  return a && b && a.root === b.root && a.bass === b.bass && a.intervals.join() === b.intervals.join() ? tidy : symbol;
}

interface State {
  text: string;
  cost: number;
  /** Glyphs read so far (a glyph read as two letters counts twice). */
  n: number;
}

/** The chord a run of glyphs spells, if they spell one. */
function spell(glyphs: Glyph[]): { symbol: string; cost: number } | null {
  if (glyphs.length === 0 || glyphs.length > 12) return null;
  // (Every chord is a word; a long run of marks with no chord in sight is a line of text.)
  const root = glyphs[0]!;
  const rootHeight = root.y1 - root.y0 + 1;
  // Specks (a full stop, a stray dot) say nothing in a chord.
  const speck = (g: Glyph) => g.x1 - g.x0 + 1 <= 0.26 * rootHeight && g.y1 - g.y0 + 1 <= 0.26 * rootHeight;
  const optionsFor = (glyph: Glyph): { text: string; cost: number }[] => {
    const h = glyph.y1 - glyph.y0 + 1;
    const w = glyph.x1 - glyph.x0 + 1;
    // A short flat stroke is a minus, whatever it most looks like once stretched over the grid.
    if (h <= 0.3 * rootHeight && w >= 1.7 * h) return [{ text: "-", cost: 0.01 }];
    return guesses(glyph, undefined, 5, h / rootHeight).flatMap((guess) => forms(guess, h >= 0.85 * rootHeight));
  };
  const extend = (beam: State[], glyph: Glyph, extra: number): State[] => {
    const options = optionsFor(glyph);
    const next: State[] = [];
    for (const state of beam) {
      for (const option of options) {
        const text = state.text + option.text;
        if (!BEGINNING.test(text)) continue;
        // (After an M, a stroke is the i of "mi" far sooner than the 1 of a major eleventh.)
        const unlikely = option.text === "1" && /^[A-G][b#]?[Mm]$/.test(state.text) ? 0.03 : 0;
        next.push({ text, cost: state.cost + option.cost + extra + unlikely, n: state.n + 1 });
      }
    }
    return next;
  };
  const trim = (states: State[]): State[] => {
    states.sort((a, b) => a.cost / a.n - b.cost / b.n);
    // (The same string can be reached two ways: keep the cheaper.)
    const seen = new Set<string>();
    return states.filter((s) => !seen.has(s.text) && seen.add(s.text)).slice(0, 40);
  };
  const CUT = 0.012; // what cutting a mark in two adds to the cost: a whole letter is likelier than two halves
  const rootOptions = (glyph: Glyph, extra: number): State[] => guesses(glyph, (ch) => ROOTS.includes(ch), 3).map((g) => ({ text: g.ch, cost: g.cost + extra, n: 1 }));
  let beam: State[] = [];
  glyphs.forEach((glyph, index) => {
    if (index > 0 && speck(glyph)) return;
    const first = index === 0;
    if (!glyph.cuts?.length || !glyph.part) {
      beam = trim(first ? rootOptions(glyph, 0) : extend(beam, glyph, 0));
      return;
    }
    // A mark that could be several letters run together: every way of cutting it at its waists.
    const ends = glyph.cuts.length + 1;
    const at: State[][] = Array.from({ length: ends + 1 }, () => []);
    at[0] = beam;
    for (let from = 0; from < ends; from++) {
      if (!first && at[from]!.length === 0) continue;
      // (No letter spans more than three waists.)
      for (let to = from + 1; to <= Math.min(ends, from + 4); to++) {
        const whole = from === 0 && to === ends;
        const part = whole ? glyph : glyph.part(from, to);
        if (!part || speck(part)) continue;
        const extra = whole ? 0 : CUT;
        const next = first && from === 0 ? rootOptions(part, extra) : extend(at[from]!, part, extra);
        at[to] = trim([...at[to]!, ...next]);
      }
    }
    beam = at[ends]!;
  });
  if (beam.length === 0) return null;
  for (const state of beam) {
    const symbol = state.text.replace(/^([A-G][b#]?)MI/, "$1mi");
    if (parseChord(symbol)) return { symbol: plain(symbol), cost: state.cost / state.n };
  }
  return null;
}

/** How unsure a reading may be and still be taken for a chord. */
const UNSURE = 0.11;

/** The chords among the words above a staff, left to right. */
export function chordsOf(words: Word[]): ReadChord[] {
  const out: ReadChord[] = [];
  for (const word of words) {
    const glyphs = word.glyphs;
    const box = (from: number, to: number) => ({
      x0: Math.min(...glyphs.slice(from, to).map((g) => g.x0)),
      x1: Math.max(...glyphs.slice(from, to).map((g) => g.x1)),
      y0: Math.min(...glyphs.slice(from, to).map((g) => g.y0)),
      y1: Math.max(...glyphs.slice(from, to).map((g) => g.y1)),
    });
    // "N.C.": no chord.
    const letters = glyphs.filter((gl) => gl.y1 - gl.y0 + 1 > 0.4 * (word.y1 - word.y0 + 1));
    if (letters.length === 2) {
      const n = guesses(letters[0]!, undefined, 1)[0];
      const c = guesses(letters[1]!, undefined, 2);
      if (n && n.ch === "N" && n.cost <= UNSURE && c.some((q) => q.ch === "C" && q.cost <= UNSURE)) {
        out.push({ symbol: "N.C.", cost: n.cost, ...box(0, glyphs.length) });
        continue;
      }
    }
    const whole = spell(glyphs);
    if (whole && whole.cost <= UNSURE) {
      out.push({ ...whole, ...box(0, glyphs.length) });
      continue;
    }
    // Two chords written close together read as one word: try it as two.
    let best: { at: number; a: { symbol: string; cost: number }; b: { symbol: string; cost: number } } | null = null;
    for (let at = 1; at < glyphs.length; at++) {
      const a = spell(glyphs.slice(0, at));
      const b = a && spell(glyphs.slice(at));
      if (a && b && a.cost <= UNSURE && b.cost <= UNSURE && (!best || a.cost + b.cost < best.a.cost + best.b.cost)) best = { at, a, b };
    }
    if (best) {
      out.push({ ...best.a, ...box(0, best.at) }, { ...best.b, ...box(best.at, glyphs.length) });
    } else if (whole && whole.cost <= UNSURE * 1.5 && glyphs.length <= 3) {
      out.push({ ...whole, ...box(0, glyphs.length) });
    }
  }
  return out;
}
