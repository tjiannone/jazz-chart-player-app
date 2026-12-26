import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CanvasContext, Glyph } from "vexflow";
import {
  barTimeline,
  chordLanes,
  chordSlots,
  gameNotes,
  GameRun,
  GUIDE_LEVELS,
  ImprovRun,
  keyLanes,
  keySignatureSteps,
  laneRange,
  midiToName,
  noteGuide,
  parseChord,
  parseKey,
  pentatonicLanes,
  slotAtBeat,
  thenAgain,
  writtenLine,
  type Arrangement,
  type Chart,
  type GameEvent,
  type GameNote,
  type GameResult,
  type GuideLevel,
  type ImprovResult,
  type Judgement,
  type LaneTone,
  type NoteRole,
  type ParsedKey,
  type ScaleChoice,
  type WrittenLine,
} from "@jcp/core";
import { engine } from "../audio/engine";
import { usePersistentState } from "../lib/usePersistentState";
import { prettySymbol } from "./ChartView";
import { ROLE_WORDS } from "./ImprovPanel";
import type { NoteContext } from "./Sheet";

/**
 * Game: the tune's melody as a game, played by touch on the staff itself. The field is the
 * page of music given a quarter turn and laid down as a road running away from the player:
 * the staff's five lines run up the screen toward a point beyond its top, the top line of the
 * staff on the left, and the music reads from the near end to the far, so that it comes toward
 * a line near the bottom, small in the distance and full size as it arrives. Every line and
 * space of the staff is a lane. The melody is drawn as it is written (note values with their
 * stems, flags and beams, dots, ties, rests, signs, bar lines), lying on the road. Touch a
 * note's lane as its head reaches the line and it sounds over the band; keep a finger on a
 * long note until its band has gone by. The rules, and the melody as written, are in
 * packages/core/src/game.ts; this draws them and feeds them touches.
 *
 * Beside the road, where the screen is empty, the harmony is spelled out as it goes by. On the
 * left, a small card for each part of the band that is playing: the chord the piano strikes and
 * the note the bass plays, lit on a little keyboard and named by what each note is against the
 * chord (3, b7, 9...). On the right, each note the player plays is called out as it sounds: its
 * name, and what it is against the chord of that moment.
 *
 * When the tune has been played, the band goes round once more with no melody on the staff, to
 * be improvised over. For as long as each chord lasts, the lines and spaces that are its notes
 * are lit along the road, in the colours of what they are (at the level chosen: the chord tones,
 * the extensions with them, the whole scale, or the five notes of the key's pentatonic), and a
 * touch in a lit lane plays that lane's note for as long as the finger stays. The other lanes are
 * closed: nothing sounds there. It is graded by how many of the touches are in the lit lanes.
 * (packages/core/src/improvGame.ts says what each lane plays, and keeps the count.)
 */

interface Props {
  chart: Chart;
  title: string;
  /** The tune as it will be played: with a count-in, once through. */
  arrangement: Arrangement;
  tempo: number;
  setTempo: (bpm: number) => void;
  musicKey: ParsedKey | null;
  /**
   * What a pitch is against the chord sounding at a beat of a bar: its degree, and the kind of note
   * it is there. For a note of the bass (`bass`), over a bar with no chord, against the chord the
   * bass line itself spells out.
   */
  contextFor: (barIndex: number, beatInBar: number, midi: number, bass?: boolean) => NoteContext | null;
  /** The tune arranged once more, for the chorus that is improvised over: the band's second time through (no count-in). */
  encore: Arrangement;
  /** The scale chosen for a chord, where the player has chosen one (as on the keyboard). */
  choiceFor: (bar: number, slot: number, symbol: string) => ScaleChoice | undefined;
  onExit: () => void;
}

/** A stretch of the improvised chorus over one chord: when (in seconds of what is played), the chord, and what each lane plays (null where there is no chord). */
interface Region {
  from: number;
  to: number;
  symbol: string;
  lanes: LaneTone[] | null;
}

/** A note as a pop-up names it: what it is called, and what it is against the chord. */
interface Named {
  midi: number;
  name: string;
  degree: string;
  role: NoteRole;
}
/** A chord struck by the piano, or a note of the bass: when it sounds (in seconds of the chart), over which chord, and its notes, lowest first. */
interface PartHit {
  time: number;
  end: number;
  chord: string;
  notes: Named[];
}
/** A part of the band as its card shows it: everything it plays, and the little keyboard that holds it all (from a white key, so many octaves). */
interface PartLine {
  hits: PartHit[];
  low: number;
  octaves: number;
}

/** The colours of the kinds of note, as written on the dark and as lit on a little keyboard. */
const ROLE_INK: Record<NoteRole, string> = { root: "#f2c14e", chord: "#6fd3c7", tension: "#b48cff", scale: "#a9bbd6", avoid: "#ec9090", outside: "#b3b8c4" };
const ROLE_KEY: Record<NoteRole, string> = { root: "#e9ae1f", chord: "#1fb5a3", tension: "#9a6cf0", scale: "#5f86c9", avoid: "#dc6a6a", outside: "#8a90a0" };
const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);
const flatSharp = (name: string) => name.replace(/b(?=\d|$)/, "♭").replace(/#/, "♯");
/** How long the colour of a key takes to go once its note has ended, falling by e each time (in seconds): as on the big keyboards. */
const KEY_FADE = 0.42;

/** How strongly a lit lane is coloured along the road, by the kind of note it is. */
const LANE_ALPHA: Record<NoteRole, number> = { root: 0.5, chord: 0.4, tension: 0.36, scale: 0.28, avoid: 0.24, outside: 0.24 };

/** What is lit to improvise in: the notes of each chord at one of the keyboard's levels, or the five notes of the key's pentatonic scale through every chord. */
type ImprovLevel = GuideLevel | "pentatonic";
const IMPROV_LEVELS: { id: ImprovLevel; label: string; description: string }[] = [
  ...GUIDE_LEVELS.filter((l) => l.id !== "chromatic"),
  { id: "pentatonic", label: "Pentatonic", description: "The five notes of the key's pentatonic scale, the same through every chord" },
  ...GUIDE_LEVELS.filter((l) => l.id === "chromatic"),
];

interface GameSettings {
  /** The chorus after the tune, to improvise over: which notes are lit (and can be played), or "off" for the tune alone. */
  improv?: ImprovLevel | "off";
  level: "easy" | "normal";
  /** Note speed, 1 (the notes close together, coming slowly) to 9 (far apart, coming fast). */
  spacing?: number;
  /** How late a touch is taken to be, in milliseconds: set by the tap test. */
  offset: number;
}

/**
 * For each note speed: the beats of music on the road between the line and the place where the
 * staff looks a third of its size. The notes are spaced by the beat, as on a page: so they are as
 * far apart in a fast tune as in a slow one, and a faster tempo brings them on faster.
 */
const BEATS = [9, 7.5, 6.25, 5.25, 4.5, 3.75, 3.1, 2.6, 2.1];
const DEFAULT_SPEED = 5;
const speedOf = (settings: GameSettings) => Math.max(1, Math.min(BEATS.length, Math.round(settings.spacing ?? DEFAULT_SPEED)));

const COLOURS: Record<Judgement, string> = { perfect: "#f2c14e", great: "#6fd3c7", good: "#9fb2cc", miss: "#e07a7a" };
const WORDS: Record<Judgement, string> = { perfect: "Perfect", great: "Great", good: "Good", miss: "Miss" };

interface Effect {
  step: number;
  judgement: Judgement;
  /** What to write: the judgement, or "Let go" for a long note dropped; for a note improvised, what it is against the chord. */
  word: string;
  /** The colour, where it is not the judgement's own. */
  colour?: string;
  at: number;
  /** Which of three rows the word is written in, so that words close together don't cover each other. */
  row: number;
}

interface Geometry {
  w: number;
  h: number;
  /** The width of a lane (one line or space of the staff) where the notes are played: on the line. */
  lane: number;
  /** On the line: the left edge of the lanes (the highest lane: the top of the staff is on the left). */
  x0: number;
  /** The row the notes are played at. Below it is the pad the fingers rest on. */
  lineY: number;
  /** The staff is seen as a road running away from the line: the point it runs to, and how far off the eye is taken to be. */
  vx: number;
  vy: number;
  eye: number;
  /**
   * How much of the road is in sight: to the top of the screen, as far as the music is drawn on it
   * (beyond that it is too small to tell), and this side of the line (all in pixels as they are on the line).
   */
  end: number;
  far: number;
  near: number;
  /** Pixels of road a second, and a beat. */
  speed: number;
  beat: number;
  low: number;
  high: number;
}

/** How small the staff is at the top of the screen, against its size on the line: the road runs nearly to a point there. */
const TOP_SIZE = 0.06;
/** The music is drawn from where it is this much of its size. */
const SEEN_SIZE = 0.09;
/** The note speed is told in beats: how many lie between the line and the place where the staff is this much of its size. */
const SPEED_SIZE = 0.3;

/** `beats`: how many beats of music lie between the line and the place where the staff is SPEED_SIZE of its size; `spb`: seconds a beat. */
function geometry(w: number, h: number, low: number, high: number, beats: number, spb: number): Geometry {
  const lanes = high - low + 1;
  const pad = Math.round(Math.max(90, Math.min(h * 0.24, 190)));
  const lineY = h - pad;
  // The road runs to a point just above the top of the screen, placed so that at the top the staff
  // is TOP_SIZE of its size on the line. The eye is as far from the line as that point is above it:
  // so on the line a sign has its true shape, and beyond it grows flatter as well as smaller.
  const vy = (-TOP_SIZE * lineY) / (1 - TOP_SIZE);
  const eye = lineY - vy;
  // Lanes as wide as the screen allows, up to a width a finger sits in comfortably: the road fills
  // the screen's width half way down the pad (it goes on widening toward the player, and its outer
  // corners run off the screen's). The notation is as large as the lanes are wide (a notehead fills
  // the space between two lines), so on a short screen (a phone on its side) they are kept narrower.
  const widest = (lineY + pad / 2 - vy) / eye;
  const lane = Math.max(8, Math.min(64, (w - 8) / (lanes * widest), Math.max(18, lineY * 0.11)));
  const beat = (eye * (1 / SPEED_SIZE - 1)) / beats;
  return {
    w,
    h,
    lane,
    x0: (w - lanes * lane) / 2,
    lineY,
    vx: w / 2,
    vy,
    eye,
    end: eye * (1 / TOP_SIZE - 1),
    far: eye * (1 / SEEN_SIZE - 1),
    near: eye * (1 - eye / (h - vy)),
    speed: beat / spb,
    beat,
    low,
    high,
  };
}

/** The middle of a lane, on the line: across the screen, the higher the note the further left. */
const xOf = (g: Geometry, step: number) => g.x0 + (g.high - step + 0.5) * g.lane;

/**
 * Where a place on the road is on the screen, and how large things are there against their size
 * on the line. `away`: how far beyond the line it is (in pixels as they are on the line; less
 * than nothing on the near side); `across`: where it would be on the line.
 */
function project(g: Geometry, away: number, across: number): { x: number; y: number; s: number } {
  const s = g.eye / (g.eye + away);
  return { x: g.vx + (across - g.vx) * s, y: g.vy + g.eye * s, s };
}

/** The lane under a point of the screen. */
function laneUnder(g: Geometry, x: number, y: number): number {
  const s = Math.max(0.05, (y - g.vy) / g.eye);
  const across = g.vx + (x - g.vx) / s;
  return Math.max(g.low, Math.min(g.high, g.high - Math.floor((across - g.x0) / g.lane)));
}

// The widths of the signs of the notation font, in staff spaces.
const HEAD = 1.18;
const WHOLE = 1.69;
const REST_WIDTH: Record<string, number> = { w: 1.13, h: 1.13, q: 1.08, "8": 0.99, "16": 1.28 };
const REST_SIGN: Record<string, string> = { w: "restWhole", h: "restHalf", q: "restQuarter", "8": "rest8th", "16": "rest16th" };
const SIGN_WIDTH = { sharp: 1, flat: 0.9, natural: 0.67 };
const SIGN_CODE = { sharp: "accidentalSharp", flat: "accidentalFlat", natural: "accidentalNatural" };

/** Where each beam runs: for each of its signs, the staff position (in steps, fractions allowed) of the stem's tip. */
function beamTips(line: WrittenLine): number[][] {
  return line.beams.map((beam) => {
    const first = line.signs[beam[0]!]!;
    const last = line.signs[beam[beam.length - 1]!]!;
    const dir = first.stem || 1;
    // It leans the way the notes go, by a space at most.
    const rise = Math.max(-2, Math.min(2, last.step - first.step));
    const span = Math.max(1e-6, last.time - first.time);
    const lean = beam.map((k) => (rise * (line.signs[k]!.time - first.time)) / span);
    // And stands clear of the heads: the shortest stem under it is two and three-quarter spaces.
    const base = Math.max(...beam.map((k, i) => dir * line.signs[k]!.step + 5.5 - dir * lean[i]!));
    return lean.map((l) => dir * base + l);
  });
}

const pens = new WeakMap<CanvasRenderingContext2D, CanvasContext>();

/** A music sign from the notation font, its origin on a staff position. */
function glyph(ctx: CanvasRenderingContext2D, code: string, x: number, y: number, spacing: number, fill: string): void {
  try {
    ctx.fillStyle = fill;
    let pen = pens.get(ctx);
    if (!pen) pens.set(ctx, (pen = new CanvasContext(ctx)));
    Glyph.renderGlyph(pen, x, y, 3.9 * spacing, code);
  } catch {
    /* (the font isn't there: go without the sign) */
  }
}

export function GameStage({ chart, title, arrangement, tempo, setTempo, musicKey, contextFor, encore, choiceFor, onExit }: Props) {
  const [settings, setSettings] = usePersistentState<GameSettings>("game", { level: "easy", spacing: DEFAULT_SPEED, offset: 0 });
  const speed = speedOf(settings);
  const [best, setBest] = usePersistentState<Record<string, { score: number; accuracy: number; rank: string }>>("gameBest", {});
  const [phase, setPhase] = useState<"ready" | "playing" | "results" | "taptest">("ready");
  const [result, setResult] = useState<GameResult | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [tapNote, setTapNote] = useState<string | null>(null);
  const [improvResult, setImprovResult] = useState<ImprovResult | null>(null);

  const spb = 60 / tempo;
  const notes = useMemo(() => gameNotes(chart, arrangement, tempo, musicKey), [chart, arrangement, tempo, musicKey]);
  // The improvising: which notes are lit (or none of it), and where it comes. After the tune it is the
  // band's second chorus; a tune with no melody written is improvised over from the top.
  const improvLevel: ImprovLevel | "off" = settings.improv === "off" || IMPROV_LEVELS.some((l) => l.id === settings.improv) ? settings.improv! : "chord-tones";
  /** The key the pentatonic is of: the tune's; or, where none is written, the key of its last chord, which is where a tune comes home. */
  const homeKey = useMemo(() => {
    if (musicKey) return musicKey;
    const last = [...chordSlots(chart)].reverse().map((slot) => parseChord(slot.symbol)).find((chord) => chord);
    return (last && parseKey(last.rootName + (last.intervals.includes(3) && !last.intervals.includes(4) ? "m" : ""))) ?? parseKey("C")!;
  }, [musicKey, chart]);
  const improvising = improvLevel !== "off";
  const tuneFirst = notes.length > 0;
  /** What the band plays: the tune, and then (where it is improvised over) the tune once more. */
  const played = useMemo(() => (improvising && tuneFirst ? thenAgain(arrangement, encore) : arrangement), [improvising, tuneFirst, arrangement, encore]);
  /** How far on the second chorus is from the first, in beats; and the beat the improvising begins on. */
  const second = improvising && tuneFirst ? arrangement.totalBeats - arrangement.pickupBeats : 0;
  const improvFrom = !improvising ? Infinity : (tuneFirst ? arrangement.totalBeats : arrangement.pickupBeats) * spb;
  const range = useMemo(() => laneRange(notes), [notes]);
  /** The melody as it is written, where each beam runs, and the shortest note value in it (in beats). */
  const written = useMemo(() => {
    const line = writtenLine(chart, arrangement, notes, tempo);
    // The closest two signs come to each other, in beats (swung eighths are closer than straight ones): what the signs are narrowed by.
    let finest = 0.5;
    line.signs.forEach((sign, k) => {
      const next = line.signs[k + 1];
      if (next && !sign.bar && !next.bar && next.time > sign.time) finest = Math.min(finest, (next.time - sign.time) / (60 / tempo));
    });
    // Either side of each bar line: when the last sign before it stands, and whether the note on the beat has a sign in front of it.
    const atBars = arrangement.timing.map((bar) => {
      const at = (bar.startBeat * 60) / tempo;
      let before: number | null = null;
      let signed = false;
      for (const sign of line.signs) {
        if (sign.bar) continue;
        if (sign.time < at - 1e-6) before = sign.time;
        else {
          signed = Math.abs(sign.time - at) < 1e-6 && sign.first && !!notes[sign.note]?.sign;
          break;
        }
      }
      return { before, signed };
    });
    return { line, tips: beamTips(line), finest: Math.max(0.15, finest), atBars };
  }, [chart, arrangement, notes, tempo]);
  const chords = useMemo(() => {
    const slots = chordSlots(chart);
    const once = slots.map((s) => ({ time: s.startBeat * spb, symbol: prettySymbol(s.symbol) }));
    // (Round again, from the top of the form: the pickup's chord is not played a second time.)
    const again = second ? slots.filter((s) => s.startBeat >= arrangement.pickupBeats - 1e-6).map((s) => ({ time: (s.startBeat + second) * spb, symbol: prettySymbol(s.symbol) })) : [];
    return [...once, ...again];
  }, [chart, spb, second, arrangement.pickupBeats]);
  const bars = useMemo(() => played.timing.map((b) => ({ time: b.startBeat * spb, number: b.number })), [played, spb]);
  /** The chorus that is improvised over, chord by chord: what each lane of the staff plays over each, and which lanes are lit. */
  const regions = useMemo((): Region[] => {
    if (improvLevel === "off") return [];
    return chordSlots(chart)
      .filter((slot) => slot.startBeat >= arrangement.pickupBeats - 1e-6)
      .map((slot) => {
        const chord = parseChord(slot.symbol);
        const choice = choiceFor(slot.barIndex, slot.slotIndex, slot.symbol);
        const lanes =
          improvLevel === "pentatonic"
            ? // (The same five notes through every chord, each said as what it is against the chord of the moment.)
              pentatonicLanes(homeKey, chord ? noteGuide(chord, "chromatic", choice, musicKey) : null, range.low, range.high, musicKey)
            : chord
              ? chordLanes(chord, noteGuide(chord, improvLevel, choice, musicKey), musicKey, range.low, range.high)
              : null;
        return { from: (slot.startBeat + second) * spb, to: (slot.startBeat + slot.beats + second) * spb, symbol: chord ? prettySymbol(slot.symbol) : "", lanes };
      });
  }, [improvLevel, chart, arrangement.pickupBeats, second, spb, choiceFor, musicKey, homeKey, range]);
  const plainLanes = useMemo(() => keyLanes(musicKey, range.low, range.high), [musicKey, range]);
  const keySigns = useMemo(() => keySignatureSteps(musicKey), [musicKey]);
  /** Each note of the melody as it is called out when played: its name as written, what it is against its chord, and that chord. */
  const calls = useMemo(() => {
    const { bars, timing } = barTimeline(chart);
    const slots = chordSlots(chart);
    return notes.map((n) => {
      const [b, i] = n.ids[0]!.split("-").map(Number) as [number, number];
      const melody = bars[b]?.melody ?? [];
      const at = melody.slice(0, i).reduce((sum, m) => sum + m.beats, 0);
      const context = contextFor(b, at, n.midi);
      const slot = slotAtBeat(slots, (timing[b]?.startBeat ?? 0) + at);
      return {
        name: flatSharp(melody[i]?.pitch ?? midiToName(n.midi)),
        degree: context?.degree ?? "",
        role: context?.role ?? ("outside" as NoteRole),
        chord: slot && parseChord(slot.symbol) ? prettySymbol(slot.symbol) : "",
      };
    });
  }, [chart, notes, contextFor]);
  /** What the piano and the bass play, for their cards: every chord and note, with what each note is against the chord. */
  const parts = useMemo(() => {
    const timing = arrangement.timing;
    const slots = chordSlots(chart);
    const guides = new Map<string, ReturnType<typeof noteGuide> | null>();
    const guideOf = (symbol: string) => {
      if (!guides.has(symbol)) {
        const chord = parseChord(symbol);
        guides.set(symbol, chord ? noteGuide(chord, "scale", undefined, musicKey) : null);
      }
      return guides.get(symbol)!;
    };
    const barAt = (beat: number) => {
      let found = 0;
      timing.forEach((bar, i) => {
        if (bar.startBeat <= beat + 1e-6) found = i;
      });
      return found;
    };
    const line = (track: "piano" | "bass"): PartLine => {
      const hits: PartHit[] = [];
      let lowest = Infinity;
      let highest = -Infinity;
      for (const e of played.events) {
        if (e.track !== track) continue;
        // (A beat of the second chorus is the same beat of the form.)
        const beat = second && e.time >= arrangement.totalBeats - 1e-6 ? e.time - second : e.time;
        const bar = barAt(beat);
        const beatInBar = Math.max(0, beat - timing[bar]!.startBeat);
        // The piano says which chord it is playing (a push plays the one to come); the bass is heard against the chord of its moment.
        const guide = track === "piano" && e.chord ? guideOf(e.chord) : null;
        const slot = slotAtBeat(slots, beat + 1e-6);
        const chord = track === "piano" && e.chord ? e.chord : slot && parseChord(slot.symbol) ? slot.symbol : "";
        const named = [...e.midi]
          .sort((a, b) => a - b)
          .map((midi): Named => {
            const context = guide ? guide.notes[midi % 12]! : contextFor(bar, beatInBar, midi, track === "bass");
            return { midi, name: flatSharp(midiToName(midi)), degree: context?.degree ?? "", role: context?.role ?? "outside" };
          });
        for (const n of named) {
          lowest = Math.min(lowest, n.midi);
          highest = Math.max(highest, n.midi);
        }
        hits.push({ time: e.time * spb, end: (e.time + e.duration) * spb, chord: chord ? prettySymbol(chord) : "", notes: named });
      }
      hits.sort((a, b) => a.time - b.time);
      // What is struck at the same moment is one chord (the two hands of a quartal voicing).
      for (let i = hits.length - 1; i > 0; i--) {
        const [a, b] = [hits[i - 1]!, hits[i]!];
        if (b.time - a.time > 1e-4) continue;
        a.notes = [...a.notes, ...b.notes.filter((n) => !a.notes.some((m) => m.midi === n.midi))].sort((x, y) => x.midi - y.midi);
        a.end = Math.max(a.end, b.end);
        hits.splice(i, 1);
      }
      // Two octaves from the white key at or under its lowest note, where that holds all of it (the keys are small enough as it is); else from a C, as many as it takes.
      if (lowest === Infinity) return { hits, low: 48, octaves: 2 };
      const white = BLACK_KEYS.has(lowest % 12) ? lowest - 1 : lowest;
      if (highest - white <= 24) return { hits, low: white, octaves: 2 };
      const low = Math.floor(lowest / 12) * 12;
      return { hits, low, octaves: Math.ceil((highest - low) / 12) };
    };
    return { keys: line("piano"), bass: line("bass") };
  }, [chart, arrangement, played, second, spb, contextFor, musicKey]);
  const endTime = played.totalBeats * spb;
  /** Where the count-in begins and ends, in seconds of the chart (it ends where the first full bar starts). */
  const countFrom = (arrangement.pickupBeats - arrangement.countInBeats) * spb;
  const countTo = arrangement.pickupBeats * spb;
  const bestKey = `${chart.title ?? "untitled"}|${settings.level}`;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const run = useRef<GameRun | null>(null);
  const effects = useRef<Effect[]>([]);
  /** The note last played, to be called out, and when (by the page's clock, in milliseconds). */
  const called = useRef<{ note?: number; said?: { name: string; degree: string; role: NoteRole; chord: string }; finger?: number; at: number } | null>(null);
  /** The improvised chorus as it is being played, and the note sounding under each finger there. */
  const improv = useRef<ImprovRun | null>(null);
  const improvFingers = useRef(new Map<number, { midi: number; since: number }>());
  /** The lane under each finger that is down. */
  const fingers = useRef(new Map<number, number>());
  /** Long notes sounding under a finger, by note. */
  const sounding = useRef(new Map<number, number>());
  /** Tapped notes still ringing, each with the moment of the audio clock it ends. */
  const ringing = useRef<{ midi: number; until: number }[]>([]);
  const size = useRef({ w: 0, h: 0 });
  /** Where the tune stands while it is not being played: its first note a little above the line. */
  const preview = (notes[0]?.time ?? 0) - 0.2 * BEATS[speed - 1]! * spb;
  const live = useRef({ settings, notes, range, written, chords, bars, keySigns, calls, parts, regions, plainLanes, improvFrom, improvLevel, spb, endTime, countFrom, countTo, phase, preview });
  live.current = { settings, notes, range, written, chords, bars, keySigns, calls, parts, regions, plainLanes, improvFrom, improvLevel, spb, endTime, countFrom, countTo, phase, preview };

  // --- drawing -------------------------------------------------------------

  /** `pops`: whether the pop-ups beside the road are drawn (they are while the game is being played). */
  const draw = useCallback((t: number, pops?: boolean) => {
    const canvas = canvasRef.current;
    const { w, h } = size.current;
    if (!canvas || w === 0) return;
    const ctx = canvas.getContext("2d")!;
    const L = live.current;
    const g = geometry(w, h, L.range.low, L.range.high, BEATS[speedOf(L.settings) - 1]!, L.spb);
    const dpr = canvas.width / w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const game = run.current;
    const playing = L.phase === "playing";
    const pad = h - g.lineY;
    const right = g.x0 + (g.high - g.low + 1) * g.lane;
    /** The distance between two lines of the staff, on the line: what every sign of the notation is sized by. */
    const S = g.lane * 2;
    const INK = "#f4efe2";
    const HELD = "#6fd3c7";
    const LOST = "#e07a7a";
    const box = (x: number, y: number, wide: number, tall: number, r: number) => {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, wide, tall, r);
      else ctx.rect(x, y, wide, tall);
    };
    /** Set the type for a piece of writing, smaller if it would not fit its room. */
    const type = (text: string, px: number, weight: number, room: number) => {
      ctx.font = `${weight} ${px}px system-ui, sans-serif`;
      const wide = ctx.measureText(text).width;
      if (wide > room) ctx.font = `${weight} ${Math.max(8, Math.floor((px * room) / wide))}px system-ui, sans-serif`;
    };

    // The notation lies on the road. A place on it is given as on a page of music turned a quarter
    // turn: how far `away` beyond the line (the page's left-to-right, the way the music reads), and
    // where `across` it (the page's top to bottom, the top of the staff on the left).
    const along = (time: number) => (time - t) * g.speed;
    const across = (step: number) => xOf(g, step);
    const spot = (away: number, where: number) => project(g, away, where);
    /** How far away the road is at a row of the screen. */
    const awayAt = (y: number) => g.eye / ((y - g.vy) / g.eye) - g.eye;
    /**
     * Paint in the frame of a place on the road, as on the turned page: x away along the road, y
     * across it to the right; sized as the road is there, and flattened as it is by the distance.
     */
    const onRoad = (away: number, where: number, paint: (s: number) => void) => {
      const at = spot(away, where);
      ctx.save();
      ctx.transform((-at.s * at.s * (where - g.vx)) / g.eye, -at.s * at.s, at.s, 0, at.x, at.y);
      paint(at.s);
      ctx.restore();
    };
    /** A four-sided piece of the road: between two distances away and two places across. */
    const piece = (from: number, to: number, a: number, b: number) => {
      const corners = [spot(from, a), spot(from, b), spot(to, b), spot(to, a)];
      ctx.beginPath();
      corners.forEach((c, k) => (k ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
      ctx.closePath();
    };
    // Where the notes are close together along the road, the signs are drawn narrower, so that they never run into each other.
    const narrow = Math.max(0.45, Math.min(1, (L.written.finest * g.beat) / (HEAD * S * 1.22)));
    /** A sign of the notation font, its left edge `left` staff spaces from a place on the road (narrowed as the rest is). */
    const sign = (code: string, away: number, where: number, left: number, fill: string, size = S) =>
      onRoad(away, where, () => {
        ctx.scale(narrow, 1);
        glyph(ctx, code, left * size, 0, size, fill);
      });
    const staff = (from: number, to: number) => {
      for (let step = L.range.low; step <= L.range.high; step++) {
        if (step % 2 !== 0) continue;
        const on = step >= 0 && step <= 8;
        const a = spot(from, across(step));
        const b = spot(to, across(step));
        ctx.strokeStyle = on ? "rgba(233,236,242,0.62)" : "rgba(233,236,242,0.13)";
        ctx.lineWidth = on ? 1.6 : 1.2;
        ctx.setLineDash(on ? [] : [4, 7]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    };

    const { signs, beams } = L.written.line;
    const tips = L.written.tips;
    /** How each sign stands this frame: how far away its head is and where across, whether it is still to be seen, and in what ink. */
    const shown = signs.map((sg) => {
      const state = sg.note >= 0 ? (game?.state[sg.note] ?? "waiting") : "waiting";
      const holding = state === "holding";
      let x = sg.bar ? along((sg.bar[0] + sg.bar[1]) / 2) : along(sg.time);
      // Held under the finger: its head stays on the line, and the signs tied to it are taken up as they arrive.
      if (holding && sg.first) x = 0;
      let seen = x > -g.near - S * 2 && x < g.far + S;
      // Played: gone.
      if (state === "hit" || state === "held" || (holding && !sg.first && x <= 0)) seen = false;
      const lost = state === "missed" || state === "dropped";
      const ink = sg.rest ? "rgba(233,236,242,0.62)" : lost ? LOST : sg.note >= 0 && L.notes[sg.note]!.hold ? HELD : INK;
      return { x, y: across(sg.step), seen, ink, faint: lost ? 0.4 : sg.note >= 0 && !sg.first ? 0.62 : 1 };
    });
    const headWidth = (k: number) => (signs[k]!.value === "w" ? WHOLE : HEAD) * S * narrow;
    /**
     * How far away a bar line stands: a little before the note on the beat (and the sign in front
     * of it), as on the page, so that the note does not stand on it; and where the note before is
     * close, between the two.
     */
    const barAt = (index: number, time: number) => {
      const about = L.written.atBars[index];
      const half = (HEAD * S * narrow) / 2;
      const next = along(time) - half - (about?.signed ? 1.22 * S * narrow : 0);
      const usual = next - S * 0.45 * narrow;
      if (about?.before == null) return usual;
      const last = along(about.before) + half;
      return usual >= last + S * 0.1 ? usual : Math.min(next - 1, (last + next) / 2);
    };
    const stemWide = Math.max(2, S * 0.065);
    /** How far away a sign's stem stands, and where across it starts at the head. */
    const stemX = (k: number) => shown[k]!.x + signs[k]!.stem * (headWidth(k) / 2 - stemWide / 2);
    const stemFrom = (k: number) => shown[k]!.y - signs[k]!.stem * S * 0.17;
    /** The tip of a stem, across: on its beam, or three and a half spaces from the head (kept on the road). */
    const tipOf = (k: number) => {
      const sg = signs[k]!;
      const tip = sg.beam >= 0 ? across(tips[sg.beam]![beams[sg.beam]!.indexOf(k)]!) : shown[k]!.y - sg.stem * S * 3.5;
      return Math.max(g.x0 - 4, Math.min(right + 4, tip));
    };

    // The road itself: the lanes' ground, a shade lighter than what is beside it, and the staff's lines on it.
    piece(0, g.end, g.x0, right);
    ctx.fillStyle = "rgba(233,236,242,0.035)";
    ctx.fill();
    // The chorus that is improvised over: for as long as each chord lasts, the lanes that are its
    // notes are lit along the road, in the colour of what each is against the chord.
    /** The chord the improvising is over at this moment (the first, just before it begins). */
    let regionNow: Region | null = null;
    for (const region of L.regions) {
      if (t >= region.from - 1e-3 && t < region.to) regionNow = region;
      const from = Math.max(0, along(region.from));
      const to = Math.min(g.end, along(region.to));
      if (to <= from || !region.lanes) continue;
      for (const lane of region.lanes) {
        if (!lane.lit) continue;
        ctx.globalAlpha = LANE_ALPHA[lane.role];
        ctx.fillStyle = ROLE_KEY[lane.role];
        piece(from, to, across(lane.step) - g.lane * 0.46, across(lane.step) + g.lane * 0.46);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (!regionNow && L.regions.length && t < L.regions[0]!.from && t > L.regions[0]!.from - 2 * L.spb) regionNow = L.regions[0]!;
    staff(0, g.end);
    // Where the chord changes, a line across the road; and on a lane whose note is not the key signature's, its sign, as it would be written.
    for (const region of L.regions) {
      const x = along(region.from);
      if (x <= 0 || x > g.far) continue;
      const a = spot(x, g.x0);
      const b = spot(x, right);
      ctx.strokeStyle = "rgba(233,236,242,0.3)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      for (const lane of region.lanes ?? []) {
        if (lane.lit && lane.sign) sign(SIGN_CODE[lane.sign], x + S * 0.25 * narrow, across(lane.step), 0, ROLE_INK[lane.role], S * 0.82);
      }
    }

    // The measures: a bar line across the staff before the first note of each, and a thin and a thick one where the tune ends.
    ctx.strokeStyle = "rgba(233,236,242,0.9)";
    L.bars.forEach((bar, index) => {
      const x = barAt(index, bar.time);
      if (x < 0 || x > g.far || index === 0) return;
      const a = spot(x, across(8));
      const b = spot(x, across(0));
      ctx.lineWidth = Math.max(1.6, S * 0.05 * a.s);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    });
    const end = along(L.endTime) - S * 0.3;
    if (end < g.far && end > 0) {
      const a = spot(end - S * 0.3, across(8));
      const b = spot(end - S * 0.3, across(0));
      ctx.lineWidth = Math.max(1.6, S * 0.05 * a.s);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      piece(end - S * 0.14, end + S * 0.06, across(8), across(0));
      ctx.fillStyle = "rgba(233,236,242,0.9)";
      ctx.fill();
    }

    // Under the notation, how long each long note is to be held: a band along its lane.
    for (const n of L.notes) {
      if (!n.hold) continue;
      const state = game?.state[n.index] ?? "waiting";
      if (state === "held" || state === "missed") continue;
      const from = Math.max(-g.near, state === "holding" ? 0 : along(n.time));
      const to = Math.min(g.end, along(n.time + n.duration));
      if (to <= from) continue;
      ctx.fillStyle = state === "holding" ? "rgba(111,211,199,0.8)" : state === "dropped" ? "rgba(224,122,122,0.26)" : "rgba(111,211,199,0.3)";
      const half = g.lane * 0.34;
      piece(from, to, across(n.step) - half, across(n.step) + half);
      ctx.fill();
    }

    // Ties: from each sign to the one tied to it, on the side away from the stems.
    signs.forEach((sg, k) => {
      if (!sg.tied || k === 0 || !shown[k]!.seen) return;
      const a = shown[k - 1]!;
      const b = shown[k]!;
      const from = (a.seen || signs[k - 1]!.first ? Math.max(a.x, 0) : 0) + headWidth(k - 1) / 2 + S * 0.08;
      const to = Math.min(g.far, b.x - headWidth(k) / 2 - S * 0.08);
      if (to - from < S * 0.3) return;
      const side = (signs[k - 1]!.stem || 1) > 0 ? 1 : -1; // stems up: the tie hangs under the heads
      const y = b.y + side * S * 0.42;
      const bow = side * Math.min(S * 0.75, (to - from) * 0.22 + S * 0.2);
      ctx.globalAlpha = b.faint;
      ctx.fillStyle = b.ink;
      // (A bow along the road is not a simple curve on the screen: it is laid out point by point.)
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const u = i <= 16 ? i / 16 : (32 - i) / 16;
        const depth = i <= 16 ? bow : bow * 0.62;
        const at = spot(from + (to - from) * u, y + 2 * (1 - u) * u * depth * 2);
        if (i) ctx.lineTo(at.x, at.y);
        else ctx.moveTo(at.x, at.y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    });

    // Beams: a bar half a space thick along the stems' tips; a second one for sixteenths.
    beams.forEach((beam) => {
      const left = beam.filter((k) => shown[k]!.seen);
      if (left.length === 0) return;
      const dir = signs[beam[0]!]!.stem || 1;
      const lost = left.every((k) => shown[k]!.ink === LOST);
      ctx.fillStyle = lost ? LOST : left.every((k) => shown[k]!.ink === HELD) ? HELD : INK;
      ctx.globalAlpha = lost ? 0.4 : 1;
      const thick = S * 0.5;
      const bar = (a: number, ya: number, b: number, yb: number, level: number) => {
        // (Towards the heads from the tips: each beam under the one before.)
        const off = dir * level * S * 0.75;
        const corners = [spot(a, ya + off), spot(b, yb + off), spot(b, yb + off + dir * thick), spot(a, ya + off + dir * thick)];
        ctx.beginPath();
        corners.forEach((c, k) => (k ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
        ctx.closePath();
        ctx.fill();
      };
      const first = beam[0]!;
      const last = beam[beam.length - 1]!;
      const x0 = stemX(first) - stemWide / 2;
      const x1 = stemX(last) + stemWide / 2;
      const y0 = tipOf(first);
      const y1 = tipOf(last);
      const on = (x: number) => y0 + ((y1 - y0) * (x - x0)) / Math.max(1, x1 - x0);
      bar(x0, y0, x1, y1, 0);
      beam.forEach((k, i) => {
        if (signs[k]!.value !== "16") return;
        const next = beam[i + 1];
        const before = beam[i - 1];
        if (next !== undefined && signs[next]!.value === "16") bar(stemX(k), on(stemX(k)), stemX(next), on(stemX(next)), 1);
        else if (before === undefined || signs[before]!.value !== "16") {
          // A sixteenth alone among eighths: a stub of a second beam, towards the note it goes with.
          const reach = Math.min(S * 0.9 * narrow, Math.abs(stemX(next ?? before!) - stemX(k)) * 0.5);
          const to = stemX(k) + (before === undefined ? reach : -reach);
          bar(Math.min(stemX(k), to), on(Math.min(stemX(k), to)), Math.max(stemX(k), to), on(Math.max(stemX(k), to)), 1);
        }
      });
      ctx.globalAlpha = 1;
    });

    // The signs themselves.
    signs.forEach((sg, k) => {
      const at = shown[k]!;
      if (!at.seen) return;
      ctx.globalAlpha = at.faint;
      if (sg.rest) {
        // A rest: on the middle line (a whole rest hangs from the line above it).
        sign(REST_SIGN[sg.value]!, at.x, across(sg.value === "w" ? 6 : 4), -REST_WIDTH[sg.value]! / 2, at.ink);
        if (sg.dotted) {
          onRoad(at.x, across(5), () => {
            ctx.fillStyle = at.ink;
            ctx.beginPath();
            ctx.arc((REST_WIDTH[sg.value]! / 2 + 0.4) * S * narrow, 0, S * 0.19, 0, Math.PI * 2);
            ctx.fill();
          });
        }
        ctx.globalAlpha = 1;
        return;
      }
      // The stem (across the road, so level on the screen), and on an eighth or a sixteenth that is under no beam, its flag.
      if (sg.stem) {
        const x = stemX(k);
        const tip = tipOf(k);
        const a = spot(x, stemFrom(k));
        const b = spot(x, tip);
        const thick = Math.max(1.3, stemWide * a.s * a.s);
        ctx.fillStyle = at.ink;
        ctx.fillRect(Math.min(a.x, b.x), a.y - thick / 2, Math.abs(b.x - a.x), thick);
        if (sg.beam < 0 && (sg.value === "8" || sg.value === "16")) sign(`flag${sg.value}th${sg.stem > 0 ? "Up" : "Down"}`, x - stemWide / 2, tip, 0, at.ink);
      }
      onRoad(at.x, at.y, (s) => {
        // Ledger lines, for a note outside the staff.
        ctx.strokeStyle = "rgba(233,236,242,0.85)";
        ctx.lineWidth = Math.max(1.4 / s, S * 0.045);
        const reach = headWidth(k) / 2 + S * 0.3 * narrow;
        const ledger = (step: number) => {
          ctx.beginPath();
          ctx.moveTo(-reach, across(step) - at.y);
          ctx.lineTo(reach, across(step) - at.y);
          ctx.stroke();
        };
        for (let step = -2; step >= sg.step; step -= 2) ledger(step);
        for (let step = 10; step <= sg.step; step += 2) ledger(step);
        if (sg.dotted) {
          // (In the space, for a note on a line: the space above.)
          ctx.fillStyle = at.ink;
          ctx.beginPath();
          ctx.arc(headWidth(k) / 2 + S * 0.4 * narrow, -(sg.step % 2 === 0 ? g.lane : 0), S * 0.19, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      // The head: solid, open for a half note, the wide open one of a whole note.
      sign(sg.value === "w" ? "noteheadWhole" : sg.value === "h" ? "noteheadHalf" : "noteheadBlack", at.x, at.y, -(sg.value === "w" ? WHOLE : HEAD) / 2, at.ink);
      // The sign in front of it, where the bar needs one.
      const before = sg.first ? L.notes[sg.note]!.sign : null;
      if (before) sign(SIGN_CODE[before], at.x - headWidth(k) / 2 - S * 0.22 * narrow, at.y, -SIGN_WIDTH[before], at.ink);
      ctx.globalAlpha = 1;
    });

    // Triplets: a 3 beyond the beam (or, with no beam, beyond the stems).
    L.written.line.triplets.forEach((group) => {
      const left = group.filter((k) => shown[k]!.seen);
      if (left.length === 0) return;
      const withStem = group.find((k) => signs[k]!.stem !== 0);
      const dir = withStem === undefined ? 1 : signs[withStem]!.stem;
      const far = withStem === undefined ? across(8) : dir > 0 ? Math.min(...group.filter((k) => signs[k]!.stem).map(tipOf)) : Math.max(...group.filter((k) => signs[k]!.stem).map(tipOf));
      const x = (shown[group[0]!]!.x + shown[group[group.length - 1]!]!.x) / 2;
      if (x < -g.near || x > g.far) return;
      onRoad(x, far - dir * S * 0.62, () => {
        ctx.font = `italic 700 ${Math.round(S * 0.62)}px Georgia, "Times New Roman", serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = shown[left[0]!]!.ink;
        ctx.fillText("3", 0, 0);
      });
    });

    // The numbers of the measures, by the top of the staff, at each one's bar line.
    // (In the distance they come close together: one that would stand on the one before it waits until there is room.)
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "right";
    let clear = Infinity;
    L.bars.forEach((bar, index) => {
      const x = barAt(index, bar.time);
      if (x < 4 || x > g.far || bar.number < 1) return;
      const at = spot(x, across(8));
      const px = Math.max(8, Math.round(13 * at.s ** 0.8));
      if (at.y > clear) return;
      clear = at.y - px - 3;
      ctx.font = `700 ${px}px system-ui, sans-serif`;
      ctx.fillStyle = "rgba(233,236,242,0.85)";
      ctx.fillText(String(bar.number), at.x - 7 * at.s, at.y - 4 * at.s);
    });

    // The chords come down beside the road on the left (above the staff, as on the page), each on a
    // tick where it begins. (The lane next to them is always a spare one: a long symbol may run into it.)
    let chordNow: string | null = null;
    clear = Infinity;
    for (const c of L.chords) {
      const x = along(c.time);
      if (x <= 0) {
        chordNow = c.symbol;
        continue;
      }
      if (x > g.far) break;
      const edge = spot(x, g.x0 + g.lane * 0.9);
      const tall = Math.max(9, Math.round(15 * edge.s ** 0.75));
      if (edge.y > clear) continue;
      clear = edge.y - tall - 9;
      type(c.symbol, tall, 600, edge.x - 6);
      const wide = ctx.measureText(c.symbol).width;
      ctx.fillStyle = "rgba(13,15,20,0.78)";
      box(edge.x - wide - 6, edge.y - 6 - tall, wide + 7, 5 + tall, 5);
      ctx.fill();
      ctx.strokeStyle = "rgba(242,193,78,0.6)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(edge.x - wide - 5, edge.y);
      ctx.lineTo(edge.x, edge.y);
      ctx.stroke();
      ctx.fillStyle = "#e9ecf2";
      ctx.textAlign = "right";
      ctx.fillText(c.symbol, edge.x - 2, edge.y - 5);
    }

    // The far end of the road goes off into the dark, under the score.
    const dusk = Math.max(48, Math.min(90, g.lineY * 0.13));
    const fade = ctx.createLinearGradient(0, 0, 0, dusk);
    fade.addColorStop(0, "rgba(13,15,20,0.97)");
    fade.addColorStop(0.45, "rgba(13,15,20,0.8)");
    fade.addColorStop(1, "rgba(13,15,20,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, dusk);

    // This side of the line, the pad: a key for each lane (the staff's lines run on through theirs),
    // and where the page begins, the clef and the key signature.
    ctx.fillStyle = "rgba(13,15,20,0.92)";
    ctx.fillRect(0, g.lineY, w, pad);
    const keysFrom = awayAt(g.lineY + 6);
    const keysTo = awayAt(h - 6);
    for (let step = L.range.low; step <= L.range.high; step++) {
      const on = step >= 0 && step <= 8;
      ctx.fillStyle = step % 2 === 0 ? (on ? "rgba(233,236,242,0.1)" : "rgba(233,236,242,0.045)") : on ? "rgba(233,236,242,0.05)" : "rgba(233,236,242,0.02)";
      piece(keysFrom, keysTo, across(step) - g.lane / 2 + 1.5, across(step) + g.lane / 2 - 1.5);
      ctx.fill();
      // Improvising: the keys of the lit lanes are lit too, for the chord of the moment.
      const lane = regionNow?.lanes?.[step - L.range.low];
      if (lane?.lit) {
        ctx.globalAlpha = LANE_ALPHA[lane.role] + 0.12;
        ctx.fillStyle = ROLE_KEY[lane.role];
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    staff(-g.near, 0);
    if (regionNow?.lanes) {
      // And each says what it plays: what the note is against the chord, and under it the note itself.
      const at = spot(awayAt(g.lineY + 44), g.vx);
      const big = Math.max(8, Math.min(15, g.lane * at.s * 0.56));
      ctx.textAlign = "center";
      for (const lane of regionNow.lanes) {
        if (!lane.lit) continue;
        const x = spot(awayAt(g.lineY + 44), across(lane.step)).x;
        ctx.font = `800 ${big}px system-ui, sans-serif`;
        ctx.fillStyle = ROLE_INK[lane.role];
        ctx.fillText(lane.degree, x, g.lineY + 48);
        ctx.font = `600 ${Math.max(7, big * 0.68)}px system-ui, sans-serif`;
        ctx.fillStyle = "rgba(233,236,242,0.78)";
        ctx.fillText(flatSharp(lane.name.replace(/-?\d+$/, "")), x, g.lineY + 48 + big * 0.95);
      }
    } else {
      // (The clef first, as on the page, then the key's signs one after another, each on its own
      // line or space; all as large as the pad has room for, up to the size of the staff.)
      const count = L.keySigns.length;
      const clef = Math.max(8, Math.min(S, (g.near - 14) / (2.75 + count * 0.9 + (count ? 0.4 : 0)), (across(2) - g.x0) / 4.3, (right - across(2)) / 2.6));
      onRoad(-g.near + 6 + clef * 1.375, across(2), () => glyph(ctx, "gClef", -clef * 1.375, 0, clef, "rgba(233,236,242,0.6)"));
      L.keySigns.forEach((k, i) => {
        onRoad(-g.near + 6 + clef * (3.05 + i * 0.9), across(k.step), () => glyph(ctx, k.sign === "sharp" ? "accidentalSharp" : "accidentalFlat", 0, 0, clef, "rgba(233,236,242,0.92)"));
      });
    }
    // The chord sounding now stays by the line until the next one arrives.
    if (chordNow && playing) {
      type(chordNow, 17, 700, Math.max(40, g.x0 + g.lane - 8));
      const wide = ctx.measureText(chordNow).width;
      ctx.fillStyle = "rgba(13,15,20,0.85)";
      box(3, g.lineY + 8, wide + 9, 24, 6);
      ctx.fill();
      ctx.fillStyle = "#f2c14e";
      ctx.textAlign = "left";
      ctx.fillText(chordNow, 7, g.lineY + 26);
    }

    // The lanes under the fingers.
    for (const [finger, lane] of fingers.current) {
      const x = across(lane);
      // (Improvising, a finger on a lane that is not lit plays nothing: it is shown where it is, and no more.)
      if (improv.current && t >= L.improvFrom - 0.2 && !improvFingers.current.has(finger) && sounding.current.size === 0) {
        ctx.strokeStyle = "rgba(224,122,122,0.7)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, g.lineY, S * 0.5, HEAD * S * narrow * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      ctx.fillStyle = "rgba(242,193,78,0.15)";
      piece(-g.near, g.end, x - g.lane / 2, x + g.lane / 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(242,193,78,0.9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, g.lineY, S * 0.62, HEAD * S * narrow * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // The line the notes are played at.
    ctx.shadowColor = "#f2c14e";
    ctx.shadowBlur = 12;
    ctx.strokeStyle = "#f2c14e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(Math.max(0, g.x0 - 14), g.lineY);
    ctx.lineTo(Math.min(w, right + 14), g.lineY);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // What each touch came to: a ring where it landed and a word that rises from it.
    const nowMs = performance.now();
    effects.current = effects.current.filter((e) => nowMs - e.at < 650);
    for (const e of effects.current) {
      const age = (nowMs - e.at) / 650;
      const x = across(e.step);
      ctx.globalAlpha = 1 - age;
      ctx.strokeStyle = e.colour ?? COLOURS[e.judgement];
      ctx.lineWidth = 4 * (1 - age) + 1;
      if (e.judgement !== "miss") {
        ctx.beginPath();
        ctx.ellipse(x, g.lineY, S * 0.55 * (1.1 + age * 1.5), HEAD * S * narrow * 0.55 * (1.1 + age * 1.5), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = e.colour ?? COLOURS[e.judgement];
      ctx.font = "700 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(e.word, Math.max(36, Math.min(w - 36, x)), g.lineY - HEAD * S * narrow * 0.8 - 12 - e.row * 19 - age * 20);
      ctx.globalAlpha = 1;
    }

    // Score, combo, and how far through the tune.
    if (playing && game) {
      ctx.fillStyle = "#e9ecf2";
      ctx.font = "700 20px system-ui, sans-serif";
      ctx.textAlign = "right";
      const solo = improv.current;
      const inSolo = !!solo && t >= L.improvFrom - 0.2;
      ctx.fillText((game.score + (solo?.score ?? 0)).toLocaleString("en-US"), w - 12, 26);
      // (The road runs to its point at the top in the middle: the run is counted in the corner, clear of it.)
      const combo = inSolo ? solo.run : game.combo;
      if (combo >= 2) {
        ctx.textAlign = "left";
        ctx.fillStyle = "#f2c14e";
        ctx.font = "800 22px system-ui, sans-serif";
        ctx.fillText(`${combo}`, 12, 26);
        const wide = ctx.measureText(`${combo}`).width;
        ctx.fillStyle = "rgba(141,147,163,0.95)";
        ctx.font = "600 10px system-ui, sans-serif";
        ctx.fillText("COMBO", 12 + wide + 6, 26);
      }
      const done = Math.max(0, Math.min(1, t / L.endTime));
      ctx.fillStyle = "rgba(233,236,242,0.14)";
      ctx.fillRect(0, 0, w, 3);
      ctx.fillStyle = "#f2c14e";
      ctx.fillRect(0, 0, w * done, 3);
      // The count-in: the beats left before the tune's first full bar.
      if (t < L.countTo && t >= L.countFrom - 0.05) {
        const left = Math.max(1, Math.ceil((L.countTo - t) / L.spb - 1e-6));
        const px = Math.round(Math.min(150, g.lineY * 0.34, w * 0.42));
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(233,236,242,0.88)";
        ctx.font = `800 ${px}px system-ui, sans-serif`;
        ctx.fillText(String(left), w / 2, g.lineY * 0.42 + px * 0.35);
      }
      // The turn into the improvising: said across the road as it comes, and for a moment after.
      const turn = (t - L.improvFrom) / L.spb;
      if (solo && turn > -3 && turn < 3 && t > L.countTo) {
        ctx.globalAlpha = Math.max(0, Math.min(1, turn < 0 ? (turn + 3) / 0.75 : (3 - turn) / 1.5));
        ctx.textAlign = "center";
        ctx.fillStyle = "#f2c14e";
        ctx.font = `800 ${Math.round(Math.min(34, w * 0.085))}px system-ui, sans-serif`;
        ctx.fillText("Improvise", w / 2, g.lineY * 0.5);
        ctx.fillStyle = "rgba(233,236,242,0.85)";
        ctx.font = `600 ${Math.round(Math.min(15, w * 0.04))}px system-ui, sans-serif`;
        ctx.fillText(`${IMPROV_LEVELS.find((l) => l.id === L.improvLevel)?.label.replace("+ ", "") ?? ""}: play in the lit lanes`, w / 2, g.lineY * 0.5 + 24);
        ctx.globalAlpha = 1;
      }
    }

    // Beside the road, where the screen is empty: what the band is playing against the chord (on the
    // left, a card for each part), and the note the player has just played (on the right).
    if (pops ?? playing) {
      /** The road's left edge at a row of the screen. */
      const edgeAt = (y: number) => g.vx + (g.x0 - g.vx) * ((y - g.vy) / g.eye);
      const top = 38;
      // The cards are as wide as the room beside the road at their foot (clear of the chord symbols
      // that come along its edge), and everything on them is sized with them.
      let k = 1;
      let wide = 104;
      for (let pass = 0; pass < 3; pass++) {
        wide = Math.max(78, Math.min(150, edgeAt(top + 116 * k) - 36));
        k = Math.max(0.78, Math.min(1.3, wide / 104));
      }
      const left = Math.max(6, edgeAt(top + 116 * k) - 30 - wide);
      const card = (x: number, y: number, tall: number, alpha: number, swell: number, lit: boolean, paint: (alpha: number) => void) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x + wide / 2, y + tall / 2);
        ctx.scale(swell, swell);
        ctx.translate(-wide / 2, -tall / 2);
        box(0, 0, wide, tall, 9 * k);
        ctx.fillStyle = "rgba(24,27,35,0.86)";
        ctx.fill();
        ctx.strokeStyle = lit ? "rgba(233,236,242,0.34)" : "rgba(233,236,242,0.12)";
        ctx.lineWidth = 1;
        ctx.stroke();
        paint(alpha);
        ctx.restore();
      };
      const heading = (text: string) => {
        ctx.font = `700 ${Math.round(9 * k)}px system-ui, sans-serif`;
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(141,147,163,0.95)";
        ctx.fillText(text, 8 * k, 15 * k);
      };
      /** A little keyboard, from a white key, with the keys of some notes lit in the colour of what they are against the chord (`glow`: how strongly). */
      const keyboard = (x: number, y: number, across: number, tall: number, low: number, octaves: number, notes: Named[], glow: number, alpha: number) => {
        const whites: number[] = [];
        for (let m = low; m <= low + octaves * 12; m++) if (!BLACK_KEYS.has(m % 12)) whites.push(m);
        const each = across / whites.length;
        const colour = (m: number) => notes.find((n) => n.midi === m)?.role;
        // (A lit key is a few pixels wide here: it is lit with a glow about it, and stands a little proud of the rest, to be found at a glance.)
        const light = (role: NoteRole, at: number, across: number, down: number) => {
          ctx.globalAlpha = alpha * glow;
          ctx.shadowColor = ROLE_INK[role];
          ctx.shadowBlur = 7 * k;
          ctx.fillStyle = ROLE_KEY[role];
          ctx.fillRect(at, y - 1.5 * k, across, down + 1.5 * k);
          ctx.shadowBlur = 0;
          ctx.globalAlpha = alpha;
        };
        whites.forEach((m, i) => {
          ctx.fillStyle = "#c9ced9";
          ctx.fillRect(x + i * each + 0.5, y, each - 1, tall);
        });
        whites.forEach((m, i) => {
          const role = colour(m);
          if (role && glow > 0) light(role, x + i * each + 0.5, each - 1, tall + 1.5 * k);
        });
        for (let m = low; m <= low + octaves * 12; m++) {
          if (!BLACK_KEYS.has(m % 12)) continue;
          const at = x + whites.findIndex((white) => white > m) * each - each * 0.31;
          ctx.fillStyle = "#12141a";
          ctx.fillRect(at, y, each * 0.62, tall * 0.6);
          const role = colour(m);
          if (role && glow > 0) light(role, at, each * 0.62, tall * 0.62);
        }
      };
      /** What a part is playing at this moment: its last chord or note to have begun, and how it stands (how long ago it began; how much of its colour is left). */
      const sounding = (part: PartLine) => {
        let lo = 0;
        let hi = part.hits.length - 1;
        let found = -1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (part.hits[mid]!.time <= t) {
            found = mid;
            lo = mid + 1;
          } else hi = mid - 1;
        }
        if (found < 0) return null;
        const hit = part.hits[found]!;
        const quiet = t - hit.end;
        // Lit while it sounds; then the colour goes as a struck note rings on, and the card with it after a while.
        return { hit, age: t - hit.time, glow: quiet <= 0 ? 1 : Math.exp(-quiet / KEY_FADE), alpha: quiet <= 1.5 ? 1 : Math.max(0, 1 - (quiet - 1.5) / 1.5) };
      };
      /** How much larger than itself something is just after it appears: a quick swell that settles. */
      const swellAt = (age: number, by: number) => 1 + by * Math.max(0, 1 - age / 0.16);

      // The piano: the chord it has struck, its notes from the lowest up as what they are against that chord.
      const keys = engine.mute.piano ? null : sounding(L.parts.keys);
      if (keys && keys.alpha > 0) {
        card(left, top, 64 * k, keys.alpha, swellAt(keys.age, 0.05), keys.age < 0.22, (alpha) => {
          heading("KEYS");
          ctx.textAlign = "right";
          ctx.fillStyle = "#f2c14e";
          type(keys.hit.chord, 13 * k, 700, wide - 50 * k);
          ctx.fillText(keys.hit.chord, wide - 8 * k, 16 * k);
          // (Evenly across the card; smaller where a big chord would not fit.)
          const degrees = keys.hit.notes.map((n) => n.degree);
          let px = 13.5 * k;
          ctx.font = `700 ${px}px system-ui, sans-serif`;
          const room = wide - 14 * k;
          const widths = () => degrees.map((d) => ctx.measureText(d).width);
          let need = widths().reduce((a, b) => a + b, 0) + (degrees.length - 1) * 5 * k;
          if (need > room) {
            px = Math.max(8, (px * room) / need);
            ctx.font = `700 ${px}px system-ui, sans-serif`;
            need = widths().reduce((a, b) => a + b, 0) + (degrees.length - 1) * 5 * k;
          }
          const gap = degrees.length > 1 ? Math.min(14 * k, 5 * k + Math.max(0, room - need) / (degrees.length - 1)) : 0;
          let x = (wide - (widths().reduce((a, b) => a + b, 0) + gap * (degrees.length - 1))) / 2;
          ctx.textAlign = "left";
          keys.hit.notes.forEach((n) => {
            ctx.fillStyle = ROLE_INK[n.role];
            ctx.fillText(n.degree, x, 35 * k);
            x += ctx.measureText(n.degree).width + gap;
          });
          keyboard(7 * k, 43 * k, wide - 14 * k, 14 * k, L.parts.keys.low, L.parts.keys.octaves, keys.hit.notes, keys.glow, alpha);
        });
      }
      // The bass: its note, and what that is against the chord.
      const bass = engine.mute.bass ? null : sounding(L.parts.bass);
      if (bass && bass.alpha > 0 && bass.hit.notes[0]) {
        const note = bass.hit.notes[0];
        card(left, top + 70 * k, 46 * k, bass.alpha, 1, bass.age < 0.14, (alpha) => {
          heading("BASS");
          // (The degree swells as each note comes: the card itself keeps still under a walking line.)
          const px = 14.5 * k * swellAt(bass.age, 0.22);
          ctx.textAlign = "right";
          ctx.font = `800 ${px}px system-ui, sans-serif`;
          ctx.fillStyle = ROLE_INK[note.role];
          ctx.fillText(note.degree, wide - 8 * k, 16.5 * k);
          const taken = ctx.measureText(note.degree).width;
          ctx.font = `600 ${10.5 * k}px system-ui, sans-serif`;
          ctx.fillStyle = "rgba(233,236,242,0.8)";
          ctx.fillText(note.name, wide - 8 * k - taken - 6 * k, 16 * k);
          keyboard(7 * k, 25 * k, wide - 14 * k, 13 * k, L.parts.bass.low, L.parts.bass.octaves, bass.hit.notes, bass.glow, alpha);
        });
      }

      // The note just played, called out: its name, and what it is against the chord of its moment.
      const call = called.current;
      const said = call ? (call.said ?? (call.note === undefined ? undefined : L.calls[call.note])) : undefined;
      if (call && said) {
        const age = (performance.now() - call.at) / 1000;
        const held = call.note !== undefined ? game?.state[call.note] === "holding" : call.finger !== undefined && improvFingers.current.has(call.finger);
        const alpha = held || age < 1.1 ? 1 : Math.max(0, 1 - (age - 1.1) / 0.6);
        if (alpha > 0) {
          card(w - left - wide, top, 58 * k, alpha, swellAt(age, 0.1), age < 0.22, () => {
            ctx.textAlign = "left";
            ctx.fillStyle = "#f4f6fa";
            ctx.font = `800 ${21 * k}px system-ui, sans-serif`;
            ctx.fillText(said.name, 9 * k, 27 * k);
            ctx.textAlign = "right";
            ctx.fillStyle = ROLE_INK[said.role];
            ctx.font = `800 ${21 * k}px system-ui, sans-serif`;
            ctx.fillText(said.degree, wide - 9 * k, 27 * k);
            if (said.degree) {
              const about = said.chord ? `${ROLE_WORDS[said.role]} of ${said.chord}` : ROLE_WORDS[said.role];
              ctx.textAlign = "left";
              ctx.fillStyle = "rgba(170,176,190,0.95)";
              type(about, 10.5 * k, 500, wide - 18 * k);
              ctx.fillText(about, 9 * k, 46 * k);
            }
          });
        }
      }
    }
  }, []);

  // The picture's size follows the box it is in.
  useEffect(() => {
    const box = fieldRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const fit = () => {
      const r = box.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      size.current = { w: Math.round(r.width), h: Math.round(r.height) };
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      if (live.current.phase !== "playing") draw(live.current.preview);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [draw]);

  // Not playing: the tune stands still at its start, so the first notes can be seen.
  useEffect(() => {
    if (phase !== "playing") draw(preview);
  }, [phase, draw, preview, notes, speed, range]);

  // --- what happens -------------------------------------------------------

  const say = (step: number, judgement: Judgement, word: string, colour?: string) => {
    const last = effects.current[effects.current.length - 1];
    effects.current.push({ step, judgement, word, colour, at: performance.now(), row: last ? (last.row + 1) % 3 : 0 });
  };
  /** Improvising: what a lane plays at a moment, over which chord, and whether the lane is open (lit, or with no chord to be lit for). */
  const laneAtTime = (lane: number, t: number) => {
    const L = live.current;
    let region = L.regions.find((r) => t >= r.from - 1e-3 && t < r.to);
    // (A little early for the first chord, or after the last: that chord all the same.)
    if (!region && L.regions.length) region = t < L.regions[0]!.from ? L.regions[0]! : L.regions[L.regions.length - 1]!;
    const tone = (region?.lanes ?? L.plainLanes)[lane - L.range.low];
    return { region, tone, open: !!tone && (!region?.lanes || tone.lit) };
  };
  /**
   * Improvising: a finger comes down in a lane, or (`sliding`) arrives in it. In a lit lane its
   * note sounds for as long as the finger stays, and is counted. A lane that is not lit is closed:
   * nothing sounds, and a touch there counts against the playing (a finger passing over it does not).
   */
  const improvise = (finger: number, lane: number, t: number, sliding = false) => {
    const { region, tone, open } = laneAtTime(lane, t);
    if (!tone) return;
    if (!open) {
      if (sliding) return;
      improv.current?.play(tone);
      say(tone.step, "miss", "×");
      return;
    }
    for (const r of ringing.current) engine.leadOff(r.midi);
    ringing.current = [];
    engine.leadOn(tone.midi);
    improvFingers.current.set(finger, { midi: tone.midi, since: engine.clock() });
    // Over a bar with no chord there is nothing to be in or out of: the note sounds, and is not counted.
    if (!region?.lanes) return;
    improv.current?.play(tone);
    say(tone.step, "great", tone.degree, ROLE_INK[tone.role]);
    called.current = { said: { name: flatSharp(tone.name), degree: tone.degree, role: tone.role, chord: region.symbol }, finger, at: performance.now() };
  };
  const improvOff = (finger: number) => {
    const note = improvFingers.current.get(finger);
    improvFingers.current.delete(finger);
    if (!note) return;
    // A tap is over before a horn has spoken: its note is let ring a moment (and gives way to the next, as a tapped note of the tune does).
    const short = 0.16 - (engine.clock() - note.since);
    if (short > 0) ringing.current.push({ midi: note.midi, until: engine.clock() + short });
    else engine.leadOff(note.midi);
  };
  const take = useCallback((events: GameEvent[]) => {
    const game = run.current;
    if (!game) return;
    for (const e of events) {
      const n = game.notes[e.note]!;
      if (e.kind === "hit") {
        // (A tapped note still ringing gives way to the next: the tune is a line, not a chord.)
        for (const r of ringing.current) engine.leadOff(r.midi);
        ringing.current = [];
        engine.leadOn(n.midi);
        if (n.hold) sounding.current.set(n.index, n.midi);
        else ringing.current.push({ midi: n.midi, until: engine.clock() + Math.max(0.09, n.duration) });
        say(n.step, e.judgement!, WORDS[e.judgement!]);
        called.current = { note: n.index, at: performance.now() };
      } else if (e.kind === "miss") {
        say(n.step, "miss", "Miss");
      } else {
        const midi = sounding.current.get(n.index);
        if (midi !== undefined) engine.leadOff(midi);
        sounding.current.delete(n.index);
        if (e.kind === "dropped") say(n.step, "miss", "Let go");
      }
    }
  }, []);

  const silence = useCallback(() => {
    for (const midi of sounding.current.values()) engine.leadOff(midi);
    for (const r of ringing.current) engine.leadOff(r.midi);
    for (const note of improvFingers.current.values()) engine.leadOff(note.midi);
    ringing.current = [];
    sounding.current.clear();
    improvFingers.current.clear();
    fingers.current.clear();
  }, []);

  const finish = useCallback(() => {
    const game = run.current;
    engine.stop();
    silence();
    if (!game) return setPhase("ready");
    take(game.advance(Infinity));
    const r = game.result();
    setResult(r);
    setImprovResult(improv.current ? improv.current.result() : null);
    improv.current = null;
    const had = best[bestKey];
    const better = !had || r.score > had.score;
    setNewBest(better && r.score > 0);
    if (better && r.score > 0) setBest({ ...best, [bestKey]: { score: r.score, accuracy: r.accuracy, rank: r.rank } });
    run.current = null;
    setPhase("results");
  }, [best, bestKey, setBest, silence, take]);

  useEffect(() => engine.onEnded(() => live.current.phase === "playing" && finish()), [finish]);

  // The game's clock is the music's: every frame, see what has gone by, and draw.
  useEffect(() => {
    if (phase !== "playing") return;
    let frame = 0;
    const tick = () => {
      // One clock for the eye and for the judging: the music as the player has it now, a touch
      // being taken as `offset` late. So a note is on the line at the moment a touch on it is perfect.
      const beats = engine.position(engine.clock() - live.current.settings.offset / 1000);
      if (Number.isFinite(beats) && run.current) {
        const t = beats * live.current.spb;
        take(run.current.advance(t));
        // A tapped note sounds for as long as it is written, then stops by itself.
        const clock = engine.clock();
        ringing.current = ringing.current.filter((r) => r.until > clock || (engine.leadOff(r.midi), false));
        draw(t);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, draw, take]);

  // Leaving, however it happens: the band stops and nothing is left sounding.
  useEffect(
    () => () => {
      engine.stop();
      for (const midi of sounding.current.values()) engine.leadOff(midi);
      for (const r of ringing.current) engine.leadOff(r.midi);
      for (const note of improvFingers.current.values()) engine.leadOff(note.midi);
    },
    [],
  );

  const start = async () => {
    await engine.init();
    engine.setTempo(tempo);
    engine.load(played, false);
    run.current = new GameRun(notes, { lenient: settings.level === "easy" });
    // (To be ranked, the improvising wants a note for every bar of the form.)
    improv.current = improvising ? new ImprovRun(arrangement.timing.filter((bar) => bar.number > 0).length) : null;
    setImprovResult(null);
    effects.current = [];
    called.current = null;
    silence();
    setResult(null);
    engine.play();
    setPhase("playing");
  };

  const quit = () => {
    engine.stop();
    silence();
    run.current = null;
    improv.current = null;
    setPhase("ready");
  };
  // Put out of sight mid-tune (a call, another app): the band has stopped, so the game does too.
  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && live.current.phase === "playing" && quit();
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- touches ------------------------------------------------------------

  /** The moment of a touch on the audio clock: now, less the time the event waited to be handled. */
  const clockOf = (e: React.PointerEvent) => engine.clock() - Math.max(0, Math.min(0.12, (performance.now() - e.nativeEvent.timeStamp) / 1000));
  /** The same moment as seconds of the tune, a touch being taken as `offset` late. */
  const tuneTime = (e: React.PointerEvent) => engine.position(clockOf(e) - settings.offset / 1000) * spb;
  const laneAt = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const { w, h } = size.current;
    return laneUnder(geometry(w, h, range.low, range.high, BEATS[speed - 1]!, spb), e.clientX - box.left, e.clientY - box.top);
  };

  const down = (e: React.PointerEvent) => {
    if (phase !== "playing" || !run.current) return;
    try {
      // (So that a finger that slides off the field is still followed.)
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* not a pointer that can be captured */
    }
    const lane = laneAt(e);
    fingers.current.set(e.pointerId, lane);
    const t = tuneTime(e);
    if (!Number.isFinite(t)) return;
    const events = run.current.touch(e.pointerId, lane, t);
    take(events);
    // Past the tune (or with none to play), a touch that is no note of the melody is a note of one's own.
    if (improv.current && t >= improvFrom - 0.2 && !events.some((event) => event.kind === "hit")) improvise(e.pointerId, lane, t);
  };
  const moved = (e: React.PointerEvent) => {
    if (phase !== "playing" || !run.current || !fingers.current.has(e.pointerId)) return;
    const lane = laneAt(e);
    if (fingers.current.get(e.pointerId) === lane) return;
    fingers.current.set(e.pointerId, lane);
    const t = tuneTime(e);
    if (!Number.isFinite(t)) return;
    // Improvising, a finger that slides to another lit lane plays that lane's note: a line played
    // without lifting. Over a closed lane the note it has carries on.
    if (improvFingers.current.has(e.pointerId)) {
      if (laneAtTime(lane, t).open) {
        improvOff(e.pointerId);
        improvise(e.pointerId, lane, t, true);
      }
      return;
    }
    const events = run.current.move(e.pointerId, lane, t);
    take(events);
    // (And one that came down on a closed lane plays the first lit one it slides into.)
    if (improv.current && t >= improvFrom - 0.2 && sounding.current.size === 0 && !events.some((event) => event.kind === "hit")) improvise(e.pointerId, lane, t, true);
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.delete(e.pointerId);
    if (improvFingers.current.has(e.pointerId)) return improvOff(e.pointerId);
    if (phase !== "playing" || !run.current) return;
    const t = tuneTime(e);
    if (Number.isFinite(t)) take(run.current.release(e.pointerId, t));
  };

  // --- the tap test: how late this device hears a touch --------------------

  const tap = useRef<{ clicks: number[]; latency: number; taps: number[]; timer: ReturnType<typeof setTimeout> | undefined }>({ clicks: [], latency: 0, taps: [], timer: undefined });
  const tapTest = async () => {
    await engine.init();
    const first = engine.clock() + 1.1;
    const clicks = Array.from({ length: 10 }, (_, k) => first + k * 0.6);
    clicks.forEach((at, k) => engine.click(at, k % 4 === 0));
    tap.current = { clicks, latency: engine.outputLatency(), taps: [], timer: setTimeout(tapDone, (1.1 + 10 * 0.6 + 0.3) * 1000) };
    setTapNote(null);
    setPhase("taptest");
  };
  const tapDone = () => {
    const { clicks, latency, taps } = tap.current;
    // Each tap against the click it was meant for, as the click was heard; the first two clicks are for finding the beat.
    const late: number[] = [];
    for (const at of taps) {
      const k = clicks.reduce((bestK, c, i) => (Math.abs(c + latency - at) < Math.abs(clicks[bestK]! + latency - at) ? i : bestK), 0);
      const d = at - (clicks[k]! + latency);
      if (k >= 2 && Math.abs(d) < 0.28) late.push(d);
    }
    late.sort((a, b) => a - b);
    if (late.length >= 4) {
      const offset = Math.max(-150, Math.min(300, Math.round(late[late.length >> 1]! * 1000)));
      setSettings({ ...live.current.settings, offset });
      setTapNote(`Set to ${offset > 0 ? "+" : ""}${offset} ms, from ${late.length} taps.`);
    } else setTapNote("Too few taps landed near a click to tell. Tap once on every click.");
    setPhase("ready");
  };
  useEffect(() => () => clearTimeout(tap.current.timer), []);

  // For the tests that play the game by script: what there is to play, and where on the screen.
  useEffect(() => {
    const w = window as unknown as { __jcpTest?: boolean; __jcpGame?: unknown };
    if (!w.__jcpTest) return;
    w.__jcpGame = {
      notes,
      time: () => engine.position(engine.clock() - settings.offset / 1000) * spb,
      place: (step: number) => {
        const box = canvasRef.current!.getBoundingClientRect();
        const g = geometry(size.current.w, size.current.h, range.low, range.high, BEATS[speed - 1]!, spb);
        const at = project(g, g.eye / ((g.lineY + 30 - g.vy) / g.eye) - g.eye, xOf(g, step));
        return { x: box.left + at.x, y: box.top + at.y, lane: g.lane * at.s };
      },
      run: () => run.current && { state: [...run.current.state], score: run.current.score, combo: run.current.combo },
      clock: () => engine.clock(),
      /** A still frame of the field at a moment of the tune; with the pop-ups, and a note called out, if asked for. */
      still: (time: number, pops = false, call?: number) => {
        called.current = call === undefined ? null : { note: call, at: performance.now() - 300 };
        draw(time, pops);
      },
      parts,
      calls,
      called: () => called.current,
      regions,
      improvFrom,
      improv: () => improv.current && { ...improv.current.result(), run: improv.current.run },
      clicks: () => tap.current.clicks,
      latency: () => engine.outputLatency(),
      engine,
    };
    return () => {
      delete w.__jcpGame;
    };
  }, [notes, range, speed, settings.offset, spb, draw, parts, calls, regions, improvFrom]);

  const had = best[bestKey];
  // Nothing to play: no melody, and no improvising either.
  const empty = notes.length === 0 && !improvising;
  const improvRow = (
    <div className="game-row">
      <span className="game-label">Improv</span>
      <select value={improvLevel} onChange={(e) => setSettings({ ...settings, improv: e.target.value as ImprovLevel | "off" })} aria-label="The chorus to improvise over: which notes are lit, and can be played">
        <option value="off">Off</option>
        {IMPROV_LEVELS.map((l) => (
          <option key={l.id} value={l.id}>{l.label}</option>
        ))}
      </select>
      <span className="hint">
        {improvising
          ? `${tuneFirst ? "After the tune, the band goes round again for you" : "This tune has no melody written: the band plays for you"} to improvise. ${
              improvLevel === "pentatonic"
                ? `${flatSharp(homeKey.tonicName)} ${homeKey.minor ? "minor" : "major"} pentatonic: the same five notes through every chord`
                : IMPROV_LEVELS.find((l) => l.id === improvLevel)?.description
            }. Only the lit lanes can be played.`
          : "The tune alone, once through."}
      </span>
    </div>
  );
  const nudge = (by: number) => setSettings({ ...settings, offset: Math.max(-150, Math.min(300, settings.offset + by)) });
  const faster = (by: number) => setSettings({ ...settings, spacing: Math.max(1, Math.min(BEATS.length, speed + by)) });

  return (
    <div className="game">
      <div className="game-top">
        <button className="icon-btn" onClick={phase === "playing" ? quit : onExit} aria-label={phase === "playing" ? "Stop" : "Leave the game"}>✕</button>
        <strong className="game-title">{title}</strong>
        {phase !== "playing" && had && <span className="game-best">Best {had.score.toLocaleString("en-US")} · {had.rank}</span>}
      </div>
      <div className="game-field" ref={fieldRef}>
        <canvas
          ref={canvasRef}
          className="game-canvas"
          onPointerDown={down}
          onPointerMove={moved}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label="The staff turned on its side: touch a note's lane as its head reaches the line"
        />
      </div>

      {phase === "ready" && (
        <div className="game-panel" role="dialog" aria-label="Game">
          {empty ? (
            <>
              <p className="hint">This tune has no melody to play yet. Add one (Edit, or read a lead sheet that has it), or choose what to improvise with below.</p>
              {improvRow}
              <button className="btn wide" onClick={onExit}>Back</button>
            </>
          ) : (
            <>
              <p className="hint game-how">
                The page of music lies on its side as a road running away from you: it reads from the near end to the far, the top
                of the staff on the left. Each line and space is a lane. Touch a note's lane as its head reaches the gold line. Keep
                a finger on the long (green) notes until their band has gone by; slide to the next note if you like. Your touches
                play the tune. Beside the road, on the left, is what the piano and the bass are playing against each chord; on the
                right, each note you play is called out with what it is against its chord. Improvising, the lanes of the notes
                chosen are lit: a touch in a lit lane plays its note for as long as you hold it, and the other lanes are closed.
              </p>
              {improvRow}
              {tuneFirst && <div className="game-row">
                <span className="game-label">Level</span>
                <div className="segmented small" role="group" aria-label="Level">
                  <button className={settings.level === "easy" ? "on" : ""} onClick={() => setSettings({ ...settings, level: "easy" })}>Easy</button>
                  <button className={settings.level === "normal" ? "on" : ""} onClick={() => setSettings({ ...settings, level: "normal" })}>Normal</button>
                </div>
                <span className="hint">{settings.level === "easy" ? "The lane next door counts too." : "Only the note's own lane counts."}</span>
              </div>}
              <div className="game-row">
                <span className="game-label">Tempo</span>
                <button className="icon-btn small" onClick={() => setTempo(Math.max(40, tempo - 5))} aria-label="Slower">−</button>
                <span className="game-value">{tempo}</span>
                <button className="icon-btn small" onClick={() => setTempo(Math.min(300, tempo + 5))} aria-label="Faster">+</button>
                <span className="game-label">Note speed</span>
                <button className="icon-btn small" onClick={() => faster(-1)} disabled={speed <= 1} aria-label="Notes closer together, coming slower">−</button>
                <span className="game-value">{speed}</span>
                <button className="icon-btn small" onClick={() => faster(1)} disabled={speed >= BEATS.length} aria-label="Notes further apart, coming faster">+</button>
              </div>
              <div className="game-row">
                <span className="game-label">Timing</span>
                <button className="icon-btn small" onClick={() => nudge(-10)} aria-label="Judge touches earlier">−</button>
                <span className="game-value wide">{settings.offset > 0 ? "+" : ""}{settings.offset} ms</span>
                <button className="icon-btn small" onClick={() => nudge(10)} aria-label="Judge touches later">+</button>
                <button className="btn small" onClick={tapTest}>Tap test</button>
              </div>
              {tapNote && <p className="hint">{tapNote}</p>}
              <button className="btn primary wide game-start" onClick={start}>Start</button>
            </>
          )}
        </div>
      )}

      {phase === "taptest" && (
        <div
          className="game-panel game-tap"
          role="dialog"
          aria-label="Tap test"
          onPointerDown={(e) => tap.current.taps.push(clockOf(e))}
        >
          <strong>Tap here on every click</strong>
          <p className="hint">Ten clicks. Tap as you would play: this measures how late your touches arrive on this device.</p>
        </div>
      )}

      {phase === "results" && result && (
        <div className="game-panel game-results" role="dialog" aria-label="Result">
          {result.notes > 0 && (
            <>
              <div className="game-rank-row game-tune">
                <span className={`game-rank rank-${result.rank}`}>{result.rank}</span>
                <div>
                  <div className="game-score">{result.score.toLocaleString("en-US")}</div>
                  <div className="hint">
                    {improvResult ? "The tune: " : ""}
                    {Math.round(result.accuracy * 1000) / 10}% · longest run {result.maxCombo}
                    {result.fullCombo ? " · full combo" : ""}
                    {newBest ? " · new best" : ""}
                  </div>
                </div>
              </div>
              <div className="game-counts">
                {(["perfect", "great", "good", "miss"] as const).map((j) => (
                  <span key={j} style={{ color: COLOURS[j] }}>
                    {WORDS[j]} <b>{result.counts[j]}</b>
                  </span>
                ))}
                {result.dropped > 0 && <span style={{ color: COLOURS.miss }}>Let go <b>{result.dropped}</b></span>}
              </div>
            </>
          )}
          {improvResult && (
            <>
              <div className="game-rank-row game-improv">
                <span className={`game-rank rank-${improvResult.rank ?? "none"}`}>{improvResult.rank ?? "–"}</span>
                <div>
                  <div className="game-score">{improvResult.score.toLocaleString("en-US")}</div>
                  <div className="hint">
                    Improvising ({IMPROV_LEVELS.find((l) => l.id === improvLevel)?.label.replace("+ ", "with ").toLowerCase()}):{" "}
                    {improvResult.accuracy === null
                      ? "nothing played"
                      : `${Math.round(improvResult.accuracy * 1000) / 10}% of touches in the lit lanes · ${improvResult.inside} notes · longest run ${improvResult.longest}`}
                    {improvResult.accuracy !== null && !improvResult.rank ? ` · play ${improvResult.enough} notes or more to be ranked` : ""}
                  </div>
                </div>
              </div>
              {improvResult.notes > 0 && (
                <div className="game-counts">
                  {(["root", "chord", "tension", "scale", "avoid", "outside"] as const)
                    .filter((role) => improvResult.byRole[role] > 0)
                    .map((role) => (
                      <span key={role} style={{ color: ROLE_INK[role] }}>
                        {ROLE_WORDS[role][0]!.toUpperCase() + ROLE_WORDS[role].slice(1)}s <b>{improvResult.byRole[role]}</b>
                      </span>
                    ))}
                  {improvResult.inside < improvResult.notes && (
                    <span style={{ color: COLOURS.miss }}>Touches on closed lanes <b>{improvResult.notes - improvResult.inside}</b></span>
                  )}
                </div>
              )}
            </>
          )}
          <div className="game-row">
            <button className="btn primary game-start" onClick={start}>Play again</button>
            <button className="btn" onClick={() => setPhase("ready")}>Settings</button>
            <button className="btn" onClick={onExit}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
