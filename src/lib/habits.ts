// Preference memory: what a user's past orders say about them.
//
// Nothing extra is stored. It is worked out from the orders table each time it
// is needed, so it can never disagree with the order history, and there is no
// second copy of personal data to keep in step or to delete.
//
// summariseHabits is a pure function, so it is unit-tested without a database.

import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { db } from "../db/client";
import { orderItems, orders } from "../db/schema";
import type { User } from "./auth";
import { getCatalogue, type Catalogue } from "./catalogue";
import { checkDishForUser, type EaterProfile } from "./rules";

export type PastOrder = {
  id: string;
  restaurantId: string;
  placedAt: Date;
  total: number;
  items: { dishId: string; name: string; quantity: number }[];
};

const HISTORY_LIMIT = 50; // how many past orders are looked at
const USUAL_MIN_TIMES = 2; // the same basket this many times makes it "the usual"
const TOP_RESTAURANTS = 3;
const TOP_DISHES = 5;

/** Two orders are the same basket when they have the same dishes from the same restaurant, whatever the quantities. */
function basketKey(order: PastOrder): string {
  return `${order.restaurantId}|${order.items.map((item) => item.dishId).sort().join(",")}`;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Count how often each key appears, keeping the order in which keys were first seen. */
function countBy<Item>(items: Item[], keyOf: (item: Item) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}

/** The keys with the highest counts. Ties keep the first-seen order, which is newest first. */
function top(counts: Map<string, number>, howMany: number): [string, number][] {
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, howMany);
}

/**
 * A past order as it could be ordered again today: current prices, and whether
 * each dish is still allowed for this user and the restaurant still open.
 */
function basketOut(order: PastOrder, catalogue: Catalogue, profile: EaterProfile) {
  const restaurant = catalogue.restaurants.get(order.restaurantId);
  const items = order.items.map((item) => {
    const dish = catalogue.dishes.get(item.dishId);
    const verdict = dish ? checkDishForUser(profile, dish) : null;
    return {
      dish_id: item.dishId,
      name: dish?.name ?? item.name,
      quantity: item.quantity,
      unit_price: dish?.price ?? 0,
      allowed_for_you: verdict?.allowed ?? false,
      ...(verdict && !verdict.allowed ? { reason: verdict.reason } : {}),
      ...(dish ? {} : { reason: "This dish is no longer on the menu." }),
    };
  });
  const problem = !restaurant
    ? "This restaurant is no longer on Twiggy."
    : !restaurant.isOpen
      ? `${restaurant.name} is closed and is not taking orders.`
      : items.find((item) => !item.allowed_for_you)?.reason;
  return {
    restaurant_id: order.restaurantId,
    restaurant_name: restaurant?.name ?? "Unknown restaurant",
    items,
    total: items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
    last_ordered_at: order.placedAt.toISOString(),
    can_order_now: problem === undefined,
    ...(problem ? { problem } : {}),
  };
}

/**
 * What these orders say about the user. `pastOrders` must be newest first and
 * should not include cancelled orders.
 */
export function summariseHabits(pastOrders: PastOrder[], catalogue: Catalogue, profile: EaterProfile) {
  // The usual: the basket ordered most often, if any was ordered at least twice.
  const [usualKey, usualTimes] = top(countBy(pastOrders, basketKey), 1)[0] ?? ["", 0];
  const usualOrder = usualTimes >= USUAL_MIN_TIMES ? pastOrders.find((order) => basketKey(order) === usualKey) : undefined;

  const restaurantCounts = countBy(pastOrders, (order) => order.restaurantId);
  // A dish counts once per order it was in, not once per portion.
  const dishCounts = countBy(pastOrders.flatMap((order) => order.items), (item) => item.dishId);
  const spiceLevels = pastOrders.flatMap((order) => order.items.flatMap((item) => catalogue.dishes.get(item.dishId)?.spiceLevel ?? []));

  return {
    order_count: pastOrders.length,
    usual: usualOrder ? { ...basketOut(usualOrder, catalogue, profile), times_ordered: usualTimes } : null,
    last_order: pastOrders[0] ? basketOut(pastOrders[0], catalogue, profile) : null,
    favourite_restaurants: top(restaurantCounts, TOP_RESTAURANTS).flatMap(([id, times]) => {
      const restaurant = catalogue.restaurants.get(id);
      return restaurant ? [{ restaurant_id: id, name: restaurant.name, cuisine: restaurant.cuisine, is_open: restaurant.isOpen, times_ordered: times }] : [];
    }),
    favourite_dishes: top(dishCounts, TOP_DISHES).flatMap(([id, times]) => {
      const dish = catalogue.dishes.get(id);
      const restaurant = dish && catalogue.restaurants.get(dish.restaurantId);
      return dish && restaurant ? [{ dish_id: id, name: dish.name, restaurant_id: restaurant.id, restaurant_name: restaurant.name, times_ordered: times }] : [];
    }),
    typical_spend: median(pastOrders.map((order) => order.total)),
    usual_spice_level: median(spiceLevels),
  };
}

export type Habits = ReturnType<typeof summariseHabits>;

/** This user's habits, from their orders that were not cancelled. */
export async function getHabits(user: User): Promise<Habits> {
  const [catalogue, recent] = await Promise.all([
    getCatalogue(),
    db
      .select()
      .from(orders)
      .where(and(eq(orders.userId, user.id), isNull(orders.cancelledAt)))
      .orderBy(desc(orders.placedAt))
      .limit(HISTORY_LIMIT),
  ]);
  if (recent.length === 0) return summariseHabits([], catalogue, user);

  const items = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, recent.map((order) => order.id)));
  const pastOrders = recent.map((order) => ({
    id: order.id,
    restaurantId: order.restaurantId,
    placedAt: order.placedAt,
    total: order.total,
    items: items.filter((item) => item.orderId === order.id).map((item) => ({ dishId: item.dishId, name: item.name, quantity: item.quantity })),
  }));
  return summariseHabits(pastOrders, catalogue, user);
}
