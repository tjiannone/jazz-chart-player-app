import { HARMONIC_FUNCTIONS } from "@jcp/core";
import { FUNCTION_INK, FUNCTION_LIGHT } from "../lib/functionColours";

/** What the colours of the chord symbols mean. `paper` shows them as they are on the sheet. */
export function FunctionLegend({ paper = false, bare = false }: { paper?: boolean; bare?: boolean }) {
  return (
    <div className="fn-legend" aria-label="Chord symbol colours">
      {!bare && <span>Chords:</span>}
      {HARMONIC_FUNCTIONS.map((f) => (
        <b key={f.id} className={paper ? "on-paper" : undefined} style={{ color: (paper ? FUNCTION_INK : FUNCTION_LIGHT)[f.id] }}>
          {f.label.toLowerCase()}
        </b>
      ))}
    </div>
  );
}
