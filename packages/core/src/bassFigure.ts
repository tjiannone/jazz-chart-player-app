import { parseChord } from "./chord";
import type { ParsedKey } from "./key";
import { parsePitch, snapBeats } from "./melody";
import { midiToName, mod12 } from "./notes";
import type { Bar, Chart, MelodyNote, ParsedChord } from "./types";
import { BASS_HIGH, BASS_LOW } from "./voicing";

/**
 * A bass figure that carries on.
 *
 * Some tunes write the bass out for a few bars and then say "bass continues simile, follow
 * changes": the figure goes on under the tune, moved to each chord as it comes. A bar can carry
 * that direction (`bassCue: "simile"`), or the one that ends it (`"walk"`). `continueBass` writes
 * the figure out for the bars it covers, so that the sheet, the player and the keyboard all see
 * an ordinary bass line there (marked `bassDerived`, since it is not on the page).
 */

/** How high a continued figure may be taken, as it sounds: G3. */
const FIGURE_TOP = 55;

/** A bass line that is on the page, not one continued from a figure. */
const isWritten = (bar: Bar): boolean => !!bar.bass?.length && !bar.bassDerived;

const midiOf = (n: MelodyNote): number | null => (n.pitch ? (parsePitch(n.pitch)?.midi ?? null) : null);

/**
 * A bass part is written an octave above where a double bass sounds. A line that stays within
 * the bass's own range is taken as it stands; one that goes above it (E3) is played an octave down.
 * Decided by what is written on the page, so that a figure carried on to other chords doesn't change it.
 */
export function bassOctaveDrop(bars: Bar[]): number {
  let top = -Infinity;
  for (const bar of bars) {
    if (!isWritten(bar)) continue;
    for (const n of bar.bass!) top = Math.max(top, midiOf(n) ?? -Infinity);
  }
  return top > BASS_HIGH ? 12 : 0;
}

const chordsOf = (bar: Bar): (ParsedChord | null)[] => bar.chords.map((c) => parseChord(c.symbol));

/**
 * The root a figure written over no chord is built on: the note its bars begin with
 * (the one most of them begin with, if they differ).
 */
function impliedRoot(bars: Bar[]): number | null {
  const count = new Map<number, number>();
  let best: number | null = null;
  for (const bar of bars) {
    const first = (bar.bass ?? []).map(midiOf).find((m): m is number => m !== null);
    if (first === undefined) continue;
    const pc = mod12(first);
    count.set(pc, (count.get(pc) ?? 0) + 1);
    if (best === null || count.get(pc)! > count.get(best)!) best = pc;
  }
  return best;
}

interface FigureBar {
  notes: { midi: number | null; beats: number; tie: boolean }[];
  /** The root the bar is built on (pitch class). */
  root: number;
  /** The intervals above that root the bar uses. */
  uses: Set<number>;
}

/** The figure a run of written bars amounts to: its shortest repeating stretch, ready to be carried on. */
function figureOf(run: Bar[]): FigureBar[] {
  const fallback = impliedRoot(run.filter((b) => !chordsOf(b)[0])) ?? impliedRoot(run) ?? 0;
  const bars: FigureBar[] = run.map((bar) => {
    const root = chordsOf(bar)[0]?.root ?? fallback;
    const notes = bar.bass!.map((n) => ({ midi: midiOf(n), beats: n.beats, tie: n.tie === true }));
    return { notes, root, uses: new Set(notes.flatMap((n) => (n.midi === null ? [] : [mod12(n.midi - root)]))) };
  });
  // Two bars are the same figure if they have the same shape on their own roots (so a figure
  // already written out over two chords is still one figure).
  const shape = (b: FigureBar) => {
    const first = b.notes.find((n) => n.midi !== null)?.midi ?? 0;
    return b.notes.map((n) => `${n.midi === null ? "r" : `${mod12(n.midi - b.root)}/${n.midi - first}`}:${n.beats}`).join(" ");
  };
  const shapes = bars.map(shape);
  let period = bars.length;
  for (let p = 1; p < bars.length; p++) {
    if (shapes.every((s, i) => i + p >= shapes.length || s === shapes[i + p])) {
      period = p;
      break;
    }
  }
  return bars.slice(bars.length - period);
}

/**
 * A note of the figure, moved onto another chord: its third, fifth and seventh become that chord's.
 * (A figure with both thirds in it is a blues figure, and keeps them.)
 */
function fit(iv: number, uses: Set<number>, to: ParsedChord): number {
  const t = new Set(to.intervals.map(mod12));
  const noThird = !t.has(3) && !t.has(4);
  const seventh = t.has(10) ? 10 : t.has(11) ? 11 : to.family === "diminished" && t.has(9) ? 9 : null;
  switch (iv) {
    case 3:
      return uses.has(4) || t.has(3) ? 3 : t.has(4) ? 4 : noThird && t.has(5) ? 5 : 3;
    case 4:
      return uses.has(3) || t.has(4) ? 4 : t.has(3) ? 3 : noThird && t.has(5) ? 5 : 4;
    case 6:
      return uses.has(7) || t.has(6) || !t.has(7) ? 6 : 7;
    case 7:
      return t.has(7) ? 7 : t.has(6) ? 6 : t.has(8) ? 8 : 7;
    case 10:
    case 11:
      return uses.has(10) && uses.has(11) ? iv : (seventh ?? iv);
    default:
      return iv;
  }
}

const LETTERS = "CDEFGAB";
const NATURALS = [0, 2, 4, 5, 7, 9, 11];
/** How many letters above the root each interval is written: a third is two letters up, whatever its size. */
const LETTER_STEPS = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

/** A note named as a degree of its chord: the third of A is C sharp, not D flat. */
function spell(midi: number, chord: ParsedChord, flats: boolean): string {
  const letter = (LETTERS.indexOf(chord.rootName[0]!) + LETTER_STEPS[mod12(midi - chord.root)]!) % 7;
  const acc = mod12(midi - NATURALS[letter]! + 6) - 6;
  if (letter < 0 || Math.abs(acc) > 1) return midiToName(midi, flats);
  return `${LETTERS[letter]}${acc === 1 ? "#" : acc === -1 ? "b" : ""}${Math.floor((midi - acc) / 12) - 1}`;
}

/** One bar of the figure on this bar's chords; null where there is no chord to put it on. */
function follow(fig: FigureBar, bar: Bar, drop: number, last: { shift: number }, flats: boolean): MelodyNote[] | null {
  // A chord and the ones after it on the same root are one stretch of the bar.
  const stretches: { chord: ParsedChord | null; beats: number }[] = [];
  bar.chords.forEach((slot, k) => {
    const chord = chordsOf(bar)[k] ?? null;
    const before = stretches[stretches.length - 1];
    if (before && before.chord?.root === chord?.root) before.beats += slot.beats;
    else stretches.push({ chord, beats: slot.beats });
  });
  if (!stretches.some((s) => s.chord)) return null;

  const out: MelodyNote[] = [];
  const rest = (beats: number) => {
    if (beats > 1e-6) out.push({ pitch: null, beats: snapBeats(beats) });
  };
  stretches.forEach((stretch, k) => {
    const chord = stretch.chord;
    if (!chord) return rest(stretch.beats);
    // The figure starts again with each chord, and is cut off where the chord ends.
    const taken: { iv: number | null; midi: number | null; beats: number; tie: boolean }[] = [];
    let t = 0;
    fig.notes.forEach((n, i) => {
      if (t >= stretch.beats - 1e-6) return;
      const beats = Math.min(n.beats, stretch.beats - t);
      const whole = beats > n.beats - 1e-6;
      const lastOfBar = i === fig.notes.length - 1 && k === stretches.length - 1 && Math.abs(t + n.beats - stretch.beats) < 1e-6;
      const tie = n.tie && whole && (lastOfBar || (i < fig.notes.length - 1 && t + n.beats < stretch.beats - 1e-6));
      taken.push({ iv: n.midi === null ? null : mod12(n.midi - fig.root), midi: n.midi, beats, tie });
      t += beats;
    });
    const moved = (shift: number) =>
      taken.map((n) => (n.midi === null ? null : n.midi + shift + (fit(n.iv!, fig.uses, chord) - n.iv!)));
    // Up or down to the new root: whichever keeps the figure near where it is written, and near
    // where it has just been, within what a bass can play.
    const up = mod12(chord.root - fig.root);
    let best: { shift: number; cost: number } | null = null;
    for (const shift of [up - 12, up, up - 24, up + 12]) {
      const sounding = moved(shift).filter((m): m is number => m !== null).map((m) => m - drop);
      const out = sounding.length ? Math.max(0, BASS_LOW - Math.min(...sounding)) + Math.max(0, Math.max(...sounding) - FIGURE_TOP) : 0;
      const cost = out * 100 + Math.abs(shift) + 0.5 * Math.abs(shift - last.shift);
      if (!best || cost < best.cost - 1e-9) best = { shift, cost };
    }
    last.shift = best!.shift;
    moved(best!.shift).forEach((midi, i) => {
      const note: MelodyNote = { pitch: midi === null ? null : spell(midi, chord, flats), beats: snapBeats(taken[i]!.beats) };
      if (taken[i]!.tie && midi !== null) note.tie = true;
      out.push(note);
    });
    rest(stretch.beats - t);
  });
  return out.some((n) => n.pitch) ? out : null;
}

/**
 * Write out a bass figure for the bars it is to carry on through.
 *
 * From a bar marked "simile", every bar with no written bass line gets the figure of the last
 * written bars before it (their shortest repeating stretch, bar after bar), on its own chord or
 * chords. A bar marked "walk" ends that: the bass goes back to a line of its own. Bars with no
 * chord are left alone. Returns the same bars where nothing carries on.
 */
export function continueBass(bars: Bar[], key?: ParsedKey | null): Bar[] {
  if (!bars.some((b) => b.bassCue === "simile")) return bars;
  const drop = bassOctaveDrop(bars);
  const flats = !key || key.accidentals <= 0;
  const out = bars.map((b) => (b.bassDerived ? { chords: b.chords, ...(b.melody ? { melody: b.melody } : {}), ...(b.bassCue ? { bassCue: b.bassCue } : {}), ...(b.pickup ? { pickup: true } : {}) } : b));
  let simile = false;
  let run: Bar[] = [];
  let open = false;
  let figure: FigureBar[] | null = null;
  let since = 0;
  const last = { shift: 0 };
  out.forEach((bar, i) => {
    if (bar.bassCue === "simile") simile = true;
    else if (bar.bassCue === "walk") simile = false;
    if (isWritten(bar)) {
      if (!open) run = [];
      open = true;
      run.push(bar);
      figure = null;
      since = 0;
      last.shift = 0;
      return;
    }
    open = false;
    if (!simile || !run.length || bar.pickup) {
      last.shift = 0;
      return;
    }
    figure ??= figureOf(run);
    const notes = follow(figure[since++ % figure.length]!, bar, drop, last, flats);
    if (notes) out[i] = { ...bar, bass: notes, bassDerived: true };
    else last.shift = 0;
  });

  // A note tied over the bar line is the next bar's first note come early: it takes that note's
  // pitch, so the tie still holds when the chord changes. With nothing to tie to, it is not tied.
  out.forEach((bar, i) => {
    if (!bar.bassDerived) return;
    const notes = bar.bass!;
    const end = notes[notes.length - 1]!;
    if (!end.tie) return;
    const next = out[i + 1]?.bass?.[0];
    if (next?.pitch) end.pitch = next.pitch;
    else delete end.tie;
  });
  return out;
}

/**
 * The chord a bass line written over no chord spells out, bar by bar (null for every other bar):
 * enough to say what each of its notes is. The root is the note the figure starts from; the third
 * and seventh are the figure's own if it has them, and otherwise the key's.
 */
export function impliedBassChords(bars: Bar[], key?: ParsedKey | null): (string | null)[] {
  const out: (string | null)[] = bars.map(() => null);
  const bare = (bar: Bar | undefined) => !!bar?.bass?.some((n) => n.pitch) && chordsOf(bar).every((c) => !c);
  for (let i = 0; i < bars.length; i++) {
    if (!bare(bars[i])) continue;
    let j = i;
    while (bare(bars[j + 1])) j++;
    const run = bars.slice(i, j + 1);
    const symbol = impliedChord(run, key);
    for (let k = i; k <= j; k++) out[k] = symbol;
    i = j;
  }
  return out;
}

const MAJOR_KEY_THIRDS = ["", "m", "m", "", "", "m", "m"];
const MINOR_KEY_THIRDS = ["m", "m", "", "m", "m", "", ""];

function impliedChord(run: Bar[], key?: ParsedKey | null): string | null {
  const root = impliedRoot(run);
  if (root === null) return null;
  let name: string | null = null;
  const uses = new Set<number>();
  for (const bar of run) {
    for (const n of bar.bass ?? []) {
      const p = n.pitch ? parsePitch(n.pitch) : null;
      if (!p) continue;
      uses.add(mod12(p.midi - root));
      if (mod12(p.midi) === root) name ??= `${p.letter}${p.accidental}`;
    }
  }
  if (!name) return null;
  const degree = key ? key.scale.indexOf(root) : -1;
  const third = uses.has(4) ? "" : uses.has(3) ? "m" : degree >= 0 ? (key!.minor ? MINOR_KEY_THIRDS : MAJOR_KEY_THIRDS)[degree]! : "";
  const seventh = uses.has(10) ? "7" : uses.has(11) && !third ? "maj7" : "";
  const symbol = `${name}${third}${seventh}`;
  return parseChord(symbol) ? symbol : parseChord(name) ? name : null;
}

/**
 * Where a "simile" would go if the chart had none: the first bar with no written bass line after
 * some that have one (flat index over the chart's bars). -1 if there is no such bar: nothing is
 * written, or everything is.
 */
function simileBar(bars: Bar[]): number {
  const first = bars.findIndex(isWritten);
  if (first < 0) return -1;
  return bars.findIndex((b, i) => i > first && !isWritten(b) && !b.pickup);
}

/** Whether the chart's written bass line could carry on, and whether it is set to. */
export function bassSimile(chart: Chart): { possible: boolean; on: boolean } {
  const bars = chart.sections.flatMap((s) => s.bars);
  return { possible: simileBar(bars) >= 0, on: bars.some((b) => b.bassCue === "simile") };
}

/**
 * Set the chart's written bass figure to carry on through the tune (from the first bar after it),
 * or take that direction out again, so that the bass plays a line of its own wherever none is
 * written. Returns a new chart.
 */
export function setBassSimile(chart: Chart, on: boolean): Chart {
  const at = on ? simileBar(chart.sections.flatMap((s) => s.bars)) : -1;
  let index = 0;
  const sections = chart.sections.map((section) => ({
    ...section,
    bars: section.bars.map((bar) => {
      const here = index++ === at;
      if (!here && bar.bassCue !== "simile") return bar;
      const { bassCue: _cue, ...rest } = bar;
      return here ? { ...rest, bassCue: "simile" as const } : rest;
    }),
  }));
  return { ...chart, sections };
}
