import express from "express";
import Anthropic, { CredentialsError } from "@anthropic-ai/sdk";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
  const body = (req.body ?? {}) as { image?: string; images?: string[]; mediaType?: string };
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
    const result = await readLeadSheet(images, mediaType as ImageMediaType);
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

// In production, serve the built web app from the same origin.
const webDist = path.resolve(here, "../../web/dist");
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`Server listening on http://localhost:${port}`));
