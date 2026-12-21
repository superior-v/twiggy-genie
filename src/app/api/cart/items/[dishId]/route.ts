// PATCH /api/cart/items/D0001: set the quantity. Body: {"quantity": 2}. Zero removes the dish.
// DELETE /api/cart/items/D0001: remove the dish.

import { z } from "zod";

import { requireUser } from "@/lib/auth";
import { MAX_QUANTITY, setCartQuantity } from "@/lib/cart";
import { handle, readJson } from "@/lib/http";

const SetQuantity = z.object({ quantity: z.number().int().min(0).max(MAX_QUANTITY) });

export const PATCH = handle(async (request: Request, context: RouteContext<"/api/cart/items/[dishId]">) => {
  const user = await requireUser(request);
  const { dishId } = await context.params;
  const { quantity } = await readJson(request, SetQuantity);
  return Response.json(await setCartQuantity(user, dishId, quantity));
});

export const DELETE = handle(async (request: Request, context: RouteContext<"/api/cart/items/[dishId]">) => {
  const user = await requireUser(request);
  const { dishId } = await context.params;
  return Response.json(await setCartQuantity(user, dishId, 0));
});
