// Cloudflare Turnstile: the bot check in front of sign-in codes. The page sends the widget's token; the Worker
// confirms it with siteverify (tokens live 5 minutes and work once) and checks it was made by this site's
// sign-in form: the action must be TURNSTILE_ACTION and the hostname one of TURNSTILE_HOSTNAMES.
import { type Env, HttpError } from "./env.ts";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The action the sign-in widget is rendered with (data-action); a token made for another form is refused. */
export const TURNSTILE_ACTION = "signin";

export async function checkTurnstile(env: Env, token: unknown, ip: string): Promise<void> {
  const hostnames = (env.TURNSTILE_HOSTNAMES ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!env.TURNSTILE_SECRET || !hostnames.length) throw new HttpError(503, "signups_closed", "sign-in is not set up on this server");
  if (typeof token !== "string" || !token || token.length > 2048) throw new HttpError(400, "bot_check", "complete the check that you are not a bot");
  const response = await fetch(SITEVERIFY, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip === "local" ? undefined : ip }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const result = response?.ok ? ((await response.json()) as { success?: boolean; hostname?: string; action?: string; "error-codes"?: string[] }) : null;
  if (!result?.success) {
    // Cloudflare's reasons only (never the token or the secret): "invalid-input-secret" means the secret is wrong.
    console.warn(JSON.stringify({ message: "turnstile refused", codes: result?.["error-codes"] ?? ["no-answer"] }));
    throw new HttpError(400, "bot_check", "the check that you are not a bot failed; try again");
  }
  if (result.action !== TURNSTILE_ACTION) throw new HttpError(400, "bot_check", "the check was made for another form");
  if (!result.hostname || !hostnames.includes(result.hostname.toLowerCase())) throw new HttpError(400, "bot_check", "the check was made for another site");
}
