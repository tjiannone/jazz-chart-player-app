import { GUIDE_LEVELS, pcToName, type GuideLevel, type NoteGuide } from "@jcp/core";
import { ImprovKeyboard, type KeyboardView } from "./ImprovKeyboard";
import { prettySymbol } from "./ChartView";

export interface ImprovSettings {
  level: GuideLevel;
  view: KeyboardView;
  octave: number; // lowest C, e.g. 4 => C4
  octaves: number;
  lock: boolean;
}

interface Props {
  settings: ImprovSettings;
  setSettings: (s: ImprovSettings) => void;
  guide: NoteGuide | null;
  nextSymbol?: string;
  isCustom: boolean;
  onChangeScale: () => void;
  onNoteOn: (midi: number) => void;
  onNoteOff: (midi: number) => void;
}

/** The improvisation area: level slider, current chord/scale, and the keyboard. */
export function ImprovPanel({ settings, setSettings, guide, nextSymbol, isCustom, onChangeScale, onNoteOn, onNoteOff }: Props) {
  const set = (patch: Partial<ImprovSettings>) => setSettings({ ...settings, ...patch });
  const levelIndex = GUIDE_LEVELS.findIndex((l) => l.id === settings.level);

  return (
    <div className="improv">
      <div className="improv-head">
        <div className="now-chord">
          <span className="now-symbol">{guide ? prettySymbol(guide.chordSymbol) : "–"}</span>
          {nextSymbol && <span className="next-symbol">next {prettySymbol(nextSymbol)}</span>}
        </div>
        {guide && (
          <button className="scale-btn" onClick={onChangeScale}>
            <span className="scale-btn-name">
              {pcToName(guide.scaleRoot)} {guide.scale.name}
              {isCustom && <span className="badge">yours</span>}
            </span>
            <span className="scale-btn-action">change ▸</span>
          </button>
        )}
      </div>

      <div className="segmented levels" role="radiogroup" aria-label="How many notes to offer">
        {GUIDE_LEVELS.map((l, i) => (
          <button key={l.id} role="radio" aria-checked={i === levelIndex} title={l.description} className={i === levelIndex ? "on" : ""} onClick={() => set({ level: l.id })}>
            {l.label}
          </button>
        ))}
      </div>

      <div className="improv-tools">
        <div className="segmented small">
          <button className={settings.view === "keys" ? "on" : ""} onClick={() => set({ view: "keys" })}>Piano</button>
          <button className={settings.view === "pads" ? "on" : ""} onClick={() => set({ view: "pads" })}>Pads</button>
        </div>
        <div className="octave">
          <button className="icon-btn" onClick={() => set({ octave: Math.max(2, settings.octave - 1) })} aria-label="Octave down">◀</button>
          <span>C{settings.octave}</span>
          <button className="icon-btn" onClick={() => set({ octave: Math.min(6, settings.octave + 1) })} aria-label="Octave up">▶</button>
        </div>
        <select value={settings.octaves} onChange={(e) => set({ octaves: Number(e.target.value) })} aria-label="Octaves shown">
          <option value={1}>1 oct</option>
          <option value={2}>2 oct</option>
          <option value={3}>3 oct</option>
        </select>
        {settings.view === "keys" && (
          <label className="toggle">
            <input type="checkbox" checked={settings.lock} onChange={(e) => set({ lock: e.target.checked })} />
            Lock other keys
          </label>
        )}
      </div>

      <ImprovKeyboard
        guide={guide}
        view={settings.view}
        low={(settings.octave + 1) * 12}
        octaves={settings.octaves}
        lock={settings.lock}
        onNoteOn={onNoteOn}
        onNoteOff={onNoteOff}
      />

      <div className="legend">
        <span className="role-root">root</span>
        <span className="role-chord">chord tone</span>
        <span className="role-tension">extension</span>
        <span className="role-scale">scale</span>
        <span className="role-avoid">avoid (passing)</span>
      </div>
    </div>
  );
}
