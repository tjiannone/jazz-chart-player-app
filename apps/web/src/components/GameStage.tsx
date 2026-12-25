import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CanvasContext, Glyph } from "vexflow";
import {
  chordSlots,
  gameNotes,
  GameRun,
  keySignatureSteps,
  laneRange,
  type Arrangement,
  type Chart,
  type GameEvent,
  type GameNote,
  type GameResult,
  type Judgement,
  type ParsedKey,
} from "@jcp/core";
import { engine } from "../audio/engine";
import { usePersistentState } from "../lib/usePersistentState";
import { prettySymbol } from "./ChartView";

/**
 * Game: the tune's melody as a game, played by touch on the staff itself. The treble staff
 * fills the screen; the notes of the melody travel along it, each on its own line or space,
 * toward a line near the left. Touch a note's line or space as it reaches the line and it
 * sounds over the band; keep a finger on a long note to its end. The rules are in
 * packages/core/src/game.ts; this draws them and feeds them touches.
 */

interface Props {
  chart: Chart;
  title: string;
  /** The tune as it will be played: with a count-in, once through. */
  arrangement: Arrangement;
  tempo: number;
  setTempo: (bpm: number) => void;
  musicKey: ParsedKey | null;
  onExit: () => void;
}

interface GameSettings {
  level: "easy" | "normal";
  /** 1 (the notes come slowly, close together) to 5 (fast, far apart). */
  speed: number;
  /** How late a touch is taken to be, in milliseconds: set by the tap test. */
  offset: number;
}

/** Seconds of music between the right edge and the line, for each speed. */
const AHEAD = [3.4, 2.7, 2.1, 1.6, 1.2];

const COLOURS: Record<Judgement, string> = { perfect: "#f2c14e", great: "#6fd3c7", good: "#9fb2cc", miss: "#e07a7a" };
const WORDS: Record<Judgement, string> = { perfect: "Perfect", great: "Great", good: "Good", miss: "Miss" };

interface Effect {
  step: number;
  judgement: Judgement;
  /** What to write: the judgement, or "Held" / "Let go" for a long note. */
  word: string;
  at: number;
}

interface Geometry {
  w: number;
  h: number;
  lane: number;
  /** The row of the bottom line of the staff. */
  y0: number;
  nowX: number;
  speed: number;
  low: number;
  high: number;
}

function geometry(w: number, h: number, low: number, high: number, ahead: number): Geometry {
  const lanes = high - low + 1;
  // Room above for the chord symbols and the score, and a little below.
  const lane = Math.max(10, Math.min(30, (h - 84) / (lanes + 0.6)));
  // (A little below the middle, where a tall screen leaves room: nearer the thumbs.)
  const top = 62 + Math.max(0, (h - 84 - lanes * lane) * 0.56);
  const y0 = top + (high + 0.5) * lane;
  const nowX = Math.round(Math.max(96, Math.min(w * 0.3, 240)));
  return { w, h, lane, y0, nowX, speed: (w - nowX) / ahead, low, high };
}

const yOf = (g: Geometry, step: number) => g.y0 - step * g.lane;

/** A music sign from the notation font, its origin on a staff position. */
function glyph(ctx: CanvasRenderingContext2D, code: string, x: number, y: number, spacing: number, fill: string): void {
  try {
    ctx.fillStyle = fill;
    Glyph.renderGlyph(new CanvasContext(ctx), x, y, 3.9 * spacing, code);
  } catch {
    /* (the font isn't there: go without the sign) */
  }
}

export function GameStage({ chart, title, arrangement, tempo, setTempo, musicKey, onExit }: Props) {
  const [settings, setSettings] = usePersistentState<GameSettings>("game", { level: "easy", speed: 3, offset: 0 });
  const [best, setBest] = usePersistentState<Record<string, { score: number; accuracy: number; rank: string }>>("gameBest", {});
  const [phase, setPhase] = useState<"ready" | "playing" | "results" | "taptest">("ready");
  const [result, setResult] = useState<GameResult | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [tapNote, setTapNote] = useState<string | null>(null);

  const spb = 60 / tempo;
  const notes = useMemo(() => gameNotes(chart, arrangement, tempo, musicKey), [chart, arrangement, tempo, musicKey]);
  const range = useMemo(() => laneRange(notes), [notes]);
  const chords = useMemo(() => chordSlots(chart).map((s) => ({ time: s.startBeat * spb, symbol: prettySymbol(s.symbol) })), [chart, spb]);
  const bars = useMemo(() => arrangement.timing.map((b) => ({ time: b.startBeat * spb, number: b.number })), [arrangement, spb]);
  const keySigns = useMemo(() => keySignatureSteps(musicKey), [musicKey]);
  const endTime = arrangement.totalBeats * spb;
  /** Where the count-in begins and ends, in seconds of the chart (it ends where the first full bar starts). */
  const countFrom = (arrangement.pickupBeats - arrangement.countInBeats) * spb;
  const countTo = arrangement.pickupBeats * spb;
  const bestKey = `${chart.title ?? "untitled"}|${settings.level}`;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const run = useRef<GameRun | null>(null);
  const effects = useRef<Effect[]>([]);
  /** The lane under each finger that is down. */
  const fingers = useRef(new Map<number, number>());
  /** Long notes sounding under a finger, by note. */
  const sounding = useRef(new Map<number, number>());
  /** Tapped notes still ringing, each with the moment of the audio clock it ends. */
  const ringing = useRef<{ midi: number; until: number }[]>([]);
  const size = useRef({ w: 0, h: 0 });
  const live = useRef({ settings, notes, range, chords, bars, keySigns, spb, endTime, countFrom, countTo, phase });
  live.current = { settings, notes, range, chords, bars, keySigns, spb, endTime, countFrom, countTo, phase };

  // --- drawing -------------------------------------------------------------

  const draw = useCallback((t: number) => {
    const canvas = canvasRef.current;
    const { w, h } = size.current;
    if (!canvas || w === 0) return;
    const ctx = canvas.getContext("2d")!;
    const L = live.current;
    const g = geometry(w, h, L.range.low, L.range.high, AHEAD[L.settings.speed - 1] ?? AHEAD[2]!);
    const dpr = canvas.width / w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const xOf = (time: number) => g.nowX + (time - t) * g.speed;
    const game = run.current;
    const spacing = g.lane * 2;
    const staffTop = yOf(g, 8);
    const staffBottom = yOf(g, 0);

    // The staff, and faint lines where ledger lines would be, so that a lane outside it can be found.
    ctx.lineWidth = 1.5;
    for (let step = L.range.low; step <= L.range.high; step++) {
      if (step % 2 !== 0) continue;
      const on = step >= 0 && step <= 8;
      ctx.strokeStyle = on ? "rgba(233,236,242,0.6)" : "rgba(233,236,242,0.13)";
      ctx.setLineDash(on ? [] : [4, 7]);
      ctx.beginPath();
      ctx.moveTo(0, yOf(g, step));
      ctx.lineTo(w, yOf(g, step));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Bar lines with their numbers, and the chords over them.
    ctx.textBaseline = "alphabetic";
    for (const b of L.bars) {
      const x = xOf(b.time);
      if (x < g.nowX - 4 || x > w + 4) continue;
      ctx.strokeStyle = "rgba(233,236,242,0.32)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, staffTop);
      ctx.lineTo(x, staffBottom);
      ctx.stroke();
      if (b.number > 0) {
        ctx.fillStyle = "rgba(141,147,163,0.9)";
        ctx.font = "11px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(String(b.number), x + 4, staffTop - 5);
      }
    }
    const chordY = Math.max(52, yOf(g, L.range.high) - g.lane * 0.5 - 6);
    ctx.font = "600 17px system-ui, sans-serif";
    ctx.textAlign = "left";
    // (The chord sounding now is written at the line: one on its way is not written over it.)
    let chordNow: string | null = null;
    for (const c of L.chords) if (xOf(c.time) <= g.nowX) chordNow = c.symbol;
    let clearFrom = g.nowX + (chordNow && L.phase === "playing" ? ctx.measureText(chordNow).width + 26 : 0);
    for (const c of L.chords) {
      const x = xOf(c.time);
      if (x <= g.nowX || x > w + 10 || x - 2 < clearFrom) continue;
      ctx.fillStyle = "#e9ecf2";
      ctx.fillText(c.symbol, x - 2, chordY);
      clearFrom = x + ctx.measureText(c.symbol).width + 10;
    }

    // The notes: tails of long notes first, then heads.
    const rx = g.lane * 0.98;
    const ry = g.lane * 0.76;
    const visible: GameNote[] = [];
    for (const n of L.notes) {
      const x1 = xOf(n.time + (n.hold ? n.duration : 0));
      if (x1 < -rx * 3) continue;
      if (xOf(n.time) > w + rx * 3) break;
      visible.push(n);
    }
    for (const n of visible) {
      if (!n.hold) continue;
      const state = game?.state[n.index] ?? "waiting";
      if (state === "held" || state === "missed") continue;
      const y = yOf(g, n.step);
      const from = state === "holding" ? g.nowX : xOf(n.time);
      const to = xOf(n.time + n.duration);
      if (to <= from) continue;
      ctx.fillStyle = state === "holding" ? "rgba(111,211,199,0.9)" : state === "dropped" ? "rgba(224,122,122,0.3)" : "rgba(111,211,199,0.38)";
      const half = g.lane * 0.42;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(from, y - half, to - from, half * 2, half);
      else ctx.rect(from, y - half, to - from, half * 2);
      ctx.fill();
    }
    for (const n of visible) {
      const state = game?.state[n.index] ?? "waiting";
      if (state === "hit" || state === "held") continue;
      const x = state === "holding" ? g.nowX : xOf(n.time);
      const y = yOf(g, n.step);
      const gone = state === "missed" || state === "dropped";
      if (gone && x < g.nowX - rx * 4) continue;
      ctx.globalAlpha = gone ? 0.38 : 1;
      // Ledger lines, for a note outside the staff.
      ctx.strokeStyle = "rgba(233,236,242,0.75)";
      ctx.lineWidth = 1.5;
      for (let s = -2; s >= n.step - (n.step % 2 === 0 ? 0 : 1) && n.step < -1; s -= 2) {
        ctx.beginPath();
        ctx.moveTo(x - rx * 1.5, yOf(g, s));
        ctx.lineTo(x + rx * 1.5, yOf(g, s));
        ctx.stroke();
      }
      for (let s = 10; s <= n.step - (n.step % 2 === 0 ? 0 : 1) && n.step > 9; s += 2) {
        ctx.beginPath();
        ctx.moveTo(x - rx * 1.5, yOf(g, s));
        ctx.lineTo(x + rx * 1.5, yOf(g, s));
        ctx.stroke();
      }
      // The note as it is written: a stem (none on a whole note), a flag or two on the short ones,
      // an open head on a half note or longer, a dot on a dotted one.
      const colour = gone ? "#e07a7a" : n.hold ? "#6fd3c7" : "#f4efe2";
      const up = n.step < 4;
      if (n.beats < 3.5) {
        const sx = up ? x + rx * 0.9 : x - rx * 0.9;
        const from = up ? y - ry * 0.3 : y + ry * 0.3;
        const tip = up ? y - g.lane * 5.4 : y + g.lane * 5.4;
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(2, g.lane * 0.11);
        ctx.beginPath();
        ctx.moveTo(sx, from);
        ctx.lineTo(sx, tip);
        ctx.stroke();
        // (Flags are drawn small for the size of the heads: at their true size they would cover the notes that follow.)
        if (n.beats < 0.875) glyph(ctx, n.beats < 0.3 ? (up ? "flag16thUp" : "flag16thDown") : up ? "flag8thUp" : "flag8thDown", sx - ctx.lineWidth / 2, tip, spacing * 0.58, colour);
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.33);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#0d0f14";
      ctx.stroke();
      if (n.beats >= 1.75) {
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.66, ry * 0.42, -0.25, 0, Math.PI * 2);
        ctx.fillStyle = "#0d0f14";
        ctx.fill();
      }
      ctx.restore();
      if ([0.75, 1.5, 3].some((v) => Math.abs(n.beats - v) < 0.02)) {
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.arc(x + rx * 1.45, y - (n.step % 2 === 0 ? g.lane * 0.5 : 0), g.lane * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Its sign, where one is written.
      if (n.sign) {
        const code = n.sign === "sharp" ? "accidentalSharp" : n.sign === "flat" ? "accidentalFlat" : "accidentalNatural";
        glyph(ctx, code, x - rx - spacing * 0.95, y, spacing * 0.8, gone ? "#e07a7a" : "#f4efe2");
      }
      ctx.globalAlpha = 1;
    }

    // Left of the line: what has gone by is dimmed, under the clef and the key.
    const veil = ctx.createLinearGradient(0, 0, g.nowX, 0);
    veil.addColorStop(0, "rgba(13,15,20,0.96)");
    veil.addColorStop(0.75, "rgba(13,15,20,0.8)");
    veil.addColorStop(1, "rgba(13,15,20,0.35)");
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, g.nowX, h);
    // The clef, its curl on the G line: as large as the staff where there is room, smaller where there is not.
    const clefSpacing = Math.min(spacing, (g.nowX - (L.keySigns.length ? 44 : 14)) / 2.8, (h - 3 - yOf(g, 2)) / 2.75, (yOf(g, 2) - 3) / 4.4);
    glyph(ctx, "gClef", 5, yOf(g, 2), clefSpacing, "rgba(233,236,242,0.4)");
    // The key signature, each sign on its own line or space, close to the line.
    L.keySigns.forEach((k, i) => {
      const code = k.sign === "sharp" ? "accidentalSharp" : "accidentalFlat";
      glyph(ctx, code, g.nowX - 22 - (i % 2) * 15, yOf(g, k.step), Math.min(spacing * 0.62, 22), "rgba(233,236,242,0.85)");
    });

    // The lanes under the fingers.
    for (const lane of fingers.current.values()) {
      ctx.fillStyle = "rgba(242,193,78,0.16)";
      ctx.fillRect(0, yOf(g, lane) - g.lane / 2, w, g.lane);
      ctx.strokeStyle = "rgba(242,193,78,0.9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(g.nowX, yOf(g, lane), rx * 1.25, ry * 1.25, -0.33, 0, Math.PI * 2);
      ctx.stroke();
    }

    // The line the notes are played at.
    ctx.shadowColor = "#f2c14e";
    ctx.shadowBlur = 12;
    ctx.strokeStyle = "#f2c14e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(g.nowX, yOf(g, L.range.high) - g.lane * 0.6);
    ctx.lineTo(g.nowX, yOf(g, L.range.low) + g.lane * 0.6);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // The chord sounding now, over the line.
    if (chordNow && L.phase === "playing") {
      ctx.fillStyle = "#f2c14e";
      ctx.font = "700 19px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(chordNow, g.nowX + 8, chordY);
    }

    // What each touch came to: a ring where it landed and a word that rises from it.
    const nowMs = performance.now();
    effects.current = effects.current.filter((e) => nowMs - e.at < 650);
    for (const e of effects.current) {
      const age = (nowMs - e.at) / 650;
      const y = yOf(g, e.step);
      ctx.globalAlpha = 1 - age;
      ctx.strokeStyle = COLOURS[e.judgement];
      ctx.lineWidth = 4 * (1 - age) + 1;
      if (e.judgement !== "miss") {
        ctx.beginPath();
        ctx.ellipse(g.nowX, y, rx * (1.1 + age * 1.6), ry * (1.1 + age * 1.6), -0.33, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = COLOURS[e.judgement];
      ctx.font = "700 16px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(e.word, g.nowX + rx * 1.6, y - g.lane * 0.9 - age * 18);
      ctx.globalAlpha = 1;
    }

    // Score, combo, and how far through the tune.
    if (L.phase === "playing" && game) {
      ctx.fillStyle = "#e9ecf2";
      ctx.font = "700 20px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(game.score.toLocaleString("en-US"), w - 12, 24);
      if (game.combo >= 2) {
        ctx.textAlign = "center";
        ctx.fillStyle = "#f2c14e";
        ctx.font = "800 22px system-ui, sans-serif";
        ctx.fillText(`${game.combo}`, w / 2, 22);
        ctx.fillStyle = "rgba(141,147,163,0.95)";
        ctx.font = "600 10px system-ui, sans-serif";
        ctx.fillText("COMBO", w / 2, 34);
      }
      const done = Math.max(0, Math.min(1, t / L.endTime));
      ctx.fillStyle = "rgba(233,236,242,0.14)";
      ctx.fillRect(0, 0, w, 3);
      ctx.fillStyle = "#f2c14e";
      ctx.fillRect(0, 0, w * done, 3);
      // The count-in: the beats left before the tune's first full bar.
      if (t < L.countTo && t >= L.countFrom - 0.05) {
        const left = Math.max(1, Math.ceil((L.countTo - t) / L.spb - 1e-6));
        // Over the staff where there is room above it; else across it, faintly.
        const room = chordY - 34;
        ctx.textAlign = "center";
        ctx.fillStyle = room >= 64 ? "rgba(233,236,242,0.92)" : "rgba(233,236,242,0.3)";
        const px = Math.round(room >= 64 ? Math.min(120, room - 8) : Math.min(140, h * 0.4));
        ctx.font = `800 ${px}px system-ui, sans-serif`;
        ctx.fillText(String(left), (g.nowX + w) / 2, room >= 64 ? chordY - 26 : h / 2 + px * 0.35);
      }
    }
  }, []);

  // The picture's size follows the box it is in.
  useEffect(() => {
    const box = fieldRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const fit = () => {
      const r = box.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      size.current = { w: Math.round(r.width), h: Math.round(r.height) };
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      if (live.current.phase !== "playing") draw(live.current.countFrom);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [draw]);

  // Not playing: the tune stands still at its start, so the first notes can be seen.
  useEffect(() => {
    if (phase !== "playing") draw(countFrom);
  }, [phase, draw, countFrom, notes, settings.speed, range]);

  // --- what happens -------------------------------------------------------

  const take = useCallback((events: GameEvent[]) => {
    const game = run.current;
    if (!game) return;
    for (const e of events) {
      const n = game.notes[e.note]!;
      if (e.kind === "hit") {
        // (A tapped note still ringing gives way to the next: the tune is a line, not a chord.)
        for (const r of ringing.current) engine.leadOff(r.midi);
        ringing.current = [];
        engine.leadOn(n.midi);
        if (n.hold) sounding.current.set(n.index, n.midi);
        else ringing.current.push({ midi: n.midi, until: engine.clock() + Math.max(0.09, n.duration) });
        effects.current.push({ step: n.step, judgement: e.judgement!, word: WORDS[e.judgement!], at: performance.now() });
      } else if (e.kind === "miss") {
        effects.current.push({ step: n.step, judgement: "miss", word: "Miss", at: performance.now() });
      } else {
        const midi = sounding.current.get(n.index);
        if (midi !== undefined) engine.leadOff(midi);
        sounding.current.delete(n.index);
        if (e.kind === "dropped") effects.current.push({ step: n.step, judgement: "miss", word: "Let go", at: performance.now() });
      }
    }
  }, []);

  const silence = useCallback(() => {
    for (const midi of sounding.current.values()) engine.leadOff(midi);
    for (const r of ringing.current) engine.leadOff(r.midi);
    ringing.current = [];
    sounding.current.clear();
    fingers.current.clear();
  }, []);

  const finish = useCallback(() => {
    const game = run.current;
    engine.stop();
    silence();
    if (!game) return setPhase("ready");
    take(game.advance(Infinity));
    const r = game.result();
    setResult(r);
    const had = best[bestKey];
    const better = !had || r.score > had.score;
    setNewBest(better && r.score > 0);
    if (better && r.score > 0) setBest({ ...best, [bestKey]: { score: r.score, accuracy: r.accuracy, rank: r.rank } });
    run.current = null;
    setPhase("results");
  }, [best, bestKey, setBest, silence, take]);

  useEffect(() => engine.onEnded(() => live.current.phase === "playing" && finish()), [finish]);

  // The game's clock is the music's: every frame, see what has gone by, and draw.
  useEffect(() => {
    if (phase !== "playing") return;
    let frame = 0;
    const tick = () => {
      // One clock for the eye and for the judging: the music as the player has it now, a touch
      // being taken as `offset` late. So a note is on the line at the moment a touch on it is perfect.
      const beats = engine.position(engine.clock() - live.current.settings.offset / 1000);
      if (Number.isFinite(beats) && run.current) {
        const t = beats * live.current.spb;
        take(run.current.advance(t));
        // A tapped note sounds for as long as it is written, then stops by itself.
        const clock = engine.clock();
        ringing.current = ringing.current.filter((r) => r.until > clock || (engine.leadOff(r.midi), false));
        draw(t);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, draw, take]);

  // Leaving, however it happens: the band stops and nothing is left sounding.
  useEffect(
    () => () => {
      engine.stop();
      for (const midi of sounding.current.values()) engine.leadOff(midi);
      for (const r of ringing.current) engine.leadOff(r.midi);
    },
    [],
  );

  const start = async () => {
    await engine.init();
    engine.setTempo(tempo);
    engine.load(arrangement, false);
    run.current = new GameRun(notes, { lenient: settings.level === "easy" });
    effects.current = [];
    silence();
    setResult(null);
    engine.play();
    setPhase("playing");
  };

  const quit = () => {
    engine.stop();
    silence();
    run.current = null;
    setPhase("ready");
  };
  // Put out of sight mid-tune (a call, another app): the band has stopped, so the game does too.
  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && live.current.phase === "playing" && quit();
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- touches ------------------------------------------------------------

  /** The moment of a touch on the audio clock: now, less the time the event waited to be handled. */
  const clockOf = (e: React.PointerEvent) => engine.clock() - Math.max(0, Math.min(0.12, (performance.now() - e.nativeEvent.timeStamp) / 1000));
  /** The same moment as seconds of the tune, a touch being taken as `offset` late. */
  const tuneTime = (e: React.PointerEvent) => engine.position(clockOf(e) - settings.offset / 1000) * spb;
  const laneAt = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const { w, h } = size.current;
    const g = geometry(w, h, range.low, range.high, AHEAD[settings.speed - 1] ?? AHEAD[2]!);
    return Math.max(range.low, Math.min(range.high, Math.round((g.y0 - (e.clientY - box.top)) / g.lane)));
  };

  const down = (e: React.PointerEvent) => {
    if (phase !== "playing" || !run.current) return;
    try {
      // (So that a finger that slides off the staff is still followed.)
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* not a pointer that can be captured */
    }
    const lane = laneAt(e);
    fingers.current.set(e.pointerId, lane);
    const t = tuneTime(e);
    if (Number.isFinite(t)) take(run.current.touch(e.pointerId, lane, t));
  };
  const moved = (e: React.PointerEvent) => {
    if (phase !== "playing" || !run.current || !fingers.current.has(e.pointerId)) return;
    const lane = laneAt(e);
    if (fingers.current.get(e.pointerId) === lane) return;
    fingers.current.set(e.pointerId, lane);
    const t = tuneTime(e);
    if (Number.isFinite(t)) take(run.current.move(e.pointerId, lane, t));
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.delete(e.pointerId);
    if (phase !== "playing" || !run.current) return;
    const t = tuneTime(e);
    if (Number.isFinite(t)) take(run.current.release(e.pointerId, t));
  };

  // --- the tap test: how late this device hears a touch --------------------

  const tap = useRef<{ clicks: number[]; latency: number; taps: number[]; timer: ReturnType<typeof setTimeout> | undefined }>({ clicks: [], latency: 0, taps: [], timer: undefined });
  const tapTest = async () => {
    await engine.init();
    const first = engine.clock() + 1.1;
    const clicks = Array.from({ length: 10 }, (_, k) => first + k * 0.6);
    clicks.forEach((at, k) => engine.click(at, k % 4 === 0));
    tap.current = { clicks, latency: engine.outputLatency(), taps: [], timer: setTimeout(tapDone, (1.1 + 10 * 0.6 + 0.3) * 1000) };
    setTapNote(null);
    setPhase("taptest");
  };
  const tapDone = () => {
    const { clicks, latency, taps } = tap.current;
    // Each tap against the click it was meant for, as the click was heard; the first two clicks are for finding the beat.
    const late: number[] = [];
    for (const at of taps) {
      const k = clicks.reduce((bestK, c, i) => (Math.abs(c + latency - at) < Math.abs(clicks[bestK]! + latency - at) ? i : bestK), 0);
      const d = at - (clicks[k]! + latency);
      if (k >= 2 && Math.abs(d) < 0.28) late.push(d);
    }
    late.sort((a, b) => a - b);
    if (late.length >= 4) {
      const offset = Math.max(-150, Math.min(300, Math.round(late[late.length >> 1]! * 1000)));
      setSettings({ ...live.current.settings, offset });
      setTapNote(`Set to ${offset > 0 ? "+" : ""}${offset} ms, from ${late.length} taps.`);
    } else setTapNote("Too few taps landed near a click to tell. Tap once on every click.");
    setPhase("ready");
  };
  useEffect(() => () => clearTimeout(tap.current.timer), []);

  // For the tests that play the game by script: what there is to play, and where on the screen.
  useEffect(() => {
    const w = window as unknown as { __jcpTest?: boolean; __jcpGame?: unknown };
    if (!w.__jcpTest) return;
    w.__jcpGame = {
      notes,
      time: () => engine.position(engine.clock() - settings.offset / 1000) * spb,
      place: (step: number) => {
        const box = canvasRef.current!.getBoundingClientRect();
        const g = geometry(size.current.w, size.current.h, range.low, range.high, AHEAD[settings.speed - 1] ?? AHEAD[2]!);
        return { x: box.left + g.nowX + 30, y: box.top + yOf(g, step), lane: g.lane };
      },
      run: () => run.current && { state: [...run.current.state], score: run.current.score, combo: run.current.combo },
      clock: () => engine.clock(),
      clicks: () => tap.current.clicks,
      latency: () => engine.outputLatency(),
      engine,
    };
    return () => {
      delete w.__jcpGame;
    };
  }, [notes, range, settings.speed, settings.offset, spb]);

  const had = best[bestKey];
  const empty = notes.length === 0;
  const step = (key: "speed" | "offset", by: number, lo: number, hi: number) => setSettings({ ...settings, [key]: Math.max(lo, Math.min(hi, settings[key] + by)) });

  return (
    <div className="game">
      <div className="game-top">
        <button className="icon-btn" onClick={phase === "playing" ? quit : onExit} aria-label={phase === "playing" ? "Stop" : "Leave the game"}>✕</button>
        <strong className="game-title">{title}</strong>
        {phase !== "playing" && had && <span className="game-best">Best {had.score.toLocaleString("en-US")} · {had.rank}</span>}
      </div>
      <div className="game-field" ref={fieldRef}>
        <canvas
          ref={canvasRef}
          className="game-canvas"
          onPointerDown={down}
          onPointerMove={moved}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label="The staff: touch a note's line or space as the note reaches the line"
        />
      </div>

      {phase === "ready" && (
        <div className="game-panel" role="dialog" aria-label="Game">
          {empty ? (
            <>
              <p className="hint">This tune has no melody to play yet. Add one (Edit, or read a lead sheet that has it), then come back.</p>
              <button className="btn wide" onClick={onExit}>Back</button>
            </>
          ) : (
            <>
              <p className="hint game-how">
                Touch each note's line or space as the note reaches the gold line. Keep a finger on the long (green) notes to their end;
                slide to the next note if you like. Your touches play the tune.
              </p>
              <div className="game-row">
                <span className="game-label">Level</span>
                <div className="segmented small" role="group" aria-label="Level">
                  <button className={settings.level === "easy" ? "on" : ""} onClick={() => setSettings({ ...settings, level: "easy" })}>Easy</button>
                  <button className={settings.level === "normal" ? "on" : ""} onClick={() => setSettings({ ...settings, level: "normal" })}>Normal</button>
                </div>
                <span className="hint">{settings.level === "easy" ? "The line or space next door counts too." : "Only the note's own line or space counts."}</span>
              </div>
              <div className="game-row">
                <span className="game-label">Tempo</span>
                <button className="icon-btn small" onClick={() => setTempo(Math.max(40, tempo - 5))} aria-label="Slower">−</button>
                <span className="game-value">{tempo}</span>
                <button className="icon-btn small" onClick={() => setTempo(Math.min(300, tempo + 5))} aria-label="Faster">+</button>
                <span className="game-label">Note speed</span>
                <button className="icon-btn small" onClick={() => step("speed", -1, 1, 5)} disabled={settings.speed <= 1} aria-label="Notes come slower">−</button>
                <span className="game-value">{settings.speed}</span>
                <button className="icon-btn small" onClick={() => step("speed", 1, 1, 5)} disabled={settings.speed >= 5} aria-label="Notes come faster">+</button>
              </div>
              <div className="game-row">
                <span className="game-label">Timing</span>
                <button className="icon-btn small" onClick={() => step("offset", -10, -150, 300)} aria-label="Judge touches earlier">−</button>
                <span className="game-value wide">{settings.offset > 0 ? "+" : ""}{settings.offset} ms</span>
                <button className="icon-btn small" onClick={() => step("offset", 10, -150, 300)} aria-label="Judge touches later">+</button>
                <button className="btn small" onClick={tapTest}>Tap test</button>
              </div>
              {tapNote && <p className="hint">{tapNote}</p>}
              <button className="btn primary wide game-start" onClick={start}>Start</button>
            </>
          )}
        </div>
      )}

      {phase === "taptest" && (
        <div
          className="game-panel game-tap"
          role="dialog"
          aria-label="Tap test"
          onPointerDown={(e) => tap.current.taps.push(clockOf(e))}
        >
          <strong>Tap here on every click</strong>
          <p className="hint">Ten clicks. Tap as you would play: this measures how late your touches arrive on this device.</p>
        </div>
      )}

      {phase === "results" && result && (
        <div className="game-panel game-results" role="dialog" aria-label="Result">
          <div className="game-rank-row">
            <span className={`game-rank rank-${result.rank}`}>{result.rank}</span>
            <div>
              <div className="game-score">{result.score.toLocaleString("en-US")}</div>
              <div className="hint">
                {Math.round(result.accuracy * 1000) / 10}% · longest run {result.maxCombo}
                {result.fullCombo ? " · full combo" : ""}
                {newBest ? " · new best" : ""}
              </div>
            </div>
          </div>
          <div className="game-counts">
            {(["perfect", "great", "good", "miss"] as const).map((j) => (
              <span key={j} style={{ color: COLOURS[j] }}>
                {WORDS[j]} <b>{result.counts[j]}</b>
              </span>
            ))}
            {result.dropped > 0 && <span style={{ color: COLOURS.miss }}>Let go <b>{result.dropped}</b></span>}
          </div>
          <div className="game-row">
            <button className="btn primary game-start" onClick={start}>Play again</button>
            <button className="btn" onClick={() => setPhase("ready")}>Settings</button>
            <button className="btn" onClick={onExit}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
