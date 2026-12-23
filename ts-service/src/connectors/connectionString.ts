import { isIP } from "node:net";

/**
 * Parses and checks a pasted Postgres connection string (plan B4, R5, R6).
 * The string is never logged; errors carry a plain reason only.
 */

export const PROVIDERS = [
  "supabase",
  "neon",
  "postgresql",
  "railway",
  "render",
  "amazon_rds",
] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABELS: Readonly<Record<Provider, string>> = {
  supabase: "Supabase",
  neon: "Neon",
  postgresql: "PostgreSQL",
  railway: "Railway",
  render: "Render",
  amazon_rds: "Amazon RDS",
};

export type SslMode = "require" | "verify-ca" | "verify-full";

export type ParsedConnection = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: SslMode;
};

export class ConnectionStringError extends Error {
  constructor(
    readonly code:
      | "invalid_format"
      | "ssl_required"
      | "supabase_direct_host"
      | "internal_host",
    message: string,
  ) {
    super(message);
    this.name = "ConnectionStringError";
  }
}

export const SUPABASE_POOLER_HINT =
  "Use the connection pooler string from Supabase (port 6543).";

export const PASSWORD_ENCODING_HINT =
  "The password has special characters that must be encoded, for example % as %25, # as %23 and / as %2F.";
export const INTERNAL_HOST_HINT =
  "This host name only works inside the provider's own network. Use the public (external) connection string.";

/** Names such as postgres.railway.internal or dpg-abc-a (Render). */
function isInternalHost(host: string): boolean {
  if (isIP(host) !== 0 || host === "localhost") return false; // the address check answers these
  return !host.includes(".") || /\.(?:internal|local|lan)$/i.test(host);
}

/** An unencoded #, ? or / in the password ends the host part too early. */
function passwordBreaksUrl(value: string): boolean {
  const rest = value.replace(/^[a-z]+:\/\//i, "");
  const at = rest.lastIndexOf("@");
  return at > 0 && /^[^:@]+:.*[#?/%\s]/s.test(rest.slice(0, at));
}

function decodePart(part: string, message: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new ConnectionStringError("invalid_format", message);
  }
}

const MAX_CONNECTION_STRING_CHARS = 2000;

/** db.<ref>.supabase.co is the direct (IPv6-only) host. */
export function isSupabaseDirectHost(host: string): boolean {
  return /^db\.[a-z0-9]+\.supabase\.co$/i.test(host);
}

export function parseConnectionString(raw: string): ParsedConnection {
  const value = raw.trim();
  if (value.length === 0 || value.length > MAX_CONNECTION_STRING_CHARS) {
    throw new ConnectionStringError(
      "invalid_format",
      "The connection string is empty or too long.",
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConnectionStringError(
      "invalid_format",
      /^postgres(?:ql)?:\/\//i.test(value) && passwordBreaksUrl(value)
        ? PASSWORD_ENCODING_HINT
        : "This is not a valid connection string. It should start with postgresql://",
    );
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new ConnectionStringError(
      "invalid_format",
      "The connection string must start with postgresql:// or postgres://",
    );
  }
  if (url.username.length === 0 && passwordBreaksUrl(value)) {
    throw new ConnectionStringError("invalid_format", PASSWORD_ENCODING_HINT);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host.length === 0) {
    throw new ConnectionStringError("invalid_format", "The host is missing.");
  }
  const user = decodePart(url.username, "The user name is not encoded correctly.");
  const password = decodePart(url.password, PASSWORD_ENCODING_HINT);
  if (user.length === 0) {
    throw new ConnectionStringError("invalid_format", "The user name is missing.");
  }
  if (password.length === 0) {
    throw new ConnectionStringError("invalid_format", "The password is missing.");
  }
  const port = url.port.length === 0 ? 5432 : Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new ConnectionStringError("invalid_format", "The port is not valid.");
  }
  const database = decodePart(url.pathname.replace(/^\//, ""), "The database name is not valid.") || "postgres";
  if (database.includes("/")) {
    throw new ConnectionStringError("invalid_format", "The database name is not valid.");
  }

  const rawMode = (url.searchParams.get("sslmode") ?? "").trim().toLowerCase();
  let sslMode: SslMode;
  if (rawMode === "verify-full" || rawMode === "verify-ca") {
    sslMode = rawMode;
  } else if (rawMode === "require" || rawMode === "") {
    // A missing sslmode is treated as require: dYna never connects without TLS.
    sslMode = "require";
  } else {
    throw new ConnectionStringError(
      "ssl_required",
      "SSL is required. Use sslmode=require (or remove sslmode=disable / prefer / allow).",
    );
  }

  if (isSupabaseDirectHost(host)) {
    throw new ConnectionStringError("supabase_direct_host", SUPABASE_POOLER_HINT);
  }
  if (isInternalHost(host)) {
    throw new ConnectionStringError("internal_host", INTERNAL_HOST_HINT);
  }
  return { host, port, database, user, password, sslMode };
}

/** Best guess of the provider from the host; the user's choice wins. */
export function detectProvider(host: string): Provider {
  const h = host.toLowerCase();
  if (h.endsWith(".supabase.co") || h.endsWith(".supabase.com")) return "supabase";
  if (h.endsWith(".neon.tech") || h.endsWith(".neon.build")) return "neon";
  if (h.includes("railway") || h.endsWith(".rlwy.net")) return "railway";
  if (h.endsWith(".render.com")) return "render";
  if (h.endsWith(".rds.amazonaws.com")) return "amazon_rds";
  return "postgresql";
}
