// GET /api/orders: the signed-in user's recent orders, newest first.
// POST /api/orders: place an order. Body: {"confirmation_id": "cnf_...", "confirmed_total": 2400}
//
// confirmation_id must come from POST /api/orders/preview. confirmed_total is
// needed only when the total is above the user's budget or above Rs 2,000.

import { z } from "zod";

import { requireUser } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { listOrders, placeOrder } from "@/lib/orders";

const PlaceOrder = z.object({
  confirmation_id: z.string().min(1).max(80),
  confirmed_total: z.number().int().positive().optional(),
});

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json(await listOrders(user));
});

export const POST = handle(async (request: Request) => {
  const user = await requireUser(request);
  const { confirmation_id, confirmed_total } = await readJson(request, PlaceOrder);
  return Response.json(await placeOrder(user, confirmation_id, confirmed_total), { status: 201 });
});
