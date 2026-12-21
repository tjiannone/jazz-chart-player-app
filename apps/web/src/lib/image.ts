/**
 * Preparing a lead-sheet image for Claude.
 *
 * Images sent to Claude get downsized (to roughly 1.2 megapixels in claude.ai
 * artifacts). A whole page at that size leaves chord symbols a few pixels tall,
 * and the model starts guessing. So we send a small overview of the page plus
 * the page cut into full-resolution horizontal strips, each under the limit.
 * Cuts are placed in blank gaps between staff systems where we can find them.
 */

export interface PreparedImage {
  /** Small preview of the whole page for the UI. */
  dataUrl: string;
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

  if (strips === 1) {
    return { dataUrl, images: [await toBlob(page)], stripCount: 1 };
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
  return { dataUrl, images, stripCount: strips };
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

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare the image."))), "image/jpeg", 0.92),
  );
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
