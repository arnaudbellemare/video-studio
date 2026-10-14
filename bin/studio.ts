// studio: command-line access to the pipeline and the service.
//   node bin/studio.ts templates
//   node bin/studio.ts render <template> <input.json> [outDir]
//   node bin/studio.ts reel <reel.json> [outDir]     chapters from several templates, one film
//   node bin/studio.ts keys create <name> [monthlyRenderLimit] | keys list | keys revoke <id|prefix>
import { readFile } from "node:fs/promises";
import path from "node:path";
import { settings } from "../pipeline/env.ts";
import { runReel } from "../pipeline/reel.ts";
import { InputError, runRender } from "../pipeline/run.ts";
import { TEMPLATES } from "../templates/registry.ts";
import { openDb } from "../server/db.ts";
import { createKey, listKeys, revokeKey } from "../server/keys.ts";
import { createLocalAccount } from "../server/accounts.ts";

const [command, ...args] = process.argv.slice(2);

if (command === "templates") {
  for (const spec of Object.values(TEMPLATES)) console.log(`${spec.id.padEnd(22)} ~${spec.approxSeconds}s  ${spec.summary}`);
} else if (command === "render") {
  const [templateId, inputPath, outArg] = args;
  if (!templateId || !inputPath) throw new Error("usage: studio render <template> <input.json> [outDir]");
  const input = JSON.parse(await readFile(inputPath, "utf8"));
  const outDir = path.resolve(outArg ?? path.join(settings().dataDir, "cli", `${templateId}-${Date.now()}`));
  let last = "";
  try {
    const result = await runRender(templateId, input, outDir, ({ stage, progress }) => {
      const line = `${stage} ${Math.round(progress * 100)}%`;
      if (stage !== "render" || Math.round(progress * 100) % 10 === 0) if (line !== last) { console.error(line); last = line; }
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (error instanceof InputError) {
      console.error(`${error.message}:\n${JSON.stringify(error.issues, null, 2)}`);
      process.exit(2);
    }
    throw error;
  }
} else if (command === "reel") {
  const [reelPath, outArg] = args;
  if (!reelPath) throw new Error("usage: studio reel <reel.json> [outDir]");
  const reel = JSON.parse(await readFile(reelPath, "utf8"));
  const outDir = path.resolve(outArg ?? path.join(settings().dataDir, "reels", `${path.basename(reelPath, ".json")}-${Date.now()}`));
  console.log(JSON.stringify(await runReel(reel, outDir, (line) => console.error(line)), null, 2));
} else if (command === "local-account") {
  // Used by `video-studio init`: the account and key of this machine's studio, as JSON.
  const { account, key, secret } = createLocalAccount(openDb(settings().dataDir), args[0] ?? "you@localhost.localdomain");
  console.log(JSON.stringify({ accountId: account.id, keyId: key.id, secret }));
} else if (command === "keys") {
  const db = openDb(settings().dataDir);
  const [sub, a, b] = args;
  if (sub === "create" && a) {
    const { key, secret } = createKey(db, a, b ? Number(b) : null);
    console.log(`created key ${key.id} (${key.name}), monthly render limit: ${key.monthlyRenderLimit ?? "none"}`);
    console.log(`secret (shown once): ${secret}`);
  } else if (sub === "list") {
    for (const k of listKeys(db)) console.log(`${k.id}  ${k.prefix}…  ${k.name.padEnd(20)} limit ${k.monthlyRenderLimit ?? "-"}  ${k.revokedAt ? `revoked ${k.revokedAt}` : "active"}`);
  } else if (sub === "revoke" && a) {
    console.log(revokeKey(db, a) ? "revoked" : "no active key with that id or prefix");
  } else {
    console.error("usage: keys create <name> [monthlyRenderLimit] | keys list | keys revoke <id|prefix>");
    process.exit(1);
  }
} else {
  console.error("commands: templates | render <template> <input.json> [outDir] | keys ...");
  process.exit(1);
}
