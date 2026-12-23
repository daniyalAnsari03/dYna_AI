import {
  setDefaultOpenAIClient,
  setOpenAIAPI,
  setTracingDisabled,
} from "@openai/agents";
import OpenAI from "openai";
import type { AppConfig } from "../config.js";

/**
 * Secret-free model configuration summary for the startup log. A base URL is
 * reduced to its hostname (no path, query or credentials) and the API key is
 * only ever reported as present/missing.
 */
export function describeModelConfig(config: AppConfig): string {
  const key = config.openaiApiKey === undefined ? "missing" : "present";
  let baseUrlHost = "default";
  if (config.openaiBaseUrl !== undefined) {
    try {
      baseUrlHost = new URL(config.openaiBaseUrl).hostname;
    } catch {
      baseUrlHost = "(invalid)";
    }
    if (baseUrlHost.length === 0) {
      baseUrlHost = "(invalid)";
    }
  }
  return (
    `Model config: key=${key}, baseURL host=${baseUrlHost}, ` +
    `model=${config.openaiModel}, api=${config.openaiApiMode}`
  );
}

let guarded = false;
/**
 * The agents SDK ends the whole process on a rejection nobody waits for,
 * unless the app listens itself. One stray error of one chat must not stop
 * the chats of everybody else, so it is only written to the log.
 */
function keepRunning(): void {
  if (guarded) return;
  guarded = true;
  process.on("unhandledRejection", (reason) => {
    console.error(`Unhandled rejection: ${reason instanceof Error ? `${reason.name}: ${reason.message.slice(0, 300)}` : typeof reason}`);
  });
}

/**
 * Initializes the @openai/agents SDK global state on every call:
 * tracing is disabled FIRST so no trace data ever leaves the process, then —
 * when an OpenAI key is configured — a client carrying that key (and
 * OPENAI_BASE_URL when set) is registered along with the API mode. Calling it
 * repeatedly is safe: each call leaves the same effective configuration.
 *
 * Returns a one-line, secret-free summary for the startup log.
 */
export function initEngine(config: AppConfig): string {
  keepRunning();
  setTracingDisabled(true);

  if (config.openaiApiKey !== undefined) {
    const client = new OpenAI({
      apiKey: config.openaiApiKey,
      ...(config.openaiBaseUrl !== undefined
        ? { baseURL: config.openaiBaseUrl }
        : {}),
    });
    setDefaultOpenAIClient(client);
    setOpenAIAPI(config.openaiApiMode);
  }

  return describeModelConfig(config);
}
