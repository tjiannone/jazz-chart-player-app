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
import { barTimeline, melodyNoteId, parseKey, parsePitch, type Bar, type Chart, type MelodyNote, type NoteRole } from "@jcp/core";
import { prettySymbol } from "./ChartView";

export interface NoteContext {
  degree: string;
  role: NoteRole;
}

/** "follow": big notation that scrolls with the music. "page": the whole sheet scaled to fit the screen. */
export type SheetLayout = "follow" | "page";

interface Props {
  chart: Chart;
  /** Degree/role of a melody pitch against the chord sounding at that beat. */
  contextFor: (barIndex: number, beatInBar: number, midi: number) => NoteContext | null;
  showDegrees: boolean;
  layout: SheetLayout;
  /** Called after every redraw, so highlights can be re-applied to the new elements. */
  onDraw?: () => void;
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
/** Width the page view is drawn at before being scaled to fit the screen. */
const PAGE_WIDTH = 880;

/**
 * Lead-sheet notation of the melody, drawn with VexFlow. Notes get DOM ids
 * ("vf-n<bar>-<note>-<piece>") so `useSheetHighlight` can light them up while
 * playing without redrawing.
 */
export const Sheet = memo(function Sheet({ chart, contextFor, showDegrees, layout, onDraw }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  // Track the space we have: our own width, and the height left in the scrolling area.
  useLayoutEffect(() => {
    const el = host.current!;
    const scroller = el.closest<HTMLElement>(".scroll");
    const measure = () => {
      const width = Math.floor(el.clientWidth);
      let height = 0;
      // Only the page view depends on the height; ignoring it elsewhere avoids needless redraws.
      if (scroller && layout === "page") {
        const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        height = Math.floor(scroller.clientHeight - top - 4);
      }
      setBox((b) => (b.width === width && b.height === height ? b : { width, height }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (scroller) ro.observe(scroller);
    measure();
    return () => ro.disconnect();
  }, [layout]);

  useEffect(() => {
    const el = inner.current;
    const outer = host.current;
    if (!el || !outer || box.width < 100) return;
    el.innerHTML = "";
    const page = layout === "page";
    const width = page ? PAGE_WIDTH : box.width - 8;
    const { bars, timing } = barTimeline(chart);
    const perRow = page ? 4 : width < 560 ? 2 : 4;
    const beatsPerBar = chart.timeSignature.beats;
    const rowHeight = showDegrees ? 150 : 132;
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
            notes.push(new StaveNote({ keys: ["b/4"], duration: "wr", align_center: true }));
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
              if (inTriplet) groupNotes.set(groups[i]!, [...(groupNotes.get(groups[i]!) ?? []), sn]);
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
          const beams = Beam.generateBeams(notes.filter((n) => !n.isRest()), { beam_rests: false });
          new Formatter().joinVoices([voice]).formatToStave([voice], stave);
          voice.draw(ctx, stave);
          beams.forEach((b) => b.setContext(ctx).draw());
          tuplets.forEach((t) => t.setContext(ctx).draw());
          ties.forEach(([a, b]) =>
            new StaveTie({ first_note: a, last_note: b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw(),
          );
        }

        // Chord symbols above the staff, placed at the note sounding when the chord starts.
        let beat = 0;
        bar.chords.forEach((c) => {
          if (bar.pickup && c.symbol === "N.C.") return;
          let cx = stave.getNoteStartX() + 2 + (beat / barBeats) * (stave.getNoteEndX() - stave.getNoteStartX());
          const idx = starts.findIndex((s) => s >= beat - 1e-6);
          if (melody.length && idx >= 0) cx = notes[idx]!.getAbsoluteX() - 4;
          const t = document.createElementNS(SVG_NS, "text");
          t.setAttribute("x", String(cx));
          t.setAttribute("y", "26");
          t.setAttribute("class", "sheet-chord");
          t.textContent = prettySymbol(c.symbol);
          svg.appendChild(t);
          beat += c.beats;
        });

        const label = sectionStarts.get(barIndex);
        if (label) {
          const t = document.createElementNS(SVG_NS, "text");
          t.setAttribute("x", String(x + 2));
          t.setAttribute("y", "12");
          t.setAttribute("class", "sheet-section");
          t.textContent = label;
          svg.appendChild(t);
        }
        x += w;
      });
    });

    // Page view: scale the whole sheet to fit the space, like looking at the page itself.
    const totalHeight = rows.length * rowHeight;
    if (page) {
      const fitW = (box.width - 8) / width;
      const fitH = box.height > 120 ? (box.height - 20) / totalHeight : fitW;
      const scale = Math.max(0.28, Math.min(fitW, fitH, 1.6));
      el.style.width = `${width}px`;
      el.style.transform = `scale(${scale})`;
      el.style.transformOrigin = "0 0";
      el.style.marginLeft = `${Math.max(0, (box.width - 8 - width * scale) / 2)}px`;
      outer.style.height = `${Math.ceil(totalHeight * scale) + 20}px`;
    } else {
      el.style.width = "";
      el.style.transform = "";
      el.style.marginLeft = "";
      outer.style.height = "";
    }
    onDraw?.();
  }, [chart, box, showDegrees, contextFor, layout, onDraw]);

  return (
    <div className={`notation ${layout}`} ref={host}>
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
      const top = root.scrollTop + (r.top - c.top) - Math.max(0, (c.height - r.height) / 2);
      root.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
    lastRow.current = row;
  }, [container, bar, follow, drawn]);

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
