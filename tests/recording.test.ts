// The pure core of recorded voiceovers: script words matched to heard words.
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchScript } from "../pipeline/recording.ts";

const heard = (words: [string, number][]) => words.map(([text, start]) => ({ text, start, end: start + 0.2 }));

test("script words match heard words in order, ignoring case and punctuation", () => {
  const { times, matched } = matchScript(["Every", "request,", "owned."], heard([["every", 1.0], ["Request", 1.4], ["owned", 1.9]]));
  assert.equal(matched, 3);
  assert.deepEqual(times.map((t) => t.start), [1.0, 1.4, 1.9]);
});

test("an ad-libbed word is skipped and a mumbled word sits between its neighbours", () => {
  const { times, matched } = matchScript(["one", "owner", "one", "deadline"], heard([["one", 0.5], ["um", 0.8], ["owner", 1.0], ["one", 1.5], ["dedline", 1.9]]));
  assert.equal(matched, 3, "'dedline' is not 'deadline'");
  assert.equal(times[1].start, 1.0, "'um' is skipped");
  assert.ok(times[3].start > times[2].end - 1e-9, "the unmatched last word is placed after its matched neighbour");
});
