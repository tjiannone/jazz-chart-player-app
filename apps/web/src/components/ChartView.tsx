import { useEffect, useRef } from "react";
import { barTimeline, slotKey, type Chart, type HarmonicFunction, type ScaleOverrides } from "@jcp/core";
import { faceFor, faceStyle, type FunctionFaces } from "../lib/functionFaces";

interface Props {
  chart: Chart;
  /** Bar currently playing, or -1. */
  playingBar: number;
  /** Chord the improv keyboard is showing. */
  focusKey: string | null;
  /** What each chord is doing in the harmony, in chart order, and the typefaces that mark a tonic and a dominant. */
  functions?: (HarmonicFunction | null)[] | null;
  faces?: FunctionFaces | null;
  overrides: ScaleOverrides;
  onSelect: (barIndex: number, slotIndex: number) => void;
}

/** The chord chart, four bars per row, with the current bar lit up. */
export function ChartView({ chart, playingBar, focusKey, functions, faces, overrides, onSelect }: Props) {
  const root = useRef<HTMLDivElement>(null);
  // Keep the playing bar's row in view inside the scrolling chart area.
  useEffect(() => {
    if (playingBar < 0) return;
    const bar = root.current?.querySelector<HTMLElement>(`[data-bar="${playingBar}"]`);
    const scroller = root.current?.closest<HTMLElement>(".scroll");
    if (!bar || !scroller) return;
    const r = bar.getBoundingClientRect();
    const c = scroller.getBoundingClientRect();
    if (r.top < c.top + 4 || r.bottom > c.bottom - 4) {
      scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + (r.top - c.top) - 28), behavior: "smooth" });
    }
  }, [playingBar]);

  if (chart.sections.length === 0) {
    return <div className="empty">No chords yet. Type some, paste a screenshot, or tap them in below.</div>;
  }
  const { timing } = barTimeline(chart);
  let barIndex = 0;
  let slotIndex = 0;
  return (
    <div className="chart" ref={root}>
      {chart.sections.map((section, si) => (
        <div key={si} className="section">
          {section.label && <div className="section-label">{section.label}</div>}
          <div className="bars">
            {section.bars.map((bar) => {
              const index = barIndex++;
              return (
                <div key={index} data-bar={index} className={`bar ${index === playingBar ? "playing" : ""} ${bar.pickup ? "pickup" : ""} ${bar.chords.length === 2 ? "multi" : bar.chords.length > 2 ? "multi multi3" : ""}`}>
                  <span className="bar-num">{bar.pickup ? "pickup" : timing[index]!.number}</span>
                  {bar.chords.map((c, ci) => {
                    const key = slotKey(index, ci);
                    const custom = overrides.bySlot[key] || overrides.bySymbol[c.symbol];
                    const role = functions?.[slotIndex] ?? null;
                    slotIndex++;
                    return (
                      <button
                        key={ci}
                        className={`chord ${focusKey === key ? "focus" : ""}`}
                        style={{ flexGrow: c.beats, ...faceStyle(faceFor(faces, role)) }}
                        title={role ?? undefined}
                        onClick={() => onSelect(index, ci)}
                      >
                        {prettySymbol(c.symbol)}
                        {custom && <span className="custom-dot" title="Custom scale" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div className="chart-foot">{timing.length} bars</div>
    </div>
  );
}

/** Display-friendly chord symbol (real flats/sharps, triangle for maj7). */
export function prettySymbol(s: string): string {
  return s
    .replace(/^([A-G])b/, "$1♭")
    .replace(/^([A-G])#/, "$1♯")
    .replace(/\/([A-G])b/, "/$1♭")
    .replace(/\/([A-G])#/, "/$1♯")
    .replace(/maj7/, "Δ7")
    .replace(/m7b5/, "ø7")
    .replace(/dim7/, "°7")
    .replace(/(\d|\()b(\d)/g, "$1♭$2")
    .replace(/(\d|\()#(\d)/g, "$1♯$2")
    .replace(/^([A-G][♭♯]?)b(\d)/, "$1♭$2")
    .replace(/^([A-G][♭♯]?)#(\d)/, "$1♯$2");
}
