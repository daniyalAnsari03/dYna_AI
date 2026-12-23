import type { IncomingMessage, ServerResponse } from "node:http";
import { buildApp } from "../src/app.js";
import { createRemoteKeyResolver } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import { initEngine } from "../src/engine/boot.js";

/** The whole service as one Vercel function (specs/vercel-only.md). `src/index.ts` is the normal server. */
async function start() {
  const config = loadConfig();
  initEngine(config);
  const app = await buildApp({ config, keyResolver: createRemoteKeyResolver(config.supabaseUrl) });
  await app.ready();
  return app;
}

let app: ReturnType<typeof start> | undefined;

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  app ??= start();
  try {
    (await app).server.emit("request", request, response);
  } catch (error) {
    app = undefined; // the next request tries again
    console.error(error instanceof Error ? error.message : "Unknown startup error.");
    response.statusCode = 503;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ error: "service_unavailable" }));
  }
}
