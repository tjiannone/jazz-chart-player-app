import { barTimeline, slotKey, type Chart, type ScaleOverrides } from "@jcp/core";

interface Props {
  chart: Chart;
  /** Bar currently playing, or -1. */
  playingBar: number;
  /** Chord the improv keyboard is showing. */
  focusKey: string | null;
  overrides: ScaleOverrides;
  onSelect: (barIndex: number, slotIndex: number) => void;
}

/** The chord chart, four bars per row, with the current bar lit up. */
export function ChartView({ chart, playingBar, focusKey, overrides, onSelect }: Props) {
  if (chart.sections.length === 0) {
    return <div className="empty">No chords yet. Type some, paste a screenshot, or tap them in below.</div>;
  }
  const { timing } = barTimeline(chart);
  let barIndex = 0;
  return (
    <div className="chart">
      {chart.sections.map((section, si) => (
        <div key={si} className="section">
          {section.label && <div className="section-label">{section.label}</div>}
          <div className="bars">
            {section.bars.map((bar) => {
              const index = barIndex++;
              return (
                <div key={index} className={`bar ${index === playingBar ? "playing" : ""}`}>
                  <span className="bar-num">{index + 1}</span>
                  {bar.chords.map((c, ci) => {
                    const key = slotKey(index, ci);
                    const custom = overrides.bySlot[key] || overrides.bySymbol[c.symbol];
                    return (
                      <button
                        key={ci}
                        className={`chord ${focusKey === key ? "focus" : ""}`}
                        style={{ flexGrow: c.beats }}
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
