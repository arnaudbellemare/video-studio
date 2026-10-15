// Cloudflare Turnstile: the bot check in front of sign-in codes. The page sends the widget's token; the Worker
// confirms it with siteverify (tokens live 5 minutes and work once) and checks it was made for this site.
import { type Env, HttpError } from "./env.ts";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function checkTurnstile(env: Env, token: unknown, ip: string, hostname: string): Promise<void> {
  if (!env.TURNSTILE_SECRET) throw new HttpError(503, "signups_closed", "sign-in is not set up on this server");
  if (typeof token !== "string" || !token || token.length > 2048) throw new HttpError(400, "bot_check", "complete the check that you are not a bot");
  const response = await fetch(SITEVERIFY, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip === "local" ? undefined : ip }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const result = response?.ok ? ((await response.json()) as { success?: boolean; hostname?: string }) : null;
  if (!result?.success) throw new HttpError(400, "bot_check", "the check that you are not a bot failed; try again");
  // Test keys answer for any host; a real widget's token must have been made on this site.
  if (result.hostname && result.hostname !== "example.com" && result.hostname !== hostname) throw new HttpError(400, "bot_check", "the check was made for another site");
}
