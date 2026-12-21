// POST /api/cart/items: add a dish to the cart. Body: {"dish_id": "D0001", "quantity": 1}
//
// Refused with a clear error if the restaurant is closed, or the dish breaks
// the user's diet or contains one of their allergens.

import { z } from "zod";

import { requireUser } from "@/lib/auth";
import { addToCart, MAX_QUANTITY } from "@/lib/cart";
import { handle, readJson } from "@/lib/http";

const AddItem = z.object({
  dish_id: z.string().min(1).max(20),
  quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1),
});

export const POST = handle(async (request: Request) => {
  const user = await requireUser(request);
  const { dish_id, quantity } = await readJson(request, AddItem);
  return Response.json(await addToCart(user, dish_id, quantity), { status: 201 });
});
