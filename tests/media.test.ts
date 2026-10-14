// Customer media: which URLs are fetched, how they are stored, and that private
// addresses are refused. Replaced seam: the network fetch (except the refusal
// tests, which never leave the machine).
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FetchError, fetchToFile } from "../pipeline/fetch.ts";
import { localizeMedia, mediaUrls, swapMedia } from "../pipeline/media.ts";
import { InputError } from "../pipeline/run.ts";

const input = {
  brand: { name: "Fernleaf", logo: "https://cdn.example.com/logo.svg", accent: "#2f6bff" },
  features: [
    { title: "Water", screenshot: "https://cdn.example.com/water.png" },
    { title: "Light", shots: ["https://cdn.example.com/light.png", "https://cdn.example.com/water.png"] },
  ],
  hero: { clip: "https://cdn.example.com/demo.mp4", caption: "https://not-media.example.com/page" },
  voice: { recording: "https://cdn.example.com/voice.wav" },
  music: { source: "upload", url: "https://cdn.example.com/track.mp3" },
  bundled: { image: "examples/phone.png" },
};

test("only https strings under media keys are media, once each", () => {
  assert.deepEqual(mediaUrls(input), [
    "https://cdn.example.com/logo.svg",
    "https://cdn.example.com/water.png",
    "https://cdn.example.com/light.png",
    "https://cdn.example.com/demo.mp4",
  ], "voice recordings, music uploads, other URLs and bundled paths are left alone");
});

test("media is stored by content type and swapped into the props", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "media-"));
  try {
    const types: Record<string, string> = { "logo.svg": "image/svg+xml", "water.png": "image/png", "light.png": "image/png; charset=binary", "demo.mp4": "video/mp4" };
    const fetcher = (async (url: string, file: string) => {
      await writeFile(file, `bytes of ${url}`);
      return { bytes: 10, contentType: types[path.basename(new URL(url).pathname)] };
    }) as typeof fetchToFile;
    const files = await localizeMedia(input, dir, fetcher);
    assert.equal(files.size, 4);
    assert.match(files.get("https://cdn.example.com/demo.mp4") ?? "", /\.mp4$/);
    assert.match(files.get("https://cdn.example.com/logo.svg") ?? "", /\.svg$/);
    assert.equal(await readFile(files.get("https://cdn.example.com/water.png") as string, "utf8"), "bytes of https://cdn.example.com/water.png");
    const props = swapMedia({ slots: { features: input.features }, keep: input.voice }, files, (file) => `http://127.0.0.1/t/${path.basename(file)}`);
    assert.match(props.slots.features[0].screenshot ?? "", /^http:\/\/127\.0\.0\.1\/t\/media-[0-9a-f]{16}\.png$/);
    assert.equal(props.keep.recording, "https://cdn.example.com/voice.wav", "non-media strings are untouched");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a page, a missing file or a refused fetch is an input error with the reason", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "media-"));
  try {
    const html = (async (_url: string, file: string) => {
      await writeFile(file, "<html>");
      return { bytes: 6, contentType: "text/html" };
    }) as typeof fetchToFile;
    await assert.rejects(localizeMedia({ logo: "https://example.com/" }, dir, html), (error: Error) => error instanceof InputError && /text\/html/.test(error.message));
    const refused = (async () => {
      throw new FetchError("HTTP 404 fetching example.com");
    }) as typeof fetchToFile;
    await assert.rejects(localizeMedia({ logo: "https://example.com/gone.png" }, dir, refused), (error: Error) => error instanceof InputError && /404/.test(error.message));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("media URLs pointing at this machine or a private network are refused before connecting", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "media-"));
  try {
    for (const url of ["https://127.0.0.1/logo.png", "https://10.0.0.5/logo.png", "https://localhost/logo.png", "http://cdn.example.com/logo.png"]) {
      await assert.rejects(fetchToFile(url, path.join(dir, "x")), (error: Error) => error instanceof FetchError || /non-public|only https/.test(error.message), `${url} must be refused`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
