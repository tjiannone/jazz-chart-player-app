import {
  applyMelodyReply,
  leadSheetChordPrompt,
  leadSheetMelodyPrompt,
  normalizeLeadSheet,
  type Chart,
  type LeadSheetReadResult,
} from "@jcp/core";
import type { PreparedImage } from "./image";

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
}

let readerPromise: Promise<Reader> | null = null;

/** How this build can read images: Claude in the page (claude.ai artifact) or our own server. */
export function getReader(): Promise<Reader> {
  readerPromise ??= (async (): Promise<Reader> => {
    const runtime = (window as unknown as { claude?: ClaudeRuntime }).claude;
    if (runtime?.use) {
      try {
        const sample = (await runtime.use("sample")) as SampleFn | null;
        const limits = sample ? await sample.limits() : undefined;
        if (sample && limits?.images) return { kind: "claude", maxImages: Math.max(1, limits.images.maxCount), sample };
      } catch {
        /* fall through to the server */
      }
    }
    return { kind: "server", maxImages: 6 };
  })();
  return readerPromise;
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
    default:
      return new ReadFailure(`Couldn't read the image${e.code ? ` (${e.code})` : ""}. ${e.message ?? "Try again."}`);
  }
}

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/** Pass 1: chords and form. On the server path the melody comes back in the same request. */
export async function readChords(
  img: PreparedImage,
  opts: ReadOptions = {},
): Promise<LeadSheetReadResult & { melodyIncluded: boolean }> {
  const reader = await getReader();
  if (reader.kind === "claude") {
    try {
      const value = await reader.sample!.json(leadSheetChordPrompt(img.stripCount), {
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
      body: JSON.stringify({ images: await Promise.all(img.images.map(toBase64)), mediaType: "image/jpeg" }),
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
