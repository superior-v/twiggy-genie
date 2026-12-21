// POST /api/orders/ord_.../cancel: cancel an order that has not left the restaurant yet.

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { cancelOrder } from "@/lib/orders";

export const POST = handle(async (request: Request, context: RouteContext<"/api/orders/[id]/cancel">) => {
  const user = await requireUser(request);
  const { id } = await context.params;
  return Response.json(await cancelOrder(user, id));
});
