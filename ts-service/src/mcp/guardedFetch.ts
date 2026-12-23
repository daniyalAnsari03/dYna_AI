import { request } from "node:https";
import { Readable, Transform } from "node:stream";
import { resolveSafeAddress, type Resolver } from "../connectors/networkGuard.js";

/**
 * fetch for servers that a user added. Only https; the host is resolved and
 * checked on every request and the socket goes to exactly that address, so a
 * name cannot point to an internal address between check and use.
 */

export const MAX_RESPONSE_BYTES = 5_000_000;
const MAX_REDIRECTS = 3;
const IDLE_TIMEOUT_MS = 60_000;

export class McpNetworkError extends Error {
  constructor(readonly code: "not_https" | "too_large" | "unreachable", message: string) {
    super(message);
    this.name = "McpNetworkError";
  }
}

export type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;

function once(url: URL, init: RequestInit, resolver?: Resolver): Promise<Response> {
  if (url.protocol !== "https:") {
    return Promise.reject(new McpNetworkError("not_https", "The link must start with https://."));
  }
  const host = url.hostname.replace(/^\[|\]$/gu, "");
  return resolveSafeAddress(host, resolver).then(({ address, family }) => new Promise<Response>((resolve, reject) => {
    const headers = Object.fromEntries(new Headers(init.headers));
    delete headers.host;
    headers["accept-encoding"] = "identity";
    const body = init.body === undefined || init.body === null ? undefined
      : typeof init.body === "string" ? init.body
        : init.body instanceof URLSearchParams ? init.body.toString()
          : null;
    if (body === null) {
      reject(new McpNetworkError("unreachable", "Unsupported request body."));
      return;
    }
    if (init.body instanceof URLSearchParams) headers["content-type"] ??= "application/x-www-form-urlencoded";
    if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));
    const req = request(url, {
      method: init.method ?? "GET",
      headers,
      signal: init.signal ?? undefined,
      agent: false,
      lookup: (_name, options, done) => {
        if ((options as { all?: boolean }).all === true) (done as unknown as (e: null, a: unknown) => void)(null, [{ address, family }]);
        else done(null, address, family);
      },
    }, (res) => {
      const status = res.statusCode ?? 502;
      const answer = new Headers();
      for (const [name, value] of Object.entries(res.headers)) {
        for (const item of Array.isArray(value) ? value : [value]) if (item !== undefined) answer.append(name, item);
      }
      if ([101, 204, 205, 304].includes(status)) {
        res.resume();
        resolve(new Response(null, { status: status === 101 ? 502 : status, headers: answer }));
        return;
      }
      let size = 0;
      const limited = new Transform({
        transform(chunk: Buffer, _encoding, next) {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) next(new McpNetworkError("too_large", "The answer of the server is too large."));
          else next(null, chunk);
        },
      });
      res.on("error", (error) => limited.destroy(error));
      limited.on("close", () => res.destroy());
      // the reader of the stream gets the error; without a reader it must not stop the process
      limited.on("error", () => undefined);
      res.pipe(limited);
      resolve(new Response(Readable.toWeb(limited) as ReadableStream, { status, headers: answer }));
    });
    req.setTimeout(IDLE_TIMEOUT_MS, () => req.destroy(new McpNetworkError("unreachable", "The server did not answer in time.")));
    req.on("error", (error) => reject(error));
    req.end(body);
  }));
}

export function createGuardedFetch(resolver?: Resolver): FetchLike {
  return async (input, init = {}) => {
    let url = new URL(input);
    let current = init;
    for (let hop = 0; ; hop += 1) {
      const response = await once(url, current, resolver);
      const target = response.headers.get("location");
      if (![301, 302, 303, 307, 308].includes(response.status) || target === null || init.redirect === "manual") return response;
      const method = (current.method ?? "GET").toUpperCase();
      await response.body?.cancel().catch(() => undefined);
      if (init.redirect === "error" || hop >= MAX_REDIRECTS || method !== "GET") {
        throw new McpNetworkError("unreachable", "The server sent the request to another address.");
      }
      const next = new URL(target, url);
      if (next.origin !== url.origin) {
        const headers = new Headers(current.headers);
        headers.delete("authorization");
        headers.delete("cookie");
        current = { ...current, headers };
      }
      url = next;
    }
  };
}
