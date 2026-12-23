// GET /api/suggestions: a few dishes that suit the time of day in India right
// now and that the signed-in user can order (city, diet, allergens, budget).

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { getSuggestions } from "@/lib/suggestions";

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json(await getSuggestions(user));
});
