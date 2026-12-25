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
 * lies on its side and fills the screen: its five lines run down it, the bottom line on the
 * left, so that every line and space is a lane, low notes on the left and high on the right
 * as on a keyboard. The notes of the melody come down their lanes toward a line near the
 * bottom. Touch a note's lane as it reaches the line and it sounds over the band; keep a
 * finger on a long note until its tail has gone by. The rules are in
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
  /** Note speed, 1 (the notes close together, coming slowly) to 9 (far apart, coming fast). */
  spacing?: number;
  /** How late a touch is taken to be, in milliseconds: set by the tap test. */
  offset: number;
}

/**
 * Beats of music between the top of the screen and the line, for each note speed. The notes are
 * spaced by the beat, as on a page: so they are as far apart in a fast tune as in a slow one,
 * and a faster tempo brings them down faster.
 */
const BEATS = [8, 6.5, 5.25, 4.25, 3.5, 2.9, 2.4, 2, 1.6];
const DEFAULT_SPEED = 5;
const speedOf = (settings: GameSettings) => Math.max(1, Math.min(BEATS.length, Math.round(settings.spacing ?? DEFAULT_SPEED)));

const COLOURS: Record<Judgement, string> = { perfect: "#f2c14e", great: "#6fd3c7", good: "#9fb2cc", miss: "#e07a7a" };
const WORDS: Record<Judgement, string> = { perfect: "Perfect", great: "Great", good: "Good", miss: "Miss" };

interface Effect {
  step: number;
  judgement: Judgement;
  /** What to write: the judgement, or "Let go" for a long note dropped. */
  word: string;
  at: number;
  /** Which of three rows the word is written in, so that words close together don't cover each other. */
  row: number;
}

interface Geometry {
  w: number;
  h: number;
  /** The width of a lane: one line or space of the staff. */
  lane: number;
  /** The left edge of the lowest lane, and of the rail beside it that the chord symbols come down. */
  x0: number;
  railX: number;
  /** The row the notes are played at. Below it is the pad the fingers rest on. */
  lineY: number;
  /** Pixels a second, and pixels a beat. */
  speed: number;
  beat: number;
  low: number;
  high: number;
}

/** `beats`: how many beats of music are in sight above the line; `spb`: seconds a beat. */
function geometry(w: number, h: number, low: number, high: number, beats: number, spb: number): Geometry {
  const lanes = high - low + 1;
  const rail = Math.round(Math.max(30, Math.min(w * 0.085, 72)));
  // As wide as the screen allows, up to a width a finger sits in comfortably; on a wide screen, in the middle.
  const lane = Math.max(8, Math.min(64, (w - rail - 4) / lanes));
  const x0 = rail + Math.max(0, (w - rail - 4 - lanes * lane) / 2);
  const pad = Math.round(Math.max(76, Math.min(h * 0.17, 132)));
  const lineY = h - pad;
  const beat = Math.max(40, lineY - 8) / beats;
  return { w, h, lane, x0, railX: x0 - rail, lineY, speed: beat / spb, beat, low, high };
}

/** The middle of a lane. */
const xOf = (g: Geometry, step: number) => g.x0 + (step - g.low + 0.5) * g.lane;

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
  const [settings, setSettings] = usePersistentState<GameSettings>("game", { level: "easy", spacing: DEFAULT_SPEED, offset: 0 });
  const speed = speedOf(settings);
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
  /** Where the tune stands while it is not being played: its first note a little above the line. */
  const preview = (notes[0]?.time ?? 0) - 0.2 * BEATS[speed - 1]! * spb;
  const live = useRef({ settings, notes, range, chords, bars, keySigns, spb, endTime, countFrom, countTo, phase, preview });
  live.current = { settings, notes, range, chords, bars, keySigns, spb, endTime, countFrom, countTo, phase, preview };

  // --- drawing -------------------------------------------------------------

  const draw = useCallback((t: number) => {
    const canvas = canvasRef.current;
    const { w, h } = size.current;
    if (!canvas || w === 0) return;
    const ctx = canvas.getContext("2d")!;
    const L = live.current;
    const g = geometry(w, h, L.range.low, L.range.high, BEATS[speedOf(L.settings) - 1]!, L.spb);
    const dpr = canvas.width / w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    /** The row a moment of the tune is at: what is to come is above the line. */
    const yOf = (time: number) => g.lineY - (time - t) * g.speed;
    const game = run.current;
    const playing = L.phase === "playing";
    const pad = h - g.lineY;
    const staffLeft = xOf(g, 0);
    const staffRight = xOf(g, 8);
    const right = g.x0 + (g.high - g.low + 1) * g.lane;
    // A notehead is wider than it is tall, as on a page: so it is short along the way it travels.
    // (And flatter still where the way is short, so that two eighth notes in a row never touch.)
    const a = Math.min(g.lane * 0.8, 30);
    const b = Math.max(5, Math.min(a * 0.64, g.beat * 0.19));
    const box = (x: number, y: number, wide: number, tall: number, r: number) => {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, wide, tall, r);
      else ctx.rect(x, y, wide, tall);
    };
    /** Set the type for a piece of writing, smaller if it would not fit its room. */
    const type = (text: string, px: number, weight: number, room: number) => {
      ctx.font = `${weight} ${px}px system-ui, sans-serif`;
      const wide = ctx.measureText(text).width;
      if (wide > room) ctx.font = `${weight} ${Math.max(9, Math.floor((px * room) / wide))}px system-ui, sans-serif`;
    };

    // The staff on its side: its five lines run down the screen, and faint lines where ledger
    // lines would be, so that a lane outside it can be found.
    const staff = (from: number, to: number) => {
      ctx.lineWidth = 1.5;
      for (let step = L.range.low; step <= L.range.high; step++) {
        if (step % 2 !== 0) continue;
        const on = step >= 0 && step <= 8;
        ctx.strokeStyle = on ? "rgba(233,236,242,0.6)" : "rgba(233,236,242,0.13)";
        ctx.setLineDash(on ? [] : [4, 7]);
        ctx.beginPath();
        ctx.moveTo(xOf(g, step), from);
        ctx.lineTo(xOf(g, step), to);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    };
    staff(0, g.lineY);

    // Bar lines across the staff, with their numbers at its top side.
    ctx.textBaseline = "alphabetic";
    for (const bar of L.bars) {
      const y = yOf(bar.time);
      if (y > g.lineY + 4 || y < -4) continue;
      ctx.strokeStyle = "rgba(233,236,242,0.32)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(staffLeft, y);
      ctx.lineTo(staffRight, y);
      ctx.stroke();
      if (bar.number > 0) {
        ctx.fillStyle = "rgba(141,147,163,0.9)";
        ctx.font = "11px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(String(bar.number), staffRight + 5, y - 4);
      }
    }

    // The chords come down the rail on the left, each on a tick where it begins. (The lane next
    // to the rail is always a spare one, with no notes in it: a long symbol may run into it.)
    const railRoom = g.x0 - g.railX + g.lane - 7;
    let chordNow: string | null = null;
    ctx.textAlign = "left";
    for (const c of L.chords) {
      const y = yOf(c.time);
      if (y >= g.lineY) {
        chordNow = c.symbol;
        continue;
      }
      if (y < -8) break;
      ctx.strokeStyle = "rgba(242,193,78,0.55)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(g.railX + 2, y);
      ctx.lineTo(g.x0 - 2, y);
      ctx.stroke();
      type(c.symbol, 15, 600, railRoom);
      ctx.fillStyle = "#e9ecf2";
      ctx.fillText(c.symbol, g.railX + 4, y - 5);
    }

    // The notes: tails of long notes first, then heads.
    const visible: GameNote[] = [];
    for (const n of L.notes) {
      if (yOf(n.time) < -b * 3) break; // not in sight yet, nor is any after it
      if (yOf(n.time + (n.hold ? n.duration : 0)) > h + b * 3) continue; // gone by
      visible.push(n);
    }
    for (const n of visible) {
      if (!n.hold) continue;
      const state = game?.state[n.index] ?? "waiting";
      if (state === "held" || state === "missed") continue;
      const x = xOf(g, n.step);
      const bottom = state === "holding" ? g.lineY : yOf(n.time);
      const top = yOf(n.time + n.duration);
      if (bottom <= top) continue;
      ctx.fillStyle = state === "holding" ? "rgba(111,211,199,0.9)" : state === "dropped" ? "rgba(224,122,122,0.3)" : "rgba(111,211,199,0.38)";
      const half = Math.min(a * 0.52, g.lane * 0.45);
      box(x - half, top, half * 2, bottom - top, half);
      ctx.fill();
    }
    for (const n of visible) {
      const state = game?.state[n.index] ?? "waiting";
      if (state === "hit" || state === "held") continue;
      const x = xOf(g, n.step);
      const y = state === "holding" ? g.lineY : yOf(n.time);
      const gone = state === "missed" || state === "dropped";
      if (gone && y > h + b * 2) continue;
      ctx.globalAlpha = gone ? 0.38 : 1;
      // Ledger lines, for a note outside the staff: short strokes along the way the staff's lines run.
      ctx.strokeStyle = "rgba(233,236,242,0.8)";
      ctx.lineWidth = 1.5;
      const ledger = (step: number) => {
        ctx.beginPath();
        ctx.moveTo(xOf(g, step), y - b * 1.9);
        ctx.lineTo(xOf(g, step), y + b * 1.9);
        ctx.stroke();
      };
      for (let step = -2; step >= n.step; step -= 2) ledger(step);
      for (let step = 10; step <= n.step; step += 2) ledger(step);
      // The head: open for a half note or longer, as it is written.
      const colour = gone ? "#e07a7a" : n.hold ? "#6fd3c7" : "#f4efe2";
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.3);
      ctx.beginPath();
      ctx.ellipse(0, 0, a, b, 0, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#0d0f14";
      ctx.stroke();
      if (n.beats >= 1.75) {
        ctx.beginPath();
        ctx.ellipse(0, 0, a * 0.62, b * 0.44, -0.25, 0, Math.PI * 2);
        ctx.fillStyle = "#0d0f14";
        ctx.fill();
      }
      ctx.restore();
      // Its sign, where one is written: beside it, on the low side.
      if (n.sign) {
        const size = Math.max(11, b * 0.95);
        const code = n.sign === "sharp" ? "accidentalSharp" : n.sign === "flat" ? "accidentalFlat" : "accidentalNatural";
        glyph(ctx, code, x - a - size * 1.2, y, size, colour);
      }
      ctx.globalAlpha = 1;
    }

    // Notes come into sight under the score, not all at once.
    const fade = ctx.createLinearGradient(0, 0, 0, 52);
    fade.addColorStop(0, "rgba(13,15,20,0.95)");
    fade.addColorStop(1, "rgba(13,15,20,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, 52);

    // Below the line, the pad: a key for each lane (the staff's lines run on through theirs),
    // the clef on its side with its curl on the G line, and the key signature, each sign in its lane.
    ctx.fillStyle = "rgba(13,15,20,0.9)";
    ctx.fillRect(0, g.lineY, w, pad);
    for (let step = L.range.low; step <= L.range.high; step++) {
      const on = step >= 0 && step <= 8;
      ctx.fillStyle = step % 2 === 0 ? (on ? "rgba(233,236,242,0.1)" : "rgba(233,236,242,0.045)") : on ? "rgba(233,236,242,0.05)" : "rgba(233,236,242,0.02)";
      box(xOf(g, step) - g.lane / 2 + 1.5, g.lineY + 6, g.lane - 3, pad - 12, Math.min(8, g.lane * 0.3));
      ctx.fill();
    }
    staff(g.lineY, h);
    const gx = xOf(g, 2);
    const clef = Math.min(g.lane * 2, (pad - 14) / 2.75, (gx - g.railX - 4) / 2.75, (w - 4 - gx) / 4.45);
    ctx.save();
    ctx.translate(gx, g.lineY + (pad - 2.7 * clef) / 2);
    ctx.rotate(Math.PI / 2);
    glyph(ctx, "gClef", 0, 0, clef, "rgba(233,236,242,0.27)");
    ctx.restore();
    const signSize = Math.max(11, Math.min(18, g.lane * 0.62));
    for (const k of L.keySigns) {
      glyph(ctx, k.sign === "sharp" ? "accidentalSharp" : "accidentalFlat", xOf(g, k.step) - signSize * 0.5, g.lineY + 8 + signSize * 1.9, signSize, "rgba(233,236,242,0.92)");
    }
    // The chord sounding now stays at the foot of the rail until the next one arrives.
    if (chordNow && playing) {
      type(chordNow, 17, 700, railRoom + g.lane);
      const wide = ctx.measureText(chordNow).width;
      ctx.fillStyle = "rgba(13,15,20,0.85)";
      box(g.railX + 1, g.lineY + 8, wide + 9, 24, 6);
      ctx.fill();
      ctx.fillStyle = "#f2c14e";
      ctx.textAlign = "left";
      ctx.fillText(chordNow, g.railX + 5, g.lineY + 26);
    }

    // The lanes under the fingers.
    for (const lane of fingers.current.values()) {
      const x = xOf(g, lane);
      ctx.fillStyle = "rgba(242,193,78,0.14)";
      ctx.fillRect(x - g.lane / 2, 0, g.lane, h);
      ctx.strokeStyle = "rgba(242,193,78,0.9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, g.lineY, a * 1.25, b * 1.25, -0.3, 0, Math.PI * 2);
      ctx.stroke();
    }

    // The line the notes are played at.
    ctx.shadowColor = "#f2c14e";
    ctx.shadowBlur = 12;
    ctx.strokeStyle = "#f2c14e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(g.railX, g.lineY);
    ctx.lineTo(right, g.lineY);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // What each touch came to: a ring where it landed and a word that rises from it.
    const nowMs = performance.now();
    effects.current = effects.current.filter((e) => nowMs - e.at < 650);
    for (const e of effects.current) {
      const age = (nowMs - e.at) / 650;
      const x = xOf(g, e.step);
      ctx.globalAlpha = 1 - age;
      ctx.strokeStyle = COLOURS[e.judgement];
      ctx.lineWidth = 4 * (1 - age) + 1;
      if (e.judgement !== "miss") {
        ctx.beginPath();
        ctx.ellipse(x, g.lineY, a * (1.1 + age * 1.6), b * (1.1 + age * 1.6), -0.3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = COLOURS[e.judgement];
      ctx.font = "700 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(e.word, Math.max(36, Math.min(w - 36, x)), g.lineY - b * 2.6 - e.row * 19 - age * 20);
      ctx.globalAlpha = 1;
    }

    // Score, combo, and how far through the tune.
    if (playing && game) {
      ctx.fillStyle = "#e9ecf2";
      ctx.font = "700 20px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(game.score.toLocaleString("en-US"), w - 12, 26);
      if (game.combo >= 2) {
        ctx.textAlign = "center";
        ctx.fillStyle = "#f2c14e";
        ctx.font = "800 22px system-ui, sans-serif";
        ctx.fillText(`${game.combo}`, w / 2, 24);
        ctx.fillStyle = "rgba(141,147,163,0.95)";
        ctx.font = "600 10px system-ui, sans-serif";
        ctx.fillText("COMBO", w / 2, 36);
      }
      const done = Math.max(0, Math.min(1, t / L.endTime));
      ctx.fillStyle = "rgba(233,236,242,0.14)";
      ctx.fillRect(0, 0, w, 3);
      ctx.fillStyle = "#f2c14e";
      ctx.fillRect(0, 0, w * done, 3);
      // The count-in: the beats left before the tune's first full bar.
      if (t < L.countTo && t >= L.countFrom - 0.05) {
        const left = Math.max(1, Math.ceil((L.countTo - t) / L.spb - 1e-6));
        const px = Math.round(Math.min(150, g.lineY * 0.34, w * 0.42));
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(233,236,242,0.88)";
        ctx.font = `800 ${px}px system-ui, sans-serif`;
        ctx.fillText(String(left), w / 2, g.lineY * 0.42 + px * 0.35);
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
      if (live.current.phase !== "playing") draw(live.current.preview);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [draw]);

  // Not playing: the tune stands still at its start, so the first notes can be seen.
  useEffect(() => {
    if (phase !== "playing") draw(preview);
  }, [phase, draw, preview, notes, speed, range]);

  // --- what happens -------------------------------------------------------

  const say = (step: number, judgement: Judgement, word: string) => {
    const last = effects.current[effects.current.length - 1];
    effects.current.push({ step, judgement, word, at: performance.now(), row: last ? (last.row + 1) % 3 : 0 });
  };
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
        say(n.step, e.judgement!, WORDS[e.judgement!]);
      } else if (e.kind === "miss") {
        say(n.step, "miss", "Miss");
      } else {
        const midi = sounding.current.get(n.index);
        if (midi !== undefined) engine.leadOff(midi);
        sounding.current.delete(n.index);
        if (e.kind === "dropped") say(n.step, "miss", "Let go");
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
    const g = geometry(w, h, range.low, range.high, BEATS[speed - 1]!, spb);
    return Math.max(range.low, Math.min(range.high, range.low + Math.floor((e.clientX - box.left - g.x0) / g.lane)));
  };

  const down = (e: React.PointerEvent) => {
    if (phase !== "playing" || !run.current) return;
    try {
      // (So that a finger that slides off the field is still followed.)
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
        const g = geometry(size.current.w, size.current.h, range.low, range.high, BEATS[speed - 1]!, spb);
        return { x: box.left + xOf(g, step), y: box.top + g.lineY + 30, lane: g.lane };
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
  }, [notes, range, speed, settings.offset, spb]);

  const had = best[bestKey];
  const empty = notes.length === 0;
  const nudge = (by: number) => setSettings({ ...settings, offset: Math.max(-150, Math.min(300, settings.offset + by)) });
  const faster = (by: number) => setSettings({ ...settings, spacing: Math.max(1, Math.min(BEATS.length, speed + by)) });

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
          aria-label="The staff on its side: touch a note's lane as the note reaches the line"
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
                The staff lies on its side: each line and space is a lane, low notes on the left. Touch a note's lane as the note
                reaches the gold line. Keep a finger on the long (green) notes until their tail has gone by; slide to the next note
                if you like. Your touches play the tune.
              </p>
              <div className="game-row">
                <span className="game-label">Level</span>
                <div className="segmented small" role="group" aria-label="Level">
                  <button className={settings.level === "easy" ? "on" : ""} onClick={() => setSettings({ ...settings, level: "easy" })}>Easy</button>
                  <button className={settings.level === "normal" ? "on" : ""} onClick={() => setSettings({ ...settings, level: "normal" })}>Normal</button>
                </div>
                <span className="hint">{settings.level === "easy" ? "The lane next door counts too." : "Only the note's own lane counts."}</span>
              </div>
              <div className="game-row">
                <span className="game-label">Tempo</span>
                <button className="icon-btn small" onClick={() => setTempo(Math.max(40, tempo - 5))} aria-label="Slower">−</button>
                <span className="game-value">{tempo}</span>
                <button className="icon-btn small" onClick={() => setTempo(Math.min(300, tempo + 5))} aria-label="Faster">+</button>
                <span className="game-label">Note speed</span>
                <button className="icon-btn small" onClick={() => faster(-1)} disabled={speed <= 1} aria-label="Notes closer together, coming slower">−</button>
                <span className="game-value">{speed}</span>
                <button className="icon-btn small" onClick={() => faster(1)} disabled={speed >= BEATS.length} aria-label="Notes further apart, coming faster">+</button>
              </div>
              <div className="game-row">
                <span className="game-label">Timing</span>
                <button className="icon-btn small" onClick={() => nudge(-10)} aria-label="Judge touches earlier">−</button>
                <span className="game-value wide">{settings.offset > 0 ? "+" : ""}{settings.offset} ms</span>
                <button className="icon-btn small" onClick={() => nudge(10)} aria-label="Judge touches later">+</button>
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
