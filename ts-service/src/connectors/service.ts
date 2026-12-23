import { readCatalog } from "./catalog.js";
import {
  ConnectionStringError,
  PROVIDER_LABELS,
  detectProvider,
  parseConnectionString,
  type ParsedConnection,
  type Provider,
} from "./connectionString.js";
import { ConnectorKeyError, type SecretVault } from "./crypto.js";
import {
  DatabaseError,
  toDatabaseError,
  type SqlConnector,
  type SqlSession,
  type TransactionMode,
} from "./driver.js";
import { NetworkGuardError } from "./networkGuard.js";
import type { ConnectionRow, ConnectorRepository, TableRow } from "./repository.js";

/**
 * Connector use cases (plan B4, B9.1 to B9.3). The decrypted connection
 * string lives only inside this module and the driver call; no method
 * returns it, and errors carry a plain reason only.
 */

export type ConnectionView = {
  id: string;
  name: string;
  provider: Provider;
  provider_label: string;
  host: string;
  port: number;
  database: string;
  status: ConnectionRow["status"];
  last_tested_at: string | null;
  created_at: string;
};

export function toConnectionView(row: ConnectionRow): ConnectionView {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    provider_label: PROVIDER_LABELS[row.provider],
    host: row.host,
    port: row.port,
    database: row.database,
    status: row.status,
    last_tested_at: row.last_tested_at,
    created_at: row.created_at,
  };
}

export type FailureCode =
  | ConnectionStringError["code"]
  | NetworkGuardError["code"]
  | DatabaseError["code"]
  | "key_missing"
  | "disconnected"
  | "not_found";

export class ConnectorFailure extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
  ) {
    super(message);
    this.name = "ConnectorFailure";
  }
}

/** Maps any error to a plain, secret-free failure. */
export function toFailure(error: unknown): ConnectorFailure {
  if (error instanceof ConnectorFailure) return error;
  if (error instanceof ConnectionStringError) return new ConnectorFailure(error.code, error.message);
  if (error instanceof NetworkGuardError) return new ConnectorFailure(error.code, error.message);
  if (error instanceof ConnectorKeyError) {
    return new ConnectorFailure("key_missing", "The connector key is not set on the server.");
  }
  const db = toDatabaseError(error);
  return new ConnectorFailure(db.code, db.message);
}

/** By the choice of the user or by the host: a wrong choice must not show auth tables. */
function isSupabase(provider: Provider | undefined, host: string): boolean {
  return provider === "supabase" || detectProvider(host) === "supabase";
}

export type TestResult =
  | { ok: true; connection: ConnectionView; table_count: number }
  | { ok: false; code: FailureCode; reason: string };

export type ConnectorServiceDeps = {
  repo: ConnectorRepository;
  connector: SqlConnector;
  /** Lazily built so a missing DB_CONNECTOR_KEY fails only connector calls. */
  vault: () => SecretVault;
};

export class ConnectorService {
  constructor(private readonly deps: ConnectorServiceDeps) {}

  get repo(): ConnectorRepository {
    return this.deps.repo;
  }

  /** Tests the string; saves the encrypted connection only on success. */
  async testAndCreate(
    orgId: string,
    userId: string,
    input: { name: string; provider?: Provider; connectionString: string },
  ): Promise<TestResult> {
    let parsed: ParsedConnection;
    let tables;
    let vault: SecretVault;
    try {
      vault = this.deps.vault();
      parsed = parseConnectionString(input.connectionString);
      const supabase = isSupabase(input.provider, parsed.host);
      tables = await this.deps.connector.withTransaction(parsed, "read", async (session) => {
        await session.query("select 1 as ok");
        return readCatalog(session, supabase);
      });
    } catch (error) {
      const failure = toFailure(error);
      return { ok: false, code: failure.code, reason: failure.message };
    }
    const secret = vault.encrypt(input.connectionString.trim());
    const row = await this.deps.repo.createConnection({
      org_id: orgId,
      created_by: userId,
      name: input.name.trim(),
      provider: input.provider ?? detectProvider(parsed.host),
      host: parsed.host,
      port: parsed.port,
      database: parsed.database,
      ssl_mode: parsed.sslMode,
      secret_ciphertext: secret.ciphertext,
      secret_iv: secret.iv,
      secret_tag: secret.tag,
      key_id: secret.key_id,
      status: "connected",
      last_tested_at: new Date().toISOString(),
    });
    await this.deps.repo.replaceTables(orgId, row.id, tables);
    return { ok: true, connection: toConnectionView(row), table_count: tables.length };
  }

  private parsedFor(row: ConnectionRow): ParsedConnection {
    if (
      row.status === "disconnected" ||
      row.secret_ciphertext === null ||
      row.secret_iv === null ||
      row.secret_tag === null ||
      row.key_id === null
    ) {
      throw new ConnectorFailure("disconnected", "This connector is disconnected. Connect it again.");
    }
    const plain = this.deps.vault().decrypt({
      ciphertext: row.secret_ciphertext,
      iv: row.secret_iv,
      tag: row.secret_tag,
      key_id: row.key_id,
    });
    return parseConnectionString(plain);
  }

  /** Runs `work` on the user's database. The only place a secret is decrypted. */
  async withSession<T>(
    orgId: string,
    connectionId: string,
    mode: TransactionMode,
    work: (session: SqlSession) => Promise<T>,
  ): Promise<T> {
    const row = await this.deps.repo.getConnection(orgId, connectionId);
    if (row === null) throw new ConnectorFailure("not_found", "The connector was not found.");
    let parsed: ParsedConnection;
    try {
      parsed = this.parsedFor(row);
    } catch (error) {
      throw toFailure(error);
    }
    return this.deps.connector.withTransaction(parsed, mode, work);
  }

  /** "Refresh tools list": re-reads the catalog and the connection status. */
  async refresh(orgId: string, connectionId: string): Promise<{ ok: true; tables: TableRow[] } | { ok: false; code: FailureCode; reason: string }> {
    const at = new Date().toISOString();
    try {
      const row = await this.deps.repo.getConnection(orgId, connectionId);
      const supabase = row === null || isSupabase(row.provider, row.host);
      const snapshot = await this.withSession(orgId, connectionId, "read", (session) => readCatalog(session, supabase));
      await this.deps.repo.updateConnection(orgId, connectionId, { status: "connected", last_tested_at: at });
      return { ok: true, tables: await this.deps.repo.replaceTables(orgId, connectionId, snapshot) };
    } catch (error) {
      const failure = toFailure(error);
      if (failure.code !== "not_found" && failure.code !== "disconnected") {
        await this.deps.repo.updateConnection(orgId, connectionId, { status: "failed", last_tested_at: at });
      }
      return { ok: false, code: failure.code, reason: failure.message };
    }
  }

  /** Deletes the secret, keeps name, tables, notes, permissions, history. */
  async disconnect(orgId: string, connectionId: string): Promise<ConnectionView | null> {
    const row = await this.deps.repo.updateConnection(orgId, connectionId, {
      status: "disconnected",
      secret_ciphertext: null,
      secret_iv: null,
      secret_tag: null,
      key_id: null,
    });
    return row === null ? null : toConnectionView(row);
  }

  /** Connects a disconnected connector again with a new string (same host check). */
  async reconnect(orgId: string, connectionId: string, connectionString: string): Promise<TestResult> {
    const row = await this.deps.repo.getConnection(orgId, connectionId);
    if (row === null) return { ok: false, code: "not_found", reason: "The connector was not found." };
    let parsed: ParsedConnection;
    let tables;
    let vault: SecretVault;
    try {
      vault = this.deps.vault();
      parsed = parseConnectionString(connectionString);
      if (parsed.host !== row.host || parsed.database !== row.database) {
        return {
          ok: false,
          code: "invalid_format",
          reason: "Use a connection string for the same host and database.",
        };
      }
      tables = await this.deps.connector.withTransaction(parsed, "read", (session) =>
        readCatalog(session, isSupabase(row.provider, row.host)),
      );
    } catch (error) {
      const failure = toFailure(error);
      return { ok: false, code: failure.code, reason: failure.message };
    }
    const secret = vault.encrypt(connectionString.trim());
    const updated = await this.deps.repo.updateConnection(orgId, connectionId, {
      status: "connected",
      last_tested_at: new Date().toISOString(),
      secret_ciphertext: secret.ciphertext,
      secret_iv: secret.iv,
      secret_tag: secret.tag,
      key_id: secret.key_id,
    });
    await this.deps.repo.replaceTables(orgId, connectionId, tables);
    return { ok: true, connection: toConnectionView(updated ?? row), table_count: tables.length };
  }

  /** Deletes everything except history (history has no foreign key). */
  remove(orgId: string, connectionId: string): Promise<boolean> {
    return this.deps.repo.deleteConnection(orgId, connectionId);
  }
}
