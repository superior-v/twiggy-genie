// GET /api/cart: the signed-in user's cart.
// DELETE /api/cart: empty it.

import { requireUser } from "@/lib/auth";
import { clearCart, viewCart } from "@/lib/cart";
import { handle } from "@/lib/http";

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json(await viewCart(user));
});

export const DELETE = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json(await clearCart(user));
});
