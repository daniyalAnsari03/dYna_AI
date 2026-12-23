import type {
  FastifyReply,
  preHandlerAsyncHookHandler,
} from "fastify";
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";

export type AuthenticatedUser = {
  id: string;
  email: string | null;
  /** the name from a Google or GitHub login; only for display */
  name?: string;
};

/** The key lookup used by `jwtVerify`. Tests inject a local JWKS here. */
export type KeyResolver = JWTVerifyGetKey;

export type AuthOptions = {
  /** Supabase project URL, without a trailing slash. */
  supabaseUrl: string;
  /** Overrides the remote JWKS resolver (used by the tests). */
  keyResolver?: KeyResolver;
};

export type RemoteJwkSet = ReturnType<typeof createRemoteJWKSet>;

/** The sign-in behind a request; times are seconds, from the sign-in service. */
export type SignIn = {
  /** stays the same while the session is refreshed, new for every sign-in */
  session?: string;
  issuedAt: number;
  /** when the user last proved who they are */
  signedInAt?: number;
};

declare module "fastify" {
  interface FastifyRequest {
    user: AuthenticatedUser | null;
    signIn: SignIn | null;
  }

  interface FastifyContextConfig {
    /** Routes marked public skip the default authentication hook. */
    public?: boolean;
  }
}

const AUDIENCE = "authenticated";
const ALGORITHM = "ES256";
const JWKS_TIMEOUT_MS = 10_000;
const WARM_UP_ATTEMPTS = 2;
const WARM_UP_RETRY_DELAY_MS = 250;

/** `<SUPABASE_URL>/auth/v1/.well-known/jwks.json` */
export function jwksUrl(supabaseUrl: string): URL {
  return new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`);
}

/** The issuer claim Supabase puts on every access token. */
export function issuerFor(supabaseUrl: string): string {
  return `${supabaseUrl}/auth/v1`;
}

/**
 * Creates the remote JWKS resolver shared by startup warm-up and request
 * verification, so the warmed keys are the ones requests use.
 */
export function createRemoteKeyResolver(supabaseUrl: string): RemoteJwkSet {
  return createRemoteJWKSet(jwksUrl(supabaseUrl), {
    timeoutDuration: JWKS_TIMEOUT_MS,
  });
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

/**
 * Prefetches the JWKS with one retry. Never throws: startup continues when the
 * key set cannot be fetched and the first authenticated request retries.
 */
export async function warmUpRemoteJwks(
  resolver: RemoteJwkSet,
): Promise<boolean> {
  for (let attempt = 1; attempt <= WARM_UP_ATTEMPTS; attempt += 1) {
    try {
      await resolver.reload();
      return true;
    } catch {
      if (attempt < WARM_UP_ATTEMPTS) {
        await delay(WARM_UP_RETRY_DELAY_MS);
      }
    }
  }
  return false;
}

function readBearerToken(authorization: string | undefined): string | null {
  if (!authorization) return null;
  const separator = authorization.indexOf(" ");
  if (separator === -1) return null;
  const scheme = authorization.slice(0, separator);
  const token = authorization.slice(separator + 1).trim();
  if (scheme.toLowerCase() !== "bearer" || token.length === 0) return null;
  return token;
}

function readSignIn(payload: JWTPayload): SignIn {
  const times = (Array.isArray(payload.amr) ? payload.amr : [])
    .map((entry: unknown) => (entry as { timestamp?: unknown } | null)?.timestamp)
    .filter((time): time is number => typeof time === "number");
  return {
    ...(typeof payload.session_id === "string" && payload.session_id.length > 0 ? { session: payload.session_id } : {}),
    issuedAt: payload.iat ?? 0,
    ...(times.length === 0 ? {} : { signedInAt: Math.max(...times) }),
  };
}

function readName(payload: JWTPayload): string | undefined {
  const data = payload.user_metadata as { full_name?: unknown; name?: unknown } | null | undefined;
  return [data?.full_name, data?.name].find((name): name is string => typeof name === "string" && name.trim() !== "");
}

function reject(reply: FastifyReply): void {
  void reply.code(401).send({ error: "unauthorized" });
}

/**
 * Builds the auth preHandler. It reads `Authorization: Bearer <token>`,
 * verifies the Supabase access token against the project JWKS and sets
 * `request.user`. Every failure is an opaque 401.
 */
export function requireUser(
  options: AuthOptions,
): preHandlerAsyncHookHandler {
  const issuer = issuerFor(options.supabaseUrl);
  const getKey =
    options.keyResolver ?? createRemoteKeyResolver(options.supabaseUrl);

  return async (request, reply) => {
    // CORS preflight requests never carry credentials.
    if (request.method === "OPTIONS") return;

    const token = readBearerToken(request.headers.authorization);
    if (token === null) {
      reject(reply);
      return;
    }

    try {
      const { payload } = await jwtVerify(token, getKey, {
        algorithms: [ALGORITHM],
        issuer,
        audience: AUDIENCE,
        requiredClaims: ["exp", "iss", "aud", "sub"],
      });

      const subject = payload.sub;
      if (typeof subject !== "string" || subject.trim().length === 0) {
        reject(reply);
        return;
      }

      const email =
        typeof payload.email === "string" && payload.email.length > 0
          ? payload.email
          : null;

      const name = readName(payload);
      request.user = { id: subject.trim(), email, ...(name === undefined ? {} : { name }) };
      request.signIn = readSignIn(payload);
    } catch {
      // Never surface why verification failed: expired, wrong issuer,
      // wrong audience and a bad signature are all the same to the caller.
      reject(reply);
    }
  };
}
