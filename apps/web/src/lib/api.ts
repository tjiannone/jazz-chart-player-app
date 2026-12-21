import { LEAD_SHEET_INSTRUCTIONS, LEAD_SHEET_JSON_SHAPE, normalizeLeadSheet, type LeadSheetReadResult } from "@jcp/core";

export type ReadChartResponse = LeadSheetReadResult;

/**
 * Minimal view of the claude.ai artifact runtime's `sample` capability (ask Claude).
 * Present only when the app runs as a published claude.ai artifact.
 */
interface SampleFn {
  json: (input: string, opts?: { images?: Blob[]; modelTier?: "quick" | "default" | "complex" }) => Promise<unknown>;
  limits: () => Promise<{ images?: boolean } | undefined>;
}
type ClaudeRuntime = { use: (name: string) => Promise<unknown> };

let samplePromise: Promise<SampleFn | null> | null = null;

/** Claude-in-the-page, if this build is running as a claude.ai artifact with image support. */
function getSample(): Promise<SampleFn | null> {
  const runtime = (window as unknown as { claude?: ClaudeRuntime }).claude;
  if (!runtime?.use) return Promise.resolve(null);
  samplePromise ??= (async () => {
    try {
      const sample = (await runtime.use("sample")) as SampleFn | null;
      if (!sample) return null;
      const limits = await sample.limits();
      return limits?.images ? sample : null;
    } catch {
      return null;
    }
  })();
  return samplePromise;
}

/** Start resolving the in-page reader early so the first tap is fast. */
export function warmUpReader(): void {
  void getSample();
}

function base64ToBlob(base64: string, mediaType: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mediaType });
}

export async function readChartFromImage(base64: string, mediaType: string): Promise<ReadChartResponse> {
  // 1) Running on claude.ai: ask Claude directly with the viewer's own access.
  const sample = await getSample();
  if (sample) {
    try {
      const value = await sample.json(
        `${LEAD_SHEET_INSTRUCTIONS}\n\n${LEAD_SHEET_JSON_SHAPE}\n\nTranscribe the chord changes of the attached lead sheet.`,
        { images: [base64ToBlob(base64, mediaType)], modelTier: "complex" },
      );
      return normalizeLeadSheet(value);
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (e.code === "not_granted") throw new Error("Allow Claude access when asked, so it can read the chart.");
      if (e.code === "rate_limited") throw new Error("Claude is busy right now. Try again in a minute.");
      throw new Error(e.message ?? "Couldn't read that image.");
    }
  }

  // 2) Self-hosted: our own server with an API key.
  let res: Response;
  try {
    res = await fetch("/api/read-chart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: base64, mediaType }),
    });
  } catch {
    throw new Error("Screenshot reading isn't available here. Type or tap the chords in instead.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as ReadChartResponse;
}
