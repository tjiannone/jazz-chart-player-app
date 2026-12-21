import { useEffect, useRef, useState } from "react";
import { chartToText, EXAMPLE_CHARTS, parseChord, pcToName } from "@jcp/core";
import { readChartFromImage, warmUpReader } from "../lib/api";
import { imageFromClipboard, imageFromPasteEvent, prepareImage } from "../lib/image";

type Tab = "type" | "photo" | "tap";

interface Props {
  text: string;
  setText: (t: string) => void;
  warnings: string[];
  /** Load a chart and apply its header settings (tempo/feel). */
  onLoad: (text: string) => void;
}

export function ChartInput({ text, setText, warnings, onLoad }: Props) {
  const [tab, setTab] = useState<Tab>("type");
  return (
    <div className="chart-input">
      <div className="segmented">
        <button className={tab === "type" ? "on" : ""} onClick={() => setTab("type")}>Type</button>
        <button className={tab === "photo" ? "on" : ""} onClick={() => setTab("photo")}>Screenshot</button>
        <button className={tab === "tap" ? "on" : ""} onClick={() => setTab("tap")}>Tap in</button>
      </div>
      {tab === "type" && <TypeTab text={text} setText={setText} warnings={warnings} onLoad={onLoad} />}
      {tab === "photo" && <PhotoTab onLoad={(t) => { onLoad(t); setTab("type"); }} />}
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

function PhotoTab({ onLoad }: { onLoad: (text: string) => void }) {
  const [preview, setPreview] = useState<{ dataUrl: string; base64: string; mediaType: string } | null>(null);
  const [status, setStatus] = useState<"idle" | "reading" | "error">("idle");
  const [message, setMessage] = useState<string>("");
  const [notes, setNotes] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const accept = async (blob: Blob) => {
    setNotes([]);
    setMessage("");
    setStatus("idle");
    setPreview(await prepareImage(blob));
  };

  useEffect(() => warmUpReader(), []);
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

  const pasteButton = async () => {
    try {
      const blob = await imageFromClipboard();
      if (blob) await accept(blob);
      else setMessage("No image on the clipboard. Copy a screenshot first, or choose a photo.");
    } catch {
      setMessage("This browser blocked the Paste button. Long-press the box below and choose Paste, or pick the screenshot from your photos.");
    }
  };

  const read = async () => {
    if (!preview) return;
    setStatus("reading");
    setMessage("");
    try {
      const res = await readChartFromImage(preview.base64, preview.mediaType);
      if (res.chart.sections.length === 0) {
        setStatus("error");
        setMessage("No chord chart found in that image.");
        setNotes(res.uncertainties);
        return;
      }
      const extra = [...res.uncertainties, ...res.unknownSymbols.map((s) => `Check chord "${s}": the player didn't recognise it.`)];
      setNotes(extra);
      setStatus("idle");
      const header = extra.length ? extra.map((n) => `# ${n}`).join("\n") + "\n" : "";
      onLoad(header + chartToText(res.chart));
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="photo-tab">
      <div className="photo-actions">
        <button className="btn" onClick={pasteButton}>Paste screenshot</button>
        <button className="btn" onClick={() => fileRef.current?.click()}>Choose / take photo</button>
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
      {!preview && (
        <div className="paste-target" contentEditable suppressContentEditableWarning inputMode="none" aria-label="Paste a screenshot here">
          Long-press here and choose Paste
        </div>
      )}
      {preview ? (
        <>
          <img className="photo-preview" src={preview.dataUrl} alt="Lead sheet to read" />
          <button className="btn primary wide" onClick={read} disabled={status === "reading"}>
            {status === "reading" ? "Reading chords…" : "Read chords from image"}
          </button>
        </>
      ) : (
        <p className="hint">Paste a screenshot of a lead sheet (or pick one from your photos) and the chords will be transcribed into an editable chart.</p>
      )}
      {message && <p className={status === "error" ? "error" : "hint"}>{message}</p>}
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
