import {
  applyMelodyReply,
  buildChartFromLines,
  systemReadPrompt,
  leadSheetChordPrompt,
  leadSheetMelodyPrompt,
  normalizeLeadSheet,
  type Chart,
  type LeadSheetReadResult,
  type PageContext,
} from "@jcp/core";
import type { PreparedImage } from "./image";
import { ownKey, ownKeySample, readerModel } from "./ownKey";

/**
 * Minimal view of the claude.ai artifact runtime's `sample` capability (ask Claude).
 * Present only when the app runs as a published claude.ai artifact.
 */
interface SampleOptions {
  images?: Blob[];
  modelTier?: "quick" | "default" | "complex";
  signal?: AbortSignal;
  onText?: (u: { text: string }) => void;
  cache?: boolean;
}
interface SampleFn {
  json: (input: string, opts?: SampleOptions) => Promise<unknown>;
  limits: () => Promise<{ images?: { maxCount: number } } | undefined>;
}
type ClaudeRuntime = { use: (name: string) => Promise<unknown> };

export interface Reader {
  kind: "claude" | "server";
  /** Most images one request may carry (overview + strips). */
  maxImages: number;
  sample?: SampleFn;
  /** Whose Claude it is: the viewer's account (inside claude.ai), or the person's own API key. */
  through?: "claude.ai" | "own key";
}

let readerPromise: Promise<Reader> | null = null;

/** Whether the page is running inside claude.ai (as an artifact), where Claude is lent to it. */
export function insideClaude(): boolean {
  return !!(window as unknown as { claude?: ClaudeRuntime }).claude?.use;
}

/**
 * How this build can read images: Claude in the page (a claude.ai artifact), Claude through the
 * person's own API key (the app on its own), or our own server (a self-hosted copy with one).
 */
export function getReader(): Promise<Reader> {
  readerPromise ??= (async (): Promise<Reader> => {
    const runtime = (window as unknown as { claude?: ClaudeRuntime }).claude;
    if (runtime?.use) {
      try {
        const sample = (await runtime.use("sample")) as SampleFn | null;
        const limits = sample ? await sample.limits() : undefined;
        if (sample && limits?.images) return { kind: "claude", maxImages: Math.max(1, limits.images.maxCount), sample, through: "claude.ai" };
      } catch {
        /* fall through */
      }
    }
    const key = ownKey();
    if (key) {
      const sample = ownKeySample(key, readerModel());
      return { kind: "claude", maxImages: (await sample.limits()).images.maxCount, sample, through: "own key" };
    }
    return { kind: "server", maxImages: 6 };
  })();
  return readerPromise;
}

/** Call after the key or the model is changed: the next read works out afresh how to read. */
export function resetReader(): void {
  readerPromise = null;
}

let serverThere: Promise<boolean> | null = null;

/**
 * What this copy of the app has to read a sheet with: Claude lent by claude.ai, the person's own
 * API key, a server of its own (a self-hosted copy), or nothing yet (the app on its own, before a
 * key has been put in).
 */
export async function readerStatus(): Promise<"claude.ai" | "own key" | "server" | "none"> {
  const reader = await getReader();
  if (reader.kind === "claude") return reader.through ?? "claude.ai";
  if (insideClaude()) return "none";
  serverThere ??= fetch("./api/health")
    .then((res) => res.ok && (res.headers.get("content-type") ?? "").includes("json"))
    .catch(() => false);
  return (await serverThere) ? "server" : "none";
}

export interface ReadOptions {
  signal?: AbortSignal;
  /** Called while the answer streams, with how many chords / melody bars have arrived so far. */
  onProgress?: (count: number) => void;
}

export class ReadFailure extends Error {
  constructor(
    message: string,
    public cancelled = false,
  ) {
    super(message);
  }
}

function explain(err: unknown): ReadFailure {
  const e = err as { code?: string; message?: string };
  switch (e.code) {
    case "cancelled":
      return new ReadFailure("Stopped.", true);
    case "not_granted":
      return new ReadFailure("Claude wasn't allowed to read the image. Reload the page and choose Allow when asked.");
    case "rate_limited":
      return new ReadFailure("You've hit a Claude usage limit for now. Try again in a little while.");
    case "refused":
      return new ReadFailure("Claude declined to read this image. Try a different screenshot.");
    case "image_rejected":
      return new ReadFailure("That image couldn't be used. Try a PNG or JPEG screenshot.");
    case "invalid_json":
    case "empty_completion":
      return new ReadFailure("Claude's answer came back garbled. Tap the button to try again.");
    case "session_expired":
      return new ReadFailure("Your Claude session expired. Reload the page and sign in again.");
    case "images_unavailable":
    case "sampling_disabled":
    case "capability_disabled":
      return new ReadFailure("Reading images isn't available in this view of the app.");
    // With the person's own API key:
    case "bad_key":
      return new ReadFailure("Anthropic didn't accept that API key. Check it (or make a new one) and save it again.");
    case "no_credit":
      return new ReadFailure("Your Anthropic account has no credit left for the API. Add some in the Anthropic Console, then try again.");
    case "key_not_allowed":
      return new ReadFailure(`This API key isn't allowed to do that. ${e.message ?? ""}`.trim());
    case "key_rate_limited":
      return new ReadFailure("Your API key has reached its rate limit for now. Try again in a minute.");
    case "overloaded":
      return new ReadFailure("Claude is busy at the moment. Try again in a minute.");
    case "offline":
      return new ReadFailure("Couldn't reach Anthropic. Check your connection and try again.");
    case "too_long":
      return new ReadFailure("The answer was too long to finish. Try reading fewer pages at once.");
    case "api_error":
      return new ReadFailure(`Couldn't read the image. ${e.message ?? "Try again."}`);
    default:
      return new ReadFailure(`Couldn't read the image${e.code ? ` (${e.code})` : ""}. ${e.message ?? "Try again."}`);
  }
}

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/** Whether these pages can be read line by line (the fast, accurate path): the staves were found on every one. */
export async function canReadLines(pages: PreparedImage[]): Promise<boolean> {
  return (await getReader()).kind === "claude" && pages.length > 0 && pages.every((img) => (img.systems?.length ?? 0) > 0);
}

/** What Claude said about a page's lines, kept so that adding a page doesn't mean reading the others again. */
const lineReplies = new WeakMap<PreparedImage, { replies: unknown[]; sizes: number[] }>();

/** Requests to Claude in flight at once. */
const AT_ONCE = 2;

/**
 * Read a sheet from its line close-ups: chords and melody together. The pages are read
 * as one tune, in the order given; each page's lines are shared between a couple of
 * requests, and two requests run at a time. A page that has been read already is not
 * read again unless `fresh` is set. `onProgress` gets (lines read so far, total lines).
 */
export async function readLines(
  pages: PreparedImage[],
  opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; fresh?: boolean } = {},
): Promise<LeadSheetReadResult & { barsWithMelody: number }> {
  const reader = await getReader();
  if (reader.kind !== "claude" || pages.length === 0 || pages.some((img) => !img.systems?.length)) {
    throw new ReadFailure("This image can't be read line by line.");
  }
  const total = pages.reduce((a, img) => a + img.systems!.length, 0);
  let finished = 0;
  /** Lines done so far in each request that is still running. */
  const partial = new Map<object, number>();
  const report = () => opts.onProgress?.(Math.min(total, finished + [...partial.values()].reduce((a, b) => a + b, 0)), total);

  // Every request there is to make: a page's lines in order, a few to a request.
  interface Job {
    page: number;
    slot: number;
    run: () => Promise<unknown>;
  }
  const jobs: Job[] = [];
  const results = pages.map((img, page) => {
    const known = opts.fresh ? undefined : lineReplies.get(img);
    if (known) {
      finished += img.systems!.length;
      return known;
    }
    const systems = img.systems!;
    const header = page === 0 && img.header ? [img.header] : [];
    // Two requests for a page where one would do: they run side by side, and each has less to get wrong.
    const perCall = Math.max(1, reader.maxImages - header.length);
    const calls = Math.max(Math.min(2, systems.length), Math.ceil(systems.length / perCall));
    const size = Math.ceil(systems.length / calls);
    const mine = { replies: new Array<unknown>(calls).fill(null), sizes: new Array<number>(calls).fill(0) };
    for (let k = 0; k < calls; k++) {
      const lines = systems.slice(k * size, (k + 1) * size);
      mine.sizes[k] = lines.length;
      if (lines.length === 0) continue;
      const first = k === 0 ? header : [];
      const key = {};
      jobs.push({
        page,
        slot: k,
        run: () =>
          reader.sample!
            .json(systemReadPrompt(lines.length, { hasHeader: first.length > 0, firstLine: k * size + 1, page: { number: page + 1, of: pages.length } }), {
              images: [...first, ...lines],
              modelTier: "complex",
              signal: opts.signal,
              onText: ({ text }) => {
                // A line is finished when the next one's "bars" begins (or the lines array closes).
                partial.set(key, Math.max(0, Math.min(lines.length, count(text, /"bars"\s*:/g) - 1)));
                report();
              },
            })
            .then((value) => {
              partial.delete(key);
              finished += lines.length;
              report();
              return value;
            }),
      });
    }
    return mine;
  });
  report();

  try {
    // Work through the requests a couple at a time; the first failure stops the rest.
    let next = 0;
    let failed: unknown = null;
    const worker = async () => {
      while (next < jobs.length && !failed) {
        const job = jobs[next++]!;
        try {
          results[job.page]!.replies[job.slot] = await job.run();
        } catch (err) {
          failed ??= err;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker));
    // A page whose requests all came back is kept, even if another page failed: a retry starts from there.
    pages.forEach((img, page) => {
      const r = results[page]!;
      if (r.replies.every((reply, k) => reply !== null || r.sizes[k] === 0)) lineReplies.set(img, r);
    });
    if (failed) throw failed;
    // Pitches come from the noteheads the app measured; the replies supply everything else.
    return buildChartFromLines(
      results.flatMap((r) => r.replies),
      {
        measured: pages.flatMap((img) => img.measured ?? new Array(img.systems!.length).fill(undefined)),
        linesPerReply: results.flatMap((r) => r.sizes),
        linesPerPage: pages.map((img) => img.systems!.length),
      },
    );
  } catch (err) {
    throw explain(err);
  }
}

/** Whether every one of these pages has been read line by line already (so reading again means starting over). */
export function linesAlreadyRead(pages: PreparedImage[]): boolean {
  return pages.length > 0 && pages.every((img) => lineReplies.has(img));
}

/** Pass 1: chords and form. On the server path the melody comes back in the same request. */
export async function readChords(
  img: PreparedImage,
  opts: ReadOptions & { /** For page 2 onward of a tune on several pages. */ context?: PageContext } = {},
): Promise<LeadSheetReadResult & { melodyIncluded: boolean }> {
  const reader = await getReader();
  if (reader.kind === "claude") {
    try {
      const value = await reader.sample!.json(leadSheetChordPrompt(img.stripCount, opts.context), {
        images: img.images,
        modelTier: "complex",
        signal: opts.signal,
        onText: ({ text }) => opts.onProgress?.(count(text, /"symbol"/g)),
      });
      return { ...normalizeLeadSheet(value), melodyIncluded: false };
    } catch (err) {
      throw explain(err);
    }
  }

  // Self-hosted: our own server with an API key does both passes' work in one request.
  let res: Response;
  try {
    res = await fetch("/api/read-chart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images: await Promise.all(img.images.map(toBase64)), mediaType: "image/jpeg", context: opts.context }),
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as { name?: string }).name === "AbortError") throw new ReadFailure("Stopped.", true);
    throw new ReadFailure("Screenshot reading isn't available here. Type or tap the chords in instead.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ReadFailure(body.error ?? `Request failed (${res.status})`);
  return { ...(body as LeadSheetReadResult), melodyIncluded: true };
}

/** Pass 2: the melody for an already-read chart. */
export async function readMelody(
  img: PreparedImage,
  chart: Chart,
  opts: ReadOptions = {},
): Promise<{ chart: Chart; uncertainties: string[]; barsWithMelody: number }> {
  const reader = await getReader();
  if (reader.kind !== "claude") return { chart, uncertainties: [], barsWithMelody: 0 };
  try {
    const value = await reader.sample!.json(leadSheetMelodyPrompt(img.stripCount, chart), {
      images: img.images,
      modelTier: "complex",
      signal: opts.signal,
      onText: ({ text }) => opts.onProgress?.(count(text, /"bar"\s*:/g)),
    });
    return applyMelodyReply(chart, value);
  } catch (err) {
    throw explain(err);
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]+,/, ""));
    r.onerror = () => reject(new Error("Couldn't read the image."));
    r.readAsDataURL(blob);
  });
}
