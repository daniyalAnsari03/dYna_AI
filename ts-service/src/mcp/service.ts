import {
  Client,
  SSEClientTransport,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  auth,
  type AuthProvider,
  type CallToolResult,
} from "@modelcontextprotocol/client";
import { ConnectorKeyError, type SecretVault } from "../connectors/crypto.js";
import { NetworkGuardError } from "../connectors/networkGuard.js";
import type { PermissionSetting } from "../connectors/repository.js";
import { McpNetworkError, createGuardedFetch, type FetchLike } from "./guardedFetch.js";
import { LOGIN_LIFE_MS, StoredOAuthProvider, connectionOfState, newState, sameState, type OAuthData } from "./oauth.js";
import type { McpRepository } from "./repository.js";
import { settingsAfterRefresh, toStoredTools, type McpTool } from "./tools.js";
import { toMcpView, type McpAuthKind, type McpConnectionRow, type McpConnectionView, type McpSecretColumns } from "./types.js";

/**
 * Use cases of "Add custom MCP" (specs/custom-mcp.md). The link, the key and
 * the login leave the vault only in this module; no result or error holds them.
 */

export const MAX_MCP_CONNECTIONS = 20;
const CONNECT_TIMEOUT_MS = 20_000;
const CALL_TIMEOUT_MS = 60_000;
/** A login that was started and never finished. */
const PENDING_LIFE_MS = 30 * 60_000;

type Secret = { url: string; key?: string; oauth?: OAuthData };

export type McpFailureCode =
  | "invalid_link" | "private_address" | "host_not_found" | "unreachable" | "not_mcp" | "sign_in_needed" | "key_wrong"
  | "login_failed" | "login_expired" | "login_not_supported" | "too_large" | "too_many" | "key_missing" | "disconnected" | "not_found" | "timeout";

export class McpFailure extends Error {
  constructor(readonly code: McpFailureCode, message: string) {
    super(message);
    this.name = "McpFailure";
  }
}

export type McpResult =
  | { ok: true; connection: McpConnectionView; tool_count: number }
  | { ok: true; connection: McpConnectionView; authorize_url: string }
  | { ok: false; code: McpFailureCode; reason: string };

export type McpInput = { name: string; url: string; auth: McpAuthKind; key?: string };

export type McpCallResult = { ok: boolean; text: string };

const NO_SECRET: McpSecretColumns = { secret_ciphertext: null, secret_iv: null, secret_tag: null, key_id: null };

export function parseLink(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new McpFailure("invalid_link", "This is not a valid link. It looks like https://shop.example.com/mcp");
  }
  if (url.protocol !== "https:") throw new McpFailure("invalid_link", "The link must start with https://");
  if (url.username !== "" || url.password !== "") throw new McpFailure("invalid_link", "Put the password in the Key field, not in the link.");
  url.hash = "";
  return url;
}

/** Text of a tool result; pictures and files are only named. */
export function resultText(result: CallToolResult): string {
  const parts = (Array.isArray(result.content) ? result.content : []).map((part): string => {
    if (part.type === "text") return part.text;
    if (part.type === "resource_link") return `[file: ${part.name}]`;
    if (part.type === "resource") return "text" in part.resource && typeof part.resource.text === "string" ? part.resource.text : "[file]";
    return `[${part.type}]`;
  });
  const text = parts.join("\n").trim();
  if (text !== "" || result.structuredContent === undefined) return text;
  return JSON.stringify(result.structuredContent);
}

/** What a request really ran into; the library hides it behind its own errors. */
type Seen = { blocked?: unknown; status?: number };

export class McpService {
  private readonly fetch: FetchLike;

  constructor(private readonly deps: { repo: McpRepository; vault: () => SecretVault; fetch?: FetchLike }) {
    this.fetch = deps.fetch ?? createGuardedFetch();
  }

  get repo(): McpRepository {
    return this.deps.repo;
  }

  /** Reads the tool list and saves the server; with "Browser login" the user logs in first. */
  async add(orgId: string, input: McpInput, returnUrl: string): Promise<McpResult> {
    return this.guarded(async () => {
      const url = parseLink(input.url);
      const known = await this.repo.list(orgId);
      for (const row of known) {
        if (row.status === "pending" && Date.now() - Date.parse(row.created_at) > PENDING_LIFE_MS) await this.repo.remove(orgId, row.id);
      }
      if (known.filter((row) => row.status !== "pending").length >= MAX_MCP_CONNECTIONS) {
        throw new McpFailure("too_many", `You can add up to ${MAX_MCP_CONNECTIONS} MCP servers. Remove one first.`);
      }
      const base = { org_id: orgId, created_by: orgId, name: input.name.trim(), host: url.hostname, auth: input.auth, settings: {} };
      const secret = this.secretFrom(url, input, returnUrl);
      if (input.auth !== "oauth") {
        const tools = await this.readTools(secret);
        const row = await this.repo.create({ ...base, ...this.seal(secret), status: "connected", tools, last_tested_at: new Date().toISOString() });
        return { ok: true, connection: toMcpView(row), tool_count: tools.length };
      }
      const row = await this.repo.create({ ...base, ...this.seal(secret), status: "pending", tools: [], last_tested_at: null });
      try {
        return await this.startLogin(row, secret);
      } catch (error) {
        await this.repo.remove(orgId, row.id).catch(() => undefined);
        throw error;
      }
    });
  }

  /** The return page of the browser login. */
  async finishLogin(orgId: string, answer: { state: string; code?: string; error?: string; iss?: string }): Promise<McpResult> {
    return this.guarded(async () => {
      const id = connectionOfState(answer.state);
      const row = id === null ? null : await this.repo.get(orgId, id);
      if (row === null || row.secret_ciphertext === null) throw new McpFailure("login_expired", "This login is no longer valid. Add the server again.");
      const secret = this.open(row);
      if (secret.oauth === undefined || !sameState(secret.oauth, answer.state)) {
        throw new McpFailure("login_expired", "This login is no longer valid. Start it again.");
      }
      // used once, also when it fails
      delete secret.oauth.state;
      delete secret.oauth.state_until;
      await this.save(row, secret);
      if (answer.code === undefined) {
        if (row.status === "pending") await this.repo.remove(orgId, row.id);
        throw new McpFailure("login_failed", answer.error === "access_denied" ? "The login was cancelled." : "The server did not accept the login.");
      }
      const provider = this.provider(row, secret, true);
      try {
        await auth(provider, {
          serverUrl: secret.url,
          authorizationCode: answer.code,
          ...(answer.iss === undefined ? {} : { iss: answer.iss }),
          fetchFn: this.fetch,
        });
      } catch {
        if (row.status === "pending") await this.repo.remove(orgId, row.id);
        throw new McpFailure("login_failed", "The login could not be finished. Try it again.");
      }
      delete secret.oauth.verifier;
      return this.connected(row, secret);
    });
  }

  /** "Refresh tools list". */
  async refresh(orgId: string, id: string): Promise<McpResult> {
    return this.guarded(async () => {
      const row = await this.needed(orgId, id);
      const secret = this.open(row);
      try {
        return await this.connected(row, secret);
      } catch (error) {
        await this.repo.update(orgId, id, { status: "failed", last_tested_at: new Date().toISOString() });
        throw error;
      }
    });
  }

  /** Same server only: the permissions belong to it. */
  async reconnect(orgId: string, id: string, input: Omit<McpInput, "name">, returnUrl: string): Promise<McpResult> {
    return this.guarded(async () => {
      const row = await this.needed(orgId, id);
      const url = parseLink(input.url);
      if (url.hostname !== row.host) throw new McpFailure("invalid_link", `Use a link of the same server: ${row.host}`);
      const secret = this.secretFrom(url, input, returnUrl);
      if (input.auth === "oauth") return this.startLogin({ ...row, auth: "oauth" }, secret);
      return this.connected({ ...row, auth: input.auth }, secret);
    });
  }

  async disconnect(orgId: string, id: string): Promise<McpConnectionView | null> {
    const row = await this.repo.update(orgId, id, { ...NO_SECRET, status: "disconnected" });
    return row === null ? null : toMcpView(row);
  }

  remove(orgId: string, id: string): Promise<boolean> {
    return this.repo.remove(orgId, id);
  }

  async setPermissions(orgId: string, id: string, changes: readonly { tool_name: string; setting: PermissionSetting }[]): Promise<McpConnectionRow | null> {
    const row = await this.repo.get(orgId, id);
    if (row === null) return null;
    const names = new Set(row.tools.map((tool) => tool.name));
    const settings = { ...row.settings };
    for (const { tool_name, setting } of changes) if (names.has(tool_name)) settings[tool_name] = setting;
    return this.repo.update(orgId, id, { settings });
  }

  /** One tool call. The caller has checked the permission and the approval. */
  async callTool(orgId: string, id: string, tool: string, args: Record<string, unknown>): Promise<McpCallResult> {
    let sent = false;
    try {
      const row = await this.needed(orgId, id);
      const secret = this.open(row);
      const result = await this.withClient(secret, this.authFor(row, secret), async (client) => {
        sent = true;
        return client.callTool({ name: tool, arguments: args }, { timeout: CALL_TIMEOUT_MS, maxTotalTimeout: CALL_TIMEOUT_MS });
      });
      const text = resultText(result as CallToolResult);
      return { ok: (result as CallToolResult).isError !== true, text: text || "The server gave no text back." };
    } catch (error) {
      const failure = toMcpFailure(error);
      if (failure.code === "sign_in_needed" || failure.code === "key_wrong") {
        await this.repo.update(orgId, id, { status: "failed" }).catch(() => undefined);
      }
      return {
        ok: false,
        text: sent && !["sign_in_needed", "key_wrong"].includes(failure.code)
          ? `${failure.message} It is not known whether the server did it; check before trying again.`
          : failure.message,
      };
    }
  }

  private async needed(orgId: string, id: string): Promise<McpConnectionRow> {
    const row = await this.repo.get(orgId, id);
    if (row === null) throw new McpFailure("not_found", "The connector was not found.");
    return row;
  }

  private secretFrom(url: URL, input: Omit<McpInput, "name">, returnUrl: string): Secret {
    if (input.auth === "key") {
      const key = input.key?.trim().replace(/^Bearer\s+/iu, "") ?? "";
      if (key === "" || /[^\x21-\x7e]/u.test(key)) throw new McpFailure("key_wrong", "Paste the key of the server without spaces.");
      return { url: url.href, key };
    }
    return input.auth === "oauth" ? { url: url.href, oauth: { redirect_url: returnUrl } } : { url: url.href };
  }

  private seal(secret: Secret): McpSecretColumns {
    const { ciphertext, iv, tag, key_id } = this.deps.vault().encrypt(JSON.stringify(secret));
    return { secret_ciphertext: ciphertext, secret_iv: iv, secret_tag: tag, key_id };
  }

  private open(row: McpConnectionRow): Secret {
    if (row.secret_ciphertext === null || row.secret_iv === null || row.secret_tag === null || row.key_id === null) {
      throw new McpFailure("disconnected", "This connector is disconnected. Connect it again.");
    }
    return JSON.parse(this.deps.vault().decrypt({ ciphertext: row.secret_ciphertext, iv: row.secret_iv, tag: row.secret_tag, key_id: row.key_id })) as Secret;
  }

  private async save(row: McpConnectionRow, secret: Secret): Promise<void> {
    await this.repo.update(row.org_id, row.id, this.seal(secret));
  }

  private provider(row: McpConnectionRow, secret: Secret, login: boolean): StoredOAuthProvider {
    return new StoredOAuthProvider(secret.oauth!, login, (oauth) => this.save(row, { ...secret, oauth }));
  }

  private authFor(row: McpConnectionRow, secret: Secret): AuthProvider | StoredOAuthProvider | undefined {
    if (secret.oauth !== undefined) return this.provider(row, secret, false);
    return secret.key === undefined ? undefined : { token: async () => secret.key };
  }

  private async startLogin(row: McpConnectionRow, secret: Secret): Promise<McpResult> {
    secret.oauth!.state = newState(row.id);
    secret.oauth!.state_until = Date.now() + LOGIN_LIFE_MS;
    const provider = this.provider(row, secret, true);
    let tools: McpTool[] | null = null;
    try {
      tools = await this.readTools(secret, provider);
    } catch (error) {
      if (provider.loginUrl === null) {
        if (error instanceof McpFailure && error.code !== "sign_in_needed" && error.code !== "not_mcp") throw error;
        throw new McpFailure("login_not_supported", "This server does not offer a browser login that dYna can use. Try a key.");
      }
    }
    // no login was asked for: the server is open
    if (tools !== null) return this.connected(row, secret, tools);
    const target = provider.loginUrl!;
    if (target.protocol !== "https:") throw new McpFailure("login_not_supported", "The login page of this server is not safe (no https).");
    // the old login is replaced, so the connector works again after the new one
    const saved = await this.repo.update(row.org_id, row.id, { ...this.seal(secret), auth: "oauth", ...(row.status === "pending" ? {} : { status: "failed" as const }) });
    return { ok: true, connection: toMcpView(saved ?? row), authorize_url: target.href };
  }

  private async connected(row: McpConnectionRow, secret: Secret, known?: McpTool[]): Promise<McpResult> {
    const tools = known ?? await this.readTools(secret, this.authFor(row, secret));
    const updated = await this.repo.update(row.org_id, row.id, {
      ...this.seal(secret),
      auth: row.auth,
      status: "connected",
      tools,
      settings: settingsAfterRefresh(row.tools, tools, row.settings),
      last_tested_at: new Date().toISOString(),
    });
    if (updated === null) throw new McpFailure("not_found", "The connector was not found.");
    return { ok: true, connection: toMcpView(updated), tool_count: tools.length };
  }

  private readTools(secret: Secret, provider?: AuthProvider | StoredOAuthProvider): Promise<McpTool[]> {
    const login = provider ?? (secret.key === undefined ? undefined : { token: async () => secret.key });
    return this.withClient(secret, login, async (client) => {
      const found: unknown[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 10; page += 1) {
        const list = await client.listTools(cursor === undefined ? {} : { cursor }, { timeout: CONNECT_TIMEOUT_MS });
        found.push(...list.tools);
        cursor = list.nextCursor;
        if (cursor === undefined) break;
      }
      return toStoredTools(found);
    });
  }

  /** Opens the connection (today's transport, then the newest protocol, then the old SSE one) and runs `work` once. */
  private async withClient<T>(secret: Secret, provider: AuthProvider | StoredOAuthProvider | undefined, work: (client: Client) => Promise<T>): Promise<T> {
    const seen: Seen = {};
    const watched: FetchLike = async (url, init) => {
      try {
        const response = await this.fetch(url, init);
        seen.status = response.status;
        return response;
      } catch (error) {
        if (error instanceof NetworkGuardError || error instanceof McpNetworkError) seen.blocked = error;
        throw error;
      }
    };
    const url = new URL(secret.url);
    const options = { fetch: watched, ...(provider === undefined ? {} : { authProvider: provider }) };
    const http = () => new StreamableHTTPClientTransport(url, options);
    const ways = [
      { transport: http, mode: "legacy" as const },
      { transport: http, mode: "auto" as const },
      { transport: () => new SSEClientTransport(url, options), mode: "legacy" as const },
    ];
    let first: unknown;
    for (const { transport, mode } of ways) {
      const client = new Client({ name: "dYna AI", version: "1.0.0" }, { versionNegotiation: { mode } });
      try {
        await client.connect(transport(), { timeout: CONNECT_TIMEOUT_MS });
      } catch (error) {
        await client.close().catch(() => undefined);
        first ??= error;
        if (seen.blocked !== undefined) throw seen.blocked;
        if (error instanceof UnauthorizedError || seen.status === 401 || seen.status === 403) {
          throw provider === undefined || provider instanceof StoredOAuthProvider
            ? new McpFailure("sign_in_needed", provider === undefined
              ? "This server needs a sign-in. Choose Key or Browser login."
              : "The login of this server is not valid any more. Log in again under Connectors.")
            : new McpFailure("key_wrong", "The server did not accept the key.");
        }
        // nothing answered at all: another way of talking does not help
        if (seen.status === undefined) throw first;
        continue;
      }
      try {
        return await work(client);
      } catch (error) {
        if (seen.blocked !== undefined) throw seen.blocked;
        if (error instanceof UnauthorizedError || seen.status === 401) throw new McpFailure(provider !== undefined && !(provider instanceof StoredOAuthProvider) ? "key_wrong" : "sign_in_needed", "The server did not accept the sign-in. Connect it again under Connectors.");
        throw error;
      } finally {
        await client.close().catch(() => undefined);
      }
    }
    throw new McpFailure("not_mcp", "No MCP server answered at this link. Check the link of the server.");
  }

  private async guarded(work: () => Promise<McpResult>): Promise<McpResult> {
    try {
      return await work();
    } catch (error) {
      const failure = toMcpFailure(error);
      return { ok: false, code: failure.code, reason: failure.message };
    }
  }
}

/** Any error as a plain reason without link, key or server text. */
export function toMcpFailure(error: unknown): McpFailure {
  if (error instanceof McpFailure) return error;
  if (error instanceof NetworkGuardError) return new McpFailure(error.code, error.message);
  if (error instanceof McpNetworkError) {
    return new McpFailure(error.code === "not_https" ? "invalid_link" : error.code === "too_large" ? "too_large" : "unreachable", error.message);
  }
  if (error instanceof ConnectorKeyError) return new McpFailure("key_missing", "The connector key is not set on the server.");
  if (error instanceof Error && /timed? ?out/iu.test(error.message)) return new McpFailure("timeout", "The server did not answer in time.");
  // an answer of the server to the call itself, for example wrong arguments
  if (error instanceof Error && error.name === "ProtocolError") {
    return new McpFailure("not_mcp", `The server refused the call: ${error.message.replace(/\s+/gu, " ").slice(0, 300)}`);
  }
  return new McpFailure("unreachable", "The server could not be reached.");
}
