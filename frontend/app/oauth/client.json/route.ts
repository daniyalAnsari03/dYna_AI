import type { NextRequest } from "next/server";

/**
 * Who dYna is, for the login of an own MCP server that takes no registration.
 * That server reads this page without an account, and its address is dYna's
 * client id, so both must use the address the app is opened with.
 */
export function GET(request: NextRequest): Response {
  const origin = request.nextUrl.origin;
  return Response.json({
    client_id: `${origin}/oauth/client.json`,
    client_name: "dYna AI",
    client_uri: origin,
    redirect_uris: [`${origin}/connectors/callback`],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });
}
