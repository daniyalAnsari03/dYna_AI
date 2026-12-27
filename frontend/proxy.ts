import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16 renamed the middleware file convention to `proxy` (nodejs
// runtime); the session refresh itself lives in lib/supabase/proxy.ts.
/** The login page of an own MCP server sends the user back to this page. */
const MCP_RETURN = "/connectors/callback";
const MCP_PARAMS = ["code", "state", "error", "iss"];

/**
 * The account login (Supabase) reads "code" and "error" from any address and
 * would take them for its own. So on the return page of an own MCP server
 * they get their own names before the page opens.
 */
function mcpReturn(request: NextRequest): NextResponse | null {
  const from = request.nextUrl;
  if (from.pathname !== MCP_RETURN) return null;
  if (![...from.searchParams.keys()].some((name) => !name.startsWith("mcp_"))) return null;
  const to = new URL(MCP_RETURN, from);
  for (const name of MCP_PARAMS) {
    const value = from.searchParams.get(name) ?? from.searchParams.get(`mcp_${name}`);
    if (value !== null) to.searchParams.set(`mcp_${name}`, value);
  }
  return NextResponse.redirect(to);
}

export function proxy(request: NextRequest) {
  const back = mcpReturn(request);
  if (back !== null) return back;
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|business-sw.js|\\.well-known/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|woff2?|webmanifest|apk)$).*)",
  ],
};
