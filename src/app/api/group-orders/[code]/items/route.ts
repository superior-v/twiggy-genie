// POST /api/group-orders/<code>/items: add a dish to the list.
// Body: {"guest_name": "Ravi", "dish_id": "D0001", "quantity": 1}, with the
// browser's key in the "x-guest-key" header so the same browser can remove it later.

import { z } from "zod";

import { addGroupItem, MAX_GUEST_QUANTITY } from "@/lib/group-orders";
import { viewerOf } from "@/lib/group-viewer";
import { handle, readJson } from "@/lib/http";

const AddPick = z.object({
  guest_name: z.string().min(1).max(60),
  dish_id: z.string().min(1).max(20),
  quantity: z.number().int().min(1).max(MAX_GUEST_QUANTITY).default(1),
});

export const POST = handle(async (request: Request, context: RouteContext<"/api/group-orders/[code]/items">) => {
  const { code } = await context.params;
  const body = await readJson(request, AddPick);
  const view = await addGroupItem(code, await viewerOf(request), {
    guestName: body.guest_name,
    dishId: body.dish_id,
    quantity: body.quantity,
  });
  return Response.json(view, { status: 201 });
});
