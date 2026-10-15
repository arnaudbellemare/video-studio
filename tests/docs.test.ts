// docs/failures.md stays usable: every row has an ID, symptom, cause, fix, where to look and a source; IDs are
// unique; every path under "See" exists; and Claudia-sourced rows only appear while her MIT notice is kept.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.join(import.meta.dirname, "..");
const doc = readFileSync(path.join(root, "docs", "failures.md"), "utf8");

/** The table rows (not the header or its rule) of every table in the doc. */
function rows(markdown: string): string[][] {
  return markdown.split("\n")
    .filter((line) => line.startsWith("|") && !/^\|\s*-/.test(line) && !/^\|\s*ID\s*\|/.test(line))
    .map((line) => line.slice(1, -1).split("|").map((cell) => cell.trim()));
}

test("every failure row has all six fields and a unique ID", () => {
  const all = rows(doc);
  assert.ok(all.length >= 10, `the catalogue has rows (${all.length})`);
  const ids = new Set<string>();
  for (const row of all) {
    assert.equal(row.length, 6, `six columns: ${row.join(" | ")}`);
    const [id, symptom, cause, fix, see, source] = row;
    assert.match(id, /^[A-M]\d+$/, `an ID like F3: ${id}`);
    assert.ok(!ids.has(id), `${id} is used once`);
    ids.add(id);
    for (const [name, value] of Object.entries({ symptom, cause, fix, see })) assert.ok(value.length >= 3, `${id} has a ${name}`);
    assert.match(source, /^\[(slopacc|claudia)\]$/, `${id} names its source`);
  }
});

test("every path under See exists", () => {
  for (const [id, , , , see] of rows(doc)) {
    for (const ref of see.split(";").map((s) => s.trim()).filter(Boolean)) {
      const file = ref.replace(/[#:].*$/, "");
      assert.ok(existsSync(path.join(root, file)), `${id}: ${file} does not exist`);
    }
  }
});

test("Claudia's lessons appear only with her MIT notice", () => {
  if (!rows(doc).some((row) => row[5] === "[claudia]")) return;
  const notices = readFileSync(path.join(root, "THIRD_PARTY_NOTICES.md"), "utf8");
  assert.match(notices, /Claudia/);
  assert.match(notices, /MIT/);
});
