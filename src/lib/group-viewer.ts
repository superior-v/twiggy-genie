// Who is looking at a group order: possibly a signed-in user (the host), and
// possibly a friend's browser key. A group order link works without an account.

import { tokenFromRequest, userForToken } from "./auth";

export async function viewerOf(request: Request) {
  const token = await tokenFromRequest(request);
  const key = request.headers.get("x-guest-key")?.trim() ?? "";
  return {
    user: token ? await userForToken(token) : null,
    guestKey: /^[A-Za-z0-9_-]{16,64}$/.test(key) ? key : null,
  };
}
