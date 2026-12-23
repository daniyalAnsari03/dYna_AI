import { randomBytes, timingSafeEqual } from "node:crypto";
import type {
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from "@modelcontextprotocol/client";

/** "Browser login": what has to be kept between the start, the return page and later calls. */
export type OAuthData = {
  redirect_url: string;
  state?: string;
  state_until?: number;
  verifier?: string;
  client?: StoredOAuthClientInformation;
  tokens?: StoredOAuthTokens;
  discovery?: OAuthDiscoveryState;
};

/** Served by the frontend (app/oauth/client.json). */
export const CLIENT_PAGE = "/oauth/client.json";

export const LOGIN_LIFE_MS = 10 * 60_000;

/** The state carries the id of the connection, so the return page needs nothing else. */
export function newState(connectionId: string): string {
  return `${connectionId}.${randomBytes(32).toString("base64url")}`;
}

export function connectionOfState(state: string): string | null {
  const id = state.split(".")[0] ?? "";
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(id) ? id : null;
}

export function sameState(data: OAuthData, state: string, now = Date.now()): boolean {
  if (data.state === undefined || data.state_until === undefined || now > data.state_until) return false;
  const a = Buffer.from(data.state);
  const b = Buffer.from(state);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class StoredOAuthProvider implements OAuthClientProvider {
  /** Set when the server wants the user to log in. */
  loginUrl: URL | null = null;

  /** `login` false: a call in the chat. It may renew the login but never start a new one. */
  constructor(readonly data: OAuthData, private readonly login: boolean, private readonly onSave: (data: OAuthData) => Promise<void>) {}

  get redirectUrl(): string {
    return this.data.redirect_url;
  }

  /**
   * For login servers that take no registration: they read who dYna is from this
   * page of the app (Client ID Metadata Document). Only an https address counts.
   */
  get clientMetadataUrl(): string {
    const back = new URL(this.data.redirect_url);
    return back.protocol === "https:" ? new URL(CLIENT_PAGE, back).href : "";
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "dYna AI",
      redirect_uris: [this.data.redirect_url],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  state(): string {
    return this.data.state ?? "";
  }

  clientInformation(): StoredOAuthClientInformation | undefined {
    return this.data.client;
  }

  async saveClientInformation(client: StoredOAuthClientInformation): Promise<void> {
    this.data.client = client;
    await this.onSave(this.data);
  }

  tokens(): StoredOAuthTokens | undefined {
    return this.data.tokens;
  }

  async saveTokens(tokens: StoredOAuthTokens): Promise<void> {
    this.data.tokens = tokens;
    await this.onSave(this.data);
  }

  async saveCodeVerifier(verifier: string): Promise<void> {
    if (!this.login) return;
    this.data.verifier = verifier;
    await this.onSave(this.data);
  }

  codeVerifier(): string {
    if (this.data.verifier === undefined) throw new Error("no login was started");
    return this.data.verifier;
  }

  async saveDiscoveryState(state: OAuthDiscoveryState): Promise<void> {
    this.data.discovery = state;
    await this.onSave(this.data);
  }

  discoveryState(): OAuthDiscoveryState | undefined {
    return this.data.discovery;
  }

  redirectToAuthorization(url: URL): void {
    this.loginUrl = url;
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): Promise<void> {
    if (scope === "all" || scope === "client") delete this.data.client;
    if (scope === "all" || scope === "tokens") delete this.data.tokens;
    if (scope === "all" || scope === "verifier") delete this.data.verifier;
    if (scope === "all" || scope === "discovery") delete this.data.discovery;
    await this.onSave(this.data);
  }
}
