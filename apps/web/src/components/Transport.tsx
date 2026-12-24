import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BASS_STYLES, COMP_STYLES, DRUM_STYLES, FEELS, getFeel, HARMONY_MODES,
  type BassStyle, type CompStyle, type DrumStyle, type FeelId, type HarmonyMode, type Track,
} from "@jcp/core";
import type { Part } from "../audio/engine";
import { SOUNDS, VIBES, type SoundId, type Vibe } from "../audio/sounds";
import { FunctionLegend } from "./FunctionLegend";
import { FACE_SETS, facesOf, type FaceSetId } from "../lib/functionFaces";

interface Props {
  playing: boolean;
  onPlay: () => void;
  onStop: () => void;
  tempo: number;
  setTempo: (n: number) => void;
  feel: FeelId;
  setFeel: (f: FeelId) => void;
  swing: number | null;
  setSwing: (n: number | null) => void;
  countIn: number;
  setCountIn: (n: number) => void;
  mute: Record<Track, boolean>;
  setMute: (m: Record<Track, boolean>) => void;
  hasMelody: boolean;
  melodySound: SoundId;
  setMelodySound: (s: SoundId) => void;
  vibe: Vibe;
  setVibe: (v: Vibe) => void;
  /** Lo-fi tape drift, 0..100. */
  warble: number;
  setWarble: (n: number) => void;
  /** Lo-fi: how loud the record's surface noise is, 0 (none) to 100. */
  vinyl: number;
  setVinyl: (n: number) => void;
  backing: "real" | "synth";
  setBacking: (b: "real" | "synth") => void;
  backingState: "real" | "loading" | "synth";
  drums: DrumStyle;
  setDrums: (d: DrumStyle) => void;
  /** What the bass plays and where the piano puts its chords: each follows the feel unless set. */
  bass: BassStyle;
  setBass: (b: BassStyle) => void;
  comping: CompStyle;
  setComping: (c: CompStyle) => void;
  /** The drums set up chords that act as a V: a light fill into the resolution. */
  fills: boolean;
  setFills: (on: boolean) => void;
  /** Tonic and dominant chords set in typefaces of their own, and which pair of faces. */
  functionMarks: boolean;
  setFunctionMarks: (on: boolean) => void;
  functionStyle: FaceSetId;
  setFunctionStyle: (id: FaceSetId) => void;
  harmony: HarmonyMode;
  setHarmony: (h: HarmonyMode) => void;
  levels: Record<Part, number>;
  setLevels: (l: Record<Part, number>) => void;
}

const PART_LABELS: [Part, string][] = [
  ["melody", "Melody"],
  ["piano", "Piano"],
  ["bass", "Bass"],
  ["drums", "Drums"],
  ["lead", "Your keys"],
];

const clampTempo = (n: number) => Math.max(30, Math.min(360, Math.round(n)));

export function Transport(p: Props) {
  const taps = useRef<number[]>([]);
  const tap = () => {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 2500), now].slice(-6);
    if (taps.current.length >= 2) {
      const gaps = taps.current.slice(1).map((t, i) => t - taps.current[i]!);
      p.setTempo(clampTempo(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)));
    }
  };
  const swingValue = p.swing ?? getFeel(p.feel).defaultSwing;
  const [open, setOpen] = useState(false);

  return (
    <div className="transport">
      <div className="transport-row">
        <button className={`play-btn ${p.playing ? "on" : ""}`} onClick={p.playing ? p.onStop : p.onPlay} aria-label={p.playing ? "Stop" : "Play"}>
          {p.playing ? "■" : "▶"}
        </button>
        <div className="tempo">
          <button className="icon-btn" onClick={() => p.setTempo(clampTempo(p.tempo - 5))} aria-label="Slower">−</button>
          <div className="tempo-value">
            <input
              type="number"
              inputMode="numeric"
              value={p.tempo}
              onChange={(e) => p.setTempo(clampTempo(Number(e.target.value) || p.tempo))}
              aria-label="Tempo in bpm"
            />
            <span>bpm</span>
          </div>
          <button className="icon-btn" onClick={() => p.setTempo(clampTempo(p.tempo + 5))} aria-label="Faster">+</button>
        </div>
        <select className="feel-select" value={p.feel} onChange={(e) => p.setFeel(e.target.value as FeelId)} aria-label="Feel">
          {FEELS.map((f) => (
            <option key={f.id} value={f.id}>{f.label}</option>
          ))}
        </select>
        <button className={`icon-btn ${open ? "active" : ""}`} onClick={() => setOpen((v) => !v)} aria-label="More playback settings">⚙</button>
      </div>
      {open && createPortal(
        // A sheet of its own over the app, with one scrolling area: inside the dock it
        // could not be scrolled on a phone.
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
        <div className="sheet settings-sheet" role="dialog" aria-label="Playback settings" onClick={(e) => e.stopPropagation()}>
        <header className="sheet-header settings-header">
          <button className={`play-btn ${p.playing ? "on" : ""}`} onClick={p.playing ? p.onStop : p.onPlay} aria-label={p.playing ? "Stop" : "Play"}>
            {p.playing ? "■" : "▶"}
          </button>
          <div className="sheet-title">Playback settings</div>
          <button className="btn" onClick={() => setOpen(false)}>Done</button>
        </header>
        <div className="sheet-body transport-more">
          <div className="vibe">
            <span className="vibe-name">Vibe</span>
            <div className="segmented" role="group" aria-label="Instrumentation vibe">
              {VIBES.map((v) => (
                <button key={v.id} className={p.vibe === v.id ? "on" : ""} onClick={() => p.setVibe(v.id)} aria-pressed={p.vibe === v.id}>
                  {v.label}
                </button>
              ))}
            </div>
            <span className="hint">{VIBES.find((v) => v.id === p.vibe)?.hint}</span>
            {p.vibe === "lofi" && (
              <label className="inline-field warble">
                Tape warble
                <input type="range" min={0} max={100} value={p.warble} onChange={(e) => p.setWarble(Number(e.target.value))} aria-label="Tape warble amount" />
                <span className="hint">{p.warble === 0 ? "off" : p.warble < 40 ? "subtle" : p.warble < 75 ? "medium" : "heavy"}</span>
              </label>
            )}
            {p.vibe === "lofi" && (
              <label className="inline-field warble">
                Vinyl noise
                <input type="range" min={0} max={100} value={p.vinyl} onChange={(e) => p.setVinyl(Number(e.target.value))} aria-label="Vinyl noise volume" />
                <span className="hint">{p.vinyl === 0 ? "off" : p.vinyl < 35 ? "faint" : p.vinyl < 65 ? "medium" : "loud"}</span>
              </label>
            )}
          </div>
          <div className="transport-row">
            <input
              className="tempo-slider"
              type="range"
              min={30}
              max={360}
              value={p.tempo}
              onChange={(e) => p.setTempo(Number(e.target.value))}
              aria-label="Tempo"
            />
            <button className="btn small" onClick={tap}>Tap tempo</button>
          </div>
          <div className="transport-row wrap">
            <label className="inline-field">
              Feel
              <select value={p.feel} onChange={(e) => p.setFeel(e.target.value as FeelId)}>
                {FEELS.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </select>
            </label>
            <span className="hint harmony-hint">{getFeel(p.feel).description}</span>
          </div>
          <div className="transport-row wrap">
            <label className="inline-field">
              Swing
              <input
                type="range"
                min={0.5}
                max={0.75}
                step={0.01}
                value={swingValue}
                onChange={(e) => p.setSwing(Number(e.target.value))}
                aria-label="Swing amount"
              />
              <span className="hint">{swingValue <= 0.52 ? "straight" : swingValue < 0.62 ? "light" : swingValue < 0.69 ? "medium" : "heavy"}</span>
              {p.swing !== null && <button className="link-btn" onClick={() => p.setSwing(null)}>auto</button>}
            </label>
            <label className="inline-field">
              Count-in
              <select value={p.countIn} onChange={(e) => p.setCountIn(Number(e.target.value))}>
                <option value={0}>none</option>
                <option value={1}>1 bar</option>
                <option value={2}>2 bars</option>
              </select>
            </label>
          </div>
          <div className="transport-row wrap">
            <label className="toggle" title="A chord at rest and a chord pulling towards one, each in a typeface of its own">
              <input type="checkbox" checked={p.functionMarks} onChange={(e) => p.setFunctionMarks(e.target.checked)} />
              Mark tonic and dominant chords
            </label>
            {p.functionMarks && (
              <>
                <select value={p.functionStyle} onChange={(e) => p.setFunctionStyle(e.target.value as FaceSetId)} aria-label="Typefaces for tonic and dominant chords">
                  {FACE_SETS.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
                <FunctionLegend faces={facesOf(p.functionStyle)} />
              </>
            )}
          </div>
          <div className="mixer" role="group" aria-label="Volume of each part">
            {PART_LABELS.filter(([part]) => part !== "melody" || p.hasMelody).map(([part, label]) => {
              const muted = part !== "lead" && p.mute[part];
              return (
                <label key={part} className={`mixer-row ${muted ? "muted" : ""}`}>
                  <span className="mixer-name">{part === "piano" && p.vibe === "chiptune" ? "Chords" : label}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={p.levels[part]}
                    onChange={(e) => p.setLevels({ ...p.levels, [part]: Number(e.target.value) })}
                    aria-label={`${label} volume`}
                  />
                  {part !== "lead" && (
                    <button
                      type="button"
                      className={`chip small ${muted ? "off" : "on"}`}
                      onClick={(e) => {
                        e.preventDefault();
                        p.setMute({ ...p.mute, [part]: !p.mute[part] });
                      }}
                      aria-pressed={!muted}
                    >
                      {muted ? "muted" : "on"}
                    </button>
                  )}
                </label>
              );
            })}
          </div>
          <div className="transport-row wrap">
            <label className="inline-field">
              Piano style
              <select value={p.harmony} onChange={(e) => p.setHarmony(e.target.value as HarmonyMode)}>
                {HARMONY_MODES.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
            </label>
            <span className="hint harmony-hint">{HARMONY_MODES.find((m) => m.id === p.harmony)?.hint}</span>
          </div>
          {/* Each player can leave the feel and go their own way. */}
          <div className="transport-row wrap parts">
            <label className="inline-field">
              Piano rhythm
              <select value={p.harmony === "quartal" ? "auto" : p.comping} disabled={p.harmony === "quartal"} onChange={(e) => p.setComping(e.target.value as CompStyle)}>
                {p.harmony === "quartal" ? <option value="auto">Quartal's own</option> : COMP_STYLES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <label className="inline-field">
              Bass
              <select value={p.bass} onChange={(e) => p.setBass(e.target.value as BassStyle)}>
                {BASS_STYLES.map((b) => (
                  <option key={b.id} value={b.id}>{b.label}</option>
                ))}
              </select>
            </label>
            <label className="inline-field">
              Drums
              <select value={p.drums} onChange={(e) => p.setDrums(e.target.value as DrumStyle)}>
                {DRUM_STYLES.map((d) => (
                  <option key={d.id} value={d.id}>{d.label}</option>
                ))}
              </select>
            </label>
            <label className="toggle" title="A light fill at the end of a chord acting as a V, and an accent where it resolves">
              <input type="checkbox" checked={p.fills} onChange={(e) => p.setFills(e.target.checked)} disabled={p.drums === "off" || p.drums === "click" || p.drums === "hihat"} />
              Drum fills into V–I resolutions
            </label>
            {(p.comping !== "auto" || p.bass !== "auto" || p.drums !== "auto") && (
              <button className="link-btn" onClick={() => (p.setComping("auto"), p.setBass("auto"), p.setDrums("auto"))}>all follow the feel</button>
            )}
          </div>
          <div className="transport-row wrap">
            {p.vibe !== "chiptune" && (
              <label className="inline-field">
                Piano &amp; bass
                <select value={p.backing} onChange={(e) => p.setBacking(e.target.value as "real" | "synth")}>
                  <option value="real">Recorded</option>
                  <option value="synth">Synth</option>
                </select>
                {p.backing === "real" && p.backingState === "loading" && <span className="hint">loading…</span>}
              </label>
            )}
            {p.hasMelody && (
              <label className="inline-field">
                Melody sound
                <select value={p.melodySound} onChange={(e) => p.setMelodySound(e.target.value as SoundId)}>
                  {SOUNDS.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
        </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
