// The fal client's requests, through a fake fetch: which endpoint each kind of scene goes
// to and what it sends. Each job ends in a provider refusal, so no clip is downloaded.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { falProvider, GenerationError } from "../pipeline/generate.ts";

function fakeFal() {
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      posts.push({ url: u, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return Response.json({ request_id: "r1", status_url: `${u}/requests/r1/status`, response_url: `${u}/requests/r1` });
    }
    if (u.endsWith("/status")) return Response.json({ status: "COMPLETED", error: "refused for the test", error_type: "content_policy_violation" });
    throw new Error(`unexpected ${u}`);
  }) as typeof fetch;
  return { posts, provider: falProvider({ key: "test", fetcher, pollMs: 1 }) };
}

test("a singing scene goes to the lip-sync model with the picture and its slice of the song, and no prompt", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "fal-"));
  try {
    await writeFile(path.join(dir, "still.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    await writeFile(path.join(dir, "audio.wav"), Buffer.from("RIFF....WAVE"));
    const { posts, provider } = fakeFal();
    await assert.rejects(provider.lipSync!({ imageFile: path.join(dir, "still.jpg"), imageUrl: null, audioFile: path.join(dir, "audio.wav"), audioUrl: null, seconds: 6 }, path.join(dir, "out.mp4")), (error: unknown) => error instanceof GenerationError && error.permanent);
    assert.equal(posts[0].url, "https://queue.fal.run/minimax/h3-max/lip-sync/image-to-video");
    assert.match(String(posts[0].body.image_url), /^data:image\/jpeg;base64,/);
    assert.match(String(posts[0].body.audio_url), /^data:audio\/wav;base64,/);
    assert.equal(posts[0].body.enable_transcription, true);
    assert.equal(posts[0].body.prompt, undefined, "the lip-sync model takes no prompt");

    await assert.rejects(provider.reference!({ images: [{ file: path.join(dir, "still.jpg"), url: null }, { file: path.join(dir, "still.jpg"), url: "https://studio.example/cast-1" }], audio: { file: path.join(dir, "audio.wav"), url: null }, prompt: "Image 1 is MAYA.\nMAYA sings Audio 1", seconds: 7, aspect: "9:16" }, path.join(dir, "out.mp4")));
    const ref = posts.at(-1)!;
    assert.equal(ref.url, "https://queue.fal.run/minimax/h3/reference-to-video");
    assert.equal((ref.body.reference_image_urls as string[]).length, 2);
    assert.match((ref.body.reference_image_urls as string[])[0], /^data:image\/jpeg;base64,/);
    assert.equal((ref.body.reference_image_urls as string[])[1], "https://studio.example/cast-1", "references keep the order the prompt cites");
    assert.match((ref.body.reference_audio_urls as string[])[0], /^data:audio\/wav;base64,/);
    assert.deepEqual([ref.body.aspect_ratio, ref.body.duration, ref.body.prompt], ["9:16", 7, "Image 1 is MAYA.\nMAYA sings Audio 1"]);
    posts.length = 1;

    await assert.rejects(provider.clip({ imageFile: path.join(dir, "still.jpg"), imageUrl: "https://studio.example/still", prompt: "the cat jumps", seconds: 6 }, path.join(dir, "out.mp4")));
    assert.equal(posts[1].url, "https://queue.fal.run/minimax/h3/image-to-video");
    assert.deepEqual([posts[1].body.prompt, posts[1].body.image_url, posts[1].body.duration], ["the cat jumps", "https://studio.example/still", 6]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
