// POST /api/group-orders/<code>/checkout: the host moves the list into their own cart.
//
// Host only. Every dish goes through the normal add-to-cart checks, and nothing
// is ordered: the host still gets an order summary and has to say yes.

import { requireUser } from "@/lib/auth";
import { moveGroupOrderToCart } from "@/lib/group-orders";
import { handle } from "@/lib/http";

export const POST = handle(async (request: Request, context: RouteContext<"/api/group-orders/[code]/checkout">) => {
  const user = await requireUser(request);
  const { code } = await context.params;
  return Response.json(await moveGroupOrderToCart(user, code));
});
