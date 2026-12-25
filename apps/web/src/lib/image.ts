/**
 * Getting a picture of a lead sheet ready and reading it, all on the device.
 *
 * The page is drawn at a size where a notehead is some 20 pixels tall, its staves are found, the
 * noteheads and bar lines on each are measured, and the reader (lib/reader) works out the rest:
 * rhythms, signs, key, chord symbols. Nothing leaves the device.
 */

import { buildChartFromLines, chartToText, parseChartText, parseChord } from "@jcp/core";
import { describeHeads, describeMarks, describeSigns, describeWords, readLocally, type LineInput, type LocalReading } from "./reader";
import { wholeGlyph } from "./reader/text";
import { measureLine } from "./noteheads";
import { findStaves, toGray, type Staff } from "./staves";

export interface PreparedImage {
  /** Small preview of the whole page for the UI. */
  dataUrl: string;
  /** How many lines of music were found on the page. */
  lines: number;
  /** Distance between staff lines in the image as supplied, in pixels: below about 9, notes are too small to measure well. */
  staffSpacing?: number;
  /** The page as read (see lib/reader), when its staves could be found. */
  local?: LocalReading;
}

/** Enough detail for a full page; wider pictures are scaled to this before the staves are looked for. */
const TARGET_WIDTH = 1500;

export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file);
  const bitmapWidth = bitmap.width;
  const scale = Math.min(1, TARGET_WIDTH / bitmap.width);
  const page = document.createElement("canvas");
  page.width = Math.max(1, Math.round(bitmap.width * scale));
  page.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = page.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff"; // transparent PNGs -> white paper
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.drawImage(bitmap, 0, 0, page.width, page.height);
  bitmap.close();

  const dataUrl = scaled(page, Math.min(1, 900 / Math.max(page.width, page.height))).toDataURL("image/jpeg", 0.85);
  let found: ReturnType<typeof readPage> = null;
  try {
    found = readPage(page);
  } catch {
    found = null; // a page the reader trips over is a page it can't read
  }
  if (!found) return { dataUrl, lines: 0 };
  return { dataUrl, lines: found.local.measured.length, local: found.local, staffSpacing: (found.spacing / found.scale) * (bitmapWidth / page.width) };
}

/** Staff spacing the analysis works best at: big enough that a notehead is some 20 pixels tall. */
const ANALYSIS_SPACING = 20;

interface Analysis {
  canvas: HTMLCanvasElement;
  staves: Staff[];
  rgba: ImageData;
}

/** Find the staves, re-drawing the page larger first if they are small. */
function analysePage(page: HTMLCanvasElement): Analysis | null {
  const read = (canvas: HTMLCanvasElement): Analysis => {
    const rgba = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
    // Crisp print first; if a more sensitive reading of faint lines finds more staves, use that.
    let best: Analysis | null = null;
    for (const sensitivity of [0.22, 0.12]) {
      const staves = findStaves(toGray(rgba.data, canvas.width, canvas.height, sensitivity));
      if (!best || staves.length > best.staves.length) best = { canvas, staves, rgba };
    }
    return best!;
  };
  let a = read(page);
  if (a.staves.length === 0) return null;
  const spacings = a.staves.map((s) => s.spacing).sort((p, q) => p - q);
  const spacing = spacings[spacings.length >> 1]!;
  const k = Math.min(3, ANALYSIS_SPACING / spacing, Math.sqrt(10_000_000 / (page.width * page.height)));
  if (k > 1.15) {
    const big = document.createElement("canvas");
    big.width = Math.round(page.width * k);
    big.height = Math.round(page.height * k);
    const bctx = big.getContext("2d", { willReadFrequently: true })!;
    bctx.imageSmoothingQuality = "high";
    bctx.drawImage(page, 0, 0, big.width, big.height);
    const b = read(big);
    if (b.staves.length >= a.staves.length) a = b;
  }
  return a;
}

/** Measure every line of music on the page and read it. */
function readPage(page: HTMLCanvasElement): { local: LocalReading; spacing: number; scale: number } | null {
  const analysis = analysePage(page);
  if (!analysis) return null;
  const { canvas, rgba } = analysis;

  // The page as ink at two thresholds: firm ink only, and every faint line too.
  const strict = toGray(rgba.data, canvas.width, canvas.height, 0.36);
  const lenient = toGray(rgba.data, canvas.width, canvas.height, 0.2);
  const everyLine = analysis.staves.map((staff) => ({ staff, ...measureLine(strict, lenient, staff) }));
  // A staff with no clef and not one bar line is not a line of music: hand-written fake books
  // draw an empty staff behind the title. Counting it would shift every line that follows.
  const withMusic = everyLine.filter((l) => l.line.hasClef || l.line.barLines.length > 0);
  const kept = withMusic.length ? withMusic : everyLine;
  const local = readLocally(lenient, kept, strict);
  last = { canvas, gray: lenient, crisp: strict, lines: kept, local };
  const spacings = kept.map((l) => l.staff.spacing).sort((a, b) => a - b);
  return { local, spacing: spacings[spacings.length >> 1]!, scale: canvas.width / page.width };
}

function scaled(src: HTMLCanvasElement, factor: number): HTMLCanvasElement {
  if (factor >= 1) return src;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * factor));
  c.height = Math.max(1, Math.round(src.height * factor));
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** First image in a clipboard event, if any. */
export function imageFromPasteEvent(e: ClipboardEvent): File | null {
  for (const item of e.clipboardData?.items ?? []) {
    if (item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}

export async function imageFromClipboard(): Promise<Blob | null> {
  if (!navigator.clipboard?.read) return null;
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (type) return item.getType(type);
  }
  return null;
}

// ---------------------------------------------------------------------------
// For the reader's test bench (tools/reader), which drives the app in a browser:
// with ?bench in the address, the page hands out what the reader saw.
// ---------------------------------------------------------------------------

let last: { canvas: HTMLCanvasElement; gray: ReturnType<typeof toGray>; crisp: ReturnType<typeof toGray>; lines: LineInput[]; local: LocalReading } | null = null;

if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("bench")) {
  /** A picture read on the device: the chart as text, what was unsure, and what was seen where. */
  const readLocal = async (file: Blob): Promise<{ text: string; notes: string[]; reading: LocalReading } | null> => {
    const img = await prepareImage(file);
    if (!img.local) return null;
    const built = buildChartFromLines([img.local.reply], { measured: img.local.measured, linesPerReply: [img.local.measured.length], prefixDone: true });
    return { text: chartToText(built.chart), notes: built.uncertainties, reading: img.local };
  };
  /** The page as last analysed, with what the reader saw written on it: for checking by eye. */
  const annotated = (): string | null => {
    if (!last) return null;
    const c = document.createElement("canvas");
    c.width = last.canvas.width;
    c.height = last.canvas.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(last.canvas, 0, 0);
    ctx.font = "bold 15px sans-serif";
    ctx.textAlign = "center";
    for (const d of last.local.debug) {
      ctx.fillStyle = d.what.startsWith("r") ? "#0a58ca" : d.what.startsWith("time") ? "#198754" : "#d6336c";
      ctx.fillText(d.what, d.x, d.y - 26);
    }
    return c.toDataURL("image/png");
  };
  /** One character drawn in a typeface, as the reader sees a glyph (for tools/reader/glyphs.cjs). */
  const glyphOf = (font: string, text: string) => {
    // Drawn large, then brought down to the size writing has on a page being read and turned
    // to ink the way a page is: so the shape learnt is the shape met.
    const big = document.createElement("canvas");
    big.width = 800;
    big.height = 480;
    const bctx = big.getContext("2d")!;
    bctx.fillStyle = "#fff";
    bctx.fillRect(0, 0, big.width, big.height);
    bctx.fillStyle = "#000";
    bctx.font = font;
    bctx.fillText(text, 120, 320);
    const c = document.createElement("canvas");
    c.width = 400;
    c.height = 240;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(big, 0, 0, c.width, c.height);
    // (Firm ink, as writing is read from: over a third of the way from white to black.)
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const dark = new Uint8Array(c.width * c.height);
    for (let i = 0; i < dark.length; i++) dark[i] = (d[i * 4]! * 299 + d[i * 4 + 1]! * 587 + d[i * 4 + 2]! * 114) / 1000 < 163 ? 1 : 0;
    const glyph = wholeGlyph({ w: c.width, h: c.height, dark, lum: new Uint8Array(0) });
    return glyph && { aspect: glyph.aspect, grid: glyph.grid, w: glyph.x1 - glyph.x0 + 1, h: glyph.y1 - glyph.y0 + 1 };
  };
  const ceiling = (line: number) => (last && line > 0 ? last.lines[line - 1]!.staff.bottom + 2.2 * last.lines[line]!.staff.spacing : 0);
  (window as unknown as { jcpDebug?: unknown }).jcpDebug = {
    readLocal,
    annotated,
    glyphOf,
    parseChartText,
    parseChord,
    spacing: () => last?.lines.map((l) => l.staff.spacing),
    marks: (line: number) => (last ? describeMarks(last.gray, last.lines[line]!) : null),
    signs: (line: number) => (last ? describeSigns(last.gray, last.lines[line]!) : null),
    heads: (line: number) => (last ? describeHeads(last.gray, last.lines[line]!) : null),
    words: (line: number) => (last ? describeWords(last.crisp, last.lines[line]!, ceiling(line)) : null),
  };
}
