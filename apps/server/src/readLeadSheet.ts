import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { distribute, parseChord, isNoChord, type Chart } from "@jcp/core";

const ChartSchema = z.object({
  title: z.string().nullable(),
  composer: z.string().nullable(),
  key: z.string().nullable(),
  time_signature: z.object({ beats: z.number().int(), unit: z.number().int() }),
  sections: z.array(
    z.object({
      label: z.string().nullable(),
      bars: z.array(
        z.object({
          chords: z.array(z.object({ symbol: z.string(), beats: z.number().int() })),
        }),
      ),
    }),
  ),
  /** Anything the model was unsure about, in plain language for the user. */
  uncertainties: z.array(z.string()),
});

const SYSTEM = `You read jazz lead sheets (fake-book / Real Book style charts, handwritten or printed, or app screenshots) and transcribe the chord changes.

Output the harmonic form exactly as it is played once through (one chorus):
- Expand repeat signs, 1st/2nd endings, D.S./D.C. al Coda and "simile" marks into a linear list of bars. Do not include an intro or ending tag unless it is clearly part of the form.
- Keep the chart's section letters/rehearsal marks (A, B, C, Bridge, ...) as section labels. A repeated A section appears again as its own section.
- Every bar lists its chords in order with the number of beats each one lasts. The beats in a bar add up to the time signature's top number. Two chords in a 4/4 bar get 2 beats each unless the chart shows otherwise.
- A bar repeat sign (%) means the same chords as the previous bar: write them out.
- Spell chord symbols in this plain ASCII style: C, Cmaj7, C6, C69, Cm7, Cm6, Cm(maj7), C7, C9, C13, C7b9, C7#9, C7#11, C7b13, C7alt, C7sus4, Cm7b5, Cdim7, Caug, C7#5, and slash chords like C7/E. Use "b" and "#" for flats and sharps. Triangle means maj7, minus means minor, circle-slash means m7b5, circle means dim7. Write "N.C." for no chord.
- Ignore the melody, lyrics and any text that is not a chord, title, composer or key.
- If something is unreadable or ambiguous, make your best guess and add a short note to "uncertainties" that names the bar (e.g. "Bar 14: could be Ebm7 or Ebmaj7"). If the image does not contain a chord chart, return no sections and explain in "uncertainties".`;

export interface ReadResult {
  chart: Chart;
  uncertainties: string[];
  /** Symbols the app's chord parser could not understand. */
  unknownSymbols: string[];
}

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

const client = new Anthropic();

export async function readLeadSheet(imageBase64: string, mediaType: ImageMediaType): Promise<ReadResult> {
  const response = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    // If a safety classifier declines, the API retries on a fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(ChartSchema) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
          { type: "text", text: "Transcribe the chord changes of this lead sheet." },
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

  return normalize(parsed);
}

export class ReadError extends Error {}

/** Make the model output safe to play: fix beat counts, collect unknown symbols. */
function normalize(raw: z.infer<typeof ChartSchema>): ReadResult {
  const beats = raw.time_signature.beats > 0 && raw.time_signature.beats <= 12 ? raw.time_signature.beats : 4;
  const unit = [2, 4, 8].includes(raw.time_signature.unit) ? raw.time_signature.unit : 4;
  const unknown = new Set<string>();

  const sections = raw.sections
    .map((s) => ({
      label: s.label ?? undefined,
      bars: s.bars.map((bar) => {
        const chords = bar.chords
          .map((c) => ({ symbol: c.symbol.trim(), beats: Math.max(1, Math.round(c.beats)) }))
          .filter((c) => c.symbol.length > 0);
        for (const c of chords) if (!isNoChord(c.symbol) && !parseChord(c.symbol)) unknown.add(c.symbol);
        const total = chords.reduce((a, c) => a + c.beats, 0);
        return { chords: total === beats ? chords : distribute(chords.map((c) => c.symbol), beats) };
      }),
    }))
    .filter((s) => s.bars.length > 0);

  return {
    chart: {
      title: raw.title ?? undefined,
      composer: raw.composer ?? undefined,
      key: raw.key ?? undefined,
      timeSignature: { beats, unit },
      sections,
    },
    uncertainties: raw.uncertainties,
    unknownSymbols: [...unknown],
  };
}
