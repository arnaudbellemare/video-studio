// The Worker's bindings and settings (wrangler.jsonc), and the small helpers every route uses.

export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  /** OpenRouter key for video generation and the director chat; never sent to the browser. */
  OPENROUTER_API_KEY?: string;
  OPENROUTER_BASE: string;
  /** Signs file links handed to the page and to video models. */
  SIGNING_SECRET: string;
  /** Bearer for operator calls (granting credit before Stripe is wired). */
  OPERATOR_KEY?: string;
  /** Cloudflare Email Service binding for sign-in codes. */
  EMAIL?: SendEmail;
  /** Local tests only: sign-in mail is posted here as JSON instead of sent. */
  MAIL_RELAY_URL?: string;
  /** Turnstile secret for the bot check in front of sign-in codes, and the widget's public site key. */
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  /** Comma-separated hostnames a Turnstile token may come from (never localhost in production). */
  TURNSTILE_HOSTNAMES?: string;
  /** "true" lets strangers sign up; anything else keeps signup closed (pre-launch). */
  SIGNUPS_OPEN?: string;
  /** Stripe secret key (test or live) and the webhook endpoint's signing secret; both set opens buying. */
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_BASE: string;
  /** Flat price of a generated second of video, in credits (reference pictures included). */
  CREDITS_PER_SECOND: string;
  /** Multiple of OpenRouter's cost charged for director messages. */
  PRICE_MULTIPLIER: string;
  CENTS_PER_CREDIT: string;
  /** Comma-separated emails of the studio's operators: they may set a template's preview from their own finished reel. */
  OPERATOR_EMAILS?: string;
  /** OpenRouter's whisper-1 price in USD per minute (default 0.006), from which a song's lyrics credits are set. */
  LYRICS_USD_PER_MINUTE?: string;
  /** "enforce" (default) refuses a video call whose price rose above its approved credits' worth; "warn" only flags it. */
  SPEND_GUARD?: string;
  /** "reword" (default) lets a scene a filter refused be reworded once on its own; "none" turns that off. */
  STUDIO_LADDER_AUTO?: string;
  /** The director chat's OpenRouter model id (default anthropic/claude-sonnet-5.5). */
  DIRECTOR_MODEL?: string;
  /** The chat model that reads avatar scripts aloud (default openai/gpt-audio-mini). */
  SPEECH_MODEL?: string;
  /** The studio-quality voice model (default openai/gpt-audio). */
  SPEECH_STUDIO_MODEL?: string;
  /** "adaptive" prices each model at its cost × PRICE_MARKUP (pricing.ts); anything else keeps the flat rate. */
  PRICE_MODE?: string;
  /** "off" keeps every scene on the default model; anything else lets scenes without a cast go to a cheaper one. */
  MODEL_ROUTER?: string;
  /** Talking avatars: "hailuo" (default; the singing path, proven live) or "heygen" (Avatar IV, once confirmed). */
  AVATAR_ENGINE?: string;
  PRICE_MARKUP?: string;
  MIN_CREDITS_PER_SECOND?: string;
  /** Value-based rates in adaptive mode: video edits (recast, restyle) and talking avatars, credits a second. */
  EDIT_CREDITS_PER_SECOND?: string;
  AVATAR_CREDITS_PER_SECOND?: string;
  /** Bonus credits per pack, as percents: "creator:5,studio:10,label:20" (none by default). */
  PACK_BONUSES?: string;
  /** Credits a new account gets once, to try the studio (0 by default). */
  SIGNUP_CREDITS?: string;
  /** "Continue with Google": the OAuth client's public id (a var) and its secret (a Worker secret). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Stripe Tax on credit packs ("on" once Tax is set up in the Dashboard), its tax behavior and product tax code. */
  STRIPE_TAX?: string;
  STRIPE_TAX_BEHAVIOR?: string;
  STRIPE_TAX_CODE?: string;
  /** "on": a paid invoice for each pack (Stripe: 0.4%, at most $2, per invoice). */
  STRIPE_INVOICES?: string;
  /** Director messages a key may send an hour (default 60). */
  DIRECTOR_PER_HOUR?: string;
  /** The most one director message can cost, in credits; it is held before the model is called (default 25). */
  DIRECTOR_MAX_CREDITS?: string;
  /** "input,output" US dollars per million tokens, to price a reply OpenRouter reports no cost for. */
  DIRECTOR_USD_PER_MTOK?: string;
};

export class HttpError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

export const errorResponse = (error: HttpError) => json(error.status, { error: { code: error.code, message: error.message, details: error.details ?? null } });

export const now = () => new Date().toISOString();

/** A random id with a prefix: `${prefix}_` and 16 or 20 hex characters. */
export function newId(prefix: string, hexChars = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(Math.ceil(hexChars / 2)));
  return `${prefix}_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, hexChars)}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Request bodies the API reads as JSON are small; anything bigger is refused before it is read. */
const JSON_BYTES = 64 * 1024;

export async function readJson(request: Request, limit = JSON_BYTES): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) throw new HttpError(413, "too_large", "the body is too large");
  const text = await request.text();
  if (text.length > limit) throw new HttpError(413, "too_large", "the body is too large");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_json", "the body must be JSON");
  }
}
