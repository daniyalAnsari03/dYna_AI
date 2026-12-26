import { z } from "zod";
import { getDefaultModel } from "@openai/agents";

const DEFAULT_PORT = 4000;
const DEFAULT_CORS_ORIGIN = "http://localhost:3000";

/** Hard limits for the Part C team engine. */
export const TEAM_SUBTASK_CONCURRENCY = 3;
export const DEFAULT_SUBTASK_TIMEOUT_MS = 120_000;

/** API modes accepted by the SDK's `setOpenAIAPI`. */
export const OPENAI_API_MODES = ["responses", "chat_completions"] as const;
export type OpenAIApiMode = (typeof OPENAI_API_MODES)[number];

/**
 * The Python backend's openai-agents SDK uses the Responses API by default
 * (`_use_responses_by_default = True` in the installed SDK), so ts-service
 * follows the same default unless OPENAI_API_MODE overrides it.
 */
export const DEFAULT_OPENAI_API_MODE: OpenAIApiMode = "responses";

/**
 * Mirrors the Python backend's `_clean_value`: trim whitespace, strip one pair
 * of surrounding quotes, and treat a blank result as absent.
 */
export function cleanEnvValue(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  let cleaned = value.trim();
  if (
    cleaned.length >= 2 &&
    cleaned[0] === cleaned[cleaned.length - 1] &&
    (cleaned[0] === "'" || cleaned[0] === '"')
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

/** Optional string env var: trimmed, quote-stripped, blank -> undefined. */
const optionalCleanedString = z
  .string()
  .optional()
  .transform((value) => cleanEnvValue(value))
  .pipe(z.string().min(1).optional());

const environmentSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(DEFAULT_PORT),
  SUPABASE_URL: z
    .url()
    .transform((value) => value.replace(/\/+$/, "")),
  SUPABASE_SERVICE_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: optionalCleanedString,
  OPENAI_BASE_URL: optionalCleanedString,
  OPENAI_MODEL: optionalCleanedString,
  TAVILY_API_KEY: optionalCleanedString,
  SUPABASE_STORAGE_BUCKET: optionalCleanedString,
  BREVO_SMTP_LOGIN: optionalCleanedString,
  BREVO_SMTP_KEY: optionalCleanedString,
  EMAIL_FROM_ADDRESS: optionalCleanedString,
  DB_CONNECTOR_KEY: optionalCleanedString,
  PUSH_PUBLIC_KEY: optionalCleanedString,
  PUSH_PRIVATE_KEY: optionalCleanedString,
  OPENAI_API_MODE: z
    .string()
    .optional()
    .transform((value) => cleanEnvValue(value) ?? DEFAULT_OPENAI_API_MODE)
    .pipe(z.enum(OPENAI_API_MODES)),
  CORS_ORIGINS: z
    .string()
    .default(DEFAULT_CORS_ORIGIN)
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .pipe(z.array(z.url()).min(1)),
  ENGINE_MAX_TURNS: z.coerce.number().int().min(1).max(200).optional(),
  ENABLE_TEAM_ENGINE: z
    .string()
    .optional()
    .transform((value) => cleanEnvValue(value)?.toLowerCase() === "true")
    .pipe(z.boolean()),
  MARKETPLACE_ENABLED: z
    .string()
    .optional()
    .transform((value) => cleanEnvValue(value)?.toLowerCase() === "true")
    .pipe(z.boolean()),
  ENGINE_SUBTASK_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1)
    .optional(),
  VERCEL: z.string().optional(),
});

export type AppConfig = {
  port: number;
  supabaseUrl: string;
  corsOrigins: string[];
  /** Optional; the db client throws only when it is first used. */
  supabaseServiceKey?: string;
  openaiApiKey?: string;
  /** OPENAI_BASE_URL, if the backend should talk to a compatible gateway. */
  openaiBaseUrl?: string;
  /** Defaults to the model the @openai/agents SDK uses by default. */
  openaiModel: string;
  /**
   * TAVILY_API_KEY; optional. Missing only disables live web search (the
   * tool returns a clear "not configured" result), never startup.
   */
  tavilyApiKey?: string;
  /** OPENAI_API_MODE; defaults to "responses" like the Python backend. */
  openaiApiMode: OpenAIApiMode;
  /** ENGINE_MAX_TURNS; the engine falls back to its own default. */
  engineMaxTurns?: number;
  /**
   * SUPABASE_STORAGE_BUCKET; the private bucket name for task outputs.
   * Defaults to "task-outputs" (created by the existing migration).
   */
  storageBucket?: string;
  /** Brevo SMTP login; missing only disables sending (never startup). */
  brevoSmtpLogin?: string;
  /** Brevo SMTP key; missing only disables sending (never startup). */
  brevoSmtpKey?: string;
  /** From address for outbound mail; missing only disables sending. */
  emailFromAddress?: string;
  /**
   * DB_CONNECTOR_KEY: 32-byte key (64 hex or base64) that encrypts the
   * users' database connection strings. Missing only disables connectors.
   */
  dbConnectorKey?: string;
  /** PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY for notifications; missing only means that nothing rings. */
  push?: { publicKey: string; privateKey: string };
  /**
   * ENABLE_TEAM_ENGINE; false (default) keeps the single-Manager flow and
   * never creates the model-backed team planner.
   */
  enableTeamEngine?: boolean;
  /** ENGINE_SUBTASK_TIMEOUT_MS; defaults to DEFAULT_SUBTASK_TIMEOUT_MS. */
  subtaskTimeoutMs?: number;
  /**
   * MARKETPLACE_ENABLED; false (default) pauses the marketplace: the planner
   * never sees marketplace agents and the /marketplace routes refuse. Code,
   * tables and seed data stay; "true" restores everything.
   */
  marketplaceEnabled?: boolean;
  /** VERCEL=1, set by Vercel itself: requests do not share memory (specs/vercel-only.md). */
  vercel?: true;
};

type EnvironmentInput = Record<string, string | undefined>;

/**
 * Reads and validates the service configuration. Throws one clear error that
 * names the offending variables (never their values) so startup fails fast.
 */
export function loadConfig(
  environment: EnvironmentInput = process.env,
): AppConfig {
  const result = environmentSchema.safeParse(environment);

  if (!result.success) {
    const names = [
      ...new Set(
        result.error.issues.map((issue) => {
          const path = issue.path.map((segment) => String(segment)).join(".");
          return path.length > 0 ? path : "(environment)";
        }),
      ),
    ];
    throw new Error(
      `Invalid environment configuration. Missing or invalid variables: ${names.join(", ")}`,
    );
  }

  return {
    port: result.data.PORT,
    supabaseUrl: result.data.SUPABASE_URL,
    corsOrigins: result.data.CORS_ORIGINS,
    supabaseServiceKey: result.data.SUPABASE_SERVICE_KEY,
    openaiApiKey: result.data.OPENAI_API_KEY,
    openaiBaseUrl: result.data.OPENAI_BASE_URL,
    openaiModel: result.data.OPENAI_MODEL ?? getDefaultModel(),
    tavilyApiKey: result.data.TAVILY_API_KEY,
    openaiApiMode: result.data.OPENAI_API_MODE,
    engineMaxTurns: result.data.ENGINE_MAX_TURNS,
    storageBucket: result.data.SUPABASE_STORAGE_BUCKET,
    brevoSmtpLogin: result.data.BREVO_SMTP_LOGIN,
    brevoSmtpKey: result.data.BREVO_SMTP_KEY,
    emailFromAddress: result.data.EMAIL_FROM_ADDRESS,
    dbConnectorKey: result.data.DB_CONNECTOR_KEY,
    ...(result.data.PUSH_PUBLIC_KEY !== undefined && result.data.PUSH_PRIVATE_KEY !== undefined
      ? { push: { publicKey: result.data.PUSH_PUBLIC_KEY, privateKey: result.data.PUSH_PRIVATE_KEY } } : {}),
    enableTeamEngine: result.data.ENABLE_TEAM_ENGINE,
    subtaskTimeoutMs: result.data.ENGINE_SUBTASK_TIMEOUT_MS,
    marketplaceEnabled: result.data.MARKETPLACE_ENABLED,
    ...(result.data.VERCEL === "1" ? { vercel: true as const } : {}),
  };
}
