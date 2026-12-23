import { describe, expect, it } from "vitest";

import { isFinished, orderEvents, sseEvent, STREAM, waitBeforeNextLook, type TrackedOrder } from "./order-events";
import { canCancel, orderStatusAt, orderTimeline, type OrderTiming } from "./rules";

const PLACED_AT = Date.UTC(2026, 11, 23, 8, 0, 0);

/**
 * A pretend order and a pretend clock. Sleeping moves the clock forward, so a
 * two-minute delivery runs in no time. Prep 10 and travel 20 minutes means:
 * accepted at 15 s, preparing at 30 s, on the way at 60 s, delivered at 120 s.
 */
function world() {
  const timing: OrderTiming = { placedAt: new Date(PLACED_AT), prepMinutes: 10, travelMinutes: 20, cancelledAt: null };
  const state = { clock: PLACED_AT, reads: 0, sleeps: [] as number[], gone: new AbortController() };
  const read = async (): Promise<TrackedOrder> => {
    state.reads++;
    const status = orderStatusAt(timing, new Date(state.clock));
    return {
      status,
      can_cancel: canCancel(status),
      timeline: timing.cancelledAt ? [] : orderTimeline(timing).map((stage) => ({ status: stage.status, at: stage.at.toISOString() })),
    };
  };
  const options = {
    gone: state.gone.signal,
    now: () => state.clock,
    sleep: async (ms: number) => {
      state.sleeps.push(ms);
      state.clock += ms;
    },
  };
  return { timing, state, read, options, secondsIn: () => (state.clock - PLACED_AT) / 1000 };
}

/** The statuses in the "order" events of a stream, in the order they were sent. */
async function statusesOf(events: AsyncGenerator<string>, each?: (status: string) => void): Promise<string[]> {
  const statuses: string[] = [];
  for await (const chunk of events) {
    if (!chunk.startsWith("event: order\n")) continue;
    const status = (JSON.parse(chunk.split("\ndata: ")[1]) as TrackedOrder).status;
    statuses.push(status);
    each?.(status);
  }
  return statuses;
}

describe("waitBeforeNextLook", () => {
  const timeline = [
    { status: "PLACED" as const, at: new Date(PLACED_AT).toISOString() },
    { status: "ACCEPTED" as const, at: new Date(PLACED_AT + 15_000).toISOString() },
    { status: "DELIVERED" as const, at: new Date(PLACED_AT + 120_000).toISOString() },
  ];

  it("wakes just after the next change when that is soon", () => {
    const order = { status: "PLACED" as const, can_cancel: true, timeline };
    expect(waitBeforeNextLook(order, new Date(PLACED_AT + 14_000))).toBe(1_000 + STREAM.marginMs);
  });

  it("looks every few seconds while the order can still be cancelled", () => {
    const order = { status: "PLACED" as const, can_cancel: true, timeline };
    expect(waitBeforeNextLook(order, new Date(PLACED_AT))).toBe(STREAM.cancelCheckMs);
  });

  it("only keeps the connection alive once the order cannot be cancelled", () => {
    const order = { status: "OUT_FOR_DELIVERY" as const, can_cancel: false, timeline };
    expect(waitBeforeNextLook(order, new Date(PLACED_AT + 20_000))).toBe(STREAM.keepAliveMs);
    expect(waitBeforeNextLook(order, new Date(PLACED_AT + 115_000))).toBe(5_000 + STREAM.marginMs);
  });
});

describe("orderEvents", () => {
  it("starts by telling the browser how soon to reconnect", async () => {
    const { read, options } = world();
    const first = await orderEvents(read, options).next();
    expect(first.value).toBe(`retry: ${STREAM.retryMs}\n\n`);
  });

  it("sends each status once, in order, and ends when the order is delivered", async () => {
    const { read, options, secondsIn } = world();
    const statuses = await statusesOf(orderEvents(read, options));
    expect(statuses).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(secondsIn()).toBeGreaterThanOrEqual(120);
    expect(secondsIn()).toBeLessThan(121); // it did not sleep past the delivery
  });

  it("pushes each change within half a second of when it is due", async () => {
    const { read, options, secondsIn } = world();
    const sentAt: Record<string, number> = {};
    await statusesOf(orderEvents(read, options), (status) => (sentAt[status] = secondsIn()));
    for (const [status, due] of [["ACCEPTED", 15], ["PREPARING", 30], ["OUT_FOR_DELIVERY", 60], ["DELIVERED", 120]] as const) {
      expect(sentAt[status] - due, status).toBeGreaterThanOrEqual(0);
      expect(sentAt[status] - due, status).toBeLessThanOrEqual(0.5);
    }
  });

  it("stops reading the database every few seconds once the rider has left", async () => {
    const { read, options, state } = world();
    let readsWhenRiderLeft = 0;
    await statusesOf(orderEvents(read, options), (status) => {
      if (status === "OUT_FOR_DELIVERY") readsWhenRiderLeft = state.reads;
    });
    // 60 s on the road: a look every 15 s to keep the connection alive, not every 4 s.
    expect(state.reads - readsWhenRiderLeft).toBeLessThanOrEqual(5);
  });

  it("sends keep-alive comments between changes", async () => {
    const { read, options } = world();
    const chunks: string[] = [];
    for await (const chunk of orderEvents(read, options)) chunks.push(chunk);
    expect(chunks.filter((chunk) => chunk.startsWith(":")).length).toBeGreaterThan(5);
    expect(chunks.every((chunk) => chunk.endsWith("\n\n"))).toBe(true); // every chunk is a complete SSE message
  });

  it("notices a cancellation within a few seconds and ends", async () => {
    const { timing, read, options, secondsIn } = world();
    const statuses = await statusesOf(orderEvents(read, options), (status) => {
      if (status === "ACCEPTED") timing.cancelledAt = new Date(); // cancelled right after it was accepted
    });
    expect(statuses).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
    expect(secondsIn()).toBeLessThanOrEqual(15.25 + STREAM.cancelCheckMs / 1000);
  });

  it("sends a finished order once and ends at once", async () => {
    const { timing, read, options, state } = world();
    timing.cancelledAt = new Date(PLACED_AT);
    expect(await statusesOf(orderEvents(read, options))).toEqual(["CANCELLED"]);
    expect(state.sleeps).toEqual([]);
  });

  it("ends before the host's time limit, so the browser can reconnect", async () => {
    const { timing, read, options, state } = world();
    timing.travelMinutes = 200; // delivered after 660 s: longer than one connection may stay open
    const statuses = await statusesOf(orderEvents(read, options));
    expect(statuses).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);
    const open = (state.clock - PLACED_AT) / 1000;
    expect(open).toBeGreaterThanOrEqual(STREAM.maxMs / 1000);
    expect(open).toBeLessThan(300);
  });

  it("stops when the reader has gone", async () => {
    const { read, options, state } = world();
    const statuses = await statusesOf(orderEvents(read, options), (status) => {
      if (status === "ACCEPTED") state.gone.abort();
    });
    expect(statuses).toEqual(["PLACED", "ACCEPTED"]);
  });
});

describe("helpers", () => {
  it("formats a server-sent event", () => {
    expect(sseEvent("order", { status: "PLACED" })).toBe('event: order\ndata: {"status":"PLACED"}\n\n');
  });

  it("knows which statuses are final", () => {
    expect(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].filter((s) => isFinished(s as never))).toEqual(["DELIVERED", "CANCELLED"]);
  });
});
