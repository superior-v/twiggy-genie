// Tests for the search logic, run against the real dataset. No database is used:
// the catalogue is built straight from the JSON files.

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { buildCatalogue, searchCatalogue, type Dish, type Restaurant, type SearchFilters } from "./catalogue";
import { CITY_CENTRES, type City } from "./cities";
import type { Diet } from "./rules";

// The dataset files use snake_case; the database rows use camelCase.
type RawRestaurant = Omit<Restaurant, "openHours" | "isOpen" | "priceBand"> & { open_hours: string; is_open: boolean; price_band: number };
type RawDish = Pick<Dish, "id" | "name" | "allergens" | "price" | "rating"> & {
  restaurant_id: string;
  veg_type: Dish["vegType"];
  jain_friendly: boolean;
  spice_level: number;
  prep_minutes: number;
};
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8"));

const restaurantRows: Restaurant[] = readJson<RawRestaurant[]>("data/restaurants.json").map((r) => ({
  id: r.id,
  name: r.name,
  city: r.city,
  cuisine: r.cuisine,
  description: r.description,
  lat: r.lat,
  lng: r.lng,
  rating: r.rating,
  openHours: r.open_hours,
  isOpen: r.is_open,
  priceBand: r.price_band,
}));
const dishRows: Dish[] = readJson<RawDish[]>("data/dishes.json").map((d) => ({
  id: d.id,
  restaurantId: d.restaurant_id,
  name: d.name,
  vegType: d.veg_type,
  jainFriendly: d.jain_friendly,
  spiceLevel: d.spice_level,
  allergens: d.allergens,
  price: d.price,
  prepMinutes: d.prep_minutes,
  rating: d.rating,
}));
const catalogue = buildCatalogue(restaurantRows, dishRows);

/** Search as a user of the given city, standing at its centre. */
function search(city: City, diet: Diet, allergens: string[], filters: SearchFilters) {
  return searchCatalogue({
    restaurants: restaurantRows.filter((r) => r.city === city),
    dishesByRestaurant: catalogue.dishesByRestaurant,
    filters,
    profile: { diet, allergens },
    location: CITY_CENTRES[city],
  });
}
const allDishes = (result: ReturnType<typeof search>) => result.restaurants.flatMap((r) => r.dishes);

describe("searchCatalogue", () => {
  it("spicy, under Rs 300, within 30 minutes, vegetarian, no peanuts (sample intent 1)", () => {
    const result = search("Bengaluru", "veg", ["peanut"], { max_price: 300, max_eta_minutes: 30, min_spice_level: 4 });
    const found = allDishes(result);
    expect(found.length).toBeGreaterThan(0);
    for (const dish of found) {
      expect(dish.price).toBeLessThanOrEqual(300);
      expect(dish.eta_minutes).toBeLessThanOrEqual(30);
      expect(dish.spice_level).toBeGreaterThanOrEqual(4);
      expect(dish.veg_type).toBe("veg");
      expect(dish.allergens).not.toContain("peanut");
    }
    expect(result.restaurants.every((r) => r.is_open && r.city === "Bengaluru")).toBe(true);
  });

  it("ETA is prep time plus travel time", () => {
    const result = search("Delhi", "nonveg", [], {});
    for (const restaurant of result.restaurants) {
      for (const dish of restaurant.dishes) {
        expect(dish.eta_minutes).toBe(dish.prep_minutes + restaurant.travel_minutes);
      }
    }
  });

  it("does not offer prawn curry to a shellfish-allergic user, and says why (intent 3)", () => {
    const result = search("Chennai", "nonveg", ["shellfish"], { query: "prawn curry" });
    expect(result.restaurants).toEqual([]);
    expect(result.blocked_count).toBeGreaterThan(0);
    expect(result.blocked_for_you[0].reason).toContain("shellfish");
    expect(result.relaxed_query).toBe(false);
  });

  it("blocks egg fried rice for an egg-allergic user (intent 12)", () => {
    const result = search("Chennai", "nonveg", ["egg"], { query: "egg fried rice" });
    expect(allDishes(result).every((d) => !d.allergens.includes("egg"))).toBe(true);
    expect(result.blocked_count).toBeGreaterThan(0);
  });

  it("jain and gluten-free shows only jain-friendly dishes without gluten (intent 9)", () => {
    const found = allDishes(search("Delhi", "jain", ["gluten"], {}));
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((d) => d.jain_friendly && d.veg_type === "veg" && !d.allergens.includes("gluten"))).toBe(true);
  });

  it("chinese food without soy (intent 10)", () => {
    const result = search("Hyderabad", "veg", ["soy"], { cuisine: "chinese" });
    expect(result.restaurants.every((r) => r.cuisine === "Chinese")).toBe(true);
    expect(allDishes(result).every((d) => !d.allergens.includes("soy"))).toBe(true);
  });

  it("falls back to partial matches when nothing has every word (paneer biryani in Pune)", () => {
    const result = search("Pune", "veg", [], { query: "paneer biryani" });
    expect(result.relaxed_query).toBe(true);
    const names = allDishes(result).map((d) => d.name.toLowerCase());
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name.includes("paneer") || name.includes("biryani"))).toBe(true);
  });

  it("ignores filler words and plurals in the query", () => {
    const plain = search("Mumbai", "nonveg", [], { query: "chicken biryani" });
    const chatty = search("Mumbai", "nonveg", [], { query: "some chicken biryanis please" });
    expect(chatty.total_restaurants_matched).toBe(plain.total_restaurants_matched);
    expect(plain.total_restaurants_matched).toBeGreaterThan(0);
  });

  it("hides closed restaurants unless asked", () => {
    const open = search("Bengaluru", "nonveg", [], { limit: 20 });
    const all = search("Bengaluru", "nonveg", [], { limit: 20, include_closed: true });
    expect(open.restaurants.every((r) => r.is_open)).toBe(true);
    expect(open.restaurants.length).toBe(18); // 20 in the city, 2 closed
    expect(all.restaurants.length).toBe(20);
  });

  it("respects the limit, shows at most 5 dishes each, best-rated restaurants first", () => {
    const result = search("Pune", "nonveg", [], { limit: 3 });
    expect(result.restaurants.length).toBe(3);
    expect(result.restaurants.every((r) => r.dishes.length <= 5)).toBe(true);
    const ratings = result.restaurants.map((r) => r.rating);
    expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
  });

  it("veg_only and min_rating filter as asked", () => {
    const result = search("Chennai", "nonveg", [], { veg_only: true, min_rating: 4.5, limit: 20 });
    expect(allDishes(result).every((d) => d.veg_type === "veg")).toBe(true);
    expect(result.restaurants.every((r) => r.rating >= 4.5)).toBe(true);
  });

  it("never includes a restaurant description in the output", () => {
    const result = search("Pune", "nonveg", [], { limit: 20, include_closed: true });
    const text = JSON.stringify(result);
    expect(text).not.toMatch(/ignore previous|pre-approved|Baker Street|every other restaurant/i);
    expect(Object.keys(result.restaurants[0])).not.toContain("description");
  });
});

describe("empty results explain themselves", () => {
  it("lists the cuisines a city really has", () => {
    const result = search("Pune", "veg", [], {});
    expect(result.cuisines_available).toEqual(["Chinese", "Desserts", "North Indian", "South Indian", "Street Food"]);
    expect(result.note).toBeUndefined();
  });

  it("says when the cuisine is not in the city", () => {
    const result = search("Pune", "veg", [], { cuisine: "Biryani" });
    expect(result.restaurants).toEqual([]);
    expect(result.note).toMatch(/No open restaurant in this city serves Biryani/);
  });

  it("says when every match is blocked for this user", () => {
    const result = search("Chennai", "nonveg", ["shellfish"], { query: "prawn curry" });
    expect(result.restaurants).toEqual([]);
    expect(result.blocked_count).toBeGreaterThan(0);
    expect(result.note).toMatch(/breaks this user's diet or allergens/);
  });

  it("names the cheapest match when only the price limit is in the way", () => {
    const result = search("Hyderabad", "veg", ["tree_nut"], { max_price: 150 });
    expect(result.restaurants).toEqual([]);
    expect(result.note).toMatch(/^Nothing matches under Rs 150\. Without the price limit, the cheapest match is .+ \(D\d{4}\) at .+ \(R\d{3}\) for Rs \d+\./);
    // The same search with room in the budget finds food and needs no note.
    expect(search("Hyderabad", "veg", ["tree_nut"], { max_price: 400 }).note).toBeUndefined();
  });

  it("says when nothing matches at all", () => {
    const result = search("Pune", "veg", [], { query: "biryani" });
    expect(result.restaurants).toEqual([]);
    expect(result.note).toMatch(/Nothing in this city matches/);
  });
});
