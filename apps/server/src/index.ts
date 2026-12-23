import express from "express";
import Anthropic, { CredentialsError } from "@anthropic-ai/sdk";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PageContext } from "@jcp/core";
import { readLeadSheet, ReadError, type ImageMediaType } from "./readLeadSheet";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootEnv = path.resolve(here, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const app = express();
app.use(express.json({ limit: "25mb" }));

const MEDIA_TYPES: ImageMediaType[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/read-chart", async (req, res) => {
  const body = (req.body ?? {}) as { image?: string; images?: string[]; mediaType?: string; context?: unknown };
  const mediaType = body.mediaType;
  const images = (Array.isArray(body.images) ? body.images : [body.image])
    .filter((i): i is string => typeof i === "string" && i.length > 0)
    .map((i) => i.replace(/^data:[^,]+,/, ""));
  if (images.length === 0 || images.length > 8) {
    res.status(400).json({ error: "Send { images: [<base64>, ...] (1-8), mediaType }" });
    return;
  }
  if (!MEDIA_TYPES.includes(mediaType as ImageMediaType)) {
    res.status(400).json({ error: `Unsupported image type: ${mediaType}` });
    return;
  }
  try {
    const result = await readLeadSheet(images, mediaType as ImageMediaType, pageContext(body.context));
    res.json(result);
  } catch (err) {
    if (err instanceof ReadError) {
      res.status(422).json({ error: err.message });
    } else if (err instanceof CredentialsError || err instanceof Anthropic.AuthenticationError) {
      res.status(500).json({ error: "Server isn't set up with an Anthropic API key (see README)." });
    } else if (err instanceof Anthropic.RateLimitError) {
      res.status(429).json({ error: "Too many requests; try again in a moment." });
    } else if (err instanceof Anthropic.APIError) {
      console.error("Anthropic API error", err.status, err.message);
      res.status(502).json({ error: "The chart reader is unavailable right now." });
    } else {
      console.error(err);
      res.status(500).json({ error: "Unexpected error reading the chart." });
    }
  }
});

/** What the client says about a later page of a tune, checked: only plain numbers and a short key name get into the prompt. */
function pageContext(raw: unknown): PageContext | undefined {
  const c = (raw && typeof raw === "object" ? raw : {}) as { page?: unknown; of?: unknown; timeSignature?: { beats?: unknown; unit?: unknown }; key?: unknown };
  const page = Number(c.page);
  const of = Number(c.of);
  const beats = Number(c.timeSignature?.beats);
  const unit = Number(c.timeSignature?.unit);
  if (!Number.isInteger(page) || !Number.isInteger(of) || page < 2 || page > of || of > 20) return undefined;
  if (!Number.isInteger(beats) || beats < 1 || beats > 12 || ![2, 4, 8].includes(unit)) return undefined;
  const key = typeof c.key === "string" && /^[A-G][b#]?m?$/.test(c.key) ? c.key : undefined;
  return { page, of, timeSignature: { beats, unit }, key };
}

// In production, serve the built web app from the same origin.
const webDist = path.resolve(here, "../../web/dist");
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`Server listening on http://localhost:${port}`));
