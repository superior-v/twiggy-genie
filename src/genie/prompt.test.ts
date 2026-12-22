import { describe, expect, it } from "vitest";

import type { Habits } from "../lib/habits";
import { genieInstructions, memoryLines } from "./prompt";

const none: Habits = { order_count: 0, usual: null, last_order: null, favourite_restaurants: [], favourite_dishes: [], typical_spend: null, usual_spice_level: null };
const basket = {
  restaurant_id: "R001",
  restaurant_name: "Meghana Foods",
  items: [{ dish_id: "D0001", name: "Paneer Biryani", quantity: 2, unit_price: 250, allowed_for_you: true }],
  total: 500,
  last_ordered_at: "2026-12-20T13:00:00.000Z",
  can_order_now: true,
};
const regular: Habits = {
  order_count: 4,
  usual: { ...basket, times_ordered: 3 },
  last_order: basket,
  favourite_restaurants: [{ restaurant_id: "R001", name: "Meghana Foods", cuisine: "Biryani", is_open: true, times_ordered: 3 }],
  favourite_dishes: [{ dish_id: "D0001", name: "Paneer Biryani", restaurant_id: "R001", restaurant_name: "Meghana Foods", times_ordered: 3 }],
  typical_spend: 500,
  usual_spice_level: 4,
};

describe("memoryLines", () => {
  it("tells Genie not to mention memory for a new customer", () => {
    expect(memoryLines(none)).toEqual(["- No past orders yet. Do not mention memory or a usual."]);
  });

  it("writes the usual with dish ids, today's price and the date", () => {
    const text = memoryLines(regular).join("\n");
    expect(text).toContain("Their usual (ordered 3 times): 2 x Paneer Biryani (D0001) from Meghana Foods (R001), Rs 500 at today's prices, last on 20 Dec; can be ordered now");
    expect(text).toContain("Favourite restaurants: Meghana Foods (R001, Biryani, 3 orders)");
    expect(text).toContain("Typical order: about Rs 500, spice level around 4 of 5");
  });

  it("says when the usual cannot be ordered", () => {
    const blocked: Habits = { ...regular, usual: { ...basket, times_ordered: 3, can_order_now: false, problem: "Meghana Foods is closed and is not taking orders." } };
    expect(memoryLines(blocked).join("\n")).toContain("CANNOT be ordered now: Meghana Foods is closed and is not taking orders.");
  });
});

describe("genieInstructions", () => {
  it("includes the memory and the profile", () => {
    const user = { name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", address: "Bengaluru city centre", budget: 500 } as Parameters<typeof genieInstructions>[0];
    const text = genieInstructions(user, ["Biryani", "South Indian"], regular, new Date("2026-12-22T07:00:00Z"));
    expect(text).toContain("WHAT YOU REMEMBER");
    expect(text).toContain("Their usual (ordered 3 times)");
    expect(text).toContain("Allergens: peanut");
    expect(text).toContain("Cuisines available in Bengaluru: Biryani, South Indian");
  });
});
