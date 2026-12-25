"use client";

// Your orders: the ones on their way are followed live, and any past order can
// be put back in the cart with "Order again".

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { GenieCharacter } from "@/components/genie/character";
import { LoadingGenie } from "@/components/genie/loading";
import { OrderTracker } from "@/components/genie/order-cards";
import { rupees, type Cart, type Order } from "@/components/genie/types";
import { api } from "@/lib/api-client";

type Refilled = { cart: Cart; left_out: { dish_id: string; name: string; reason: string }[] };

const DONE = ["DELIVERED", "CANCELLED"];

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // the order being put back in the cart
  const [refilled, setRefilled] = useState<Refilled | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Not signed in? Go to the login page.
  useEffect(() => {
    api<{ orders: Order[] }>("/api/orders").then((result) => {
      if (result.ok) setOrders(result.data.orders);
      else if (result.status === 401) router.replace("/login");
      else setProblem(result.message);
    });
  }, [router]);

  async function orderAgain(order: Order) {
    setBusy(order.order_id);
    setProblem(null);
    setRefilled(null);
    const result = await api<Refilled>(`/api/orders/${order.order_id}/reorder`, { method: "POST" });
    setBusy(null);
    if (result.ok) setRefilled(result.data);
    else setProblem(result.message);
    window.scrollTo({ top: 0 });
  }

  if (!orders && !problem) return <LoadingGenie what="Loading your orders…" />;

  const onTheWay = (orders ?? []).filter((order) => !DONE.includes(order.status));
  const past = (orders ?? []).filter((order) => DONE.includes(order.status));

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Your orders</h1>
        <p className="mt-1 text-sm text-stone-600">Orders on their way update by themselves. “Order again” fills your cart; nothing is placed until you say yes.</p>
      </div>

      {problem && (
        <p role="alert" className="notice-error">
          {problem}
        </p>
      )}

      {refilled && (
        <div className="notice-ok">
          <p className="font-semibold">
            In your cart: {refilled.cart.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")} ({rupees(refilled.cart.total)})
          </p>
          {refilled.left_out.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {refilled.left_out.map((dish) => (
                <li key={dish.dish_id}>Left out: {dish.reason}</li>
              ))}
            </ul>
          )}
          <p className="mt-2">
            Nothing has been ordered yet.{" "}
            <Link href="/genie" className="font-semibold underline underline-offset-2">
              Open Genie
            </Link>{" "}
            and say “place my order” to see the summary and confirm.
          </p>
        </div>
      )}

      {orders && orders.length === 0 && (
        <div className="card flex flex-col items-center gap-3 py-10 text-center">
          <GenieCharacter size={96} label="" />
          <div>
            <p className="font-semibold">No orders yet.</p>
            <p className="mt-1 text-sm text-stone-600">Your orders show up here, with live status while they are on the way.</p>
          </div>
          <Link href="/genie" className="btn btn-primary">
            Ask Genie for something to eat
          </Link>
        </div>
      )}

      {onTheWay.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-bold">On the way</h2>
          {onTheWay.map((order) => (
            <OrderTracker key={order.order_id} initial={order} />
          ))}
        </section>
      )}

      {past.length > 0 && (
        <section>
          <h2 className="text-sm font-bold">Earlier</h2>
          <ul className="mt-2 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {past.map((order) => (
              <li key={order.order_id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3.5">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="text-sm font-semibold">{order.restaurant.name}</p>
                  <p className="mt-0.5 text-sm text-stone-600">{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
                  <p className="mt-1 text-xs text-stone-500">
                    {when(order.placed_at)} · {order.status === "CANCELLED" ? "Cancelled" : "Delivered"} · {rupees(order.total)}
                  </p>
                </div>
                <button type="button" className="btn btn-quiet btn-sm" disabled={busy !== null} onClick={() => void orderAgain(order)}>
                  {busy === order.order_id ? "Adding…" : "Order again"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
