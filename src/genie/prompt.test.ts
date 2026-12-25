import { describe, expect, it } from "vitest";

import type { Habits } from "../lib/habits";
import type { Suggestions } from "../lib/suggestions";
import { genieInstructions, memoryLines, rightNowLines } from "./prompt";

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

const idea = { dish_id: "D0010", name: "Veg Thali", veg_type: "veg" as const, restaurant_id: "R003", restaurant_name: "Coastal Kitchen", price: 220, rating: 4.6, eta_minutes: 30, suits_the_time: true, suits_the_weather: false };
const lunch: Suggestions = { meal: { key: "lunch", label: "Lunch" }, local_time: "1:15 pm", weather: null, suggestions: [idea, { ...idea, dish_id: "D0020", name: "Idli Sambar", suits_the_time: false }] };

describe("rightNowLines", () => {
  it("gives the time, the meal and the dishes that suit it, with ids", () => {
    expect(rightNowLines(lunch)).toEqual([
      "- It is 1:15 pm in India: lunch time.",
      "- Dishes that suit this time and that this customer can order:",
      "  - Veg Thali (D0010) at Coastal Kitchen (R003), Rs 220, about 30 min",
    ]);
  });

  it("says so when nothing typical fits, and lists the other dishes", () => {
    const text = rightNowLines({ ...lunch, suggestions: [{ ...idea, suits_the_time: false }] }).join("\n");
    expect(text).toContain("Nothing typical for this time fits this customer");
    expect(text).toContain("Veg Thali (D0010)");
  });

  it("adds the weather and says which dish was picked for it", () => {
    const rain = { kind: "rainy" as const, summary: "Raining, 22°C in Mumbai", temp_c: 22, preview: false };
    const pick = { ...idea, dish_id: "D0030", name: "Vada Pav", suits_the_time: false, suits_the_weather: true };
    const lines = rightNowLines({ ...lunch, weather: rain, suggestions: [pick, idea] });
    expect(lines[1]).toBe("- Weather: Raining, 22°C in Mumbai.");
    expect(lines).toContain("  - Vada Pav (D0030) at Coastal Kitchen (R003), Rs 220, about 30 min, picked for the rain");
    expect(lines).toContain("  - Veg Thali (D0010) at Coastal Kitchen (R003), Rs 220, about 30 min");
  });

  it("does not pass a weather preview off as the real weather", () => {
    const preview = { kind: "hot" as const, summary: "If it were a hot day", temp_c: null, preview: true };
    const text = rightNowLines({ ...lunch, weather: preview, suggestions: [{ ...idea, suits_the_weather: true }] }).join("\n");
    expect(text).not.toContain("Weather:");
    expect(text).not.toContain("picked for");
  });

  it("says when there is nothing to suggest", () => {
    expect(rightNowLines({ ...lunch, suggestions: [] })[1]).toMatch(/nothing to suggest/);
  });
});

describe("genieInstructions", () => {
  const user = { name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", address: "Bengaluru city centre", budget: 500 } as Parameters<typeof genieInstructions>[0];

  it("asks for the closing question of a summary in the customer's language, not in fixed English", () => {
    const text = genieInstructions(user, ["Biryani"], none, lunch);
    expect(text).toContain("said in the customer's language");
    expect(text).toContain("The whole reply is in that language");
  });

  it("gives the rules for using memory only to a customer who has one", () => {
    const text = genieInstructions(user, ["Biryani"], none, lunch);
    expect(text).toContain("NO MEMORY YET");
    expect(text).not.toContain("USING WHAT YOU REMEMBER");
    expect(text).not.toContain("where you order most");
    expect(genieInstructions(user, ["Biryani"], regular, lunch)).toContain("USING WHAT YOU REMEMBER");
  });

  it("includes the memory and the profile", () => {
    const text = genieInstructions(user, ["Biryani", "South Indian"], regular, lunch, new Date("2026-12-22T07:00:00Z"));
    expect(text).toContain("WHAT YOU REMEMBER");
    expect(text).toContain("Their usual (ordered 3 times)");
    expect(text).toContain("RIGHT NOW");
    expect(text).toContain("It is 1:15 pm in India: lunch time.");
    expect(text).toContain("Allergens: peanut");
    expect(text).toContain("Cuisines available in Bengaluru: Biryani, South Indian");
  });
});
