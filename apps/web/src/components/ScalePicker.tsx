import { useState } from "react";
import {
  defaultScaleFor,
  getScale,
  mod12,
  pcToName,
  SCALES,
  suggestedScales,
  type ChordSlotInfo,
  type ParsedChord,
  type ParsedKey,
  type ScaleChoice,
  type ScaleDef,
  type ScaleId,
} from "@jcp/core";

export type OverrideScope = "slot" | "symbol";

interface Props {
  slot: ChordSlotInfo;
  chord: ParsedChord;
  /** The tune's key, so chords in the key are offered the key's own scale first. */
  musicKey?: ParsedKey | null;
  current?: ScaleChoice;
  currentScope?: OverrideScope;
  onApply: (choice: ScaleChoice | null, scope: OverrideScope) => void;
  onPreview: (midiNotes: number[]) => void;
  onClose: () => void;
}

const GROUP_ORDER: ScaleDef["group"][] = ["Major", "Minor", "Dominant", "Diminished & symmetric", "Pentatonic & blues", "Bebop"];

/** Friendly picker for "what scale do I want to play over this chord?" */
export function ScalePicker({ slot, chord, musicKey, current, currentScope, onApply, onPreview, onClose }: Props) {
  const [scope, setScope] = useState<OverrideScope>(currentScope ?? "symbol");
  const [root, setRoot] = useState<number>(current?.root ?? chord.root);
  const [showAll, setShowAll] = useState(false);
  const auto = defaultScaleFor(chord, musicKey);
  const selected = current?.scaleId ?? auto;
  const suggestions = suggestedScales(chord, musicKey);

  const notesOf = (s: ScaleDef) => s.intervals.map((i) => pcToName(mod12(root + i))).join(" ");
  const preview = (s: ScaleDef) => {
    const base = 60 + root; // starting around middle C
    onPreview([...s.intervals.map((i) => base + i), base + 12]);
  };
  const choose = (id: ScaleId) => onApply({ scaleId: id, root: root === chord.root ? undefined : root }, scope);

  const Row = ({ s }: { s: ScaleDef }) => (
    <li className={`scale-row ${s.id === selected ? "selected" : ""}`}>
      <button className="scale-main" onClick={() => choose(s.id)}>
        <span className="scale-name">
          {s.name}
          {s.id === auto && root === chord.root && <span className="badge">auto</span>}
        </span>
        {s.aka && <span className="scale-aka">{s.aka}</span>}
        <span className="scale-hint">{s.hint}</span>
        <span className="scale-notes">{notesOf(s)}</span>
      </button>
      <button className="icon-btn" aria-label={`Preview ${s.name}`} onClick={() => preview(s)}>
        ▶
      </button>
    </li>
  );

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Choose a scale">
        <header className="sheet-header">
          <div>
            <div className="sheet-title">
              Scale for <strong>{slot.symbol}</strong>
            </div>
            <div className="sheet-sub">
              {slot.barNumber === 0 ? "Pickup" : `Bar ${slot.barNumber}`} · now: {getScale(selected).name}
              {current?.root !== undefined && ` on ${pcToName(current.root)}`}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <div className="sheet-controls">
          <div className="segmented">
            <button className={scope === "symbol" ? "on" : ""} onClick={() => setScope("symbol")}>
              Every {slot.symbol}
            </button>
            <button className={scope === "slot" ? "on" : ""} onClick={() => setScope("slot")}>
              Only {slot.barNumber === 0 ? "the pickup" : `bar ${slot.barNumber}`}
            </button>
          </div>
          <label className="inline-field">
            Scale starts on
            <select value={root} onChange={(e) => setRoot(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => mod12(chord.root + i)).map((pc) => (
                <option key={pc} value={pc}>
                  {pcToName(pc)}
                  {pc === chord.root ? " (chord root)" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="sheet-body">
          <h4>Suggested for {slot.symbol}</h4>
          <ul className="scale-list">
            {suggestions.map((id) => (
              <Row key={id} s={getScale(id)} />
            ))}
          </ul>

          <button className="link-btn" onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Hide other scales" : "Show all scales"}
          </button>
          {showAll &&
            GROUP_ORDER.map((group) => (
              <div key={group}>
                <h4>{group}</h4>
                <ul className="scale-list">
                  {SCALES.filter((s) => s.group === group && !suggestions.includes(s.id)).map((s) => (
                    <Row key={s.id} s={s} />
                  ))}
                </ul>
              </div>
            ))}
        </div>

        <footer className="sheet-footer">
          <button className="btn" onClick={() => onApply(null, scope)} disabled={!current}>
            Reset to automatic
          </button>
        </footer>
      </div>
    </div>
  );
}
