import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { parseChartText } from "@jcp/core";
import type { LibraryState, Tune } from "../lib/library";

interface Props {
  library: LibraryState;
  /** The saved tune that is open, if the open chart is a saved one. */
  currentId: string | null;
  currentTitle: string;
  onOpen: (tune: Tune) => void;
  onSaveCurrent: () => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const STATUS: Record<LibraryState["status"], string> = {
  device: "Saved on this device.",
  connecting: "Saved on this device. Checking your account for tunes saved elsewhere…",
  account: "Saved to your Claude account, so they are here on your other devices too.",
  unreachable: "Saved on this device. Your account can't be reached right now; changes will be sent when it can.",
};

function when(ms: number): string {
  const days = Math.floor((Date.now() - ms) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(ms).toLocaleDateString();
}

/** The list of saved tunes: open one, save the chart that's open, or delete. */
export function TunesSheet({ library, currentId, currentTitle, onOpen, onSaveCurrent, onNew, onDelete, onClose }: Props) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const rows = useMemo(
    () =>
      [...library.tunes]
        .sort((a, b) => b.updated - a.updated)
        .map((tune) => {
          const { chart } = parseChartText(tune.text);
          const bars = chart.sections.flatMap((s) => s.bars).filter((b) => !b.pickup);
          const details = [chart.key && `Key of ${chart.key}`, `${bars.length} bars`, bars.some((b) => b.melody?.length) ? "melody" : "chords only", when(tune.updated)];
          return { tune, details: details.filter(Boolean).join(" · ") };
        }),
    [library.tunes],
  );
  const saved = !!currentId && library.tunes.some((t) => t.id === currentId);

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet tunes-sheet" role="dialog" aria-label="My tunes" onClick={(e) => e.stopPropagation()}>
        <header className="sheet-header settings-header">
          <div className="sheet-title">My tunes</div>
          <button className="btn" onClick={onNew}>New</button>
          <button className="btn primary" onClick={onClose}>Done</button>
        </header>
        <div className="sheet-body tunes-body">
          {!saved && (
            <div className="tune-unsaved">
              <span>
                <strong>{currentTitle}</strong> is open but not saved.
              </span>
              <button className="btn primary small" onClick={onSaveCurrent}>Save it</button>
            </div>
          )}
          {rows.length === 0 ? (
            <p className="hint">
              Nothing saved yet. A tune you read from a screenshot is saved here by itself; any other chart can be saved with the button above.
            </p>
          ) : (
            <ul className="tune-list">
              {rows.map(({ tune, details }) => (
                <li key={tune.id} className={`tune-row ${tune.id === currentId ? "current" : ""}`}>
                  <button className="tune-main" onClick={() => onOpen(tune)}>
                    <span className="tune-title">
                      {tune.title}
                      {tune.id === currentId && <span className="badge">open</span>}
                    </span>
                    <span className="tune-details">{details}</span>
                  </button>
                  {confirming === tune.id ? (
                    <>
                      <button className="btn small danger" onClick={() => (setConfirming(null), onDelete(tune.id))}>Delete</button>
                      <button className="btn small" onClick={() => setConfirming(null)}>Keep</button>
                    </>
                  ) : (
                    <button className="icon-btn" onClick={() => setConfirming(tune.id)} aria-label={`Delete ${tune.title}`}>✕</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="hint tunes-status">{library.problem ?? STATUS[library.status]} Changes to an open tune are saved as you make them.</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
