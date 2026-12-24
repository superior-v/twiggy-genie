// GET /api/group-orders/<code>: the list and the restaurant's menu.
// No login needed: the code in the link is the permission.

import { viewGroupOrder } from "@/lib/group-orders";
import { viewerOf } from "@/lib/group-viewer";
import { handle } from "@/lib/http";

export const GET = handle(async (request: Request, context: RouteContext<"/api/group-orders/[code]">) => {
  const { code } = await context.params;
  return Response.json(await viewGroupOrder(code, await viewerOf(request)));
});
