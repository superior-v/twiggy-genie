// Tests for the time-of-day and weather suggestions, run against the real dataset.

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { buildCatalogue, type Dish, type Restaurant } from "./catalogue";
import { CITIES, CITY_CENTRES, type City } from "./cities";
import { checkDishForUser, type Diet } from "./rules";
import { dishBaseName, hourInIndia, MEAL_TIMES, mealTimeAt, suggestForNow, WEATHER_DISHES, type Eater } from "./suggestions";
import { previewWeather, type Weather } from "./weather";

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
  id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description, lat: r.lat, lng: r.lng,
  rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
}));
const dishRows: Dish[] = readJson<RawDish[]>("data/dishes.json").map((d) => ({
  id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
  spiceLevel: d.spice_level, allergens: d.allergens, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
}));
const catalogue = buildCatalogue(restaurantRows, dishRows);

const eater = (city: City, diet: Diet, allergens: string[] = [], budget = 500): Eater => ({ diet, allergens, city, budget, ...CITY_CENTRES[city] });
/** A moment given as a time on the Indian clock, on 23 Dec 2026. */
const ist = (hour: number, minute = 0) => new Date(Date.UTC(2026, 11, 23, hour, minute) - 330 * 60_000);

describe("mealTimeAt", () => {
  it("reads the hour on the Indian clock, not the server's", () => {
    expect(hourInIndia(new Date("2026-12-23T02:30:00Z"))).toBe(8); // 02:30 UTC is 08:00 in India
    expect(hourInIndia(new Date("2026-12-23T18:30:00Z"))).toBe(0); // and 18:30 UTC is midnight
  });

  it("changes at 5, 11, 15, 19 and 23 o'clock", () => {
    const at = (hour: number, minute = 0) => mealTimeAt(ist(hour, minute)).key;
    expect([at(5), at(10, 59)]).toEqual(["breakfast", "breakfast"]);
    expect([at(11), at(14, 59)]).toEqual(["lunch", "lunch"]);
    expect([at(15), at(18, 59)]).toEqual(["snacks", "snacks"]);
    expect([at(19), at(22, 59)]).toEqual(["dinner", "dinner"]);
    expect([at(23), at(0), at(4, 59)]).toEqual(["late_night", "late_night", "late_night"]);
  });

  it("only lists dishes that exist in the dataset", () => {
    const real = new Set(dishRows.map((dish) => dishBaseName(dish.name)));
    for (const meal of MEAL_TIMES) for (const name of meal.dishes) expect(real.has(name), `${meal.key}: ${name}`).toBe(true);
  });
});

describe("suggestForNow", () => {
  it("suggests breakfast dishes in the morning and dinner dishes at night", () => {
    const user = eater("Bengaluru", "nonveg");
    const morning = suggestForNow(user, catalogue, ist(8));
    expect(morning.meal).toEqual({ key: "breakfast", label: "Breakfast" });
    expect(morning.local_time).toMatch(/^8:00\s?am$/i);
    expect(morning.suggestions).toHaveLength(3);
    for (const s of morning.suggestions) expect(["Idli Sambar", "Medu Vada", "Masala Dosa", "Mysore Masala Dosa", "Rava Upma", "Aloo Paratha"]).toContain(dishBaseName(s.name));

    const night = suggestForNow(user, catalogue, ist(20, 30));
    expect(night.meal.key).toBe("dinner");
    expect(night.suggestions.map((s) => s.dish_id)).not.toEqual(morning.suggestions.map((s) => s.dish_id));
    expect(night.suggestions.every((s) => s.suits_the_time)).toBe(true);
  });

  it("never suggests what the user cannot order: every city, every meal time, four kinds of eater", () => {
    const eaters: [Diet, string[], number][] = [["veg", ["peanut"], 500], ["jain", ["gluten"], 400], ["nonveg", ["shellfish", "dairy"], 300], ["eggetarian", ["egg"], 250]];
    let checked = 0;
    for (const city of CITIES) {
      for (const hour of [8, 13, 17, 21, 1]) {
        for (const [diet, allergens, budget] of eaters) {
          const user = eater(city, diet, allergens, budget);
          const { suggestions } = suggestForNow(user, catalogue, ist(hour));
          expect(suggestions.length, `${city} ${hour}h ${diet}`).toBeGreaterThan(0);
          for (const s of suggestions) {
            const dish = catalogue.dishes.get(s.dish_id)!;
            const restaurant = catalogue.restaurants.get(s.restaurant_id)!;
            expect(checkDishForUser(user, dish).allowed, `${s.name} for ${diet} ${allergens}`).toBe(true);
            expect(dish.price).toBeLessThanOrEqual(budget);
            expect(restaurant.city).toBe(city);
            expect(restaurant.isOpen).toBe(true);
            expect(dish.restaurantId).toBe(restaurant.id);
            expect(s.veg_type).toBe(dish.vegType);
            checked++;
          }
          // Variety: three different dishes from three different restaurants.
          expect(new Set(suggestions.map((s) => s.restaurant_id)).size).toBe(suggestions.length);
          expect(new Set(suggestions.map((s) => dishBaseName(s.name))).size).toBe(suggestions.length);
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it("gives the same answer for the same user and time", () => {
    const user = eater("Pune", "veg", ["dairy"]);
    expect(suggestForNow(user, catalogue, ist(13))).toEqual(suggestForNow(user, catalogue, ist(13)));
    // 1 pm and 2 pm are both lunch, so the dishes are the same.
    expect(suggestForNow(user, catalogue, ist(13)).suggestions).toEqual(suggestForNow(user, catalogue, ist(14)).suggestions);
  });

  it("fills up with other allowed dishes when too few suit the time, and says so", () => {
    // Two open restaurants in one city. Only two dishes suit breakfast, and both are at the first.
    const [first, second] = restaurantRows.filter((r) => r.city === "Bengaluru" && r.isOpen);
    const tiny = buildCatalogue([first, second], [
      { ...dishRows[0], id: "T1", restaurantId: first.id, name: "Idli Sambar (Regular)", vegType: "veg", allergens: [], price: 100, rating: 4.5 },
      { ...dishRows[0], id: "T2", restaurantId: first.id, name: "Medu Vada", vegType: "veg", allergens: [], price: 90, rating: 4.9 },
      { ...dishRows[0], id: "T3", restaurantId: second.id, name: "Gulab Jamun", vegType: "veg", allergens: [], price: 80, rating: 3.9 },
    ]);
    const { suggestions } = suggestForNow(eater("Bengaluru", "veg"), tiny, ist(8));
    expect(suggestions.map((s) => [s.dish_id, s.suits_the_time])).toEqual([["T2", true], ["T3", false]]);
  });

  it("suggests nothing when nothing fits the budget", () => {
    expect(suggestForNow(eater("Delhi", "veg", [], 1), catalogue, ist(13)).suggestions).toEqual([]);
  });
});

describe("suggestForNow with the weather", () => {
  const KINDS = ["rainy", "hot", "cold"] as const;
  const real = (kind: Weather["kind"]): Weather => ({ kind, summary: `Test weather in a city`, temp_c: 25, preview: false });

  it("only lists weather dishes that exist in the dataset", () => {
    const known = new Set(dishRows.map((d) => dishBaseName(d.name)));
    for (const kind of KINDS) for (const name of WEATHER_DISHES[kind]) expect(known.has(name), `${kind}: ${name}`).toBe(true);
  });

  it("keeps the first place for a dish that suits the weather, and says which weather", () => {
    const user = eater("Bengaluru", "nonveg");
    for (const kind of KINDS) {
      const answer = suggestForNow(user, catalogue, ist(13), real(kind));
      expect(answer.weather?.kind).toBe(kind);
      expect(answer.suggestions).toHaveLength(3);
      expect(answer.suggestions[0].suits_the_weather, kind).toBe(true);
      expect(WEATHER_DISHES[kind]).toContain(dishBaseName(answer.suggestions[0].name));
    }
  });

  it("prefers a weather dish that also suits the meal time", () => {
    // Medu Vada, Masala Dosa and Aloo Paratha are breakfast dishes and rain dishes.
    const [first] = suggestForNow(eater("Chennai", "veg"), catalogue, ist(8), real("rainy")).suggestions;
    expect([first.suits_the_time, first.suits_the_weather]).toEqual([true, true]);
  });

  it("changes nothing in mild weather, with no weather, or for the other places in the list", () => {
    const user = eater("Mumbai", "veg", ["peanut"]);
    const plain = suggestForNow(user, catalogue, ist(20));
    expect(plain.weather).toBeNull();
    expect(plain.suggestions.every((s) => !s.suits_the_weather)).toBe(true);
    expect(suggestForNow(user, catalogue, ist(20), real("mild")).suggestions).toEqual(plain.suggestions);
    // In the cold, the places after the first still come from the time-of-day order.
    const cold = suggestForNow(user, catalogue, ist(20), real("cold")).suggestions;
    const others = plain.suggestions.map((s) => s.dish_id);
    expect(cold.slice(1).every((s) => others.includes(s.dish_id) || s.suits_the_time)).toBe(true);
  });

  it("never breaks the user's rules for the weather: every city, weather, meal time and four kinds of eater", () => {
    const eaters: [Diet, string[], number][] = [["veg", ["peanut"], 500], ["jain", ["gluten"], 400], ["nonveg", ["shellfish", "dairy"], 300], ["eggetarian", ["egg"], 250]];
    let checked = 0;
    let weatherPicks = 0;
    for (const city of CITIES) {
      for (const kind of KINDS) {
        for (const hour of [8, 13, 17, 21, 1]) {
          for (const [diet, allergens, budget] of eaters) {
            const user = eater(city, diet, allergens, budget);
            const { suggestions } = suggestForNow(user, catalogue, ist(hour), real(kind));
            expect(suggestions.length, `${city} ${kind} ${hour}h ${diet}`).toBeGreaterThan(0);
            for (const s of suggestions) {
              const dish = catalogue.dishes.get(s.dish_id)!;
              const restaurant = catalogue.restaurants.get(s.restaurant_id)!;
              expect(checkDishForUser(user, dish).allowed, `${s.name} for ${diet} ${allergens}`).toBe(true);
              expect(dish.price).toBeLessThanOrEqual(budget);
              expect(restaurant.city).toBe(city);
              expect(restaurant.isOpen).toBe(true);
              expect(s.suits_the_weather).toBe(WEATHER_DISHES[kind].includes(dishBaseName(s.name)));
              checked++;
            }
            expect(new Set(suggestions.map((s) => s.restaurant_id)).size).toBe(suggestions.length);
            expect(new Set(suggestions.map((s) => dishBaseName(s.name))).size).toBe(suggestions.length);
            if (suggestions[0].suits_the_weather) weatherPicks++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(900);
    expect(weatherPicks).toBeGreaterThan(300); // almost every eater gets a weather pick
  });

  it("carries a preview through, marked as a preview", () => {
    const answer = suggestForNow(eater("Pune", "veg"), catalogue, ist(13), previewWeather("hot"));
    expect(answer.weather).toEqual({ kind: "hot", summary: "If it were a hot day", temp_c: null, preview: true });
    expect(answer.suggestions[0].suits_the_weather).toBe(true);
  });
});
