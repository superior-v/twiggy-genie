// POST /api/orders/preview: freeze the cart into an order summary and get a
// confirmation id. Nothing is ordered yet.

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { previewOrder } from "@/lib/orders";

export const POST = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json(await previewOrder(user), { status: 201 });
});
