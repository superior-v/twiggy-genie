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
          <span className="shrink-0 tabular-nums">{rupees(item.line_total)}</span>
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
    <div className="w-full max-w-md rounded-xl border border-stone-300 bg-white">
      <div className="flex items-baseline justify-between gap-3 border-b border-stone-200 px-4 py-2.5">
        <p className="text-sm font-bold">Order summary</p>
        {secondAsk !== "closed" && <p className="text-xs text-stone-500">Not placed yet</p>}
      </div>
      <div className="px-4 py-3">
        <p className="text-sm font-semibold">{preview.restaurant.name}</p>
        <div className="mt-1.5">
          <Lines items={preview.items} />
        </div>
        <div className="mt-3 flex justify-between border-t border-stone-200 pt-2.5 font-bold">
          <span>Total</span>
          <span className="tabular-nums">{rupees(preview.total)}</span>
        </div>
        <p className="mt-1 text-xs text-stone-500">
          About {preview.eta_minutes} min to {preview.delivery_address}
        </p>
        {reasons.length > 0 && (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This order is {reasons.join(" and ")}, so Genie will ask you to confirm twice.
          </p>
        )}
        {secondAsk !== "closed" && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary flex-1"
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
  const cancelled = order.status === "CANCELLED";

  return (
    <div className="w-full max-w-md rounded-xl border border-stone-300 bg-white">
      <div className="flex items-baseline justify-between gap-3 border-b border-stone-200 px-4 py-2.5">
        <p className="text-sm font-bold">{cancelled ? "Order cancelled" : "Order placed"}</p>
        <p className="flex items-center gap-2 text-xs text-stone-500">
          {live && (
            <span className="flex items-center gap-1.5 font-semibold text-emerald-700" title="Updates are pushed by the server">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
              Live
            </span>
          )}
          <code className="font-mono">{order.order_id}</code>
        </p>
      </div>

      <div className="px-4 py-3">
        <p className="text-sm font-semibold">{order.restaurant.name}</p>
        <div className="mt-1.5">
          <Lines items={order.items} />
        </div>
        <div className="mt-3 flex justify-between border-t border-stone-200 pt-2.5 font-bold">
          <span>Total</span>
          <span className="tabular-nums">{rupees(order.total)}</span>
        </div>

        <p className={`mt-3 text-sm font-semibold ${cancelled ? "text-stone-600" : "text-emerald-800"}`}>{HAPPENING_NOW[order.status]}</p>

        {/* The five stages as one bar in five parts: filled up to the stage the order has reached. */}
        {!cancelled && (
          <ol className="mt-2.5 grid grid-cols-5 gap-1 text-[11px] leading-tight" aria-label="Order progress">
            {STAGES.map((stage, index) => (
              <li key={stage.status} aria-current={index === reached ? "step" : undefined}>
                <span className={`block h-1 rounded-full ${index <= reached ? "bg-emerald-600" : "bg-stone-200"}`} />
                <span
                  className={`mt-1.5 block ${
                    index === reached ? "font-semibold text-stone-900" : index < reached ? "text-stone-600" : "text-stone-400"
                  }`}
                >
                  {stage.label}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
