// "Order again": put a past order's dishes back in the cart.
//
// Nothing is ordered here. The dishes go into the cart through addToCart, the
// same function every other way of ordering uses, so today's rules apply: a
// restaurant that has closed, or a dish the customer has since become unable
// to eat, is left out and reported. The customer still gets an order summary
// and has to say yes.

import type { User } from "./auth";
import { addToCart, clearCart } from "./cart";
import { AppError } from "./errors";
import { trackOrder } from "./orders";

export type LeftOut = { dish_id: string; name: string; reason: string };

/**
 * Fill a cart from a list of dishes, one at a time.
 * `add` is passed in so this can be unit-tested without a database.
 * A refusal (AppError) leaves that dish out; any other error is a real failure and is thrown.
 */
export async function refill<Cart>(
  items: { dish_id: string; name: string; quantity: number }[],
  add: (dishId: string, quantity: number) => Promise<Cart>,
): Promise<{ cart: Cart | null; left_out: LeftOut[] }> {
  let cart: Cart | null = null;
  const left_out: LeftOut[] = [];
  for (const item of items) {
    try {
      cart = await add(item.dish_id, item.quantity);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      left_out.push({ dish_id: item.dish_id, name: item.name, reason: error.message });
    }
  }
  return { cart, left_out };
}

export async function orderAgain(user: User, orderId: string) {
  const past = await trackOrder(user, orderId); // someone else's order: NOT_FOUND
  await clearCart(user); // the cart becomes this order, not a mix of two restaurants
  const { cart, left_out } = await refill(past.items, (dishId, quantity) => addToCart(user, dishId, quantity));
  if (cart === null) {
    throw new AppError("VALIDATION", `Nothing from this order can be ordered right now. ${left_out[0]?.reason ?? ""}`.trim(), { left_out });
  }
  return { cart, left_out };
}
