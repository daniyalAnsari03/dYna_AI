import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../config.js";

export type { SupabaseClient };

/**
 * Builds the service-role Supabase client for the engine. The service key is
 * read from the config (it lives only in ts-service/.env) and must never be
 * passed to any other module than this db client.
 *
 * Construction is deferred to first use: a missing SUPABASE_SERVICE_KEY does
 * not crash the server on startup — this function throws a clear error when
 * it is first called without the key.
 */
export function createServiceClient(config: AppConfig): SupabaseClient {
  const serviceKey = config.supabaseServiceKey;
  if (serviceKey === undefined) {
    throw new Error(
      "SUPABASE_SERVICE_KEY is not configured: set it in ts-service/.env before using the engine db layer.",
    );
  }

  return createClient(config.supabaseUrl, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
