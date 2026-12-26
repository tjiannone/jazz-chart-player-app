import { noteGuide } from "./improv";
import type { ParsedKey } from "./key";
import { mod12, pcAtOrAbove } from "./notes";
import type { ParsedChord } from "./types";
import { chordVoicings, type VoicingOptions } from "./voicing";

/**
 * Comping voicings built up from the guide tones, the way they are taught:
 *
 *   shell      the 3rd and the 7th, nothing else
 *   shell-ext  the 3rd and the 7th with a colour tone on top
 *   rootless   the 3rd and the 7th with the extensions that fit, and no root or fifth
 *
 * The guide tones always sit at the bottom, in one of two positions (3rd under
 * 7th, or 7th under 3rd), and the colours are stacked above them. Choosing the
 * position of each chord so that every voice moves as little as possible is
 * what makes the changes sound connected: see `leadVoicings`.
 */
export type GuideVoicing = "shell" | "shell-ext" | "rootless";

export interface VoicingRecipe {
  /** The two notes at the bottom, as semitones above the root: normally the 3rd and the 7th. */
  guide: [number, number];
  /** What may go on top, as semitones above the root. One of these sets is used. */
  colours: number[][];
  /** A flattened fifth that belongs between the guide tones when it fits there (half-diminished, diminished). */
  inner?: number;
}

/** A recipe laid out on the keyboard. */
export interface PlacedVoicing {
  /** MIDI notes, lowest first. */
  notes: number[];
  /** The two guide tones among them. */
  guide: [number, number];
}

/** Where the voicings are allowed to sit. */
export interface VoicingZone {
  /** The lower guide tone lies between these two MIDI notes. */
  low: number;
  high: number;
  /** Nothing goes above this. */
  top: number;
}

/** The lower guide tone from D3 to D4: under that a 3rd or 7th turns muddy, over it the chord loses its body. */
export const GUIDE_ZONE: VoicingZone = { low: 50, high: 62, top: 79 };

const NINTHS = [2, 1, 3];
const ELEVENTHS = [5, 6];
const THIRTEENTHS = [9, 8];

/**
 * Which notes a chord is voiced with in each mode.
 *
 * `toMinor` says the chord is a dominant about to resolve to a minor chord a fourth up
 * (the V of a minor key, or of the ii, iii or vi). Unless its symbol says otherwise, such
 * a dominant takes b9 and b13: its natural 13th would be the major 3rd of a minor chord.
 */
export function voicingRecipe(chord: ParsedChord, mode: GuideVoicing, key?: ParsedKey | null, toMinor = false): VoicingRecipe {
  const has = (n: number) => chord.intervals.includes(n);
  // A suspended chord's 4th (or 2nd) stands where the 3rd would be.
  const third = [4, 3].find(has) ?? [5, 2].find(has);
  // A 6th chord's 6th stands where the 7th would be (and is the top of a diminished 7th).
  const seventh = [10, 11, 9].find(has);
  const fifth = [7, 6, 8].find(has);
  if (third === undefined) return { guide: [0, fifth ?? 7], colours: [[]] }; // a bare fifth: nothing to choose

  const plainDominant = chord.family === "dominant" && fifth !== 6 && fifth !== 8 && !chord.intervals.some((n) => n > 12);
  const guideInfo = noteGuide(chord, "extensions", toMinor && plainDominant ? { scaleId: "phrygian-dominant" } : undefined, key);
  const inScale = (iv: number) => guideInfo.scale.intervals.includes(iv);
  const fits = (iv: number) => guideInfo.notes[mod12(chord.root + iv)]!.role === "tension";
  const majorish = third !== 3;

  const triad = seventh === undefined;
  let second: number;
  if (!triad) second = seventh!;
  else if (mode === "rootless" && fifth === 7) {
    // No root and no fifth leaves a triad with one note. Pianists fill it out as a 6/9 chord
    // (major), or with the 7th of its scale (minor, suspended): colour without a clash.
    const order = third === 4 ? [9, 10, 11] : third === 3 ? [10, 9] : [10];
    second = order.find(inScale) ?? 7;
  } else second = fifth ?? 0;

  // What the symbol itself asks for: its tensions, and an altered fifth.
  const tensions = chord.intervals.filter((n) => n > 12).map((n) => n - 12);
  // A natural 9th or 11th under a higher natural tension is only implied (the 9th in a 13 chord).
  const named = tensions.filter((t) => !(t === 2 && (tensions.includes(5) || tensions.includes(9))) && !(t === 5 && tensions.includes(9)));
  // In a minor chord a flattened fifth is still the fifth, and sits inside the chord; over a
  // major third an altered fifth is a colour like any other (#11, b13) and goes on top.
  const inner = !triad && third === 3 && fifth === 6 ? 6 : undefined;
  const written: number[] = [];
  if (!triad && inner === undefined && (fifth === 6 || fifth === 8)) written.push(fifth);
  for (const t of named) if (!written.includes(t) && t !== third && t !== second && t !== inner) written.push(t);

  // The other extensions that fit the chord in this key, most characteristic first.
  const taken = (family: number[]) =>
    family.some((t) => tensions.includes(t)) ||
    (family === THIRTEENTHS && (second === 9 || fifth === 8)) ||
    (family === ELEVENTHS && majorish && fifth === 6);
  const fill: number[] = [];
  for (const family of majorish ? [NINTHS, THIRTEENTHS, ELEVENTHS] : [NINTHS, ELEVENTHS, THIRTEENTHS]) {
    if (taken(family)) continue;
    const t = family.find((iv) => fits(iv) && iv !== third && iv !== second && iv !== inner);
    if (t !== undefined) fill.push(t);
  }
  // A tension implied by the symbol comes back first (the 9th of a 13 chord).
  const implied = tensions.filter((t) => !written.includes(t) && t !== third && t !== second && t !== inner);
  const extra = [...implied, ...fill.filter((t) => !implied.includes(t))];

  const guide: [number, number] = [third, second];
  if (mode === "shell") return { guide, colours: [[]] };
  // The flattened fifth of a half-diminished chord counts as one of its colours.
  const have = written.length + (inner === undefined ? 0 : 1);
  if (mode === "shell-ext") {
    // One colour, two if the symbol names two. With nothing named, either of the two
    // best extensions will do: whichever leads most smoothly is chosen later.
    if (written.length > 2) {
      // Of three or more (an altered dominant), a pair from different families: a 9th with a 5th or 13th.
      const family = (t: number) => [NINTHS, ELEVENTHS, THIRTEENTHS].findIndex((f) => f.includes(t));
      const mixed = pairs(written).filter(([x, y]) => family(x!) !== family(y!));
      return { guide, inner, colours: mixed.length ? mixed : pairs(written) };
    }
    if (have > 0) return { guide, inner, colours: [written] };
    const options = extra.slice(0, 2).map((t) => [t]);
    return { guide, colours: options.length ? options : [[]] };
  }
  // Rootless: four voices where the chord allows it; everything the symbol names, at most five.
  const colours = [...written, ...extra.slice(0, Math.max(0, 2 - have))].slice(0, 3);
  return { guide, inner, colours: [colours] };
}

function pairs<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) out.push([items[i]!, items[j]!]);
  return out;
}

/**
 * Every way to play a recipe inside the zone: either guide tone at the bottom, in each
 * octave that fits, with the colours stacked upward from the upper guide tone (and, where
 * there is room, one of them between the two).
 */
export function placeRecipe(root: number, recipe: VoicingRecipe, zone: VoicingZone = GUIDE_ZONE): PlacedVoicing[] {
  const [a, b] = recipe.guide;
  const build = (limit: number): PlacedVoicing[] => {
    const out: PlacedVoicing[] = [];
    const seen = new Set<string>();
    for (const [lower, upper] of a === b ? [[a, b]] : [[a, b], [b, a]]) {
      for (let bottom = zone.low; bottom <= zone.high; bottom++) {
        if (mod12(bottom) !== mod12(root + lower!)) continue;
        const above = pcAtOrAbove(mod12(root + upper!), bottom + 1);
        for (const set of recipe.colours) {
          const colours = set.map((iv) => mod12(root + iv)).filter((pc) => pc !== mod12(above) && pc !== mod12(bottom));
          const within = (pc: number) => pcAtOrAbove(pc, bottom + 1);
          // A minor chord's flattened fifth goes between the guide tones whenever they leave room.
          const fifth = recipe.inner === undefined ? undefined : mod12(root + recipe.inner);
          const fixed = fifth !== undefined && within(fifth) < above ? [within(fifth)] : [];
          if (fifth !== undefined && fixed.length === 0) colours.push(fifth);
          // Otherwise the colours go on top; one of them may sit inside instead where it is a
          // minor third or more from both guide tones (the b9 of a dominant, between 7th and 3rd).
          const insides: (number | null)[] = [null];
          if (fixed.length === 0) for (const pc of colours) if (within(pc) - bottom >= 3 && above - within(pc) >= 3) insides.push(pc);
          for (const inside of insides) {
            const notes = [bottom, ...fixed, ...(inside === null ? [] : [within(inside)]), above];
            const rising = colours.filter((pc) => pc !== inside).sort((x, y) => mod12(x - above) - mod12(y - above));
            // Two colours a semitone apart go the other way up, a major 7th apart instead of a minor 2nd.
            for (let i = 0; i + 1 < rising.length; i++) {
              if (mod12(rising[i + 1]! - rising[i]!) === 1) [rising[i], rising[i + 1]] = [rising[i + 1]!, rising[i]!];
            }
            for (const pc of rising) notes.push(pcAtOrAbove(pc, notes[notes.length - 1]! + 1));
            if (notes[notes.length - 1]! > limit) continue;
            const id = notes.join(",");
            if (!seen.has(id)) {
              seen.add(id);
              out.push({ notes, guide: [bottom, above] });
            }
          }
        }
      }
    }
    return out;
  };
  const inside = build(zone.top);
  return inside.length ? inside : build(127);
}

/** A step or a held note is free movement; a leap costs double for every semitone beyond a whole step. */
export const voiceMove = (from: number, to: number): number => {
  const d = Math.abs(from - to);
  return d <= 2 ? d : 2 + (d - 2) * 2;
};

const nearest = (note: number, others: number[]): number => Math.min(...others.map((o) => voiceMove(o, note)));

/**
 * How far the hand moves from one voicing to the next, voice by voice: the two guide
 * tones against each other, the top notes against each other, and anything between to
 * its nearest neighbour.
 */
export function leadingCost(from: PlacedVoicing, to: PlacedVoicing): number {
  let cost = voiceMove(from.guide[0], to.guide[0]) + voiceMove(from.guide[1], to.guide[1]);
  const topA = from.notes[from.notes.length - 1]!;
  const topB = to.notes[to.notes.length - 1]!;
  // The top line is the one the ear follows. (Where both tops are guide tones it is already counted.)
  if (topA !== from.guide[1] || topB !== to.guide[1]) cost += voiceMove(topA, topB);
  // A voice in the middle should arrive next to a note that was sounding, and leave next to one that follows.
  for (const n of to.notes) if (n !== topB && !to.guide.includes(n)) cost += 0.75 * nearest(n, from.notes);
  for (const n of from.notes) if (n !== topA && !from.guide.includes(n)) cost += 0.25 * nearest(n, to.notes);
  return cost;
}

/**
 * What a voicing costs for where it sits: a gentle pull to the middle of the zone, so the
 * hand recentres instead of creeping to an edge; a firmer one away from the top, where a
 * chord gets in the melody's way; and a charge for two notes a semitone apart.
 */
function placeCost(v: PlacedVoicing, zone: VoicingZone): number {
  const centre = (zone.low + zone.high) / 2 + 3;
  const middle = (v.guide[0] + v.guide[1]) / 2;
  let cost = 0.2 * Math.abs(middle - centre) + Math.max(0, v.notes[v.notes.length - 1]! - (zone.top - 3));
  for (let i = 0; i + 1 < v.notes.length; i++) if (v.notes[i + 1]! - v.notes[i]! === 1) cost += 4;
  return cost;
}

/**
 * Choose one option for each chord of a progression so that the total movement is the
 * least possible, counting the move from the last chord back to the first: the progression
 * is a chorus, and it goes round. (A shortest path through the options, tried from each
 * way of playing the first chord.)
 */
export function leadSmoothly<T>(options: T[][], move: (from: T, to: T) => number, place: (option: T) => number): T[] {
  const n = options.length;
  if (n === 0) return [];
  if (options.some((list) => list.length === 0)) throw new Error("a chord has no voicing to choose from");
  const placed = options.map((list) => list.map(place));
  let best: T[] = options.map((list) => list[0]!);
  let bestCost = Infinity;
  const first = options[0]!;
  for (let s = 0; s < first.length; s++) {
    // cost[k]: the cheapest way to reach option k of the current chord, having started on `s`.
    let cost = first.map((_, k) => (k === s ? placed[0]![s]! : Infinity));
    const back: number[][] = [];
    for (let i = 1; i < n; i++) {
      const here = options[i]!;
      const prev = options[i - 1]!;
      const next = new Array<number>(here.length).fill(Infinity);
      const from = new Array<number>(here.length).fill(0);
      for (let k = 0; k < here.length; k++) {
        for (let j = 0; j < prev.length; j++) {
          if (cost[j] === Infinity) continue;
          const c = cost[j]! + move(prev[j]!, here[k]!);
          if (c < next[k]!) {
            next[k] = c;
            from[k] = j;
          }
        }
        next[k] = next[k]! + placed[i]![k]!;
      }
      back.push(from);
      cost = next;
    }
    const last = options[n - 1]!;
    let end = s;
    let total = n > 1 ? Infinity : cost[s]!;
    if (n > 1) {
      for (let k = 0; k < last.length; k++) {
        const c = cost[k]! + move(last[k]!, first[s]!);
        if (c < total) {
          total = c;
          end = k;
        }
      }
    }
    if (total < bestCost) {
      bestCost = total;
      const picks = new Array<number>(n).fill(0);
      picks[n - 1] = end;
      for (let i = n - 1; i >= 1; i--) picks[i - 1] = back[i - 1]![picks[i]!]!;
      best = picks.map((k, i) => options[i]![k]!);
    }
  }
  return best;
}

/** Voice a whole progression in one of the guide-tone modes, keeping track of which notes are the guide tones. */
export function guidePlacements(
  chords: ParsedChord[],
  mode: GuideVoicing,
  key?: ParsedKey | null,
  zone: VoicingZone = GUIDE_ZONE,
): PlacedVoicing[] {
  const options = chords.map((c, i) => {
    const next = chords[(i + 1) % chords.length]!;
    const toMinor = next.intervals.includes(3) && mod12(next.root - c.root) === 5;
    return placeRecipe(c.root, voicingRecipe(c, mode, key, toMinor), zone);
  });
  return leadSmoothly(options, leadingCost, (v) => placeCost(v, zone));
}

/** Voice a whole progression in one of the guide-tone modes: the notes of each chord, lowest first. */
export function guideVoicings(
  chords: ParsedChord[],
  mode: GuideVoicing,
  key?: ParsedKey | null,
  zone: VoicingZone = GUIDE_ZONE,
): number[][] {
  return guidePlacements(chords, mode, key, zone).map((v) => v.notes);
}

// --- Rootless A and B forms ---------------------------------------------------

/**
 * The rootless voicings of the left hand, as Bill Evans and Wynton Kelly played them and as they
 * are taught: the seventh chord that stands on the written chord's 3rd. Over Cmaj7 that is E G B D
 * (an E minor seventh: the chord's 3rd, 5th, 7th and 9th), and it is played in one of two positions:
 *
 *   A   3 5 7 9   from its own root           E G B D
 *   B   7 9 3 5   in its second inversion     B D E G
 *
 * The written root is never played: it is the bass's. Which position each chord takes is what
 * voice leading decides: over a ii-V-I they alternate (A B A, or B A B), every voice holding or
 * moving a step.
 *
 * `stackTones` gives the four notes, as semitones above the root, in the order they are stacked:
 *
 *   3rd   the chord's own; a suspended chord's 4th (or 2nd) stands where it would be
 *   5th   the chord's own, altered if it is (b5, #5); a colour the symbol names takes its place
 *         (the 13th of a 13 chord, #11, b13; the 11th of a minor 11): the fifth is the note a
 *         chord can best spare
 *   7th   the chord's own; a 6th chord's 6th; a plain triad is filled out as rootless voicings
 *         fill it (a major triad as a 6/9 chord)
 *   9th   the one the symbol names (b9, #9), else the natural 9th. A plain dominant about to
 *         resolve to a minor chord a fourth up takes b9, as in the other modes (`toMinor`).
 *
 * A note that would come twice is played once; a chord with no third has its fifth and ninth.
 */
export function stackTones(chord: ParsedChord, key?: ParsedKey | null, toMinor = false): number[] {
  const has = (n: number) => chord.intervals.includes(n);
  const tensions = chord.intervals.filter((n) => n > 12).map((n) => n - 12);
  const named = (n: number) => tensions.includes(n);
  const third = [4, 3].find(has) ?? [5, 2].find(has);
  const ownFifth = [6, 8, 7].find(has);
  const plainDominant = chord.family === "dominant" && ownFifth !== 6 && ownFifth !== 8 && tensions.length === 0;
  const ninth = named(3) ? 3 : named(1) ? 1 : toMinor && plainDominant ? 1 : 2;
  if (third === undefined) return [...new Set([ownFifth ?? 7, ninth])];

  let seventh = [10, 11, 9].find(has);
  if (seventh === undefined) {
    // A triad. With a perfect fifth it is filled out as the rootless mode fills it; an augmented one takes the 7th of a dominant.
    const fill = ownFifth === 7 ? voicingRecipe(chord, "rootless", key, toMinor).guide[1] : 10;
    seventh = [9, 10, 11].includes(fill) ? fill : 10;
  }
  // The colour that takes the fifth's place: only where the fifth is not itself altered, and not the note the 7th already is.
  const colour = ownFifth === 6 || ownFifth === 8 ? undefined : (third === 3 ? [5, 9, 8] : [9, 8, 6]).find((t) => named(t) && t !== seventh);
  const fifth = colour ?? ownFifth ?? 7;
  return [...new Set([third, fifth, seventh, ninth])];
}

/**
 * The positions a chord can be played in, inside the zone: A (from the 3rd) and B (from the 7th),
 * each with its lowest note wherever the zone has room for it. Lowest note first.
 */
export function stackPositions(root: number, tones: number[], zone: VoicingZone = GUIDE_ZONE): number[][] {
  // B starts half-way round the stack: on the 7th, where there are four notes.
  const half = Math.ceil(tones.length / 2);
  const forms = tones.length > 1 ? [tones, [...tones.slice(half), ...tones.slice(0, half)]] : [tones];
  const build = (limit: number): number[][] => {
    const out: number[][] = [];
    for (const form of forms) {
      for (let bottom = zone.low; bottom <= zone.high; bottom++) {
        if (mod12(bottom) !== mod12(root + form[0]!)) continue;
        const notes = [bottom];
        for (const iv of form.slice(1)) notes.push(pcAtOrAbove(mod12(root + iv), notes[notes.length - 1]! + 1));
        if (notes[notes.length - 1]! <= limit) out.push(notes);
      }
    }
    return out;
  };
  const inside = build(zone.top);
  return inside.length ? inside : build(127);
}

/**
 * Voice a whole progression in rootless A and B forms: for each chord the position (and octave)
 * that makes the total movement of the voices the least possible round the chorus, the turn from
 * the last chord back to the first included.
 */
export function stackVoicings(chords: ParsedChord[], key?: ParsedKey | null, zone: VoicingZone = GUIDE_ZONE): number[][] {
  const options = chords.map((c, i) => {
    const next = chords[(i + 1) % chords.length]!;
    const toMinor = next.intervals.includes(3) && mod12(next.root - c.root) === 5;
    return stackPositions(c.root, stackTones(c, key, toMinor), zone);
  });
  // The hand sits about a fifth above its lowest note: it is drawn to the middle of the zone, and away from seconds low down, which are thick.
  const centre = (zone.low + zone.high) / 2 + 5;
  const place = (v: number[]): number => {
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    let cost = 0.2 * Math.abs(mean - centre);
    for (let i = 0; i + 1 < v.length; i++) if (v[i + 1]! - v[i]! <= 2 && v[i]! < 52) cost += 3;
    return cost;
  };
  return leadSmoothly(options, voicesMove, place);
}

/** How far the voices move between two chords: each to the one in its own place, where there are as many; else the outer ones lead and the rest go to their nearest neighbour. */
function voicesMove(from: number[], to: number[]): number {
  if (from.length === to.length) return from.reduce((sum, n, i) => sum + voiceMove(n, to[i]!), 0);
  let cost = voiceMove(from[0]!, to[0]!) + voiceMove(from[from.length - 1]!, to[to.length - 1]!);
  for (const n of to.slice(1, -1)) cost += 0.75 * nearest(n, from);
  for (const n of from.slice(1, -1)) cost += 0.25 * nearest(n, to);
  return cost;
}

/**
 * Voice a whole progression with the full comping chords (the notes `voiceChord` uses),
 * led the same way: the least total movement round the chorus.
 */
export function fullVoicings(chords: ParsedChord[], opts: VoicingOptions = {}): number[][] {
  const low = opts.low ?? 50;
  const high = opts.high ?? 76;
  const centre = (low + high) / 2 - 2;
  const place = (v: number[]): number => {
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    // A 2nd at the bottom below about F3 sounds thick.
    return 0.2 * Math.abs(mean - centre) + (v.length > 1 && v[1]! - v[0]! <= 2 && v[0]! < 53 ? 3 : 0);
  };
  return leadSmoothly(chords.map((c) => chordVoicings(c, opts)), voicesMove, place);
}
