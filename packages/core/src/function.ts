import { barTimeline } from "./chart";
import { parseChord } from "./chord";
import type { ParsedKey } from "./key";
import { mod12 } from "./notes";
import type { Chart, ParsedChord, PitchClass } from "./types";

/**
 * What a chord is doing in the harmony: at rest (tonic), leaning away from home
 * (subdominant), or pulling towards a resolution (dominant).
 */
export type HarmonicFunction = "tonic" | "subdominant" | "dominant";

export const HARMONIC_FUNCTIONS: { id: HarmonicFunction; label: string }[] = [
  { id: "tonic", label: "Tonic" },
  { id: "subdominant", label: "Subdominant" },
  { id: "dominant", label: "Dominant" },
];

interface Span {
  chord: ParsedChord;
  /** Indices into the list of chords this span covers (a chord repeated bar after bar is one span). */
  members: number[];
  /** Before the form proper: a pickup is played once and is never returned to. */
  lead: boolean;
}

const isDominant = (c: ParsedChord) => (c.family === "dominant" || c.family === "sus" || c.family === "augmented") && c.intervals.includes(10);
/** Major in sound: a major chord, or one with no third to say otherwise. */
const isMajor = (c: ParsedChord) => !isDominant(c) && (c.family === "major" || c.family === "augmented" || c.family === "sus" || c.family === "power");
const isMinor = (c: ParsedChord) => c.family === "minor" || c.family === "minor-major";
/** Could be the ii of a ii–V. */
const isSupertonic = (c: ParsedChord) => c.family === "minor" || c.family === "half-diminished";
/** A chord one can come to rest on. */
const isRestful = (c: ParsedChord) => isMajor(c) || isMinor(c);

/** Root movement from `a` to `b` in semitones upward: 5 is down a fifth, 11 down a semitone. */
const move = (a: ParsedChord, b: ParsedChord) => mod12(b.root - a.root);

interface Home {
  tonic: PitchClass;
  minor: boolean;
}

/** The chords that belong to a key without argument, by the degree they stand on. */
function inKey(c: ParsedChord, home: Home): HarmonicFunction | null {
  const degree = mod12(c.root - home.tonic);
  if (home.minor) {
    switch (degree) {
      case 0: return isMinor(c) ? "tonic" : null;
      case 2: return isSupertonic(c) ? "subdominant" : null;
      case 3: return isMajor(c) ? "tonic" : null;
      case 5: return isMinor(c) ? "subdominant" : null;
      case 8: return isMajor(c) ? "subdominant" : null;
      case 11: return c.family === "diminished" ? "dominant" : null;
      default: return null;
    }
  }
  switch (degree) {
    case 0: return isMajor(c) ? "tonic" : null;
    case 2: return c.family === "minor" ? "subdominant" : null;
    case 4: return c.family === "minor" ? "tonic" : null;
    case 5: return isMajor(c) ? "subdominant" : null;
    // A plain V triad is a dominant; "Gmaj7" in C is not.
    case 7: return isMajor(c) && !c.intervals.includes(11) ? "dominant" : null;
    case 9: return c.family === "minor" ? "tonic" : null;
    case 11: return c.family === "half-diminished" || c.family === "diminished" ? "dominant" : null;
    default: return null;
  }
}

/** Chords borrowed from outside the key, and dominant sevenths that are not acting as a V. */
function borrowed(c: ParsedChord, home: Home): HarmonicFunction | null {
  const degree = mod12(c.root - home.tonic);
  if (isDominant(c)) {
    // The blues: I7 is home and IV7 the move away. bVII7 and bVI7 are the minor subdominant in disguise.
    if (degree === 0) return "tonic";
    if (degree === 5 || degree === 10 || degree === 8) return "subdominant";
    return "dominant";
  }
  if (degree === 0 && isRestful(c)) return "tonic"; // the parallel major or minor
  if (degree === 5 && isRestful(c)) return "subdominant"; // iv in a major key, IV in a minor one
  if (!home.minor && isMajor(c) && (degree === 8 || degree === 10 || degree === 1)) return "subdominant"; // bVI, bVII, bII
  if (home.minor && isMajor(c) && degree === 1) return "subdominant"; // the Neapolitan
  if (home.minor && c.family === "half-diminished" && degree === 9) return "tonic";
  return null;
}

/**
 * The key a tune seems to be in, for when none is written: the chord it rests on most,
 * counting where it starts, where it ends and where its dominants land.
 */
function likelyHome(spans: Span[], weights: number[]): Home | null {
  const form = spans.filter((s) => !s.lead);
  if (!form.length) return null;
  const lengthOf = (s: Span) => s.members.reduce((a, i) => a + (weights[i] ?? 1), 0);
  // Mostly dominant sevenths, as in a blues: there is no chord of rest to go by, and it is in the key of its first chord.
  const all = form.reduce((a, s) => a + lengthOf(s), 0);
  const sevenths = form.reduce((a, s) => a + (isDominant(s.chord) ? lengthOf(s) : 0), 0);
  const first = form[0]!.chord;
  if (sevenths >= all * 0.6) return { tonic: mod12(first.root) as PitchClass, minor: isMinor(first) };
  const score = new Map<string, number>();
  const add = (c: ParsedChord, n: number) => {
    const id = `${c.root}|${isMinor(c) ? 1 : 0}`;
    score.set(id, (score.get(id) ?? 0) + n);
  };
  form.forEach((s, k) => {
    if (!isRestful(s.chord)) return;
    add(s.chord, lengthOf(s));
    if (k === 0) add(s.chord, 4);
    if (k === form.length - 1) add(s.chord, 8);
    const before = form[(k - 1 + form.length) % form.length]!;
    if (before !== s && isDominant(before.chord) && move(before.chord, s.chord) === 5) add(s.chord, 6);
  });
  let best: string | null = null;
  for (const [id, n] of score) if (best === null || n > score.get(best)!) best = id;
  if (best === null) return { tonic: mod12(first.root) as PitchClass, minor: isMinor(first) };
  const [tonic, minor] = best.split("|").map(Number);
  return { tonic: tonic as PitchClass, minor: minor === 1 };
}

export interface FunctionInput {
  symbol: string;
  /** How long the chord lasts, in beats (only used to weigh up the key when none is given). */
  beats?: number;
  /** In a pickup bar: played once, before the form. */
  pickup?: boolean;
}

/**
 * The function of each chord of a tune, in order; null where none is clear (a passing
 * diminished chord, a bar of silence, a chord that fits no pattern).
 *
 * Read the way a jazz musician reads a chart, nearest pattern first:
 *  - a dominant seventh that resolves (down a fifth, or down a semitone as a tritone
 *    substitute), that follows its own ii, or that stands on V of the key is a dominant;
 *    so is a diminished chord that resolves up a semitone;
 *  - the minor or half-diminished chord a fourth below such a dominant is its ii: subdominant;
 *  - otherwise a chord of the key has the function of its degree (I, iii, vi at rest;
 *    ii, IV away from home; V, vii pulling back);
 *  - a chord from outside the key that a dominant resolves into is a new, local tonic,
 *    and what follows is read in that key until the tune goes home;
 *  - and last, the borrowed chords: the blues I7 and IV7, iv minor, bVI, bVII7.
 */
export function harmonicFunctions(chords: FunctionInput[], key: ParsedKey | null | undefined): (HarmonicFunction | null)[] {
  const out: (HarmonicFunction | null)[] = chords.map(() => null);

  // The chords in order, a chord held over several bars counted once; silence breaks the chain.
  const spans: (Span | null)[] = [];
  chords.forEach((entry, i) => {
    const chord = parseChord(entry.symbol);
    const last = spans[spans.length - 1];
    if (!chord) {
      if (last !== null) spans.push(null);
      return;
    }
    if (last && last.chord.symbol === chord.symbol && last.lead === !!entry.pickup) last.members.push(i);
    else spans.push({ chord, members: [i], lead: !!entry.pickup });
  });
  const firstOfForm = spans.findIndex((s) => s !== null && !s.lead);
  const lastOfForm = spans.length - 1 - [...spans].reverse().findIndex((s) => s !== null);
  /** The chord after this one: the form turns round to its top, a pickup leads into it. */
  const after = (k: number): Span | null => {
    const next = k === lastOfForm && k + 1 >= spans.length ? spans[firstOfForm] : spans[k + 1];
    return next && next !== spans[k] ? next : null;
  };
  const before = (k: number): Span | null => {
    const span = spans[k]!;
    const prev = k === firstOfForm && !span.lead ? (k > 0 && spans[k - 1] ? spans[k - 1] : spans[lastOfForm]) : spans[k - 1];
    return prev && prev !== span ? prev : null;
  };

  const real = spans.filter((s): s is Span => s !== null);
  const home: Home | null = key ? { tonic: key.tonic, minor: key.minor } : likelyHome(real, chords.map((c) => c.beats ?? 1));

  const fn = new Map<Span, HarmonicFunction>();
  /** Does this chord resolve into the next as a dominant does? */
  const resolves = (k: number): boolean => {
    const span = spans[k];
    const next = span ? after(k) : null;
    if (!span || !next) return false;
    const c = span.chord;
    if (isDominant(c)) return move(c, next.chord) === 5 || move(c, next.chord) === 11;
    if (c.family === "diminished") return move(c, next.chord) === 1 || mod12(next.chord.bass - c.root) === 1;
    return false;
  };
  const followsItsTwo = (k: number): boolean => {
    const prev = before(k);
    return !!prev && isSupertonic(prev.chord) && move(prev.chord, spans[k]!.chord) === 5;
  };

  // 1. Dominants.
  spans.forEach((span, k) => {
    if (!span) return;
    const c = span.chord;
    if (c.family === "diminished") {
      if (resolves(k)) fn.set(span, "dominant");
      return;
    }
    if (!isDominant(c)) return;
    const next = after(k);
    const degree = home ? mod12(c.root - home.tonic) : -1;
    // The blues: I7 going to IV7 is home moving away, not a V. (With its own ii before it, it is a V after all.)
    const blues = home !== null && !home.minor && degree === 0 && !!next && isDominant(next.chord) && move(c, next.chord) === 5 && !followsItsTwo(k);
    if (blues) return;
    if (resolves(k) || followsItsTwo(k) || degree === 7) fn.set(span, "dominant");
  });

  // 2. The ii of each ii–V (and of ii–bII7–I).
  spans.forEach((span, k) => {
    if (!span || fn.has(span) || !isSupertonic(span.chord)) return;
    const next = after(k);
    if (!next || fn.get(next) !== "dominant" || !isDominant(next.chord)) return;
    const step = move(span.chord, next.chord);
    if (step === 5 || (step === 11 && resolves(spans.indexOf(next)))) fn.set(span, "subdominant");
  });

  // 3–5. The rest, in the order the tune is played, keeping track of where home is for the moment.
  let local: Home | null = null;
  const order = spans.map((_, k) => k).filter((k) => spans[k] !== null);
  for (const k of order) {
    const span = spans[k]!;
    const c = span.chord;
    const known = fn.get(span);
    if (known) continue;

    const here = home ? inKey(c, home) : null;
    if (here) {
      fn.set(span, here);
      if (here === "tonic" && home && mod12(c.root - home.tonic) === 0) local = null; // home again
      continue;
    }

    // Arrived at by a dominant: a place to rest, for now.
    const prev = before(k);
    const arrived =
      !!prev &&
      isRestful(c) &&
      ((spans.indexOf(prev) >= 0 && resolves(spans.indexOf(prev))) ||
        // The back door: bVII7 up a tone to a major chord.
        (isDominant(prev.chord) && move(prev.chord, c) === 2 && isMajor(c)));
    if (arrived) {
      fn.set(span, "tonic");
      local = { tonic: mod12(c.root) as PitchClass, minor: isMinor(c) };
      continue;
    }

    const nearby = local ? inKey(c, local) : null;
    if (nearby) {
      fn.set(span, nearby);
      continue;
    }

    // A major chord a tone below a V that goes home: IV–V–I, wherever home is just now.
    const next = after(k);
    if (next && isMajor(c) && isDominant(next.chord) && move(c, next.chord) === 2 && fn.get(next) === "dominant") {
      const target = after(spans.indexOf(next));
      if (target && move(next.chord, target.chord) === 5 && isRestful(target.chord)) {
        fn.set(span, "subdominant");
        continue;
      }
    }

    const loose = home ? borrowed(c, home) : isDominant(c) ? "dominant" : null;
    if (loose) fn.set(span, loose);
  }

  for (const span of real) {
    const f = fn.get(span) ?? null;
    for (const i of span.members) out[i] = f;
  }
  return out;
}

/** The function of every chord of a chart, in the order of `chordSlots(chart)`. */
export function chartFunctions(chart: Chart, key: ParsedKey | null | undefined): (HarmonicFunction | null)[] {
  const { bars } = barTimeline(chart);
  return harmonicFunctions(
    bars.flatMap((bar) => bar.chords.map((c) => ({ symbol: c.symbol, beats: c.beats, pickup: !!bar.pickup }))),
    key,
  );
}
