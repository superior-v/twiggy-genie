// GET /api/orders/ord_.../events: follow one order live.
//
// The reply is a stream of server-sent events that stays open. It sends the
// order now, then again each time its status changes, and ends when the order
// is delivered or cancelled. A browser reads it with EventSource; the order
// card in the chat does. The timing lives in src/lib/order-events.ts.

import { requireUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { orderEvents } from "@/lib/order-events";
import { trackOrder } from "@/lib/orders";

// A stream ends itself after 280 seconds and the browser reconnects.
// 300 seconds is the most Vercel's free plan allows for one request.
export const maxDuration = 300;

export const GET = handle(async (request: Request, context: RouteContext<"/api/orders/[id]/events">) => {
  const user = await requireUser(request);
  const { id } = await context.params;
  // Check first, while a normal JSON error can still be sent: not signed in, or not this user's order.
  await trackOrder(user, id);

  // Aborted when the reader goes away, so the server stops following the order.
  const gone = new AbortController();
  request.signal.addEventListener("abort", () => gone.abort(), { once: true });

  const events = orderEvents(() => trackOrder(user, id), { gone: gone.signal });
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    // Called each time the connection is ready for more: wait for the next event and send it.
    async pull(controller) {
      try {
        const { value, done } = await events.next();
        if (gone.signal.aborted) return;
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      } catch (error) {
        // For example the database did not answer. End the stream; the browser reconnects.
        console.error(error);
        controller.close();
      }
    },
    cancel() {
      gone.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform", // never cache or compress a live stream
      "x-accel-buffering": "no", // ask proxies in between to pass each event on at once
    },
  });
});
