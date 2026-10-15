// Transactional email (sign-in codes) through Cloudflare Email Service's Workers binding. Sending to anyone
// needs slopacc.com onboarded to Email Sending and the Workers Paid plan. MAIL_RELAY_URL replaces the binding
// in local tests: the message is posted there as JSON instead of being sent.
import { type Env, HttpError } from "./env.ts";

export type Mail = { to: string; subject: string; text: string; html: string };

export const FROM = { email: "hello@slopacc.com", name: "slopacc" };

export async function sendMail(env: Env, mail: Mail): Promise<void> {
  if (env.EMAIL) {
    try {
      await env.EMAIL.send({ from: FROM, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
    } catch (error) {
      const code = (error as { code?: string }).code ?? "unknown";
      console.error(JSON.stringify({ message: "email send failed", code }));
      if (code === "E_RECIPIENT_SUPPRESSED" || code === "E_VALIDATION_ERROR") throw new HttpError(400, "email_undeliverable", "we cannot send email to that address");
      throw new HttpError(503, "email_unavailable", "sign-in email is not available right now; try again soon");
    }
    return;
  }
  if (env.MAIL_RELAY_URL) {
    const response = await fetch(env.MAIL_RELAY_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: FROM, ...mail }) });
    if (!response.ok) throw new HttpError(503, "email_unavailable", "sign-in email is not available right now; try again soon");
    return;
  }
  throw new HttpError(503, "email_unavailable", "sign-in email is not set up on this server");
}
