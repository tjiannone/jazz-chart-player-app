import { bassOctaveDrop } from "./bassFigure";
import { barTimeline } from "./chart";
import { isNoChord, parseChord } from "./chord";
import { defaultScaleFor, getScale } from "./improv";
import type { ParsedKey } from "./key";
import { mod12, nearestWithPc } from "./notes";
import { bassNoteId, melodyNoteId, parsePitch } from "./melody";
import type { Bar, BarTiming, Chart, DrumEvent, DrumVoice, MelodyEvent, NoteEvent, ParsedChord, PerformanceEvent } from "./types";
import { fullVoicings, GUIDE_ZONE, guideVoicings, stackVoicings, type GuideVoicing, type VoicingZone } from "./guideVoicing";
import { BASS_HIGH, BASS_LOW } from "./voicing";

export type FeelId = "swing" | "bebop" | "hard-bop" | "charleston" | "four" | "modal" | "two-feel" | "ballad" | "bossa" | "even8";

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
  {
    id: "bebop",
    label: "Bebop",
    description: "Fast and light: short off-beat stabs, the bass drum dropping bombs (Dizzy Gillespie, Bud Powell)",
    defaultTempo: 220,
    defaultSwing: 0.58,
  },
  {
    id: "hard-bop",
    label: "Hard bop",
    description: "Heavier, bluesier swing: strong 2 and 4, rim click on 4, riffing piano (Art Blakey, Horace Silver, early Coltrane)",
    defaultTempo: 160,
    defaultSwing: 0.66,
  },
  {
    id: "charleston",
    label: "Charleston",
    description: "The comping figure to learn first: beat 1 and the 'and' of 2, every bar, over a walking bass",
    defaultTempo: 150,
    defaultSwing: 0.64,
  },
  {
    id: "four",
    label: "Four to the bar",
    description: "A chord on every beat, leaning on 2 and 4, over a strong walking bass (Oscar Peterson trio, Count Basie)",
    defaultTempo: 132,
    defaultSwing: 0.67,
  },
  {
    id: "modal",
    label: "Modal",
    description: "Bass pedal and ostinato, rolling triplet drums, hammered piano (Coltrane quartet; try it with the Quartal piano style for McCoy Tyner)",
    defaultTempo: 200,
    defaultSwing: 0.66,
  },
  { id: "two-feel", label: "Two feel", description: "Bass in half notes, light swing", defaultTempo: 130, defaultSwing: 0.64 },
  { id: "ballad", label: "Ballad", description: "Sustained chords, brushes, half-note bass", defaultTempo: 66, defaultSwing: 0.62 },
  { id: "bossa", label: "Bossa", description: "Straight 8ths, clave rim, root-fifth bass", defaultTempo: 140, defaultSwing: 0.5 },
  { id: "even8", label: "Even 8ths", description: "Straight-eighth groove, backbeat", defaultTempo: 110, defaultSwing: 0.5 },
];

export function getFeel(id: FeelId): FeelInfo {
  return FEELS.find((f) => f.id === id) ?? FEELS[0]!;
}

/** Which drum pattern to play. "auto" follows the feel. */
export type DrumStyle = "auto" | "ride" | "bebop" | "hard-bop" | "four" | "elvin" | "brushes" | "hihat" | "bossa" | "backbeat" | "click" | "off";

export const DRUM_STYLES: { id: DrumStyle; label: string }[] = [
  { id: "auto", label: "Auto (follows the feel)" },
  { id: "ride", label: "Swing ride cymbal" },
  { id: "bebop", label: "Bebop (ride, bass-drum bombs)" },
  { id: "hard-bop", label: "Hard bop (strong 2 & 4, rim on 4)" },
  { id: "four", label: "Four on the floor, feathered (Basie)" },
  { id: "elvin", label: "Rolling triplets (Elvin Jones)" },
  { id: "brushes", label: "Brushes" },
  { id: "hihat", label: "Hi-hat on 2 & 4 only" },
  { id: "bossa", label: "Bossa (rim clave)" },
  { id: "backbeat", label: "Backbeat (kick & snare)" },
  { id: "click", label: "Metronome click" },
  { id: "off", label: "No drums" },
];

/** What the bass plays. "auto" follows the feel. */
export type BassStyle = "auto" | "walking" | "walking-heavy" | "pedal" | "half" | "root-fifth";

export const BASS_STYLES: { id: BassStyle; label: string }[] = [
  { id: "auto", label: "Auto (follows the feel)" },
  { id: "walking", label: "Walking, four to the bar" },
  { id: "walking-heavy", label: "Walking, heavier" },
  { id: "pedal", label: "Pedal and ostinato (modal)" },
  { id: "half", label: "Half notes (two feel)" },
  { id: "root-fifth", label: "Root and fifth (bossa)" },
];

/**
 * Where in the bar the piano puts its chords: the comping rhythm of one of the feels, or
 * "auto" for the feel being played. (Which notes it plays is the HarmonyMode.)
 */
export type CompStyle = "auto" | FeelId;

export const COMP_STYLES: { id: CompStyle; label: string }[] = [
  { id: "auto", label: "Auto (follows the feel)" },
  { id: "swing", label: "Swing (varied)" },
  { id: "bebop", label: "Bebop stabs" },
  { id: "hard-bop", label: "Hard bop riffs" },
  { id: "charleston", label: "Charleston" },
  { id: "four", label: "Four to the bar" },
  { id: "modal", label: "Modal (hammered)" },
  { id: "two-feel", label: "Two feel (sparse)" },
  { id: "ballad", label: "Ballad (sustained)" },
  { id: "bossa", label: "Bossa" },
  { id: "even8", label: "Even 8ths" },
];

/**
 * How the piano comps. "quartal": stacked fourths over open fifths, in the manner of McCoy Tyner.
 * "rootless-ab": the seventh chord on the chord's 3rd, in its A or B position (see `stackTones`).
 */
export type HarmonyMode = "standard" | "quartal" | GuideVoicing | "rootless-ab";

/** The piano styles, in the order they are offered. */
export const HARMONY_MODES: { id: HarmonyMode; label: string; hint: string }[] = [
  { id: "standard", label: "Standard voicings", hint: "Full comping chords, three or four notes" },
  { id: "quartal", label: "Quartal (stacked 4ths)", hint: "Open fifths below, fourths sliding through the mode above" },
  { id: "shell", label: "Shell (3rd & 7th)", hint: "Only the two notes that say what the chord is" },
  { id: "shell-ext", label: "Shell + extensions", hint: "3rd and 7th with a colour tone on top" },
  { id: "rootless", label: "Rootless", hint: "3rd, 7th and the extensions that fit; no root, no fifth" },
  { id: "rootless-ab", label: "Rootless A/B (3 5 7 9)", hint: "The 7th chord on the chord's 3rd: from its root (3 5 7 9) or in second inversion (7 9 3 5), whichever leads best. Never the root" },
];

/** Square waves and the like are set a little higher. */
const LEAN_ZONE: VoicingZone = { low: 53, high: 64, top: 79 };

export interface ArrangeOptions {
  feel: FeelId;
  /** Drum pattern; defaults to the feel's own. */
  drums?: DrumStyle;
  /**
   * Have the drums set up the resolutions: a light fill at the end of a chord acting as a
   * dominant (a V going to its I), and an accent where it lands. Off unless asked for.
   */
  fills?: boolean;
  /** Bass line; defaults to the feel's own. */
  bass?: BassStyle;
  /** The piano's comping rhythm; defaults to the feel's own. (Quartal comping keeps its own.) */
  comping?: CompStyle;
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
  /** Where the off-beat eighth falls within its beat, as the band plays it: 0.5 straight, 0.667 triplet swing. */
  swing: number;
}

/**
 * A tune played twice through: `first` as it is, and then `again` from the top of its form. The
 * pickup is played once, so `again` comes in after its own; and its melody is left out: the
 * second chorus is there to be played over. The bars of the second chorus are numbered as they
 * were the first time.
 */
export function thenAgain(first: Arrangement, again: Arrangement): Arrangement {
  const from = again.pickupBeats - 1e-6;
  const shift = first.totalBeats - again.pickupBeats;
  const events = [...first.events];
  for (const e of again.events) if (e.track !== "melody" && e.time >= from) events.push({ ...e, time: e.time + shift });
  events.sort((a, b) => a.time - b.time);
  const timing = [...first.timing, ...again.timing.filter((bar) => bar.startBeat >= from).map((bar) => ({ ...bar, startBeat: bar.startBeat + shift }))];
  return { ...first, events, timing, totalBeats: first.totalBeats + again.totalBeats - again.pickupBeats };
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

  // Where each section begins, in beats of the form: a drummer marks these.
  const sectionStarts = new Set<number>();
  {
    let barIndex = 0;
    for (const section of chart.sections) {
      const first = section.bars.findIndex((b) => !b.pickup);
      const start = first < 0 ? undefined : formTiming[barIndex + first - (pickupBeats ? 1 : 0)];
      if (start) sectionStarts.add(start.startBeat);
      barIndex += section.bars.length;
    }
  }

  const ctx: Ctx = {
    grid, timing: formTiming, beatsPerBar, swing, rng, totalBeats: totalBeats - pickupBeats,
    lean: options.voicing === "lean", key: options.key ?? null, sectionStarts, fills: options.fills === true,
  };
  const events: PerformanceEvent[] = [];
  if (grid.length > 0) {
    // Each player makes their own choices: changing what one of them plays leaves the others as they were.
    const seed = options.seed ?? 1;
    const player = (n: number): Ctx => (n === 0 ? ctx : { ...ctx, rng: mulberry32((seed + n * 0x9e3779b1) >>> 0) });
    events.push(...bassLine(player(0), feel.id, options.bass ?? "auto"));
    const harmony = options.harmony ?? "standard";
    const comping = options.comping && options.comping !== "auto" ? options.comping : feel.id;
    events.push(...(harmony === "quartal" ? quartalComp(player(1), options.key) : pianoComp(player(1), comping, harmony === "standard" ? null : harmony)));
    events.push(...drums(player(2), drumPattern(options.drums ?? "auto", feel.id)));
    for (const e of events) e.time += pickupBeats;
  }
  events.push(...melodyEvents(ctx, bars, timing, pickupBeats));
  playWrittenBass(events, writtenBass(ctx, bars, timing, pickupBeats), bars, timing);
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

  return { events, countIn, countInBeats: countInBars * beatsPerBar, timing, totalBeats, beatsPerBar, pickupBeats, swing };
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
  /** The beats of the form on which a section begins. */
  sectionStarts: Set<number>;
  /** Whether the drums set up the resolutions. */
  fills: boolean;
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

/** The bass line each feel plays when none is asked for. */
const BASS_OF_FEEL: Record<FeelId, Exclude<BassStyle, "auto">> = {
  swing: "walking", bebop: "walking", charleston: "walking",
  // Hard bop and the four-beat trio sit on a heavier quarter note.
  "hard-bop": "walking-heavy", four: "walking-heavy",
  modal: "pedal", "two-feel": "half", ballad: "half", bossa: "root-fifth", even8: "root-fifth",
};

function bassLine(ctx: Ctx, feel: FeelId, style: BassStyle): NoteEvent[] {
  switch (style === "auto" ? BASS_OF_FEEL[feel] : style) {
    case "walking": return walkingBass(ctx);
    case "walking-heavy": return walkingBass(ctx, 0.07);
    case "pedal": return pedalBass(ctx);
    case "root-fifth": return rootFifthBass(ctx, feel === "bossa" ? 0.7 : 0.8);
    case "half": return halfNoteBass(ctx, feel === "ballad" ? 0.55 : 0.7);
  }
}

function chordTones(chord: ParsedChord): number[] {
  return chord.intervals.filter((i) => i < 12).map((i) => mod12(chord.root + i));
}

function walkingBass(ctx: Ctx, weight = 0): NoteEvent[] {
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
    out.push({ track: "bass", time: b, duration: 0.9, midi: [note], velocity: (here.isChange ? 0.85 : 0.75) + weight });
    prev = note;
  }
  return out;
}

/**
 * Modal bass: the root held down as a pedal and worked into a figure with its fifth and
 * octave, instead of a line walking through the changes. The figure turns over every four
 * bars; a bar with more than one chord gets each root in turn.
 */
function pedalBass(ctx: Ctx): NoteEvent[] {
  const out: NoteEvent[] = [];
  const note = (time: number, midi: number, duration: number, velocity: number) =>
    out.push({ track: "bass", time: sw(ctx, time), duration, midi: [fitBass(midi)], velocity });
  ctx.timing.forEach((bar, barIdx) => {
    // The chords of this bar and the beat each starts on.
    const starts: { beat: number; chord: ParsedChord }[] = [];
    for (let i = 0; i < bar.beats; i++) {
      const info = beatAt(ctx, bar.startBeat + i);
      if (info.chord && (i === 0 || info.isChange)) starts.push({ beat: i, chord: info.chord });
    }
    if (starts.length === 0) return;
    const low = (chord: ParsedChord) => fitBass(24 + mod12(chord.bass)); // down in the bottom octave
    const fifthOf = (chord: ParsedChord) => (chord.intervals.includes(7) ? 7 : chord.intervals.includes(6) ? 6 : chord.intervals.includes(8) ? 8 : 7);
    const t = bar.startBeat;
    if (starts.length > 1 || starts[0]!.beat > 0) {
      starts.forEach((s, k) => {
        const end = starts[k + 1]?.beat ?? bar.beats;
        const span = end - s.beat;
        note(t + s.beat, low(s.chord), Math.min(span, 2) - 0.1, 0.88);
        if (span >= 2) note(t + end - 0.5, low(s.chord) + fifthOf(s.chord), 0.4, 0.7);
      });
      return;
    }
    const chord = starts[0]!.chord;
    const r = low(chord);
    const f = r + fifthOf(chord);
    const next = beatAt(ctx, t + bar.beats).chord;
    // Into a new root: lean on the note just below it. Otherwise back to the fifth.
    const lead = next && mod12(next.bass) !== mod12(chord.bass) ? low(next) - 1 : f;
    if (bar.beats === 3) {
      if (barIdx % 2 === 0) [[0, r, 1.9, 0.9], [2, f, 0.9, 0.75]].forEach(([p, m, d, v]) => note(t + p!, m!, d!, v!));
      else [[0, r, 0.9, 0.88], [1, f, 0.9, 0.72], [2, lead, 0.9, 0.75]].forEach(([p, m, d, v]) => note(t + p!, m!, d!, v!));
      return;
    }
    if (bar.beats !== 4) {
      note(t, r, bar.beats - 0.1, 0.88);
      return;
    }
    const figures: [number, number, number, number][][] = [
      [[0, r, 1.4, 0.9], [1.5, f, 0.45, 0.7], [2, r + 12, 0.9, 0.8], [3, f, 0.9, 0.74]],
      [[0, r, 1.4, 0.88], [1.5, f, 0.45, 0.7], [2, r, 1.4, 0.82], [3.5, f, 0.45, 0.7]],
      [[0, r, 0.9, 0.9], [1, r + 12, 0.9, 0.74], [2, f, 1.4, 0.8], [3.5, r + 12, 0.45, 0.7]],
      [[0, r, 1.9, 0.9], [2, f, 0.9, 0.8], [3, lead, 0.9, 0.76]],
    ];
    for (const [p, m, d, v] of figures[barIdx % 4]!) note(t + p, m, d, v);
  });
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
    if (pickup !== null) out.push({ track: "bass", time: sw(ctx, b + 1.5), duration: 0.45, midi: [pickup], velocity: velocity - 0.1 });
  }
  return out;
}

// --- Piano --------------------------------------------------------------

/** One bar of comping: where each chord is struck, how long it is held, and how hard beyond the usual. */
type Cell = [position: number, duration: number, accent?: number][];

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
/** Bebop: little, short and off the beat; a push into the next bar as often as not. */
const BEBOP_CELLS_4: Cell[] = [
  [[1.5, 0.3]],
  [[3.5, 0.3, 0.05]],
  [[1.5, 0.3], [3.5, 0.3, 0.05]],
  [[0, 0.3], [2.5, 0.3]],
  [[0.5, 0.3], [2.5, 0.3]],
  [[2, 0.3], [3.5, 0.3, 0.05]],
  [[0, 0.3]],
  [[0.5, 0.3], [3, 0.3]],
];
const BEBOP_CELLS_3: Cell[] = [[[1.5, 0.3]], [[0, 0.3], [2.5, 0.3]], [[2.5, 0.3]], [[0.5, 0.3], [2, 0.3]]];
/** Hard bop: fuller figures that are set up and then repeated, like a riff. */
const HARD_BOP_CELLS_4: Cell[] = [
  [[0, 1.3], [1.5, 0.4]],
  [[0, 0.4], [1.5, 0.4], [3, 0.9]],
  [[1.5, 0.4], [2.5, 1.3]],
  [[0, 0.4], [1, 0.4], [2.5, 1.3]],
  [[0.5, 0.4], [1.5, 0.4], [3, 0.9]],
  [[1, 0.4, 0.06], [3, 0.4, 0.06]],
];
const HARD_BOP_CELLS_3: Cell[] = [[[0, 0.9], [1.5, 0.4]], [[0, 0.4], [1, 0.4], [2, 0.9]], [[1, 0.4, 0.06], [2, 0.4]]];
/** The Charleston: a dotted quarter and an eighth. */
const CHARLESTON: Cell = [[0, 1.35, 0.04], [1.5, 0.45]];
/** Four to the bar: every beat, short, with the weight on 2 and 4. */
const FOUR_TO_THE_BAR: Cell = [[0, 0.5], [1, 0.5, 0.12], [2, 0.5], [3, 0.5, 0.12]];
/** Modal: struck hard and left to ring, across the beat as much as on it. */
const MODAL_CELLS_4: Cell[] = [
  [[0, 1.4, 0.08], [1.5, 1.4], [3, 0.9]],
  [[0, 2.4, 0.08], [2.5, 1.4]],
  [[0, 0.9, 0.08], [1.5, 0.9], [2.5, 0.9], [3.5, 0.5]],
  [[0, 1.4, 0.08], [1.5, 0.9], [3.5, 0.5]],
];
const MODAL_CELLS_3: Cell[] = [[[0, 1.4, 0.08], [1.5, 1.4]], [[0, 0.9, 0.08], [1, 0.9], [2, 0.9]], [[0, 2.4, 0.08], [2.5, 0.5]]];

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

function pianoComp(ctx: Ctx, feel: FeelId, guided: GuideVoicing | "rootless-ab" | null): NoteEvent[] {
  const out: NoteEvent[] = [];
  // The whole chorus is voiced at once, so that every change is led smoothly, the last
  // chord back into the first included.
  const run = chordRun(ctx);
  const planned = guided === "rootless-ab"
    ? stackVoicings(run.chords, ctx.key, ctx.lean ? LEAN_ZONE : GUIDE_ZONE)
    : guided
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

  let riff: Cell = [];
  /** The bar before ended by pushing this bar's first chord: it has been heard, and isn't struck again on 1. */
  let pushed = false;
  const lean = feel === "bebop" || feel === "hard-bop" || feel === "modal";
  ctx.timing.forEach((bar, barIdx) => {
    let cell: Cell;
    if (feel === "ballad") {
      cell = []; // filled below: one sustained hit per chord
    } else if (feel === "bebop") {
      cell = four ? pickOne(ctx.rng, BEBOP_CELLS_4) : three ? pickOne(ctx.rng, BEBOP_CELLS_3) : [];
    } else if (feel === "hard-bop") {
      // A figure is chosen for two bars at a time, and answered with a push at the end of the second.
      if (barIdx % 2 === 0 || riff.length === 0) riff = four ? pickOne(ctx.rng, HARD_BOP_CELLS_4) : three ? pickOne(ctx.rng, HARD_BOP_CELLS_3) : [];
      cell = barIdx % 2 === 1 && four && !riff.some(([p]) => p >= 3) ? [...riff, [3.5, 0.4]] : riff;
    } else if (feel === "charleston") {
      cell = four || three ? CHARLESTON : [];
    } else if (feel === "four") {
      cell = FOUR_TO_THE_BAR;
    } else if (feel === "modal") {
      cell = four ? MODAL_CELLS_4[(barIdx + (ctx.rng() < 0.3 ? 1 : 0)) % MODAL_CELLS_4.length]! : three ? MODAL_CELLS_3[barIdx % MODAL_CELLS_3.length]! : [];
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
    const hits: Cell = [...cell];
    for (let i = 0; i < bar.beats; i++) {
      const info = beatAt(ctx, bar.startBeat + i);
      if (!info.isChange) continue;
      let span = 1;
      while (i + span < bar.beats && !beatAt(ctx, bar.startBeat + i + span).isChange) span++;
      const covered = hits.some(([p]) => p >= i - 0.5 && p < i + span - 0.5) || (i === 0 && pushed && lean);
      // (In bebop even this is a stab; in the four-beat feel the chord is on every beat anyway.)
      if (!covered) hits.push([i, feel === "ballad" ? span - 0.05 : feel === "bebop" ? 0.35 : Math.min(span, 2) - 0.1]);
    }
    hits.sort((a, b) => a[0] - b[0]);
    pushed = false;

    for (const [pos, dur, accent = 0] of hits) {
      const abs = bar.startBeat + pos;
      // Off-beat hits just before a chord change anticipate the new chord.
      const ahead = beatAt(ctx, abs + 0.5);
      const isPush = pos % 1 !== 0 && ahead.isChange;
      const info = isPush ? ahead : beatAt(ctx, abs);
      if (!info.chord) continue;
      if (isPush && pos + 0.5 >= bar.beats) pushed = true;
      const voicing = planned[run.at[gridIndex(isPush ? abs + 0.5 : abs)]!]!;
      // Two or three notes carry less than four: lean on them a little.
      const level = feel === "ballad" ? 0.45 : feel === "four" ? 0.5 : feel === "modal" ? 0.7 : feel === "hard-bop" ? 0.64 : 0.6;
      const base = level + accent + (guided ? Math.max(0, 4 - voicing.length) * 0.04 : 0);
      out.push({
        track: "piano",
        time: sw(ctx, abs),
        duration: dur,
        midi: voicing,
        velocity: clamp(base + (ctx.rng() - 0.5) * (feel === "four" ? 0.06 : 0.15) + (isPush ? 0.08 : 0), 0.2, 1),
        chord: info.chord.symbol,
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
        chord: info.chord.symbol,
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
        chord: info.chord.symbol,
      });
    }
  });
  return out;
}

// --- Melody -------------------------------------------------------------

/**
 * A bass line written on the page, as the bass plays it: swing on the off-beat eighths, tied
 * notes held as one. A bass part is written an octave above where a double bass sounds, so a
 * line that goes above the top of the instrument here (E3) is played an octave down, all of it.
 */
function writtenBass(ctx: Ctx, bars: Bar[], timing: BarTiming[], pickupBeats: number): NoteEvent[] {
  const swung = (t: number) => sw(ctx, t - pickupBeats) + pickupBeats;
  const out: NoteEvent[] = [];
  let tied: { event: NoteEvent; endStraight: number } | null = null;
  bars.forEach((bar, barIndex) => {
    let pos = timing[barIndex]!.startBeat;
    if (!bar.bass?.length) {
      tied = null;
      return;
    }
    bar.bass.forEach((note, i) => {
      const start = pos;
      pos += note.beats;
      const id = bassNoteId(barIndex, i);
      const pitch = note.pitch ? parsePitch(note.pitch) : null;
      if (!pitch) {
        tied = null;
        return;
      }
      const t: { event: NoteEvent; endStraight: number } | null = tied;
      if (t && t.event.midi[0] === pitch.midi && Math.abs(t.endStraight - start) < 1e-6) {
        t.event.ids!.push(id);
        t.endStraight = pos;
        t.event.duration = swung(pos) - t.event.time;
        tied = note.tie ? t : null;
        return;
      }
      const time = swung(start);
      const onBeat = Math.abs(start - pickupBeats - Math.round(start - pickupBeats)) < 1e-6;
      const event: NoteEvent = { track: "bass", time, duration: swung(pos) - time, midi: [pitch.midi], velocity: onBeat ? 0.88 : 0.8, ids: [id] };
      out.push(event);
      tied = note.tie ? { event, endStraight: pos } : null;
    });
  });
  if (!out.length) return out;
  const down = bassOctaveDrop(bars);
  for (const e of out) {
    e.midi = [e.midi[0]! - down];
    // A hair of space, so that a repeated note is heard to be struck again.
    e.duration = Math.max(0.1, e.duration - 0.04);
  }
  return out;
}

/** In the bars that have a written bass line, the bass plays that and nothing of its own. */
function playWrittenBass(events: PerformanceEvent[], written: NoteEvent[], bars: Bar[], timing: BarTiming[]): void {
  const spans = bars.flatMap((bar, i) => (bar.bass?.length ? [[timing[i]!.startBeat, timing[i]!.startBeat + timing[i]!.beats] as const] : []));
  if (!spans.length) return;
  for (let k = events.length - 1; k >= 0; k--) {
    const e = events[k]!;
    if (e.track !== "bass") continue;
    if (spans.some(([from, to]) => e.time >= from - 1e-6 && e.time < to - 1e-6)) events.splice(k, 1);
    else {
      // A note of the bass's own that would ring on into a written bar stops at the bar line.
      const into = spans.find(([from]) => e.time < from && e.time + e.duration > from);
      if (into) e.duration = Math.max(0.05, into[0] - e.time - 0.02);
    }
  }
  events.push(...written);
}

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

type DrumPattern = "ride" | "ride-two" | "bebop" | "hard-bop" | "four" | "elvin" | "brushes" | "hihat" | "bossa" | "backbeat" | "click" | "off";

function drumPattern(style: DrumStyle, feel: FeelId): DrumPattern {
  if (style !== "auto") return style;
  return (
    {
      swing: "ride", bebop: "bebop", "hard-bop": "hard-bop", charleston: "ride", four: "four", modal: "elvin",
      "two-feel": "ride-two", ballad: "brushes", bossa: "bossa", even8: "backbeat",
    } as const
  )[feel];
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
        case "bebop": {
          // Light on top: the ride and the hi-hat keep the time, the bass drum is barely felt...
          hit(t, "ride", backbeat ? 0.55 : 0.45);
          if (backbeat) hit(t + 0.5, "ride", 0.32);
          if (backbeat) hit(t, "hihat", 0.5);
          hit(t, "kick", 0.1);
          // ...until it drops a bomb on an off-beat, with the snare chattering in between.
          const r = ctx.rng();
          if (r < 0.1) hit(t + 0.5, "kick", 0.55);
          else if (r < 0.26) hit(t + 0.5, "snare", 0.28);
          else if (r < 0.31) hit(t, "snare", 0.3);
          break;
        }
        case "hard-bop": {
          // The weight is on 2 and 4: a louder ride and hi-hat there, and a rim click on the last beat.
          hit(t, "ride", backbeat ? 0.7 : 0.5);
          if (backbeat) hit(t + 0.5, "ride", 0.4);
          if (backbeat) hit(t, "hihat", 0.6);
          else hit(t, "kick", 0.22);
          const lastBeat = i === bar.beats - 1;
          if (lastBeat && bar.beats >= 3) hit(t, "rim", 0.45);
          // Every fourth bar the snare rolls into the next one.
          if (lastBeat && barIdx % 4 === 3) {
            hit(t + 1 / 3, "snare", 0.34);
            hit(t + 2 / 3, "snare", 0.5);
          } else if (ctx.rng() < 0.07) hit(t + 0.5, "snare", 0.3);
          break;
        }
        case "four": {
          // Four even beats from everyone: a quiet ride, the bass drum feathered under each one.
          hit(t, "ride", 0.42);
          if (backbeat) hit(t + 0.5, "ride", 0.28);
          if (backbeat) hit(t, "hihat", 0.55);
          hit(t, "kick", 0.2);
          break;
        }
        case "elvin": {
          // Triplets under everything: the ride marks each beat and the last third of it,
          // leaning on the upbeats rather than on 2 and 4.
          hit(t, "ride", 0.55);
          hit(t + 2 / 3, "ride", i % 2 === 1 ? 0.42 : 0.3);
          if (backbeat) hit(t, "hihat", 0.4);
          // The snare and bass drum roll through the other thirds...
          const r = ctx.rng();
          if (r < 0.3) hit(t + 1 / 3, "snare", 0.2 + ctx.rng() * 0.15);
          if (r > 0.55) hit(t + 2 / 3, "kick", 0.3 + ctx.rng() * 0.2);
          // ...and in the second half of each four bars an accent falls every beat and a half:
          // three against the bar's four (or two), running across the bar lines.
          if (barIdx % 4 >= 2) {
            if ((t * 2) % 3 === 0) hit(t, "snare", 0.42);
            if ((t * 2 + 1) % 3 === 0) hit(t + 0.5, "snare", 0.42);
          }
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
  if (ctx.fills) setUps(ctx, pattern, (time, voice, velocity) => out.push({ track: "drums", time: sw(ctx, time), voice, velocity: clamp(velocity, 0, 1), fill: true }));
  // Where a set-up lands on a stroke the pattern already has, the two are one stroke, the louder.
  const strokes = new Map<string, DrumEvent>();
  for (const e of out) {
    const key = `${e.time.toFixed(4)}|${e.voice}`;
    const had = strokes.get(key);
    if (!had || e.velocity > had.velocity) strokes.set(key, e);
  }
  return ctx.fills ? [...strokes.values()] : out;
}

/** A chord acting as a dominant, and where it resolves. */
interface Resolution {
  /** The beat the resolution lands on; the end of the form when it lands on the top. */
  arrival: number;
  /** How many beats the dominant lasts before it. */
  room: number;
  /** A cadence the form turns on: into a section, the top, an eight-bar phrase, or the tonic of the key. */
  strong: boolean;
}

/**
 * Every place in the form where a chord works as a dominant: a dominant seventh (or
 * dominant sus) whose next chord lies a fifth below, the V going to its I, or a semitone
 * below, the tritone substitute. A dominant that goes anywhere else (the IV7 of a blues
 * falling back to I) is colour, not function, and is left alone.
 */
function resolutions(ctx: Ctx): Resolution[] {
  // The chords in order, each with the beats it covers.
  const spans: { start: number; end: number; chord: ParsedChord }[] = [];
  ctx.grid.forEach((beat, i) => {
    const last = spans[spans.length - 1];
    if (!beat.chord) return;
    if (last && last.end === i && last.chord.symbol === beat.chord.symbol) last.end = i + 1;
    else spans.push({ start: i, end: i + 1, chord: beat.chord });
  });
  const found: Resolution[] = [];
  spans.forEach((span, k) => {
    const next = spans[(k + 1) % spans.length]!;
    const wraps = k === spans.length - 1;
    // The chord that follows must follow directly (no bar of silence between), and be another chord.
    if (next === span || (wraps ? span.end !== ctx.grid.length || next.start !== 0 : next.start !== span.end)) return;
    const c = span.chord;
    const dominant = c.family === "dominant" || (c.family === "sus" && c.intervals.includes(10));
    const move = mod12(next.chord.root - c.root);
    if (!dominant || (move !== 5 && move !== 11)) return;
    const landing = ctx.grid[next.start]!;
    const home = ctx.key !== null && mod12(next.chord.root) === mod12(ctx.key.tonic) && mod12(c.root - ctx.key.tonic) === 7;
    const strong = landing.beatInBar === 0 && (next.start === 0 || ctx.sectionStarts.has(next.start) || landing.bar % 8 === 0 || home);
    found.push({ arrival: wraps ? ctx.grid.length : next.start, room: span.end - span.start, strong });
  });
  return found;
}

/**
 * What a drummer does about a dominant: lean into the end of it and land with the
 * resolution. The cadences the form turns on get a short fill on the snare, landing on
 * the bass drum and the ride, nearly always; the passing ones a stroke or two, most of the time and
 * never two bars running. Time goes on underneath either way: these are added to the
 * pattern, not played instead of it. They are played out, not ghosted: a set-up that
 * can't be heard through the band is no set-up.
 */
function setUps(ctx: Ctx, pattern: DrumPattern, hit: (time: number, voice: DrumVoice, velocity: number) => void): void {
  const idiom =
    pattern === "elvin" ? "triplet" : pattern === "brushes" ? "brush" : pattern === "bossa" || pattern === "backbeat" ? "straight" : pattern === "hihat" || pattern === "click" || pattern === "off" ? null : "swing";
  if (!idiom) return; // a click stays a click
  const total = ctx.grid.length;
  let lastAt = -Infinity;
  for (const r of resolutions(ctx)) {
    const R = r.arrival;
    const chance = ctx.rng();
    const shape = ctx.rng();
    if (r.strong ? chance >= 0.9 : chance >= 0.65 || R - lastAt < 2 * ctx.beatsPerBar) continue;
    lastAt = R;
    const land = (voice: DrumVoice, velocity: number) => hit(R % total, voice, velocity);
    const two = r.room >= 2;

    if (idiom === "swing") {
      if (r.strong) {
        // The ride fills in its off-beats through the last bar of the dominant: the time tightens.
        for (let b = Math.max(R - r.room, R - ctx.beatsPerBar); b < R; b++) hit(b + 0.5, "ride", 0.3);
        if (two && shape < 0.35) {
          // Two beats on the snare: two strokes, then a triplet growing into the bar line.
          hit(R - 2, "snare", 0.7);
          hit(R - 1.5, "snare", 0.65);
          hit(R - 1, "snare", 0.75);
          hit(R - 2 / 3, "snare", 0.82);
          hit(R - 1 / 3, "snare", 0.95);
        } else if (shape < 0.7) {
          hit(R - 1, "snare", 0.75);
          hit(R - 2 / 3, "snare", 0.82);
          hit(R - 1 / 3, "snare", 0.95);
        } else {
          if (two) hit(R - 1.5, "snare", 0.7);
          hit(R - 1, "snare", 0.8);
          hit(R - 0.5, "snare", 0.95);
        }
        land("kick", 0.95);
        land("ride", 0.85);
      } else if (shape < 0.3) {
        hit(R - 0.5, "snare", 0.75);
        land("kick", 0.8);
      } else if (shape < 0.55) {
        hit(R - 1, "snare", 0.65);
        hit(R - 0.5, "kick", 0.8);
        land("ride", 0.85);
      } else if (shape < 0.8) {
        hit(R - 1, "snare", 0.65);
        hit(R - 0.5, "snare", 0.8);
        land("kick", 0.8);
      } else {
        hit(R - 1, "kick", 0.7);
        hit(R - 0.5, "snare", 0.82);
        land("kick", 0.8);
      }
    } else if (idiom === "triplet") {
      if (r.strong) {
        // A snare roll in triplets, growing, over the last beat or two.
        const strokes = two && shape < 0.5 ? 6 : 3;
        for (let k = 0; k < strokes; k++) hit(R - (strokes - k) / 3, "snare", 0.95 - (strokes - 1 - k) * (strokes === 6 ? 0.06 : 0.1));
        if (strokes === 6) hit(R - 1, "kick", 0.7);
        land("kick", 0.95);
        land("ride", 0.85);
      } else {
        hit(R - 2 / 3, "snare", 0.7);
        hit(R - 1 / 3, "snare", 0.82);
        land("kick", 0.8);
      }
    } else if (idiom === "brush") {
      // A ballad: a sweep or two, no more.
      if (r.strong) hit(R - 2 / 3, "brush", 0.5);
      hit(R - 1 / 3, "brush", r.strong ? 0.62 : 0.5);
      land("brush", r.strong ? 0.7 : 0.6);
      if (r.strong) land("kick", 0.45);
    } else {
      // Straight feels: sixteenths into the bar line.
      if (r.strong) {
        hit(R - 1, "snare", 0.75);
        hit(R - 0.75, "snare", 0.65);
        hit(R - 0.5, "snare", 0.85);
        hit(R - 0.25, "snare", 0.95);
        land("kick", 0.95);
      } else {
        hit(R - 0.5, "snare", 0.7);
        hit(R - 0.25, "snare", 0.8);
        land("kick", 0.8);
      }
    }
  }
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
