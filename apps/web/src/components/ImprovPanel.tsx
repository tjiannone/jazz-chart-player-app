import { useState } from "react";
import { GUIDE_LEVELS, pcToName, type GuideLevel, type NoteGuide, type NoteRole } from "@jcp/core";
import { SOUNDS, type SoundId } from "../audio/sounds";
import { ImprovKeyboard, KEYBOARD_PARTS, type KeyboardPart, type KeyboardRow, type KeyboardView } from "./ImprovKeyboard";
import { prettySymbol } from "./ChartView";

/** The melody note playing now, described against the current chord. */
export interface MelodyReadout {
  name: string;
  midi: number;
  degree: string;
  role: NoteRole;
}

export const ROLE_WORDS: Record<NoteRole, string> = {
  root: "root",
  chord: "chord tone",
  tension: "extension",
  scale: "scale tone",
  avoid: "passing tone",
  outside: "outside note",
};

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
  melody?: MelodyReadout | null;
  /** Override the keyboard's lowest octave (e.g. to follow the melody). */
  displayOctave?: number;
  /** The keyboards to show, top to bottom: one for each part of the band switched on. */
  rows: KeyboardRow[];
  /** Which parts are shown on the keyboard, and the switch for each. */
  parts: Record<KeyboardPart, boolean>;
  setPart: (part: KeyboardPart, on: boolean) => void;
  leadSound: SoundId;
  setLeadSound: (s: SoundId) => void;
  /** Spectate mode: shorter keyboard, settings folded away. */
  compact?: boolean;
  /** Full-page sheet view: show only the chord / melody-note line. */
  hideKeyboard?: boolean;
  onNoteOn: (midi: number) => void;
  onNoteOff: (midi: number) => void;
}

/** The improvisation area: level slider, current chord/scale, and the keyboard. */
export function ImprovPanel({
  settings,
  setSettings,
  guide,
  nextSymbol,
  isCustom,
  onChangeScale,
  melody,
  displayOctave,
  rows,
  parts,
  setPart,
  leadSound,
  setLeadSound,
  compact,
  hideKeyboard,
  onNoteOn,
  onNoteOff,
}: Props) {
  const [showTools, setShowTools] = useState(false);
  const octave = displayOctave ?? settings.octave;
  const set = (patch: Partial<ImprovSettings>) => setSettings({ ...settings, ...patch });
  const levelIndex = GUIDE_LEVELS.findIndex((l) => l.id === settings.level);

  return (
    <div className={`improv ${compact ? "compact" : ""}`}>
      <div className="improv-head">
        <div className="now-chord">
          <span className="now-symbol">{guide ? prettySymbol(guide.chordSymbol) : "–"}</span>
          {nextSymbol && !melody && <span className="next-symbol">next {prettySymbol(nextSymbol)}</span>}
          {melody && (
            <span className={`melody-chip role-${melody.role}`} title={`${melody.name}: ${melody.degree} (${ROLE_WORDS[melody.role]})`}>
              ♪ {melody.name.replace(/b(?=\d)/, "♭").replace(/#/, "♯")} · <strong>{melody.degree}</strong>
              <span className="melody-role">{ROLE_WORDS[melody.role]}</span>
            </span>
          )}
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

      {!hideKeyboard && (
        <>
      <div className="segmented levels" role="radiogroup" aria-label="How many notes to offer">
        {GUIDE_LEVELS.map((l, i) => (
          <button key={l.id} role="radio" aria-checked={i === levelIndex} title={l.description} className={i === levelIndex ? "on" : ""} onClick={() => set({ level: l.id })}>
            {l.label}
          </button>
        ))}
      </div>

      <button className="link-btn tools-toggle" onClick={() => setShowTools((v) => !v)} aria-expanded={showTools}>
        {showTools ? "Hide keyboard settings" : "Keyboard settings (view, octave, sound)"}
      </button>
      {showTools && <div className="improv-tools">
        <div className="segmented small">
          <button className={settings.view === "keys" ? "on" : ""} onClick={() => set({ view: "keys" })}>Piano</button>
          <button className={settings.view === "pads" ? "on" : ""} onClick={() => set({ view: "pads" })}>Pads</button>
        </div>
        <div className="octave">
          <button className="icon-btn" onClick={() => set({ octave: Math.max(2, settings.octave - 1) })} aria-label="Octave down">◀</button>
          <span>C{octave}</span>
          <button className="icon-btn" onClick={() => set({ octave: Math.min(6, settings.octave + 1) })} aria-label="Octave up">▶</button>
        </div>
        <select value={settings.octaves} onChange={(e) => set({ octaves: Number(e.target.value) })} aria-label="Octaves shown">
          <option value={1}>1 oct</option>
          <option value={2}>2 oct</option>
          <option value={3}>3 oct</option>
        </select>
        <select value={leadSound} onChange={(e) => setLeadSound(e.target.value as SoundId)} aria-label="Your keyboard sound">
          {SOUNDS.map((s) => (
            <option key={s.id} value={s.id}>🎹 {s.label}</option>
          ))}
        </select>
        {settings.view === "keys" && (
          <label className="toggle">
            <input type="checkbox" checked={settings.lock} onChange={(e) => set({ lock: e.target.checked })} />
            Lock other keys
          </label>
        )}
      </div>}

      <PartSwitches shown={parts} setPart={setPart} />

      <KeyboardRows rows={settings.view === "pads" ? rows.slice(0, 1) : rows} view={settings.view} lock={settings.lock} onNoteOn={onNoteOn} onNoteOff={onNoteOff} />

      {showTools && <div className="legend">
        <span className="role-root">root</span>
        <span className="role-chord">chord tone</span>
        <span className="role-tension">extension</span>
        <span className="role-scale">scale</span>
        <span className="role-avoid">avoid (passing)</span>
      </div>}
        </>
      )}
    </div>
  );
}

/** Which parts of the band the keyboard shows the notes of: a switch for each. */
export function PartSwitches({ shown, setPart }: { shown: Record<KeyboardPart, boolean>; setPart: (part: KeyboardPart, on: boolean) => void }) {
  return (
    <div className="part-switches" role="group" aria-label="Parts shown on the keyboard">
      <span className="part-switches-label">On the keys</span>
      {KEYBOARD_PARTS.map((p) => (
        <button key={p.id} className={`chip small ${shown[p.id] ? "on" : "off"}`} aria-pressed={shown[p.id]} title={p.hint} onClick={() => setPart(p.id, !shown[p.id])}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** The keyboards, one under another: a part of the band to each, in its own register. All of them can be played. */
export function KeyboardRows({
  rows,
  view,
  lock,
  onNoteOn,
  onNoteOff,
}: {
  rows: KeyboardRow[];
  view: KeyboardView;
  lock: boolean;
  onNoteOn: (midi: number) => void;
  onNoteOff: (midi: number) => void;
}) {
  return (
    <div className={rows.length > 1 ? `keys-split keys-rows-${rows.length}` : "keys-one"}>
      {rows.map((row) => (
        <ImprovKeyboard
          key={row.part ?? "own"}
          guide={row.guide}
          view={view}
          low={row.low}
          octaves={row.octaves}
          now={row.now}
          labelNow={row.labelNow}
          lock={lock}
          onNoteOn={onNoteOn}
          onNoteOff={onNoteOff}
        />
      ))}
    </div>
  );
}
