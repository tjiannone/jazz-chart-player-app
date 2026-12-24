/**
 * Reading screenshots outside claude.ai: with the person's own Anthropic API key.
 *
 * Inside a claude.ai artifact the page is lent Claude by the viewer's own account. Anywhere else
 * (the app on a phone's Home Screen, a copy of the site) there is no such thing, and no server of
 * ours either: the page talks to the Claude API itself, with a key the person pastes in once. The
 * key is kept in this browser's storage on this device and goes nowhere but to Anthropic, with
 * each request. It is never part of the settings that follow an account.
 */

/** The models offered for reading, best first. */
export const READER_MODELS = [
  { id: "claude-opus-5-6", label: "Claude Opus 5.6", hint: "most careful" },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", hint: "about half the cost" },
] as const;
export type ReaderModel = (typeof READER_MODELS)[number]["id"];

const KEY = "jcp:anthropicKey";
const MODEL = "jcp:readerModel";

const stored = (name: string): string | null => {
  try {
    return localStorage.getItem(name);
  } catch {
    return null; // storage switched off: nothing is kept
  }
};

/** The key saved on this device, if there is one. */
export function ownKey(): string | null {
  const key = stored(KEY)?.trim();
  return key ? key : null;
}

/** Save the key on this device, or (null) forget it. Returns false if this browser will not store anything. */
export function saveOwnKey(key: string | null): boolean {
  try {
    if (key?.trim()) localStorage.setItem(KEY, key.trim());
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function readerModel(): ReaderModel {
  const id = stored(MODEL);
  return READER_MODELS.some((m) => m.id === id) ? (id as ReaderModel) : READER_MODELS[0].id;
}

export function saveReaderModel(id: ReaderModel): void {
  try {
    localStorage.setItem(MODEL, id);
  } catch {
    /* not kept */
  }
}

/** A failure with a short code the app turns into words (see `explain` in api.ts). */
function failure(code: string, message?: string): Error & { code: string } {
  return Object.assign(new Error(message ?? code), { code });
}

/** The JSON object in a reply: the reply itself, or what is inside a code fence or after a line of preamble. */
function jsonIn(text: string): unknown {
  const from = text.indexOf("{");
  const to = text.lastIndexOf("}");
  if (from < 0 || to <= from) throw failure("invalid_json");
  try {
    return JSON.parse(text.slice(from, to + 1));
  } catch {
    throw failure("invalid_json");
  }
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]+,/, ""));
    r.onerror = () => reject(failure("image_rejected"));
    r.readAsDataURL(blob);
  });
}

type ImageType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";
const IMAGE_TYPES: ImageType[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export interface OwnKeySample {
  json: (
    input: string,
    opts?: { images?: Blob[]; signal?: AbortSignal; onText?: (u: { text: string }) => void },
  ) => Promise<unknown>;
  limits: () => Promise<{ images: { maxCount: number } }>;
}

/**
 * Ask Claude with the person's own key: a prompt and some pictures in, the JSON of the answer out.
 * The same shape as the artifact's `sample` capability, so that everything that reads a sheet
 * works with either.
 */
export function ownKeySample(apiKey: string, model: ReaderModel): OwnKeySample {
  return {
    // (The API takes many more; a page's lines are shared between two requests in any case.)
    limits: async () => ({ images: { maxCount: 12 } }),
    json: async (input, opts = {}) => {
      // Loaded when first needed: the artifact build never touches it.
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
      const images = await Promise.all(
        (opts.images ?? []).map(async (blob) => ({
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: IMAGE_TYPES.includes(blob.type as ImageType) ? (blob.type as ImageType) : ("image/jpeg" as const),
            data: await base64(blob),
          },
        })),
      );
      try {
        const stream = client.beta.messages.stream(
          {
            model,
            max_tokens: 64000,
            // If a safety classifier declines, the API tries a fallback model within the same call.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            // Counting beats and matching accidentals to notes repays some thought.
            output_config: { effort: "high" },
            messages: [{ role: "user", content: [...images, { type: "text", text: input }] }],
          },
          { signal: opts.signal },
        );
        stream.on("text", (_delta, snapshot) => opts.onText?.({ text: snapshot }));
        const message = await stream.finalMessage();
        if (message.stop_reason === "refusal") throw failure("refused");
        if (message.stop_reason === "max_tokens") throw failure("too_long");
        const text = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
        if (!text.trim()) throw failure("empty_completion");
        return jsonIn(text);
      } catch (err) {
        if (err && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string") throw err;
        // Most particular first. (An abort and a lost connection are API errors too, with no status.)
        if (err instanceof Anthropic.APIUserAbortError) throw failure("cancelled");
        if (err instanceof Anthropic.APIConnectionError) throw failure("offline");
        if (err instanceof Anthropic.AuthenticationError) throw failure("bad_key");
        if (err instanceof Anthropic.PaymentRequiredError) throw failure("no_credit");
        if (err instanceof Anthropic.PermissionDeniedError) throw failure("key_not_allowed", err.message);
        if (err instanceof Anthropic.RateLimitError) throw failure("key_rate_limited");
        if (err instanceof Anthropic.ContentTooLargeError) throw failure("image_rejected");
        if (err instanceof Anthropic.OverloadedError) throw failure("overloaded");
        if (err instanceof Anthropic.APIError) {
          // (An error that arrives inside a stream comes as the general class: its type says which.)
          if (err.type === "overloaded_error") throw failure("overloaded");
          if (err.type === "rate_limit_error") throw failure("key_rate_limited");
          if (err.type === "billing_error") throw failure("no_credit");
          throw failure("api_error", err.message);
        }
        if ((err as { name?: string } | null)?.name === "AbortError") throw failure("cancelled");
        throw failure("api_error", err instanceof Error ? err.message : String(err));
      }
    },
  };
}
