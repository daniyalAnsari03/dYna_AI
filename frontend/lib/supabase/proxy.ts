import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { RETURN_COOKIE, RETURN_SECONDS, returnPath } from "@/lib/returnPath";

/** Pages that require a signed-in user. */
const PROTECTED_PREFIXES = [
  "/new",
  "/history",
  "/run",
  "/result",
  "/employees",
  "/marketplace",
  "/workflows",
  "/automations",
  "/approvals",
  "/connectors",
  "/workspace",
  "/analytics",
  "/costs",
  "/settings",
  "/business",
  "/join",
];
/** Pages a signed-in user should not see again. */
const GUEST_ONLY_PATHS = ["/login"];

const CACHE_HEADERS = ["cache-control", "expires", "pragma"];

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isGuestOnly(pathname: string): boolean {
  return GUEST_ONLY_PATHS.includes(pathname);
}

/**
 * Copies the refreshed session cookies (and the cache headers that stop a
 * shared cache from storing them) onto a response other than the one the
 * Supabase client wrote to.
 */
function carrySession(source: NextResponse, target: NextResponse): NextResponse {
  source.cookies.getAll().forEach((cookie) => target.cookies.set(cookie));
  CACHE_HEADERS.forEach((name) => {
    const value = source.headers.get(name);
    if (value !== null) target.headers.set(name, value);
  });
  return target;
}

/**
 * Refreshes the Supabase session on every matched request and enforces route
 * protection. Runs from `proxy.ts` (Next.js 16 renamed middleware to proxy).
 */
export async function updateSession(
  request: NextRequest,
): Promise<NextResponse> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  // Auth is optional in development: without configuration nothing is
  // protected and the login page explains that auth is not set up.
  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // getClaims() revalidates the access token; getSession() only reads the
  // cookie and must not be trusted on the server.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname } = request.nextUrl;

  if (!signedIn && isProtected(pathname)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.search = "";
    const toLogin = carrySession(response, NextResponse.redirect(redirectUrl));
    // An invite link must open again after the login, whichever way it goes.
    // Only a page the person opened counts, not one Next.js loads ahead.
    const opened = (request.headers.get("sec-fetch-dest") ?? "document") === "document";
    const back = opened ? returnPath(pathname) : null;
    if (back !== null) {
      toLogin.cookies.set(RETURN_COOKIE, back, {
        httpOnly: true,
        sameSite: "lax",
        secure: request.nextUrl.protocol === "https:",
        path: "/",
        maxAge: RETURN_SECONDS,
      });
    }
    return toLogin;
  }

  // every login ends on /new or /login; the page asked for before it is next
  if (signedIn && (isGuestOnly(pathname) || pathname === "/new")) {
    const back = returnPath(request.cookies.get(RETURN_COOKIE)?.value);
    if (back !== null || isGuestOnly(pathname)) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = back ?? "/new";
      redirectUrl.search = "";
      const onward = carrySession(response, NextResponse.redirect(redirectUrl));
      if (back !== null) onward.cookies.delete(RETURN_COOKIE);
      return onward;
    }
  }
  if (signedIn && request.cookies.has(RETURN_COOKIE)) response.cookies.delete(RETURN_COOKIE);

  // Must be the response the Supabase client wrote cookies to, otherwise the
  // refreshed session is dropped and the user is signed out.
  return response;
}
