import { useEffect, useRef, useState } from "react";
import { chartToText, EXAMPLE_CHARTS, joinPages, parseChord, pcToName, type LeadSheetReadResult } from "@jcp/core";
import { canReadLines, getReader, linesAlreadyRead, readChords, readerStatus, readLines, readMelody, resetReader, type ReadFailure } from "../lib/api";
import { ownKey, READER_MODELS, readerModel, saveOwnKey, saveReaderModel, type ReaderModel } from "../lib/ownKey";
import { imageFromClipboard, imageFromPasteEvent, prepareImage, type PreparedImage } from "../lib/image";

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

type ReadStage = "idle" | "lines" | "chords" | "melody";

/** One picture of the sheet: a page, in the order the pages are read. */
interface Page {
  id: number;
  image: PreparedImage;
}
let nextPageId = 1;

function PhotoTab({ onImport }: { onImport: Props["onImport"] }) {
  const [pages, setPages] = useState<Page[]>([]);
  /** Pictures still being opened and measured. */
  const [preparing, setPreparing] = useState(0);
  const [stage, setStage] = useState<ReadStage>("idle");
  const [progress, setProgress] = useState(0);
  const [pageNow, setPageNow] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [wantMelody, setWantMelody] = useState(true);
  const [message, setMessage] = useState<{ text: string; kind: "info" | "error" | "ok" } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const busy = stage !== "idle";
  const [byLine, setByLine] = useState(false);
  const [claude, setClaude] = useState(false);
  const [total, setTotal] = useState(0);
  /** These pages have been loaded as a tune: reading them again (or with a page more) replaces it. */
  const loaded = useRef(false);
  const busyRef = useRef(false);
  busyRef.current = busy;

  const images = pages.map((p) => p.image);
  const lineCount = images.reduce((a, img) => a + (img.systems?.length ?? 0), 0);

  /** Add pictures as further pages, in the order given. */
  const accept = async (blobs: Blob[]) => {
    if (blobs.length === 0 || busyRef.current) return;
    setPreparing((n) => n + blobs.length);
    let bad = 0;
    const reader = await getReader();
    for (const blob of blobs) {
      try {
        const image = await prepareImage(blob, reader.maxImages);
        setPages((list) => [...list, { id: nextPageId++, image }]);
      } catch {
        bad++;
      }
      setPreparing((n) => n - 1);
    }
    if (bad) setMessage({ text: bad === 1 && blobs.length === 1 ? "That file couldn't be opened as an image." : `${bad} of those files couldn't be opened as images.`, kind: "error" });
    else setMessage((m) => (m?.kind === "ok" ? { text: "Page added. Read again to take it in.", kind: "info" } : m?.kind === "error" ? null : m));
  };

  /** What there is to read a sheet with, and (bumped when a key is saved or removed) the cue to look again. */
  const [status, setStatus] = useState<Awaited<ReturnType<typeof readerStatus>> | null>(null);
  const [readerVersion, setReaderVersion] = useState(0);
  const readerChanged = () => {
    resetReader();
    setReaderVersion((n) => n + 1);
  };
  useEffect(() => {
    let current = true;
    void getReader().then((r) => current && setClaude(r.kind === "claude"));
    void readerStatus().then((s) => current && setStatus(s));
    return () => {
      current = false;
    };
  }, [readerVersion]);
  useEffect(() => {
    let current = true;
    void canReadLines(images).then((yes) => current && setByLine(yes));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, readerVersion]);
  useEffect(() => () => abort.current?.abort(), []); // stop if the editor is closed mid-read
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
  useEffect(() => {
    if (!busy) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage, busy]);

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

  const read = async () => {
    if (images.length === 0) return;
    if (status === "none") {
      setMessage({ text: "Reading a sheet here needs your Anthropic API key: add it above, then read again.", kind: "error" });
      return;
    }
    const ctl = new AbortController();
    abort.current = ctl;
    setMessage(null);
    setNotes([]);
    setProgress(0);
    setPageNow(0);
    if (byLine) {
      // Fast path: every line of music as its own close-up, chords and melody together.
      setStage("lines");
      setTotal(lineCount);
      try {
        // Asked to read pages that have all been read already: read them afresh.
        const res = await readLines(images, { signal: ctl.signal, onProgress: (d) => setProgress(d), fresh: linesAlreadyRead(images) });
        const barCount = res.chart.sections.reduce((a, s) => a + s.bars.length, 0);
        if (barCount === 0) {
          setMessage({ text: several ? "No music could be read from those pages." : "No music could be read from that image.", kind: "error" });
          setNotes(res.uncertainties);
          return;
        }
        const allNotes = [...res.uncertainties, ...res.unknownSymbols.map((s) => `Check chord "${s}": the player didn't recognise it.`)];
        setNotes(allNotes);
        onImport(asComments(allNotes) + chartToText(res.chart), "chords", loaded.current);
        loaded.current = true;
        setMessage({
          text: `Loaded ${barCount} bars${fromPages}${res.barsWithMelody ? `, melody in ${res.barsWithMelody}` : ""}. It is saved in Tunes. Compare it with your sheet in Spectate, where you can tap any note to correct it; the notes below list what to double-check.`,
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

    // Whole pages, one after another: the chords of each, then (if wanted) the melody of each.
    setStage("chords");
    try {
      const parts: (LeadSheetReadResult & { melodyIncluded: boolean })[] = [];
      for (const [i, img] of images.entries()) {
        setPageNow(i + 1);
        setProgress(0);
        const first = parts[0]?.chart;
        const context = i > 0 && first ? { page: i + 1, of: images.length, timeSignature: first.timeSignature, key: first.key } : undefined;
        parts.push(await readChords(img, { signal: ctl.signal, onProgress: setProgress, context }));
      }
      const res = joinPages(parts);
      const barCount = res.chart.sections.reduce((a, s) => a + s.bars.length, 0);
      if (barCount === 0) {
        setMessage({ text: several ? "No chord chart found on those pages." : "No chord chart found in that image.", kind: "error" });
        setNotes(res.uncertainties);
        return;
      }
      const chordNotes = [...res.uncertainties, ...res.unknownSymbols.map((s) => `Check chord "${s}": the player didn't recognise it.`)];
      setNotes(chordNotes);
      onImport(asComments(chordNotes) + chartToText(res.chart), "chords", loaded.current);
      loaded.current = true;

      if (!wantMelody || parts.every((p) => p.melodyIncluded)) {
        setMessage({ text: `Loaded ${barCount} bars${fromPages} and saved them in Tunes. Check them against your sheet, then tap Done.`, kind: "ok" });
        return;
      }

      setProgress(0);
      setStage("melody");
      try {
        const withMelody: LeadSheetReadResult[] = [];
        let barsWithMelody = 0;
        for (const [i, img] of images.entries()) {
          setPageNow(i + 1);
          setProgress(0);
          // A later page is read against its own bars, in the tune's key and time.
          const own = { ...parts[i]!.chart, key: parts[i]!.chart.key ?? parts[0]!.chart.key, timeSignature: parts[0]!.chart.timeSignature };
          const mel = await readMelody(img, own, { signal: ctl.signal, onProgress: setProgress });
          withMelody.push({ chart: mel.chart, uncertainties: [...parts[i]!.uncertainties, ...mel.uncertainties], unknownSymbols: parts[i]!.unknownSymbols });
          barsWithMelody += mel.barsWithMelody;
        }
        const joined = joinPages(withMelody);
        const allNotes = [...joined.uncertainties, ...joined.unknownSymbols.map((s) => `Check chord "${s}": the player didn't recognise it.`)];
        setNotes(allNotes);
        if (barsWithMelody === 0) {
          setMessage({ text: `Loaded ${barCount} bars of chords${fromPages}. No melody could be read from ${several ? "these pages" : "this image"}.`, kind: "ok" });
        } else if (onImport(asComments(allNotes) + chartToText(joined.chart), "melody")) {
          setMessage({
            text: `Loaded ${barCount} bars${fromPages} with melody in ${barsWithMelody}. It is saved in Tunes. Melody reading is a first draft: check it in Spectate, where you can tap any note to correct it.`,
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

  const onPage = several && pageNow > 0 ? ` (page ${pageNow} of ${pages.length})` : "";
  const statusLine =
    stage === "lines"
      ? progress > 0
        ? `Reading… ${progress} of ${total} lines done`
        : `Reading ${total} lines of music${several ? ` on ${pages.length} pages` : ""}…`
      : stage === "chords"
      ? progress > 0
        ? `Reading chords${onPage}… ${progress} so far`
        : `Looking at the page${onPage}… (this can take up to a minute)`
      : stage === "melody"
        ? progress > 0
          ? `Chords loaded. Reading melody${onPage}… bar ${progress}`
          : `Chords loaded. Reading the melody${onPage}…`
        : "";

  const small = pages.map((p, i) => ({ page: i + 1, px: p.image.staffSpacing })).filter((p) => p.px !== undefined && p.px < 9);
  const noStaves = pages.map((p, i) => ({ page: i + 1, found: (p.image.systems?.length ?? 0) > 0 })).filter((p) => !p.found);

  return (
    <div className="photo-tab">
      {(status === "none" || status === "own key") && <OwnKey has={status === "own key"} onChange={readerChanged} disabled={busy} />}
      <div className="photo-actions">
        <button className="btn" onClick={pasteButton} disabled={busy}>{pages.length ? "Paste another page" : "Paste screenshot"}</button>
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>{pages.length ? "Add photos" : "Choose / take photos"}</button>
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
      {!busy && (
        <div className={`paste-target ${pages.length ? "compact" : ""}`} contentEditable suppressContentEditableWarning inputMode="none" aria-label="Paste a screenshot here">
          {pages.length ? "Long-press here and choose Paste to add another page" : "Long-press here and choose Paste"}
        </div>
      )}
      {pages.length === 0 && preparing === 0 && (
        <p className="hint">
          Use a sharp, straight-on screenshot or photo of each page. For a tune that runs over several pages, add them all, in order,
          then read: they come out as one chart.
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
                  {p.image.systems?.length ? ` · ${p.image.systems.length} lines` : ""}
                </span>
                {several && (
                  <>
                    <button className="icon-btn small" onClick={() => move(i, -1)} disabled={busy || i === 0} aria-label={`Move page ${i + 1} earlier`}>◀</button>
                    <button className="icon-btn small" onClick={() => move(i, 1)} disabled={busy || i === pages.length - 1} aria-label={`Move page ${i + 1} later`}>▶</button>
                  </>
                )}
                <button className="icon-btn small" onClick={() => remove(p.id)} disabled={busy} aria-label={`Remove page ${i + 1}`}>✕</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {preparing > 0 && <p className="hint">Preparing {preparing === 1 ? "image" : `${preparing} images`}…</p>}
      {pages.length > 0 && (
        <>
          {byLine ? (
            <p className="hint">
              Found {lineCount} lines of music{several ? ` on ${pages.length} pages` : ""}. The app measures each note's height itself; Claude reads the chords and rhythms.
            </p>
          ) : (
            <>
              {claude && several && noStaves.length > 0 && noStaves.length < pages.length && (
                <p className="hint">
                  The lines of music couldn't be found on page {noStaves.map((p) => p.page).join(" and ")}, so every page will be read whole,
                  which is slower and less exact. A straighter, sharper picture of that page may fix it.
                </p>
              )}
              <label className="toggle">
                <input type="checkbox" checked={wantMelody} onChange={(e) => setWantMelody(e.target.checked)} disabled={busy} />
                Also read the melody (slower)
              </label>
            </>
          )}
          {byLine && small.length > 0 && (
            <p className="error">
              {several ? `Page ${small.map((p) => p.page).join(" and ")} is small` : "This picture is small"}: the notes are only about{" "}
              {Math.round(Math.min(...small.map((p) => p.px!)))} pixels tall, so some may be misjudged. A sharper or more zoomed-in
              screenshot will read better.
            </p>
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
            <div className="photo-read">
              <button className="btn primary wide" onClick={read} disabled={preparing > 0}>
                {message?.kind === "ok" ? "Read again" : several ? `Read ${pages.length} pages` : "Read from image"}
              </button>
              <button className="btn" onClick={startOver}>Start over</button>
            </div>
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

/**
 * The app on its own (not inside claude.ai) reads sheets with the person's own Anthropic API key.
 * This is where it is put in, changed and removed. It is kept on this device and goes only to Anthropic.
 */
function OwnKey({ has, onChange, disabled }: { has: boolean; onChange: () => void; disabled: boolean }) {
  const [typed, setTyped] = useState("");
  const [model, setModel] = useState<ReaderModel>(readerModel());
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    const key = typed.trim();
    if (!key) return;
    if (!saveOwnKey(key)) return setProblem("This browser wouldn't store the key (private browsing?).");
    setTyped("");
    setProblem(null);
    onChange();
  };
  if (has) {
    const key = ownKey() ?? "";
    return (
      <div className="own-key has">
        <span className="hint">Reading with your Anthropic API key (…{key.slice(-4)})</span>
        <select
          value={model}
          disabled={disabled}
          aria-label="Claude model used to read sheets"
          onChange={(e) => {
            const id = e.target.value as ReaderModel;
            setModel(id);
            saveReaderModel(id);
            onChange();
          }}
        >
          {READER_MODELS.map((m) => (
            <option key={m.id} value={m.id}>{m.label} ({m.hint})</option>
          ))}
        </select>
        <button
          className="link-btn"
          disabled={disabled}
          onClick={() => {
            saveOwnKey(null);
            onChange();
          }}
        >
          Remove key
        </button>
      </div>
    );
  }
  return (
    <div className="own-key">
      <p className="hint">
        <strong>Reading a sheet uses Claude.</strong> Here that takes your own Anthropic API key. Paste it once: it is kept on this
        device only, and sent only to Anthropic when you read a sheet. Each read is charged to your API account.
      </p>
      <div className="own-key-row">
        <input
          type="password"
          value={typed}
          placeholder="sk-ant-…"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Anthropic API key"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
        <button className="btn primary" onClick={save} disabled={!typed.trim()}>Save key</button>
      </div>
      {typed.trim() && !typed.trim().startsWith("sk-ant-") && <p className="hint">Anthropic API keys start with “sk-ant-”. Is this the right one?</p>}
      {problem && <p className="error">{problem}</p>}
      <p className="hint">Keys are made in the Claude Console (platform.claude.com), under API keys. Typing or tapping a chart in needs no key.</p>
    </div>
  );
}
