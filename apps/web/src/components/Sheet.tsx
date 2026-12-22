import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Accidental,
  Annotation,
  AnnotationVerticalJustify,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Tuplet,
  Voice,
} from "vexflow";
import { barTimeline, melodyNoteId, parseKey, parsePitch, type Bar, type Chart, type MelodyNote, type NoteRef, type NoteRole } from "@jcp/core";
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
  /** Degree/role of a melody pitch against the chord sounding at that beat. */
  contextFor: (barIndex: number, beatInBar: number, midi: number) => NoteContext | null;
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
  outside: "#8a8f99",
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** A chord symbol waiting for its final place: where it would like to start, and how wide it is. */
interface ChordLabel {
  el: SVGTextElement;
  x: number;
  width: number;
}
const LABEL_GAP = 5;
/** Where chord symbols are written, in a line's own units from its top. */
const CHORD_BASELINE = 46;
const CHORD_FONT_PX = 15;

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
/** Width the page view is drawn at before being scaled to fit the screen. */
const PAGE_WIDTH = 880;
/** On phones the page is drawn narrower (bars closer together) so notes end up larger on screen. */
const PAGE_WIDTH_NARROW = 700;

/**
 * Lead-sheet notation of the melody, drawn with VexFlow. Notes get DOM ids
 * ("vf-n<bar>-<note>-<piece>") so `useSheetHighlight` can light them up while
 * playing without redrawing.
 */
export const Sheet = memo(function Sheet({ chart, contextFor, showDegrees, layout, zoom = 1, barsPerRow = 2, stageHeight = 0, onDraw, selected, onNoteTap }: Props) {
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
    const { bars, timing } = barTimeline(chart);
    const perRow = stage ? barsPerRow : layout === "page" ? 4 : box.width - 8 < 560 ? 2 : 4;
    const beatsPerBar = chart.timeSignature.beats;
    // Four bars to a line are packed a little tighter, like a printed sheet.
    const tight = layout === "page" || (stage && perRow === 4);
    const rowHeight = tight ? (showDegrees ? 140 : 120) : showDegrees ? 150 : 132;
    const pageWidth = box.width < 560 ? PAGE_WIDTH_NARROW : PAGE_WIDTH;
    let width = layout === "page" ? pageWidth : box.width - 8;
    if (stage) {
      // Start from a comfortable size, see how many lines that fits, then size the notation
      // so that exactly that many fill the height: no line is ever cut in half.
      // (A little paper is left under the last line, for degree labels that hang below low notes.)
      const room = stageHeight - 12;
      const comfortable = perRow === 4 ? (box.width - 8) / pageWidth : 1.12;
      const lines = Math.max(1, Math.round(room / (rowHeight * comfortable)));
      const scale = Math.min(1.7, Math.max(0.45, room / (lines * rowHeight)));
      width = Math.round((box.width - 8) / scale);
    }
    const key = parseKey(chart.key);
    const keySpec = key?.signature ?? "C";
    const keyExtra = key ? Math.abs(key.accidentals) * 11 : 0;

    const sectionStarts = new Map<number, string>();
    {
      let i = 0;
      for (const s of chart.sections) {
        if (s.label) sectionStarts.set(i + (s.bars[0]?.pickup ? 1 : 0), s.label);
        i += s.bars.length;
      }
    }

    // Rows of bar indices. A pickup rides in front of the first row so the form stays aligned.
    const first = bars[0]?.pickup ? 1 : 0;
    const rows: number[][] = [];
    // On a narrow follow view the pickup takes a bar's place in the first row, to keep notes readable.
    const firstRowBars = first && perRow <= 2 ? perRow - 1 : perRow;
    for (let i = first; i < bars.length; ) {
      const n = i === first ? firstRowBars : perRow;
      const row = Array.from({ length: Math.min(n, bars.length - i) }, (_, k) => i + k);
      if (i === first && first) row.unshift(0);
      rows.push(row);
      i += n;
    }
    if (rows.length === 0 && first) rows.push([0]);

    let prevLast: StaveNote | null = null; // for ties across bar lines
    let prevTie = false;

    rows.forEach((row, rowIndex) => {
      const rowDiv = document.createElement("div");
      rowDiv.className = "sheet-row";
      el.appendChild(rowDiv);
      const renderer = new Renderer(rowDiv, Renderer.Backends.SVG);
      renderer.resize(width, rowHeight);
      const ctx = renderer.getContext();
      const svg = rowDiv.querySelector("svg")!;

      // Width units: a full bar is 1, a pickup is narrower.
      const unitOf = (bi: number) => (bars[bi]!.pickup ? (perRow <= 2 ? 0.45 : 0.25) + 0.5 * (timing[bi]!.beats / beatsPerBar) : 1);
      const lead = 34 + keyExtra + (rowIndex === 0 ? 26 : 0); // clef, key signature, time signature
      const rowUnits = row.reduce((a, bi) => a + unitOf(bi), 0);
      const units = row.includes(0) && first ? rowUnits : Math.max(perRow, rowUnits);
      const unitWidth = (width - 2 - lead) / units;
      let x = 1;
      prevLast = null; // ties don't cross rows
      prevTie = false;
      const rowLabels: ChordLabel[] = [];

      row.forEach((barIndex, j) => {
        const bar: Bar = bars[barIndex]!;
        const w = unitWidth * unitOf(barIndex) + (j === 0 ? lead : 0);
        const stave = new Stave(x, 34, w);
        if (j === 0) {
          stave.addClef("treble");
          if (key && key.accidentals !== 0) stave.addKeySignature(keySpec);
        }
        if (rowIndex === 0 && j === 0) stave.addTimeSignature(`${chart.timeSignature.beats}/${chart.timeSignature.unit}`);
        stave.setContext(ctx).draw();

        // Background for the "current bar" highlight, behind everything.
        const bg = document.createElementNS(SVG_NS, "rect");
        bg.setAttribute("x", String(stave.getNoteStartX() - 4));
        bg.setAttribute("y", "4");
        bg.setAttribute("width", String(x + w - stave.getNoteStartX() + 4));
        bg.setAttribute("height", String(rowHeight - 8));
        bg.setAttribute("rx", "6");
        bg.setAttribute("class", "sheet-bar");
        bg.setAttribute("id", `sheet-bar-${barIndex}`);
        svg.insertBefore(bg, svg.firstChild);

        const notes: StaveNote[] = [];
        const starts: number[] = []; // beat offset of each StaveNote within the bar
        const ties: [StaveNote, StaveNote][] = [];
        const tuplets: Tuplet[] = [];
        const melody = bar.melody ?? [];
        const barBeats = timing[barIndex]!.beats;

        if (melody.length === 0) {
          if (!bar.pickup) {
            // An empty bar's rest can be tapped like any note, to write something there.
            const rest = new StaveNote({ keys: ["b/4"], duration: "wr", align_center: true });
            rest.setAttribute("id", `n${melodyNoteId(barIndex, 0)}-0`);
            notes.push(rest);
            starts.push(0);
          }
          prevLast = null;
          prevTie = false;
        } else {
          const groups = tripletGroups(melody);
          const groupNotes = new Map<number, StaveNote[]>();
          let pos = 0;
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
                if (c) {
                  const a = new Annotation(c.degree)
                    .setVerticalJustification(AnnotationVerticalJustify.BOTTOM)
                    .setFont("Helvetica, Arial, sans-serif", 11, "bold");
                  a.setStyle({ fillStyle: ROLE_INK[c.role], strokeStyle: ROLE_INK[c.role] });
                  sn.addModifier(a, 0);
                }
              }
              if (lastPiece && pitch) ties.push([lastPiece, sn]);
              firstPiece ??= sn;
              lastPiece = sn;
              notes.push(sn);
              starts.push(piecePos);
              piecePos += inTriplet ? n.beats : (DURATIONS.find(([, d, dd]) => d === dur && dd === dots)?.[0] ?? 0.25);
              if (inTriplet) {
                // Stems up, so the beam and the "3" sit above and the degree labels stay clear below.
                sn.setStemDirection(1);
                groupNotes.set(groups[i]!, [...(groupNotes.get(groups[i]!) ?? []), sn]);
              }
            });
            // Tie from the previous written note (including across the bar line).
            if (prevTie && prevLast && pitch && firstPiece) ties.push([prevLast, firstPiece]);
            prevLast = pitch ? lastPiece : null;
            prevTie = !!n.tie;
            pos += n.beats;
          });
          for (const g of groupNotes.values()) tuplets.push(new Tuplet(g, { num_notes: 3, notes_occupied: 2, bracketed: true, ratioed: false }));
        }

        if (notes.length) {
          const voice = new Voice({ num_beats: barBeats, beat_value: 4 }).setMode(Voice.Mode.SOFT);
          voice.addTickables(notes);
          // Accidentals follow the key signature: only notes outside the key (and naturals) are marked.
          Accidental.applyAccidentals([voice], keySpec);
          const inTuplet = new Set(tuplets.flatMap((t) => t.getNotes()));
          const beams = [
            ...Beam.generateBeams(notes.filter((n) => !n.isRest() && !inTuplet.has(n)), { beam_rests: false }),
            ...tuplets.flatMap((t) => {
              const group = (t.getNotes() as StaveNote[]).filter((n) => !n.isRest());
              return group.length > 1 ? Beam.generateBeams(group, { maintain_stem_directions: true }) : [];
            }),
          ];
          new Formatter().joinVoices([voice]).formatToStave([voice], stave);
          voice.draw(ctx, stave);
          beams.forEach((b) => b.setContext(ctx).draw());
          tuplets.forEach((t) => t.setContext(ctx).draw());
          ties.forEach(([a, b]) =>
            new StaveTie({ first_note: a, last_note: b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw(),
          );
        }

        // Chord symbols above the staff. A chord that starts with a note sits over that note;
        // one that changes under a held note sits part-way to the next note, by time.
        const labels: ChordLabel[] = [];
        let beat = 0;
        bar.chords.forEach((c) => {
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
          t.textContent = prettySymbol(c.symbol);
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
        if (baseline < CHORD_BASELINE) for (const l of labels) l.el.setAttribute("y", String(Math.max(20, Math.round(baseline))));
        rowLabels.push(...labels);

        const label = sectionStarts.get(barIndex);
        if (label) {
          const t = document.createElementNS(SVG_NS, "text");
          t.setAttribute("x", String(x + 2));
          t.setAttribute("y", "28");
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
  }, [chart, box, showDegrees, contextFor, layout, zoom, barsPerRow, stageHeight, onDraw]);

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
    for (const g of el.querySelectorAll<SVGGElement>('g.vf-stavenote[id^="vf-n"]')) {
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

  useEffect(() => {
    const root = container.current;
    if (!root) return;
    root.querySelectorAll("g.now").forEach((e) => e.classList.remove("now"));
    root.querySelectorAll("g.past").forEach((e) => e.classList.remove("past"));
    if (!ids?.length) return;
    let first: Element | null = null;
    for (const id of ids) {
      root.querySelectorAll(`g[id^="vf-n${id}-"]`).forEach((g) => {
        g.classList.add("now");
        first ??= g;
      });
    }
    // Karaoke: dim what's already been sung in this row.
    const row = (first as Element | null)?.closest(".sheet-row");
    if (row && first) {
      for (const g of row.querySelectorAll("g.vf-stavenote")) {
        if (g === first) break;
        if (!g.classList.contains("now")) g.classList.add("past");
      }
    }
  }, [container, ids, drawn]);
}
