// Licences for local installs. The hosted studio signs a short-lived licence (Ed25519)
// for a paid account; a local studio verifies it against the public key pinned in its
// build and renders without the watermark while it is valid. The local check runs on
// the customer's machine, so it deters casual use rather than preventing tampering.
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, sign, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type LicencePayload = { v: 1; accountId: string; email: string; plan: "pro"; issuedAt: string; expiresAt: string };

export const LICENCE_DAYS = 7;
const b64 = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** The signing key: STUDIO_LICENCE_PRIVATE_KEY (PEM), else <data>/licence-ed25519.pem, created on first use. */
export function signingKey(dataDir: string): KeyObject {
  if (process.env.STUDIO_LICENCE_PRIVATE_KEY) return createPrivateKey(process.env.STUDIO_LICENCE_PRIVATE_KEY);
  const file = path.join(dataDir, "licence-ed25519.pem");
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  }
  return createPrivateKey(readFileSync(file));
}

export const publicKeyPem = (key: KeyObject) => String(createPublicKey(key).export({ type: "spki", format: "pem" }));

export function issueLicence(key: KeyObject, account: { id: string; email: string }, at = new Date()): { token: string; payload: LicencePayload } {
  const payload: LicencePayload = { v: 1, accountId: account.id, email: account.email, plan: "pro", issuedAt: at.toISOString(), expiresAt: new Date(at.getTime() + LICENCE_DAYS * 86_400_000).toISOString() };
  const body = b64(JSON.stringify(payload));
  return { token: `${body}.${b64(sign(null, Buffer.from(body), key))}`, payload };
}

/** The payload if the token is signed by `publicKey` and unexpired at `at`; otherwise null. */
export function verifyLicence(publicKey: string, token: string, at = new Date()): LicencePayload | null {
  const [body, signature, extra] = String(token).split(".");
  if (!body || !signature || extra !== undefined) return null;
  try {
    if (!verify(null, Buffer.from(body), createPublicKey(publicKey), Buffer.from(signature, "base64url"))) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LicencePayload;
    if (payload.v !== 1 || payload.plan !== "pro" || !(Date.parse(payload.expiresAt) > at.getTime())) return null;
    return payload;
  } catch {
    return null;
  }
}

/** The public key pinned in this build: STUDIO_LICENCE_PUBLIC_KEY (PEM), else <root>/licence-public.pem (written by pack-app). */
export function pinnedPublicKey(root: string): string | null {
  if (process.env.STUDIO_LICENCE_PUBLIC_KEY) return process.env.STUDIO_LICENCE_PUBLIC_KEY;
  const file = path.join(root, "licence-public.pem");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}
