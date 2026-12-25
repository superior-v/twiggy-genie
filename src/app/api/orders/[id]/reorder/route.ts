// POST /api/orders/ord_.../reorder: put a past order's dishes back in the cart.
// Nothing is ordered: the cart replaces the current one, and dishes that are
// no longer allowed or available are listed in left_out.

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { orderAgain } from "@/lib/reorder";

export const POST = handle(async (request: Request, context: RouteContext<"/api/orders/[id]/reorder">) => {
  const user = await requireUser(request);
  const { id } = await context.params;
  return Response.json(await orderAgain(user, id));
});
