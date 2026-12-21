import { useCallback, useEffect, useMemo, useState } from "react";
import {
  arrange,
  chordSlots,
  EXAMPLE_CHARTS,
  FEELS,
  noteGuide,
  parseChartText,
  parseChord,
  resolveChoice,
  slotAtBeat,
  slotKey,
  type FeelId,
  type ScaleChoice,
  type ScaleOverrides,
  type Track,
} from "@jcp/core";
import { engine } from "./audio/engine";
import { ChartInput } from "./components/ChartInput";
import { ChartView } from "./components/ChartView";
import { ImprovPanel, type ImprovSettings } from "./components/ImprovPanel";
import { ScalePicker, type OverrideScope } from "./components/ScalePicker";
import { Transport } from "./components/Transport";
import { usePersistentState } from "./lib/usePersistentState";

const EMPTY_OVERRIDES: ScaleOverrides = { bySlot: {}, bySymbol: {} };

export default function App() {
  // --- chart ---
  const [text, setText] = usePersistentState("chartText", EXAMPLE_CHARTS[0]!.text);
  const parsed = useMemo(() => parseChartText(text), [text]);
  const chart = parsed.chart;
  const slots = useMemo(() => chordSlots(chart), [chart]);
  const chartId = chart.title ?? "untitled";

  // --- playback settings ---
  const [feel, setFeel] = usePersistentState<FeelId>("feel", "swing");
  const [tempo, setTempo] = usePersistentState("tempo", 140);
  const [swing, setSwing] = usePersistentState<number | null>("swing", null);
  const [countIn, setCountIn] = usePersistentState("countIn", 1);
  const [mute, setMute] = usePersistentState<Record<Track, boolean>>("mute", { bass: false, piano: false, drums: false });
  const [showEditor, setShowEditor] = useState(false);

  // --- improv settings ---
  const [improv, setImprov] = usePersistentState<ImprovSettings>("improv", {
    level: "chord-tones",
    view: "keys",
    octave: 4,
    octaves: 2,
    lock: true,
  });
  const [overridesByChart, setOverridesByChart] = usePersistentState<Record<string, ScaleOverrides>>("overrides", {});
  const overrides = overridesByChart[chartId] ?? EMPTY_OVERRIDES;

  // --- transport state ---
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState(-1);
  const [selected, setSelected] = useState<{ bar: number; slot: number }>({ bar: 0, slot: 0 });
  const [picker, setPicker] = useState<{ bar: number; slot: number } | null>(null);

  const arrangement = useMemo(
    () => arrange(chart, { feel, swing: swing ?? undefined, countInBars: countIn, seed: 1 }),
    [chart, feel, swing, countIn],
  );

  useEffect(() => engine.onPosition(setBeat), []);
  useEffect(() => {
    if (playing) engine.load(arrangement);
  }, [arrangement, playing]);
  useEffect(() => engine.setTempo(tempo), [tempo]);
  useEffect(() => {
    (Object.keys(mute) as Track[]).forEach((t) => (engine.mute[t] = mute[t]));
  }, [mute]);

  const play = async () => {
    await engine.init();
    engine.setTempo(tempo);
    engine.load(arrangement);
    engine.play();
    setPlaying(true);
  };
  const stop = () => {
    engine.stop();
    setPlaying(false);
  };

  /** Load a chart and apply the tempo/feel written in its header. */
  const loadChart = (t: string) => {
    setText(t);
    const { meta } = parseChartText(t);
    const bpm = Number(meta.tempo);
    if (bpm > 0) setTempo(bpm);
    const f = FEELS.find((x) => x.id === meta.feel || x.label.toLowerCase() === meta.feel?.toLowerCase());
    if (f) setFeel(f.id);
    setSelected({ bar: 0, slot: 0 });
    setShowEditor(false);
  };

  // --- which chord the keyboard follows ---
  const playingSlot = playing && beat >= 0 ? slotAtBeat(slots, beat % Math.max(1, arrangement.totalBeats)) : undefined;
  const focusSlot =
    playingSlot ?? slots.find((s) => s.barIndex === selected.bar && s.slotIndex === selected.slot) ?? slots[0];
  const nextSlot = focusSlot ? slots[(slots.indexOf(focusSlot) + 1) % slots.length] : undefined;
  const playingBar = playingSlot?.barIndex ?? -1;

  const choiceFor = useCallback(
    (bar: number, slot: number, symbol: string) => resolveChoice(overrides, bar, slot, symbol),
    [overrides],
  );

  const focusChord = focusSlot ? parseChord(focusSlot.symbol) : null;
  const focusChoice = focusSlot ? choiceFor(focusSlot.barIndex, focusSlot.slotIndex, focusSlot.symbol) : undefined;
  // Memoized so the keyboard only re-renders when the chord (or settings) change, not every beat.
  const guide = useMemo(
    () => (focusChord ? noteGuide(focusChord, improv.level, focusChoice) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusSlot?.symbol, focusSlot?.barIndex, focusSlot?.slotIndex, improv.level, focusChoice?.scaleId, focusChoice?.root],
  );

  const applyOverride = (bar: number, slot: number, symbol: string, choice: ScaleChoice | null, scope: OverrideScope) => {
    const next: ScaleOverrides = { bySlot: { ...overrides.bySlot }, bySymbol: { ...overrides.bySymbol } };
    const key = slotKey(bar, slot);
    // Applying at one scope clears the other so the latest choice wins.
    delete next.bySlot[key];
    if (scope === "symbol") delete next.bySymbol[symbol];
    if (choice) {
      if (scope === "slot") next.bySlot[key] = choice;
      else next.bySymbol[symbol] = choice;
    }
    setOverridesByChart({ ...overridesByChart, [chartId]: next });
  };

  const noteOn = useCallback((midi: number) => {
    if (engine.ready) engine.leadOn(midi);
    else void engine.init().then(() => engine.leadOn(midi));
  }, []);
  const noteOff = useCallback((midi: number) => engine.leadOff(midi), []);

  const previewScale = async (notes: number[]) => {
    await engine.init();
    notes.forEach((n, i) => {
      setTimeout(() => engine.leadOn(n, 0.6), i * 160);
      setTimeout(() => engine.leadOff(n), i * 160 + 150);
    });
  };

  const pickerSlot = picker ? slots.find((s) => s.barIndex === picker.bar && s.slotIndex === picker.slot) : undefined;
  const pickerChord = pickerSlot ? parseChord(pickerSlot.symbol) : null;

  return (
    <div className="app">
      <header className="top">
        <div className="title">
          <h1>{chart.title ?? "Untitled chart"}</h1>
          <div className="subtitle">
            {[chart.composer, chart.key && `Key of ${chart.key}`, `${chart.timeSignature.beats}/${chart.timeSignature.unit}`]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <button className="btn" onClick={() => setShowEditor((v) => !v)}>
          {showEditor ? "Done" : "Edit chart"}
        </button>
      </header>

      <main className="scroll">
      {showEditor && <ChartInput text={text} setText={setText} warnings={parsed.warnings} onLoad={loadChart} />}

      <ChartView
        chart={chart}
        playingBar={playingBar}
        focusKey={focusSlot ? slotKey(focusSlot.barIndex, focusSlot.slotIndex) : null}
        overrides={overrides}
        onSelect={(bar, slot) => setSelected({ bar, slot })}
      />
      </main>

      <div className="dock">
        <Transport
          playing={playing}
          onPlay={play}
          onStop={stop}
          tempo={tempo}
          setTempo={setTempo}
          feel={feel}
          setFeel={setFeel}
          swing={swing}
          setSwing={setSwing}
          countIn={countIn}
          setCountIn={setCountIn}
          mute={mute}
          setMute={setMute}
        />
        {!showEditor && <ImprovPanel
          settings={improv}
          setSettings={setImprov}
          guide={guide}
          nextSymbol={nextSlot && nextSlot !== focusSlot ? nextSlot.symbol : undefined}
          isCustom={!!focusChoice}
          onChangeScale={() => focusSlot && setPicker({ bar: focusSlot.barIndex, slot: focusSlot.slotIndex })}
          onNoteOn={noteOn}
          onNoteOff={noteOff}
        />}
      </div>

      {pickerSlot && pickerChord && (
        <ScalePicker
          slot={pickerSlot}
          chord={pickerChord}
          current={choiceFor(pickerSlot.barIndex, pickerSlot.slotIndex, pickerSlot.symbol)}
          currentScope={overrides.bySlot[slotKey(pickerSlot.barIndex, pickerSlot.slotIndex)] ? "slot" : "symbol"}
          onApply={(choice, scope) => {
            applyOverride(pickerSlot.barIndex, pickerSlot.slotIndex, pickerSlot.symbol, choice, scope);
            setPicker(null);
          }}
          onPreview={previewScale}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
