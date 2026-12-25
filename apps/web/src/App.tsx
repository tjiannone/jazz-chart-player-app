import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  arrange,
  barTimeline,
  chartTextAfterEdit,
  chartFunctions,
  chordSlots,
  editMelody,
  EXAMPLE_CHARTS,
  FEELS,
  melodyOf,
  neighbourNote,
  bassSimile,
  impliedBassChords,
  setBassSimile,
  noteGuide,
  parseKey,
  parseChartText,
  parseChord,
  parsePitch,
  resolveChoice,
  slotAtBeat,
  slotKey,
  withLoopedPickup,
  BASS_STYLES,
  COMP_STYLES,
  DRUM_STYLES,
  type BassStyle,
  type Chart,
  type CompStyle,
  type DrumStyle,
  type FeelId,
  HARMONY_MODES,
  type HarmonyMode,
  type NoteEdit,
  type NoteRef,
  type ScaleChoice,
  type ScaleOverrides,
  type Track,
} from "@jcp/core";
import { engine, type BackingState, type MelodyNow, type Part } from "./audio/engine";
import { SOUNDS, VIBES, type SoundId, type Vibe } from "./audio/sounds";
import { ChartInput } from "./components/ChartInput";
import { GameStage } from "./components/GameStage";
import { ReadStage } from "./components/ReadStage";
import { ChartView, prettySymbol } from "./components/ChartView";
import { DEFAULT_FACE_SET, FACE_SETS, facesOf, type FaceSetId } from "./lib/functionFaces";
import type { KeyboardPart, KeyboardRow } from "./components/ImprovKeyboard";
import { ImprovPanel, type ImprovSettings, type MelodyReadout } from "./components/ImprovPanel";
import { Sheet, useSheetHighlight, type NoteContext, type SheetLayout } from "./components/Sheet";
import { ScalePicker, type OverrideScope } from "./components/ScalePicker";
import { ShortsStage } from "./components/ShortsStage";
import { NoteEditor } from "./components/NoteEditor";
import { Transport } from "./components/Transport";
import { TunesSheet } from "./components/TunesSheet";
import { library, newTuneId, useLibrary, type Tune } from "./lib/library";
import { settings } from "./lib/settings";
import { usePersistentState, useTuneToRestore } from "./lib/usePersistentState";

const EMPTY_OVERRIDES: ScaleOverrides = { bySlot: {}, bySymbol: {} };
const NEW_TUNE = "title: New tune\nkey: C\ntime: 4/4\n\n| C | % | % | % |\n";

/** The note (or rest) at a position, seeing an empty bar as one bar-long rest. */
function noteAt(chart: Chart, ref: NoteRef) {
  const { bars, timing } = barTimeline(chart);
  const bar = bars[ref.bar];
  return bar ? melodyOf(bar, timing[ref.bar]!.beats)[ref.note] : undefined;
}

type Mode = "practice" | "spectate";

export default function App() {
  // --- chart ---
  const [text, setText] = usePersistentState("chartText", EXAMPLE_CHARTS[0]!.text);
  const parsed = useMemo(() => parseChartText(text), [text]);
  const chart = parsed.chart;
  const slots = useMemo(() => chordSlots(chart), [chart]);
  const chartId = chart.title ?? "untitled";
  const timing = useMemo(() => barTimeline(chart).timing, [chart]);
  const hasMelody = useMemo(() => chart.sections.some((s) => s.bars.some((b) => b.melody?.length)), [chart]);
  const musicKey = useMemo(() => parseKey(chart.key), [chart.key]);
  const [mode, setMode] = usePersistentState<Mode>("mode", "practice");
  // Shorts: a bare stage for screen-recording (sheet and keys only). The tune plays once, with no count-in.
  const [shorts, setShorts] = useState(false);
  // Game: the melody as a game, played by touch on the staff. The tune plays once, after a count-in.
  const [game, setGame] = useState(false);
  // Read: sight-reading practice with the phone on its side. Four bars at a time, and the keys the tune needs.
  const [reading, setReading] = useState(false);
  /** There the melody is yours to play: the band leaves it out unless it is asked for. */
  const [readMelody, setReadMelody] = usePersistentState("readMelody", false);
  /** The tune has just played through on the stage: its last chord stays up until the next start. */
  const [played, setPlayed] = useState(false);
  /** Shorts video: the chorus goes round (pickup included) instead of playing once. */
  const [looping, setLooping] = useState(false);
  // Four bars a line shows the sheet like a page; two makes the notes large.
  const [shortsBars, setShortsBars] = usePersistentState<2 | 4>("shortsView", 4);
  const [sheetLayout, setSheetLayout] = usePersistentState<SheetLayout>("sheetLayout", "follow");
  const [pageKeys, setPageKeys] = usePersistentState("pageKeys", false);
  const [sheetZoom, setSheetZoom] = usePersistentState("sheetZoom", 1);
  const zoomBy = (f: number) => setSheetZoom(Math.min(3, Math.max(1, Math.round(sheetZoom * f * 100) / 100)));
  const [backing, setBacking] = usePersistentState<"real" | "synth">("backing", "real");
  const [backingState, setBackingState] = useState<BackingState>("synth");
  const [storedDrums, setDrums] = usePersistentState<DrumStyle>("drums", "auto");
  const [storedBass, setBassStyle] = usePersistentState<BassStyle>("bassStyle", "auto");
  const [storedComping, setComping] = usePersistentState<CompStyle>("comping", "auto");
  const [drumFills, setDrumFills] = usePersistentState("drumFills", true);
  const [functionMarks, setFunctionMarks] = usePersistentState("functionMarks", true);
  const [storedFunctionStyle, setFunctionStyle] = usePersistentState<FaceSetId>("functionStyle", DEFAULT_FACE_SET);
  const functionStyle = FACE_SETS.some((s) => s.id === storedFunctionStyle) ? storedFunctionStyle : DEFAULT_FACE_SET;
  // A style this version doesn't know (saved by a newer one, say) falls back to following the feel.
  const drums: DrumStyle = DRUM_STYLES.some((d) => d.id === storedDrums) ? storedDrums : "auto";
  const bassStyle: BassStyle = BASS_STYLES.some((b) => b.id === storedBass) ? storedBass : "auto";
  const comping: CompStyle = COMP_STYLES.some((c) => c.id === storedComping) ? storedComping : "auto";
  const [storedHarmony, setHarmony] = usePersistentState<HarmonyMode>("harmony", "standard");
  const harmony: HarmonyMode = HARMONY_MODES.some((m) => m.id === storedHarmony) ? storedHarmony : "standard";
  const [levels, setLevels] = usePersistentState<Record<Part, number>>("levels", { melody: 75, piano: 75, bass: 75, drums: 75, lead: 75 });
  const [showDegrees, setShowDegrees] = usePersistentState("showDegrees", true);
  const [leadSound, setLeadSound] = usePersistentState<SoundId>("leadSound", "soft");
  const [melodySound, setMelodySound] = usePersistentState<SoundId>("melodySound", "sax");
  const [vibe, setVibe] = usePersistentState<Vibe>("vibe", "default");
  const [warble, setWarble] = usePersistentState("warble", 30);
  const [vinyl, setVinyl] = usePersistentState("vinyl", 50);
  // Each vibe remembers the melody and keyboard sounds last used with it.
  const [vibeSounds, setVibeSounds] = usePersistentState<Partial<Record<Vibe, { melody: SoundId; lead: SoundId }>>>("vibeSounds", {});
  const chooseVibe = (next: Vibe) => {
    if (next === vibe) return;
    const remembered = { ...vibeSounds, [vibe]: { melody: melodySound, lead: leadSound } };
    const sounds = remembered[next] ?? VIBES.find((v) => v.id === next)!.sounds;
    setVibeSounds(remembered);
    setMelodySound(sounds.melody);
    setLeadSound(sounds.lead);
    setVibe(next);
  };

  // --- playback settings ---
  const [feel, setFeel] = usePersistentState<FeelId>("feel", "swing");
  const [tempo, setTempo] = usePersistentState("tempo", 140);
  const [swing, setSwing] = usePersistentState<number | null>("swing", null);
  const [countIn, setCountIn] = usePersistentState("countIn", 1);
  const [mute, setMute] = usePersistentState<Record<Track, boolean>>("mute", { bass: false, piano: false, drums: false, melody: false });
  const [showEditor, setShowEditor] = useState(false);

  // --- saved tunes, and the note being corrected ---
  const lib = useLibrary();
  const [currentId, setCurrentId] = usePersistentState<string | null>("currentTune", null);
  const [showTunes, setShowTunes] = useState(false);
  const [noteSelRaw, setNoteSel] = useState<NoteRef | null>(null);
  const undoStack = useRef<string[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const closeNoteEditor = () => {
    setNoteSel(null);
    undoStack.current = [];
    setUndoCount(0);
  };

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
    () =>
      arrange(chart, {
        feel, swing: swing ?? undefined, countInBars: shorts ? 0 : game || reading ? Math.max(1, countIn) : countIn, seed: 1, drums, fills: drumFills, bass: bassStyle, comping, harmony, key: musicKey,
        // Square waves want fewer notes, set higher, for a chord to come through.
        voicing: vibe === "chiptune" ? "lean" : "full",
      }),
    [chart, feel, swing, countIn, shorts, game, reading, drums, drumFills, bassStyle, comping, harmony, musicKey, vibe],
  );
  /** In the game the band goes round a second time, to be improvised over: the tune arranged again, so that the band does not play the very same chorus twice. */
  const encore = useMemo(
    () =>
      game
        ? arrange(chart, {
            feel, swing: swing ?? undefined, countInBars: 0, seed: 2, drums, fills: drumFills, bass: bassStyle, comping, harmony, key: musicKey,
            voicing: vibe === "chiptune" ? "lean" : "full",
          })
        : null,
    [game, chart, feel, swing, drums, drumFills, bassStyle, comping, harmony, musicKey, vibe],
  );

  const [melodyNow, setMelodyNow] = useState<MelodyNow | null>(null);
  useEffect(() => engine.onPosition(setBeat), []);
  useEffect(() => engine.onMelody(setMelodyNow), []);
  /**
   * Which parts of the band the keyboard shows the notes of. The bass is shown of its own accord
   * for a tune with a written bass line, until it is switched one way or the other by hand.
   */
  const [keyboardParts, setKeyboardParts] = usePersistentState<{ melody: boolean; keys: boolean; bass: "auto" | "on" | "off" }>("keyboardParts", {
    melody: true,
    keys: false,
    bass: "auto",
  });
  const hasWrittenBass = useMemo(() => arrangement.events.some((e) => e.track === "bass" && !!e.ids), [arrangement]);
  const partsShown = useMemo(
    () => ({ melody: keyboardParts.melody, keys: keyboardParts.keys, bass: keyboardParts.bass === "auto" ? hasWrittenBass : keyboardParts.bass === "on" }),
    [keyboardParts, hasWrittenBass],
  );
  const setPart = useCallback(
    (part: KeyboardPart, on: boolean) => setKeyboardParts((was) => ({ ...was, [part]: part === "bass" ? (on ? "on" : "off") : on })),
    [setKeyboardParts],
  );
  /** The bass note sounding now: followed for a written line (on the sheet) and for a keyboard that shows the bass. */
  const [bassNow, setBassNow] = useState<MelodyNow | null>(null);
  const followBass = hasWrittenBass || partsShown.bass;
  useEffect(() => {
    if (!followBass) return setBassNow(null);
    return engine.onBass(setBassNow);
  }, [followBass]);
  /** The chord the piano is playing now, for a keyboard that shows the comping. */
  const [pianoNow, setPianoNow] = useState<number[] | null>(null);
  useEffect(() => {
    if (!partsShown.keys) return setPianoNow(null);
    return engine.onPiano(setPianoNow);
  }, [partsShown.keys]);
  useEffect(() => engine.onBacking(setBackingState), []);
  useEffect(() => engine.setBacking(backing), [backing]);
  useEffect(() => engine.setVibe(vibe), [vibe]);
  useEffect(() => engine.setWarble(warble), [warble]);
  useEffect(() => engine.setVinyl(vinyl), [vinyl]);
  useEffect(() => {
    (Object.keys(levels) as Part[]).forEach((part) => engine.setLevel(part, levels[part]));
  }, [levels]);
  // (In the game the touches play the tune: in the melody's voice, and the band leaves the melody out.)
  useEffect(() => engine.setSound("lead", game ? melodySound : leadSound), [leadSound, melodySound, game]);
  useEffect(() => engine.setSound("melody", melodySound), [melodySound]);
  const loopArrangement = useMemo(() => withLoopedPickup(arrangement), [arrangement]);
  useEffect(() => {
    if (playing) engine.load(shorts && looping ? loopArrangement : arrangement, !shorts || looping);
  }, [arrangement, loopArrangement, playing, shorts, looping]);
  useEffect(
    () =>
      engine.onEnded(() => {
        engine.stop();
        setPlaying(false);
        setPlayed(true);
      }),
    [],
  );
  useEffect(() => engine.setTempo(tempo), [tempo]);
  useEffect(() => {
    (["bass", "piano", "drums", "melody"] as Track[]).forEach((t) => (engine.mute[t] = !!mute[t] || (t === "melody" && (game || (reading && !readMelody)))));
  }, [mute, game, reading, readMelody]);
  // Closed, or (on a phone or tablet) put out of sight: stop and go silent at once, so nothing is
  // left sounding as the page goes. On a computer a tab in the background plays on: the band may be
  // wanted while you read the chart somewhere else.
  useEffect(() => {
    const leave = () => {
      engine.hush();
      setPlaying(false);
      setLooping(false);
    };
    const handheld = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const seen = () => handheld && document.visibilityState === "hidden" && leave();
    document.addEventListener("visibilitychange", seen);
    document.addEventListener("freeze", leave);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      document.removeEventListener("freeze", leave);
      window.removeEventListener("pagehide", leave);
    };
  }, []);

  const play = async () => {
    await engine.init();
    engine.setTempo(tempo);
    engine.load(arrangement, !shorts);
    engine.play();
    setPlaying(true);
    setPlayed(false);
  };
  /** Start the chorus going round from a given beat (for recording a video that loops). */
  const playLoop = async (fromBeat: number) => {
    await engine.init();
    engine.setTempo(tempo);
    setLooping(true);
    engine.load(loopArrangement, true);
    engine.play(fromBeat);
    setPlaying(true);
    setPlayed(false);
  };
  const stop = () => {
    engine.stop();
    setPlaying(false);
    setLooping(false);
  };

  /** Load a chart and apply the tempo/feel written in its header. It starts out unsaved. */
  const loadChart = (t: string) => {
    setCurrentId(null);
    closeNoteEditor();
    setText(t);
    const { meta } = parseChartText(t);
    const bpm = Number(meta.tempo);
    if (bpm > 0) setTempo(bpm);
    const f = FEELS.find((x) => x.id === meta.feel || x.label.toLowerCase() === meta.feel?.toLowerCase());
    if (f) setFeel(f.id);
    setSelected({ bar: 0, slot: 0 });
    setShowEditor(false);
  };

  /** Charts read from an image arrive in two steps: chords first, then the same chart with melody. */
  const importedText = useRef<string | null>(null);
  /** The tune the last read made, and the tune open now (for callbacks that outlive a render). */
  const importedId = useRef<string | null>(null);
  const currentIdRef = useRef<string | null>(null);
  const textRef = useRef(text);
  textRef.current = text;
  currentIdRef.current = currentId;
  const importChart = useCallback(
    (t: string, stage: "chords" | "melody", sameSheet = false): boolean => {
      if (stage === "melody" && textRef.current !== importedText.current) return false; // edited meanwhile
      importedText.current = t;
      setText(t);
      if (stage === "chords") {
        setSelected({ bar: 0, slot: 0 });
        setNoteSel(null);
        // A tune read from a sheet goes straight into the library, so it never has to be read twice.
        // Read again (with a page added, say) while that tune is still the one open, it is replaced.
        const before = sameSheet && importedId.current === currentIdRef.current ? library.get(importedId.current) : undefined;
        const id = before?.id ?? newTuneId();
        library.save({ ...before, id, title: parseChartText(t).chart.title ?? "Untitled chart", text: t, updated: Date.now() });
        importedId.current = id;
        setCurrentId(id);
      }
      return true;
    },
    [setText, setCurrentId],
  );

  // --- saved tunes ---
  const title = chart.title ?? "Untitled chart";
  // Keep the saved copy of the open tune up to date with every change.
  useEffect(() => {
    const stored = library.get(currentId);
    if (!stored || (stored.text === text && stored.tempo === tempo && stored.feel === feel)) return;
    library.save({ id: stored.id, title, text, tempo, feel, updated: Date.now() });
  }, [text, tempo, feel, currentId, title]);
  // The open tune changed on another device (or was deleted there): follow it.
  useEffect(() => {
    if (!currentId) return;
    const stored = library.get(currentId);
    if (!stored) {
      if (lib.status === "account") setCurrentId(null);
      return;
    }
    if (stored.text === textRef.current) return;
    setText(stored.text);
    if (stored.tempo) setTempo(stored.tempo);
    const f = FEELS.find((x) => x.id === stored.feel);
    if (f) setFeel(f.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib.tunes]);

  const openTune = (tune: Tune) => {
    stop();
    closeNoteEditor();
    setText(tune.text);
    if (tune.tempo) setTempo(tune.tempo);
    const f = FEELS.find((x) => x.id === tune.feel);
    if (f) setFeel(f.id);
    setCurrentId(tune.id);
    setSelected({ bar: 0, slot: 0 });
    setShowEditor(false);
    setShowTunes(false);
  };
  // The page was reloaded in a viewer that keeps nothing of its own: go back to the tune that was open.
  const restoreId = useTuneToRestore();
  useEffect(() => {
    if (!restoreId) return;
    const tune = library.get(restoreId);
    // Not there yet: wait for the library, unless it has answered in full and the tune is gone.
    if (!tune) {
      if (lib.status === "account") settings.doneRestoring();
      return;
    }
    settings.doneRestoring();
    // Only over the chart the app starts with: anything typed or opened since stays.
    if (currentId === null && textRef.current === EXAMPLE_CHARTS[0]!.text) openTune(tune);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreId, lib.tunes, lib.status]);
  const saveCurrent = () => {
    const id = newTuneId();
    library.save({ id, title, text, tempo, feel, updated: Date.now() });
    setCurrentId(id);
  };
  const deleteTune = (id: string) => {
    library.remove(id);
    if (id === currentId) setCurrentId(null);
  };

  // --- correcting notes on the sheet ---
  const noteSel = useMemo(() => {
    if (!noteSelRaw) return null;
    const { bars, timing } = barTimeline(chart);
    const bar = bars[noteSelRaw.bar];
    if (!bar) return null;
    return { bar: noteSelRaw.bar, note: Math.min(noteSelRaw.note, melodyOf(bar, timing[noteSelRaw.bar]!.beats).length - 1) };
  }, [noteSelRaw, chart]);
  /** Sound a note briefly, so a correction can be checked by ear (not over the tune while it plays). */
  const blip = useCallback(
    (pitch: string | null | undefined) => {
      const p = pitch ? parsePitch(pitch) : null;
      if (!p || playing) return;
      void engine.init().then(() => {
        engine.leadOn(p.midi, 0.7);
        setTimeout(() => engine.leadOff(p.midi), 320);
      });
    },
    [playing],
  );
  const selectNote = useCallback(
    (ref: NoteRef) => {
      setNoteSel(ref);
      blip(noteAt(chart, ref)?.pitch);
    },
    [chart, blip],
  );
  const editNote = (edit: NoteEdit) => {
    if (!noteSel) return;
    const result = editMelody(chart, noteSel, edit, musicKey);
    undoStack.current.push(text);
    setUndoCount(undoStack.current.length);
    setText(chartTextAfterEdit(text, result.chart));
    setNoteSel(result.select);
    if (edit.type !== "length" && edit.type !== "tie" && edit.type !== "delete" && edit.type !== "fit") blip(noteAt(result.chart, result.select)?.pitch);
  };
  /** Whether the tune's written bass figure can carry on under the rest of it, and whether it is set to. */
  const simile = useMemo(() => bassSimile(chart), [chart]);
  const toggleSimile = (on: boolean) => setText(chartTextAfterEdit(text, setBassSimile(chart, on)));
  const undoEdit = () => {
    const previous = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (previous !== undefined) setText(previous);
  };
  const moveNote = (dir: 1 | -1) => {
    const next = noteSel && neighbourNote(chart, noteSel, dir);
    if (next) selectNote(next);
  };

  // --- which chord the keyboard follows ---
  // Looping, the beat wraps round; played once, the last chord stays while the final bar rings out.
  const formBeats = Math.max(1, arrangement.totalBeats);
  // Going round, the pickup is played over the end of the last bar: the sheet is back on the pickup bar by then.
  const loopedPickup = looping && arrangement.pickupBeats > 0 && beat >= formBeats - arrangement.pickupBeats;
  const playingSlot =
    !playing || beat < 0
      ? undefined
      : loopedPickup
        ? slotAtBeat(slots, beat - (formBeats - arrangement.pickupBeats))
        : shorts && !looping && beat >= formBeats
          ? slots[slots.length - 1]
          : slotAtBeat(slots, beat % formBeats);
  const pointedSlot =
    playingSlot ?? (shorts && played ? slots[slots.length - 1] : undefined) ?? slots.find((s) => s.barIndex === selected.bar && s.slotIndex === selected.slot) ?? slots[0];
  // On the Shorts stage the keyboard is never blank: over a bar with no chord (a pickup) it shows the chord coming up.
  const focusSlot =
    shorts && pointedSlot && !parseChord(pointedSlot.symbol)
      ? (slots.slice(slots.indexOf(pointedSlot) + 1).find((s) => parseChord(s.symbol)) ?? pointedSlot)
      : pointedSlot;
  const nextSlot = focusSlot ? slots[(slots.indexOf(focusSlot) + 1) % slots.length] : undefined;
  const playingBar = playingSlot?.barIndex ?? -1;

  const choiceFor = useCallback(
    (bar: number, slot: number, symbol: string) => resolveChoice(overrides, bar, slot, symbol),
    [overrides],
  );

  const focusChord = focusSlot ? parseChord(focusSlot.symbol) : null;
  /** What each chord is doing in the harmony, so that tonics and dominants can be set in faces of their own. */
  const functions = useMemo(() => (functionMarks ? chartFunctions(chart, musicKey) : null), [functionMarks, chart, musicKey]);
  const faces = useMemo(() => (functionMarks ? facesOf(functionStyle) : null), [functionMarks, functionStyle]);
  const focusChoice = focusSlot ? choiceFor(focusSlot.barIndex, focusSlot.slotIndex, focusSlot.symbol) : undefined;
  // Memoized so the keyboard only re-renders when the chord (or settings) change, not every beat.
  const guide = useMemo(
    () => (focusChord ? noteGuide(focusChord, improv.level, focusChoice, musicKey) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusSlot?.symbol, focusSlot?.barIndex, focusSlot?.slotIndex, improv.level, focusChoice?.scaleId, focusChoice?.root, musicKey],
  );

  /**
   * The bass and the comping each get a keyboard of their own when shown, placed to hold the whole
   * part as it sounds: from a C where that fits, else from the white key at or under its lowest
   * note, else with more octaves.
   */
  const partRanges = useMemo(() => {
    const range = (track: "bass" | "piano") => {
      let lowest = Infinity;
      let highest = -Infinity;
      for (const e of arrangement.events) {
        if (e.track !== track) continue;
        lowest = Math.min(lowest, ...e.midi);
        highest = Math.max(highest, ...e.midi);
      }
      if (lowest === Infinity) return null;
      const c = Math.floor(lowest / 12) * 12;
      if (highest <= c + improv.octaves * 12) return { low: c, octaves: improv.octaves };
      const white = [1, 3, 6, 8, 10].includes(lowest % 12) ? lowest - 1 : lowest;
      if (highest <= white + improv.octaves * 12) return { low: white, octaves: improv.octaves };
      return { low: c, octaves: Math.ceil((highest - c) / 12) };
    };
    return { bass: range("bass"), keys: range("piano") };
  }, [arrangement, improv.octaves]);
  /** Over a bar with no chord, a written bass line still spells one out: its keyboard says what each note is against that. */
  const impliedChords = useMemo(() => impliedBassChords(barTimeline(chart).bars, musicKey), [chart, musicKey]);
  const impliedSymbol = pointedSlot && !parseChord(pointedSlot.symbol) ? (impliedChords[pointedSlot.barIndex] ?? null) : null;
  const bassGuide = useMemo(() => {
    const implied = impliedSymbol ? parseChord(impliedSymbol) : null;
    return implied ? noteGuide(implied, improv.level, undefined, musicKey) : guide;
  }, [impliedSymbol, improv.level, musicKey, guide]);

  /** A melody pitch described against the chord (and chosen scale) at that moment. */
  const contextFor = useCallback(
    (barIndex: number, beatInBar: number, midi: number, bass = false): NoteContext | null => {
      const t = timing[barIndex];
      const slot = t ? slotAtBeat(slots, t.startBeat + beatInBar) : undefined;
      const chord = slot ? parseChord(slot.symbol) : null;
      if (slot && chord) {
        const g = noteGuide(chord, "scale", resolveChoice(overrides, slot.barIndex, slot.slotIndex, slot.symbol), musicKey);
        const n = g.notes[midi % 12]!;
        return { degree: n.degree, role: n.role };
      }
      // A bass note over a bar with no chord: against the chord the bass line itself spells out.
      const implied = bass ? impliedChords[barIndex] : null;
      const spelled = implied ? parseChord(implied) : null;
      if (!spelled) return null;
      const n = noteGuide(spelled, "scale", undefined, musicKey).notes[midi % 12]!;
      return { degree: n.degree, role: n.role };
    },
    [timing, slots, overrides, musicKey, impliedChords],
  );

  /** What the selected note is against its chord, e.g. "b7 of C7". */
  const noteSelContext = useMemo(() => {
    const note = noteSel ? noteAt(chart, noteSel) : undefined;
    const pitch = note?.pitch ? parsePitch(note.pitch) : null;
    const t = noteSel ? timing[noteSel.bar] : undefined;
    if (!noteSel || !pitch || !t) return null;
    const { bars } = barTimeline(chart);
    const at = melodyOf(bars[noteSel.bar]!, t.beats).slice(0, noteSel.note).reduce((a, n) => a + n.beats, 0);
    const c = contextFor(noteSel.bar, at, pitch.midi);
    const slot = slotAtBeat(slots, t.startBeat + at);
    return c && slot ? `${c.degree} of ${prettySymbol(slot.symbol)}` : null;
  }, [noteSel, chart, timing, slots, contextFor]);

  const melodyReadout: MelodyReadout | null = useMemo(() => {
    const id = melodyNow?.ids[0];
    if (!id || !melodyNow) return null;
    const [b, i] = id.split("-").map(Number) as [number, number];
    const bars = chart.sections.flatMap((s) => s.bars);
    const notes = bars[b]?.melody;
    if (!notes?.[i]?.pitch) return null;
    const beatInBar = notes.slice(0, i).reduce((a, n) => a + n.beats, 0);
    const c = contextFor(b, beatInBar, melodyNow.midi);
    return c ? { name: notes[i]!.pitch!, midi: melodyNow.midi, ...c } : null;
  }, [melodyNow, chart, contextFor]);

  // In Spectate, slide the keyboard so the melody note is always on screen.
  const displayOctave = useMemo(() => {
    if (mode !== "spectate" || !melodyReadout) return undefined;
    const low = (improv.octave + 1) * 12;
    const high = low + improv.octaves * 12;
    const m = melodyReadout.midi;
    if (m < low) return Math.floor(m / 12) - 1;
    if (m > high) return Math.floor(m / 12) - 1 - (improv.octaves - 1);
    return undefined;
  }, [mode, melodyReadout, improv.octave, improv.octaves]);

  /**
   * The keyboards on the screen, top to bottom: one for each part switched on, in that part's own
   * register, with its notes marked as they sound. With none switched on, the plain keyboard.
   */
  const melodyKey = melodyReadout?.midi ?? null;
  const bassKey = bassNow?.midi ?? null;
  const keyboardRows = useMemo(() => {
    const own = { guide, low: ((displayOctave ?? improv.octave) + 1) * 12, octaves: improv.octaves };
    const rows: KeyboardRow[] = [];
    if (partsShown.melody) rows.push({ part: "melody", ...own, now: melodyKey === null ? [] : [melodyKey], labelNow: false });
    // (The comping and the bass go outside the level's notes all the time: their sounding keys always say what they are.)
    if (partsShown.keys && partRanges.keys) rows.push({ part: "keys", guide, ...partRanges.keys, now: pianoNow ?? [], labelNow: true });
    if (partsShown.bass && partRanges.bass) rows.push({ part: "bass", guide: bassGuide, ...partRanges.bass, now: bassKey === null ? [] : [bassKey], labelNow: true });
    if (!rows.length) rows.push({ part: null, ...own, now: [], labelNow: false });
    return rows;
  }, [partsShown, guide, bassGuide, displayOctave, improv.octave, improv.octaves, partRanges, melodyKey, pianoNow, bassKey]);

  const sheetScroll = useRef<HTMLElement>(null);
  const [sheetDrawn, setSheetDrawn] = useState(0);
  const onSheetDraw = useCallback(() => setSheetDrawn((n) => n + 1), []);
  useSheetHighlight(
    sheetScroll,
    melodyNow?.ids ?? null,
    playing ? (playingSlot?.barIndex ?? -1) : -1,
    mode === "spectate",
    sheetDrawn,
    // On the stage the playing line sits at the top, or one line down when the page shows several.
    shorts ? (shortsBars === 4 ? 1 : 0) : "center",
    bassNow?.ids ?? null,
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

  const enterShorts = () => {
    stop();
    closeNoteEditor();
    setShowEditor(false);
    setMode("spectate");
    setPlayed(false);
    setShorts(true);
  };
  const enterGame = () => {
    stop();
    closeNoteEditor();
    setShowEditor(false);
    setGame(true);
  };
  const enterRead = () => {
    stop();
    closeNoteEditor();
    setShowEditor(false);
    setReading(true);
  };
  if (reading) {
    return (
      <ReadStage
        chart={chart}
        title={title}
        arrangement={arrangement}
        tempo={tempo}
        setTempo={setTempo}
        musicKey={musicKey}
        playing={playing}
        onPlay={play}
        onStop={stop}
        playingBar={playingBar}
        nowIds={melodyNow?.ids ?? null}
        nowMidi={melodyNow?.midi ?? null}
        melodyOn={readMelody}
        setMelodyOn={setReadMelody}
        contextFor={contextFor}
        functions={functions}
        faces={faces}
        spare={{ low: (improv.octave + 1) * 12, octaves: improv.octaves }}
        onNoteOn={noteOn}
        onNoteOff={noteOff}
        onExit={() => {
          stop();
          setReading(false);
        }}
      />
    );
  }
  if (game) {
    return (
      <GameStage
        chart={chart}
        title={title}
        arrangement={arrangement}
        tempo={tempo}
        setTempo={setTempo}
        musicKey={musicKey}
        contextFor={contextFor}
        encore={encore ?? arrangement}
        choiceFor={choiceFor}
        onExit={() => {
          stop();
          setGame(false);
        }}
      />
    );
  }
  if (shorts) {
    return (
      <ShortsStage
        chart={chart}
        title={title}
        subtitle={[chart.key && `Key of ${chart.key}`, `${tempo} bpm`].filter(Boolean).join(" · ")}
        contextFor={contextFor}
        showDegrees={showDegrees}
        setShowDegrees={setShowDegrees}
        barsPerRow={shortsBars}
        setBarsPerRow={setShortsBars}
        functions={functions}
        faces={faces}
        functionMarks={functionMarks}
        setFunctionMarks={setFunctionMarks}
        guide={guide}
        melody={melodyReadout}
        rows={keyboardRows}
        parts={partsShown}
        setPart={setPart}
        bassIds={bassNow?.ids ?? null}
        lock={improv.lock}
        onNoteOn={noteOn}
        onNoteOff={noteOff}
        playing={playing}
        playingBar={playing ? (playingSlot?.barIndex ?? -1) : -1}
        nowIds={melodyNow?.ids ?? null}
        seconds={((arrangement.totalBeats - arrangement.pickupBeats) * 60) / tempo}
        loopFrom={arrangement.pickupBeats > 0 ? arrangement.totalBeats - arrangement.pickupBeats : 0}
        leadInBeats={arrangement.beatsPerBar}
        formBeats={arrangement.totalBeats - arrangement.pickupBeats}
        mix={(["melody", "piano", "bass", "drums"] as const)
          .map((part) => `${part === "piano" ? (vibe === "chiptune" ? "Chords" : "Piano") : part[0]!.toUpperCase() + part.slice(1)} ${mute[part] ? "off" : levels[part]}`)
          .join(" · ")}
        onPrepare={() => engine.init()}
        onPlay={play}
        onPlayLoop={playLoop}
        onStop={stop}
        onExit={() => {
          stop();
          setShorts(false);
        }}
        sheetScroll={sheetScroll}
        onSheetDraw={onSheetDraw}
      />
    );
  }

  return (
    <div className={`app ${mode === "spectate" && !showEditor ? `spectating ${sheetLayout === "page" ? "page-view" : ""}` : ""}`}>
      <header className="top">
        <div className="title">
          <h1>{chart.title ?? "Untitled chart"}</h1>
          <div className="subtitle">
            {[chart.composer, chart.key && `Key of ${chart.key}`, `${chart.timeSignature.beats}/${chart.timeSignature.unit}`]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="top-actions">
          <button className="btn" onClick={() => setShowTunes(true)}>Tunes</button>
          <button className="btn" onClick={() => (closeNoteEditor(), setShowEditor((v) => !v))}>
            {showEditor ? "Done" : "Edit"}
          </button>
        </div>
      </header>
      <div className="segmented mode-switch">
        <button className={mode === "practice" ? "on" : ""} onClick={() => (closeNoteEditor(), setMode("practice"))}>Practice</button>
        <button className={mode === "spectate" ? "on" : ""} onClick={() => setMode("spectate")}>Spectate</button>
        <button onClick={enterRead} title="Sight-reading practice with the phone on its side: four bars at a time, and a keyboard of the keys the tune needs">Read</button>
        <button onClick={enterGame} title="Play the melody as a game, by touch on the staff">Game</button>
        <button onClick={enterShorts} title="A bare stage for recording a YouTube Short">Shorts</button>
      </div>

      {mode === "practice" || showEditor ? (
      <main className="scroll">
      {showEditor && <ChartInput text={text} setText={setText} warnings={parsed.warnings} onLoad={loadChart} onImport={importChart} />}

      <ChartView
        chart={chart}
        playingBar={playingBar}
        focusKey={focusSlot ? slotKey(focusSlot.barIndex, focusSlot.slotIndex) : null}
        functions={functions}
        faces={faces}
        overrides={overrides}
        onSelect={(bar, slot) => setSelected({ bar, slot })}
      />
      </main>
      ) : (
        <>
          <div className="sheet-tools">
            <div className="segmented small" role="group" aria-label="Sheet view">
              <button className={sheetLayout === "follow" ? "on" : ""} onClick={() => setSheetLayout("follow")}>Follow</button>
              <button className={sheetLayout === "page" ? "on" : ""} onClick={() => setSheetLayout("page")}>Full page</button>
            </div>
            {/* Only for a tune with a written bass line: whether its figure carries on under the rest ("bass continues simile"). */}
            {simile.possible && (
              <label className="toggle" title="The written bass figure carries on through the tune, following the chords (bass continues simile)">
                <input type="checkbox" checked={simile.on} onChange={(e) => toggleSimile(e.target.checked)} aria-label="Bass continues simile" />
                Bass sim.
              </label>
            )}
            {sheetLayout === "page" && (
              <>
                <div className="zoom" role="group" aria-label="Sheet size">
                  <button className="icon-btn" onClick={() => zoomBy(1 / 1.25)} disabled={sheetZoom <= 1} aria-label="Smaller">−</button>
                  <button className="icon-btn" onClick={() => zoomBy(1.25)} disabled={sheetZoom >= 3} aria-label="Larger">+</button>
                </div>
                <label className="toggle">
                  <input type="checkbox" checked={pageKeys} onChange={(e) => setPageKeys(e.target.checked)} />
                  Piano
                </label>
              </>
            )}
            <label className="toggle">
              <input type="checkbox" checked={showDegrees} onChange={(e) => setShowDegrees(e.target.checked)} />
              Degrees
            </label>
            <label className="toggle" title="Set tonic and dominant chords in typefaces of their own">
              <input type="checkbox" checked={functionMarks} onChange={(e) => setFunctionMarks(e.target.checked)} />
              Function
            </label>
            {hasMelody && (
              <>
                <select value={melodySound} onChange={(e) => setMelodySound(e.target.value as SoundId)} aria-label="Melody sound">
                  {SOUNDS.map((x) => (
                    <option key={x.id} value={x.id}>♪ {x.label}</option>
                  ))}
                </select>
                <button className={`chip ${mute.melody ? "off" : "on"}`} onClick={() => setMute({ ...mute, melody: !mute.melody })}>
                  melody {mute.melody ? "muted" : "on"}
                </button>
              </>
            )}
          </div>
        <main className="scroll sheet-scroll" ref={sheetScroll}>
          {!hasMelody && (
            <p className="hint sheet-empty">
              This chart has no melody yet. Add <code>m|</code> lines under the chords (tap Edit), or read a lead-sheet screenshot that
              includes the melody. Or try an example with a melody:
              <span className="examples">
                {EXAMPLE_CHARTS.filter((ex) => ex.text.includes("\nm|")).map((ex) => (
                  <button key={ex.name} className="btn small" onClick={() => loadChart(ex.text)}>
                    {ex.name}
                  </button>
                ))}
              </span>
            </p>
          )}
          <Sheet
            chart={chart}
            contextFor={contextFor}
            showDegrees={showDegrees}
            layout={sheetLayout}
            zoom={sheetZoom}
            onDraw={onSheetDraw}
            selected={noteSel}
            onNoteTap={selectNote}
            functions={functions}
            faces={faces}
          />
          {hasMelody && !noteSel && <p className="hint sheet-tip">Tap a note to correct it.</p>}
        </main>
        </>
      )}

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
          hasMelody={hasMelody}
          melodySound={melodySound}
          setMelodySound={setMelodySound}
          vibe={vibe}
          setVibe={chooseVibe}
          warble={warble}
          setWarble={setWarble}
          vinyl={vinyl}
          setVinyl={setVinyl}
          backing={backing}
          setBacking={setBacking}
          backingState={backingState}
          drums={drums}
          setDrums={setDrums}
          bass={bassStyle}
          setBass={setBassStyle}
          comping={comping}
          setComping={setComping}
          fills={drumFills}
          setFills={setDrumFills}
          functionMarks={functionMarks}
          setFunctionMarks={setFunctionMarks}
          functionStyle={functionStyle}
          setFunctionStyle={setFunctionStyle}
          harmony={harmony}
          setHarmony={setHarmony}
          levels={levels}
          setLevels={setLevels}
        />
        {!showEditor && noteSel && mode === "spectate" && (
          <NoteEditor
            chart={chart}
            selected={noteSel}
            context={noteSelContext}
            onEdit={editNote}
            onMove={moveNote}
            canUndo={undoCount > 0}
            onUndo={undoEdit}
            onDone={closeNoteEditor}
          />
        )}
        {!showEditor && !(noteSel && mode === "spectate") && <ImprovPanel
          settings={improv}
          setSettings={setImprov}
          guide={guide}
          nextSymbol={nextSlot && nextSlot !== focusSlot ? nextSlot.symbol : undefined}
          isCustom={!!focusChoice}
          onChangeScale={() => focusSlot && setPicker({ bar: focusSlot.barIndex, slot: focusSlot.slotIndex })}
          onNoteOn={noteOn}
          onNoteOff={noteOff}
          melody={melodyReadout}
          displayOctave={displayOctave}
          rows={keyboardRows}
          parts={partsShown}
          setPart={setPart}
          leadSound={leadSound}
          setLeadSound={setLeadSound}
          compact={mode === "spectate" && !showEditor}
          hideKeyboard={mode === "spectate" && sheetLayout === "page" && !pageKeys}
        />}
      </div>

      {showTunes && (
        <TunesSheet
          library={lib}
          currentId={currentId}
          currentTitle={title}
          onOpen={openTune}
          onSaveCurrent={saveCurrent}
          onNew={() => {
            stop();
            loadChart(NEW_TUNE);
            setShowEditor(true);
            setShowTunes(false);
          }}
          onDelete={deleteTune}
          onClose={() => setShowTunes(false)}
        />
      )}

      {pickerSlot && pickerChord && (
        <ScalePicker
          musicKey={musicKey}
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
