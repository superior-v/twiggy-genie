// DELETE /api/group-orders/<code>/items/<itemId>: remove a pick.
// Allowed for the browser that added it (same "x-guest-key") and for the host.

import { removeGroupItem } from "@/lib/group-orders";
import { viewerOf } from "@/lib/group-viewer";
import { handle } from "@/lib/http";

export const DELETE = handle(
  async (request: Request, context: RouteContext<"/api/group-orders/[code]/items/[itemId]">) => {
    const { code, itemId } = await context.params;
    return Response.json(await removeGroupItem(code, await viewerOf(request), itemId));
  },
);
