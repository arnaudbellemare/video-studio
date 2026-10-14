// Fetch a customer-supplied URL (an uploaded track, a photo) on the server
// without letting it reach internal services: https only, every resolved address
// must be public (checked in the socket's own DNS lookup, so a rebinding answer
// cannot slip through), bounded size and time, at most 3 redirects.
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { isIP } from "node:net";

export class FetchError extends Error {}

/** True for loopback, private, link-local, CGNAT, multicast and other non-public ranges. */
export function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v6 = address.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb") || v6.startsWith("ff");
}

function safeLookup(hostname: string, options: object, callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const list = addresses as LookupAddress[];
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (bad || !list.length) return callback(new FetchError(`refusing to connect to non-public address ${bad?.address ?? "(none)"}`) as NodeJS.ErrnoException, "");
    if ((options as { all?: boolean }).all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

export async function fetchToFile(url: string, file: string, { maxBytes = 60 * 1024 * 1024, timeoutMs = 30_000, redirects = 3 } = {}): Promise<{ bytes: number; contentType: string }> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new FetchError("only https URLs are accepted");
  if (isIP(parsed.hostname) && isPrivateAddress(parsed.hostname)) throw new FetchError("refusing a non-public address");
  return new Promise((resolve, reject) => {
    const req = request(parsed, { lookup: safeLookup as never, timeout: timeoutMs, headers: { "user-agent": "video-studio/0.1" } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (redirects <= 0) return reject(new FetchError("too many redirects"));
        fetchToFile(new URL(res.headers.location, parsed).toString(), file, { maxBytes, timeoutMs, redirects: redirects - 1 }).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        return reject(new FetchError(`HTTP ${status} fetching ${parsed.host}`));
      }
      const declared = Number(res.headers["content-length"] ?? 0);
      if (declared > maxBytes) {
        res.resume();
        return reject(new FetchError(`file is ${declared} bytes; the limit is ${maxBytes}`));
      }
      let bytes = 0;
      const out = createWriteStream(file);
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          req.destroy(new FetchError(`file exceeds ${maxBytes} bytes`));
          out.destroy();
          void rm(file, { force: true });
        }
      });
      res.pipe(out);
      out.on("finish", () => resolve({ bytes, contentType: String(res.headers["content-type"] ?? "") }));
      out.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new FetchError(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
    req.end();
  });
}
