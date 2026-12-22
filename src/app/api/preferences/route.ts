// GET /api/preferences: what the signed-in user's past orders say about them
// (their usual, last order, favourites). Worked out from the orders, not stored.

import { requireUser } from "@/lib/auth";
import { getHabits } from "@/lib/habits";
import { handle } from "@/lib/http";

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json(await getHabits(user));
});
