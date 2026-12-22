import { describe, expect, it } from "vitest";

import { buildCatalogue, type Dish, type Restaurant } from "./catalogue";
import { summariseHabits, type PastOrder } from "./habits";

const restaurant = (id: string, name: string, isOpen = true): Restaurant => ({
  id,
  name,
  city: "Bengaluru",
  cuisine: "South Indian",
  description: "",
  lat: 12.97,
  lng: 77.59,
  rating: 4.2,
  openHours: "09:00-23:00",
  isOpen,
  priceBand: 2,
});
const dish = (id: string, restaurantId: string, name: string, price: number, more: Partial<Dish> = {}): Dish => ({
  id,
  restaurantId,
  name,
  vegType: "veg",
  jainFriendly: false,
  spiceLevel: 2,
  allergens: [],
  price,
  prepMinutes: 10,
  rating: 4,
  ...more,
});

const catalogue = buildCatalogue(
  [restaurant("R1", "Meghana Foods"), restaurant("R2", "Dosa Corner"), restaurant("R3", "Closed Kitchen", false)],
  [
    dish("D1", "R1", "Paneer Biryani", 250, { spiceLevel: 4 }),
    dish("D2", "R1", "Raita", 60, { spiceLevel: 0, allergens: ["dairy"] }),
    dish("D3", "R2", "Masala Dosa", 120, { spiceLevel: 3 }),
    dish("D4", "R3", "Idli", 80, { spiceLevel: 1 }),
    dish("D5", "R2", "Egg Dosa", 140, { vegType: "egg" }),
  ],
);

const veg = { diet: "veg" as const, allergens: [] as string[] };
let clock = 0;
/** An order placed `daysAgo` days ago. Items are [dishId, quantity]. */
const order = (daysAgo: number, restaurantId: string, total: number, ...items: [string, number][]): PastOrder => ({
  id: `ord_${clock++}`,
  restaurantId,
  placedAt: new Date(Date.UTC(2026, 11, 22) - daysAgo * 86_400_000),
  total,
  items: items.map(([dishId, quantity]) => ({ dishId, name: `old name of ${dishId}`, quantity })),
});

describe("summariseHabits", () => {
  it("has nothing to say about a user with no orders", () => {
    const habits = summariseHabits([], catalogue, veg);
    expect(habits).toMatchObject({ order_count: 0, usual: null, last_order: null, typical_spend: null, usual_spice_level: null });
    expect(habits.favourite_restaurants).toEqual([]);
  });

  it("calls a basket ordered twice the usual, with the latest quantities and today's prices", () => {
    const history = [
      order(1, "R2", 120, ["D3", 1]), // newest
      order(3, "R1", 500, ["D1", 2], ["D2", 1]),
      order(9, "R1", 280, ["D2", 1], ["D1", 1]), // same dishes, other quantities and order
    ];
    const habits = summariseHabits(history, catalogue, veg);

    expect(habits.usual).toMatchObject({ restaurant_name: "Meghana Foods", times_ordered: 2, can_order_now: true, total: 560 });
    expect(habits.usual?.items.map((item) => [item.dish_id, item.name, item.quantity, item.unit_price])).toEqual([
      ["D1", "Paneer Biryani", 2, 250],
      ["D2", "Raita", 1, 60],
    ]);
    expect(habits.last_order).toMatchObject({ restaurant_name: "Dosa Corner", total: 120 });
    expect(habits.order_count).toBe(3);
  });

  it("has no usual when nothing was ordered twice", () => {
    const habits = summariseHabits([order(1, "R2", 120, ["D3", 1]), order(2, "R1", 250, ["D1", 1])], catalogue, veg);
    expect(habits.usual).toBeNull();
    expect(habits.last_order?.restaurant_id).toBe("R2");
  });

  it("says when the usual cannot be ordered today", () => {
    const history = [order(1, "R1", 310, ["D1", 1], ["D2", 1]), order(2, "R1", 310, ["D1", 1], ["D2", 1])];
    // The user has added a dairy allergy since.
    const allergic = summariseHabits(history, catalogue, { diet: "veg", allergens: ["dairy"] });
    expect(allergic.usual?.can_order_now).toBe(false);
    expect(allergic.usual?.problem).toMatch(/Raita contains dairy/);
    expect(allergic.usual?.items.map((item) => item.allowed_for_you)).toEqual([true, false]);

    const closed = summariseHabits([order(1, "R3", 80, ["D4", 1]), order(2, "R3", 80, ["D4", 1])], catalogue, veg);
    expect(closed.usual?.problem).toBe("Closed Kitchen is closed and is not taking orders.");

    // A diet change blocks it too.
    const eggOrders = [order(1, "R2", 140, ["D5", 1]), order(2, "R2", 140, ["D5", 1])];
    expect(summariseHabits(eggOrders, catalogue, { diet: "eggetarian", allergens: [] }).usual?.can_order_now).toBe(true);
    expect(summariseHabits(eggOrders, catalogue, veg).usual?.can_order_now).toBe(false);
  });

  it("ranks favourites by how many orders they were in, and finds the typical spend and spice", () => {
    const history = [
      order(1, "R2", 120, ["D3", 1]),
      order(2, "R1", 250, ["D1", 1]),
      order(3, "R1", 560, ["D1", 2], ["D2", 1]),
      order(4, "R1", 250, ["D1", 5]),
    ];
    const habits = summariseHabits(history, catalogue, veg);
    expect(habits.favourite_restaurants.map((r) => [r.name, r.times_ordered])).toEqual([
      ["Meghana Foods", 3],
      ["Dosa Corner", 1],
    ]);
    // Five portions in one order still count once.
    expect(habits.favourite_dishes.map((d) => [d.name, d.times_ordered])).toEqual([
      ["Paneer Biryani", 3],
      ["Masala Dosa", 1],
      ["Raita", 1],
    ]);
    expect(habits.typical_spend).toBe(250); // the middle of 120, 250, 250, 560
    expect(habits.usual_spice_level).toBe(4); // 3, 4, 4, 0, 4
  });
});
