import { buildApp } from "./app.js";
import { createRemoteKeyResolver, warmUpRemoteJwks } from "./auth.js";
import { loadConfig } from "./config.js";
import { initEngine } from "./engine/boot.js";
import { loadEnvFile } from "./loadEnv.js";

/** Starts the server. All wiring lives in app.ts so tests can reuse it. */
async function main(): Promise<void> {
  // Must run before loadConfig: a local .env wins over the system environment.
  const envLoad = loadEnvFile();
  console.log(
    `.env loaded: ${envLoad.loaded} keys (${envLoad.overridden} overrode existing environment variables)`,
  );

  const config = loadConfig();
  const modelConfigLine = initEngine(config);
  const keyResolver = createRemoteKeyResolver(config.supabaseUrl);
  const app = await buildApp({ config, keyResolver });
  app.log.info(modelConfigLine);

  const jwksReady = await warmUpRemoteJwks(keyResolver);
  app.log.info(
    `Startup warm-up finished: jwks=${jwksReady ? "ok" : "failed"}`,
  );

  await app.listen({ port: config.port, host: "0.0.0.0" });
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Unknown startup error.";
  console.error(message);
  process.exitCode = 1;
});
