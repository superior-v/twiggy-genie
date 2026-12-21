// The panel beside the chat: what Twiggy knows about you, and your cart.
// Both come from the REST API, so they show what is really stored, not what the model said.

import Link from "next/link";

import type { Profile } from "@/lib/api-client";

import { rupees, type Cart } from "./types";

const DIET_LABEL: Record<Profile["diet"], string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

export function SidePanel({ user, cart, onEmptyCart }: { user: Profile; cart: Cart | null; onEmptyCart: () => void }) {
  return (
    <aside className="flex flex-col gap-4">
      <section className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Enforced on every order</h2>
          <Link href="/profile" className="text-xs font-medium text-orange-700 hover:underline">
            Edit
          </Link>
        </div>
        <dl className="mt-3 flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">Diet</dt>
            <dd className="font-medium">{DIET_LABEL[user.diet]}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">Allergens</dt>
            <dd className="text-right font-medium">{user.allergens.length > 0 ? user.allergens.join(", ").replaceAll("_", " ") : "None"}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">Usual budget</dt>
            <dd className="font-medium">{rupees(user.budget)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">Deliver to</dt>
            <dd className="text-right font-medium">{user.address}</dd>
          </div>
        </dl>
      </section>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Your cart</h2>
          {cart && cart.items.length > 0 && (
            <button type="button" className="cursor-pointer text-xs font-medium text-orange-700 hover:underline" onClick={onEmptyCart}>
              Empty
            </button>
          )}
        </div>
        {!cart || cart.items.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Empty. Ask Genie for something to eat.</p>
        ) : (
          <>
            <p className="mt-2 text-sm font-medium">{cart.restaurant?.name}</p>
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {cart.items.map((item) => (
                <li key={item.dish_id} className="flex justify-between gap-3">
                  <span>
                    {item.quantity} × {item.name}
                  </span>
                  <span className="shrink-0 text-stone-600 tabular-nums">{rupees(item.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between border-t border-stone-200 pt-2 text-sm font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{rupees(cart.total)}</span>
            </div>
            {cart.eta_minutes !== null && <p className="mt-1 text-xs text-stone-500">About {cart.eta_minutes} min</p>}
            {(cart.over_budget || cart.high_value) && (
              <p className="mt-2 rounded-lg bg-amber-100 px-2.5 py-1.5 text-xs text-amber-900">
                {cart.high_value ? "Above ₹2,000" : "Above your usual budget"}: this order will need a second yes.
              </p>
            )}
          </>
        )}
      </section>
    </aside>
  );
}
