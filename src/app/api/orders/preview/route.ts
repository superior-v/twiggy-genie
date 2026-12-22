// POST /api/orders/preview: freeze the cart into an order summary and get a
// confirmation id. Nothing is ordered yet.
//
// The body is optional. {"max_total": 300} is a price limit the user gave for
// this order: the preview is refused when the cart costs more.

import { z } from "zod";

import { requireUser } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { previewOrder } from "@/lib/orders";

const PreviewBody = z.object({ max_total: z.number().positive().optional() });

export const POST = handle(async (request: Request) => {
  const user = await requireUser(request);
  const hasBody = (await request.clone().text()).trim() !== "";
  const body: z.infer<typeof PreviewBody> = hasBody ? await readJson(request, PreviewBody) : {};
  return Response.json(await previewOrder(user, { maxTotal: body.max_total }), { status: 201 });
});
