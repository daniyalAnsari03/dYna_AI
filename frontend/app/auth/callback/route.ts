import { NextResponse, type NextRequest } from "next/server";
import { backToApp, belongsToApp, goOn, needsPage } from "@/lib/appReturn";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const HTML = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };

/**
 * OAuth / email-confirmation return path: exchanges the `code` for a session
 * (the PKCE verifier lives in a cookie) and sends the user to the app.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const requestedNext = searchParams.get("next");
  const next =
    requestedNext && requestedNext.startsWith("/") ? requestedNext : "/new";

  // Behind a proxy `origin` may be the internal address; prefer the host and
  // protocol the browser actually used.
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  const baseUrl = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : origin;

  const userAgent = request.headers.get("user-agent");
  const marked = searchParams.get("app") === "1";
  if ((code || marked) && belongsToApp(userAgent, request.cookies.getAll().map(({ name }) => name), marked)) {
    return new NextResponse(backToApp(baseUrl, code), { headers: HTML });
  }

  if (code) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        // "//" would be another site
        if (needsPage(userAgent)) return new NextResponse(goOn(next.replace(/^\/+/, "/")), { headers: HTML });
        return NextResponse.redirect(`${baseUrl}${next}`);
      }
      // only the kind of the problem, nothing of the person
      console.warn("login return: not finished", error.code ?? error.name);
    }
  }

  if (!code) console.warn("login return: came without a code", searchParams.get("error_code") ?? searchParams.get("error") ?? "and without a reason");
  return NextResponse.redirect(`${baseUrl}/login`);
}
