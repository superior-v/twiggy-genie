// POST /api/auth/logout: end the session on the server and in the browser.
// For a guest this also deletes the guest account and everything it made.

import { clearSessionCookie, lookupToken, revokeToken, tokenFromRequest } from "@/lib/auth";
import { deleteGuest } from "@/lib/guest";
import { handle } from "@/lib/http";

export const POST = handle(async (request: Request) => {
  const token = await tokenFromRequest(request);
  if (token) {
    const session = await lookupToken(token);
    await revokeToken(token); // the token stops working even if someone copied it
    if (session) await deleteGuest(session.user); // does nothing for a real account
  }
  await clearSessionCookie();
  return Response.json({ ok: true });
});
