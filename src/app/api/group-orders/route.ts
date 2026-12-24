// POST /api/group-orders: start a group order. Body: {"restaurant_id": "R001"}
// GET  /api/group-orders: the signed-in user's open group order, or null.
//
// Friends add dishes from the link without an account; only the host can
// move the list into a cart, and ordering still needs the usual preview and yes.

import { z } from "zod";

import { requireUser } from "@/lib/auth";
import { openGroupOrderOf, startGroupOrder } from "@/lib/group-orders";
import { handle, readJson } from "@/lib/http";

const Start = z.object({ restaurant_id: z.string().min(1).max(20) });

export const POST = handle(async (request: Request) => {
  const user = await requireUser(request);
  const { restaurant_id } = await readJson(request, Start);
  return Response.json(await startGroupOrder(user, restaurant_id), { status: 201 });
});

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request);
  return Response.json({ group_order: await openGroupOrderOf(user) });
});
