import { barTimeline } from "./chart";
import { isNoChord, parseChord } from "./chord";
import { defaultScaleFor, getScale } from "./improv";
import type { ParsedKey } from "./key";
import { mod12, nearestWithPc } from "./notes";
import { melodyNoteId, parsePitch } from "./melody";
import type { Bar, BarTiming, Chart, DrumEvent, DrumVoice, MelodyEvent, NoteEvent, ParsedChord, PerformanceEvent } from "./types";
import { fullVoicings, GUIDE_ZONE, guideVoicings, type GuideVoicing, type VoicingZone } from "./guideVoicing";
import { BASS_HIGH, BASS_LOW } from "./voicing";

export type FeelId = "swing" | "two-feel" | "ballad" | "bossa" | "even8";

export interface FeelInfo {
  id: FeelId;
  label: string;
  description: string;
  defaultTempo: number;
  /** Position of the off-beat 8th within the beat: 0.5 = straight, 0.667 = triplet swing. */
  defaultSwing: number;
}

export const FEELS: FeelInfo[] = [
  { id: "swing", label: "Swing", description: "Walking 4 bass, ride cymbal, comping piano", defaultTempo: 160, defaultSwing: 0.64 },
  { id: "two-feel", label: "Two feel", description: "Bass in half notes, light swing", defaultTempo: 130, defaultSwing: 0.64 },
  { id: "ballad", label: "Ballad", description: "Sustained chords, brushes, half-note bass", defaultTempo: 66, defaultSwing: 0.62 },
  { id: "bossa", label: "Bossa", description: "Straight 8ths, clave rim, root-fifth bass", defaultTempo: 140, defaultSwing: 0.5 },
  { id: "even8", label: "Even 8ths", description: "Straight-eighth groove, backbeat", defaultTempo: 110, defaultSwing: 0.5 },
];

export function getFeel(id: FeelId): FeelInfo {
  return FEELS.find((f) => f.id === id) ?? FEELS[0]!;
}

/** Which drum pattern to play. "auto" follows the feel. */
export type DrumStyle = "auto" | "ride" | "brushes" | "hihat" | "bossa" | "backbeat" | "click" | "off";

export const DRUM_STYLES: { id: DrumStyle; label: string }[] = [
  { id: "auto", label: "Auto (follows the feel)" },
  { id: "ride", label: "Swing ride cymbal" },
  { id: "brushes", label: "Brushes" },
  { id: "hihat", label: "Hi-hat on 2 & 4 only" },
  { id: "bossa", label: "Bossa (rim clave)" },
  { id: "backbeat", label: "Backbeat (kick & snare)" },
  { id: "click", label: "Metronome click" },
  { id: "off", label: "No drums" },
];

/** How the piano comps. "quartal": stacked fourths over open fifths, in the manner of McCoy Tyner. */
export type HarmonyMode = "standard" | "quartal" | GuideVoicing;

/** The piano styles, in the order they are offered. */
export const HARMONY_MODES: { id: HarmonyMode; label: string; hint: string }[] = [
  { id: "standard", label: "Standard voicings", hint: "Full comping chords, three or four notes" },
  { id: "quartal", label: "Quartal (stacked 4ths)", hint: "Open fifths below, fourths sliding through the mode above" },
  { id: "shell", label: "Shell (3rd & 7th)", hint: "Only the two notes that say what the chord is" },
  { id: "shell-ext", label: "Shell + extensions", hint: "3rd and 7th with a colour tone on top" },
  { id: "rootless", label: "Rootless", hint: "3rd, 7th and the extensions that fit; no root, no fifth" },
];

/** Square waves and the like are set a little higher. */
const LEAN_ZONE: VoicingZone = { low: 53, high: 64, top: 79 };

export interface ArrangeOptions {
  feel: FeelId;
  /** Drum pattern; defaults to the feel's own. */
  drums?: DrumStyle;
  /** Piano comping approach. */
  harmony?: HarmonyMode;
  /** The tune's key, used to choose the mode quartal voicings move through. */
  key?: ParsedKey | null;
  /**
   * How full the comping chords are. "lean" keeps three notes (the two that say what the
   * chord is, and one colour) and sets them a little higher. It is for bright, buzzy sounds
   * such as square waves, which turn to mud when four or five are stacked low.
   */
  voicing?: VoicingStyle;
  /** Override the swing ratio (0.5 straight .. 0.75 hard swing). */
  swing?: number;
  /** Bars of count-in clicks before the tune. */
  countInBars?: number;
  /** Seed for the comping/walking choices, so a chorus is reproducible. */
  seed?: number;
}

export type VoicingStyle = "full" | "lean";

export interface Arrangement {
  /** Events for one chorus, times in beats from the top of the chorus. */
  events: PerformanceEvent[];
  /** Count-in clicks, times in beats from the start of the count-in. */
  countIn: DrumEvent[];
  countInBeats: number;
  timing: BarTiming[];
  /** Length of everything in `events`, pickup included. */
  totalBeats: number;
  beatsPerBar: number;
  /** Beats of pickup at the start of `events` (0 if none). The loop restarts after it. */
  pickupBeats: number;
}

/**
 * The same chorus, made to go round: on every pass after the first a pickup is played over
 * the last beats of the form, which is what a pickup is. The pickup's melody is copied to
 * the end of the chorus (keeping its note ids, so the sheet still lights the pickup bar),
 * and any melody that would sound under it is cut short or dropped.
 */
export function withLoopedPickup(a: Arrangement): Arrangement {
  const p = a.pickupBeats;
  if (!(p > 0)) return a;
  const from = a.totalBeats - p;
  const events: PerformanceEvent[] = [];
  for (const e of a.events) {
    if (e.track === "melody" && e.time >= p - 1e-6) {
      if (e.time >= from - 1e-6) continue;
      if (e.time + e.duration > from) {
        events.push({ ...e, duration: Math.max(0.05, from - e.time) });
        continue;
      }
    }
    events.push(e);
  }
  for (const e of a.events) if (e.track === "melody" && e.time < p - 1e-6) events.push({ ...e, time: e.time + from });
  return { ...a, events: events.sort((x, y) => x.time - y.time) };
}

interface BeatInfo {
  chord: ParsedChord | null;
  /** A new chord starts on this beat. */
  isChange: boolean;
  bar: number;
  beatInBar: number;
}

/** Turn a chart into concrete bass/piano/drum events for the chosen feel. */
export function arrange(chart: Chart, options: ArrangeOptions): Arrangement {
  const feel = getFeel(options.feel);
  const swing = clamp(options.swing ?? feel.defaultSwing, 0.5, 0.75);
  const rng = mulberry32(options.seed ?? 1);
  const beatsPerBar = chart.timeSignature.beats;
  const { bars, timing, totalBeats } = barTimeline(chart);

  // A pickup is melody only: the rhythm section plays the form, which starts after it.
  const pickupBeats = bars[0]?.pickup ? timing[0]!.beats : 0;
  const formBars = pickupBeats ? bars.slice(1) : bars;
  const formTiming = pickupBeats ? timing.slice(1).map((t) => ({ ...t, startBeat: t.startBeat - pickupBeats })) : timing;

  // Expand the form to a per-beat grid.
  const grid: BeatInfo[] = [];
  formBars.forEach((bar, barIndex) => {
    let beatInBar = 0;
    for (const slot of bar.chords) {
      const chord = isNoChord(slot.symbol) ? null : parseChord(slot.symbol);
      for (let i = 0; i < slot.beats; i++) {
        grid.push({ chord, isChange: i === 0, bar: barIndex, beatInBar: beatInBar++ });
      }
    }
  });

  const ctx: Ctx = { grid, timing: formTiming, beatsPerBar, swing, rng, totalBeats: totalBeats - pickupBeats, lean: options.voicing === "lean", key: options.key ?? null };
  const events: PerformanceEvent[] = [];
  if (grid.length > 0) {
    events.push(...bassLine(ctx, feel.id));
    const harmony = options.harmony ?? "standard";
    events.push(...(harmony === "quartal" ? quartalComp(ctx, options.key) : pianoComp(ctx, feel.id, harmony === "standard" ? null : harmony)));
    events.push(...drums(ctx, drumPattern(options.drums ?? "auto", feel.id)));
    for (const e of events) e.time += pickupBeats;
  }
  events.push(...melodyEvents(ctx, bars, timing, pickupBeats));
  events.sort((a, b) => a.time - b.time);

  const countInBars = options.countInBars ?? 1;
  const countIn: DrumEvent[] = [];
  for (let bar = 0; bar < countInBars; bar++) {
    for (let b = 0; b < beatsPerBar; b++) {
      // Two-bar count-ins go "1 . 2 . | 1 2 3 4".
      if (countInBars > 1 && bar === 0 && b % 2 === 1) continue;
      countIn.push({ track: "drums", voice: "stick", time: bar * beatsPerBar + b, velocity: b === 0 ? 0.9 : 0.7 });
    }
  }

  return { events, countIn, countInBeats: countInBars * beatsPerBar, timing, totalBeats, beatsPerBar, pickupBeats };
}

// ---------------------------------------------------------------------------

interface Ctx {
  grid: BeatInfo[];
  timing: BarTiming[];
  beatsPerBar: number;
  swing: number;
  rng: () => number;
  totalBeats: number;
  lean: boolean;
  key: ParsedKey | null;
}

function sw(ctx: Ctx, t: number): number {
  const whole = Math.floor(t + 1e-9);
  const frac = t - whole;
  return Math.abs(frac - 0.5) < 1e-6 ? whole + ctx.swing : t;
}

function beatAt(ctx: Ctx, beat: number): BeatInfo {
  const n = ctx.grid.length;
  return ctx.grid[((Math.floor(beat) % n) + n) % n]!;
}

function fitBass(n: number): number {
  while (n < BASS_LOW) n += 12;
  while (n > BASS_HIGH) n -= 12;
  return n;
}

function pickOne<T>(rng: () => number, items: T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

// --- Bass ---------------------------------------------------------------

function bassLine(ctx: Ctx, feel: FeelId): NoteEvent[] {
  if (feel === "swing") return walkingBass(ctx);
  if (feel === "bossa" || feel === "even8") return rootFifthBass(ctx, feel === "bossa" ? 0.7 : 0.8);
  return halfNoteBass(ctx, feel === "ballad" ? 0.55 : 0.7);
}

function chordTones(chord: ParsedChord): number[] {
  return chord.intervals.filter((i) => i < 12).map((i) => mod12(chord.root + i));
}

function walkingBass(ctx: Ctx): NoteEvent[] {
  const out: NoteEvent[] = [];
  let prev = 40; // E2
  for (let b = 0; b < ctx.grid.length; b++) {
    const here = ctx.grid[b]!;
    const chord = here.chord;
    if (!chord) continue;
    const nextBeat = beatAt(ctx, b + 1);
    let note: number;

    if (here.isChange || b === 0) {
      note = fitBass(nearestWithPc(chord.bass, prev));
    } else if (nextBeat.isChange && nextBeat.chord) {
      // Approach the next chord's bass note: chromatic from above/below, or its fifth.
      const target = fitBass(nearestWithPc(nextBeat.chord.bass, prev));
      const r = ctx.rng();
      if (r < 0.4) note = target - 1;
      else if (r < 0.75) note = target + 1;
      else note = fitBass(nearestWithPc(mod12(nextBeat.chord.bass + 7), target));
      if (note === prev) note = target + (prev > target ? 1 : -1) * 2;
    } else {
      const tones = chordTones(chord);
      const candidates: number[] = [];
      for (const pc of tones) {
        for (const oct of [-12, 0, 12]) {
          const n = nearestWithPc(pc, prev) + oct;
          const dist = Math.abs(n - prev);
          if (dist > 0 && dist <= 7 && n >= BASS_LOW && n <= BASS_HIGH) candidates.push(n);
        }
      }
      // Favour stepwise-ish motion: closer notes are more likely.
      candidates.sort((a, b2) => Math.abs(a - prev) - Math.abs(b2 - prev));
      note = candidates.length ? candidates[Math.floor(ctx.rng() * Math.min(3, candidates.length))]! : prev;
    }
    note = fitBass(note);
    out.push({ track: "bass", time: b, duration: 0.9, midi: [note], velocity: here.isChange ? 0.85 : 0.75 });
    prev = note;
  }
  return out;
}

function halfNoteBass(ctx: Ctx, velocity: number): NoteEvent[] {
  const out: NoteEvent[] = [];
  let prev = 38;
  for (let b = 0; b < ctx.grid.length; b++) {
    const here = ctx.grid[b]!;
    if (!here.chord) continue;
    const onHalf = here.beatInBar % 2 === 0;
    if (!here.isChange && !onHalf) continue;
    // Length: until the next half-note slot or chord change.
    let len = 1;
    while (b + len < ctx.grid.length && len < 2) {
      const nb = ctx.grid[b + len]!;
      if (nb.isChange || nb.beatInBar % 2 === 0) break;
      len++;
    }
    const pc = here.isChange ? here.chord.bass : mod12(here.chord.root + 7);
    const note = fitBass(nearestWithPc(pc, prev));
    out.push({ track: "bass", time: b, duration: len - 0.1, midi: [note], velocity });
    prev = note;
  }
  return out;
}

function rootFifthBass(ctx: Ctx, velocity: number): NoteEvent[] {
  const out: NoteEvent[] = [];
  let prev = 38;
  const unitNote = (b: number): number | null => {
    const info = beatAt(ctx, b);
    if (!info.chord) return null;
    const pc = info.isChange ? info.chord.bass : mod12(info.chord.root + 7);
    return fitBass(nearestWithPc(pc, prev));
  };
  if (ctx.beatsPerBar % 2 !== 0) {
    // Odd meters: one dotted note per bar on the root.
    for (const t of ctx.timing) {
      const n = unitNote(t.startBeat);
      if (n !== null) out.push({ track: "bass", time: t.startBeat, duration: t.beats - 0.1, midi: [n], velocity });
    }
    return out;
  }
  for (let b = 0; b < ctx.grid.length; b += 2) {
    const main = unitNote(b);
    if (main === null) continue;
    out.push({ track: "bass", time: b, duration: 1.4, midi: [main], velocity });
    prev = main;
    const pickup = unitNote(b + 2);
    if (pickup !== null) out.push({ track: "bass", time: b + 1.5, duration: 0.45, midi: [pickup], velocity: velocity - 0.1 });
  }
  return out;
}

// --- Piano --------------------------------------------------------------

type Cell = [position: number, duration: number][];

const SWING_CELLS_4: Cell[] = [
  [[0, 0.9], [1.5, 0.4]], // Charleston
  [[1.5, 0.4], [3, 0.9]],
  [[1, 0.4], [2.5, 1.2]],
  [[0, 1.8], [2.5, 0.4]],
  [[1.5, 1.2], [3.5, 0.4]],
  [[1, 0.4], [3, 0.4]],
  [[0.5, 0.4], [2, 0.9]],
];
const SWING_CELLS_3: Cell[] = [[[0, 0.9]], [[1, 0.4], [2, 0.4]], [[0, 0.4], [1.5, 1]], [[1.5, 0.4]]];
const TWO_FEEL_CELLS_4: Cell[] = [[[0, 1.8]], [[1.5, 0.4]], [[0, 0.9], [2.5, 1]], [[3.5, 0.4]]];
const BOSSA_CELLS: Cell[] = [
  [[0, 0.45], [1.5, 0.45], [3, 0.45]],
  [[1, 0.45], [2.5, 0.95]],
];
const EVEN8_CELLS: Cell[] = [[[0, 0.9], [1.5, 0.4], [2.5, 0.9]], [[0, 0.4], [1, 0.4], [2.5, 1]]];

/**
 * The chords of the form in order, one entry for each change (a chord repeated in the
 * next bar is the same entry), and which of them each beat of the form belongs to.
 */
function chordRun(ctx: Ctx): { chords: ParsedChord[]; at: number[] } {
  const chords: ParsedChord[] = [];
  const at = ctx.grid.map((beat) => {
    if (!beat.chord) return -1;
    if (chords.length === 0 || chords[chords.length - 1]!.symbol !== beat.chord.symbol) chords.push(beat.chord);
    return chords.length - 1;
  });
  return { chords, at };
}

function pianoComp(ctx: Ctx, feel: FeelId, guided: GuideVoicing | null): NoteEvent[] {
  const out: NoteEvent[] = [];
  // The whole chorus is voiced at once, so that every change is led smoothly, the last
  // chord back into the first included.
  const run = chordRun(ctx);
  const planned = guided
    ? guideVoicings(run.chords, guided, ctx.key, ctx.lean ? LEAN_ZONE : GUIDE_ZONE)
    : fullVoicings(
        run.chords,
        ctx.lean
          ? { maxNotes: 3, low: 53, high: 74 } // F3..D5
          : { maxNotes: feel === "ballad" ? 5 : 4, low: feel === "ballad" ? 48 : 50 },
      );
  const gridIndex = (beat: number) => ((Math.floor(beat) % ctx.grid.length) + ctx.grid.length) % ctx.grid.length;
  const four = ctx.beatsPerBar === 4;
  const three = ctx.beatsPerBar === 3;

  ctx.timing.forEach((bar, barIdx) => {
    let cell: Cell;
    if (feel === "ballad") {
      cell = []; // filled below: one sustained hit per chord
    } else if (feel === "swing") {
      cell = four ? pickOne(ctx.rng, SWING_CELLS_4) : three ? pickOne(ctx.rng, SWING_CELLS_3) : [];
    } else if (feel === "two-feel") {
      cell = four ? pickOne(ctx.rng, TWO_FEEL_CELLS_4) : three ? pickOne(ctx.rng, SWING_CELLS_3) : [];
    } else if (feel === "bossa") {
      cell = four ? BOSSA_CELLS[barIdx % 2]! : [];
    } else {
      cell = four ? pickOne(ctx.rng, EVEN8_CELLS) : [];
    }
    cell = cell.filter(([p]) => p < bar.beats);

    // Make sure each chord in the bar is heard at least once.
    const hits: [number, number][] = [...cell];
    for (let i = 0; i < bar.beats; i++) {
      const info = beatAt(ctx, bar.startBeat + i);
      if (!info.isChange) continue;
      let span = 1;
      while (i + span < bar.beats && !beatAt(ctx, bar.startBeat + i + span).isChange) span++;
      const covered = hits.some(([p]) => p >= i - 0.5 && p < i + span - 0.5);
      if (!covered) hits.push([i, feel === "ballad" ? span - 0.05 : Math.min(span, 2) - 0.1]);
    }
    hits.sort((a, b) => a[0] - b[0]);

    for (const [pos, dur] of hits) {
      const abs = bar.startBeat + pos;
      // Off-beat hits just before a chord change anticipate the new chord.
      const ahead = beatAt(ctx, abs + 0.5);
      const isPush = pos % 1 !== 0 && ahead.isChange;
      const info = isPush ? ahead : beatAt(ctx, abs);
      if (!info.chord) continue;
      const voicing = planned[run.at[gridIndex(isPush ? abs + 0.5 : abs)]!]!;
      // Two or three notes carry less than four: lean on them a little.
      const base = (feel === "ballad" ? 0.45 : 0.6) + (guided ? Math.max(0, 4 - voicing.length) * 0.04 : 0);
      out.push({
        track: "piano",
        time: sw(ctx, abs),
        duration: dur,
        midi: voicing,
        velocity: clamp(base + (ctx.rng() - 0.5) * 0.15 + (isPush ? 0.08 : 0), 0.2, 1),
      });
    }
  });
  return out;
}

// --- Quartal piano --------------------------------------------------------

/** Hammered rhythms for quartal comping: [position, duration] in beats. */
const QUARTAL_CELLS_4: Cell[] = [
  [[0, 1.4], [1.5, 1.4], [3, 0.9]],
  [[0, 2.4], [2.5, 1.4]],
  [[0, 0.9], [1, 1.4], [2.5, 0.9], [3.5, 0.5]],
  [[0, 1.4], [1.5, 0.9], [2.5, 1.4]],
  [[0.5, 0.9], [1.5, 1.9], [3.5, 0.5]],
];
const QUARTAL_CELLS_3: Cell[] = [[[0, 1.4], [1.5, 1.4]], [[0, 0.9], [1, 0.9], [2, 0.9]], [[0, 2.9]]];

/** The notes of a scale across the keyboard, ascending. */
function scaleLadder(root: number, intervals: number[], low: number, high: number): number[] {
  const out: number[] = [];
  for (let m = low; m <= high; m++) if (intervals.includes(mod12(m - root))) out.push(m);
  return out;
}

/** Stack `count` notes upward from `start` in fourths, staying inside the scale
 *  (a perfect fourth where the scale has one, otherwise the nearest it offers). */
function stackFourths(ladder: number[], start: number, count: number): number[] {
  const notes = [start];
  while (notes.length < count) {
    const from = notes[notes.length - 1]!;
    const next = [5, 6, 4, 7].map((d) => from + d).find((n) => ladder.includes(n));
    if (next === undefined) break;
    notes.push(next);
  }
  return notes;
}

/**
 * Quartal comping: the left hand strikes heavy open fifths low in the bass and
 * lets them ring like a pedal; the right hand hammers three- and four-note
 * stacks of fourths that slide in parallel up and down the chord's mode.
 * The effect is open and modal rather than spelling out each change.
 */
function quartalComp(ctx: Ctx, key: ParsedKey | null | undefined): NoteEvent[] {
  const out: NoteEvent[] = [];
  let ladderIndex = -1; // where the right hand is on the current mode's ladder
  let direction = 1;
  let lastChordSymbol = "";

  ctx.timing.forEach((bar) => {
    // Left hand: root, fifth and octave, struck hard on the bar and on each new chord.
    for (let i = 0; i < bar.beats; i++) {
      const info = beatAt(ctx, bar.startBeat + i);
      if (!info.chord || !(i === 0 || info.isChange)) continue;
      let span = 1;
      while (i + span < bar.beats && !beatAt(ctx, bar.startBeat + i + span).isChange) span++;
      let low = 36 + mod12(info.chord.bass); // C2..B2
      if (low > 43) low -= 12; // keep it down in the growl register
      if (ctx.lean) low += 12; // ...unless the sound would only buzz down there
      const fifth = info.chord.intervals.includes(6) && !info.chord.intervals.includes(7) ? 6 : info.chord.intervals.includes(8) && !info.chord.intervals.includes(7) ? 8 : 7;
      out.push({
        track: "piano",
        time: bar.startBeat + i,
        duration: span - 0.05,
        midi: ctx.lean ? [low, low + fifth] : [low, low + fifth, low + 12],
        velocity: clamp(0.88 + (ctx.rng() - 0.5) * 0.1, 0.2, 1),
      });
    }

    // Right hand: fourths planing through the mode.
    const cells = ctx.beatsPerBar === 4 ? QUARTAL_CELLS_4 : ctx.beatsPerBar === 3 ? QUARTAL_CELLS_3 : [[[0, bar.beats - 0.1]] as Cell[number][]];
    const cell = pickOne(ctx.rng, cells as Cell[]).filter(([p]) => p < bar.beats);
    for (const [pos, dur] of cell) {
      const abs = bar.startBeat + pos;
      const ahead = beatAt(ctx, abs + 0.5);
      const isPush = pos % 1 !== 0 && ahead.isChange;
      const info = isPush ? ahead : beatAt(ctx, abs);
      if (!info.chord) continue;
      const scale = getScale(defaultScaleFor(info.chord, key));
      const ladder = scaleLadder(info.chord.root, scale.intervals, 53, 84); // F3..C6
      if (ladder.length < 4) continue;
      // Starting notes that leave room for the stack and sit mid-keyboard.
      const starts = ladder.map((n, k) => ({ n, k })).filter(({ n }) => n >= 55 && n <= 67);
      if (starts.length === 0) continue;
      if (info.chord.symbol !== lastChordSymbol || ladderIndex < 0) {
        // New chord: land on the stack built from the root, 4th or 5th nearest to where the hand is.
        const anchors = starts.filter(({ n }) => [0, 5, 7].includes(mod12(n - info.chord!.root)));
        const pool = anchors.length ? anchors : starts;
        const here = ladderIndex >= 0 && ladder[ladderIndex] !== undefined ? ladder[ladderIndex]! : 60;
        ladderIndex = pool.reduce((a, b) => (Math.abs(b.n - here) < Math.abs(a.n - here) ? b : a)).k;
        lastChordSymbol = info.chord.symbol;
      } else {
        // Same chord: slide the whole shape a step or two along the mode.
        if (ctx.rng() < 0.25) direction = -direction;
        ladderIndex += direction * (ctx.rng() < 0.3 ? 2 : 1);
        const min = starts[0]!.k;
        const max = starts[starts.length - 1]!.k;
        if (ladderIndex > max) {
          ladderIndex = max - 1;
          direction = -1;
        }
        if (ladderIndex < min) {
          ladderIndex = min + 1;
          direction = 1;
        }
        ladderIndex = clamp(ladderIndex, min, max);
      }
      const size = ctx.rng() < 0.6 ? 4 : 3;
      const voicing = stackFourths(ladder, ladder[ladderIndex]!, ctx.lean ? 3 : size);
      if (voicing.length < 3) continue;
      out.push({
        track: "piano",
        time: sw(ctx, abs),
        duration: dur,
        midi: voicing,
        velocity: clamp(0.8 + (ctx.rng() - 0.5) * 0.16 + (pos === 0 ? 0.06 : 0), 0.2, 1),
      });
    }
  });
  return out;
}

// --- Melody -------------------------------------------------------------

/** Melody notes as played: swing applied to off-beat 8ths, tied notes merged. */
function melodyEvents(ctx: Ctx, bars: Bar[], timing: BarTiming[], pickupBeats: number): MelodyEvent[] {
  // Swing is felt against the form's beats, so measure from the first full bar.
  const swung = (t: number) => sw(ctx, t - pickupBeats) + pickupBeats;
  const out: MelodyEvent[] = [];
  // The note still sounding because the previous one was tied into it.
  let tied: { event: MelodyEvent; endStraight: number } | null = null;

  bars.forEach((bar, barIndex) => {
    let pos = timing[barIndex]!.startBeat;
    if (!bar.melody) {
      tied = null;
      return;
    }
    bar.melody.forEach((note, i) => {
      const start = pos;
      pos += note.beats;
      const id = melodyNoteId(barIndex, i);
      const pitch = note.pitch ? parsePitch(note.pitch) : null;
      if (!pitch) {
        tied = null;
        return;
      }
      const t: { event: MelodyEvent; endStraight: number } | null = tied;
      if (t && t.event.midi === pitch.midi && Math.abs(t.endStraight - start) < 1e-6) {
        t.event.ids.push(id);
        t.endStraight = pos;
        t.event.duration = swung(pos) - t.event.time;
        tied = note.tie ? t : null;
        return;
      }
      const time = swung(start);
      const onBeat = Math.abs(start - pickupBeats - Math.round(start - pickupBeats)) < 1e-6;
      const event: MelodyEvent = {
        track: "melody",
        time,
        duration: swung(pos) - time,
        midi: pitch.midi,
        velocity: onBeat ? 0.8 : 0.72,
        ids: [id],
      };
      out.push(event);
      tied = note.tie ? { event, endStraight: pos } : null;
    });
  });
  // Leave a hair of space so repeated notes re-attack audibly.
  for (const e of out) e.duration = Math.max(0.1, e.duration - 0.03);
  return out;
}

// --- Drums --------------------------------------------------------------

type DrumPattern = "ride" | "ride-two" | "brushes" | "hihat" | "bossa" | "backbeat" | "click" | "off";

function drumPattern(style: DrumStyle, feel: FeelId): DrumPattern {
  if (style !== "auto") return style;
  return ({ swing: "ride", "two-feel": "ride-two", ballad: "brushes", bossa: "bossa", even8: "backbeat" } as const)[feel];
}

function drums(ctx: Ctx, pattern: DrumPattern): DrumEvent[] {
  const out: DrumEvent[] = [];
  if (pattern === "off") return out;
  const hit = (time: number, voice: DrumVoice, velocity: number) =>
    out.push({ track: "drums", time: sw(ctx, time), voice, velocity: clamp(velocity, 0, 1) });
  const bpb = ctx.beatsPerBar;

  ctx.timing.forEach((bar, barIdx) => {
    for (let i = 0; i < bar.beats; i++) {
      const t = bar.startBeat + i;
      const backbeat = bpb === 3 ? i > 0 : i % 2 === 1;
      switch (pattern) {
        case "ride":
        case "ride-two": {
          hit(t, "ride", backbeat ? 0.6 : 0.5);
          if (backbeat) hit(t + 0.5, "ride", 0.35);
          if (backbeat) hit(t, "hihat", 0.45);
          if (pattern === "ride") hit(t, "kick", 0.15);
          else if (!backbeat) hit(t, "kick", 0.3);
          if (ctx.rng() < 0.08) hit(t + 0.5, "snare", 0.25);
          break;
        }
        case "brushes": {
          hit(t, "brush", 0.32);
          hit(t + 0.5, "brush", 0.14);
          if (backbeat) hit(t, "hihat", 0.25);
          break;
        }
        case "hihat": {
          if (backbeat) hit(t, "hihat", 0.6);
          break;
        }
        case "click": {
          hit(t, "stick", i === 0 ? 0.9 : 0.55);
          break;
        }
        case "bossa": {
          hit(t, "hihat", 0.35);
          hit(t + 0.5, "hihat", 0.22);
          if (i === 0 || i === 2) hit(t, "kick", 0.4);
          if (i === 1 || i === 3) hit(t + 0.5, "kick", 0.3);
          break;
        }
        case "backbeat": {
          hit(t, "hihat", 0.4);
          hit(t + 0.5, "hihat", 0.25);
          if (backbeat) hit(t, "snare", 0.55);
          else hit(t, "kick", 0.6);
          break;
        }
      }
    }
    if (pattern === "bossa" && bpb === 4) {
      // 3-2 bossa clave on the rim, across two bars.
      const clave = barIdx % 2 === 0 ? [0, 1.5, 3] : [1, 2.5];
      for (const p of clave) hit(bar.startBeat + p, "rim", 0.5);
    }
  });
  return out;
}

// --- utils --------------------------------------------------------------

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

/** Small deterministic PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
