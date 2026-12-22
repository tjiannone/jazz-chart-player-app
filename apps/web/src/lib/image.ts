/**
 * Preparing a lead-sheet image for Claude.
 *
 * Images sent to Claude get downsized (to roughly 1.2 megapixels in claude.ai
 * artifacts). A whole page at that size leaves chord symbols a few pixels tall,
 * and the model starts guessing. So we send a small overview of the page plus
 * the page cut into full-resolution horizontal strips, each under the limit.
 * Cuts are placed in blank gaps between staff systems where we can find them.
 */

import { buildChartFromLines, type MeasuredLine } from "@jcp/core";
import { measureLine, type Notehead } from "./noteheads";
import { colourStaffLines, findStaves, planSystems, toGray, type Staff } from "./staves";

export interface PreparedImage {
  /** Small preview of the whole page for the UI. */
  dataUrl: string;
  /**
   * Close-ups, one per line of music (staff lines colour-coded), when the staves
   * could be found. This is the accurate path; `images` is the fallback.
   */
  systems?: Blob[];
  /** The top of the page (title, composer), when there is one above the first staff. */
  header?: Blob;
  /** The noteheads the app measured on each line (same order as `systems`). */
  measured?: MeasuredLine[];
  /** Distance between staff lines in the image as supplied, in pixels: below about 9, notes are too small to measure well. */
  staffSpacing?: number;
  /** What to send: [overview, strip 1, strip 2, ...], or a single image when it's small enough. */
  images: Blob[];
  /** Number of full-resolution strips (1 when the image went as a single picture). */
  stripCount: number;
}

/** Stay safely under the ~1.2 MP downsizing threshold. */
const MAX_TILE_PIXELS = 1_100_000;
/** Enough detail for handwriting across a page; wider images are scaled to this. */
const TARGET_WIDTH = 1500;

export async function prepareImage(file: Blob, maxImages = 6): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file);
  const bitmapWidth = bitmap.width;
  const maxStrips = Math.max(1, maxImages - 1);

  // Scale: full width detail if the strip budget allows, otherwise just small enough to fit it.
  let scale = Math.min(1, TARGET_WIDTH / bitmap.width);
  let w = 0;
  let h = 0;
  let strips = 1;
  for (;;) {
    w = Math.max(1, Math.round(bitmap.width * scale));
    h = Math.max(1, Math.round(bitmap.height * scale));
    // 1.25: room for the overlap added around each strip.
    strips = Math.ceil((w * h * 1.25) / MAX_TILE_PIXELS);
    if (w * h <= MAX_TILE_PIXELS) strips = 1;
    if (strips <= maxStrips) break;
    scale *= 0.92;
  }

  const page = document.createElement("canvas");
  page.width = w;
  page.height = h;
  const ctx = page.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff"; // transparent PNGs -> white paper
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const overview = scaled(page, Math.min(1, Math.sqrt(MAX_TILE_PIXELS / (w * h))));
  const dataUrl = scaled(page, Math.min(1, 900 / Math.max(w, h))).toDataURL("image/jpeg", 0.85);

  const found = await systemCloseUps(page).catch(() => null);
  const closeUps = found
    ? { systems: found.systems, header: found.header, measured: found.measured, staffSpacing: (found.spacing / found.debug.scale) * (bitmapWidth / page.width) }
    : null;
  lastDebug = found ? { ...found.debug, pageWidth: page.width, measured: found.measured } : null;

  if (strips === 1) {
    return { dataUrl, images: [await toBlob(page)], stripCount: 1, ...closeUps };
  }

  const cuts = chooseCuts(ctx, w, h, strips);
  const images: Blob[] = [await toBlob(overview)];
  for (let i = 0; i < strips; i++) {
    const top = Math.max(0, cuts[i]!.y - cuts[i]!.overlap);
    const bottom = Math.min(h, cuts[i + 1]!.y + cuts[i + 1]!.overlap);
    const tile = document.createElement("canvas");
    tile.width = w;
    tile.height = bottom - top;
    tile.getContext("2d")!.drawImage(page, 0, top, w, bottom - top, 0, 0, w, bottom - top);
    images.push(await toBlob(tile));
  }
  return { dataUrl, images, stripCount: strips, ...closeUps };
}

/** Largest close-up we send: comfortably under the ~1.2 MP downsizing threshold. */
const CLOSE_UP_PIXELS = 1_050_000;
const CLOSE_UP_MAX_WIDTH = 1560;

/** Staff spacing the analysis works best at: big enough that a notehead is some 20 pixels tall. */
const ANALYSIS_SPACING = 20;

interface Analysis {
  canvas: HTMLCanvasElement;
  staves: Staff[];
  gray: ReturnType<typeof toGray>;
  rgba: ImageData;
}

/** Find the staves, re-drawing the page larger first if they are small. */
function analysePage(page: HTMLCanvasElement): Analysis | null {
  const read = (canvas: HTMLCanvasElement): Analysis => {
    const rgba = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
    // Crisp print first; if a more sensitive reading of faint lines finds more staves, use that.
    let best: Analysis | null = null;
    for (const sensitivity of [0.22, 0.12]) {
      const gray = toGray(rgba.data, canvas.width, canvas.height, sensitivity);
      const staves = findStaves(gray);
      if (!best || staves.length > best.staves.length) best = { canvas, staves, gray, rgba };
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

/**
 * One enlarged, colour-coded image per line of music, plus the noteheads measured
 * on each line. A line is cut in two at a bar line near its middle and the halves
 * are stacked, so the picture isn't a thin ribbon and the notes end up large.
 */
async function systemCloseUps(
  page: HTMLCanvasElement,
): Promise<{ systems: Blob[]; header?: Blob; measured: MeasuredLine[]; spacing: number; debug: { scale: number; heads: Notehead[][] } } | null> {
  const analysis = analysePage(page);
  if (!analysis) return null;
  const { canvas, gray, rgba } = analysis;
  const { width: w } = canvas;

  // Measure the noteheads (before the lines are tinted), at two ink thresholds.
  const strict = toGray(rgba.data, canvas.width, canvas.height, 0.36);
  const lenient = toGray(rgba.data, canvas.width, canvas.height, 0.2);
  const everyLine = analysis.staves.map((staff) => ({ staff, ...measureLine(strict, lenient, staff) }));
  // A staff with no clef and not one bar line is not a line of music: hand-written fake books
  // draw an empty staff behind the title. Counting it would shift every line that follows.
  const withMusic = everyLine.filter((l) => l.line.hasClef || l.line.barLines.length > 0);
  const kept = withMusic.length ? withMusic : everyLine;
  const staves = kept.map((l) => l.staff);
  const lines = kept.map(({ line, heads }) => ({ line, heads }));

  // Colour the lines on a copy of the page, then cut close-ups from it.
  const tinted = document.createElement("canvas");
  tinted.width = w;
  tinted.height = canvas.height;
  const tctx = tinted.getContext("2d")!;
  for (const staff of staves) colourStaffLines(rgba.data, gray, staff);
  tctx.putImageData(rgba, 0, 0);

  const systems: Blob[] = [];
  for (const sys of planSystems(gray, staves)) {
    const pad = Math.round(sys.staff.spacing * 1.5);
    const x0 = Math.max(0, sys.staff.left - pad * 2);
    const x1 = Math.min(w, sys.staff.right + pad);
    const ch = sys.y1 - sys.y0;
    const parts: [number, number][] = sys.splitX ? [[x0, Math.min(w, sys.splitX + pad)], [Math.max(0, sys.splitX - pad), x1]] : [[x0, x1]];
    const partW = Math.max(...parts.map(([a, b]) => b - a));
    const gap = Math.round(sys.staff.spacing * 1.2);
    const rawH = ch * parts.length + gap * (parts.length - 1);
    const scale = Math.min(CLOSE_UP_MAX_WIDTH / partW, Math.sqrt(CLOSE_UP_PIXELS / (partW * rawH)), 4);
    const out = document.createElement("canvas");
    out.width = Math.round(partW * scale);
    out.height = Math.round(rawH * scale);
    const octx = out.getContext("2d")!;
    octx.fillStyle = "#fff";
    octx.fillRect(0, 0, out.width, out.height);
    octx.imageSmoothingQuality = "high";
    parts.forEach(([a, b], k) => {
      octx.drawImage(tinted, a, sys.y0, b - a, ch, 0, Math.round(k * (ch + gap) * scale), Math.round((b - a) * scale), Math.round(ch * scale));
    });
    if (parts.length > 1) {
      // A grey rule between the halves so they read as two rows of one line.
      octx.fillStyle = "#bbb";
      octx.fillRect(0, Math.round((ch + gap / 2) * scale) - 1, out.width, 2);
    }
    systems.push(await toBlob(out, 0.93));
  }

  // Title block: whatever is above the first line's chord symbols.
  const first = staves[0]!;
  const headerBottom = Math.round(first.top - first.spacing * 2);
  let header: Blob | undefined;
  if (headerBottom > first.spacing * 6) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = headerBottom;
    c.getContext("2d")!.drawImage(canvas, 0, 0, w, headerBottom, 0, 0, w, headerBottom);
    header = await toBlob(scaled(c, Math.min(1, Math.sqrt(600_000 / (w * headerBottom)))));
  }
  return {
    systems,
    header,
    measured: lines.map((l) => l.line),
    spacing: staves.map((s) => s.spacing).sort((a, b) => a - b)[staves.length >> 1]!,
    debug: { scale: canvas.width / page.width, heads: lines.map((l) => l.heads) },
  };
}

interface Cut {
  y: number;
  /** Extra rows to include on each side of this cut. */
  overlap: number;
}

/**
 * Pick `strips - 1` cut rows near the even split, preferring the widest blank
 * band nearby (the gap between two staff systems). Clean cuts get a small
 * overlap; cuts through ink get a larger one so nothing is lost.
 */
function chooseCuts(ctx: CanvasRenderingContext2D, w: number, h: number, strips: number): Cut[] {
  const ink = inkPerRow(ctx, w, h);
  const blankLimit = Math.max(1, Math.round(w * 0.002));
  const nominal = h / strips;
  const window = Math.round(nominal * 0.14);
  const cuts: Cut[] = [{ y: 0, overlap: 0 }];

  for (let k = 1; k < strips; k++) {
    const target = Math.round(k * nominal);
    let best: { y: number; len: number } | null = null;
    let runStart = -1;
    for (let y = Math.max(1, target - window); y <= Math.min(h - 1, target + window) + 1; y++) {
      const blank = y <= Math.min(h - 1, target + window) && ink[y]! <= blankLimit;
      if (blank && runStart < 0) runStart = y;
      if (!blank && runStart >= 0) {
        const len = y - runStart;
        if (!best || len > best.len) best = { y: Math.round(runStart + len / 2), len };
        runStart = -1;
      }
    }
    // A real gap between systems is at least a few rows tall.
    if (best && best.len >= Math.max(6, h * 0.004)) cuts.push({ y: best.y, overlap: Math.round(nominal * 0.05) });
    else cuts.push({ y: target, overlap: Math.round(nominal * 0.1) });
  }
  cuts.push({ y: h, overlap: 0 });
  return cuts;
}

/** Count of "ink" pixels in each row (works for dark-on-light and light-on-dark pages). */
function inkPerRow(ctx: CanvasRenderingContext2D, w: number, h: number): Uint32Array {
  const data = ctx.getImageData(0, 0, w, h).data;
  // Background brightness from a sparse sample.
  let sum = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4 * 97) {
    sum += (data[i]! * 299 + data[i + 1]! * 587 + data[i + 2]! * 114) / 1000;
    n++;
  }
  const mean = sum / Math.max(1, n);
  const darkPage = mean < 110;
  const out = new Uint32Array(h);
  for (let y = 0; y < h; y++) {
    let count = 0;
    let i = y * w * 4;
    for (let x = 0; x < w; x++, i += 4) {
      const lum = (data[i]! * 299 + data[i + 1]! * 587 + data[i + 2]! * 114) / 1000;
      if (darkPage ? lum > mean + 50 : lum < mean - 50) count++;
    }
    out[y] = count;
  }
  return out;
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

function toBlob(canvas: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare the image."))), "image/jpeg", quality),
  );
}

// Handy for trying the image pipeline from the browser console and from tests.
let lastDebug: unknown = null;
(window as unknown as { jcpDebug?: unknown }).jcpDebug = { prepareImage, last: () => lastDebug, buildChartFromLines };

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
