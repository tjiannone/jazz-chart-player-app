import { useCallback, useEffect, useRef, useState } from "react";
import type { Chart, NoteGuide } from "@jcp/core";
import { engine } from "../audio/engine";
import { captureSheet, saveFile, SHEET_BOX, StageRenderer, VIDEO, videoFormat, type StageState } from "../lib/stageVideo";
import { ROLE_WORDS, type MelodyReadout } from "./ImprovPanel";
import { Sheet, type NoteContext } from "./Sheet";

interface Props {
  chart: Chart;
  title: string;
  subtitle: string;
  contextFor: (barIndex: number, beatInBar: number, midi: number) => NoteContext | null;
  showDegrees: boolean;
  barsPerRow: 2 | 4;
  guide: NoteGuide | null;
  melody: MelodyReadout | null;
  low: number;
  octaves: number;
  lock: boolean;
  playing: boolean;
  playingBar: number;
  nowIds: string[] | null;
  /** How long one pass of the tune lasts, in seconds. */
  seconds: number;
  onPrepare: () => Promise<void>;
  onPlay: () => void;
  onStop: () => void;
  onClose: () => void;
}

type Phase = "preparing" | "recording" | "finishing" | "ready" | "failed";

/** A still picture before the first note and after the last has rung, so the cut is clean at both ends. */
const LEAD_MS = 450;
const TAIL_MS = 350;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Makes the video. The stage is drawn on a canvas (shown here as it records)
 * and recorded with the sound, in real time, while the tune plays once. The
 * result starts just before the first note and ends when the last has rung:
 * nothing to trim.
 */
export function ShortsVideo(p: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("preparing");
  const [problem, setProblem] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<{ blob: Blob; extension: string; seconds: number } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [drawn, setDrawn] = useState(0);
  const [attempt, setAttempt] = useState(0);

  // The frame loop reads the latest props without restarting.
  const state = useRef<StageState>(null as unknown as StageState);
  state.current = {
    title: p.title,
    subtitle: p.subtitle,
    guide: p.guide,
    melody: p.melody ? { ...p.melody, roleWord: ROLE_WORDS[p.melody.role] } : null,
    bar: p.playingBar,
    nowIds: p.nowIds ?? [],
    low: p.low,
    octaves: p.octaves,
    lock: p.lock,
  };
  const playing = useRef(p.playing);
  playing.current = p.playing;
  const recorder = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  // Stable, so the hidden sheet is drawn once and not on every tick of the clock below.
  const onSheetDraw = useCallback(() => setDrawn((n) => n + 1), []);
  const callbacks = useRef(p);
  callbacks.current = p;

  // 1. Once the hidden sheet has been drawn, turn it into pictures and start recording.
  useEffect(() => {
    if (!drawn || !source.current || !canvas.current) return;
    const format = videoFormat();
    if (!format) {
      setProblem("This browser can't record video.");
      setPhase("failed");
      return;
    }
    let dead = false; // this attempt was cancelled or replaced
    let frame = 0;
    let shown = 0;
    let lead: ReturnType<typeof setTimeout> | undefined;
    let stream: MediaStream | null = null;
    const chunks: Blob[] = [];

    (async () => {
      await callbacks.current.onPrepare();
      const sheet = await captureSheet(source.current!);
      if (dead) return;
      const renderer = new StageRenderer(canvas.current!, sheet);
      let last = 0;
      const tick = (now: number) => {
        frame = requestAnimationFrame(tick);
        if (now - last < 1000 / VIDEO.fps - 2) return;
        last = now;
        renderer.draw(state.current, now);
        if (started.current && now - shown > 250) {
          shown = now;
          setElapsed((performance.now() - started.current) / 1000);
        }
      };
      renderer.draw(state.current, performance.now());
      frame = requestAnimationFrame(tick);

      const video = canvas.current!.captureStream(VIDEO.fps);
      stream = new MediaStream([...video.getVideoTracks(), ...engine.captureAudio().getAudioTracks()]);
      const rec = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 160_000 });
      recorder.current = rec;
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onerror = () => {
        setProblem("Recording stopped unexpectedly.");
        setPhase("failed");
      };
      rec.onstop = () => {
        cancelAnimationFrame(frame);
        engine.releaseAudio();
        stream?.getVideoTracks().forEach((t) => t.stop());
        if (dead) return;
        const blob = new Blob(chunks, { type: rec.mimeType || format.mime });
        if (blob.size < 1000) {
          setProblem("Nothing was recorded. This browser may not support recording here.");
          setPhase("failed");
          return;
        }
        const extension = /mp4/.test(rec.mimeType || format.mime) ? "mp4" : "webm";
        setResult({ blob, extension, seconds: (performance.now() - started.current) / 1000 });
        setPhase("ready");
      };
      rec.start(1000);
      started.current = performance.now();
      setPhase("recording");
      lead = setTimeout(() => callbacks.current.onPlay(), LEAD_MS);
    })().catch((e) => {
      setProblem(e instanceof Error ? e.message : "The video couldn't be made.");
      setPhase("failed");
    });

    return () => {
      dead = true;
      clearTimeout(lead);
      cancelAnimationFrame(frame);
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      recorder.current = null;
      engine.releaseAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn > 0, attempt]);

  // 2. When the tune has played through, let the last frame sit for a moment, then stop.
  const heard = useRef(false);
  useEffect(() => {
    if (phase !== "recording") return;
    if (p.playing) heard.current = true;
    else if (heard.current) {
      heard.current = false;
      setPhase("finishing");
    }
  }, [p.playing, phase]);
  useEffect(() => {
    if (phase !== "finishing") return;
    const t = setTimeout(() => recorder.current?.state === "recording" && recorder.current.stop(), TAIL_MS);
    return () => clearTimeout(t);
  }, [phase]);

  const close = () => {
    if (playing.current) p.onStop();
    p.onClose();
  };
  const again = () => {
    if (playing.current) p.onStop();
    setResult(null);
    setSaved(null);
    setProblem(null);
    setElapsed(0);
    started.current = 0;
    heard.current = false;
    setPhase("preparing");
    setAttempt((n) => n + 1);
  };
  const save = async () => {
    if (!result) return;
    setSaving(true);
    const name = `${p.title.replace(/[^\w\- ]+/g, "").trim() || "tune"}.${result.extension}`;
    const outcome = await saveFile(result.blob, name);
    setSaving(false);
    setSaved(outcome.ok ? "Saved. From the share sheet you can keep it in Photos or send it straight to YouTube." : outcome.message);
  };

  return (
    <div className="shorts-video" role="dialog" aria-label="Save video">
      {/* The sheet the video is drawn from: laid out off screen at the video's proportions. */}
      <div className="shorts-sheet shorts-video-source" ref={source} style={{ width: SHEET_BOX.width, height: SHEET_BOX.height }}>
        <Sheet
          chart={p.chart}
          contextFor={p.contextFor}
          showDegrees={p.showDegrees}
          layout="stage"
          barsPerRow={p.barsPerRow}
          stageHeight={SHEET_BOX.height}
          onDraw={onSheetDraw}
        />
      </div>
      <canvas ref={canvas} className="shorts-video-canvas" />
      <div className="shorts-video-bar">
        {phase === "preparing" && <span>Getting ready…</span>}
        {(phase === "recording" || phase === "finishing") && (
          <>
            <span className="rec-dot" aria-hidden="true" />
            <span>
              Recording {clock(elapsed)} of about {clock(p.seconds + (LEAD_MS + TAIL_MS) / 1000)}. Keep this screen open.
            </span>
            <button className="btn small" onClick={close}>Cancel</button>
          </>
        )}
        {phase === "ready" && result && (
          <>
            <span>
              {saved ?? `Video ready: ${clock(result.seconds)}, ${(result.blob.size / 1048576).toFixed(1)} MB, ${VIDEO.width}×${VIDEO.height} ${result.extension.toUpperCase()}.`}
            </span>
            <div className="shorts-video-actions">
              <button className="btn primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</button>
              <button className="btn" onClick={again}>Record again</button>
              <button className="btn" onClick={close}>Close</button>
            </div>
          </>
        )}
        {phase === "failed" && (
          <>
            <span>{problem} You can still record the screen instead.</span>
            <button className="btn" onClick={close}>Close</button>
          </>
        )}
      </div>
    </div>
  );
}
