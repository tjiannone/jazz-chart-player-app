import { useEffect, useRef, useState } from "react";
import { chartToText, EXAMPLE_CHARTS, parseChord, pcToName } from "@jcp/core";
import { canReadLines, getReader, readChords, readLines, readMelody, type ReadFailure } from "../lib/api";
import { imageFromClipboard, imageFromPasteEvent, prepareImage, type PreparedImage } from "../lib/image";

type Tab = "type" | "photo" | "tap";

interface Props {
  text: string;
  setText: (t: string) => void;
  warnings: string[];
  /** Load a chart and apply its header settings (tempo/feel). */
  onLoad: (text: string) => void;
  /** A chart read from an image. "melody" is the second pass for the same image;
   *  returns false if it was not applied because the chart changed in between. */
  onImport: (text: string, stage: "chords" | "melody") => boolean;
}

export function ChartInput({ text, setText, warnings, onLoad, onImport }: Props) {
  const [tab, setTab] = useState<Tab>("type");
  return (
    <div className="chart-input">
      <div className="segmented">
        <button className={tab === "type" ? "on" : ""} onClick={() => setTab("type")}>Type</button>
        <button className={tab === "photo" ? "on" : ""} onClick={() => setTab("photo")}>Screenshot</button>
        <button className={tab === "tap" ? "on" : ""} onClick={() => setTab("tap")}>Tap in</button>
      </div>
      {tab === "type" && <TypeTab text={text} setText={setText} warnings={warnings} onLoad={onLoad} onImport={onImport} />}
      {/* Kept mounted so a read in progress survives switching tabs. */}
      <div hidden={tab !== "photo"}><PhotoTab onImport={onImport} /></div>
      {tab === "tap" && <TapTab append={(line) => setText(text.replace(/\s*$/, "\n") + line + "\n")} />}
    </div>
  );
}

function TypeTab({ text, setText, warnings, onLoad }: Props) {
  return (
    <>
      <textarea
        className="chart-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        rows={10}
        placeholder={"title: My Tune\ntime: 4/4\n[A]\n| Dm7 | G7 | Cmaj7 | % |"}
      />
      {warnings.length > 0 && (
        <ul className="warnings">
          {warnings.map((w, i) => <li key={i}>{w}</li>)}
        </ul>
      )}
      <details className="help">
        <summary>Format help & examples</summary>
        <p>
          Bars go between <code>|</code>. Chords in a bar split its beats evenly; use <code>/</code> to hold a chord for a beat
          (<code>| C7 / / F7 |</code>). <code>%</code> repeats the last bar. <code>[A]</code> starts a section. A line with no bars
          is one chord per bar: <code>Dm7 G7 Cmaj7</code>.
        </p>
        <div className="examples">
          {EXAMPLE_CHARTS.map((ex) => (
            <button key={ex.name} className="btn small" onClick={() => onLoad(ex.text)}>{ex.name}</button>
          ))}
        </div>
      </details>
    </>
  );
}

type ReadStage = "idle" | "preparing" | "lines" | "chords" | "melody";

function PhotoTab({ onImport }: { onImport: Props["onImport"] }) {
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [stage, setStage] = useState<ReadStage>("idle");
  const [progress, setProgress] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [wantMelody, setWantMelody] = useState(true);
  const [message, setMessage] = useState<{ text: string; kind: "info" | "error" | "ok" } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const busy = stage === "lines" || stage === "chords" || stage === "melody";
  const [byLine, setByLine] = useState(false);
  const [total, setTotal] = useState(0);

  const accept = async (blob: Blob) => {
    setNotes([]);
    setMessage(null);
    setStage("preparing");
    try {
      const reader = await getReader();
      const prepared = await prepareImage(blob, reader.maxImages);
      setImage(prepared);
      setByLine(await canReadLines(prepared));
    } catch {
      setMessage({ text: "That file couldn't be opened as an image.", kind: "error" });
    }
    setStage("idle");
  };

  useEffect(() => void getReader(), []);
  useEffect(() => () => abort.current?.abort(), []); // stop if the editor is closed mid-read
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = imageFromPasteEvent(e);
      if (file) {
        e.preventDefault();
        void accept(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);
  useEffect(() => {
    if (!busy) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage, busy]);

  const pasteButton = async () => {
    try {
      const blob = await imageFromClipboard();
      if (blob) await accept(blob);
      else setMessage({ text: "No image on the clipboard. Copy a screenshot first, or choose a photo.", kind: "info" });
    } catch {
      setMessage({
        text: "This browser blocked the Paste button. Long-press the box below and choose Paste, or pick the screenshot from your photos.",
        kind: "info",
      });
    }
  };

  const asComments = (lines: string[]) => (lines.length ? lines.map((n) => `# ${n}`).join("\n") + "\n" : "");

  const read = async () => {
    if (!image) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setMessage(null);
    setNotes([]);
    setProgress(0);
    if (byLine) {
      // Fast path: every line of music as its own close-up, chords and melody together.
      setStage("lines");
      setTotal(image.systems?.length ?? 0);
      try {
        const res = await readLines(image, { signal: ctl.signal, onProgress: (d) => setProgress(d) });
        const barCount = res.chart.sections.reduce((a, s) => a + s.bars.length, 0);
        if (barCount === 0) {
          setMessage({ text: "No music could be read from that image.", kind: "error" });
          setNotes(res.uncertainties);
          return;
        }
        const allNotes = [...res.uncertainties, ...res.unknownSymbols.map((s) => `Check chord "${s}": the player didn't recognise it.`)];
        setNotes(allNotes);
        onImport(asComments(allNotes) + chartToText(res.chart), "chords");
        setMessage({
          text: `Loaded ${barCount} bars${res.barsWithMelody ? `, melody in ${res.barsWithMelody}` : ""}. It is saved in Tunes. Compare it with your sheet in Spectate, where you can tap any note to correct it; the notes below list what to double-check.`,
          kind: "ok",
        });
      } catch (err) {
        const f = err as ReadFailure;
        setMessage({ text: f.message ?? String(err), kind: f.cancelled ? "info" : "error" });
      } finally {
        setStage("idle");
        abort.current = null;
      }
      return;
    }
    setStage("chords");
    try {
      const res = await readChords(image, { signal: ctl.signal, onProgress: setProgress });
      const barCount = res.chart.sections.reduce((a, s) => a + s.bars.length, 0);
      if (barCount === 0) {
        setMessage({ text: "No chord chart found in that image.", kind: "error" });
        setNotes(res.uncertainties);
        return;
      }
      const chordNotes = [...res.uncertainties, ...res.unknownSymbols.map((s) => `Check chord "${s}": the player didn't recognise it.`)];
      setNotes(chordNotes);
      onImport(asComments(chordNotes) + chartToText(res.chart), "chords");

      if (!wantMelody || res.melodyIncluded) {
        setMessage({ text: `Loaded ${barCount} bars and saved them in Tunes. Check them against your sheet, then tap Done.`, kind: "ok" });
        return;
      }

      setProgress(0);
      setStage("melody");
      try {
        const mel = await readMelody(image, res.chart, { signal: ctl.signal, onProgress: setProgress });
        const allNotes = [...chordNotes, ...mel.uncertainties];
        setNotes(allNotes);
        if (mel.barsWithMelody === 0) {
          setMessage({ text: `Loaded ${barCount} bars of chords. No melody could be read from this image.`, kind: "ok" });
        } else if (onImport(asComments(allNotes) + chartToText(mel.chart), "melody")) {
          setMessage({
            text: `Loaded ${barCount} bars with melody in ${mel.barsWithMelody}. It is saved in Tunes. Melody reading is a first draft: check it in Spectate, where you can tap any note to correct it.`,
            kind: "ok",
          });
        } else {
          setMessage({ text: "The chords were loaded. The melody wasn't added because the chart was edited meanwhile.", kind: "info" });
        }
      } catch (err) {
        const f = err as ReadFailure;
        setMessage({
          text: f.cancelled ? `Loaded ${barCount} bars of chords (melody skipped).` : `The chords were loaded, but the melody failed: ${f.message}`,
          kind: f.cancelled ? "ok" : "error",
        });
      }
    } catch (err) {
      const f = err as ReadFailure;
      setMessage({ text: f.message ?? String(err), kind: f.cancelled ? "info" : "error" });
    } finally {
      setStage("idle");
      abort.current = null;
    }
  };

  const statusLine =
    stage === "lines"
      ? progress > 0
        ? `Reading… ${progress} of ${total} lines done`
        : `Reading ${total} lines of music…`
      : stage === "chords"
      ? progress > 0
        ? `Reading chords… ${progress} so far`
        : "Looking at the page… (this can take up to a minute)"
      : stage === "melody"
        ? progress > 0
          ? `Chords loaded. Reading melody… bar ${progress}`
          : "Chords loaded. Reading the melody…"
        : "";

  return (
    <div className="photo-tab">
      <div className="photo-actions">
        <button className="btn" onClick={pasteButton} disabled={busy}>Paste screenshot</button>
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>Choose / take photo</button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void accept(f);
            e.target.value = "";
          }}
        />
      </div>
      {!image && stage !== "preparing" && (
        <>
          <div className="paste-target" contentEditable suppressContentEditableWarning inputMode="none" aria-label="Paste a screenshot here">
            Long-press here and choose Paste
          </div>
          <p className="hint">
            Use a sharp, straight-on screenshot or photo of one page. The chords are transcribed into an editable chart; reading the
            melody as well takes longer.
          </p>
        </>
      )}
      {stage === "preparing" && <p className="hint">Preparing image…</p>}
      {image && (
        <>
          <img className="photo-preview" src={image.dataUrl} alt="Lead sheet to read" />
          {byLine ? (
            <>
              <p className="hint">
                Found {image.systems?.length} lines of music. The app measures each note's height itself; Claude reads the chords and rhythms.
              </p>
              {image.staffSpacing !== undefined && image.staffSpacing < 9 && (
                <p className="error">
                  This picture is small: the notes are only about {Math.round(image.staffSpacing)} pixels tall, so some may be misjudged.
                  A sharper or more zoomed-in screenshot will read better.
                </p>
              )}
            </>
          ) : (
            <label className="toggle">
              <input type="checkbox" checked={wantMelody} onChange={(e) => setWantMelody(e.target.checked)} disabled={busy} />
              Also read the melody (slower)
            </label>
          )}
          {busy ? (
            <div className="read-status" role="status">
              <span className="spinner" aria-hidden />
              <span className="read-status-text">
                {statusLine} <span className="hint">{seconds}s</span>
              </span>
              <button className="btn small" onClick={() => abort.current?.abort()}>Stop</button>
            </div>
          ) : (
            <button className="btn primary wide" onClick={read}>
              {message?.kind === "ok" ? "Read again" : "Read from image"}
            </button>
          )}
        </>
      )}
      {message && <p className={message.kind === "error" ? "error" : message.kind === "ok" ? "ok" : "hint"}>{message.text}</p>}
      {notes.length > 0 && (
        <ul className="warnings">
          {notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}
    </div>
  );
}

const QUALITIES = ["", "maj7", "6", "m7", "m6", "m(maj7)", "7", "9", "13", "7sus4", "7b9", "7#9", "7#11", "7alt", "m7b5", "dim7", "aug", "69"];

/** Build bars by tapping: root, quality, optional bass, then add to the bar. */
function TapTab({ append }: { append: (line: string) => void }) {
  const [root, setRoot] = useState(0);
  const [quality, setQuality] = useState("maj7");
  const [bass, setBass] = useState<number | null>(null);
  const [bars, setBars] = useState<string[][]>([[]]);
  const [section, setSection] = useState("");
  const symbol = `${pcToName(root)}${quality}${bass !== null && bass !== root ? `/${pcToName(bass)}` : ""}`;
  const valid = parseChord(symbol) !== null;
  const current = bars[bars.length - 1]!;

  const addChord = () => setBars([...bars.slice(0, -1), [...current, symbol]]);
  const nextBar = () => current.length && setBars([...bars, []]);
  const undo = () => {
    if (current.length) setBars([...bars.slice(0, -1), current.slice(0, -1)]);
    else if (bars.length > 1) setBars(bars.slice(0, -1));
  };
  const commit = () => {
    const filled = bars.filter((b) => b.length);
    if (!filled.length) return;
    append(`| ${filled.map((b) => b.join(" ")).join(" | ")} |`);
    setBars([[]]);
  };

  return (
    <div className="tap-tab">
      <div className="grid-12">
        {Array.from({ length: 12 }, (_, pc) => (
          <button key={pc} className={`chip ${root === pc ? "on" : ""}`} onClick={() => setRoot(pc)}>{pcToName(pc)}</button>
        ))}
      </div>
      <div className="chips">
        {QUALITIES.map((q) => (
          <button key={q || "maj"} className={`chip ${quality === q ? "on" : ""}`} onClick={() => setQuality(q)}>{q || "maj"}</button>
        ))}
      </div>
      <label className="inline-field">
        Bass note
        <select value={bass ?? ""} onChange={(e) => setBass(e.target.value === "" ? null : Number(e.target.value))}>
          <option value="">root</option>
          {Array.from({ length: 12 }, (_, pc) => <option key={pc} value={pc}>/{pcToName(pc)}</option>)}
        </select>
      </label>
      <div className="tap-actions">
        <button className="btn primary" onClick={addChord} disabled={!valid}>Add {symbol}</button>
        <button className="btn" onClick={nextBar}>Next bar ▸</button>
        <button className="btn" onClick={undo}>Undo</button>
      </div>
      <div className="tap-preview">
        {bars.map((b, i) => <span key={i} className="tap-bar">{b.join(" ") || "…"}</span>)}
      </div>
      <div className="tap-actions">
        <button className="btn primary" onClick={commit}>Add line to chart</button>
      </div>
      <div className="tap-actions">
        <input className="text-input" value={section} onChange={(e) => setSection(e.target.value)} placeholder="Section name (A, B, Bridge)" aria-label="Section name" />
        <button className="btn" onClick={() => { if (section.trim()) { append(`[${section.trim()}]`); setSection(""); } }} disabled={!section.trim()}>+ Section</button>
      </div>
    </div>
  );
}
