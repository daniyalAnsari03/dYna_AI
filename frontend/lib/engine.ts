/**
 * Engine switch (docs/fix.txt, Advanced Phase 1 E0.4): the chat page can talk
 * to either the Python FastAPI backend (default, unchanged behavior) or the
 * TypeScript service. Only public NEXT_PUBLIC_ values are read here, so this
 * module is safe in the browser bundle.
 */
export type Engine = "python" | "ts";

export function getEngine(): Engine {
  return process.env.NEXT_PUBLIC_ENGINE === "ts" ? "ts" : "python";
}

/**
 * Base URL the task calls (create, list, detail, stream) are sent to. The
 * "ts" engine reuses the same variable the health checks already use, so no
 * new address has to be configured.
 */
export function getEngineBaseUrl(): string {
  if (getEngine() === "ts") {
    return process.env.NEXT_PUBLIC_TS_API_URL ?? "http://localhost:4000";
  }
  return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
}
