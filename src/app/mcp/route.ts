// POST /mcp: the Twiggy MCP server over Streamable HTTP.
//
// Every request must carry "Authorization: Bearer <token>". The token decides
// which user the tools act for; there is no way to act for anyone else.

import {
  createMcpHandler,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  type AuthInfo,
} from "@modelcontextprotocol/server";

import { lookupToken, type User } from "@/lib/auth";
import { buildTwiggyServer } from "@/mcp/server";

// Step 1: who is calling? The SDK's bearer gate extracts the token and answers
// 401 with a WWW-Authenticate challenge by itself; we supply the lookup.
const gate = requireBearerAuth({
  verifier: {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const found = await lookupToken(token);
      if (!found) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Unknown or expired token.");
      }
      return {
        token,
        clientId: found.user.id,
        scopes: [],
        expiresAt: Math.floor(found.expiresAt.getTime() / 1000),
        extra: { user: found.user }, // handed to the server factory below
      };
    },
  },
});

// Step 2: build a server for that user and let the SDK speak the protocol.
// A fresh server per request means no session state, which suits serverless.
const handler = createMcpHandler((context) => {
  const user = context.authInfo?.extra?.user as User | undefined;
  if (!user) throw new Error("The MCP handler was reached without an authenticated user.");
  return buildTwiggyServer(user);
});

// Browser-based MCP clients (such as MCP Inspector's direct mode) need CORS.
// Any origin is safe here because /mcp never reads cookies, only the Bearer token.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate",
};

function withCors(response: Response): Response {
  const copy = new Response(response.body, response);
  for (const [name, value] of Object.entries(CORS_HEADERS)) copy.headers.set(name, value);
  return copy;
}

export async function POST(request: Request): Promise<Response> {
  const auth = await gate(request);
  if (auth instanceof Response) return withCors(auth); // 401: no token, or not a valid one
  return withCors(await handler.fetch(request, { authInfo: auth }));
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

// This server keeps no sessions and opens no server-to-client stream, so the
// protocol's answer to GET (open a stream) and DELETE (end a session) is 405.
// Older MCP clients try GET once after connecting and carry on when they see it.
function methodNotAllowed(): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Send MCP requests with POST." }, id: null },
    { status: 405, headers: { ...CORS_HEADERS, Allow: "POST, OPTIONS" } },
  );
}

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
