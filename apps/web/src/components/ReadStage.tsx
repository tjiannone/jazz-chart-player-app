import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  barTimeline,
  gameNotes,
  keyRange,
  melodyNoteId,
  READ_EARLY,
  SightReading,
  type Arrangement,
  type Chart,
  type HarmonicFunction,
  type NoteRef,
  type ParsedKey,
} from "@jcp/core";
import { engine } from "../audio/engine";
import type { FunctionFaces } from "../lib/functionFaces";
import { usePersistentState } from "../lib/usePersistentState";
import { ImprovKeyboard, type KeyTone } from "./ImprovKeyboard";
import { Sheet, STAGE_LINE, useSheetHighlight, type NoteContext } from "./Sheet";

/**
 * Sight-reading practice, for a phone on its side: one line of the tune (four bars) across the
 * top, and under it a keyboard of only the keys the tune needs, as large as the screen allows.
 * Nothing else is on the screen but a thin strip of controls.
 *
 * Read the notes and play them. At your own pace, the note that is waiting is marked, the right
 * key moves on to the next, and the line turns when its last note is played. With the band, the
 * line follows the band and a key counts for the note of its pitch that is due about then. What
 * a key is worth is in packages/core/src/sightRead.ts; this shows it.
 */

interface Props {
  chart: Chart;
  title: string;
  /** The tune as the band will play it: with a count-in, going round. */
  arrangement: Arrangement;
  tempo: number;
  setTempo: (bpm: number) => void;
  musicKey: ParsedKey | null;
  playing: boolean;
  onPlay: () => void;
  onStop: () => void;
  /** Where the band is: the bar being played (-1 when stopped, and in the count-in), and the melody note sounding. */
  playingBar: number;
  nowIds: string[] | null;
  nowMidi: number | null;
  /**
   * Whether the band plays the melody: the setting it has everywhere in the app, switched here as
   * there. (The band sounds here as it is set to sound: its mix, its sounds, the parts switched off.)
   */
  melodyOn: boolean;
  setMelodyOn: (on: boolean) => void;
  contextFor: (barIndex: number, beatInBar: number, midi: number) => NoteContext | null;
  functions: (HarmonicFunction | null)[] | null;
  faces: FunctionFaces | null;
  /** The keyboard for a tune with no melody to read: the one the practice keyboard is set to. */
  spare: { low: number; octaves: number };
  onNoteOn: (midi: number) => void;
  onNoteOff: (midi: number) => void;
  onExit: () => void;
}

/** Room left under the line for notes that hang below the staff, in the units the line is drawn in. */
const HANG = 22;
/** The width a line of four bars is drawn at, where the screen is wide enough for it to be: the notation is scaled up from that. */
const LINE_WIDTH = 700;
const NONE: number[] = [];

/** The screen as the stage sees it: on its side (turned by the page itself where the screen is upright). */
function measure(): { turned: boolean; width: number; height: number } {
  const turned = window.innerHeight > window.innerWidth;
  return { turned, width: turned ? window.innerHeight : window.innerWidth, height: turned ? window.innerWidth : window.innerHeight };
}

export function ReadStage(p: Props) {
  const { chart, arrangement, tempo, musicKey, playing } = p;
  const [settings, setSettings] = usePersistentState<{ hint: boolean }>("read", { hint: false });
  const [screen, setScreen] = useState(measure);
  const [body, setBody] = useState({ width: 0, height: 0 });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [drawn, setDrawn] = useState(0);
  const [line, setLine] = useState<{ row: number; rows: number; label: string }>({ row: 0, rows: 1, label: "" });
  const bodyRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  // The melody alone is what is read: a written bass line is left off the page here.
  const page = useMemo(
    () => ({ ...chart, sections: chart.sections.map((s) => ({ ...s, bars: s.bars.map((b) => (b.bass ? { ...b, bass: undefined } : b)) })) }),
    [chart],
  );
  const notes = useMemo(() => gameNotes(chart, arrangement, tempo, musicKey), [chart, arrangement, tempo, musicKey]);
  const timing = useMemo(() => barTimeline(chart).timing, [chart]);
  const range = useMemo(() => keyRange(notes) ?? { low: p.spare.low, high: p.spare.low + p.spare.octaves * 12 }, [notes, p.spare.low, p.spare.octaves]);
  const barOf = useCallback((index: number) => Number((notes[index]?.ids[0] ?? "0").split("-")[0]), [notes]);

  // One go at the tune. (Kept outside React's state: a key must be answered at once.)
  const run = useRef(new SightReading(notes));
  if (run.current.notes !== notes) run.current = new SightReading(notes);
  /** The chorus as the band plays it, in seconds: where it ends, and how long it is going round (the pickup is played once). */
  const total = (arrangement.totalBeats * 60) / tempo;
  const round = ((arrangement.totalBeats - arrangement.pickupBeats) * 60) / tempo;
  const live = useRef({ playing, tempo, total, round });
  live.current = { playing, tempo, total, round };

  // --- the screen ---
  useLayoutEffect(() => {
    const update = () => setScreen(measure());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useLayoutEffect(() => {
    const el = bodyRef.current!;
    const update = () => setBody((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    const watch = new ResizeObserver(update);
    watch.observe(el);
    update();
    return () => watch.disconnect();
  }, []);
  // The line is as large as four bars across the screen allow, and never more than a little under half the height: the keys have the rest.
  const scale = Math.max(0.5, Math.min(1.7, (body.width - 8) / LINE_WIDTH, (body.height * 0.47) / (STAGE_LINE.plain + HANG)));
  const sheetHeight = Math.round((STAGE_LINE.plain + HANG) * scale);
  const stageHeight = Math.round(STAGE_LINE.plain * scale) + 10;

  // --- where the reading is ---
  const reading = run.current;
  const waiting = playing ? null : (notes[reading.cursor] ?? null);
  const firstBar = Math.max(0, timing.findIndex((t) => t.number > 0));
  // With the band the page is turned ahead of it, as a page-turner would: it shows the line of the
  // next note to come, so that the first note of a line can be read before it is due. (Round again,
  // that is the first note after the pickup, which is played only once.)
  const bandTime = playing ? (engine.position(engine.clock()) * 60) / tempo : NaN;
  const afterPickup = total - round - 0.01;
  const ahead = Number.isNaN(bandTime) || notes.length === 0 ? null : (notes.find((n) => n.time > bandTime + 0.03) ?? notes.find((n) => n.time >= afterPickup) ?? notes[0]!);
  /** The bar the page is on: the next note's (with the band), or the waiting note's (the last note's, when all are played). */
  const focusBar = playing ? (ahead ? barOf(ahead.index) : p.playingBar >= 0 ? p.playingBar : firstBar) : notes.length ? barOf(Math.min(reading.cursor, notes.length - 1)) : firstBar;

  // The band going by, watched as it is heard: notes not played in time are missed; back at the top
  // of the chorus the page is clean again; and the page is redrawn when the next note to come changes
  // (for the line to be turned at that moment).
  /** A key came early for the first note of the chorus to come, while the band was still ending this one: the page is clean already. */
  const cameRound = useRef(false);
  useEffect(() => {
    if (!playing) return;
    cameRound.current = false;
    let frame = 0;
    let last = -Infinity;
    let next = -2;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const beats = engine.position(engine.clock());
      if (Number.isNaN(beats)) return;
      const now = (beats * 60) / live.current.tempo;
      const reading = run.current;
      let changed = false;
      if (now < last - 1) {
        // (The chorus goes round from the end of the pickup, which is played once.)
        if (!cameRound.current) reading.reset(live.current.total - live.current.round);
        cameRound.current = false;
        changed = true;
      }
      last = now;
      if (!cameRound.current && reading.passTo(now)) changed = true;
      const ahead = reading.notes.findIndex((n) => n.time > now + 0.03);
      if (ahead !== next) {
        next = ahead;
        changed = true;
      }
      if (changed) redraw();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, notes]);
  // Starting the band clears the page; stopping it leaves the reading at the head of the line it stopped on.
  const focusOnStop = useRef(0);
  if (playing) focusOnStop.current = focusBar;
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (playing === wasPlaying.current) return;
    wasPlaying.current = playing;
    if (playing) reading.reset();
    else {
      const rows = rowsOfBars(sheetRef.current);
      const here = rows.findIndex((bars) => bars.includes(focusOnStop.current));
      const head = notes.findIndex((n) => (rows[Math.max(0, here)] ?? []).includes(Number(n.ids[0]!.split("-")[0])));
      reading.reset();
      if (head >= 0) reading.moveTo(head);
    }
    redraw();
  }, [playing, reading, notes]);

  // --- the page: one line shown, the one the reading is on ---
  useLayoutEffect(() => {
    const root = sheetRef.current;
    if (!root) return;
    const rows = [...root.querySelectorAll<HTMLElement>(".sheet-row")];
    const row = root.querySelector(`#sheet-bar-${focusBar}`)?.closest<HTMLElement>(".sheet-row") ?? rows[0];
    for (const r of rows) r.classList.toggle("current", r === row);
    if (!row) return;
    const numbers = rowsOfBars(root)[rows.indexOf(row)]!.map((b) => timing[b]?.number ?? 0).filter((n) => n > 0);
    const label = numbers.length === 0 ? "Pickup" : numbers.length === 1 ? `Bar ${numbers[0]}` : `Bars ${numbers[0]}–${numbers[numbers.length - 1]}`;
    setLine((was) => (was.row === rows.indexOf(row) && was.rows === rows.length && was.label === label ? was : { row: rows.indexOf(row), rows: rows.length, label }));
  }, [focusBar, drawn, timing]);
  // The note sounding (with the band) or waiting (at your own pace) is lit on the page, and the bar the band or the reading is in tinted.
  useSheetHighlight(sheetRef, playing ? p.nowIds : (waiting?.ids ?? null), playing ? p.playingBar : focusBar, false, drawn);
  // How each note was read, in colour on the page.
  useEffect(() => {
    const root = sheetRef.current;
    if (!root) return;
    const marked = new Map<Element, string>();
    reading.marks.forEach((mark, i) => {
      if (!mark) return;
      for (const id of notes[i]!.ids) root.querySelectorAll(`g[id^="vf-n${id}-"]`).forEach((g) => marked.set(g, `read-${mark}`));
    });
    root.querySelectorAll("g.read-right, g.read-slip, g.read-missed").forEach((g) => {
      if (!marked.has(g)) g.classList.remove("read-right", "read-slip", "read-missed");
    });
    marked.forEach((cls, g) => {
      if (g.classList.contains(cls)) return;
      g.classList.remove("read-right", "read-slip", "read-missed");
      g.classList.add(cls);
    });
  });

  // --- the keys ---
  const { onNoteOn, onNoteOff } = p;
  const press = useCallback(
    (midi: number): KeyTone => {
      onNoteOn(midi);
      const reading = run.current;
      if (reading.notes.length === 0) return "plain";
      let right: boolean;
      if (live.current.playing) {
        const beats = engine.position(engine.clock());
        if (Number.isNaN(beats)) return "plain";
        const { total, round } = live.current;
        let time = (beats * 60) / live.current.tempo;
        // The band is ending a chorus, and this key is early for the first note of the next: it is the next go already.
        const early = time - round;
        if (cameRound.current && time > total - 1) time = early;
        else if (time > total - READ_EARLY && reading.due(midi, time) === null && reading.due(midi, early, total - round) !== null) {
          cameRound.current = true;
          reading.reset(total - round);
          time = early;
        }
        right = reading.playAt(midi, time).right;
      } else {
        if (reading.done) return "plain";
        right = reading.step(midi).right;
      }
      redraw();
      return right ? "right" : "wrong";
    },
    [onNoteOn],
  );
  // Shown on the keys, when asked for: the key of the note sounding or waiting.
  const hintKey = settings.hint ? (playing ? p.nowMidi : (waiting?.midi ?? null)) : null;
  const shown = useMemo(() => (hintKey === null ? NONE : [hintKey]), [hintKey]);

  // --- going about the tune ---
  const goTo = (index: number) => {
    reading.moveTo(index);
    redraw();
  };
  /** The first note of the line `by` lines on from the one shown (skipping lines with nothing to play). */
  const lineHead = (by: 1 | -1): number => {
    const rows = rowsOfBars(sheetRef.current);
    for (let r = line.row + by; r >= 0 && r < rows.length; r += by) {
      const head = notes.findIndex((n) => rows[r]!.includes(Number(n.ids[0]!.split("-")[0])));
      if (head >= 0) return head;
    }
    return -1;
  };
  const back = () => {
    // To the head of this line first; from there, to the line before.
    const rows = rowsOfBars(sheetRef.current);
    const head = notes.findIndex((n) => (rows[line.row] ?? []).includes(Number(n.ids[0]!.split("-")[0])));
    if (head >= 0 && reading.cursor > head) return goTo(head);
    const before = lineHead(-1);
    if (before >= 0) goTo(before);
  };
  const on = () => {
    const next = lineHead(1);
    if (next >= 0) goTo(next);
  };
  const onNoteTap = useCallback(
    (ref: NoteRef) => {
      if (live.current.playing) return;
      const id = melodyNoteId(ref.bar, ref.note);
      const index = notes.findIndex((n) => n.ids.includes(id));
      if (index < 0) return;
      run.current.moveTo(index);
      redraw();
    },
    [notes],
  );
  const onDraw = useCallback(() => setDrawn((n) => n + 1), []);

  // For the scripts that try the stage out.
  useEffect(() => {
    const w = window as unknown as { __jcpTest?: boolean; __jcpRead?: unknown };
    if (!w.__jcpTest) return;
    w.__jcpRead = {
      notes,
      range,
      run: () => ({ cursor: run.current.cursor, marks: [...run.current.marks], wrong: run.current.wrong, tally: run.current.tally }),
      /** Where the band is, in seconds from the top of the chorus (NaN when stopped). */
      time: () => (engine.position(engine.clock()) * 60) / live.current.tempo,
      engine,
      /** The chorus in seconds: where it ends, and how long it is going round. */
      chorus: () => ({ total: live.current.total, round: live.current.round }),
    };
    return () => void delete w.__jcpRead;
  }, [notes, range]);

  const tally = reading.tally;
  const fluffed = tally.slip + tally.missed;
  const tempoBy = (by: number) => p.setTempo(Math.max(40, Math.min(300, tempo + by)));

  return (
    <div
      className={`read ${screen.turned ? "turned" : ""}`}
      style={screen.turned ? { width: screen.width, height: screen.height, transform: `translateX(${screen.height}px) rotate(90deg)` } : undefined}
    >
      <div className="read-top">
        <button className="icon-btn small" onClick={p.onExit} aria-label="Leave sight-reading">✕</button>
        <strong className="read-title">{p.title}</strong>
        <span className="read-where">{line.label}</span>
        {notes.length > 0 && (
          <span className="read-tally" aria-label={`${tally.right} of ${tally.total} notes right first time${fluffed ? `, ${fluffed} not` : ""}`}>
            <span className="read-ok">✓ {tally.right}</span>
            <span>/{tally.total}</span>
            {fluffed > 0 && <span className="read-off"> · ✗ {fluffed}</span>}
            {!playing && reading.done && <span className="read-done"> · done</span>}
          </span>
        )}
        <span className="read-gap" />
        <button className="icon-btn small read-line" onClick={back} disabled={playing || notes.length === 0 || (line.row === 0 && reading.cursor === 0)} aria-label="Back a line">‹</button>
        <button className="icon-btn small read-line" onClick={on} disabled={playing || line.row >= line.rows - 1} aria-label="On a line">›</button>
        <button className="icon-btn small" onClick={() => goTo(0)} disabled={playing || notes.length === 0} aria-label="From the top" title="From the top">⟲</button>
        <button
          className={`chip small ${settings.hint ? "on" : ""}`}
          aria-pressed={settings.hint}
          title="Show the key of the note to play"
          onClick={() => setSettings({ ...settings, hint: !settings.hint })}
        >
          Show key
        </button>
        <button className={`chip small ${p.melodyOn ? "on" : ""}`} aria-pressed={p.melodyOn} title="The band plays the melody (the same switch as in the settings): turn it off to have the tune to yourself" onClick={() => p.setMelodyOn(!p.melodyOn)}>
          Melody
        </button>
        <span className="read-tempo" role="group" aria-label="Tempo">
          <button className="icon-btn small" onClick={() => tempoBy(-5)} aria-label="Slower">−</button>
          <span>{tempo}</span>
          <button className="icon-btn small" onClick={() => tempoBy(5)} aria-label="Faster">+</button>
        </span>
        <button className={`btn small ${playing ? "" : "primary"} read-band`} onClick={playing ? p.onStop : p.onPlay}>
          {playing ? "■ Stop" : "▶ Band"}
        </button>
      </div>

      <div className="read-body" ref={bodyRef}>
        <div className="read-sheet" ref={sheetRef} style={{ height: sheetHeight }}>
          {body.width > 0 && (
            <Sheet
              chart={page}
              contextFor={p.contextFor}
              showDegrees={false}
              layout="stage"
              barsPerRow={4}
              stageHeight={stageHeight}
              onDraw={onDraw}
              onNoteTap={onNoteTap}
              functions={p.functions}
              faces={p.faces}
            />
          )}
        </div>
        <div className="read-keys">
          <ImprovKeyboard guide={null} view="keys" low={range.low} high={range.high} octaves={0} lock={false} now={shown} nowShown={!playing} onNoteOn={press} onNoteOff={onNoteOff} />
        </div>
      </div>
    </div>
  );
}

/** The bars on each line of the page, as it is drawn. */
function rowsOfBars(root: HTMLElement | null): number[][] {
  if (!root) return [];
  return [...root.querySelectorAll(".sheet-row")].map((row) => [...row.querySelectorAll('[id^="sheet-bar-"]')].map((bar) => Number(bar.id.slice("sheet-bar-".length))).sort((a, b) => a - b));
}
