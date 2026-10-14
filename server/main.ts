// Starts the API (and the hosted MCP endpoint at /mcp) and the render worker.
//   STUDIO_PORT (3990) STUDIO_HOST (127.0.0.1) STUDIO_PUBLIC_URL STUDIO_MODEL_LINK_URL STUDIO_DATA_DIR
import { createServer } from "node:http";
import { settings } from "../pipeline/env.ts";
import { createHandler } from "./api.ts";
import { openDb } from "./db.ts";
import { pinnedPublicKey } from "./licence.ts";
import { Studio } from "./service.ts";

const port = Number(process.env.STUDIO_PORT ?? 3990);
const host = process.env.STUDIO_HOST ?? "127.0.0.1";
const { dataDir } = settings();
const studio = new Studio(openDb(dataDir), {
  dataDir,
  publicUrl: (process.env.STUDIO_PUBLIC_URL ?? `http://${host}:${port}`).replace(/\/$/, ""),
  // A public address only video models use (a tunnel to a local studio); the page keeps publicUrl.
  ...(process.env.STUDIO_MODEL_LINK_URL ? { modelLinkUrl: process.env.STUDIO_MODEL_LINK_URL.replace(/\/$/, "") } : {}),
  previewsPerHour: Number(process.env.STUDIO_PREVIEWS_PER_HOUR ?? 60),
  urlTtlSeconds: Number(process.env.STUDIO_URL_TTL_SECONDS ?? 24 * 3600),
  local: process.env.STUDIO_LOCAL === "1",
  licencePublicKey: pinnedPublicKey(settings().root),
  takeframeUrl: process.env.STUDIO_TAKEFRAME_URL || null,
  // Headless machines (and tests) print the link instead of opening a browser.
  ...(process.env.STUDIO_NO_BROWSER === "1" ? { openUrl: (url: string) => console.log(`open in Takeframe: ${url}`) } : {}),
  upstream: process.env.STUDIO_UPSTREAM_URL && process.env.STUDIO_UPSTREAM_KEY ? { url: process.env.STUDIO_UPSTREAM_URL.replace(/\/$/, ""), key: process.env.STUDIO_UPSTREAM_KEY } : null,
});
const server = createServer(createHandler(studio));
server.listen(port, host, () => console.log(`video-studio listening on http://${host}:${port} (data ${dataDir})`));
// Queued jobs from a previous run start now.
studio.resume();
