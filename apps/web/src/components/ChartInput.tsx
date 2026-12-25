import { useEffect, useRef, useState } from "react";
import { chartToText, EXAMPLE_CHARTS, parseChord, pcToName } from "@jcp/core";
import { imageFromClipboard, imageFromPasteEvent, prepareImage, type PreparedImage } from "../lib/image";
import { readPages } from "../lib/readSheet";

type Tab = "type" | "photo" | "tap";

interface Props {
  text: string;
  setText: (t: string) => void;
  warnings: string[];
  /** Load a chart and apply its header settings (tempo/feel). */
  onLoad: (text: string) => void;
  /** A chart read from one or more pictures. "melody" is the second pass for the same pictures;
   *  returns false if it was not applied because the chart changed in between. `sameSheet`:
   *  these pictures were loaded before (a page was added, or they were read again), so the
   *  tune they made is replaced rather than a second one saved. */
  onImport: (text: string, stage: "chords" | "melody", sameSheet?: boolean) => boolean;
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


/** One picture of the sheet: a page, in the order the pages are read. */
interface Page {
  id: number;
  image: PreparedImage;
}
let nextPageId = 1;

function PhotoTab({ onImport }: { onImport: Props["onImport"] }) {
  const [pages, setPages] = useState<Page[]>([]);
  /** Pictures still being opened and read. */
  const [preparing, setPreparing] = useState(0);
  const [message, setMessage] = useState<{ text: string; kind: "info" | "error" | "ok" } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  /** These pages have been loaded as a tune: reading them again (or with a page more) replaces it. */
  const loaded = useRef(false);

  const images = pages.map((p) => p.image);
  const lineCount = images.reduce((a, img) => a + img.lines, 0);

  /** Add pictures as further pages, in the order given. Each is read as it is added. */
  const accept = async (blobs: Blob[]) => {
    if (blobs.length === 0) return;
    setPreparing((n) => n + blobs.length);
    let bad = 0;
    for (const blob of blobs) {
      try {
        // (A breath first, so the "Reading…" line is on screen before the work starts.)
        await new Promise((r) => setTimeout(r, 30));
        const image = await prepareImage(blob);
        setPages((list) => [...list, { id: nextPageId++, image }]);
      } catch {
        bad++;
      }
      setPreparing((n) => n - 1);
    }
    if (bad) setMessage({ text: bad === 1 && blobs.length === 1 ? "That file couldn't be opened as an image." : `${bad} of those files couldn't be opened as images.`, kind: "error" });
    else setMessage((m) => (m?.kind === "ok" ? { text: "Page added. Load again to take it in.", kind: "info" } : m?.kind === "error" ? null : m));
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = imageFromPasteEvent(e);
      if (file) {
        e.preventDefault();
        void accept([file]);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pasteButton = async () => {
    try {
      const blob = await imageFromClipboard();
      if (blob) await accept([blob]);
      else setMessage({ text: "No image on the clipboard. Copy a screenshot first, or choose a photo.", kind: "info" });
    } catch {
      setMessage({
        text: "This browser blocked the Paste button. Long-press the box below and choose Paste, or pick the screenshot from your photos.",
        kind: "info",
      });
    }
  };

  const forget = () => {
    loaded.current = false;
    setMessage(null);
    setNotes([]);
  };
  const remove = (id: number) => {
    if (pages.length === 1) forget();
    setPages(pages.filter((p) => p.id !== id));
  };
  const move = (index: number, by: number) => {
    const to = index + by;
    if (to < 0 || to >= pages.length) return;
    const next = [...pages];
    [next[index], next[to]] = [next[to]!, next[index]!];
    setPages(next);
  };
  const startOver = () => {
    forget();
    setPages([]);
  };

  const asComments = (lines: string[]) => (lines.length ? lines.map((n) => `# ${n}`).join("\n") + "\n" : "");
  const several = pages.length > 1;
  const fromPages = several ? ` from ${pages.length} pages` : "";
  const noStaves = pages.map((p, i) => ({ page: i + 1, found: p.image.lines > 0 })).filter((p) => !p.found);

  const read = () => {
    if (images.length === 0) return;
    setMessage(null);
    setNotes([]);
    const res = readPages(images);
    const barCount = res ? res.chart.sections.reduce((a, s) => a + s.bars.length, 0) : 0;
    if (!res || barCount === 0) {
      setMessage({
        text: several
          ? noStaves.length
            ? `The lines of music couldn't be found on page ${noStaves.map((p) => p.page).join(" and ")}. Take that page out, or try a straighter, sharper picture of it.`
            : "No music could be read from those pages."
          : "No music could be read from that image. A straight-on, sharp screenshot of a printed lead sheet works best.",
        kind: "error",
      });
      setNotes(res?.uncertainties ?? []);
      return;
    }
    const allNotes = [...res.uncertainties, ...res.unknownSymbols.map((s) => `Check chord "${s}": the player didn't recognise it.`)];
    setNotes(allNotes);
    onImport(asComments(allNotes) + chartToText(res.chart), "chords", loaded.current);
    loaded.current = true;
    setMessage({
      text: `Loaded ${barCount} bars${fromPages}${res.barsWithMelody ? `, melody in ${res.barsWithMelody}` : ""}. It is saved in Tunes. The reading is a first draft: compare it with your sheet in Spectate, where you can tap any note to correct it, and fix any chord in the Type tab.`,
      kind: "ok",
    });
  };

  const small = pages.map((p, i) => ({ page: i + 1, px: p.image.staffSpacing })).filter((p) => p.px !== undefined && p.px < 9);

  return (
    <div className="photo-tab">
      <div className="photo-actions">
        <button className="btn" onClick={pasteButton}>{pages.length ? "Paste another page" : "Paste screenshot"}</button>
        <button className="btn" onClick={() => fileRef.current?.click()}>{pages.length ? "Add photos" : "Choose / take photos"}</button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) void accept(files);
            e.target.value = "";
          }}
        />
      </div>
      <div className={`paste-target ${pages.length ? "compact" : ""}`} contentEditable suppressContentEditableWarning inputMode="none" aria-label="Paste a screenshot here">
        {pages.length ? "Long-press here and choose Paste to add another page" : "Long-press here and choose Paste"}
      </div>
      {pages.length === 0 && preparing === 0 && (
        <p className="hint">
          The sheet is read here on your device: nothing is sent anywhere. It reads printed sheets best (a screenshot from a notation
          app or a PDF); handwriting and photos of paper are much less sure. For a tune that runs over several pages, add them all,
          in order: they come out as one chart.
        </p>
      )}
      {pages.length > 0 && (
        <ol className={`photo-pages ${several ? "several" : ""}`}>
          {pages.map((p, i) => (
            <li key={p.id} className="photo-page">
              <img className="photo-preview" src={p.image.dataUrl} alt={several ? `Page ${i + 1} of the lead sheet` : "Lead sheet to read"} />
              <div className="photo-page-bar">
                <span className="photo-page-name">
                  {several ? `Page ${i + 1}` : "1 page"}
                  {p.image.lines ? ` · ${p.image.lines} lines` : " · no music found"}
                </span>
                {several && (
                  <>
                    <button className="icon-btn small" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move page ${i + 1} earlier`}>◀</button>
                    <button className="icon-btn small" onClick={() => move(i, 1)} disabled={i === pages.length - 1} aria-label={`Move page ${i + 1} later`}>▶</button>
                  </>
                )}
                <button className="icon-btn small" onClick={() => remove(p.id)} aria-label={`Remove page ${i + 1}`}>✕</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {preparing > 0 && (
        <div className="read-status" role="status">
          <span className="spinner" aria-hidden />
          <span className="read-status-text">Reading {preparing === 1 ? "the page" : `${preparing} pages`}…</span>
        </div>
      )}
      {pages.length > 0 && (
        <>
          {lineCount > 0 && (
            <p className="hint">
              Found {lineCount} lines of music{several ? ` on ${pages.length} pages` : ""}.
            </p>
          )}
          {small.length > 0 && (
            <p className="error">
              {several ? `Page ${small.map((p) => p.page).join(" and ")} is small` : "This picture is small"}: the notes are only about{" "}
              {Math.round(Math.min(...small.map((p) => p.px!)))} pixels tall, so some may be misjudged. A sharper or more zoomed-in
              screenshot will read better.
            </p>
          )}
          <div className="photo-read">
            <button className="btn primary wide" onClick={read} disabled={preparing > 0}>
              {message?.kind === "ok" ? "Load again" : several ? `Load ${pages.length} pages` : "Load into the player"}
            </button>
            <button className="btn" onClick={startOver}>Start over</button>
          </div>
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
