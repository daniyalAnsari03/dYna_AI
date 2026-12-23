import { rootCertificates } from "node:tls";
import pg from "pg";
import { detectProvider, type ParsedConnection } from "./connectionString.js";
import { resolveSafeAddress, type Resolver } from "./networkGuard.js";
import { RDS_CERTIFICATES } from "./rdsCertificates.js";
import { InputError } from "./sqlBuilder.js";

/**
 * Postgres access for the user's own database (plan B4, B9.0).
 *
 * Driver: `pg` (node-postgres). One short-lived client per tool call, no
 * pool (fits serverless hosts and the Supabase / Neon poolers). The client
 * connects to the address that the network guard checked, with TLS SNI set
 * to the original host name. Options are passed one by one, never as a
 * connection string, so `sslmode` in the URL cannot silently replace the TLS
 * settings. Parameterised queries use the unnamed statement, which works in
 * pooler transaction mode, and every call runs inside one transaction.
 */

export const CONNECT_TIMEOUT_MS = 10_000;
export const STATEMENT_TIMEOUT_MS = 15_000;

export type QueryResult = {
  rows: Record<string, unknown>[];
  rowCount: number;
};

/** The only thing tool code sees: parameterised queries in one transaction. */
export interface SqlSession {
  query(text: string, params?: readonly unknown[]): Promise<QueryResult>;
}

export type TransactionMode = "read" | "write";

/** Opens a session, runs `work` in a transaction, always closes. */
export interface SqlConnector {
  withTransaction<T>(
    connection: ParsedConnection,
    mode: TransactionMode,
    work: (session: SqlSession) => Promise<T>,
  ): Promise<T>;
}

export class DatabaseError extends Error {
  constructor(
    readonly code:
      | "wrong_password"
      | "host_not_reachable"
      | "ssl_required"
      | "certificate"
      | "database_not_found"
      | "timeout"
      | "permission_denied"
      | "query_failed",
    message: string,
  ) {
    super(message);
    this.name = "DatabaseError";
  }
}

const EXPIRED_CERTIFICATE = new Set(["CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID"]);
const UNKNOWN_CERTIFICATE = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "CERT_UNTRUSTED", "INVALID_CA", "CERT_SIGNATURE_FAILURE",
]);

function certificateReason(code: string): string | null {
  if (code === "ERR_TLS_CERT_ALTNAME_INVALID") return "The certificate of this database belongs to another host name.";
  if (EXPIRED_CERTIFICATE.has(code)) return "The certificate of this database is expired or not valid yet.";
  if (UNKNOWN_CERTIFICATE.has(code)) {
    return "The certificate of this database is self-signed or from a private authority, so it could not be checked.";
  }
  return null;
}

/** Plain reason for the UI and the model; never the driver's raw text. */
export function toDatabaseError(error: unknown): DatabaseError {
  if (error instanceof DatabaseError) return error;
  const record = (error ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof record.code === "string" ? record.code : "";
  const message = typeof record.message === "string" ? record.message.toLowerCase() : "";
  const certificate = certificateReason(code);
  if (certificate !== null) return new DatabaseError("certificate", certificate);
  if (code === "28P01" || code === "28000") {
    return new DatabaseError("wrong_password", "Wrong user name or password.");
  }
  if (code === "3D000") {
    return new DatabaseError("database_not_found", "The database does not exist.");
  }
  if (code === "57014") {
    return new DatabaseError("timeout", "The query took too long and was stopped.");
  }
  if (code === "42501") {
    return new DatabaseError("permission_denied", "The database user is not allowed to do this.");
  }
  if (
    message.includes("does not support ssl") ||
    message.includes("ssl") && message.includes("required")
  ) {
    return new DatabaseError("ssl_required", "SSL connection failed. Use sslmode=require.");
  }
  if (message.includes("timeout") || code === "ETIMEDOUT") {
    return new DatabaseError("host_not_reachable", "The host is not reachable (timed out).");
  }
  if (
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "EHOSTUNREACH" ||
    code === "ENETUNREACH" ||
    code === "ECONNRESET"
  ) {
    return new DatabaseError("host_not_reachable", "The host is not reachable.");
  }
  return new DatabaseError("query_failed", "The database could not run this request.");
}

/** Amazon signs RDS itself; the public ones stay for RDS Proxy. Others: Node's own list. */
export function trustedAuthorities(host: string): string[] | undefined {
  return detectProvider(host) === "amazon_rds" ? [...rootCertificates, RDS_CERTIFICATES] : undefined;
}

export type PgConnectorOptions = {
  resolver?: Resolver;
  connectTimeoutMs?: number;
  statementTimeoutMs?: number;
};

export class PgConnector implements SqlConnector {
  constructor(private readonly options: PgConnectorOptions = {}) {}

  async withTransaction<T>(
    connection: ParsedConnection,
    mode: TransactionMode,
    work: (session: SqlSession) => Promise<T>,
  ): Promise<T> {
    // Checked on every connect, not only on save (R7).
    const target = await resolveSafeAddress(connection.host, this.options.resolver);
    const statementTimeout = this.options.statementTimeoutMs ?? STATEMENT_TIMEOUT_MS;
    const client = new pg.Client({
      host: target.address,
      port: connection.port,
      database: connection.database,
      user: connection.user,
      password: connection.password,
      connectionTimeoutMillis: this.options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS,
      // No statement_timeout here: PgBouncer refuses it as a startup parameter.
      query_timeout: statementTimeout + 2_000,
      application_name: "dyna-connector",
      ssl: {
        // libpq semantics: require = encrypted, verify-* = check the server.
        rejectUnauthorized: connection.sslMode !== "require",
        servername: connection.host,
        ca: trustedAuthorities(connection.host),
      },
    });
    client.on("error", () => {
      // A dropped connection surfaces through the pending query instead.
    });
    try {
      await client.connect();
    } catch (error) {
      await client.end().catch(() => undefined);
      throw toDatabaseError(error);
    }
    try {
      // LOCAL ends with the transaction, so a pooler never hands the limit on.
      await client.query(
        `${mode === "read" ? "BEGIN READ ONLY" : "BEGIN"}; SET LOCAL statement_timeout = ${Math.trunc(statementTimeout)}`,
      );
      const session: SqlSession = {
        query: async (text, params = []) => {
          const result = await client.query(text, [...params]);
          return { rows: result.rows as Record<string, unknown>[], rowCount: result.rowCount ?? 0 };
        },
      };
      const value = await work(session);
      await client.query("COMMIT");
      return value;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw keepOwnError(error);
    } finally {
      await client.end().catch(() => undefined);
    }
  }
}

/** Our own checks keep their message; driver errors become plain reasons. */
export function keepOwnError(error: unknown): Error {
  return error instanceof RowCountError || error instanceof InputError
    ? error
    : toDatabaseError(error);
}

/** Thrown inside a write transaction when the row count is not exactly 1. */
export class RowCountError extends Error {
  constructor(readonly count: number) {
    super(
      count === 0
        ? "No row matched, nothing was changed."
        : `More than one row matched (${count}), nothing was changed.`,
    );
    this.name = "RowCountError";
  }
}
