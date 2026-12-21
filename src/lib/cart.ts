// The user's cart: the rows of cart_items with their user_id.
//
// Every function here takes the signed-in user and only ever touches rows
// with that user's id.

import { and, eq, sql } from "drizzle-orm";

import { db } from "../db/client";
import { cartItems } from "../db/schema";
import type { User } from "./auth";
import { getCatalogue, type Catalogue, type Dish, type Restaurant } from "./catalogue";
import { AppError } from "./errors";
import {
  cartTotal,
  checkDishForUser,
  etaMinutes,
  orderPrepMinutes,
  spendFlags,
  travelMinutes,
} from "./rules";

export const MAX_QUANTITY = 50; // of one dish

export type CartRow = { dishId: string; quantity: number };

export async function loadCartRows(userId: string): Promise<CartRow[]> {
  return db
    .select({ dishId: cartItems.dishId, quantity: cartItems.quantity })
    .from(cartItems)
    .where(eq(cartItems.userId, userId))
    .orderBy(cartItems.addedAt);
}

// ---------- reading a cart ----------

export type CartSummary = {
  restaurant: Restaurant | null; // null when the cart is empty
  lines: { dish: Dish; quantity: number }[];
  total: number;
  prepMinutes: number;
  travelMinutes: number;
};

/** Join cart rows with the catalogue and work out totals and delivery time. */
export function summariseCart(user: User, rows: CartRow[], catalogue: Catalogue): CartSummary {
  const lines = rows.flatMap((row) => {
    const dish = catalogue.dishes.get(row.dishId);
    return dish ? [{ dish, quantity: row.quantity }] : [];
  });
  const restaurant = lines.length > 0 ? (catalogue.restaurants.get(lines[0].dish.restaurantId) ?? null) : null;
  return {
    restaurant,
    lines,
    total: cartTotal(lines.map((line) => ({ unitPrice: line.dish.price, quantity: line.quantity }))),
    prepMinutes: orderPrepMinutes(lines.map((line) => line.dish.prepMinutes)),
    travelMinutes: restaurant ? travelMinutes(restaurant, user) : 0,
  };
}

/** The cart as returned by the API and the MCP tools. */
export function cartView(user: User, cart: CartSummary) {
  const flags = spendFlags(cart.total, user.budget);
  const warnings: string[] = [];
  if (cart.restaurant && !cart.restaurant.isOpen) {
    warnings.push(`${cart.restaurant.name} is closed and cannot take this order.`);
  }
  if (cart.restaurant && cart.restaurant.city !== user.city) {
    warnings.push(`${cart.restaurant.name} is in ${cart.restaurant.city}, not ${user.city}: delivery would take very long.`);
  }
  for (const line of cart.lines) {
    const verdict = checkDishForUser(user, line.dish);
    if (!verdict.allowed) warnings.push(`${verdict.reason} Remove it before ordering.`);
  }
  if (flags.highValue) warnings.push(`The total is above Rs 2,000: the user must confirm the amount twice.`);
  else if (flags.overBudget) warnings.push(`The total is above the user's usual budget of Rs ${user.budget}.`);

  return {
    restaurant: cart.restaurant
      ? { restaurant_id: cart.restaurant.id, name: cart.restaurant.name, is_open: cart.restaurant.isOpen }
      : null,
    items: cart.lines.map((line) => ({
      dish_id: line.dish.id,
      name: line.dish.name,
      unit_price: line.dish.price,
      quantity: line.quantity,
      line_total: line.dish.price * line.quantity,
    })),
    item_count: cart.lines.reduce((sum, line) => sum + line.quantity, 0),
    total: cart.total,
    eta_minutes: cart.restaurant ? etaMinutes(cart.prepMinutes, cart.travelMinutes) : null,
    budget: user.budget,
    over_budget: flags.overBudget,
    high_value: flags.highValue,
    warnings,
  };
}

export async function viewCart(user: User) {
  const [catalogue, rows] = await Promise.all([getCatalogue(), loadCartRows(user.id)]);
  return cartView(user, summariseCart(user, rows, catalogue));
}

// ---------- changing a cart ----------

function normaliseDishId(dishId: string): string {
  return dishId.trim().toUpperCase();
}

/**
 * Add a dish. This is where the guardrails bite: a closed restaurant, an
 * allergen or a diet conflict stops the dish from ever entering the cart,
 * whoever is asking (the website, Genie, or any other MCP client).
 */
export async function addToCart(user: User, dishIdInput: string, quantity: number) {
  const dishId = normaliseDishId(dishIdInput);
  const [catalogue, rows] = await Promise.all([getCatalogue(), loadCartRows(user.id)]);

  const dish = catalogue.dishes.get(dishId);
  const restaurant = dish && catalogue.restaurants.get(dish.restaurantId);
  if (!dish || !restaurant) {
    throw new AppError("NOT_FOUND", `There is no dish with id ${dishIdInput}.`);
  }
  if (!restaurant.isOpen) {
    throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is closed and is not taking orders.`);
  }
  const verdict = checkDishForUser(user, dish);
  if (!verdict.allowed) {
    throw new AppError(verdict.code, `${verdict.reason} It was not added to the cart.`);
  }

  const current = summariseCart(user, rows, catalogue);
  if (current.restaurant && current.restaurant.id !== restaurant.id) {
    throw new AppError(
      "DIFFERENT_RESTAURANT",
      `The cart already has items from ${current.restaurant.name}. An order comes from one restaurant: clear the cart first to order from ${restaurant.name}.`,
      { cart_restaurant_id: current.restaurant.id },
    );
  }
  const existing = rows.find((row) => row.dishId === dishId);
  const newQuantity = (existing?.quantity ?? 0) + quantity;
  if (!Number.isInteger(quantity) || quantity < 1 || newQuantity > MAX_QUANTITY) {
    throw new AppError("QUANTITY_LIMIT", `Quantity must be a whole number, with at most ${MAX_QUANTITY} of one dish.`);
  }

  // Insert, or add to the quantity if the dish is already in the cart.
  await db
    .insert(cartItems)
    .values({ userId: user.id, dishId, quantity })
    .onConflictDoUpdate({
      target: [cartItems.userId, cartItems.dishId],
      set: { quantity: sql`${cartItems.quantity} + ${quantity}` },
    });

  const updated = existing
    ? rows.map((row) => (row.dishId === dishId ? { ...row, quantity: newQuantity } : row))
    : [...rows, { dishId, quantity }];
  return cartView(user, summariseCart(user, updated, catalogue));
}

/** Set the quantity of a dish already in the cart. Zero removes it. */
export async function setCartQuantity(user: User, dishIdInput: string, quantity: number) {
  const dishId = normaliseDishId(dishIdInput);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) {
    throw new AppError("QUANTITY_LIMIT", `Quantity must be a whole number from 0 to ${MAX_QUANTITY}.`);
  }
  const mine = and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId));
  const changed =
    quantity === 0
      ? await db.delete(cartItems).where(mine).returning({ dishId: cartItems.dishId })
      : await db.update(cartItems).set({ quantity }).where(mine).returning({ dishId: cartItems.dishId });
  if (changed.length === 0) {
    throw new AppError("NOT_FOUND", `Dish ${dishIdInput} is not in the cart.`);
  }
  return viewCart(user);
}

export async function clearCart(user: User) {
  await db.delete(cartItems).where(eq(cartItems.userId, user.id));
  return viewCart(user);
}
