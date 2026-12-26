import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Accidental,
  Beam,
  Dot,
  Flow,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Tuplet,
  Voice,
} from "vexflow";
import { barTimeline, bassNoteId, melodyNoteId, parseKey, parsePitch, type Bar, type Chart, type HarmonicFunction, type MelodyNote, type NoteRef, type NoteRole } from "@jcp/core";
import { faceFor, type FunctionFaces } from "../lib/functionFaces";
import { prettySymbol } from "./ChartView";

export interface NoteContext {
  degree: string;
  role: NoteRole;
}

/**
 * "follow": big notation that scrolls with the music. "page": the whole sheet scaled to fit the screen.
 * "stage": for recording: scaled so that a whole number of lines exactly fills a given height.
 */
export type SheetLayout = "follow" | "page" | "stage";

interface Props {
  chart: Chart;
  /**
   * Degree/role of a pitch against the chord sounding at that beat. For a note of a written bass
   * line (`bass`), over a bar with no chord, it is against the chord the bass line itself spells out.
   */
  contextFor: (barIndex: number, beatInBar: number, midi: number, bass?: boolean) => NoteContext | null;
  showDegrees: boolean;
  layout: SheetLayout;
  /** Page view only: 1 fits the page to the screen's width; larger zooms in (and scrolls sideways). */
  zoom?: number;
  /** Stage only: bars on each line (2 is large, 4 shows more of the tune). */
  barsPerRow?: 2 | 4;
  /** Stage only: the height to fill with whole lines, in pixels. */
  stageHeight?: number;
  /** Called after every redraw, so highlights can be re-applied to the new elements. */
  onDraw?: () => void;
  /** The note being edited, marked on the sheet and kept in view. */
  selected?: NoteRef | null;
  /** A tap on (or near) a note or rest. */
  onNoteTap?: (ref: NoteRef) => void;
  /** What each chord is doing in the harmony, in chart order, and the typefaces that mark a tonic and a
   *  dominant; without them every symbol is set alike. */
  functions?: (HarmonicFunction | null)[] | null;
  faces?: FunctionFaces | null;
}

/** Note lengths we can draw directly, longest first: [beats, vexflow duration, dots]. */
const DURATIONS: [number, string, number][] = [
  [4, "w", 0],
  [3, "h", 1],
  [2, "h", 0],
  [1.5, "q", 1],
  [1, "q", 0],
  [0.75, "8", 1],
  [0.5, "8", 0],
  [0.25, "16", 0],
];

/** Split a length into drawable pieces (tied together), e.g. 2.5 -> half + eighth. */
function pieces(beats: number): [string, number][] {
  const out: [string, number][] = [];
  let left = beats;
  for (const [b, d, dots] of DURATIONS) {
    while (left >= b - 1e-6) {
      out.push([d, dots]);
      left -= b;
    }
  }
  if (left > 0.1 || out.length === 0) out.push(["16", 0]);
  return out;
}

const isTripletValue = (beats: number) => Math.abs(beats * 4 - Math.round(beats * 4)) > 1e-6 && Math.abs(beats * 12 - Math.round(beats * 12)) < 1e-6;

/**
 * Find triplet groups in a bar: runs of notes on the triplet grid (1/3, 2/3, 1/6 ...)
 * that together fill half a beat, one, two or four beats. Returns, per note index,
 * the group it belongs to (or -1).
 */
function tripletGroups(melody: MelodyNote[]): number[] {
  const group = melody.map(() => -1);
  let g = 0;
  for (let i = 0; i < melody.length; i++) {
    if (!isTripletValue(melody[i]!.beats)) continue;
    let sum = 0;
    let j = i;
    let end = -1;
    while (j < melody.length && Math.abs(melody[j]!.beats * 12 - Math.round(melody[j]!.beats * 12)) < 1e-6 && sum < 4 + 1e-6) {
      sum += melody[j]!.beats;
      j++;
      if ([0.5, 1, 2, 4].some((span) => Math.abs(sum - span) < 1e-6)) {
        end = j;
        break;
      }
    }
    if (end < 0) continue; // an incomplete triplet: drawn approximately
    for (let k = i; k < end; k++) group[k] = g;
    g++;
    i = end - 1;
  }
  return group;
}

const ROLE_INK: Record<NoteRole, string> = {
  root: "#a87700",
  chord: "#0b8577",
  tension: "#6c3fd1",
  scale: "#4f5f74",
  avoid: "#c0392b",
  outside: "#6b7280",
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** A chord symbol waiting for its final place: where it would like to start, and how wide it is. */
interface ChordLabel {
  el: SVGTextElement;
  x: number;
  width: number;
}
const LABEL_GAP = 5;
/**
 * A line's own measurements, from its top: the staff's five lines run from 66 to 106, with
 * the chord symbols written above them and the degree of each note on a line of its own below.
 * Nothing is drawn in the top 24 units, which is where the line above may hang into this one.
 */
const STAVE_Y = 26;
export const SHEET_ROW = { chordBaseline: STAVE_Y + 12, staffTop: STAVE_Y + 40, staffBottom: STAVE_Y + 80 };
const CHORD_BASELINE = SHEET_ROW.chordBaseline;
/** The size chord symbols are set at (see .sheet-chord). */
const CHORD_SIZE = 15;
/** Bar numbers sit in the gap over the clef: under the height of the chord symbols, which start further right. */
const BAR_NUMBER_BASELINE = STAVE_Y + 21;
const CHORD_FONT_PX = 15;
const DEGREE_FONT_PX = 12.5;
const DEGREE_FONT = "Helvetica, Arial, sans-serif";
/** How tall a line of four bars is on a stage, in the units it is drawn in (before it is scaled): with the degrees under the notes, and without. */
export const STAGE_LINE = { plain: 120, degrees: 140 };
/** What a bar line and the padding inside it take, whatever the bar holds. */
const BAR_OVERHEAD = 26;
/**
 * How far below the width its notes ask for a bar can be set. On a page of four bars to a
 * line, crowding starts early; in the larger views notes can sit closer before they collide.
 */
const CLOSEST_SETTING = 0.86;
const CLOSEST_SETTING_LARGE = 0.6;

/**
 * A written bass line gets a small staff of its own under the melody's: this much is added to
 * every line of a tune that has one. Its lines are closer together and its notes smaller.
 */
const BASS_BAND = 62;
/** And this much more when degrees are shown: room under the bass staff for its notes' degrees (two staggered lines of them). */
const BASS_DEGREES = 28;
const BASS_SPACING = 8;
const BASS_GLYPH = 31;

/** A bar of a written bass line, built like the melody's. */
interface BassModel {
  notes: StaveNote[];
  ties: [StaveNote, StaveNote][];
  tuplets: Tuplet[];
  beams: Beam[];
  voice: Voice;
  first: StaveNote | null;
  last: StaveNote | null;
  tieOut: boolean;
  /** The degree of each note against its chord, to be written under the bass staff. */
  degrees: { note: StaveNote; text: string; role: NoteRole }[];
}

function bassModel(
  barIndex: number, line: MelodyNote[], barBeats: number, keySpec: string,
  /** What a note at this beat of the bar is against its chord; null when degrees are not shown. */
  degreeOf: ((beatInBar: number, midi: number) => NoteContext | null) | null,
): BassModel {
  const degrees: BassModel["degrees"] = [];
  const notes: StaveNote[] = [];
  const starts: number[] = [];
  const ties: [StaveNote, StaveNote][] = [];
  const groups = tripletGroups(line);
  const groupNotes = new Map<number, StaveNote[]>();
  let pos = 0;
  let first: StaveNote | null = null;
  let prevLast: StaveNote | null = null;
  let prevTie = false;
  line.forEach((n, i) => {
    const pitch = n.pitch ? parsePitch(n.pitch) : null;
    // A rest sits on the middle line of the bass staff.
    const keyName = pitch ? `${pitch.letter.toLowerCase()}${pitch.accidental}/${pitch.octave}` : "d/3";
    const inTriplet = groups[i]! >= 0;
    const drawn = inTriplet ? [pieces(n.beats * 1.5)[0]!] : pieces(n.beats);
    let firstPiece: StaveNote | null = null;
    let lastPiece: StaveNote | null = null;
    let piecePos = pos;
    drawn.forEach(([dur, dots], k) => {
      const sn = new StaveNote({ clef: "bass", keys: [keyName], duration: pitch ? dur : `${dur}r`, dots, auto_stem: true, glyph_font_scale: BASS_GLYPH });
      // Smaller heads on a closer staff: shorter stems to match.
      if (pitch) sn.setStemLength(28);
      if (dots) Dot.buildAndAttach([sn], { all: true });
      sn.setAttribute("id", `n${bassNoteId(barIndex, i)}-${k}`);
      if (pitch && k === 0 && degreeOf) {
        const c = degreeOf(pos, pitch.midi);
        if (c) degrees.push({ note: sn, text: c.degree, role: c.role });
      }
      if (lastPiece && pitch) ties.push([lastPiece, sn]);
      firstPiece ??= sn;
      lastPiece = sn;
      notes.push(sn);
      starts.push(piecePos);
      piecePos += inTriplet ? n.beats : (DURATIONS.find(([, d, dd]) => d === dur && dd === dots)?.[0] ?? 0.25);
      if (inTriplet) {
        sn.setStemDirection(1);
        groupNotes.set(groups[i]!, [...(groupNotes.get(groups[i]!) ?? []), sn]);
      }
    });
    if (i === 0) first = pitch ? firstPiece : null;
    if (prevTie && prevLast && pitch && firstPiece) ties.push([prevLast, firstPiece]);
    prevLast = pitch ? lastPiece : null;
    prevTie = !!n.tie;
    pos += n.beats;
  });
  const tuplets = [...groupNotes.values()].map((g) => new Tuplet(g, { num_notes: 3, notes_occupied: 2, bracketed: true, ratioed: false }));
  const voice = new Voice({ num_beats: barBeats, beat_value: 4 }).setMode(Voice.Mode.SOFT);
  voice.addTickables(notes);
  Accidental.applyAccidentals([voice], keySpec);
  // Beamed within the beat, and never across a rest, as the melody is.
  const inTuplet = new Set(tuplets.flatMap((t) => t.getNotes()));
  const beamed: StaveNote[][] = [];
  let run: StaveNote[] = [];
  let runBeat = -1;
  notes.forEach((n, k) => {
    const beamable = !n.isRest() && !inTuplet.has(n) && ["8", "16", "32"].includes(n.getDuration());
    const beat = Math.floor(starts[k]! + 1e-6);
    if (!beamable || beat !== runBeat) {
      if (run.length > 1) beamed.push(run);
      run = [];
    }
    if (beamable) run.push(n);
    runBeat = beamable ? beat : -1;
  });
  if (run.length > 1) beamed.push(run);
  const beams = [
    ...beamed.map((group) => new Beam(group, true)),
    ...tuplets.flatMap((t) => {
      const group = (t.getNotes() as StaveNote[]).filter((n) => !n.isRest());
      return group.length > 1 ? Beam.generateBeams(group, { maintain_stem_directions: true }) : [];
    }),
  ];
  return { notes, ties, tuplets, beams, voice, first, last: prevLast, tieOut: prevTie, degrees };
}

/** One bar's notes, built and measured before it is known where the bar will go. */
interface BarModel {
  notes: StaveNote[];
  /** Beat offset of each written note within the bar. */
  starts: number[];
  ties: [StaveNote, StaveNote][];
  tuplets: Tuplet[];
  beams: Beam[];
  voice: Voice | null;
  /** The bar's written bass line, if it has one. */
  bass: BassModel | null;
  formatter: Formatter | null;
  degrees: { note: StaveNote; text: string; role: NoteRole }[];
  /** The least width the notes can be set in, and the width the chord symbols want. */
  noteNeed: number;
  chordNeed: number;
  /** For a tie over the bar line: the note it would land on, and the note it would leave from. */
  first: StaveNote | null;
  last: StaveNote | null;
  tieOut: boolean;
}

/**
 * Place a bar's chord symbols between `lo` and `hi` so that none overlap:
 * each starts where it wants to if there is room, later ones are pushed right,
 * and a group that runs past the bar line is pushed back left. When the bar is
 * too narrow for all of them, they are drawn smaller.
 */
function spreadLabels(labels: ChordLabel[], lo: number, hi: number): void {
  if (!labels.length) return;
  const gaps = LABEL_GAP * (labels.length - 1);
  const total = labels.reduce((a, l) => a + l.width, 0);
  if (total + gaps > hi - lo) {
    const scale = Math.max(0.62, (hi - lo - gaps) / total);
    for (const l of labels) {
      l.width *= scale;
      l.el.style.fontSize = `${Math.round(CHORD_FONT_PX * scale * 10) / 10}px`;
    }
  }
  let right = lo - LABEL_GAP;
  for (const l of labels) {
    l.x = Math.max(l.x, right + LABEL_GAP);
    right = l.x + l.width;
  }
  let limit = hi;
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i]!;
    if (l.x + l.width > limit) l.x = Math.max(lo, limit - l.width);
    limit = l.x - LABEL_GAP;
  }
}
/**
 * Write the degree of each note of a line under the staff, the way words are set under a
 * tune: on one level line below everything drawn (the lowest stem, beam or ledger note),
 * each centred under its note. Where two would touch, the second drops to a line beneath,
 * so a run of eighth notes reads as two staggered rows rather than one smudge.
 *
 * Each label is put inside its note's own group, so it lights up and fades with the note.
 */
function placeDegrees(
  svg: SVGSVGElement,
  degrees: { x: number; text: string; role: NoteRole; note: StaveNote }[],
  /**
   * Which staff of the line these are for. Only what belongs to that staff is in the way: its own
   * notes (a bass note's id says so), and the beams and ties on its side of `split`. `floor`: the
   * labels start no higher than this (just under the staff's bottom line).
   */
  staff: { bass: boolean; split: number; floor: number },
): void {
  if (!degrees.length) return;
  let lowest = staff.floor;
  for (const g of svg.querySelectorAll<SVGGraphicsElement>("g.vf-stavenote, g.vf-beam, g.vf-stavetie")) {
    const b = g.getBBox?.();
    if (!b || !(b.width || b.height)) continue;
    const ofBass = g.classList.contains("vf-stavenote") ? g.id.startsWith("vf-nb") : b.y + b.height / 2 >= staff.split;
    if (ofBass === staff.bass) lowest = Math.max(lowest, b.y + b.height);
  }
  const top = lowest + 3;
  const tiers = [-Infinity, -Infinity, -Infinity]; // where the last label on each line ends
  for (const d of [...degrees].sort((a, b) => a.x - b.x)) {
    const t = document.createElementNS(SVG_NS, "text");
    t.setAttribute("class", "sheet-degree");
    t.setAttribute("text-anchor", "middle");
    t.setAttribute("font-family", DEGREE_FONT);
    t.setAttribute("font-weight", "700");
    t.setAttribute("font-size", String(DEGREE_FONT_PX));
    t.setAttribute("fill", ROLE_INK[d.role]);
    t.setAttribute("stroke", "none");
    t.textContent = d.text;
    // Looked up inside this line's own drawing: another copy of the sheet may be on the page
    // (the one a video is made from), with notes of the same ids.
    (svg.querySelector(`[id="vf-${d.note.getAttribute("id")}"]`) ?? svg).appendChild(t);
    const measured = t.getComputedTextLength?.() ?? 0;
    const width = measured > 0 ? measured : d.text.length * 6.6;
    const left = d.x - width / 2;
    // The first line with room; failing that, the one where it overlaps least.
    let tier = tiers.findIndex((end) => left >= end + 2.5);
    if (tier < 0) tier = tiers.indexOf(Math.min(...tiers));
    tiers[tier] = d.x + width / 2;
    t.setAttribute("x", String(Math.round(d.x * 10) / 10));
    t.setAttribute("y", String(Math.round((top + DEGREE_FONT_PX * 0.8 + tier * (DEGREE_FONT_PX + 1)) * 10) / 10));
  }
}

/** Width the page view is drawn at before being scaled to fit the screen. */
const PAGE_WIDTH = 880;
/** On phones the page is drawn narrower (bars closer together) so notes end up larger on screen. */
const PAGE_WIDTH_NARROW = 700;

/**
 * Lead-sheet notation of the melody, drawn with VexFlow. Notes get DOM ids
 * ("vf-n<bar>-<note>-<piece>") so `useSheetHighlight` can light them up while
 * playing without redrawing.
 */
export const Sheet = memo(function Sheet({ chart, contextFor, showDegrees, layout, zoom = 1, barsPerRow = 2, stageHeight = 0, onDraw, selected, onNoteTap, functions, faces }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0 });
  const [drawn, setDrawn] = useState(0);

  // Track the space we have: our own width, and the height left in the scrolling area.
  useLayoutEffect(() => {
    const el = host.current!;
    const measure = () => {
      const width = Math.floor(el.clientWidth);
      setBox((b) => (b.width === width ? b : { width }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = inner.current;
    if (!el || box.width < 100) return;
    el.innerHTML = "";
    const stage = layout === "stage";
    if (stage && stageHeight < 60) return; // not measured yet
    /** Drawn at a width of its own choosing, then scaled to the space. */
    const page = layout === "page" || stage;
    // For the reader's test bench only: sheets drawn in other hands (a hand-written music font, other chord lettering).
    const testStyle = (window as unknown as { __sheetStyle?: { musicFont?: string; chordFont?: string; chordSize?: number; chordText?: (symbol: string) => string } }).__sheetStyle;
    Flow.setMusicFont(...(testStyle?.musicFont ? [testStyle.musicFont, "Bravura"] : ["Bravura", "Gonville", "Custom"]));
    const { bars, timing } = barTimeline(chart);
    const perRow = stage ? barsPerRow : layout === "page" ? 4 : box.width - 8 < 560 ? 2 : 4;
    const beatsPerBar = chart.timeSignature.beats;
    // Four bars to a line are packed a little tighter, like a printed sheet.
    const tight = layout === "page" || (stage && perRow === 4);
    const baseHeight = tight ? (showDegrees ? STAGE_LINE.degrees : STAGE_LINE.plain) : showDegrees ? 150 : 132;
    // A tune with a written bass line has a second, small staff under every line.
    const hasBass = bars.some((b) => b.bass?.length);
    const rowHeight = baseHeight + (hasBass ? BASS_BAND + (showDegrees ? BASS_DEGREES : 0) : 0);
    const pageWidth = box.width < 560 ? PAGE_WIDTH_NARROW : PAGE_WIDTH;
    let width = layout === "page" ? pageWidth : box.width - 8;
    if (stage) {
      // Start from a comfortable size, see how many lines that fits, then size the notation
      // so that exactly that many fill the height: no line is ever cut in half.
      // (A little paper is left under the last line, for degree labels that hang below low notes:
      // less than the empty top of the line that follows, so none of that line shows.)
      const room = stageHeight - 10;
      const comfortable = perRow === 4 ? (box.width - 8) / pageWidth : 1.12;
      const lines = Math.max(1, Math.round(room / (rowHeight * comfortable)));
      const scale = Math.min(1.7, Math.max(0.45, room / (lines * rowHeight)));
      width = Math.round((box.width - 8) / scale);
    }
    const key = parseKey(chart.key);
    const keySpec = key?.signature ?? "C";
    const keyExtra = key ? Math.abs(key.accidentals) * 11 : 0;

    /** Where each bar's chords start in the list of all the chart's chords. */
    const firstChord: number[] = [];
    bars.reduce((count, bar, i) => ((firstChord[i] = count), count + bar.chords.length), 0);

    const sectionStarts = new Map<number, string>();
    {
      let i = 0;
      for (const s of chart.sections) {
        if (s.label) sectionStarts.set(i + (s.bars[0]?.pickup ? 1 : 0), s.label);
        i += s.bars.length;
      }
    }

    // Build every bar's notes first, and measure them: the width a bar gets, and how many
    // bars share a line, depend on what is in it.
    const models: BarModel[] = bars.map((bar: Bar, barIndex) => {
      const m: BarModel = { notes: [], starts: [], ties: [], tuplets: [], beams: [], voice: null, bass: null, formatter: null, degrees: [], noteNeed: 0, chordNeed: 0, first: null, last: null, tieOut: false };
      const melody = bar.melody ?? [];
      const barBeats = timing[barIndex]!.beats;
      m.chordNeed = bar.chords.reduce((a, c) => a + (bar.pickup && c.symbol === "N.C." ? 0 : prettySymbol(c.symbol).length * 8.5 + LABEL_GAP), 0);

      if (melody.length === 0) {
        if (!bar.pickup) {
          // An empty bar's rest can be tapped like any note, to write something there.
          const rest = new StaveNote({ keys: ["b/4"], duration: "wr", align_center: true });
          rest.setAttribute("id", `n${melodyNoteId(barIndex, 0)}-0`);
          m.notes.push(rest);
          m.starts.push(0);
        }
      } else {
        const groups = tripletGroups(melody);
        const groupNotes = new Map<number, StaveNote[]>();
        let pos = 0;
        let prevLast: StaveNote | null = null;
        let prevTie = false;
        melody.forEach((n, i) => {
          const pitch = n.pitch ? parsePitch(n.pitch) : null;
          const keyName = pitch ? `${pitch.letter.toLowerCase()}${pitch.accidental}/${pitch.octave}` : "b/4";
          const inTriplet = groups[i]! >= 0;
          // Inside a triplet a note is written as 3/2 of its sounding length (1/3 beat -> an eighth).
          const drawn = inTriplet ? [pieces(n.beats * 1.5)[0]!] : pieces(n.beats);
          let firstPiece: StaveNote | null = null;
          let lastPiece: StaveNote | null = null;
          let piecePos = pos;
          drawn.forEach(([dur, dots], k) => {
            const sn = new StaveNote({ keys: [keyName], duration: pitch ? dur : `${dur}r`, dots, auto_stem: true });
            if (dots) Dot.buildAndAttach([sn], { all: true });
            sn.setAttribute("id", `n${melodyNoteId(barIndex, i)}-${k}`);
            if (pitch && k === 0 && showDegrees) {
              const c = contextFor(barIndex, pos, pitch.midi);
              if (c) m.degrees.push({ note: sn, text: c.degree, role: c.role });
            }
            if (lastPiece && pitch) m.ties.push([lastPiece, sn]);
            firstPiece ??= sn;
            lastPiece = sn;
            m.notes.push(sn);
            m.starts.push(piecePos);
            piecePos += inTriplet ? n.beats : (DURATIONS.find(([, d, dd]) => d === dur && dd === dots)?.[0] ?? 0.25);
            if (inTriplet) {
              // Stems up, so the beam and the "3" sit above the staff.
              sn.setStemDirection(1);
              groupNotes.set(groups[i]!, [...(groupNotes.get(groups[i]!) ?? []), sn]);
            }
          });
          if (i === 0) m.first = pitch ? firstPiece : null;
          if (prevTie && prevLast && pitch && firstPiece) m.ties.push([prevLast, firstPiece]);
          prevLast = pitch ? lastPiece : null;
          prevTie = !!n.tie;
          pos += n.beats;
        });
        m.last = prevLast;
        m.tieOut = prevTie;
        for (const g of groupNotes.values()) m.tuplets.push(new Tuplet(g, { num_notes: 3, notes_occupied: 2, bracketed: true, ratioed: false }));
      }

      if (m.notes.length) {
        const voice = new Voice({ num_beats: barBeats, beat_value: 4 }).setMode(Voice.Mode.SOFT);
        voice.addTickables(m.notes);
        // Accidentals follow the key signature: only notes outside the key (and naturals) are marked.
        Accidental.applyAccidentals([voice], keySpec);
        const inTuplet = new Set(m.tuplets.flatMap((t) => t.getNotes()));
        // Beams join the notes of one beat that follow each other directly. A rest ends a beam:
        // two eighth notes with a rest between them each keep their flag, and nothing is drawn
        // through the rest.
        const beamed: StaveNote[][] = [];
        let run: StaveNote[] = [];
        let runBeat = -1;
        m.notes.forEach((n, k) => {
          const beamable = !n.isRest() && !inTuplet.has(n) && ["8", "16", "32"].includes(n.getDuration());
          const beat = Math.floor(m.starts[k]! + 1e-6);
          if (!beamable || beat !== runBeat) {
            if (run.length > 1) beamed.push(run);
            run = [];
          }
          if (beamable) run.push(n);
          runBeat = beamable ? beat : -1;
        });
        if (run.length > 1) beamed.push(run);
        m.beams = [
          ...beamed.map((group) => new Beam(group, true)),
          ...m.tuplets.flatMap((t) => {
            const group = (t.getNotes() as StaveNote[]).filter((n) => !n.isRest());
            return group.length > 1 ? Beam.generateBeams(group, { maintain_stem_directions: true }) : [];
          }),
        ];
        m.voice = voice;
      }
      if (bar.bass?.length) {
        m.bass = bassModel(barIndex, bar.bass, barBeats, keySpec, showDegrees ? (beatInBar, midi) => contextFor(barIndex, beatInBar, midi, true) : null);
      }
      // The two staves are set together, so that notes sounding together stand one above the other.
      const voices = [m.voice, m.bass?.voice].filter((v): v is Voice => !!v);
      if (voices.length) {
        m.formatter = new Formatter();
        for (const v of voices) m.formatter.joinVoices([v]);
        m.noteNeed = m.formatter.preCalculateMinTotalWidth(voices);
      }
      return m;
    });

    // The least a bar can be given: its notes at their closest setting, or its chord symbols, whichever is wider.
    const closest = tight ? CLOSEST_SETTING : CLOSEST_SETTING_LARGE;
    const notesOf = (bi: number) => models[bi]!.noteNeed * closest + BAR_OVERHEAD;
    const leastOf = (bi: number) => Math.max(notesOf(bi), models[bi]!.chordNeed + 14, bars[bi]!.pickup ? 34 : 46);
    const leadOf = (rowIndex: number) => 34 + keyExtra + (rowIndex === 0 ? 26 : 0); // clef, key signature, time signature

    // Lines of bars. A pickup rides in front of the first line so the form stays aligned.
    // `share` is how much of the width the line takes: a last line that is short of bars stays short.
    const first = bars[0]?.pickup ? 1 : 0;
    const rows: { bars: number[]; share: number }[] = [];
    // On a narrow follow view the pickup takes a bar's place in the first row, to keep notes readable.
    const firstRowBars = first && perRow <= 2 ? perRow - 1 : perRow;
    for (let i = first; i < bars.length; ) {
      const n = i === first ? firstRowBars : perRow;
      const group = Array.from({ length: Math.min(n, bars.length - i) }, (_, k) => i + k);
      const withPickup = i === first && first ? [0, ...group] : group;
      // A line holds its bars only if they fit. Where the notes would be set too close (four
      // bars solid with eighth notes; in the larger views, bars of sixteenths) it is cut in two.
      const room = width - 2 - leadOf(rows.length);
      const crowded = withPickup.reduce((a, bi) => a + notesOf(bi), 0) > room;
      if (crowded && group.length > 1) {
        const half = Math.ceil(group.length / 2);
        rows.push({ bars: i === first && first ? [0, ...group.slice(0, half)] : group.slice(0, half), share: 1 });
        rows.push({ bars: group.slice(half), share: 1 });
      } else {
        rows.push({ bars: withPickup, share: Math.min(1, group.length / n) });
      }
      i += n;
    }
    if (rows.length === 0 && first) rows.push({ bars: [0], share: 0.4 });

    rows.forEach(({ bars: row, share }, rowIndex) => {
      const rowDiv = document.createElement("div");
      rowDiv.className = "sheet-row";
      el.appendChild(rowDiv);
      const renderer = new Renderer(rowDiv, Renderer.Backends.SVG);
      renderer.resize(width, rowHeight);
      const ctx = renderer.getContext();
      const svg = rowDiv.querySelector("svg")!;

      // Each bar's width: first what it needs at the least, then the room left over, half of it
      // shared evenly and half in proportion to what the bars hold. A bar of eighth notes is
      // then not as cramped as the bar of one long note beside it is empty.
      const lead = leadOf(rowIndex);
      const room = (width - 2 - lead) * share;
      const least = row.map(leastOf);
      const leastSum = least.reduce((a, b) => a + b, 0);
      const spare = room - leastSum;
      const widths = least.map((w) => (spare <= 0 ? (room * w) / leastSum : w + spare * (0.5 / row.length + (0.5 * w) / leastSum)));
      let x = 1;
      const rowLabels: ChordLabel[] = [];
      const rowDegrees: { x: number; text: string; role: NoteRole; note: StaveNote }[] = [];
      const rowBassDegrees: typeof rowDegrees = [];
      let bassBottom = baseHeight + 46;

      row.forEach((barIndex, j) => {
        const bar: Bar = bars[barIndex]!;
        const m = models[barIndex]!;
        const w = widths[j]! + (j === 0 ? lead : 0);
        const stave = new Stave(x, STAVE_Y, w);
        if (j === 0) {
          stave.addClef("treble");
          if (key && key.accidentals !== 0) stave.addKeySignature(keySpec);
        }
        if (rowIndex === 0 && j === 0) stave.addTimeSignature(`${chart.timeSignature.beats}/${chart.timeSignature.unit}`);
        stave.setContext(ctx).draw();

        // The number of the bar each line starts on, small, over the clef: enough to find your line by.
        if (j === 0 && timing[barIndex]!.number > 0) {
          const n = document.createElementNS(SVG_NS, "text");
          n.setAttribute("x", String(x + 1));
          n.setAttribute("y", String(BAR_NUMBER_BASELINE));
          n.setAttribute("class", "sheet-barnum");
          n.textContent = String(timing[barIndex]!.number);
          svg.appendChild(n);
        }

        // Background for the "current bar" highlight, behind everything. It reaches a little
        // below the line, to take in the degrees written under low notes.
        const bg = document.createElementNS(SVG_NS, "rect");
        bg.setAttribute("x", String(stave.getNoteStartX() - 4));
        bg.setAttribute("y", "3");
        bg.setAttribute("width", String(x + w - stave.getNoteStartX() + 4));
        bg.setAttribute("height", String(rowHeight + 2));
        bg.setAttribute("rx", "6");
        bg.setAttribute("class", "sheet-bar");
        bg.setAttribute("id", `sheet-bar-${barIndex}`);
        svg.insertBefore(bg, svg.firstChild);

        // The bass staff: small, close under the melody's, joined to it at the start of the line.
        let low: Stave | null = null;
        if (hasBass) {
          low = new Stave(x, baseHeight - 18, w, { spacing_between_lines_px: BASS_SPACING });
          if (j === 0) {
            low.addClef("bass", "small");
            if (key && key.accidentals !== 0) low.addKeySignature(keySpec);
          }
          low.setContext(ctx).draw();
          low.setNoteStartX(stave.getNoteStartX());
          bassBottom = low.getYForLine(4);
          if (j === 0) new StaveConnector(stave, low).setType("singleLeft").setContext(ctx).draw();
        }

        const { notes, starts, tuplets } = m;
        const melody = bar.melody ?? [];
        const barBeats = timing[barIndex]!.beats;

        const voices = [m.voice, m.bass?.voice].filter((v): v is Voice => !!v);
        if (m.formatter && voices.length) m.formatter.formatToStave(voices, stave);
        if (m.bass && low) {
          m.bass.voice.draw(ctx, low);
          m.bass.beams.forEach((b) => b.setContext(ctx).draw());
          m.bass.tuplets.forEach((t) => t.setContext(ctx).draw());
          const ties = [...m.bass.ties];
          const before = j > 0 ? models[row[j - 1]!]!.bass : null;
          if (before?.tieOut && before.last && m.bass.first) ties.unshift([before.last, m.bass.first]);
          ties.forEach(([a, b]) => new StaveTie({ first_note: a, last_note: b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw());
          for (const d of m.bass.degrees) rowBassDegrees.push({ ...d, x: (d.note.getNoteHeadBeginX() + d.note.getNoteHeadEndX()) / 2 });
        }
        if (m.voice && m.formatter) {
          m.voice.draw(ctx, stave);
          m.beams.forEach((b) => b.setContext(ctx).draw());
          tuplets.forEach((t) => t.setContext(ctx).draw());
          const ties = [...m.ties];
          // A tie over the bar line, from the bar before on this line. (Ties don't cross lines.)
          const before = j > 0 ? models[row[j - 1]!]! : null;
          if (before?.tieOut && before.last && m.first) ties.unshift([before.last, m.first]);
          ties.forEach(([a, b]) =>
            new StaveTie({ first_note: a, last_note: b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw(),
          );
          for (const d of m.degrees) rowDegrees.push({ ...d, x: (d.note.getNoteHeadBeginX() + d.note.getNoteHeadEndX()) / 2 });
        }

        // Chord symbols above the staff. A chord that starts with a note sits over that note;
        // one that changes under a held note sits part-way to the next note, by time.
        const labels: ChordLabel[] = [];
        let beat = 0;
        bar.chords.forEach((c, ci) => {
          if (bar.pickup && c.symbol === "N.C.") return;
          const from = stave.getNoteStartX();
          let cx = from + 2 + (beat / barBeats) * (stave.getNoteEndX() - from);
          if (melody.length) {
            const at = starts.findIndex((st) => Math.abs(st - beat) < 1e-6);
            if (at >= 0) cx = notes[at]!.getAbsoluteX() - 4;
            else {
              let held = -1;
              starts.forEach((st, k) => {
                if (st <= beat) held = k;
              });
              const x0 = held >= 0 ? notes[held]!.getAbsoluteX() : from;
              const b0 = held >= 0 ? starts[held]! : 0;
              const x1 = held + 1 < notes.length ? notes[held + 1]!.getAbsoluteX() : x + w;
              const b1 = held + 1 < notes.length ? starts[held + 1]! : barBeats;
              cx = x0 + ((beat - b0) / Math.max(1e-6, b1 - b0)) * (x1 - x0) - 4;
            }
          }
          const t = document.createElementNS(SVG_NS, "text");
          t.setAttribute("y", String(CHORD_BASELINE)); // just above its own staff, clear of the row above
          t.setAttribute("class", "sheet-chord");
          // A tonic and a dominant are set in a face of their own. (Set on the element itself, so it
          // outranks the stylesheet and goes with the line when the line is copied for a video.)
          const face = faceFor(faces, functions?.[firstChord[barIndex]! + ci]);
          if (face) {
            t.style.fontFamily = face.family;
            t.style.fontWeight = String(face.weight);
            t.style.fontStyle = face.italic ? "italic" : "normal";
            t.style.fontSize = `${Math.round(CHORD_SIZE * face.size * 10) / 10}px`;
          }
          t.textContent = testStyle?.chordText ? testStyle.chordText(c.symbol) : prettySymbol(c.symbol);
          if (testStyle?.chordFont) t.style.fontFamily = testStyle.chordFont;
          if (testStyle?.chordSize) t.style.fontSize = `${CHORD_SIZE * testStyle.chordSize}px`;
          svg.appendChild(t);
          const measured = t.getComputedTextLength?.() ?? 0;
          labels.push({ el: t, x: cx, width: measured > 0 ? measured : t.textContent.length * 8.5 });
          beat += c.beats;
        });
        // Stop short of the bar line, so it stays clear which bar a symbol belongs to.
        spreadLabels(labels, stave.getNoteStartX() - 6, x + w - 8);
        // A triplet's "3" sits above its beam, and over high notes that is where the chord symbols are.
        // Lift this bar's symbols clear of it rather than let the two run together ("Aø7" + "3").
        let baseline = CHORD_BASELINE;
        for (const t of tuplets) {
          const at = t as unknown as { x_pos: number; y_pos: number; width: number };
          const centre = at.x_pos + at.width / 2;
          const reaches = at.y_pos - 9 < CHORD_BASELINE + 5;
          if (reaches && labels.some((l) => l.x < centre + 12 && l.x + l.width > centre - 12)) baseline = Math.min(baseline, at.y_pos - 11);
        }
        if (baseline < CHORD_BASELINE) for (const l of labels) l.el.setAttribute("y", String(Math.max(12, Math.round(baseline))));
        rowLabels.push(...labels);

        const label = sectionStarts.get(barIndex);
        if (label) {
          const t = document.createElementNS(SVG_NS, "text");
          t.setAttribute("x", String(x + 2));
          t.setAttribute("y", "17");
          t.setAttribute("class", "sheet-section");
          t.textContent = label;
          svg.appendChild(t);
        }
        x += w;
      });

      // A bar too crowded to hold its own symbols spills over; keep even those apart.
      let right = -Infinity;
      for (const l of rowLabels) {
        l.x = Math.max(l.x, right + LABEL_GAP);
        right = l.x + l.width;
        l.el.setAttribute("x", String(Math.round(l.x * 10) / 10));
      }

      const split = hasBass ? baseHeight - 6 : Infinity;
      placeDegrees(svg, rowDegrees, { bass: false, split, floor: SHEET_ROW.staffBottom + 6 });
      // The bass's degrees, under its own staff, in the same way.
      placeDegrees(svg, rowBassDegrees, { bass: true, split, floor: bassBottom + 6 });
    });

    // Page view: the page fills the screen's width (times the reader's zoom) and scrolls.
    const totalHeight = rows.length * rowHeight;
    if (page) {
      const scale = ((box.width - 8) / width) * (stage ? 1 : zoom);
      el.style.width = `${width}px`;
      el.style.height = `${totalHeight}px`;
      el.style.transform = `scale(${scale})`;
      el.style.transformOrigin = "0 0";
      // The scaled page still occupies its unscaled box in layout; trim the excess.
      el.style.marginRight = `${Math.round(width * scale - width)}px`;
      el.style.marginBottom = `${Math.round(totalHeight * scale - totalHeight)}px`;
    } else {
      for (const p of ["width", "height", "transform", "marginRight", "marginBottom"] as const) el.style[p] = "";
    }
    onDraw?.();
    setDrawn((n) => n + 1);
  }, [chart, box, showDegrees, contextFor, layout, zoom, barsPerRow, stageHeight, onDraw, functions, faces]);

  // Mark the note being edited and bring it into view.
  const selectedId = selected ? melodyNoteId(selected.bar, selected.note) : null;
  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    el.querySelectorAll("g.selected").forEach((g) => g.classList.remove("selected"));
    if (!selectedId) return;
    const marks = el.querySelectorAll(`g[id^="vf-n${selectedId}-"]`);
    marks.forEach((g) => g.classList.add("selected"));
    const first = marks[0];
    if (!first) return;
    const r = first.getBoundingClientRect();
    const scroller = host.current?.closest<HTMLElement>(".scroll");
    if (scroller) {
      const c = scroller.getBoundingClientRect();
      if (r.top < c.top + 24 || r.bottom > c.bottom - 24) {
        scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + (r.top - c.top) - c.height / 2), behavior: "smooth" });
      }
    }
    const page = host.current;
    if (page && page.scrollWidth > page.clientWidth + 2) {
      const c = page.getBoundingClientRect();
      if (r.left < c.left + 16 || r.right > c.right - 16) {
        page.scrollTo({ left: Math.max(0, page.scrollLeft + (r.left - c.left) - c.width / 2), behavior: "smooth" });
      }
    }
  }, [selectedId, drawn]);

  // A tap picks the nearest note, so small notes on a phone don't need a precise finger.
  const onClick = (e: React.MouseEvent) => {
    const el = inner.current;
    if (!onNoteTap || !el) return;
    let best: { distance: number; id: string } | null = null;
    for (const g of el.querySelectorAll<SVGGElement>('g.vf-stavenote[id^="vf-n"]:not([id^="vf-nb"])')) {
      const r = (g.querySelector(".vf-notehead") ?? g).getBoundingClientRect();
      // Sideways distance counts in full, up-and-down only half: a tap on a stem still means that note.
      const distance = Math.hypot(e.clientX - (r.left + r.width / 2), (e.clientY - (r.top + r.height / 2)) / 2);
      if (!best || distance < best.distance) best = { distance, id: g.id };
    }
    const m = best && best.distance <= 30 ? /^vf-n(\d+)-(\d+)-/.exec(best.id) : null;
    if (m) onNoteTap({ bar: Number(m[1]), note: Number(m[2]) });
  };

  return (
    <div className={`notation ${layout} ${onNoteTap ? "tappable" : ""}`} ref={host} onClick={onClick}>
      <div className="notation-inner" ref={inner} />
    </div>
  );
});

/**
 * Light up the playing note(s) and bar without redrawing, and keep the current
 * row in view. Earlier notes of the same row are marked "past" (karaoke style).
 */
export function useSheetHighlight(
  container: React.RefObject<HTMLElement | null>,
  ids: string[] | null,
  bar: number,
  follow: boolean,
  /** Changes whenever the sheet is redrawn (its elements are new and need their highlights back). */
  drawn: number,
  /** Where the playing line is kept: the middle of the view, or this many lines down from its top
   *  (the lines to come below it). */
  align: "center" | number = "center",
  /** The notes of a written bass line sounding now. */
  bassIds: string[] | null = null,
) {
  const lastRow = useRef<Element | null>(null);

  useEffect(() => {
    const root = container.current;
    if (!root) return;
    root.querySelectorAll(".sheet-bar.playing").forEach((e) => e.classList.remove("playing"));
    if (bar >= 0) root.querySelector(`#sheet-bar-${bar}`)?.classList.add("playing");

    const row = bar >= 0 ? root.querySelector(`#sheet-bar-${bar}`)?.closest(".sheet-row") ?? null : null;
    if (follow && row && row !== lastRow.current) {
      // Scroll only our own container (scrollIntoView could also move the page hosting the app).
      const r = row.getBoundingClientRect();
      const c = root.getBoundingClientRect();
      const top = root.scrollTop + (r.top - c.top) - (align === "center" ? Math.max(0, (c.height - r.height) / 2) : align * r.height);
      root.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
    // Zoomed-in page: keep the playing bar in view sideways too.
    const barEl = bar >= 0 ? root.querySelector(`#sheet-bar-${bar}`) : null;
    const page = barEl?.closest<HTMLElement>(".notation.page");
    if (follow && barEl && page && page.scrollWidth > page.clientWidth + 2) {
      const r = barEl.getBoundingClientRect();
      const c = page.getBoundingClientRect();
      if (r.left < c.left + 4 || r.right > c.right - 4) {
        page.scrollTo({ left: Math.max(0, page.scrollLeft + (r.left - c.left) - 24), behavior: "smooth" });
      }
    }
    lastRow.current = row;
  }, [container, bar, follow, drawn, align]);

  // The last note that sounded: how far the tune has got while nothing is sounding.
  const reached = useRef<{ bar: number; note: number } | null>(null);
  const reachedLow = useRef<{ bar: number; note: number } | null>(null);

  useEffect(() => {
    const root = container.current;
    if (!root) return;
    root.querySelectorAll("g.now").forEach((e) => e.classList.remove("now"));
    let first: Element | null = null;
    for (const id of ids ?? []) {
      root.querySelectorAll(`g[id^="vf-n${id}-"]`).forEach((g) => {
        g.classList.add("now");
        first ??= g;
      });
    }
    if (bar < 0) reached.current = null;
    else if (ids?.length) {
      const [b, n] = ids[ids.length - 1]!.split("-").map(Number);
      reached.current = { bar: b!, note: n! };
    }
    // The written bass line is followed in the same way, on its own staff.
    for (const id of bassIds ?? []) root.querySelectorAll(`g[id^="vf-n${id}-"]`).forEach((g) => g.classList.add("now"));
    if (bar < 0) reachedLow.current = null;
    else if (bassIds?.length) {
      const [b, n] = bassIds[bassIds.length - 1]!.slice(1).split("-").map(Number);
      reachedLow.current = { bar: b!, note: n! };
    }

    // Karaoke: dim what has already been sung on this line. It stays dimmed through rests and
    // the gaps between notes; only the note sounding now is lit.
    const playing = (first as Element | null) ?? (bar >= 0 ? root.querySelector(`#sheet-bar-${bar}`) : null);
    const row = playing?.closest(".sheet-row") ?? null;
    const at = reached.current;
    const past = new Set<Element>();
    const low = reachedLow.current;
    if (row) {
      for (const g of row.querySelectorAll("g.vf-stavenote")) {
        if (g.classList.contains("now")) continue;
        const bassNote = /^vf-nb(\d+)-(\d+)-/.exec(g.id);
        if (bassNote) {
          const b = Number(bassNote[1]);
          if (b < bar || (low !== null && low.bar === b && b <= bar && Number(bassNote[2]) <= low.note)) past.add(g);
          continue;
        }
        if (first) {
          if (g.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) past.add(g);
          continue;
        }
        const m = /^vf-n(\d+)-(\d+)-/.exec(g.id);
        if (!m) continue;
        const b = Number(m[1]);
        // Nothing sounding: every bar before the one being played, and this bar up to the note that just ended.
        if (b < bar || (at !== null && at.bar === b && b <= bar && Number(m[2]) <= at.note)) past.add(g);
      }
    }
    root.querySelectorAll("g.past").forEach((g) => !past.has(g) && g.classList.remove("past"));
    past.forEach((g) => g.classList.add("past"));
  }, [container, ids, bassIds, bar, drawn]);
}
