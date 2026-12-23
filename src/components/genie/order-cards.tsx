"use client";

// The cards Genie's tool results turn into: the order summary that waits for
// a yes, and the tracker that follows a placed order live.

import { useEffect, useState } from "react";

import { api } from "@/lib/api-client";

import { rupees, type Line, type Order, type OrderStatus, type Preview } from "./types";

function Lines({ items }: { items: Line[] }) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {items.map((item) => (
        <li key={item.dish_id} className="flex justify-between gap-3">
          <span>
            {item.quantity} × {item.name}
          </span>
          <span className="shrink-0 text-stone-600 tabular-nums">{rupees(item.line_total)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The order summary from preview_order. The buttons only send a chat message;
 * whether the order may be placed is decided on the server (src/genie/confirmation.ts).
 */
export function OrderSummaryCard({
  preview,
  secondAsk,
  onAnswer,
}: {
  preview: Preview;
  /** "open": waiting for the first yes. "again": the server asked for a second yes. "closed": no longer the current summary. */
  secondAsk: "open" | "again" | "closed";
  onAnswer: (text: string) => void;
}) {
  const reasons = [
    preview.over_budget ? `above your usual budget of ${rupees(preview.budget)}` : null,
    preview.high_value ? "above ₹2,000" : null,
  ].filter(Boolean);

  return (
    <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-4">
      <p className="text-xs font-semibold tracking-wide text-orange-800 uppercase">Order summary</p>
      <p className="mt-1 font-semibold">{preview.restaurant.name}</p>
      <div className="mt-2">
        <Lines items={preview.items} />
      </div>
      <div className="mt-3 flex justify-between border-t border-orange-200 pt-2 font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{rupees(preview.total)}</span>
      </div>
      <p className="mt-1 text-sm text-stone-600">
        About {preview.eta_minutes} min to {preview.delivery_address}
      </p>
      {reasons.length > 0 && (
        <p className="mt-2 rounded-lg bg-amber-100 px-2.5 py-1.5 text-sm text-amber-900">
          This order is {reasons.join(" and ")}, so Genie will ask you to confirm twice.
        </p>
      )}
      {secondAsk !== "closed" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              onAnswer(secondAsk === "again" ? `Yes, I confirm ${rupees(preview.total)}. Place the order.` : "Yes, place the order.")
            }
          >
            {secondAsk === "again" ? `Yes, confirm ${rupees(preview.total)}` : "Yes, place the order"}
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => onAnswer("No, don't place it yet.")}>
            Not now
          </button>
        </div>
      )}
    </div>
  );
}

const STAGES: { status: OrderStatus; label: string }[] = [
  { status: "PLACED", label: "Placed" },
  { status: "ACCEPTED", label: "Accepted" },
  { status: "PREPARING", label: "Preparing" },
  { status: "OUT_FOR_DELIVERY", label: "On the way" },
  { status: "DELIVERED", label: "Delivered" },
];

const FINISHED: OrderStatus[] = ["DELIVERED", "CANCELLED"];
const FALLBACK_CHECK_MS = 3000;
const FIRST_EVENT_MS = 8000;

const HAPPENING_NOW: Record<OrderStatus, string> = {
  PLACED: "Sent to the restaurant. Waiting for them to accept.",
  ACCEPTED: "The restaurant has accepted your order.",
  PREPARING: "Your food is being prepared.",
  OUT_FOR_DELIVERY: "The rider is on the way.",
  DELIVERED: "Delivered. Enjoy your meal!",
  CANCELLED: "This order was cancelled.",
};

/**
 * Follows one order until it is delivered or cancelled. The server pushes each
 * status change down one open connection (GET /api/orders/{id}/events), so the
 * card does not ask again and again.
 */
function useLiveOrder(initial: Order) {
  const [order, setOrder] = useState(initial);
  const [pushed, setPushed] = useState(false); // has the server pushed anything yet?
  const finished = FINISHED.includes(order.status);

  useEffect(() => {
    if (finished) return;
    const source = new EventSource(`/api/orders/${initial.order_id}/events`);
    let fallback: ReturnType<typeof setInterval> | undefined;

    // Plan B, if the stream cannot be used: ask every few seconds instead.
    const askInstead = () => {
      if (fallback) return;
      source.close();
      setPushed(false);
      fallback = setInterval(async () => {
        const result = await api<Order>(`/api/orders/${initial.order_id}`);
        if (result.ok) setOrder(result.data);
        else if (result.status === 404) clearInterval(fallback); // the order is gone: stop asking
      }, FALLBACK_CHECK_MS);
    };

    // The server sends the order as soon as the stream opens. If nothing has
    // come after a few seconds, something in between is holding the stream back.
    const tooQuiet = setTimeout(askInstead, FIRST_EVENT_MS);

    source.addEventListener("order", (event) => {
      clearTimeout(tooQuiet);
      setOrder(JSON.parse((event as MessageEvent<string>).data) as Order);
      setPushed(true);
    });

    // A dropped connection is not a problem: EventSource reconnects by itself.
    // CLOSED means the browser gave up, because the server refused the stream.
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) askInstead();
    };

    return () => {
      source.close();
      clearTimeout(tooQuiet);
      clearInterval(fallback);
    };
  }, [initial.order_id, finished]);

  return { order, live: pushed && !finished };
}

export function OrderTracker({ initial }: { initial: Order }) {
  const { order, live } = useLiveOrder(initial);
  const reached = STAGES.findIndex((stage) => stage.status === order.status);

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-semibold tracking-wide text-emerald-800 uppercase">
          {order.status === "CANCELLED" ? "Order cancelled" : "Order placed"}
        </p>
        <code className="font-mono text-[11px] text-stone-500">{order.order_id}</code>
      </div>
      <p className="mt-1 font-semibold">{order.restaurant.name}</p>
      <div className="mt-2">
        <Lines items={order.items} />
      </div>
      <p className="mt-2 text-sm font-semibold">Total {rupees(order.total)}</p>

      <p className="mt-3 flex items-center justify-between gap-3 text-sm">
        <span>{HAPPENING_NOW[order.status]}</span>
        {live && (
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-emerald-800" title="Updates are pushed by the server">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
            Live
          </span>
        )}
      </p>

      {order.status !== "CANCELLED" && (
        <ol className="mt-2 grid grid-cols-5 gap-1 text-center text-[11px]" aria-label="Order progress">
          {STAGES.map((stage, index) => (
            <li key={stage.status} className="flex flex-col items-center gap-1">
              <span
                className={`h-1.5 w-full rounded-full ${index <= reached ? "bg-emerald-600" : "bg-stone-200"} ${
                  index === reached && !FINISHED.includes(order.status) ? "animate-pulse" : ""
                }`}
              />
              <span className={index <= reached ? "font-semibold text-emerald-800" : "text-stone-500"}>{stage.label}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
