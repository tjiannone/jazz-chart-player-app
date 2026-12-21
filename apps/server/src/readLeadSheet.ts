import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { LEAD_SHEET_INSTRUCTIONS, normalizeLeadSheet, type LeadSheetReadResult } from "@jcp/core";

const ChartSchema = z.object({
  title: z.string().nullable(),
  composer: z.string().nullable(),
  key: z.string().nullable(),
  time_signature: z.object({ beats: z.number().int(), unit: z.number().int() }),
  /** Length of a pickup bar before bar 1, in beats; 0 when there is none. */
  pickup_beats: z.number(),
  pickup_melody: z.array(z.object({ pitch: z.string().nullable(), beats: z.number(), tie: z.boolean() })),
  sections: z.array(
    z.object({
      label: z.string().nullable(),
      bars: z.array(
        z.object({
          chords: z.array(z.object({ symbol: z.string(), beats: z.number().int() })),
          melody: z.array(z.object({ pitch: z.string().nullable(), beats: z.number(), tie: z.boolean() })),
        }),
      ),
    }),
  ),
  /** Anything the model was unsure about, in plain language for the user. */
  uncertainties: z.array(z.string()),
});



export type ReadResult = LeadSheetReadResult;

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

const client = new Anthropic();

/** `images`: one picture, or [overview, strip 1, strip 2, ...] (see the web app's lib/image.ts). */
export async function readLeadSheet(images: string[], mediaType: ImageMediaType): Promise<ReadResult> {
  const response = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 20000, // above ~21k the SDK requires streaming
    // If a safety classifier declines, the API retries on a fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "high", format: betaZodOutputFormat(ChartSchema) },
    system: LEAD_SHEET_INSTRUCTIONS,
    messages: [
      {
        role: "user",
        content: [
          ...images.map((data) => ({
            type: "image" as const,
            source: { type: "base64" as const, media_type: mediaType, data },
          })),
          { type: "text", text: "Transcribe the chord changes and melody of this lead sheet." },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new ReadError("The image couldn't be processed. Try a different screenshot.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new ReadError("The chart was too long to read in one go. Try cropping it into parts.");
  }
  const parsed = response.parsed_output;
  if (!parsed) throw new ReadError("Couldn't read a chord chart from that image.");

  return normalizeLeadSheet(parsed);
}

export class ReadError extends Error {}
