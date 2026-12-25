"use client";

// A group order, opened from its link. Friends add dishes here without an
// account. The host sees the same page with the link to share and a button
// that moves the list into their cart.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { DietMark } from "@/components/diet-mark";
import { LoadingGenie } from "@/components/genie/loading";
import { rupees, type GroupOrder } from "@/components/group-types";
import { api } from "@/lib/api-client";

const NAME_KEY = "twiggy-group-name";
const GUEST_KEY = "twiggy-group-key";
const REFRESH_MS = 5000; // how often the list is re-read, so friends see each other's picks

/** A random key kept in this browser, so the person can remove their own picks later. */
function guestKey(): string {
  let key = localStorage.getItem(GUEST_KEY);
  if (!key) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(GUEST_KEY, key);
  }
  return key;
}

type Moved = { skipped: { name: string; reason: string }[] };

export function GroupOrderView() {
  const { code } = useParams<{ code: string }>();
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [moved, setMoved] = useState<Moved | null>(null);

  const call = useCallback(
    <T,>(path: string, options: { method?: string; body?: unknown } = {}) =>
      api<T>(`/api/group-orders/${code}${path}`, { ...options, headers: { "x-guest-key": guestKey() } }),
    [code],
  );

  const refresh = useCallback(async () => {
    const result = await call<GroupOrder>("");
    if (result.ok) setGroup(result.data);
    else if (result.status === 404) setMissing(true);
  }, [call]);

  useEffect(() => {
    const first = setTimeout(() => {
      setName(localStorage.getItem(NAME_KEY) ?? "");
      void refresh();
    }, 0);
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);

  async function change(request: Promise<{ ok: true; data: GroupOrder } | { ok: false; message: string }>) {
    setProblem(null);
    setBusy(true);
    const result = await request;
    setBusy(false);
    if (result.ok) setGroup(result.data);
    else setProblem(result.message);
  }

  function add(dishId: string) {
    const who = name.trim() || (group?.is_host ? group.host_name : "");
    if (!who) return setProblem("Enter your name first, so everyone knows whose dish this is.");
    localStorage.setItem(NAME_KEY, who);
    void change(call<GroupOrder>("/items", { body: { guest_name: who, dish_id: dishId, quantity: 1 } }));
  }

  async function moveToCart() {
    setProblem(null);
    setBusy(true);
    const result = await call<Moved>("/checkout", { method: "POST" });
    setBusy(false);
    if (result.ok) setMoved(result.data);
    else setProblem(result.message);
  }

  async function copyLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (missing) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <h1 className="text-xl font-bold">This link is not valid</h1>
        <p className="mt-2 text-sm text-stone-600">Ask the person who sent it for a new one.</p>
      </div>
    );
  }
  if (!group) return <LoadingGenie what="Opening the group order…" />;

  if (moved) {
    return (
      <div className="mx-auto max-w-2xl py-6">
        <h1 className="text-2xl font-bold tracking-tight">The dishes are in your cart</h1>
        <p className="mt-2 text-sm leading-6 text-stone-600">
          Nothing has been ordered yet. Open Genie and say “place my order” to see the summary and confirm.
        </p>
        {group && group.shares.length > 0 && (
          <div className="mt-5 rounded-xl border border-stone-200 bg-white p-4">
            <BillSplit group={group} heading="Who owes what, before anything left out" />
          </div>
        )}
        {moved.skipped.length > 0 && (
          <div className="notice-error mt-5">
            <p className="font-semibold">Left out:</p>
            <ul className="mt-1 list-disc pl-5">
              {moved.skipped.map((dish) => (
                <li key={dish.name}>{dish.reason}</li>
              ))}
            </ul>
          </div>
        )}
        <Link href="/genie" className="btn btn-primary btn-lg mt-6">
          Go to Genie
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl py-2">
      <p className="text-sm text-stone-500">{group.host_name}’s group order</p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">{group.restaurant.name}</h1>
      <p className="mt-1 text-sm text-stone-600">
        {group.restaurant.cuisine}. Add what you want; {group.is_host ? "you place" : `${group.host_name} places`} the order.
      </p>

      {!group.is_open && <p className="notice-error mt-5">This group order is closed and is not taking more dishes.</p>}
      {problem && (
        <p role="alert" className="notice-error mt-5">
          {problem}
        </p>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="min-w-0 lg:col-span-2">
          {group.is_open && !group.is_host && (
            <label className="field mb-5 max-w-xs">
              Your name
              <input
                value={name}
                maxLength={30}
                onChange={(event) => setName(event.target.value)}
                placeholder="So everyone knows whose dish it is"
              />
            </label>
          )}
          <h2 className="text-sm font-bold">Menu</h2>
          <ul className="mt-2 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {group.menu.map((dish) => (
              <li key={dish.dish_id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className={`flex min-w-0 items-center gap-2.5 ${dish.available ? "" : "opacity-50"}`}>
                  <DietMark kind={dish.veg_type} />
                  <span className="min-w-0 text-sm">{dish.name}</span>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-sm tabular-nums text-stone-600">{rupees(dish.price)}</span>
                  {dish.available ? (
                    <button type="button" className="btn btn-quiet btn-sm" disabled={busy || !group.is_open} onClick={() => add(dish.dish_id)}>
                      Add
                    </button>
                  ) : (
                    <span className="text-xs whitespace-nowrap text-stone-500">Not available</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <aside className="flex flex-col gap-4">
          {group.is_host && group.is_open && (
            <section className="rounded-xl border border-stone-200 bg-white p-4">
              <h2 className="text-sm font-bold">Send this link to friends</h2>
              <p className="mt-1 text-xs leading-5 text-stone-500">
                Anyone with it can add dishes for a day. They cannot see your profile or place an order.
              </p>
              <button type="button" className="btn btn-quiet btn-sm mt-3" onClick={() => void copyLink()}>
                {copied ? "Copied" : "Copy the link"}
              </button>
            </section>
          )}

          <section className="rounded-xl border border-stone-200 bg-white p-4">
            <h2 className="text-sm font-bold">The order so far</h2>
            {group.items.length === 0 ? (
              <p className="mt-2 text-sm text-stone-500">Nobody has added a dish yet.</p>
            ) : (
              <>
                <ul className="mt-2 divide-y divide-stone-200">
                  {group.items.map((line) => (
                    <li key={line.item_id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm">
                          {line.quantity} × {line.name}
                        </p>
                        <p className="text-xs text-stone-500">
                          {line.guest_name}
                          {line.can_remove && group.is_open && (
                            <>
                              {" · "}
                              <button
                                type="button"
                                className="underline underline-offset-2 hover:text-stone-900"
                                disabled={busy}
                                onClick={() => void change(call<GroupOrder>(`/items/${line.item_id}`, { method: "DELETE" }))}
                              >
                                Remove
                              </button>
                            </>
                          )}
                        </p>
                      </div>
                      <span className="text-sm tabular-nums">{rupees(line.line_total)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 flex justify-between border-t border-stone-900 pt-2.5 text-sm font-bold">
                  <span>Total</span>
                  <span className="tabular-nums">{rupees(group.total)}</span>
                </p>
                <BillSplit group={group} />
              </>
            )}
            {group.is_host && group.is_open && (
              <button
                type="button"
                className="btn btn-primary mt-4 w-full"
                disabled={busy || group.items.length === 0}
                onClick={() => void moveToCart()}
              >
                Move to my cart
              </button>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

/** Who owes what. Shown once two people have added dishes; the text can be copied into a group chat. */
function BillSplit({ group, heading = "Who owes what" }: { group: GroupOrder; heading?: string }) {
  const [copied, setCopied] = useState(false);
  if (group.shares.length < 2) return null;

  async function copy() {
    const parts = group.shares.map((share) => `${share.name} ${rupees(share.amount)}`).join(", ");
    await navigator.clipboard.writeText(`${group.restaurant.name}: ${parts}. Total ${rupees(group.total)}.`);
    setCopied(true);
  }

  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-bold text-stone-900">{heading}</h3>
        <button type="button" className="text-xs text-stone-500 underline underline-offset-2 hover:text-stone-900" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <ul className="mt-1.5 flex flex-col gap-1">
        {group.shares.map((share, index) => (
          <li key={index} className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {share.name}
              {share.is_you && <span className="text-stone-500"> (you)</span>}
              <span className="text-stone-500">
                {" · "}
                {share.dishes} {share.dishes === 1 ? "dish" : "dishes"}
              </span>
            </span>
            <span className="tabular-nums">{rupees(share.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
