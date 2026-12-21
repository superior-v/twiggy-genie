// POST /api/auth/logout: end the session on the server and in the browser.

import { clearSessionCookie, revokeToken, tokenFromRequest } from "@/lib/auth";
import { handle } from "@/lib/http";

export const POST = handle(async (request: Request) => {
  const token = await tokenFromRequest(request);
  if (token) await revokeToken(token); // the token stops working even if someone copied it
  await clearSessionCookie();
  return Response.json({ ok: true });
});
