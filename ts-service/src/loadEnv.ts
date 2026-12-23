import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

/** Counts only: the loader never exposes names or values of the file. */
export type EnvLoadResult = {
  /** Keys found in the file and written to the environment. */
  loaded: number;
  /** Keys that replaced a value already present in the environment. */
  overridden: number;
};

/**
 * Loads a dotenv-style file and lets the file WIN over values that already
 * exist in `env` (matching the Python backend's local behaviour).
 *
 * In production (Railway etc.) there is no `.env` file, so this is a no-op and
 * the platform-provided variables are used unchanged.
 *
 * Uses Node's built-in `util.parseEnv` (available since Node 22.9): it handles
 * `#` comments, blank lines, `export` prefixes, surrounding quotes and
 * `KEY=value` pairs.
 */
export function loadEnvFile(
  path = ".env",
  env: NodeJS.ProcessEnv = process.env,
): EnvLoadResult {
  if (!existsSync(path)) {
    return { loaded: 0, overridden: 0 };
  }

  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch {
    // Deliberately does not include the file's content or any value.
    throw new Error(`Unable to read the environment file at "${path}".`);
  }

  let parsed: NodeJS.Dict<string>;
  try {
    parsed = parseEnv(content);
  } catch {
    throw new Error(`Unable to parse the environment file at "${path}".`);
  }

  let loaded = 0;
  let overridden = 0;

  for (const key of Object.keys(parsed)) {
    const value = parsed[key];
    if (value === undefined) {
      continue;
    }
    loaded += 1;
    if (env[key] !== undefined) {
      overridden += 1;
    }
    env[key] = value;
  }

  return { loaded, overridden };
}
