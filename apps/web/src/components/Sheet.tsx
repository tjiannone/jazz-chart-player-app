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
  Voice,
} from "vexflow";
import { barTimeline, melodyNoteId, parsePitch, type Chart, type NoteRole } from "@jcp/core";
import { prettySymbol } from "./ChartView";

export interface NoteContext {
  degree: string;
  role: NoteRole;
}

interface Props {
  chart: Chart;
  /** Degree/role of a melody pitch against the chord sounding at that beat. */
  contextFor: (barIndex: number, beatInBar: number, midi: number) => NoteContext | null;
  showDegrees: boolean;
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
  // Anything smaller (e.g. triplets) is shown as the nearest 16th; the sound stays exact.
  if (left > 0.1 || out.length === 0) out.push(["16", 0]);
  return out;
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

/**
 * Lead-sheet notation of the melody, drawn with VexFlow. Notes get DOM ids
 * ("vf-n<bar>-<note>-<piece>") so `useSheetHighlight` can light them up while
 * playing without redrawing.
 */
export const Sheet = memo(function Sheet({ chart, contextFor, showDegrees }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)));
    ro.observe(el);
    setWidth(Math.floor(el.clientWidth));
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el || width < 100) return;
    el.innerHTML = "";
    const { bars, timing } = barTimeline(chart);
    const perRow = width < 560 ? 2 : 4;
    const beatsPerBar = chart.timeSignature.beats;
    const rowHeight = showDegrees ? 150 : 132;
    const sectionStarts = new Map<number, string>();
    {
      let i = 0;
      for (const s of chart.sections) {
        if (s.label) sectionStarts.set(i, s.label);
        i += s.bars.length;
      }
    }

    for (let rowStart = 0; rowStart < bars.length; rowStart += perRow) {
      const rowDiv = document.createElement("div");
      rowDiv.className = "sheet-row";
      rowDiv.dataset.firstBar = String(rowStart);
      el.appendChild(rowDiv);
      const renderer = new Renderer(rowDiv, Renderer.Backends.SVG);
      renderer.resize(width, rowHeight);
      const ctx = renderer.getContext();
      const svg = rowDiv.querySelector("svg")!;
      const rowBars = bars.slice(rowStart, rowStart + perRow);
      const clefExtra = 34 + (rowStart === 0 ? 26 : 0);
      const barWidth = (width - 2 - clefExtra) / perRow;
      let x = 1;
      let prevLast: StaveNote | null = null; // for ties across bar lines
      let prevTie = false;

      rowBars.forEach((bar, j) => {
        const barIndex = rowStart + j;
        const w = barWidth + (j === 0 ? clefExtra : 0);
        const stave = new Stave(x, 34, w);
        if (j === 0) stave.addClef("treble");
        if (barIndex === 0) stave.addTimeSignature(`${chart.timeSignature.beats}/${chart.timeSignature.unit}`);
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
        const melody = bar.melody ?? [];
        const barBeats = timing[barIndex]!.beats;
        const accidentalsInBar = new Map<string, string>();

        if (melody.length === 0) {
          const rest = new StaveNote({ keys: ["b/4"], duration: "wr", align_center: true });
          notes.push(rest);
          starts.push(0);
          prevLast = null;
          prevTie = false;
        } else {
          let pos = 0;
          melody.forEach((n, i) => {
            const pitch = n.pitch ? parsePitch(n.pitch) : null;
            const key = pitch ? `${pitch.letter.toLowerCase()}${pitch.accidental}/${pitch.octave}` : "b/4";
            let firstPiece: StaveNote | null = null;
            let lastPiece: StaveNote | null = null;
            let piecePos = pos;
            pieces(n.beats).forEach(([dur, dots], k) => {
              const sn = new StaveNote({
                keys: [key],
                duration: pitch ? dur : `${dur}r`,
                dots,
                auto_stem: true,
              });
              if (dots) Dot.buildAndAttach([sn], { all: true });
              sn.setAttribute("id", `n${melodyNoteId(barIndex, i)}-${k}`);
              if (pitch && k === 0) {
                const slot = `${pitch.letter}${pitch.octave}`;
                const prevAcc = accidentalsInBar.get(slot);
                if (pitch.accidental && pitch.accidental !== prevAcc) sn.addModifier(new Accidental(pitch.accidental), 0);
                else if (!pitch.accidental && prevAcc) sn.addModifier(new Accidental("n"), 0);
                accidentalsInBar.set(slot, pitch.accidental);
                if (showDegrees) {
                  const c = contextFor(barIndex, pos, pitch.midi);
                  if (c) {
                    const a = new Annotation(c.degree)
                      .setVerticalJustification(AnnotationVerticalJustify.BOTTOM)
                      .setFont("Helvetica, Arial, sans-serif", 11, "bold");
                    a.setStyle({ fillStyle: ROLE_INK[c.role], strokeStyle: ROLE_INK[c.role] });
                    sn.addModifier(a, 0);
                  }
                }
              }
              if (lastPiece && pitch) ties.push([lastPiece, sn]);
              firstPiece ??= sn;
              lastPiece = sn;
              notes.push(sn);
              starts.push(piecePos);
              piecePos += DURATIONS.find(([, d, dd]) => d === dur && dd === dots)?.[0] ?? 0.25;
            });
            // Tie from the previous written note (including across the bar line).
            if (prevTie && prevLast && pitch && firstPiece) ties.push([prevLast, firstPiece]);
            prevLast = pitch ? lastPiece : null;
            prevTie = !!n.tie;
            pos += n.beats;
          });
        }

        const voice = new Voice({ num_beats: barBeats, beat_value: 4 }).setMode(Voice.Mode.SOFT);
        voice.addTickables(notes);
        const beams = Beam.generateBeams(notes.filter((n) => !n.isRest()), { beam_rests: false });
        new Formatter().joinVoices([voice]).formatToStave([voice], stave);
        voice.draw(ctx, stave);
        beams.forEach((b) => b.setContext(ctx).draw());
        ties.forEach(([a, b]) =>
          new StaveTie({ first_note: a, last_note: b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw(),
        );

        // Chord symbols above the staff, placed at the note sounding when the chord starts.
        let beat = 0;
        bar.chords.forEach((c) => {
          let cx = stave.getNoteStartX() + 2 + (beat / beatsPerBar) * (stave.getNoteEndX() - stave.getNoteStartX());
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
    }
  }, [chart, width, showDegrees, contextFor]);

  return <div className="notation" ref={host} />;
});

/**
 * Light up the playing note(s) and bar without redrawing, and keep the current
 * row in view. Earlier notes of the same row are marked "past" (karaoke style).
 */
export function useSheetHighlight(container: React.RefObject<HTMLElement | null>, ids: string[] | null, bar: number, follow: boolean) {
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
  }, [container, bar, follow]);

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
  }, [container, ids]);
}
