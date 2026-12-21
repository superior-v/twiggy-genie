// GET /api/restaurants/R001/menu: a restaurant's full menu, with each dish
// marked as allowed or blocked for the signed-in user.

import { requireUser } from "@/lib/auth";
import { getMenu } from "@/lib/catalogue";
import { handle } from "@/lib/http";

export const GET = handle(async (request: Request, context: RouteContext<"/api/restaurants/[id]/menu">) => {
  const user = await requireUser(request);
  const { id } = await context.params;
  return Response.json(await getMenu(user, id));
});
