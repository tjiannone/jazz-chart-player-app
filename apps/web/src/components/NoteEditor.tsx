import { barFill, barTimeline, fmtBeats, melodyOf, prettyPitch, type Chart, type NoteEdit, type NoteRef } from "@jcp/core";

interface Props {
  chart: Chart;
  selected: NoteRef;
  /** What the note is against its chord, e.g. "b7 of C7". */
  context?: string | null;
  onEdit: (edit: NoteEdit) => void;
  /** Select the note before (-1) or after (1). */
  onMove: (dir: 1 | -1) => void;
  canUndo: boolean;
  onUndo: () => void;
  onDone: () => void;
}

/** Note lengths on offer, in beats (a quarter note is one beat). */
const LENGTHS: [number, string][] = [
  [4, "Whole note · 4 beats"],
  [3, "Dotted half · 3"],
  [2, "Half note · 2"],
  [1.5, "Dotted quarter · 1½"],
  [1, "Quarter note · 1"],
  [0.75, "Dotted eighth · ¾"],
  [0.5, "Eighth note · ½"],
  [0.25, "Sixteenth · ¼"],
  [2 / 3, "Quarter-note triplet · ⅔"],
  [1 / 3, "Eighth-note triplet · ⅓"],
  [1 / 6, "Sixteenth triplet · ⅙"],
];
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const beatsWord = (b: number) => `${fmtBeats(b)} ${same(b, 1) ? "beat" : "beats"}`;

/**
 * Correct one melody note: shown in place of the keyboard while a note on the
 * sheet is selected. Every button changes the chart at once; Undo steps back.
 */
export function NoteEditor({ chart, selected, context, onEdit, onMove, canUndo, onUndo, onDone }: Props) {
  const { bars, timing } = barTimeline(chart);
  const bar = bars[selected.bar];
  const t = timing[selected.bar];
  if (!bar || !t) return null;
  const notes = melodyOf(bar, t.beats);
  const note = notes[Math.min(selected.note, notes.length - 1)]!;
  const fill = barFill(chart, selected.bar);
  const where = t.pickup ? "pickup bar" : `bar ${t.number}`;
  const known = LENGTHS.find(([b]) => same(b, note.beats));

  return (
    <div className="note-editor" role="group" aria-label="Edit note">
      <div className="note-editor-head">
        <div className="note-now">
          <strong>{note.pitch ? prettyPitch(note.pitch) : "Rest"}</strong>
          <span className="hint">
            {where}
            {note.pitch && context ? ` · ${context}` : ""}
          </span>
        </div>
        <button className="icon-btn" onClick={() => onMove(-1)} aria-label="Previous note">◀</button>
        <button className="icon-btn" onClick={() => onMove(1)} aria-label="Next note">▶</button>
        <button className="btn primary" onClick={onDone}>Done</button>
      </div>

      <div className="note-editor-row">
        <span className="row-label">Pitch</span>
        <button className="btn" onClick={() => onEdit({ type: "step", by: -1 })} aria-label="Down one step">▼</button>
        <button className="btn" onClick={() => onEdit({ type: "step", by: 1 })} aria-label="Up one step">▲</button>
        <button className="btn" onClick={() => onEdit({ type: "semitone", by: -1 })} aria-label="Down a semitone (flat)">♭</button>
        <button className="btn" onClick={() => onEdit({ type: "semitone", by: 1 })} aria-label="Up a semitone (sharp)">♯</button>
        <button className="btn" onClick={() => onEdit({ type: "octave", by: -1 })} aria-label="Down an octave">8ve▼</button>
        <button className="btn" onClick={() => onEdit({ type: "octave", by: 1 })} aria-label="Up an octave">8ve▲</button>
      </div>

      <div className="note-editor-row">
        <span className="row-label">Length</span>
        <select value={String(known ? known[0] : note.beats)} onChange={(e) => onEdit({ type: "length", beats: Number(e.target.value) })} aria-label="Note length">
          {!known && <option value={String(note.beats)}>{beatsWord(note.beats)}</option>}
          {LENGTHS.map(([b, label]) => (
            <option key={label} value={String(b)}>{label}</option>
          ))}
        </select>
        <button className={`chip ${note.pitch ? "" : "on"}`} onClick={() => onEdit({ type: "rest" })} aria-pressed={!note.pitch}>
          Rest
        </button>
        <button className={`chip ${note.tie ? "on" : ""}`} onClick={() => onEdit({ type: "tie" })} disabled={!note.pitch} aria-pressed={!!note.tie}>
          Tie to next
        </button>
      </div>

      <div className="note-editor-row">
        <button className="btn small" onClick={() => onEdit({ type: "insert" })}>+ Note after</button>
        <button className="btn small" onClick={() => onEdit({ type: "delete" })}>Delete</button>
        <button className="btn small" onClick={onUndo} disabled={!canUndo}>Undo</button>
      </div>

      {!same(fill.have, fill.want) && (
        <div className="note-warn">
          This {t.pickup ? "pickup" : "bar"} now has {beatsWord(fill.have)}; it should have {fmtBeats(fill.want)}.
          <button className="link-btn" onClick={() => onEdit({ type: "fit" })}>
            {fill.have < fill.want ? "Fill the gap with a rest" : "Trim the end"}
          </button>
        </div>
      )}
    </div>
  );
}
