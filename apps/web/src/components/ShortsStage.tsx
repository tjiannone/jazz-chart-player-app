import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { pcToName, type Chart, type HarmonicFunction, type NoteGuide } from "@jcp/core";
import type { FunctionFaces } from "../lib/functionFaces";
import { prettySymbol } from "./ChartView";
import { ImprovKeyboard } from "./ImprovKeyboard";
import { ROLE_WORDS, type MelodyReadout } from "./ImprovPanel";
import { Sheet, type NoteContext } from "./Sheet";
import { ShortsVideo } from "./ShortsVideo";
import { inFrame, SAFE } from "../lib/shortsLayout";
import { videoFormat } from "../lib/stageVideo";

interface Props {
  chart: Chart;
  title: string;
  subtitle: string;
  contextFor: (barIndex: number, beatInBar: number, midi: number) => NoteContext | null;
  showDegrees: boolean;
  setShowDegrees: (on: boolean) => void;
  barsPerRow: 2 | 4;
  setBarsPerRow: (n: 2 | 4) => void;
  /** Tonics and dominants set in typefaces of their own on the sheet: each chord's function in chart
   *  order, and the faces (both null when off). */
  functions: (HarmonicFunction | null)[] | null;
  faces: FunctionFaces | null;
  functionMarks: boolean;
  setFunctionMarks: (on: boolean) => void;
  guide: NoteGuide | null;
  melody: MelodyReadout | null;
  /** Keyboard: lowest note shown (a C), how many octaves, and whether other keys are locked. */
  low: number;
  octaves: number;
  lock: boolean;
  /** A written bass line: the second keyboard's lowest note (a C), the note sounding, and its ids on the sheet. */
  bassLow: number | null;
  bassOctaves: number;
  bassMidi: number | null;
  bassIds: string[] | null;
  /** What the bass keyboard shows: the chord's guide, or over no chord the one the bass line spells out. */
  bassGuide: NoteGuide | null;
  onNoteOn: (midi: number) => void;
  onNoteOff: (midi: number) => void;
  playing: boolean;
  /** Bar being played (-1 when stopped) and the melody note sounding, for the video. */
  playingBar: number;
  nowIds: string[] | null;
  /** The mix that will be heard and recorded, as set in the settings: "Melody 75 · Piano 60 · …". */
  mix: string;
  /** How long one chorus lasts, in seconds. */
  seconds: number;
  /** For the video: the beat a looping chorus is recorded from (the pickup, if there is one), the
   *  beats played before it to get going, and the length of the chorus. */
  loopFrom: number;
  leadInBeats: number;
  formBeats: number;
  onPlayLoop: (fromBeat: number) => Promise<void>;
  /** Unlock audio; must be called from the tap itself. */
  onPrepare: () => Promise<void>;
  onPlay: () => void;
  onStop: () => void;
  onExit: () => void;
  /** The scrolling box around the sheet, which the playback highlight scrolls. */
  sheetScroll: React.RefObject<HTMLElement | null>;
  onSheetDraw: () => void;
}

const TITLE_HEIGHT = 26;
/** Silence between tapping Start and the first note, so the recording opens on a clean screen. */
const LEAD_IN_MS = 1200;

interface Zones {
  /** Top of the clear area, in viewport pixels. */
  top: number;
  /** Below this the right-hand buttons begin. */
  split: number;
  /** Bottom of the clear area. */
  bottom: number;
  /** Width cut from each side on a tall phone. */
  side: number;
  /** Width of the strip on the right taken by the buttons (and the cut). */
  right: number;
}

/**
 * A screen recording captures the whole screen, including whatever sits above
 * this page (status bar, the host app's toolbar). The page runs to the bottom
 * of the screen, so the difference in height is what lies above it.
 */
function measureZones(): Zones {
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const sh = window.screen?.height ?? vh;
  const above = sh - vh;
  const known = vh > vw && above >= 0 && above < sh * 0.25;
  const offset = known ? above : 0;
  const screen = known ? sh : vh;
  // The recording is of the whole screen; YouTube keeps the middle 9:16 of it.
  const at = (part: number) => Math.round(inFrame(part, screen / vw) * screen - offset);
  return {
    top: Math.max(8, at(SAFE.top)),
    split: at(SAFE.buttonsFrom),
    bottom: at(SAFE.bottom),
    side: Math.round(SAFE.side * vw),
    right: Math.round((1 - SAFE.buttonsLeft) * vw),
  };
}

/**
 * Shorts mode: the sheet and the keyboard on a bare stage, laid out to stay
 * clear of YouTube's own buttons and captions, for screen-recording a Short.
 * Nothing else is on screen while the tune plays; a tap on the sheet stops it
 * and brings the controls back.
 */
export function ShortsStage(p: Props) {
  const [zones, setZones] = useState(measureZones);
  const [controls, setControls] = useState(true);
  const [guides, setGuides] = useState(false);
  const [filming, setFilming] = useState(false);
  const [canFilm] = useState(() => videoFormat() !== null);
  const leadIn = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    const update = () => setZones(measureZones());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // When the tune has played through, leave a clean frame for a moment, then bring the controls back.
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (wasPlaying.current && !p.playing) {
      const t = setTimeout(() => setControls(true), 2000);
      wasPlaying.current = false;
      return () => clearTimeout(t);
    }
    wasPlaying.current = p.playing;
  }, [p.playing]);
  useEffect(() => () => void (leadIn.current && clearTimeout(leadIn.current)), []);

  const start = () => {
    void p.onPrepare();
    setControls(false);
    p.sheetScroll.current?.scrollTo({ top: 0 });
    leadIn.current = setTimeout(() => {
      leadIn.current = null;
      p.onPlay();
    }, LEAD_IN_MS);
  };
  const halt = () => {
    if (leadIn.current) clearTimeout(leadIn.current);
    leadIn.current = null;
    if (p.playing) p.onStop();
    setControls(true);
  };
  // A tap anywhere but the keys (which stay playable) stops the tune, or shows and hides the controls.
  const onStageTap = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".keys, .shorts-controls, .shorts-video")) return;
    if (p.playing || leadIn.current) halt();
    else setControls((v) => !v);
  };

  const sheetTop = zones.top + TITLE_HEIGHT;
  const sheetHeight = Math.max(80, zones.split - sheetTop);
  const lowerTop = zones.split + 8;
  const g = p.guide;

  return (
    <div className="shorts" onClick={onStageTap}>
      <div className="shorts-title" style={{ top: zones.top, height: TITLE_HEIGHT, left: zones.side, right: zones.side }}>
        <strong>{p.title}</strong>
        <span>{p.subtitle}</span>
      </div>

      <div className="shorts-sheet" ref={p.sheetScroll as React.Ref<HTMLDivElement>} style={{ top: sheetTop, height: sheetHeight, left: zones.side, right: zones.side }}>
        <Sheet
          chart={p.chart}
          contextFor={p.contextFor}
          showDegrees={p.showDegrees}
          layout="stage"
          barsPerRow={p.barsPerRow}
          stageHeight={sheetHeight}
          onDraw={p.onSheetDraw}
          functions={p.functions}
          faces={p.faces}
        />
      </div>

      <div className="shorts-lower" style={{ top: lowerTop, height: Math.max(90, zones.bottom - lowerTop), left: zones.side, right: zones.right }}>
        <div className="shorts-now">
          <span className="now-symbol">{g ? prettySymbol(g.chordSymbol) : "–"}</span>
          {g && <span className="shorts-scale">{pcToName(g.scaleRoot)} {g.scale.name}</span>}
          {p.melody && (
            <span className={`melody-chip role-${p.melody.role}`}>
              ♪ {p.melody.name.replace(/b(?=\d)/, "♭").replace(/#/, "♯")} · <strong>{p.melody.degree}</strong>
              <span className="melody-role">{ROLE_WORDS[p.melody.role]}</span>
            </span>
          )}
        </div>
        <div className={p.bassLow !== null ? "keys-split" : "keys-one"}>
  <ImprovKeyboard guide={g} view="keys" low={p.low} octaves={p.octaves} lock={p.lock} melodyMidi={p.melody?.midi ?? null} onNoteOn={p.onNoteOn} onNoteOff={p.onNoteOff} />
          {p.bassLow !== null && (
            <ImprovKeyboard guide={p.bassGuide ?? g} view="keys" low={p.bassLow} octaves={p.bassOctaves} lock={p.lock} melodyMidi={p.bassMidi} labelNow onNoteOn={p.onNoteOn} onNoteOff={p.onNoteOff} />
          )}
        </div>
      </div>

      {guides && controls && (
        <div className="shorts-guides" aria-hidden="true">
          <div style={{ top: 0, height: zones.top, left: 0, right: 0 }}>{zones.top >= 26 && <span>cut off, or under YouTube's top bar</span>}</div>
          <div style={{ top: zones.top, height: zones.bottom - zones.top, left: 0, width: zones.side }} />
          <div style={{ top: zones.top, height: zones.split - zones.top, right: 0, width: zones.side }} />
          <div style={{ top: zones.split, height: zones.bottom - zones.split, right: 0, width: zones.right }}><span>buttons</span></div>
          <div style={{ top: zones.bottom, bottom: 0, left: 0, right: 0 }}><span>channel, caption, navigation</span></div>
        </div>
      )}

      {controls && (
        <div className="shorts-controls" style={{ maxHeight: Math.max(150, window.innerHeight - zones.bottom - 18) }}>
          <div className="shorts-controls-row">
            <button className="btn primary shorts-start" onClick={start}>▶ Start</button>
            {canFilm && (
              <button className="btn shorts-save" onClick={() => (void p.onPrepare(), setFilming(true))}>
                Save video
              </button>
            )}
            <button className="btn" onClick={p.onExit}>Exit</button>
          </div>
          <div className="shorts-controls-row">
            <div className="segmented small" role="group" aria-label="How much of the sheet is shown">
              <button className={p.barsPerRow === 4 ? "on" : ""} onClick={() => p.setBarsPerRow(4)}>Full sheet</button>
              <button className={p.barsPerRow === 2 ? "on" : ""} onClick={() => p.setBarsPerRow(2)}>Large notes</button>
            </div>
            <label className="toggle">
              <input type="checkbox" checked={p.showDegrees} onChange={(e) => p.setShowDegrees(e.target.checked)} />
              Degrees
            </label>
            <label className="toggle" title="Set tonic and dominant chords in typefaces of their own">
              <input type="checkbox" checked={p.functionMarks} onChange={(e) => p.setFunctionMarks(e.target.checked)} />
              Function
            </label>
            <label className="toggle">
              <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} />
              Guide
            </label>
          </div>
          <p className="hint shorts-mix">Mix: {p.mix} <span>(change it in the settings before coming here)</span></p>
          <p className="hint">
            {canFilm ? "Save video records exactly one chorus, so the Short loops in time, and gives you the finished file. Or record the screen yourself: " : ""}
            Start your screen recording, then tap Start. This panel disappears, the tune plays once, and a tap on the sheet stops it. Upload the
            recording uncropped: the layout already leaves room for YouTube's top bar, buttons and caption.
          </p>
        </div>
      )}

      {filming && (
        <ShortsVideo
          chart={p.chart}
          title={p.title}
          subtitle={p.subtitle}
          contextFor={p.contextFor}
          showDegrees={p.showDegrees}
          barsPerRow={p.barsPerRow}
          functions={p.functions}
          faces={p.faces}
          guide={p.guide}
          melody={p.melody}
          low={p.low}
          bassLow={p.bassLow}
          bassOctaves={p.bassOctaves}
          bassMidi={p.bassMidi}
          bassIds={p.bassIds}
          bassGuide={p.bassGuide}
          octaves={p.octaves}
          lock={p.lock}
          playing={p.playing}
          playingBar={p.playingBar}
          nowIds={p.nowIds}
          seconds={p.seconds}
          loopFrom={p.loopFrom}
          leadInBeats={p.leadInBeats}
          formBeats={p.formBeats}
          onPrepare={p.onPrepare}
          onPlayLoop={p.onPlayLoop}
          onStop={p.onStop}
          onClose={() => setFilming(false)}
        />
      )}
    </div>
  );
}
