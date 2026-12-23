import { authHeaders, refreshSessionToken } from "./api";
import { ApiError, NetworkError, TimeoutError } from "./errors";

/**
 * Client for the TypeScript service. It reuses the Supabase session helpers
 * from lib/api.ts (the token is refreshed in one place only) and never reads
 * anything secret: the service is called from the browser with the user's
 * access token.
 */
const TS_API_URL: string =
  process.env.NEXT_PUBLIC_TS_API_URL ?? "http://localhost:4000";
const REQUEST_TIMEOUT_MS = 5_000;

export type ServiceHealth = {
  status: "ok";
  service: string;
};

export type ServiceUser = {
  id: string;
  email: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseHealth(body: unknown): ServiceHealth {
  if (!isRecord(body) || body.status !== "ok" || typeof body.service !== "string") {
    throw new ApiError("The TypeScript service returned an invalid health response.", 502);
  }
  return { status: "ok", service: body.service };
}

function parseUser(body: unknown): ServiceUser {
  if (!isRecord(body) || typeof body.id !== "string") {
    throw new ApiError("The TypeScript service returned an invalid user response.", 502);
  }
  return {
    id: body.id,
    email: typeof body.email === "string" ? body.email : null,
  };
}

async function send(
  path: string,
  sessionHeaders: Record<string, string>,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    return await fetch(`${TS_API_URL}${path}`, {
      method: "GET",
      headers: { Accept: "application/json", ...sessionHeaders },
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) {
      throw new TimeoutError("The TypeScript service did not answer in time.");
    }
    throw new NetworkError("Could not reach the TypeScript service.");
  } finally {
    clearTimeout(timeoutId);
  }
}

async function getJson<T>(
  path: string,
  authenticate: boolean,
  parse: (body: unknown) => T,
): Promise<T> {
  let sessionHeaders: Record<string, string> = authenticate
    ? await authHeaders()
    : {};

  let response = await send(path, sessionHeaders);

  // Same one-shot refresh as lib/api.ts: an expired browser session is
  // renewed once instead of surfacing a failure to the user.
  if (authenticate && response.status === 401) {
    const token = await refreshSessionToken();
    if (token) {
      sessionHeaders = { Authorization: `Bearer ${token}` };
      response = await send(path, sessionHeaders);
    }
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new ApiError(
      `The TypeScript service request failed (HTTP ${response.status}).`,
      response.status,
    );
  }

  return parse(body);
}

export function getServiceHealth(): Promise<ServiceHealth> {
  return getJson("/health", false, parseHealth);
}

export function getMe(): Promise<ServiceUser> {
  return getJson("/me", true, parseUser);
}
