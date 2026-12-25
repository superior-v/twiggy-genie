// The panel beside the chat: what Twiggy knows about you, your cart, and what
// Genie remembers from your past orders.
// Both come from the REST API, so they show what is really stored, not what the model said.

import Link from "next/link";

import type { Profile } from "@/lib/api-client";

import { DietMark } from "../diet-mark";
import { basketText, rupees, type Cart, type Preferences } from "./types";

const DIET_LABEL: Record<Profile["diet"], string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

type Props = { user: Profile; cart: Cart | null; memory: Preferences | null; onEmptyCart: () => void };

export function SidePanel({ user, cart, memory, onEmptyCart }: Props) {
  // How much of the usual budget the cart uses, for the bar under the total.
  const budgetUsed = cart ? Math.min(100, Math.round((cart.total / cart.budget) * 100)) : 0;

  return (
    <aside className="flex flex-col gap-4">
      <section className="card p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-bold">Enforced on every order</h2>
          <Link href="/profile" className="text-xs font-semibold text-stone-900 underline underline-offset-2">
            Edit
          </Link>
        </div>
        <dl className="mt-3 flex flex-col gap-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-stone-500">Diet</dt>
            <dd className="flex items-center gap-1.5 font-medium">
              <DietMark kind={user.diet} />
              {DIET_LABEL[user.diet]}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="shrink-0 text-stone-500">Allergens</dt>
            <dd className={`text-right font-medium capitalize ${user.allergens.length > 0 ? "text-rose-800" : ""}`}>
              {user.allergens.length === 0 ? "None" : user.allergens.map((allergen) => allergen.replaceAll("_", " ")).join(", ")}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">Usual budget</dt>
            <dd className="font-medium tabular-nums">{rupees(user.budget)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="shrink-0 text-stone-500">Deliver to</dt>
            <dd className="text-right font-medium">{user.address}</dd>
          </div>
        </dl>
      </section>

      <section id="your-cart" className="card scroll-mt-20 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-bold">Your cart</h2>
          {cart && cart.items.length > 0 && (
            <button type="button" className="cursor-pointer text-xs font-semibold text-stone-900 underline underline-offset-2" onClick={onEmptyCart}>
              Empty
            </button>
          )}
        </div>
        {!cart || cart.items.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Empty. Ask Genie for something to eat.</p>
        ) : (
          <>
            <p className="mt-3 text-sm font-semibold">{cart.restaurant?.name}</p>
            <ul className="mt-1.5 flex flex-col gap-1 text-sm">
              {cart.items.map((item) => (
                <li key={item.dish_id} className="flex justify-between gap-3">
                  <span>
                    {item.quantity} × {item.name}
                  </span>
                  <span className="shrink-0 tabular-nums">{rupees(item.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between border-t border-stone-200 pt-2.5 text-sm font-bold">
              <span>Total</span>
              <span className="tabular-nums">{rupees(cart.total)}</span>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-stone-200" aria-hidden>
              <div className={`h-full ${cart.over_budget ? "bg-amber-500" : "bg-emerald-600"}`} style={{ width: `${budgetUsed}%` }} />
            </div>
            <p className="mt-1.5 flex justify-between gap-3 text-xs text-stone-500">
              <span>
                {cart.over_budget ? "Above" : "Within"} your usual {rupees(cart.budget)}
              </span>
              {cart.eta_minutes !== null && <span>About {cart.eta_minutes} min</span>}
            </p>
            {(cart.over_budget || cart.high_value) && (
              <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {cart.high_value ? "Above ₹2,000" : "Above your usual budget"}: this order will need a second yes.
              </p>
            )}
          </>
        )}
      </section>

      {memory && memory.order_count > 0 && (
        <section className="card p-4">
          <h2 className="text-sm font-bold">Genie remembers</h2>
          <p className="mt-1 text-xs text-stone-500">
            Worked out from your {memory.order_count} past {memory.order_count === 1 ? "order" : "orders"}. Nothing else is stored.
          </p>
          <dl className="mt-3 flex flex-col gap-2 text-sm">
            {memory.usual && (
              <div>
                <dt className="text-stone-500">Your usual</dt>
                <dd className="font-medium">
                  {basketText(memory.usual)} from {memory.usual.restaurant_name}
                </dd>
              </div>
            )}
            {memory.favourite_restaurants.length > 0 && (
              <div>
                <dt className="text-stone-500">You order most from</dt>
                <dd className="font-medium">{memory.favourite_restaurants.map((restaurant) => restaurant.name).join(", ")}</dd>
              </div>
            )}
            {memory.typical_spend !== null && (
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Typical order</dt>
                <dd className="font-medium tabular-nums">{rupees(memory.typical_spend)}</dd>
              </div>
            )}
          </dl>
        </section>
      )}
    </aside>
  );
}
