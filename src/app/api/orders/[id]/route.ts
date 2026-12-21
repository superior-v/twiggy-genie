// GET /api/orders/ord_...: track one order. The status comes from the simulator.

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { trackOrder } from "@/lib/orders";

export const GET = handle(async (request: Request, context: RouteContext<"/api/orders/[id]">) => {
  const user = await requireUser(request);
  const { id } = await context.params;
  return Response.json(await trackOrder(user, id));
});
