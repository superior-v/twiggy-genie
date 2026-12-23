// Live order tracking: what the server sends, and when, while someone follows an order.
//
// An order's status is a function of the clock (see the simulator in rules.ts),
// so the server knows when the next change is due and can sleep until then.
// The one thing the clock cannot predict is a cancellation, so while an order
// can still be cancelled the server looks at it again every few seconds.
//
// The events are sent as server-sent events (SSE): a plain HTTP reply that
// stays open, which the browser reads with EventSource.

import type { OrderStatus } from "./rules";

export const STREAM = {
  cancelCheckMs: 4_000, // while the order can be cancelled, look for that this often
  keepAliveMs: 15_000, // a quiet connection gets a comment line this often, so proxies keep it open
  marginMs: 100, // wake just after a change is due, not just before
  maxMs: 280_000, // end before the host's 300 s limit; the browser reconnects by itself
  retryMs: 2_000, // tells the browser how long to wait before reconnecting
};

/** The parts of an order this file needs. trackOrder() returns these and more. */
export type TrackedOrder = {
  status: OrderStatus;
  can_cancel: boolean;
  timeline: { status: OrderStatus; at: string }[];
};

export function isFinished(status: OrderStatus): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

/** How long to wait before looking at the order again. */
export function waitBeforeNextLook(order: TrackedOrder, now: Date): number {
  const nextChange = order.timeline.map((stage) => new Date(stage.at).getTime()).find((at) => at > now.getTime());
  const untilChange = nextChange === undefined ? STREAM.keepAliveMs : nextChange - now.getTime() + STREAM.marginMs;
  return Math.min(untilChange, order.can_cancel ? STREAM.cancelCheckMs : STREAM.keepAliveMs);
}

/** One server-sent event, in the text format browsers expect. */
export function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A comment line. Browsers ignore it; it only keeps the connection from looking idle. */
const KEEP_ALIVE = ": still here\n\n";

/** Wait, or stop waiting at once when the reader has gone. */
function sleepUntilGone(ms: number, gone: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    gone.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

type Options = {
  gone: AbortSignal; // aborted when the reader disconnects
  now?: () => number; // the clock and the wait can be replaced in tests
  sleep?: (ms: number) => Promise<void>;
};

/**
 * The text chunks to send to someone following an order: the order now, then
 * again on every status change, until it is delivered or cancelled.
 * `read` loads the order as it is at this moment.
 */
export async function* orderEvents<Order extends TrackedOrder>(read: () => Promise<Order>, options: Options): AsyncGenerator<string> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => sleepUntilGone(ms, options.gone));
  const startedAt = now();
  let lastSent: OrderStatus | null = null;

  yield `retry: ${STREAM.retryMs}\n\n`;

  while (!options.gone.aborted) {
    const order = await read();
    if (order.status === lastSent) {
      yield KEEP_ALIVE;
    } else {
      yield sseEvent("order", order);
      lastSent = order.status;
    }

    if (isFinished(order.status)) return; // nothing more can happen to this order
    if (now() - startedAt >= STREAM.maxMs) return; // the browser reconnects and is sent the order again

    await sleep(waitBeforeNextLook(order, new Date(now())));
  }
}
