// POST /api/tokens: create an API token for the signed-in user.
//
// Paste the token into an MCP client (Claude Desktop, Cursor, MCP Inspector)
// as a Bearer token. It is shown once and cannot be read back later.

import { issueToken, requireUser, TOKEN_LIFETIME_DAYS } from "@/lib/auth";
import { handle } from "@/lib/http";

export const POST = handle(async (request: Request) => {
  const user = await requireUser(request);
  const token = await issueToken(user.id, "mcp");
  return Response.json({ token, expires_in_days: TOKEN_LIFETIME_DAYS.mcp }, { status: 201 });
});
