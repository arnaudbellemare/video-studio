// The page's client for slopacc's /v1 API. The key lives in this browser only (localStorage); every call
// sends it as a bearer. Errors carry the API's code and message so the UI can say what went wrong.

const KEY_STORE = "slopacc.key";

export class ApiError extends Error {
  code: string;
  status: number;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function storedKey(): string | null {
  try {
    return localStorage.getItem(KEY_STORE);
  } catch {
    return null;
  }
}

export function storeKey(key: string | null) {
  try {
    if (key) localStorage.setItem(KEY_STORE, key);
    else localStorage.removeItem(KEY_STORE);
  } catch {
    // Private windows may refuse storage; the key then lasts for this tab only.
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown, raw?: BodyInit, signal?: AbortSignal): Promise<T> {
  const key = storedKey();
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal,
    });
  } catch {
    if (signal?.aborted) throw new ApiError(0, "timeout", "That took too long; try again.");
    throw new ApiError(0, "network", "Could not reach slopacc. Check your connection.");
  }
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // A gateway error page is not JSON; it still gets a readable error below.
    if (response.ok) throw new ApiError(response.status, "bad_response", "The server sent something unexpected.");
  }
  if (!response.ok) {
    const error = data?.error ?? {};
    throw new ApiError(response.status, error.code ?? "error", error.message ?? `request failed (${response.status})`, error.details);
  }
  return data as T;
}

export type Pack = { id: string; name: string; priceCents: number; currency: string; credits: number };
export type PublicConfig = { signupsOpen: boolean; turnstileSiteKey: string | null; billing: { available: boolean; packs: Pack[] } };
export type Media = { id: string; ref: string; kind: "image" | "audio" | "video"; name: string; source: string; url: string; createdAt: string };
export type Style = { id: string; name: string; tagline: string; pace: string };
export type Take = { take: number; status: "running" | "succeeded" | "failed"; error: string | null; clip: string | null };
export type ReelScene = { prompt: string; seconds: number; cut?: number; line?: string; image?: string; with?: string[]; singer?: string; lipSync?: boolean; credits: number; take: Take | null };
export type Reel = { id: string; title: string; status: string; credits: number; aspect: "9:16" | "16:9" | "1:1"; song: string | null; songStart: number | null; bpm?: number | null; cast?: { name: string; image: string }[]; style?: { id: string; name: string } | null; finishedAt?: string | null; scenes: ReelScene[]; quoteExpiresAt: string | null; createdAt: string; video: string | null; continues?: string | null; continuesSeconds?: number | null; songUrl?: string | null; continuesUrl?: string | null; spoken?: boolean; edit?: "recast" | "restyle" | null };
export type Studio = {
  account: { id: string | null };
  credits: { balance: number; perSecond: number; multiplier: number; centsPerCredit: number };
  billing: { available: boolean; packs: Pack[] };
  generation: { available: boolean; durations: number[]; aspects: string[]; maxScenes: number };
  rights: { version: string; text: string; accepted: boolean };
  styles: Style[];
  reels: Reel[];
  media: Media[];
};

/** Uploads a file in the API's 10 MB parts and returns the finished media item. */
export async function uploadFile(file: Blob, name: string, onProgress?: (done: number) => void): Promise<Media> {
  const started = await api<{ id: string; partBytes: number; parts: number }>("POST", "/v1/media/uploads", { name, bytes: file.size });
  const parts: { partNumber: number; etag: string }[] = [];
  for (let n = 1; n <= started.parts; n += 1) {
    const chunk = file.slice((n - 1) * started.partBytes, n * started.partBytes);
    parts.push(await api("PUT", `/v1/media/uploads/${started.id}/parts/${n}`, undefined, chunk));
    onProgress?.(n / started.parts);
  }
  return api<Media>("POST", `/v1/media/uploads/${started.id}/complete`, { parts });
}
