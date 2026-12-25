// POST /api/auth/guest: start a guest session, with no sign-up.
//
// Creates a user with a sample profile and signs the browser in. Someone who
// is already signed in keeps their session; no second account is made.

import { issueToken, lookupToken, setSessionCookie, tokenFromRequest } from "@/lib/auth";
import { createGuest } from "@/lib/guest";
import { handle } from "@/lib/http";
import { publicProfile } from "@/lib/profile";

export const POST = handle(async (request: Request) => {
  const token = await tokenFromRequest(request);
  const current = token ? await lookupToken(token) : null;
  if (current) return Response.json({ user: publicProfile(current.user) });

  const guest = await createGuest();
  await setSessionCookie(await issueToken(guest.id, "session"));
  return Response.json({ user: publicProfile(guest) }, { status: 201 });
});
